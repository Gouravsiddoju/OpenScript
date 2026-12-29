import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { buildServer } from '../apps/api/src/server';
import { FastifyInstance } from 'fastify';
import { ResilientStore } from '../apps/api/src/services/store.service';
import { CanonicalScreenplayDocument } from '@openscript/screenplay-schema';
import { createTestUser } from './utils/test-credentials';

describe('Backend API: Production Reports & Breakdowns', () => {
  let server: FastifyInstance;
  let ownerToken: string;
  let testDocId: string;
  let emptyDocId: string;

  beforeAll(async () => {
    server = buildServer();
    await server.ready();

    const ownerCredentials = createTestUser('reports_owner', 'Lead Writer');

    const regRes = await server.inject({
      method: 'POST',
      url: '/api/v1/auth/register',
      payload: {
        email: ownerCredentials.email,
        password: ownerCredentials.password,
        displayName: ownerCredentials.displayName,
        acceptedTerms: true,
      },
    });
    ownerToken = JSON.parse(regRes.body).token;

    const projRes = await server.inject({
      method: 'POST',
      url: '/api/v1/projects',
      headers: { authorization: `Bearer ${ownerToken}` },
      payload: { name: 'Report Test Project' },
    });
    const projId = JSON.parse(projRes.body).project.id;

    // Create a mock document with cast and locations
    const mockScreenplay: CanonicalScreenplayDocument = {
      version: 1,
      metadata: {
        title: 'Report Test Feature',
        author: 'Lead Writer',
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      content: [
        { id: 'b1', type: 'sceneHeading', text: 'INT. COFFEE SHOP - DAY', sceneNumber: '1' },
        { id: 'b2', type: 'action', text: 'Rain beats against the glass.' },
        { id: 'b3', type: 'character', text: 'MARCUS (V.O.)' },
        { id: 'b4', type: 'dialogue', text: 'Everything changed the moment she entered the cafe.' },
        { id: 'b5', type: 'character', text: 'ELENA' },
        { id: 'b6', type: 'dialogue', text: 'Are you ready for the heist?' },
        { id: 'b7', type: 'sceneHeading', text: 'EXT. CITY STREET - NIGHT', sceneNumber: '2' },
        { id: 'b8', type: 'character', text: 'MARCUS' },
        { id: 'b9', type: 'dialogue', text: 'The car is waiting around the corner.' },
        { id: 'b10', type: 'sceneHeading', text: 'INT./EXT. GETAWAY VAN - CONTINUOUS', sceneNumber: '3' },
        { id: 'b11', type: 'character', text: 'DRIVER' },
        { id: 'b12', type: 'dialogue', text: 'Step on it!' },
        { id: 'b13', type: 'character', text: 'ELENA' },
        { id: 'b14', type: 'dialogue', text: 'Go go go now!' },
      ],
    };

    testDocId = 'doc_report_test_123';
    await ResilientStore.saveDocument(
      testDocId,
      projId,
      'Document For Reports',
      mockScreenplay,
      1
    );

    // Create an empty document
    emptyDocId = 'doc_report_test_empty_456';
    await ResilientStore.saveDocument(
      emptyDocId,
      projId,
      'Empty Screenplay',
      {
        version: 1,
        metadata: {
          title: 'Empty Screenplay',
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        },
        content: [],
      },
      1
    );
  });

  afterAll(async () => {
    await server.close();
  });

  describe('GET /api/v1/documents/:id/reports/speaking-cast', () => {
    it('returns speaking cast statistics with character names, word counts, and scene totals', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${testDocId}/reports/speaking-cast`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);

      expect(data.documentId).toBe(testDocId);
      expect(data.totalSpeakingCharacters).toBe(3); // MARCUS, ELENA, DRIVER
      expect(data.totalScriptWords).toBeGreaterThan(15);
      expect(Array.isArray(data.castReport)).toBe(true);

      // Check Marcus (V.O. stripped to clean name MARCUS)
      const marcus = data.castReport.find((c: any) => c.characterName === 'MARCUS');
      expect(marcus).toBeDefined();
      expect(marcus.totalScenes).toBe(2); // Scene 1 and Scene 2
      expect(marcus.totalDialogueBlocks).toBe(2);

      // Check Elena
      const elena = data.castReport.find((c: any) => c.characterName === 'ELENA');
      expect(elena).toBeDefined();
      expect(elena.totalScenes).toBe(2); // Scene 1 and Scene 3
      expect(elena.totalDialogueBlocks).toBe(2);

      // Check Driver
      const driver = data.castReport.find((c: any) => c.characterName === 'DRIVER');
      expect(driver).toBeDefined();
      expect(driver.totalScenes).toBe(1);
      expect(driver.totalDialogueBlocks).toBe(1);

      // Check percentage calculation
      const percentages = data.castReport.map((c: any) => c.percentageOfScript);
      const totalPct = percentages.reduce((acc: number, val: number) => acc + val, 0);
      expect(totalPct).toBeCloseTo(100, 0);
    });

    it('handles empty documents gracefully without dividing by zero', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${emptyDocId}/reports/speaking-cast`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.totalSpeakingCharacters).toBe(0);
      expect(data.totalScriptWords).toBe(0);
      expect(data.castReport).toEqual([]);
    });

    it('returns 404 when querying reports for a non-existent document', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/documents/non_existent_doc_id/reports/speaking-cast',
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(404);
      const data = JSON.parse(res.body);
      expect(data.error).toBe('Document not found');
    });
  });

  describe('GET /api/v1/documents/:id/reports/locations', () => {
    it('aggregates unique locations and categorizes INT, EXT, and INT/EXT correctly', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${testDocId}/reports/locations`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);

      expect(data.documentId).toBe(testDocId);
      expect(data.totalUniqueLocations).toBe(3);
      expect(Array.isArray(data.locations)).toBe(true);

      const coffeeShop = data.locations.find((l: any) => l.location.includes('COFFEE SHOP'));
      expect(coffeeShop).toBeDefined();
      expect(coffeeShop.settingType).toBe('INT');
      expect(coffeeShop.totalOccurrences).toBe(1);
      expect(coffeeShop.scenes[0].sceneNumber).toBe('1');

      const street = data.locations.find((l: any) => l.location.includes('CITY STREET'));
      expect(street).toBeDefined();
      expect(street.settingType).toBe('EXT');
      expect(street.totalOccurrences).toBe(1);

      const van = data.locations.find((l: any) => l.location.includes('GETAWAY VAN'));
      expect(van).toBeDefined();
      expect(van.settingType).toBe('INT/EXT');
      expect(van.totalOccurrences).toBe(1);
    });

    it('handles empty document locations cleanly', async () => {
      const res = await server.inject({
        method: 'GET',
        url: `/api/v1/documents/${emptyDocId}/reports/locations`,
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(200);
      const data = JSON.parse(res.body);
      expect(data.totalUniqueLocations).toBe(0);
      expect(data.locations).toEqual([]);
    });

    it('returns 404 for locations report when document does not exist', async () => {
      const res = await server.inject({
        method: 'GET',
        url: '/api/v1/documents/non_existent_doc_id/reports/locations',
        headers: { authorization: `Bearer ${ownerToken}` },
      });

      expect(res.statusCode).toBe(404);
      const data = JSON.parse(res.body);
      expect(data.error).toBe('Document not found');
    });
  });
});
