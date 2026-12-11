import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';

export const DATA_DIR = path.resolve(import.meta.dirname, '..', 'data');
export const DB_PATH = path.join(DATA_DIR, 'models.db');

let dbInstance: DatabaseSync | null = null;

export function getDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -64000;
  `);
  initSchema(db);
  dbInstance = db;
  return db;
}

export function initSchema(db: DatabaseSync): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS models (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      btih TEXT NOT NULL UNIQUE,
      btmh TEXT,
      org TEXT NOT NULL,
      repo TEXT NOT NULL,
      full_name TEXT NOT NULL,
      commit_sha TEXT,
      shard TEXT NOT NULL,
      magnet TEXT NOT NULL,
      webseed TEXT,
      is_btv2 INTEGER NOT NULL DEFAULT 0,
      lab_tier TEXT NOT NULL,
      lab_group TEXT NOT NULL,
      family TEXT NOT NULL,
      category TEXT NOT NULL,
      format TEXT NOT NULL,
      quant TEXT,
      params_b REAL,
      active_params_b REAL,
      is_moe INTEGER NOT NULL DEFAULT 0,
      size_bucket TEXT NOT NULL,
      est_ram_gb REAL,
      compat_macos_arm TEXT NOT NULL,
      compat_macos_intel TEXT NOT NULL,
      compat_linux_cuda TEXT NOT NULL,
      compat_linux_cpu TEXT NOT NULL,
      compat_windows TEXT NOT NULL,
      auto_runnable INTEGER NOT NULL DEFAULT 0,
      recommended_runtime TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_models_org ON models(org);
    CREATE INDEX IF NOT EXISTS idx_models_lab_tier ON models(lab_tier);
    CREATE INDEX IF NOT EXISTS idx_models_lab_group ON models(lab_group);
    CREATE INDEX IF NOT EXISTS idx_models_family ON models(family);
    CREATE INDEX IF NOT EXISTS idx_models_category ON models(category);
    CREATE INDEX IF NOT EXISTS idx_models_format ON models(format);
    CREATE INDEX IF NOT EXISTS idx_models_shard ON models(shard);
    CREATE INDEX IF NOT EXISTS idx_models_size_bucket ON models(size_bucket);
    CREATE INDEX IF NOT EXISTS idx_models_params ON models(params_b);
    CREATE INDEX IF NOT EXISTS idx_models_ram ON models(est_ram_gb);
    CREATE INDEX IF NOT EXISTS idx_models_macos_arm ON models(compat_macos_arm);
    CREATE INDEX IF NOT EXISTS idx_models_linux_cuda ON models(compat_linux_cuda);
    CREATE INDEX IF NOT EXISTS idx_models_auto_runnable ON models(auto_runnable);

    CREATE VIRTUAL TABLE IF NOT EXISTS models_fts USING fts5(
      full_name,
      org,
      repo,
      lab_group,
      family,
      category,
      format,
      quant,
      content='models',
      content_rowid='id',
      tokenize='unicode61'
    );

    CREATE TABLE IF NOT EXISTS index_meta (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS managed_downloads (
      btih TEXT PRIMARY KEY,
      full_name TEXT NOT NULL,
      org TEXT NOT NULL,
      repo TEXT NOT NULL,
      format TEXT NOT NULL,
      magnet TEXT NOT NULL,
      download_dir TEXT NOT NULL,
      auto_setup INTEGER NOT NULL DEFAULT 1,
      setup_status TEXT NOT NULL DEFAULT 'queued',
      setup_message TEXT,
      local_model_id TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);

  // Safe schema migrations for disk size & live tracker peer stats
  const existingCols = new Set(
    (db.prepare(`PRAGMA table_info(models)`).all() as Array<{ name: string }>).map((c) => c.name)
  );
  const migrations: Array<[string, string]> = [
    ['disk_size_bytes', 'INTEGER'],
    ['file_count', 'INTEGER'],
    ['size_fetched_at', 'INTEGER'],
    ['seeders', 'INTEGER'],
    ['leechers', 'INTEGER'],
    ['snatched', 'INTEGER'],
    ['scraped_at', 'INTEGER'],
    ['license', 'TEXT'],
    ['hf_likes', 'INTEGER'],
    ['hf_downloads', 'INTEGER'],
  ];
  for (const [col, def] of migrations) {
    if (!existingCols.has(col)) {
      db.exec(`ALTER TABLE models ADD COLUMN ${col} ${def};`);
    }
  }
  db.exec(`
    CREATE INDEX IF NOT EXISTS idx_models_disk_size ON models(disk_size_bytes);
    CREATE INDEX IF NOT EXISTS idx_models_seeders ON models(seeders);
  `);
}

export interface ModelQueryParams {
  q?: string;
  lab_tier?: string[];
  lab_group?: string[];
  org?: string[];
  family?: string[];
  category?: string[];
  format?: string[];
  shard?: string[];
  size_bucket?: string[];
  os?: string;
  os_level?: 'native' | 'compatible';
  max_ram_gb?: number;
  auto_runnable?: boolean;
  is_moe?: boolean;
  is_btv2?: boolean;
  min_seeders?: number;
  sort?: string;
  page?: number;
  limit?: number;
}

function buildWhereClause(params: ModelQueryParams): { whereSql: string; bindings: (string | number)[]; useFts: boolean } {
  const clauses: string[] = [];
  const bindings: (string | number)[] = [];
  let useFts = false;

  if (params.q && params.q.trim()) {
    const raw = params.q.trim();
    // Sanitize for FTS5 prefix search: split words, wrap each in quotes + *
    const tokens = raw
      .replace(/['"*():^]/g, ' ')
      .split(/\s+/)
      .filter((t) => t.length > 0);
    if (tokens.length > 0) {
      useFts = true;
      const ftsQuery = tokens.map((t) => `"${t}"*`).join(' AND ');
      clauses.push(`m.id IN (SELECT rowid FROM models_fts WHERE models_fts MATCH ?)`);
      bindings.push(ftsQuery);
    }
  }

  const addIn = (col: string, vals?: string[]) => {
    if (!vals || vals.length === 0) return;
    const placeholders = vals.map(() => '?').join(', ');
    clauses.push(`m.${col} IN (${placeholders})`);
    bindings.push(...vals);
  };

  addIn('lab_tier', params.lab_tier);
  addIn('lab_group', params.lab_group);
  addIn('org', params.org);
  addIn('family', params.family);
  addIn('category', params.category);
  addIn('format', params.format);
  addIn('shard', params.shard);
  addIn('size_bucket', params.size_bucket);

  if (params.os) {
    const osMap: Record<string, string> = {
      macos_arm: 'compat_macos_arm',
      macos_intel: 'compat_macos_intel',
      linux_cuda: 'compat_linux_cuda',
      linux_cpu: 'compat_linux_cpu',
      windows: 'compat_windows',
    };
    const col = osMap[params.os];
    if (col) {
      if (params.os_level === 'native') {
        clauses.push(`m.${col} = 'native'`);
      } else {
        clauses.push(`m.${col} IN ('native', 'supported')`);
      }
    }
  }

  if (params.max_ram_gb && params.max_ram_gb > 0) {
    clauses.push(`m.est_ram_gb IS NOT NULL AND m.est_ram_gb <= ?`);
    bindings.push(params.max_ram_gb);
  }

  if (params.auto_runnable) {
    clauses.push(`m.auto_runnable = 1`);
  }

  if (params.is_moe) {
    clauses.push(`m.is_moe = 1`);
  }

  if (params.is_btv2) {
    clauses.push(`m.is_btv2 = 1`);
  }

  if (params.min_seeders && params.min_seeders > 0) {
    clauses.push(`COALESCE(m.seeders, 0) >= ?`);
    bindings.push(params.min_seeders);
  }

  const whereSql = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
  return { whereSql, bindings, useFts };
}

export function queryModels(params: ModelQueryParams) {
  const db = getDb();
  const page = Math.max(1, params.page || 1);
  const limit = Math.min(100, Math.max(12, params.limit || 36));
  const offset = (page - 1) * limit;

  const { whereSql, bindings } = buildWhereClause(params);

  let orderBy = `ORDER BY CASE m.lab_tier WHEN 'official' THEN 0 WHEN 'quantizer' THEN 1 ELSE 2 END, m.auto_runnable DESC, m.shard DESC, COALESCE(m.params_b, -1) DESC, m.full_name ASC`;
  switch (params.sort) {
    case 'newest':
      orderBy = `ORDER BY m.shard DESC, CASE m.lab_tier WHEN 'official' THEN 0 WHEN 'quantizer' THEN 1 ELSE 2 END, m.full_name ASC`;
      break;
    case 'params_desc':
      orderBy = `ORDER BY COALESCE(m.params_b, -1) DESC, m.full_name ASC`;
      break;
    case 'params_asc':
      orderBy = `ORDER BY CASE WHEN m.params_b IS NULL THEN 1 ELSE 0 END, m.params_b ASC, m.full_name ASC`;
      break;
    case 'ram_asc':
      orderBy = `ORDER BY CASE WHEN m.est_ram_gb IS NULL THEN 1 ELSE 0 END, m.est_ram_gb ASC, m.full_name ASC`;
      break;
    case 'name_asc':
      orderBy = `ORDER BY m.full_name ASC`;
      break;
    case 'mac_ready':
      orderBy = `ORDER BY m.auto_runnable DESC, CASE m.compat_macos_arm WHEN 'native' THEN 0 WHEN 'supported' THEN 1 ELSE 2 END, CASE m.lab_tier WHEN 'official' THEN 0 WHEN 'quantizer' THEN 1 ELSE 2 END, COALESCE(m.params_b, 0) DESC`;
      break;
    case 'seeders_desc':
      orderBy = `ORDER BY COALESCE(m.seeders, -1) DESC, COALESCE(m.leechers, -1) DESC, m.full_name ASC`;
      break;
    case 'disk_asc':
      orderBy = `ORDER BY CASE WHEN m.disk_size_bytes IS NULL THEN 1 ELSE 0 END, m.disk_size_bytes ASC, m.full_name ASC`;
      break;
    case 'disk_desc':
      orderBy = `ORDER BY COALESCE(m.disk_size_bytes, -1) DESC, m.full_name ASC`;
      break;
  }

  const countRow = db
    .prepare(`SELECT COUNT(*) as total FROM models m ${whereSql}`)
    .get(...bindings) as { total: number };

  const items = db
    .prepare(`SELECT m.* FROM models m ${whereSql} ${orderBy} LIMIT ? OFFSET ?`)
    .all(...bindings, limit, offset);

  return {
    total: countRow?.total || 0,
    page,
    limit,
    totalPages: Math.ceil((countRow?.total || 0) / limit),
    items,
  };
}

export function getFacets(params: ModelQueryParams) {
  const db = getDb();
  const { whereSql, bindings } = buildWhereClause(params);

  const runFacet = (col: string, limit = 40) =>
    db
      .prepare(
        `SELECT ${col} as value, COUNT(*) as count FROM models m ${whereSql} GROUP BY ${col} ORDER BY count DESC LIMIT ?`
      )
      .all(...bindings, limit) as { value: string; count: number }[];

  const officialLabs = db
    .prepare(
      `SELECT m.lab_group as value, COUNT(*) as count FROM models m ${
        whereSql ? `${whereSql} AND m.lab_tier = 'official'` : `WHERE m.lab_tier = 'official'`
      } GROUP BY m.lab_group ORDER BY count DESC LIMIT 40`
    )
    .all(...bindings) as { value: string; count: number }[];

  const quantizerLabs = db
    .prepare(
      `SELECT m.lab_group as value, COUNT(*) as count FROM models m ${
        whereSql ? `${whereSql} AND m.lab_tier = 'quantizer'` : `WHERE m.lab_tier = 'quantizer'`
      } GROUP BY m.lab_group ORDER BY count DESC LIMIT 25`
    )
    .all(...bindings) as { value: string; count: number }[];

  const osSummary = db
    .prepare(
      `SELECT
        SUM(CASE WHEN m.compat_macos_arm = 'native' THEN 1 ELSE 0 END) as macos_arm_native,
        SUM(CASE WHEN m.compat_macos_arm IN ('native', 'supported') THEN 1 ELSE 0 END) as macos_arm_compat,
        SUM(CASE WHEN m.compat_macos_intel IN ('native', 'supported') THEN 1 ELSE 0 END) as macos_intel_compat,
        SUM(CASE WHEN m.compat_linux_cuda = 'native' THEN 1 ELSE 0 END) as linux_cuda_native,
        SUM(CASE WHEN m.compat_linux_cpu IN ('native', 'supported') THEN 1 ELSE 0 END) as linux_cpu_compat,
        SUM(CASE WHEN m.compat_windows IN ('native', 'supported') THEN 1 ELSE 0 END) as windows_compat,
        SUM(m.auto_runnable) as auto_runnable,
        SUM(m.is_moe) as moe_count,
        COUNT(*) as total
      FROM models m ${whereSql}`
    )
    .get(...bindings);

  return {
    lab_tiers: runFacet('lab_tier', 10),
    official_labs: officialLabs,
    quantizer_labs: quantizerLabs,
    families: runFacet('family', 35),
    categories: runFacet('category', 20),
    formats: runFacet('format', 20),
    size_buckets: runFacet('size_bucket', 10),
    shards: runFacet('shard', 20),
    os_summary: osSummary,
  };
}

export function getModelByBtih(btih: string) {
  const db = getDb();
  return db.prepare(`SELECT * FROM models WHERE btih = ?`).get(btih);
}

export function getRelatedModels(org: string, repo: string, family: string, excludeBtih: string) {
  const db = getDb();
  // Find other formats/quants of similar repo name or same org
  const baseToken = repo
    .replace(/-(gguf|mlx|awq|gptq|fp8|nvfp4|exl2|onnx|bf16|fp16|q\d.*|4bit|8bit)$/i, '')
    .replace(/['"*():^]/g, ' ')
    .trim();

  if (baseToken.length >= 4) {
    const tokens = baseToken.split(/[-_\s]+/).filter((t) => t.length >= 2).slice(0, 3);
    if (tokens.length > 0) {
      const ftsQ = tokens.map((t) => `"${t}"*`).join(' AND ');
      try {
        const rows = db
          .prepare(
            `SELECT m.* FROM models m
             WHERE m.id IN (SELECT rowid FROM models_fts WHERE models_fts MATCH ?)
               AND m.btih != ?
             ORDER BY m.auto_runnable DESC, CASE m.lab_tier WHEN 'official' THEN 0 WHEN 'quantizer' THEN 1 ELSE 2 END
             LIMIT 8`
          )
          .all(ftsQ, excludeBtih);
        if (rows.length > 0) return rows;
      } catch {
        // fallback below
      }
    }
  }

  return db
    .prepare(
      `SELECT * FROM models WHERE org = ? AND btih != ? ORDER BY auto_runnable DESC, shard DESC LIMIT 6`
    )
    .all(org, excludeBtih);
}

export function getIndexMeta(): Record<string, string> {
  const db = getDb();
  const rows = db.prepare(`SELECT key, value FROM index_meta`).all() as { key: string; value: string }[];
  const out: Record<string, string> = {};
  for (const r of rows) out[r.key] = r.value;
  return out;
}

export function setIndexMeta(key: string, value: string): void {
  const db = getDb();
  db.prepare(`INSERT OR REPLACE INTO index_meta (key, value) VALUES (?, ?)`).run(key, value);
}
