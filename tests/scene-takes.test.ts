import { describe, it, expect } from 'vitest';
import {
  SceneTakeSchema,
  canProposeSceneTakes,
  canFinalizeSceneTake,
} from '../packages/screenplay-schema/src';

describe('Scene Takes & Alternate Cuts Engine', () => {
  const takeId = '11111111-2222-4333-8444-555555555555';

  it('validates SceneTake schema structure and properties', () => {
    const take = SceneTakeSchema.parse({
      id: takeId,
      sceneId: 3,
      takeNumber: 2,
      title: 'Take 2 (More Dramatic Punch)',
      fountainText: 'INT. POLICE INTERROGATION - NIGHT\n\nMiller slams his fist onto the stainless steel table.',
      authorName: 'Co-Writer Dave',
      authorRole: 'co-writer',
      createdAt: new Date().toISOString(),
      isFinalized: false,
    });

    expect(take.id).toBe(takeId);
    expect(take.sceneId).toBe(3);
    expect(take.takeNumber).toBe(2);
    expect(take.title).toContain('Take 2');
    expect(take.isFinalized).toBe(false);
  });

  it('authorizes owners and co-writers to propose alternate scene takes', () => {
    expect(canProposeSceneTakes('owner')).toBe(true);
    expect(canProposeSceneTakes('co-writer')).toBe(true);
    expect(canProposeSceneTakes('commenter')).toBe(false);
    expect(canProposeSceneTakes('reader')).toBe(false);
  });

  it('restricts scene take finalization strictly to the project owner', () => {
    expect(canFinalizeSceneTake('owner')).toBe(true);
    expect(canFinalizeSceneTake('co-writer')).toBe(false);
    expect(canFinalizeSceneTake('commenter')).toBe(false);
    expect(canFinalizeSceneTake('reader')).toBe(false);
  });

  it('marks a winning take as finalized', () => {
    const take = SceneTakeSchema.parse({
      id: takeId,
      sceneId: 3,
      takeNumber: 1,
      title: 'Take 1 (Director Cut)',
      fountainText: 'INT. POLICE INTERROGATION - NIGHT\n\nSilence stretches between them.',
      authorName: 'Owner Lead',
      authorRole: 'owner',
      createdAt: new Date().toISOString(),
      isFinalized: true,
    });

    expect(take.isFinalized).toBe(true);
  });
});
