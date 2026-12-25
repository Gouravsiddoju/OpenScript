import * as dbSchema from '@openscript/database';
import { is, Table } from 'drizzle-orm';
import { getTableConfig } from 'drizzle-orm/pg-core';

export interface DeclaredTableSchema {
  tableName: string;
  columns: string[];
}

export interface SchemaParityResult {
  status: 'ok' | 'drift' | 'offline';
  missingTables: string[];
  missingColumns: string[];
  missingCount: number;
  checkedAt: string;
}

let cachedSchemaHealth: SchemaParityResult = {
  status: 'offline',
  missingTables: [],
  missingColumns: [],
  missingCount: 0,
  checkedAt: new Date(0).toISOString(),
};

/**
 * Dynamically inspects every Drizzle pgTable exported from @openscript/database
 * so schema parity checks never rely on stale hardcoded table or column lists.
 */
export function getDeclaredDatabaseSchema(): DeclaredTableSchema[] {
  const tables: DeclaredTableSchema[] = [];
  const seen = new Set<string>();

  for (const exported of Object.values(dbSchema)) {
    if (!exported || typeof exported !== 'object') continue;
    if (!is(exported as object, Table)) continue;
    try {
      const cfg = getTableConfig(exported as any);
      if (!cfg?.name || seen.has(cfg.name)) continue;
      seen.add(cfg.name);
      tables.push({
        tableName: cfg.name,
        columns: cfg.columns.map((c) => c.name).sort(),
      });
    } catch {
      // Ignore non-pgTable exports
    }
  }

  return tables.sort((a, b) => a.tableName.localeCompare(b.tableName));
}

/**
 * Compares live PostgreSQL information_schema.columns against @openscript/database.
 * Caches a non-sensitive summary for /api/v1/health.
 */
export async function verifyDatabaseSchemaParity(): Promise<SchemaParityResult> {
  const checkedAt = new Date().toISOString();
  try {
    const declared = getDeclaredDatabaseSchema();
    const rows = (await dbSchema.queryClient`
      SELECT table_name, column_name
      FROM information_schema.columns
      WHERE table_schema = 'public'
    `) as Array<{ table_name: string; column_name: string }>;

    const liveTables = new Set<string>();
    const liveColumns = new Set<string>();
    for (const row of rows) {
      liveTables.add(row.table_name);
      liveColumns.add(`${row.table_name}.${row.column_name}`);
    }

    const missingTables: string[] = [];
    const missingColumns: string[] = [];
    for (const table of declared) {
      if (!liveTables.has(table.tableName)) {
        missingTables.push(table.tableName);
        continue;
      }
      for (const col of table.columns) {
        const key = `${table.tableName}.${col}`;
        if (!liveColumns.has(key)) {
          missingColumns.push(key);
        }
      }
    }

    const missingCount = missingTables.length + missingColumns.length;
    const result: SchemaParityResult = {
      status: missingCount === 0 ? 'ok' : 'drift',
      missingTables,
      missingColumns,
      missingCount,
      checkedAt,
    };
    cachedSchemaHealth = result;

    if (missingCount > 0) {
      console.error('[SchemaGuard] Database schema drift detected!', {
        missingTables,
        missingColumns,
      });
    } else {
      console.log(
        `[SchemaGuard] Database schema parity verified (${declared.length} tables OK).`
      );
    }

    return result;
  } catch (err: any) {
    cachedSchemaHealth = {
      status: 'offline',
      missingTables: [],
      missingColumns: [],
      missingCount: 0,
      checkedAt,
    };
    console.warn('[SchemaGuard] Skipped schema parity check (DB offline):', err?.message || err);
    return cachedSchemaHealth;
  }
}

export function getCachedSchemaHealth(): { status: 'ok' | 'drift' | 'offline'; missingCount: number } {
  return {
    status: cachedSchemaHealth.status,
    missingCount: cachedSchemaHealth.missingCount,
  };
}
