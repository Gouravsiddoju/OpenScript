import { describe, it, expect, beforeAll } from 'vitest';
import { CloudStorageService } from '../apps/api/src/services/cloudStorage.service';
import fs from 'fs';
import path from 'path';

describe('Backend Engine: Cloud & Local Storage Service', () => {
  const testProjectId = 'proj_storage_engine_test';

  beforeAll(() => {
    CloudStorageService.initialize();
  });

  it('reports operational storage status and provider information', () => {
    const status = CloudStorageService.getStatus();
    expect(status).toBeDefined();
    expect(['s3', 'r2', 'minio', 'local']).toContain(status.provider);
    if (!status.configured) {
      expect(status.provider).toBe('local');
      expect(status.localPath).toBeDefined();
    }
  });

  it('saves backups with sanitized filenames and preserves metadata', async () => {
    const unsafeFilename = 'Draft #1: The Heist [Final Revision] / Copy?.fountain';
    const content = 'TITLE: The Heist\nAUTHOR: Scriptwriter';
    const metadata = { version: '2', author: 'Showrunner' };

    const backup = await CloudStorageService.saveBackup(
      testProjectId,
      unsafeFilename,
      content,
      'text/plain',
      metadata
    );

    expect(backup).toBeDefined();
    expect(backup.projectId).toBe(testProjectId);
    expect(backup.size).toBe(content.length);
    // Filename should be sanitized (no special characters like :, #, /, ?, spaces)
    expect(backup.filename).not.toContain(':');
    expect(backup.filename).not.toContain('?');
    expect(backup.filename).not.toContain('/');
    expect(backup.filename).toMatch(/^[a-zA-Z0-9._-]+$/);
    expect(backup.key).toContain(testProjectId);
  });

  it('lists saved backups for a project sorted by lastModified descending', async () => {
    // Save two backups with slight delay
    await CloudStorageService.saveBackup(testProjectId, 'first_save.json', JSON.stringify({ v: 1 }));
    await new Promise((r) => setTimeout(r, 20));
    await CloudStorageService.saveBackup(testProjectId, 'second_save.json', JSON.stringify({ v: 2 }));

    const backups = await CloudStorageService.listBackups(testProjectId);
    expect(backups.length).toBeGreaterThanOrEqual(2);

    // Verify descending order
    for (let i = 0; i < backups.length - 1; i++) {
      expect(new Date(backups[i].lastModified).getTime()).toBeGreaterThanOrEqual(
        new Date(backups[i + 1].lastModified).getTime()
      );
    }
  });

  it('retrieves accurate backup content by key and returns null for non-existent keys', async () => {
    const uniqueContent = JSON.stringify({ key: 'value_content_12345', timestamp: Date.now() });
    const saved = await CloudStorageService.saveBackup(
      testProjectId,
      'retrieval_test.json',
      uniqueContent
    );

    const retrievedBuffer = await CloudStorageService.getBackupContent(saved.key);
    expect(retrievedBuffer).not.toBeNull();
    expect(retrievedBuffer!.toString('utf8')).toBe(uniqueContent);

    // Non-existent key
    const missing = await CloudStorageService.getBackupContent('non_existent_folder/missing_key.json');
    expect(missing).toBeNull();
  });
});
