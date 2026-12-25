import { describe, it, expect } from 'vitest';
import { readFileSync, readdirSync } from 'fs';
import { resolve } from 'path';
import {
  isPlaceholderTitle,
  resolveCanonicalTitle,
  normalizeAuthorName,
  sanitizeDocumentMetadata,
} from '@openscript/screenplay-schema';
import { getDeclaredDatabaseSchema } from '../services/schemaGuard.service';

const REPO_ROOT = resolve(__dirname, '../../../..');

function readRepoFile(relPath: string): string {
  return readFileSync(resolve(REPO_ROOT, relPath), 'utf-8');
}

describe('Preventive CI Guardrails (Schema Parity & Metadata Integrity)', () => {
  it('ensures every table and column in @openscript/database schema is covered by migrations or ensureAdminSchema()', () => {
    const declared = getDeclaredDatabaseSchema();
    expect(declared.length).toBeGreaterThanOrEqual(15);

    const migrationsDir = resolve(REPO_ROOT, 'packages/database/src/migrations');
    const migrationSql = readdirSync(migrationsDir)
      .filter((f) => f.endsWith('.sql'))
      .sort()
      .map((f) => readFileSync(resolve(migrationsDir, f), 'utf-8'))
      .join('\n');

    const storeSrc = readRepoFile('apps/api/src/services/store.service.ts');
    const ensureStart = storeSrc.indexOf('static async ensureAdminSchema()');
    const ensureEnd = storeSrc.indexOf('static isDatabaseConnected()', ensureStart);
    expect(ensureStart).toBeGreaterThan(-1);
    expect(ensureEnd).toBeGreaterThan(ensureStart);
    const ensureSql = storeSrc.slice(ensureStart, ensureEnd);

    const combinedDdl = `${migrationSql}\n${ensureSql}`.toLowerCase();
    const missingTables: string[] = [];
    const missingColumns: string[] = [];

    for (const table of declared) {
      const tbl = table.tableName.toLowerCase();
      const hasTable =
        combinedDdl.includes(`create table if not exists "${tbl}"`) ||
        combinedDdl.includes(`create table "${tbl}"`) ||
        combinedDdl.includes(`create table if not exists ${tbl}`) ||
        combinedDdl.includes(`create table ${tbl}`);

      if (!hasTable) {
        missingTables.push(table.tableName);
        continue;
      }

      for (const col of table.columns) {
        const c = col.toLowerCase();
        // Match quoted column declaration inside CREATE TABLE or ALTER TABLE ADD COLUMN
        const colDeclared = combinedDdl.includes(`"${c}"`);
        if (!colDeclared) {
          missingColumns.push(`${table.tableName}.${col}`);
        }
      }
    }

    expect(
      { missingTables, missingColumns },
      'Every Drizzle table/column in packages/database/src/schema.ts must be added to a SQL migration or ensureAdminSchema()'
    ).toEqual({ missingTables: [], missingColumns: [] });
  });

  it('prevents placeholder author strings and leaked descriptions from returning in production code', () => {
    const importerSrc = readRepoFile('apps/web/src/utils/importer.ts');
    expect(importerSrc).not.toMatch(/['"]Unknown Author['"]/);
    expect(importerSrc).not.toMatch(/['"]Scrivener Import['"]/);
    expect(importerSrc).not.toMatch(/['"]Screenplay Import['"]/);
    expect(importerSrc).not.toMatch(/Author:\s*Scrivener Import/);

    const appSrc = readRepoFile('apps/web/src/App.tsx');
    expect(appSrc).not.toContain('Synchronized screenplay project');
    expect(appSrc).not.toContain('Imported screenplay (');
    expect(appSrc).not.toContain('description: `Screenplay by ${titleMetadata.author}`');

    const projectStoreSrc = readRepoFile('apps/web/src/utils/projectStore.ts');
    expect(projectStoreSrc).not.toContain('cached?.sceneCount || 1');

    const docRoutesSrc = readRepoFile('apps/api/src/routes/documents.routes.ts');
    expect(docRoutesSrc).not.toMatch(/authors:\s*\[\s*['"]Writer['"]\s*\]/);

    const storeSrc = readRepoFile('apps/api/src/services/store.service.ts');
    const saveYjsStart = storeSrc.indexOf('static async saveYjsState(');
    const saveYjsEnd = storeSrc.indexOf('// ---- COLLABORATORS ----', saveYjsStart);
    const saveYjsSrc = storeSrc.slice(saveYjsStart, saveYjsEnd);
    expect(saveYjsSrc).not.toMatch(/await db\.insert\(documents\)\.values\(\{[\s\S]*?title:\s*'Untitled Screenplay'/);
  });

  it('offsets fixed studio overlays by --studio-banner-height so banners never clip header/toolbar/drawers', () => {
    const appSrc = readRepoFile('apps/web/src/App.tsx');
    expect(appSrc).toContain('--studio-banner-height');
    expect(appSrc).not.toMatch(/fixed inset-0 top-11/);
    expect(appSrc).not.toMatch(/fixed top-11 bottom-0/);
    expect(appSrc).not.toMatch(/fixed right-4 sm:right-5 top-14 sm:top-16/);

    const editorSrc = readRepoFile('apps/web/src/components/ScreenplayEditor.tsx');
    expect(editorSrc).toContain('calc(var(--studio-banner-height, 0px) + 54px)');
    expect(editorSrc).not.toMatch(/top:\s*isHeaderVisible\s*\?\s*54\s*:\s*14/);

    const notesSrc = readRepoFile('apps/web/src/components/ScriptNotesPanel.tsx');
    expect(notesSrc).toContain('--studio-banner-height');
    const shareSrc = readRepoFile('apps/web/src/components/WordShareSidebar.tsx');
    expect(shareSrc).toContain('--studio-banner-height');
    const sprintSrc = readRepoFile('apps/web/src/components/SprintWidget.tsx');
    expect(sprintSrc).toContain('--studio-banner-height');
  });

  it('keeps @openscript/screenplay-schema metadata normalizers as single source of truth', () => {
    expect(isPlaceholderTitle('Untitled Screenplay')).toBe(true);
    expect(isPlaceholderTitle('chai & chapters')).toBe(false);
    expect(resolveCanonicalTitle('Untitled Screenplay', 'chai & chapters')).toBe('chai & chapters');
    expect(normalizeAuthorName('Screenplay by Screenplay by Gourav Siddarth Siddoju (feature)')).toBe(
      'Gourav Siddarth Siddoju'
    );
    expect(normalizeAuthorName('Imported screenplay (Fountain / Highland)')).toBe('');
    expect(normalizeAuthorName('Unknown Author')).toBe('');

    const sanitized = sanitizeDocumentMetadata(
      {
        metadata: {
          title: 'Untitled Screenplay',
          authors: ['Screenplay by Imported screenplay (Fountain / Highland)'],
        },
        content: [],
      },
      'CITY OF STARS',
      'sreethan'
    );
    expect(sanitized.title).toBe('CITY OF STARS');
    expect(sanitized.contentJson.metadata.authors).toEqual(['sreethan']);
  });
});
