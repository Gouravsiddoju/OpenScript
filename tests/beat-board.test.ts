import { describe, it, expect } from 'vitest';
import { canReorderScenes, CollaboratorRole } from '../packages/screenplay-schema/src';
import { SceneItem } from '../apps/web/src/components/SceneNavigator';

describe('Beat Board & Visual Outline Architecture', () => {
  const sampleScenes: SceneItem[] = [
    {
      id: 1,
      slugline: 'INT. COFFEE SHOP - MORNING',
      setting: 'INT',
      location: 'COFFEE SHOP',
      timeOfDay: 'MORNING',
      fountainText: 'INT. COFFEE SHOP - MORNING\n\nCoffee brews.',
      characters: ['ALEX', 'BARISTA'],
      actionSnippet: 'Alex taps impatiently on the wooden counter.',
      eighths: '2/8',
    },
    {
      id: 2,
      slugline: 'EXT. DOWNTOWN STREET - DAY',
      setting: 'EXT',
      location: 'DOWNTOWN STREET',
      timeOfDay: 'DAY',
      fountainText: 'EXT. DOWNTOWN STREET - DAY\n\nRain begins to fall.',
      characters: ['ALEX', 'MYSTERIOUS STRANGER'],
      actionSnippet: 'Alex flees into the crowded pedestrian tunnel.',
      eighths: '5/8',
    },
    {
      id: 3,
      slugline: 'INT/EXT. SUBWAY ENTRANCE - CONTINUOUS',
      setting: 'INT/EXT',
      location: 'SUBWAY ENTRANCE',
      timeOfDay: 'CONTINUOUS',
      fountainText: 'INT/EXT. SUBWAY ENTRANCE - CONTINUOUS',
      characters: ['MYSTERIOUS STRANGER'],
      actionSnippet: 'The stranger watches Alex vanish down the stairs.',
      eighths: '1/8',
    },
  ];

  describe('Search & Filter Engine', () => {
    it('filters beats by setting (INT vs EXT vs INT/EXT)', () => {
      const intScenes = sampleScenes.filter((s) => s.setting === 'INT');
      expect(intScenes.length).toBe(1);
      expect(intScenes[0].slugline).toBe('INT. COFFEE SHOP - MORNING');

      const extScenes = sampleScenes.filter((s) => s.setting === 'EXT');
      expect(extScenes.length).toBe(1);
      expect(extScenes[0].slugline).toBe('EXT. DOWNTOWN STREET - DAY');

      const mixedScenes = sampleScenes.filter((s) => s.setting === 'INT/EXT');
      expect(mixedScenes.length).toBe(1);
      expect(mixedScenes[0].slugline).toContain('SUBWAY ENTRANCE');
    });

    it('searches beats across sluglines, action snippets, and character rosters', () => {
      const searchBeats = (query: string) => {
        const q = query.toLowerCase();
        return sampleScenes.filter(
          (s) =>
            s.slugline.toLowerCase().includes(q) ||
            (s.actionSnippet && s.actionSnippet.toLowerCase().includes(q)) ||
            s.characters.some((c) => c.toLowerCase().includes(q))
        );
      };

      expect(searchBeats('Barista').length).toBe(1);
      expect(searchBeats('pedestrian').length).toBe(1);
      expect(searchBeats('Alex').length).toBe(3);
      expect(searchBeats('SUBWAY').length).toBe(1);
      expect(searchBeats('spaceship').length).toBe(0);
    });
  });

  describe('Beat Reordering Logic', () => {
    it('correctly shifts scenes when dragging and dropping beat cards', () => {
      const reorder = (list: SceneItem[], from: number, to: number) => {
        const copy = [...list];
        const [moved] = copy.splice(from, 1);
        copy.splice(to, 0, moved);
        return copy;
      };

      // Move scene 0 (COFFEE SHOP) to index 2 (end)
      const reordered = reorder(sampleScenes, 0, 2);
      expect(reordered[0].id).toBe(2);
      expect(reordered[1].id).toBe(3);
      expect(reordered[2].id).toBe(1);
    });
  });

  describe('Role-Based Permissions for Beat Board', () => {
    it('allows owners and co-writers to reorder and manage beats', () => {
      expect(canReorderScenes('owner')).toBe(true);
      expect(canReorderScenes('co-writer')).toBe(true);
    });

    it('denies commenters and readers from altering beat sequence', () => {
      expect(canReorderScenes('commenter')).toBe(false);
      expect(canReorderScenes('reader')).toBe(false);
    });
  });
});
