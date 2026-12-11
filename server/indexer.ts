import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { getDb, getIndexMeta, setIndexMeta } from './db.ts';
import { classifyMagnetEntry } from './classifier.ts';
import { AI_MODELS_DIR } from './hardware.ts';
import { MANAGED_SHARDS_DIR, downloadAndExtractShards, hasShardFiles } from './shards-bootstrap.ts';

export function resolveShardsDir(): string {
  if (process.env.SHARDS_DIR?.trim()) {
    return path.resolve(process.env.SHARDS_DIR.trim());
  }
  try {
    const saved = getIndexMeta().shards_dir;
    if (saved && hasShardFiles(saved)) return saved;
  } catch {
    // db may not be initialized yet
  }
  const candidates = [
    MANAGED_SHARDS_DIR,
    path.join(AI_MODELS_DIR, 'Pirate-Face', 'magnet-index', 'shards'),
    path.join(AI_MODELS_DIR, 'magnet-index', 'shards'),
    path.join(os.homedir(), 'magnet-index', 'shards'),
    path.resolve(import.meta.dirname, '..', 'shards'),
  ];
  for (const c of candidates) {
    if (hasShardFiles(c)) return c;
  }
  return MANAGED_SHARDS_DIR;
}

export const DEFAULT_SHARDS_DIR = resolveShardsDir();

export interface IndexProgress {
  running: boolean;
  stage: string;
  filesProcessed: number;
  totalFiles: number;
  rowsIndexed: number;
  removedCount: number;
  downloadBytes: number;
  downloadTotalBytes: number;
  downloadPct: number;
  durationMs: number;
  error: string | null;
}

export const indexProgress: IndexProgress = {
  running: false,
  stage: 'idle',
  filesProcessed: 0,
  totalFiles: 0,
  rowsIndexed: 0,
  removedCount: 0,
  downloadBytes: 0,
  downloadTotalBytes: 0,
  downloadPct: 0,
  durationMs: 0,
  error: null,
};

function parseMagnetLine(line: string, shard: string) {
  if (!line.startsWith('magnet:?')) return null;
  const queryStr = line.slice('magnet:?'.length);
  const params = new URLSearchParams(queryStr);

  let btih: string | null = null;
  let btmh: string | null = null;
  for (const xt of params.getAll('xt')) {
    if (xt.startsWith('urn:btih:')) btih = xt.slice(9).toLowerCase();
    else if (xt.startsWith('urn:btmh:')) btmh = xt.slice(9).toLowerCase();
  }
  if (!btih) return null;

  const webseed = params.get('ws') || null;
  let org = 'unknown';
  let repo = btih.slice(0, 12);
  let commit_sha: string | null = null;

  if (webseed) {
    try {
      const u = new URL(webseed);
      const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
      // api/ws/<org>/<repo>/<commit>
      if (parts.length >= 4 && parts[0] === 'api' && parts[1] === 'ws') {
        org = decodeURIComponent(parts[2]);
        repo = decodeURIComponent(parts[3]);
        if (parts.length >= 5) commit_sha = parts[4];
      }
    } catch {
      // ignore malformed ws url
    }
  } else {
    const dn = params.get('dn');
    if (dn) {
      const parts = dn.split('/');
      if (parts.length >= 2) {
        org = parts[0];
        repo = parts.slice(1).join('/');
      } else {
        repo = dn;
      }
    }
  }

  return {
    btih,
    btmh,
    org,
    repo,
    commit_sha,
    shard,
    magnet: line,
    webseed,
  };
}

export async function indexShards(shardsDir?: string, opts: { forceDownload?: boolean } = {}): Promise<IndexProgress> {
  if (indexProgress.running) return indexProgress;

  const startedAt = Date.now();
  indexProgress.running = true;
  indexProgress.stage = 'scanning';
  indexProgress.filesProcessed = 0;
  indexProgress.totalFiles = 0;
  indexProgress.rowsIndexed = 0;
  indexProgress.removedCount = 0;
  indexProgress.downloadBytes = 0;
  indexProgress.downloadTotalBytes = 0;
  indexProgress.downloadPct = 0;
  indexProgress.durationMs = 0;
  indexProgress.error = null;

  try {
    let targetDir = shardsDir?.trim() ? path.resolve(shardsDir.trim()) : resolveShardsDir();

    // Auto-bootstrap shards on first run (or explicit remote sync) when no local shards exist!
    if (opts.forceDownload || (!shardsDir?.trim() && !hasShardFiles(targetDir))) {
      targetDir = MANAGED_SHARDS_DIR;
      indexProgress.stage = 'downloading_shards';
      console.log(`[bootstrap] Auto-downloading open-weights magnet shards into ${targetDir} ...`);
      await downloadAndExtractShards(targetDir, ({ downloadedBytes, totalBytes, pct }) => {
        indexProgress.downloadBytes = downloadedBytes;
        indexProgress.downloadTotalBytes = totalBytes;
        indexProgress.downloadPct = pct;
      });
      indexProgress.stage = 'extracting_shards';
      console.log(`[bootstrap] Shards extracted to ${targetDir}`);
    }

    if (!fs.existsSync(targetDir) || !hasShardFiles(targetDir)) {
      throw new Error(`No magnet shard files (YYYY-MM-DD.txt) found in: ${targetDir}`);
    }

    const entries = fs.readdirSync(targetDir).sort();
    const removedFiles = entries.filter((f) => f.startsWith('removed-') && f.endsWith('.txt'));
    const shardFiles = entries.filter((f) => /^\d{4}-\d{2}-\d{2}\.txt$/.test(f));

    // 1. Load removed hashes
    indexProgress.stage = 'loading_removed';
    const removed = new Set<string>();
    for (const file of removedFiles) {
      const content = fs.readFileSync(path.join(targetDir, file), 'utf8');
      for (const line of content.split(/\r?\n/)) {
        const h = line.trim().toLowerCase();
        if (h) removed.add(h);
      }
    }
    indexProgress.removedCount = removed.size;
    indexProgress.totalFiles = shardFiles.length;

    const db = getDb();

    // Clear existing models & FTS index for clean rebuild
    indexProgress.stage = 'indexing';
    db.exec('DELETE FROM models;');

    const insertStmt = db.prepare(`
      INSERT OR REPLACE INTO models (
        btih, btmh, org, repo, full_name, commit_sha, shard, magnet, webseed, is_btv2,
        lab_tier, lab_group, family, category, format, quant, params_b, active_params_b,
        is_moe, size_bucket, est_ram_gb, compat_macos_arm, compat_macos_intel,
        compat_linux_cuda, compat_linux_cpu, compat_windows, auto_runnable, recommended_runtime
      ) VALUES (
        ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?
      )
    `);

    let totalInserted = 0;

    for (const file of shardFiles) {
      const shardName = file.replace(/\.txt$/, '');
      const filePath = path.join(targetDir, file);
      const rl = readline.createInterface({
        input: fs.createReadStream(filePath, { encoding: 'utf8' }),
        crlfDelay: Infinity,
      });

      db.exec('BEGIN TRANSACTION;');
      let batchCount = 0;

      for await (const rawLine of rl) {
        const line = rawLine.trim();
        if (!line) continue;
        const parsed = parseMagnetLine(line, shardName);
        if (!parsed) continue;
        if (removed.has(parsed.btih)) continue;

        const m = classifyMagnetEntry(parsed);
        insertStmt.run(
          m.btih,
          m.btmh,
          m.org,
          m.repo,
          m.full_name,
          m.commit_sha,
          m.shard,
          m.magnet,
          m.webseed,
          m.is_btv2,
          m.lab_tier,
          m.lab_group,
          m.family,
          m.category,
          m.format,
          m.quant,
          m.params_b,
          m.active_params_b,
          m.is_moe,
          m.size_bucket,
          m.est_ram_gb,
          m.compat_macos_arm,
          m.compat_macos_intel,
          m.compat_linux_cuda,
          m.compat_linux_cpu,
          m.compat_windows,
          m.auto_runnable,
          m.recommended_runtime
        );
        totalInserted++;
        batchCount++;
        if (batchCount >= 5000) {
          db.exec('COMMIT; BEGIN TRANSACTION;');
          batchCount = 0;
          indexProgress.rowsIndexed = totalInserted;
        }
      }

      db.exec('COMMIT;');
      indexProgress.filesProcessed++;
      indexProgress.rowsIndexed = totalInserted;
    }

    // Rebuild FTS5 index in one fast pass
    indexProgress.stage = 'building_search_index';
    db.exec(`INSERT INTO models_fts(models_fts) VALUES('rebuild');`);

    const durationMs = Date.now() - startedAt;
    setIndexMeta('last_indexed_at', new Date().toISOString());
    setIndexMeta('shards_dir', targetDir);
    setIndexMeta('shard_files', JSON.stringify(shardFiles));
    setIndexMeta('total_models', String(totalInserted));
    setIndexMeta('removed_hashes', String(removed.size));
    setIndexMeta('index_duration_ms', String(durationMs));

    indexProgress.stage = 'done';
    indexProgress.durationMs = durationMs;
    indexProgress.running = false;
    return indexProgress;
  } catch (err) {
    indexProgress.error = err instanceof Error ? err.message : String(err);
    indexProgress.stage = 'error';
    indexProgress.running = false;
    throw err;
  }
}
