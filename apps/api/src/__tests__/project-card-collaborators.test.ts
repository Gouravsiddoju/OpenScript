import { describe, expect, it } from 'vitest';
import { ResilientStore } from '../services/store.service';

describe('project card collaborators', () => {
  it('returns only the owner and members of each visible project', async () => {
    const owner = await ResilientStore.createUser('card-owner@example.com', 'test-hash', 'Card Owner');
    const member = await ResilientStore.createUser('card-member@example.com', 'test-hash', 'Card Member');
    const other = await ResilientStore.createUser('card-other@example.com', 'test-hash', 'Other Writer');
    const project = await ResilientStore.createProject('Shared project', '', owner.id);
    const privateProject = await ResilientStore.createProject('Private project', '', other.id);
    await ResilientStore.addCollaborator(project.id, member.email, 'co-writer', owner.id);
    const projects = await ResilientStore.listProjects(owner.id);
    const shared = projects.find((p) => p.id === project.id);
    expect(shared?.cardCollaborators).toEqual([
      { id: owner.id, displayName: 'Card Owner' },
      { id: member.id, displayName: 'Card Member' },
    ]);
    expect(projects.some((p) => p.id === privateProject.id)).toBe(false);
  });
});
