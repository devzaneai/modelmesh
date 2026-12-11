import cors from 'cors';
import express from 'express';
import fs from 'node:fs';
import path from 'node:path';
import { handleStreamingChat } from './chat-stream.ts';
import { getDb, getFacets, getIndexMeta, getModelByBtih, getRelatedModels, queryModels, type ModelQueryParams } from './db.ts';
import { enrichModelsBatch, fetchRepoSizeAndFiles, scrapeTrackerBatch } from './enrichment.ts';
import { LIBRARY_DIR, getSystemProfile } from './hardware.ts';
import { indexProgress, indexShards, resolveShardsDir } from './indexer.ts';
import { hasShardFiles } from './shards-bootstrap.ts';
import {
  getActiveServerState,
  getMlxInstallStatus,
  installMlxRuntime,
  runAutoSetupCheck,
  scanLocalModels,
  startLocalModel,
  stopActiveServer,
} from './runner.ts';
import {
  getWorkspaceDir,
  listWorkspaceFiles,
  resolveSafePath,
  saveUploadedFileToWorkspace,
  setWorkspaceDir,
} from './workspace-tools.ts';
import {
  addMagnetToTransmission,
  controlTorrent,
  enableTransmissionRpcOnMac,
  getModelDownloadDir,
  getTransmissionConfig,
  getTransmissionStatus,
  listTorrents,
  openMagnetInApp,
  setTorrentFileSelection,
  updateTransmissionConfig,
  upgradeStuckMagnetToTorrent,
} from './transmission.ts';
import { cancelTurboJob, listTurboJobs, startTurboDirectToSeed } from './turbo-download.ts';

const PORT = Number(process.env.PORT || 4321);
const app = express();

app.use(cors());
app.use(express.json({ limit: '50mb' }));

function parseList(val: unknown): string[] | undefined {
  if (!val) return undefined;
  if (Array.isArray(val)) {
    const out = val.flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean);
    return out.length ? out : undefined;
  }
  const out = String(val)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  return out.length ? out : undefined;
}

function parseQueryParams(q: Record<string, unknown>): ModelQueryParams {
  return {
    q: q.q ? String(q.q) : undefined,
    lab_tier: parseList(q.lab_tier),
    lab_group: parseList(q.lab_group),
    org: parseList(q.org),
    family: parseList(q.family),
    category: parseList(q.category),
    format: parseList(q.format),
    shard: parseList(q.shard),
    size_bucket: parseList(q.size_bucket),
    os: q.os ? String(q.os) : undefined,
    os_level: q.os_level === 'native' ? 'native' : q.os_level === 'compatible' ? 'compatible' : undefined,
    max_ram_gb: q.max_ram_gb ? Number(q.max_ram_gb) : undefined,
    auto_runnable: q.auto_runnable === 'true' || q.auto_runnable === '1',
    is_moe: q.is_moe === 'true' || q.is_moe === '1',
    is_btv2: q.is_btv2 === 'true' || q.is_btv2 === '1',
    min_seeders: q.min_seeders ? Number(q.min_seeders) : undefined,
    sort: q.sort ? String(q.sort) : undefined,
    page: q.page ? Number(q.page) : 1,
    limit: q.limit ? Number(q.limit) : 36,
  };
}

// ---------- System & Index ----------

app.get('/api/system', (_req, res) => {
  const system = getSystemProfile();
  const meta = getIndexMeta();
  const shardsDir = meta.shards_dir || resolveShardsDir();
  res.json({
    system,
    index: {
      ...meta,
      total_models: Number(meta.total_models || 0),
      removed_hashes: Number(meta.removed_hashes || 0),
      shards_dir: shardsDir,
      shards_dir_exists: hasShardFiles(shardsDir),
      progress: indexProgress,
    },
  });
});

app.get('/api/index/status', (_req, res) => {
  res.json({ progress: indexProgress, meta: getIndexMeta() });
});

app.post('/api/index/rebuild', async (req, res) => {
  const shardsDir = req.body?.shardsDir ? String(req.body.shardsDir).trim() : undefined;
  const forceDownload = Boolean(req.body?.forceDownload);
  if (indexProgress.running) {
    res.json({ started: false, progress: indexProgress });
    return;
  }
  if (shardsDir && !hasShardFiles(shardsDir)) {
    res.status(400).json({ error: `No YYYY-MM-DD.txt shard files found in: ${shardsDir}` });
    return;
  }
  // Fire and return immediately so UI can poll progress
  void indexShards(shardsDir, { forceDownload }).catch((e) => console.error('[indexer] error:', e));
  res.json({ started: true, shardsDir: shardsDir || resolveShardsDir(), progress: indexProgress });
});

app.post('/api/index/sync-remote', (_req, res) => {
  if (indexProgress.running) {
    res.json({ started: false, progress: indexProgress });
    return;
  }
  void indexShards(undefined, { forceDownload: true }).catch((e) => console.error('[indexer] sync error:', e));
  res.json({ started: true, progress: indexProgress });
});

// ---------- Catalog & Facets ----------

app.get('/api/models', (req, res) => {
  try {
    const params = parseQueryParams(req.query as Record<string, unknown>);
    const result = queryModels(params);
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/facets', (req, res) => {
  try {
    const params = parseQueryParams(req.query as Record<string, unknown>);
    const facets = getFacets(params);
    res.json(facets);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/models/enrich', async (req, res) => {
  try {
    const btihs = Array.isArray(req.body?.btihs) ? req.body.btihs.map(String) : [];
    const forceScrape = Boolean(req.body?.forceScrape);
    const enriched = await enrichModelsBatch(btihs, { forceScrape });
    res.json({ enriched });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/models/:btih', async (req, res) => {
  try {
    const btih = req.params.btih.toLowerCase();
    const model = getModelByBtih(btih) as Record<string, unknown> | undefined;
    if (!model) {
      res.status(404).json({ error: 'Model not found' });
      return;
    }

    const org = String(model.org);
    const repo = String(model.repo);

    // Fetch live peer scrape + exact file list & disk size in parallel
    const [scrapeMap, remoteMeta] = await Promise.all([
      scrapeTrackerBatch([btih]),
      org !== 'unknown' ? fetchRepoSizeAndFiles(org, repo) : Promise.resolve(null),
    ]);

    const db = getDb();
    const now = Date.now();
    const livePeers = scrapeMap.get(btih);
    if (livePeers) {
      db.prepare(`UPDATE models SET seeders = ?, leechers = ?, snatched = ?, scraped_at = ? WHERE btih = ?`).run(
        livePeers.seeders,
        livePeers.leechers,
        livePeers.snatched,
        now,
        btih
      );
      model.seeders = livePeers.seeders;
      model.leechers = livePeers.leechers;
      model.snatched = livePeers.snatched;
      model.scraped_at = now;
    }
    if (remoteMeta && (remoteMeta.disk_size_bytes !== null || remoteMeta.file_count !== null)) {
      db.prepare(
        `UPDATE models SET disk_size_bytes = ?, file_count = ?, license = ?, hf_likes = ?, hf_downloads = ?, size_fetched_at = ? WHERE btih = ?`
      ).run(
        remoteMeta.disk_size_bytes,
        remoteMeta.file_count,
        remoteMeta.license,
        remoteMeta.hf_likes,
        remoteMeta.hf_downloads,
        now,
        btih
      );
      model.disk_size_bytes = remoteMeta.disk_size_bytes;
      model.file_count = remoteMeta.file_count;
      model.license = remoteMeta.license;
      model.hf_likes = remoteMeta.hf_likes;
      model.hf_downloads = remoteMeta.hf_downloads;
    }

    const related = getRelatedModels(org, repo, String(model.family), btih);
    const managed = db.prepare(`SELECT * FROM managed_downloads WHERE btih = ?`).get(btih);
    res.json({
      model,
      related,
      managed: managed || null,
      files: remoteMeta?.files || [],
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---------- Transmission RPC ----------

app.get('/api/transmission/status', async (_req, res) => {
  const status = await getTransmissionStatus();
  res.json({ ...status, config: getTransmissionConfig() });
});

app.post('/api/transmission/config', async (req, res) => {
  updateTransmissionConfig({
    url: req.body?.url,
    username: req.body?.username,
    password: req.body?.password,
  });
  const status = await getTransmissionStatus();
  res.json({ ...status, config: getTransmissionConfig() });
});

app.post('/api/transmission/enable-rpc', async (_req, res) => {
  try {
    const result = await enableTransmissionRpcOnMac();
    const status = await getTransmissionStatus();
    res.json({ ...result, status });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/transmission/torrents', async (_req, res) => {
  try {
    const torrents = await listTorrents();
    const db = getDb();
    const managedRows = db.prepare(`SELECT * FROM managed_downloads`).all() as Array<Record<string, unknown>>;
    const managedByHash = Object.fromEntries(managedRows.map((r) => [String(r.btih).toLowerCase(), r]));
    res.json({ torrents, managedByHash });
  } catch (err) {
    res.status(503).json({
      error: err instanceof Error ? err.message : String(err),
      torrents: [],
      managedByHash: {},
    });
  }
});

app.post('/api/transmission/add', async (req, res) => {
  try {
    const {
      btih,
      autoSetup = true,
      paused = false,
      fallbackToApp = false,
      mode = 'auto',
      smartQuantOnly = false,
    } = req.body || {};
    if (!btih) {
      res.status(400).json({ error: 'Missing btih' });
      return;
    }

    const cleanBtih = String(btih).toLowerCase();
    const model = getModelByBtih(cleanBtih) as Record<string, unknown> | undefined;
    if (!model) {
      res.status(404).json({ error: 'Model not found in catalog' });
      return;
    }

    const org = String(model.org);
    const repo = String(model.repo);
    const magnet = String(model.magnet);
    const downloadDir = getModelDownloadDir(LIBRARY_DIR, org, repo);

    // Check live seeder count when in smart 'auto' mode so 0-seeder models never stall at 1 KB/s in Transmission WebSeed!
    let shouldUseTurbo = mode === 'turbo';
    if (mode === 'auto' && !paused) {
      let seeders = typeof model.seeders === 'number' ? model.seeders : null;
      if (seeders === null) {
        const scraped = await scrapeTrackerBatch([cleanBtih]);
        seeders = scraped.get(cleanBtih)?.seeders ?? 0;
      }
      if (seeders === 0) {
        shouldUseTurbo = true;
      }
    }

    if (shouldUseTurbo) {
      const diskBytes = typeof model.disk_size_bytes === 'number' ? model.disk_size_bytes : 0;
      const autoSmartQuant =
        Boolean(smartQuantOnly) || (String(model.format) === 'GGUF' && diskBytes > 80 * 1024 ** 3);
      const job = await startTurboDirectToSeed({
        btih: cleanBtih,
        downloadDir,
        smartQuantOnly: autoSmartQuant,
      });
      res.json({
        ok: true,
        mode: 'turbo',
        job,
        downloadDir,
        message: 'Turbo Direct-to-Seed started! Downloading at full CDN speed, then handing off to Transmission to seed at 100%.',
      });
      return;
    }

    try {
      const added = await addMagnetToTransmission(magnet, downloadDir, Boolean(paused), cleanBtih);
      const now = new Date().toISOString();
      const db = getDb();
      db.prepare(`
        INSERT OR REPLACE INTO managed_downloads (
          btih, full_name, org, repo, format, magnet, download_dir,
          auto_setup, setup_status, setup_message, local_model_id, created_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      `).run(
        cleanBtih,
        String(model.full_name),
        org,
        repo,
        String(model.format),
        magnet,
        downloadDir,
        autoSetup ? 1 : 0,
        'queued',
        added.duplicate
          ? 'Already active in Transmission — monitoring for auto-setup'
          : added.usedTorrentFile
            ? 'Added full .torrent to Transmission — downloading from P2P swarm'
            : 'Added magnet to Transmission RPC — waiting for peer metadata',
        null,
        now,
        now
      );
      res.json({ ok: true, mode: 'rpc', added, downloadDir });
    } catch (rpcErr) {
      // If Transmission RPC isn't running, seamlessly fall back to Turbo Direct Download unless user specifically asked for app handoff
      if (fallbackToApp) {
        await openMagnetInApp(magnet);
        res.json({
          ok: true,
          mode: 'app',
          message: 'Opened magnet directly in Transmission.app',
        });
        return;
      }
      if (mode === 'auto' && !paused) {
        const job = await startTurboDirectToSeed({
          btih: cleanBtih,
          downloadDir,
          smartQuantOnly: Boolean(smartQuantOnly),
        });
        res.json({
          ok: true,
          mode: 'turbo',
          job,
          downloadDir,
          message: 'Transmission RPC offline — downloading directly via Turbo CDN so you can run immediately!',
        });
        return;
      }
      res.status(503).json({
        error: rpcErr instanceof Error ? rpcErr.message : String(rpcErr),
        rpcOffline: true,
      });
    }
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---------- Turbo Direct-to-Seed Endpoints ----------

app.get('/api/turbo/jobs', (_req, res) => {
  res.json({ jobs: listTurboJobs() });
});

app.post('/api/turbo/start', async (req, res) => {
  try {
    const { btih, downloadDir, smartQuantOnly = false } = req.body || {};
    if (!btih) {
      res.status(400).json({ error: 'Missing btih' });
      return;
    }
    const job = await startTurboDirectToSeed({
      btih: String(btih),
      downloadDir: downloadDir ? String(downloadDir) : undefined,
      smartQuantOnly: Boolean(smartQuantOnly),
    });
    res.json({ ok: true, job });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/turbo/cancel', (req, res) => {
  const btih = String(req.body?.btih || '');
  if (!btih) {
    res.status(400).json({ error: 'Missing btih' });
    return;
  }
  res.json({ ok: cancelTurboJob(btih) });
});

app.post('/api/transmission/open-app', async (req, res) => {
  try {
    const { magnet } = req.body || {};
    if (!magnet || !String(magnet).startsWith('magnet:?')) {
      res.status(400).json({ error: 'Invalid magnet URI' });
      return;
    }
    await openMagnetInApp(String(magnet));
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/transmission/control', async (req, res) => {
  try {
    const { id, action } = req.body || {};
    if (typeof id !== 'number' || !action) {
      res.status(400).json({ error: 'Missing torrent id or action' });
      return;
    }
    await controlTorrent(id, action);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/transmission/files', async (req, res) => {
  try {
    const { id, wanted = [], unwanted = [] } = req.body || {};
    if (typeof id !== 'number') {
      res.status(400).json({ error: 'Missing torrent id' });
      return;
    }
    await setTorrentFileSelection(id, wanted, unwanted);
    res.json({ ok: true });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/transmission/upgrade-magnet', async (req, res) => {
  try {
    const { id, hashString, downloadDir } = req.body || {};
    if (typeof id !== 'number' || !hashString || !downloadDir) {
      res.status(400).json({ error: 'Missing id, hashString, or downloadDir' });
      return;
    }
    const result = await upgradeStuckMagnetToTorrent(id, String(hashString), String(downloadDir));
    res.json(result);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/downloads', (_req, res) => {
  const db = getDb();
  const rows = db.prepare(`SELECT * FROM managed_downloads ORDER BY updated_at DESC`).all();
  res.json({ downloads: rows });
});

// ---------- Local Model Library & Runner ----------

app.get('/api/local-models', async (_req, res) => {
  try {
    await runAutoSetupCheck();
    const models = await scanLocalModels();
    res.json({
      models,
      activeServer: getActiveServerState(),
      mlxInstall: getMlxInstallStatus(),
      system: getSystemProfile(),
    });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/runner/status', (_req, res) => {
  res.json({
    activeServer: getActiveServerState(),
    mlxInstall: getMlxInstallStatus(),
  });
});

app.post('/api/runner/start', async (req, res) => {
  try {
    const { modelId, port, contextSize, gpuLayers } = req.body || {};
    if (!modelId) {
      res.status(400).json({ error: 'Missing modelId' });
      return;
    }
    const state = await startLocalModel(String(modelId), {
      port: port ? Number(port) : undefined,
      contextSize: contextSize ? Number(contextSize) : undefined,
      gpuLayers: gpuLayers !== undefined ? Number(gpuLayers) : undefined,
    });
    res.json({ activeServer: state });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/runner/stop', async (_req, res) => {
  await stopActiveServer();
  res.json({ ok: true });
});

app.post('/api/runner/install-mlx', (_req, res) => {
  installMlxRuntime();
  res.json({ mlxInstall: getMlxInstallStatus() });
});

app.post('/api/runner/chat/stream', (req, res) => {
  void handleStreamingChat(req, res);
});

// ---------- Local Runner Workspace (Read / Write Access for Models & UI) ----------

app.get('/api/runner/workspace', (_req, res) => {
  try {
    const dir = getWorkspaceDir();
    const files = listWorkspaceFiles(dir);
    res.json({ workspaceDir: dir, files });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/runner/workspace/dir', (req, res) => {
  try {
    const nextDir = String(req.body?.workspaceDir || '').trim();
    if (!nextDir) {
      res.status(400).json({ error: 'Missing workspaceDir' });
      return;
    }
    const dir = setWorkspaceDir(nextDir);
    const files = listWorkspaceFiles(dir);
    res.json({ workspaceDir: dir, files });
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.get('/api/runner/workspace/file', (req, res) => {
  try {
    const rel = String(req.query.path || '');
    const dir = getWorkspaceDir();
    const full = resolveSafePath(dir, rel);
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    const stat = fs.statSync(full);
    if (stat.size > 2 * 1024 * 1024) {
      res.status(413).json({ error: 'File is larger than 2 MB preview limit' });
      return;
    }
    const content = fs.readFileSync(full, 'utf8');
    res.json({ path: path.relative(dir, full), size: stat.size, content });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/runner/workspace/file', (req, res) => {
  try {
    const rel = String(req.body?.path || '');
    const content = String(req.body?.content ?? '');
    const dir = getWorkspaceDir();
    const full = resolveSafePath(dir, rel);
    fs.mkdirSync(path.dirname(full), { recursive: true });
    fs.writeFileSync(full, content, 'utf8');
    res.json({ ok: true, path: path.relative(dir, full), size: Buffer.byteLength(content, 'utf8') });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/runner/workspace/upload', (req, res) => {
  try {
    const { filename, content, isBase64 = false } = req.body || {};
    if (!filename || typeof content !== 'string') {
      res.status(400).json({ error: 'Missing filename or content' });
      return;
    }
    const dir = getWorkspaceDir();
    const saved = saveUploadedFileToWorkspace(dir, String(filename), content, Boolean(isBase64));
    res.json({ ok: true, ...saved, workspaceDir: dir });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.delete('/api/runner/workspace/file', (req, res) => {
  try {
    const rel = String(req.query.path || '');
    const dir = getWorkspaceDir();
    const full = resolveSafePath(dir, rel);
    if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
      res.status(404).json({ error: 'File not found' });
      return;
    }
    fs.unlinkSync(full);
    res.json({ ok: true });
  } catch (err) {
    res.status(400).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

app.post('/api/runner/chat', async (req, res) => {
  const active = getActiveServerState();
  if (!active || active.status !== 'ready') {
    res.status(503).json({ error: 'No local model server is ready. Start a model first.' });
    return;
  }
  try {
    const { messages, temperature = 0.7, max_tokens = 1024 } = req.body || {};
    const upstream = await fetch(`${active.endpoint}/chat/completions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: active.modelName,
        messages,
        temperature,
        max_tokens,
        stream: false,
      }),
    });
    const data = await upstream.json();
    if (!upstream.ok) {
      res.status(upstream.status).json(data);
      return;
    }
    res.json(data);
  } catch (err) {
    res.status(500).json({ error: err instanceof Error ? err.message : String(err) });
  }
});

// ---------- Serve Frontend Dist ----------

const DIST_DIR = path.resolve(import.meta.dirname, '..', 'dist');
if (fs.existsSync(DIST_DIR)) {
  app.use(express.static(DIST_DIR));
  app.get('/{*splat}', (_req, res) => {
    res.sendFile(path.join(DIST_DIR, 'index.html'));
  });
}

// ---------- Startup ----------

async function bootstrap() {
  getDb();
  const meta = getIndexMeta();
  const count = Number(meta.total_models || 0);
  if (count === 0) {
    console.log('[modelmesh] First run detected — automatically building shards & indexing catalog...');
    void indexShards().catch((err) => console.error('[indexer] Auto-bootstrap error:', err));
  }

  // Poll Transmission RPC every 5s to auto-configure finished downloads
  setInterval(() => {
    void runAutoSetupCheck().catch(() => {});
  }, 5000);

  const server = app.listen(PORT, '127.0.0.1', () => {
    console.log(`\n  ModelMesh running at http://127.0.0.1:${PORT}\n`);
  });

  process.on('SIGINT', async () => {
    await stopActiveServer();
    server.close(() => process.exit(0));
  });
  process.on('SIGTERM', async () => {
    await stopActiveServer();
    server.close(() => process.exit(0));
  });
}

void bootstrap();
