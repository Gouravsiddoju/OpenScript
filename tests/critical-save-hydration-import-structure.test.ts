import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import { FastifyInstance } from 'fastify';
import fs from 'node:fs';
import path from 'node:path';

const memoryStore: Record<string, string> = {};
if (typeof (globalThis as any).localStorage === 'undefined') {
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
}

import { buildServer } from '../apps/api/src/server';
import { ResilientStore } from '../apps/api/src/services/store.service';
import { createScreenplayBlock } from '../packages/screenplay-schema/src';
import { createProject, getProject } from '../apps/web/src/utils/projectStore';
import { getBeatSceneKeys } from '../apps/web/src/components/BeatBoard';
import { importScreenplayFile } from '../apps/web/src/utils/importer';
import { createTestUser } from './utils/test-credentials';

describe('Critical Fix Verification (#90, #95, #96, #97)', () => {
  let server: FastifyInstance;
  let userAToken: string;
  let userAId: string;
  let userBToken: string;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();

    const userACredentials = createTestUser('owner_a', 'Owner A');
    const userBCredentials = createTestUser('stranger_b', 'Stranger B');

    const resA = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: userACredentials.email,
        password: userACredentials.password,
        displayName: userACredentials.displayName,
        acceptedTerms: true,
      },
    });
    const dataA = JSON.parse(resA.body);
    userAToken = dataA.token;
    userAId = dataA.user.id;

    const resB = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: userBCredentials.email,
        password: userBCredentials.password,
        displayName: userBCredentials.displayName,
        acceptedTerms: true,
      },
    });
    const dataB = JSON.parse(resB.body);
    userBToken = dataB.token;
  });

  afterAll(async () => {
    await server.close();
  });

  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem('openscript_studio_projects', JSON.stringify([]));
  });

  describe('#97: Document save owner integrity & self-healing', () => {
    it('assigns requesterUserId as parent project owner when ResilientStore.saveDocument auto-creates a missing project', async () => {
      const projId = crypto.randomUUID();
      const docId = projId;

      const saveRes = await ResilientStore.saveDocument(
        docId,
        projId,
        'Writer Script',
        {
          schemaVersion: 2,
          id: docId,
          projectId: projId,
          revisionNumber: 1,
          metadata: { title: 'Writer Script' },
          content: [{ id: 'b1', type: 'sceneHeading', text: 'INT. OFFICE - DAY' }],
        },
        1,
        userAId
      );

      expect(saveRes.newRevisionNumber).toBe(1);

      const getAsOwner = await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${docId}`,
        headers: { authorization: `Bearer ${userAToken}` },
      });
      expect(getAsOwner.statusCode).toBe(200);

      const getAsStranger = await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${docId}`,
        headers: { authorization: `Bearer ${userBToken}` },
      });
      expect(getAsStranger.statusCode).toBe(403);
    });

    it('rejects auto-creating a missing non-default project when no authenticated ownerId is supplied', async () => {
      const orphanProjectId = crypto.randomUUID();
      await expect(
        ResilientStore.saveDocument(
          orphanProjectId,
          orphanProjectId,
          'Orphan Script',
          {
            schemaVersion: 2,
            id: orphanProjectId,
            projectId: orphanProjectId,
            revisionNumber: 1,
            metadata: { title: 'Orphan Script' },
            content: [],
          },
          1
        )
      ).rejects.toThrow(/ownerId/i);
    });

    it('allows project creation + PATCH round-trip without ownership drift or 403/404 failure', async () => {
      const projectId = crypto.randomUUID();
      const createProj = await server.inject({
        method: 'POST',
        url: '/api/v1/projects',
        headers: { authorization: `Bearer ${userAToken}` },
        payload: { id: projectId, name: 'Test Project', description: 'Round trip test' },
      });
      expect(createProj.statusCode).toBe(201);

      const buildDocContent = (title: string, headingText: string) => ({
        schemaVersion: 2,
        id: projectId,
        projectId,
        revisionNumber: 1,
        metadata: {
          title,
          credit: 'written by',
          authors: ['Owner A'],
          draftLabel: 'First Draft',
          draftColor: 'white',
          isLocked: false,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        content: [createScreenplayBlock({ id: crypto.randomUUID(), type: 'sceneHeading', text: headingText })],
      });

      const patchRes = await server.inject({
        method: 'PATCH',
        url: `/api/v1/documents/${projectId}`,
        headers: { authorization: `Bearer ${userAToken}` },
        payload: {
          revisionNumber: 1,
          title: 'Updated Title',
          content: buildDocContent('Updated Title', 'EXT. DESERT - NIGHT'),
        },
      });
      expect(patchRes.statusCode).toBe(200);
      const body = JSON.parse(patchRes.body);
      expect(body.newRevisionNumber).toBe(1);

      const patchAgain = await server.inject({
        method: 'PATCH',
        url: `/api/v1/documents/${projectId}`,
        headers: { authorization: `Bearer ${userAToken}` },
        payload: {
          revisionNumber: 1,
          title: 'Updated Title v2',
          content: buildDocContent('Updated Title v2', 'EXT. DESERT - DAWN'),
        },
      });
      expect(patchAgain.statusCode).toBe(200);
      expect(JSON.parse(patchAgain.body).newRevisionNumber).toBe(2);
    });
  });

  describe('#95: Creation-time Story Structure reflects into Script, Act Folders, and Beat Board', () => {
    it('seeds starter scenes, Act folders, folder map, and Beat Board summaries when creating Blank Spec + Save the Cat', () => {
      const proj = createProject('The Last Download', 'Gourav', 'blank', 'save-the-cat');

      expect(proj.sceneCount).toBe(15);
      expect(proj.scriptHtml).toContain('INT. OPENING IMAGE - DAY');
      expect(proj.fountainText).toContain('INT. FINAL IMAGE - DAY');

      const foldersRaw = localStorage.getItem(`openscript_scene_folders_${proj.id}`);
      const folderMapRaw = localStorage.getItem(`openscript_scene_folder_map_${proj.id}`);
      const beatSummariesRaw = localStorage.getItem(`openscript_beat_summaries_${proj.id}`);

      expect(foldersRaw).toBeTruthy();
      expect(folderMapRaw).toBeTruthy();
      expect(beatSummariesRaw).toBeTruthy();

      const folders = JSON.parse(foldersRaw!);
      const folderMap = JSON.parse(folderMapRaw!);
      const beatSummaries = JSON.parse(beatSummariesRaw!);

      expect(folders.map((f: any) => f.name)).toEqual([
        'Act I',
        'Act II-A',
        'Act II',
        'Act II-B',
        'Act III',
      ]);
      expect(Object.keys(folderMap)).toHaveLength(15);
      expect(folderMap['1']).toBe(folders[0].id);
      expect(folderMap['15']).toBe(folders[4].id);

      const headings = proj.fountainText.match(/^INT\.\s.+$/gm) || [];
      expect(headings).toHaveLength(15);
      const expectedKeys = getBeatSceneKeys(headings.map((slugline) => ({ slugline })));
      expect(Object.keys(beatSummaries)).toEqual(expectedKeys);
      expect(beatSummaries[expectedKeys[0]]).toContain('Visual snapshot of the story world');

      const reloaded = getProject(proj.id);
      expect(reloaded?.metadata?.sceneFolders).toEqual(folders);
      expect(reloaded?.metadata?.sceneFolderMap).toEqual(folderMap);
      expect(reloaded?.metadata?.beatSummaries).toEqual(beatSummaries);
    });

    it('preserves sample scenes while mapping them into Act folders when Feature template + 3-Act structure are chosen', () => {
      const proj = createProject('Feature With Structure', 'Author', 'feature', 'three-act');

      expect(proj.scriptHtml).toContain('EXT. LOS ANGELES SKYLINE - DAWN');
      const folders = JSON.parse(localStorage.getItem(`openscript_scene_folders_${proj.id}`) || '[]');
      const folderMap = JSON.parse(localStorage.getItem(`openscript_scene_folder_map_${proj.id}`) || '{}');

      expect(folders.length).toBeGreaterThanOrEqual(4);
      expect(Object.keys(folderMap)).toHaveLength(4);
      expect(folderMap['1']).toBe(folders[0].id);
    });
  });

  describe('#90 & #96: Screenplay Import Parsing, Modal State & Collaboration Fallback', () => {
    it('parses valid .fountain screenplay import into scenes and metadata cleanly', async () => {
      const fountain = `Title: IMPORT TEST\nCredit: written by\nAuthor: Test Writer\n\nINT. STUDIO LAB - NIGHT\n\nRain taps the window.\n\nALEX\n(quietly)\nWe ship tonight.`;
      const file = new File([fountain], 'import-test.fountain', { type: 'text/plain' });

      const parsed = await importScreenplayFile(file);
      expect(parsed.title).toBe('IMPORT TEST');
      expect(parsed.author).toBe('Test Writer');
      expect(parsed.sceneCount).toBe(1);
      expect(parsed.scriptHtml).toContain('INT. STUDIO LAB - NIGHT');
    });

    it('contains safe collaboration hydration and stale Y.Doc reset protections in source', () => {
      const editorSrc = fs.readFileSync(
        path.resolve(__dirname, '../apps/web/src/components/ScreenplayEditor.tsx'),
        'utf-8'
      );
      const appSrc = fs.readFileSync(
        path.resolve(__dirname, '../apps/web/src/App.tsx'),
        'utf-8'
      );
      const modalSrc = fs.readFileSync(
        path.resolve(__dirname, '../apps/web/src/components/ImportModal.tsx'),
        'utf-8'
      );

      expect(editorSrc).toContain('seedCollaborativeYdocIfEmpty');
      expect(editorSrc).toContain("collabProvider.on?.('synced', seedIfEmpty)");
      expect(appSrc).toContain('canApplyRestContentToEditor');
      expect(appSrc).toContain('patchDocumentWithRetry');
      expect(appSrc).toContain('lastSavedFountainRef.current = \'\'');
      expect(modalSrc).toContain('Parsing screenplay file...');
      expect(modalSrc).toContain("e.target.value = ''");
    });
  });
});
