import { describe, it, expect, beforeEach } from 'vitest';

const memoryStore: Record<string, string> = {};
(globalThis as any).localStorage = {
  getItem: (key: string) => memoryStore[key] || null,
  setItem: (key: string, value: string) => {
    memoryStore[key] = value;
  },
  removeItem: (key: string) => {
    delete memoryStore[key];
  },
  clear: () => {
    for (const k of Object.keys(memoryStore)) delete memoryStore[k];
  },
};

import {
  createSafetyBackup,
  stripConflictMarkers,
  isFountainContentIdentical,
  smartMergeFountain,
} from '../apps/web/src/utils/conflictResolver';

describe('Real-Time Conflict Resolution & Zero-Data-Loss Engine', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('Immutable Safety Backups', () => {
    it('creates safety backup before potential conflict or reload', () => {
      const backup = createSafetyBackup(
        'doc-101',
        'Title Script',
        'INT. VAULT - NIGHT\n\nQuiet.',
        '<div>INT. VAULT - NIGHT</div>',
        5,
        'conflict_overwrite'
      );

      expect(backup.documentId).toBe('doc-101');
      expect(backup.revisionNumber).toBe(5);
      expect(backup.reason).toBe('conflict_overwrite');
      expect(backup.fountainText).toContain('INT. VAULT - NIGHT');

      const raw = localStorage.getItem('openscript_safety_backups');
      const all = raw ? JSON.parse(raw) : [];
      expect(all.length).toBe(1);
      expect(all[0].id).toBe(backup.id);
    });
  });

  describe('Sanitization & Marker Stripping', () => {
    it('cleanses all leaked git/diff/conflict comment tags from screenplay text', () => {
      const dirty = `
/* === CONFLICT IN SCENE: EXT. STREET === */
/* --- SERVER VERSION (Rev #12) --- */
EXT. STREET - NIGHT
Rain falls on cobblestones.
/* --- YOUR LOCAL DRAFT (Rev #11) --- */
EXT. STREET - NIGHT
Heavy downpour drenches the neon alleyways.
/* === END SCENE CONFLICT === */
      `.trim();

      const cleaned = stripConflictMarkers(dirty);
      expect(cleaned).not.toContain('CONFLICT IN SCENE');
      expect(cleaned).not.toContain('SERVER VERSION');
      expect(cleaned).not.toContain('YOUR LOCAL DRAFT');
      expect(cleaned).not.toContain('END SCENE CONFLICT');
      expect(cleaned).toContain('EXT. STREET - NIGHT');
    });

    it('identifies identical Fountain content despite whitespace/line-break variations', () => {
      const text1 = 'INT. ROOM - DAY\n\n\nJohn enters.\n\n';
      const text2 = 'INT. ROOM - DAY\r\n\r\nJohn enters.';

      expect(isFountainContentIdentical(text1, text2)).toBe(true);

      const text3 = 'INT. ROOM - DAY\n\nSarah enters.';
      expect(isFountainContentIdentical(text1, text3)).toBe(false);
    });
  });

  describe('Smart Merge Fountain Reconciler', () => {
    it('returns local draft when local is a clean superset of server', () => {
      const server = 'INT. LAB - DAY\n\nDr. Aris monitors the machine.';
      const local = 'INT. LAB - DAY\n\nDr. Aris monitors the machine.\n\nHe notices an anomalous spike.';

      const merged = smartMergeFountain(local, server, 1, 2);
      expect(merged).toContain('He notices an anomalous spike.');
    });

    it('returns server draft when server is a clean superset of local', () => {
      const local = 'EXT. SPACE - NIGHT\n\nA probe glides through stars.';
      const server = 'EXT. SPACE - NIGHT\n\nA probe glides through stars.\n\nA comet streaks past.';

      const merged = smartMergeFountain(local, server, 1, 2);
      expect(merged).toContain('A comet streaks past.');
    });

    it('preserves newly added scenes from both writers without loss', () => {
      const local = `
INT. SCENE ONE - DAY
Scene one action.

INT. SCENE TWO - DAY
Scene two local action.
      `.trim();

      const server = `
INT. SCENE ONE - DAY
Scene one action.

INT. SCENE THREE - NIGHT
Scene three added by remote collaborator.
      `.trim();

      const merged = smartMergeFountain(local, server, 1, 2);
      expect(merged).toContain('INT. SCENE ONE - DAY');
      expect(merged).toContain('INT. SCENE TWO - DAY');
      expect(merged).toContain('INT. SCENE THREE - NIGHT');
    });
  });
});
