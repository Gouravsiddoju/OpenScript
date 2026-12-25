import { describe, it, expect } from 'vitest';
import {
  isPlaceholderTitle,
  cleanAuthorValue,
  sanitizeDocumentMetadata,
  ResilientStore,
} from '../services/store.service';

describe('Document & project metadata consistency', () => {
  it('identifies placeholder titles accurately', () => {
    expect(isPlaceholderTitle('')).toBe(true);
    expect(isPlaceholderTitle(null)).toBe(true);
    expect(isPlaceholderTitle('Untitled Screenplay')).toBe(true);
    expect(isPlaceholderTitle('untitled')).toBe(true);
    expect(isPlaceholderTitle('Screenplay Project')).toBe(true);
    expect(isPlaceholderTitle('chai & chapters')).toBe(false);
    expect(isPlaceholderTitle('CITY OF STARS')).toBe(false);
  });

  it('cleans repeated prefixes, template suffixes, and leaked descriptions from author values', () => {
    expect(cleanAuthorValue('Screenplay by Gourav Siddarth Siddoju')).toBe('Gourav Siddarth Siddoju');
    expect(cleanAuthorValue('Screenplay by Screenplay by Gourav Siddarth Siddoju')).toBe('Gourav Siddarth Siddoju');
    expect(cleanAuthorValue('Written by Alice Writer (feature)')).toBe('Alice Writer');
    expect(cleanAuthorValue('Imported screenplay (Fountain / Highland)')).toBe('');
    expect(cleanAuthorValue('Synchronized screenplay project')).toBe('');
    expect(cleanAuthorValue('Collaborative Screenplay')).toBe('');
    expect(cleanAuthorValue('Unknown Author')).toBe('');
    expect(cleanAuthorValue('Scrivener Import')).toBe('');
    expect(cleanAuthorValue('Screenplay Import')).toBe('');
    expect(cleanAuthorValue('Author Name')).toBe('');
  });

  it('sanitizes document metadata using parent project name and owner display name fallbacks', () => {
    const result = sanitizeDocumentMetadata(
      {
        schemaVersion: 2,
        metadata: {
          title: 'Untitled Screenplay',
          authors: ['Screenplay by Gourav Siddarth Siddoju'],
        },
        content: [],
      },
      'chai & chapters',
      'Gourav Siddarth Siddoju'
    );

    expect(result.title).toBe('chai & chapters');
    expect(result.contentJson.metadata.title).toBe('chai & chapters');
    expect(result.contentJson.metadata.authors).toEqual(['Gourav Siddarth Siddoju']);

    const importFallback = sanitizeDocumentMetadata(
      {
        schemaVersion: 2,
        metadata: {
          title: 'Untitled Screenplay',
          authors: ['Imported screenplay (Fountain / Highland)'],
        },
        content: [],
      },
      'CITY OF STARS',
      'Sreethan'
    );

    expect(importFallback.title).toBe('CITY OF STARS');
    expect(importFallback.contentJson.metadata.authors).toEqual(['Sreethan']);
  });

  it('preserves parent project title in saveYjsState, saveDocument, updateProject, and listProjects', async () => {
    const user = await ResilientStore.createUser(
      `meta-${Date.now()}@example.com`,
      'hashed-password',
      'Sreethan Test'
    );
    const project = await ResilientStore.createProject(
      'chai & chapters',
      'Imported screenplay (Fountain / Highland)',
      user.id
    );

    // 1. saveYjsState creates doc with parent project title instead of Untitled Screenplay
    await ResilientStore.saveYjsState(project.id, 'AQI=', {
      schemaVersion: 2,
      metadata: {
        title: 'Untitled Screenplay',
        authors: ['Imported screenplay (Fountain / Highland)'],
      },
      content: [],
    });

    const docAfterYjs = await ResilientStore.getDocument(project.id);
    expect(docAfterYjs?.title).toBe('chai & chapters');
    expect(docAfterYjs?.contentJson?.metadata?.title).toBe('chai & chapters');
    expect(docAfterYjs?.contentJson?.metadata?.authors).toEqual(['Sreethan Test']);

    // 2. saveDocument keeps parent project name if incoming title is placeholder
    await ResilientStore.saveDocument(
      project.id,
      project.id,
      'Untitled Screenplay',
      {
        schemaVersion: 2,
        metadata: {
          title: 'Untitled Screenplay',
          authors: ['Screenplay by Screenplay by Sreethan Test'],
        },
        content: [],
      },
      1,
      user.id
    );
    const docAfterSave = await ResilientStore.getDocument(project.id);
    expect(docAfterSave?.title).toBe('chai & chapters');
    expect(docAfterSave?.contentJson?.metadata?.authors).toEqual(['Sreethan Test']);

    // 3. listProjects exposes clean author & ownerDisplayName
    const listed = await ResilientStore.listProjects(user.id);
    const listedProj = listed.find((p: any) => p.id === project.id) as any;
    expect(listedProj?.name).toBe('chai & chapters');
    expect(listedProj?.author).toBe('Sreethan Test');
    expect(listedProj?.ownerDisplayName).toBe('Sreethan Test');

    // 4. updateProject syncs non-placeholder rename to child docs
    await ResilientStore.updateProject(project.id, 'CHAI & CHAPTERS v2', 'Screenplay by Sreethan Test');
    const docAfterRename = await ResilientStore.getDocument(project.id);
    expect(docAfterRename?.title).toBe('CHAI & CHAPTERS v2');
    expect(docAfterRename?.contentJson?.metadata?.title).toBe('CHAI & CHAPTERS v2');

    // Cleanup
    await ResilientStore.deleteProject(project.id);
  });

  it('returns zero metrics for projects without any document row yet', async () => {
    const user = await ResilientStore.createUser(
      `empty-${Date.now()}@example.com`,
      'hashed-password',
      'Sreethan Empty'
    );
    const emptyProj = await ResilientStore.createProject(
      'CITY OF STARS',
      'Imported screenplay (Fountain / Highland)',
      user.id
    );

    const listed = await ResilientStore.listProjects(user.id);
    const found = listed.find((p: any) => p.id === emptyProj.id) as any;
    expect(found?.name).toBe('CITY OF STARS');
    expect(found?.author).toBe('Sreethan Empty');
    expect(found?.ownerDisplayName).toBe('Sreethan Empty');
    expect(found?.sceneCount).toBe(0);
    expect(found?.wordCount).toBe(0);
    expect(found?.pageCount).toBe(0);

    await ResilientStore.deleteProject(emptyProj.id);
  });
});
