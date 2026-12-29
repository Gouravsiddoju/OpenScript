import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { FastifyInstance } from 'fastify';
import { buildServer } from '../apps/api/src/server';
import {
  CanonicalScreenplayDocumentSchema,
  createDefaultWritersRoomData,
  createScreenplayBlock,
} from '../packages/screenplay-schema/src';
import { createProject } from '../apps/web/src/utils/projectStore';
import {
  countLoglineWords,
  normalizeWritersRoomData,
  syncCastFromHtml,
  getCastMetricsFromHtml,
  syncLocationsFromHtml,
  generateStructureTemplate,
  sortScratchpadNotes,
  serializeWritersRoomText,
} from '../apps/web/src/utils/writersRoomSync';
import {
  buildOpenScriptProjectSnapshot,
  generateScreenplayPdfDoc,
  generateStoryBiblePdfDoc,
} from '../apps/web/src/utils/exporter';
import { createTestUser } from './utils/test-credentials';

describe("Sprint 9: Writer's Room Modules (#79–#83)", () => {
  describe('Issue #79: Pitch, Logline Guidance & Snapshot/PDF Export', () => {
    it('provides accurate logline word-count studio guidance across empty, short, ideal, and long ranges', () => {
      expect(countLoglineWords('').status).toBe('empty');
      expect(countLoglineWords('A detective hunts a phantom thief across Paris.').status).toBe('short');

      const ideal28 =
        'After uncovering a coded broadcast inside her late father’s observatory, a disgraced astrophysicist races a shadowy syndicate across Iceland to decode humanity’s first interstellar warning before midnight.';
      const resIdeal = countLoglineWords(ideal28);
      expect(resIdeal.words).toBeGreaterThanOrEqual(25);
      expect(resIdeal.words).toBeLessThanOrEqual(45);
      expect(resIdeal.status).toBe('ideal');

      const long50 = new Array(50).fill('word').join(' ');
      expect(countLoglineWords(long50).status).toBe('long');
    });

    it('embeds writersRoom in .openscript archive snapshot and renders Pitch Sheet in PDF when enabled', () => {
      const room = createDefaultWritersRoomData();
      room.pitch.logline = 'A cryptographer must forge an impossible cipher before dawn to save her captured brother.';
      room.pitch.genreTags = ['Thriller', 'Mystery'];
      room.pitch.tone = 'Claustrophobic';

      const blocks = [
        createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. BUNKER - NIGHT' }),
        createScreenplayBlock({ id: crypto.randomUUID(), type: 'action', text: 'Rain hammers the steel hatch.' }),
      ];

      const snapshot = buildOpenScriptProjectSnapshot({
        blocks,
        metadata: {
          title: 'Cipher Dawn',
          author: 'A. Writer',
          credit: 'written by',
          draftLabel: 'First Draft',
          draftDate: '2026-12-02',
          showTitlePage: true,
          contact: '',
          basedOn: '',
          showWatermark: false,
          watermarkText: '',
        },
        writersRoom: room,
      });

      expect((snapshot.metadata as any).writersRoom.pitch.logline).toBe(room.pitch.logline);

      const withoutPitch = generateScreenplayPdfDoc({
        blocks,
        metadata: { title: 'Cipher Dawn', showTitlePage: true },
        writersRoom: room,
        includePitchSheet: false,
      });
      const withPitch = generateScreenplayPdfDoc({
        blocks,
        metadata: { title: 'Cipher Dawn', showTitlePage: true },
        writersRoom: room,
        includePitchSheet: true,
      });

      expect(withPitch.getNumberOfPages()).toBe(withoutPitch.getNumberOfPages() + 1);
    });
  });

  describe('Issue #80 & #81: Non-Destructive Character & Location Bible Sync', () => {
    const sampleHtml = `
      <div class="script-scene-heading">INT. OBSERVATORY - NIGHT</div>
      <div class="script-action">Starlight spills across brass lenses.</div>
      <div class="script-character">DISCLAIMER</div>
      <div class="script-dialogue">Editorial notice ignored.</div>
      <div class="script-character">MAYA</div>
      <div class="script-dialogue">Look at the frequency drift on channel nine.</div>
      <div class="script-scene-heading">EXT. OBSERVATORY - NIGHT</div>
      <div class="script-character">DR. VANCE</div>
      <div class="script-dialogue">Lock the dome before the storm hits!</div>
      <div class="script-character">THE END</div>
    `;

    it('imports speaking cast non-destructively and filters non-character cues', () => {
      const existing = [
        {
          id: 'char-1',
          name: 'MAYA',
          roleType: 'protagonist' as const,
          age: '34',
          occupation: 'Astrophysicist',
          want: 'Prove the signal is real',
          need: 'Trust her team',
          flaw: 'Obsessive isolation',
          backstory: 'Edited bio should never be overwritten',
          voiceNotes: 'Crisp, technical',
          relationships: [],
        },
      ];

      const { characters, addedCount } = syncCastFromHtml(sampleHtml, existing);
      expect(addedCount).toBe(1);
      expect(characters.map((c) => c.name)).toEqual(['MAYA', 'DR. VANCE']);
      expect(characters[0].backstory).toBe('Edited bio should never be overwritten');

      const metrics = getCastMetricsFromHtml(sampleHtml);
      expect(metrics['MAYA'].sceneIds).toEqual([1]);
      expect(metrics['DR. VANCE'].sceneIds).toEqual([2]);
      expect(metrics['DISCLAIMER']).toBeUndefined();
      expect(metrics['THE END']).toBeUndefined();
    });

    it('promotes script slugline locations with INT/EXT rollup and preserves existing notes', () => {
      const { locations, addedCount } = syncLocationsFromHtml(sampleHtml, [
        {
          id: 'loc-1',
          name: 'OBSERVATORY',
          settingType: 'INT/EXT',
          visualLook: 'Glass dome perched over basalt cliffs',
          lightingAndAtmosphere: 'Cold cyan instrument glow',
          keyProps: 'Spectrometer',
          recurringScenesCount: 1,
        },
      ]);

      expect(addedCount).toBe(0);
      expect(locations).toHaveLength(1);
      expect(locations[0].visualLook).toBe('Glass dome perched over basalt cliffs');
      expect(locations[0].recurringScenesCount).toBe(2);
    });
  });

  describe('Issue #82 & #83: Treatment Templates, Scratchpad Pinning & Story Bible Export', () => {
    it('generates structured templates and serializes Markdown & PDF Story Bible', () => {
      const threeAct = generateStructureTemplate('three-act');
      const saveTheCat = generateStructureTemplate('save-the-cat');
      const tvEpisodic = generateStructureTemplate('tv-episodic');
      const blankBeats = generateStructureTemplate('blank');

      expect(threeAct).toHaveLength(8);
      expect(saveTheCat).toHaveLength(15);
      expect(tvEpisodic).toHaveLength(7);
      expect(blankBeats).toHaveLength(0);

      // Verify structure selection at creation time populates beats for new projects only
      const storeMock: Record<string, string> = {};
      (globalThis as any).localStorage = {
        getItem: (k: string) => storeMock[k] ?? null,
        setItem: (k: string, v: string) => { storeMock[k] = v; },
        removeItem: (k: string) => { delete storeMock[k]; },
      };
      const newProj = createProject('Structured Spec', 'Author', 'feature', 'save-the-cat');
      expect(newProj.metadata?.isImported).toBe(false);
      expect(newProj.metadata?.writersRoom?.treatment?.templateType).toBe('save-the-cat');
      expect(newProj.metadata?.writersRoom?.treatment?.beats).toHaveLength(15);

      const room = normalizeWritersRoomData({
        pitch: {
          logline: 'A lone archivist discovers an erased century.',
          shortSynopsis: 'She races across flooded vaults.',
          genreTags: ['Sci-Fi'],
          tone: 'Moody',
          compTitles: 'Arrival meets Silo',
          dramaticQuestion: 'Can memory survive erasure?',
          theme: 'Remembrance',
        },
        treatment: {
          templateType: 'three-act',
          treatmentProse: 'Act I opens in silence beneath the seawall.',
          beats: threeAct,
        },
        worldRules: [
          { id: 'rule-1', category: 'era', title: 'Year 2190', description: 'Ocean levels rose 40 meters.' },
        ],
      });

      const plainText = serializeWritersRoomText('The Vault', room);
      expect(plainText).toContain('THE VAULT — STORY BIBLE');
      expect(plainText).toContain('A lone archivist discovers an erased century.');
      expect(plainText).toContain('4. TREATMENT & STORY STRUCTURE');
      expect(plainText).toContain('Inciting Incident');
      expect(plainText).not.toContain('## ');
      expect(plainText).not.toContain('**');

      const pdf = generateStoryBiblePdfDoc('The Vault', room);
      expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(1);
    });

    it('sorts Scratchpad notes with pinned entries first then newest timestamp', () => {
      const sorted = sortScratchpadNotes([
        { id: '1', title: 'Old Idea', body: 'A', category: 'idea', pinned: false, updatedAt: '2026-12-01T10:00:00Z' },
        { id: '2', title: 'New Idea', body: 'B', category: 'cut_snippet', pinned: false, updatedAt: '2026-12-02T10:00:00Z' },
        { id: '3', title: 'Pinned Note', body: 'C', category: 'research', pinned: true, updatedAt: '2026-11-30T10:00:00Z' },
      ]);

      expect(sorted.map((n) => n.id)).toEqual(['3', '2', '1']);
    });
  });

  describe('Backend Persistence: CanonicalDocumentMetadataSchema preserves writersRoom & beatSummaries', () => {
    let server: FastifyInstance;
    let ownerToken: string;
    let projectId: string;
    let documentId: string;

    beforeAll(async () => {
      server = buildServer();
      await server.ready();
      const ownerCredentials = createTestUser('writers_room', 'Showrunner');
      const reg = await server.inject({
        method: 'POST',
        url: '/api/v1/auth/register',
        payload: { email: ownerCredentials.email, password: ownerCredentials.password, displayName: ownerCredentials.displayName, acceptedTerms: true },
      });
      ownerToken = JSON.parse(reg.body).token;

      const projRes = await server.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { name: 'Writers Room Persistence Test' },
      });
      projectId = JSON.parse(projRes.body).project.id;

      const docRes = await server.inject({
        method: 'POST',
        url: `/api/v1/projects/${projectId}/documents`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { title: 'Episode 101' },
      });
      documentId = JSON.parse(docRes.body).document.id;
    });

    afterAll(async () => {
      await server.close();
    });

    it('retains writersRoom and beatSummaries across PATCH and GET /api/v1/documents/:id', async () => {
      const room = createDefaultWritersRoomData();
      room.pitch.logline = 'A sonar operator hears his own voice calling from the Mariana Trench.';
      room.scratchpad.push({
        id: 'pad-1',
        title: 'Cold Open Idea',
        body: 'Cut to black on the hydrophone spike.',
        category: 'idea',
        pinned: true,
        updatedAt: '2026-12-02T12:00:00.000Z',
      });

      const docPayload = {
        schemaVersion: 2 as const,
        id: documentId,
        projectId,
        revisionNumber: 1,
        metadata: {
          title: 'Episode 101',
          credit: 'written by',
          authors: ['Showrunner'],
          draftLabel: 'First Draft',
          draftColor: 'white',
          isLocked: false,
          beatSummaries: { 'INT. COFFEE SHOP - DAY#1': 'Protagonist meets informant.' },
          writersRoom: room,
          createdAt: '2026-12-02T12:00:00.000Z',
          updatedAt: '2026-12-02T12:05:00.000Z',
        },
        content: [
          createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: 'INT. COFFEE SHOP - DAY' }),
        ],
      };

      expect(CanonicalScreenplayDocumentSchema.safeParse(docPayload).success).toBe(true);

      const patchRes = await server.inject({
        method: 'PATCH',
        url: `/api/v1/documents/${documentId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
        payload: { revisionNumber: 1, content: docPayload, title: 'Episode 101' },
      });
      expect(patchRes.statusCode).toBe(200);

      const getRes = await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${documentId}`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });
      expect(getRes.statusCode).toBe(200);
      const loaded = JSON.parse(getRes.body).document;
      expect(loaded.contentJson.metadata.beatSummaries).toEqual({
        'INT. COFFEE SHOP - DAY#1': 'Protagonist meets informant.',
      });
      expect(loaded.contentJson.metadata.writersRoom.pitch.logline).toBe(room.pitch.logline);
      expect(loaded.contentJson.metadata.writersRoom.scratchpad).toHaveLength(1);
    });
  });
});
