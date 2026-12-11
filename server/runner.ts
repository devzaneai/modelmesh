import { spawn, type ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, getDb } from './db.ts';
import { AI_MODELS_DIR, LIBRARY_DIR, MLX_VENV_DIR, getSystemProfile } from './hardware.ts';
import { listTorrents } from './transmission.ts';

export interface LocalModelEntry {
  id: string;
  name: string;
  org: string | null;
  source: 'managed' | 'discovered' | 'transmission';
  format: 'GGUF' | 'MLX' | 'Safetensors';
  rootDir: string;
  primaryPath: string;
  mmprojPath: string | null;
  sizeBytes: number;
  quantLabel: string | null;
  shardCount: number;
  canLaunch: boolean;
  runtime: 'llama-server' | 'mlx-lm' | 'manual';
  launcherScript: string | null;
  btih: string | null;
  seedingSafe: boolean;
}

export interface RunningModelProcess {
  modelId: string;
  modelName: string;
  runtime: 'llama-server' | 'mlx-lm';
  port: number;
  pid: number;
  startedAt: string;
  status: 'starting' | 'ready' | 'stopped' | 'error';
  endpoint: string;
  command: string;
  hasVision: boolean;
  contextSize: number;
  logs: string[];
}

const LAUNCHERS_DIR = path.join(DATA_DIR, 'launchers');
let activeProc: ChildProcess | null = null;
let activeState: RunningModelProcess | null = null;
let mlxInstallState: { running: boolean; logs: string[]; status: 'idle' | 'running' | 'done' | 'error' } = {
  running: false,
  logs: [],
  status: 'idle',
};

function makeId(input: string): string {
  return crypto.createHash('sha1').update(input).digest('hex').slice(0, 12);
}

function walkFiles(dir: string, maxDepth = 4, depth = 0): string[] {
  if (depth > maxDepth || !fs.existsSync(dir)) return [];
  const results: string[] = [];
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  for (const e of entries) {
    if (e.name.startsWith('.') || e.name === 'node_modules' || e.name === 'Dashboard' || e.name === 'Pirate-Face') {
      continue;
    }
    const full = path.join(dir, e.name);
    if (e.isDirectory()) {
      results.push(...walkFiles(full, maxDepth, depth + 1));
    } else if (e.isFile()) {
      results.push(full);
    }
  }
  return results;
}

function getDirTotalBytes(files: string[]): number {
  let total = 0;
  for (const f of files) {
    try {
      total += fs.statSync(f).size;
    } catch {
      // ignore
    }
  }
  return total;
}

function extractQuantFromFilename(filename: string): string | null {
  const m = filename.match(/(UD-[IQ]\d_[A-Z0-9_]+|IQ[1-4]_[A-Z0-9]+|Q[1-8]_[A-Z0-9_]+|BF16|FP16|F16|F32|4bit|8bit|6bit)/i);
  return m ? m[1].toUpperCase() : null;
}

function isAuxiliaryGguf(filename: string): boolean {
  const low = filename.toLowerCase();
  return low.startsWith('mmproj') || low.includes('-mmproj') || low.startsWith('mtp-') || low.includes('draft');
}

function inspectModelDirectory(
  rootDir: string,
  source: LocalModelEntry['source'],
  meta?: { name?: string; org?: string; btih?: string }
): LocalModelEntry[] {
  if (!fs.existsSync(rootDir)) return [];
  const allFiles = walkFiles(rootDir, 4);
  if (allFiles.length === 0) return [];

  const results: LocalModelEntry[] = [];
  const ggufFiles = allFiles.filter((f) => f.toLowerCase().endsWith('.gguf'));
  const mmprojFile = ggufFiles.find((f) => path.basename(f).toLowerCase().includes('mmproj')) || null;

  if (ggufFiles.length > 0) {
    // Group split GGUFs: foo-00001-of-00004.gguf
    const splitGroups = new Map<string, string[]>();
    const singles: string[] = [];

    for (const f of ggufFiles) {
      const base = path.basename(f);
      if (isAuxiliaryGguf(base)) continue;
      const splitMatch = base.match(/^(.+)-(\d{5})-of-(\d{5})\.gguf$/i);
      if (splitMatch) {
        const key = path.join(path.dirname(f), splitMatch[1]);
        const list = splitGroups.get(key) || [];
        list.push(f);
        splitGroups.set(key, list);
      } else {
        singles.push(f);
      }
    }

    for (const [, shards] of splitGroups) {
      shards.sort();
      const firstShard = shards[0];
      const baseName = path.basename(firstShard).replace(/-\d{5}-of-\d{5}\.gguf$/i, '');
      const parentTag = path.basename(path.dirname(firstShard));
      const quant = extractQuantFromFilename(baseName) || extractQuantFromFilename(parentTag);
      const displayName = meta?.name || path.basename(rootDir);
      const id = makeId(firstShard);
      const launcherScript = ensureGgufLauncher(id, firstShard, mmprojFile);

      results.push({
        id,
        name: quant && !displayName.toLowerCase().includes(quant.toLowerCase()) ? `${displayName} (${quant})` : displayName,
        org: meta?.org || null,
        source,
        format: 'GGUF',
        rootDir,
        primaryPath: firstShard,
        mmprojPath: mmprojFile,
        sizeBytes: getDirTotalBytes(shards) + (mmprojFile ? getDirTotalBytes([mmprojFile]) : 0),
        quantLabel: quant,
        shardCount: shards.length,
        canLaunch: Boolean(getSystemProfile().runtimes.llamaServer),
        runtime: 'llama-server',
        launcherScript,
        btih: meta?.btih || null,
        seedingSafe: true,
      });
    }

    for (const f of singles) {
      const baseName = path.basename(f, '.gguf');
      const quant = extractQuantFromFilename(baseName);
      const id = makeId(f);
      const launcherScript = ensureGgufLauncher(id, f, mmprojFile);
      results.push({
        id,
        name: meta?.name ? `${meta.name} · ${baseName}` : baseName,
        org: meta?.org || null,
        source,
        format: 'GGUF',
        rootDir,
        primaryPath: f,
        mmprojPath: mmprojFile,
        sizeBytes: getDirTotalBytes([f]) + (mmprojFile ? getDirTotalBytes([mmprojFile]) : 0),
        quantLabel: quant,
        shardCount: 1,
        canLaunch: Boolean(getSystemProfile().runtimes.llamaServer),
        runtime: 'llama-server',
        launcherScript,
        btih: meta?.btih || null,
        seedingSafe: true,
      });
    }
    return results;
  }

  // Check for MLX or HuggingFace Safetensors directory
  const configFile = allFiles.find((f) => path.basename(f) === 'config.json');
  const safetensors = allFiles.filter((f) => f.endsWith('.safetensors'));
  if (configFile && safetensors.length > 0) {
    const modelDir = path.dirname(configFile);
    let isMlx =
      rootDir.toLowerCase().includes('mlx') ||
      (meta?.org || '').toLowerCase() === 'mlx-community';
    let quantLabel: string | null = null;
    try {
      const cfg = JSON.parse(fs.readFileSync(configFile, 'utf8'));
      if (cfg.quantization && typeof cfg.quantization.bits === 'number') {
        quantLabel = `${cfg.quantization.bits}-bit`;
        if (cfg.quantization.group_size) isMlx = true;
      }
    } catch {
      // ignore invalid json
    }

    const id = makeId(modelDir);
    const sys = getSystemProfile();
    const format = isMlx ? 'MLX' : 'Safetensors';
    const launcherScript = isMlx ? ensureMlxLauncher(id, modelDir) : null;

    results.push({
      id,
      name: meta?.name || path.basename(rootDir),
      org: meta?.org || null,
      source,
      format,
      rootDir,
      primaryPath: modelDir,
      mmprojPath: null,
      sizeBytes: getDirTotalBytes(safetensors),
      quantLabel,
      shardCount: safetensors.length,
      canLaunch: isMlx && Boolean(sys.runtimes.mlxLm),
      runtime: isMlx ? 'mlx-lm' : 'manual',
      launcherScript,
      btih: meta?.btih || null,
      seedingSafe: true,
    });
  }

  return results;
}

function ensureGgufLauncher(id: string, modelPath: string, mmprojPath: string | null): string {
  fs.mkdirSync(LAUNCHERS_DIR, { recursive: true });
  const isWin = process.platform === 'win32';
  const llamaServer = getSystemProfile().runtimes.llamaServer || (isWin ? 'llama-server.exe' : 'llama-server');

  if (isWin) {
    const scriptPath = path.join(LAUNCHERS_DIR, `run-${id}.bat`);
    const mmprojFlag = mmprojPath ? ` --mmproj "${mmprojPath}" --mmproj-offload` : '';
    const content = `@echo off\r\nREM Auto-generated seeding-safe launcher\r\n"${llamaServer}" -m "${modelPath}"${mmprojFlag} -ngl 99 -fa on -c 16384 --jinja --metrics --host 127.0.0.1 --port 8089\r\n`;
    fs.writeFileSync(scriptPath, content);
    return scriptPath;
  }

  const scriptPath = path.join(LAUNCHERS_DIR, `run-${id}.sh`);
  const mmprojFlag = mmprojPath ? `\\\n  --mmproj "${mmprojPath}" --mmproj-offload ` : '';
  const content = `#!/usr/bin/env bash
# Auto-generated non-destructive launcher (leaves Transmission seeding files untouched)
set -euo pipefail
PORT="\${1:-8089}"
CTX="\${2:-16384}"
exec "${llamaServer}" \\
  -m "${modelPath}" ${mmprojFlag}\\
  -ngl 99 \\
  -fa on \\
  --jinja \\
  --metrics \\
  -c "$CTX" \\
  --host 127.0.0.1 \\
  --port "$PORT"
`;
  fs.writeFileSync(scriptPath, content, { mode: 0o755 });
  return scriptPath;
}

function ensureMlxLauncher(id: string, modelDir: string): string {
  fs.mkdirSync(LAUNCHERS_DIR, { recursive: true });
  const scriptPath = path.join(LAUNCHERS_DIR, `run-${id}.sh`);
  const mlxBin = getSystemProfile().runtimes.mlxLm || path.join(MLX_VENV_DIR, 'bin', 'mlx_lm.server');
  const content = `#!/usr/bin/env bash
# Auto-generated Apple MLX launcher (leaves Transmission seeding files untouched)
set -euo pipefail
PORT="\${1:-8080}"
exec "${mlxBin}" --model "${modelDir}" --host 127.0.0.1 --port "$PORT"
`;
  fs.writeFileSync(scriptPath, content, { mode: 0o755 });
  return scriptPath;
}

export async function scanLocalModels(): Promise<LocalModelEntry[]> {
  const seenPrimary = new Set<string>();
  const models: LocalModelEntry[] = [];

  const addEntries = (entries: LocalModelEntry[]) => {
    for (const e of entries) {
      if (seenPrimary.has(e.primaryPath)) continue;
      seenPrimary.add(e.primaryPath);
      models.push(e);
    }
  };

  // 1. Managed downloads from SQLite
  const db = getDb();
  const managed = db.prepare(`SELECT * FROM managed_downloads`).all() as Array<{
    btih: string;
    full_name: string;
    org: string;
    repo: string;
    download_dir: string;
  }>;

  for (const m of managed) {
    if (fs.existsSync(m.download_dir)) {
      addEntries(
        inspectModelDirectory(m.download_dir, 'managed', {
          name: m.repo,
          org: m.org,
          btih: m.btih,
        })
      );
    }
  }

  // 2. Scan Library dir subdirectories
  if (fs.existsSync(LIBRARY_DIR)) {
    for (const entry of fs.readdirSync(LIBRARY_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
      const parts = entry.name.split('__');
      addEntries(
        inspectModelDirectory(path.join(LIBRARY_DIR, entry.name), 'managed', {
          org: parts.length > 1 ? parts[0] : undefined,
          name: parts.length > 1 ? parts.slice(1).join('__') : entry.name,
        })
      );
    }
  }

  // 3. Auto-discover existing model folders directly inside AI_MODELS_DIR
  if (fs.existsSync(AI_MODELS_DIR)) {
    const skip = new Set(['Dashboard', 'Pirate-Face', 'Library', 'downloads', '.DS_Store']);
    for (const entry of fs.readdirSync(AI_MODELS_DIR, { withFileTypes: true })) {
      if (!entry.isDirectory() || entry.name.startsWith('.') || skip.has(entry.name)) continue;
      addEntries(
        inspectModelDirectory(path.join(AI_MODELS_DIR, entry.name), 'discovered', {
          name: entry.name,
        })
      );
    }
  }

  // 4. Also inspect completed torrents reported by Transmission RPC
  try {
    const torrents = await listTorrents();
    for (const t of torrents) {
      if (t.percentDone >= 1 && t.downloadDir) {
        const candidate = path.join(t.downloadDir, t.name);
        const target = fs.existsSync(candidate) ? candidate : t.downloadDir;
        if (target !== AI_MODELS_DIR && target !== LIBRARY_DIR) {
          addEntries(
            inspectModelDirectory(target, 'transmission', {
              name: t.name,
              btih: t.hashString,
            })
          );
        }
      }
    }
  } catch {
    // Transmission RPC offline — skip
  }

  return models;
}

export async function runAutoSetupCheck(): Promise<void> {
  const db = getDb();
  const pending = db
    .prepare(`SELECT * FROM managed_downloads WHERE auto_setup = 1 AND setup_status IN ('queued', 'downloading')`)
    .all() as Array<{
    btih: string;
    full_name: string;
    org: string;
    repo: string;
    download_dir: string;
  }>;

  if (pending.length === 0) return;

  let torrents: Awaited<ReturnType<typeof listTorrents>> = [];
  try {
    torrents = await listTorrents();
  } catch {
    return;
  }

  const byHash = new Map(torrents.map((t) => [t.hashString.toLowerCase(), t]));
  const updateStmt = db.prepare(
    `UPDATE managed_downloads SET setup_status = ?, setup_message = ?, local_model_id = ?, updated_at = ? WHERE btih = ?`
  );

  for (const item of pending) {
    const t = byHash.get(item.btih.toLowerCase());
    if (!t) continue;

    const now = new Date().toISOString();
    if (t.percentDone < 1) {
      const pct = (t.percentDone * 100).toFixed(1);
      updateStmt.run('downloading', `Downloading via Transmission (${pct}%)`, null, now, item.btih);
      continue;
    }

    // Completed! Run non-destructive auto-setup (preserving Transmission seeding)
    const targetDir = fs.existsSync(path.join(t.downloadDir, t.name))
      ? path.join(t.downloadDir, t.name)
      : item.download_dir;

    const discovered = inspectModelDirectory(targetDir, 'managed', {
      name: item.repo,
      org: item.org,
      btih: item.btih,
    });

    if (discovered.length > 0) {
      const first = discovered[0];
      updateStmt.run(
        'ready',
        `Auto-configured ${discovered.length} runnable ${first.format} weight(s). Seeding preserved!`,
        first.id,
        now,
        item.btih
      );
    } else {
      updateStmt.run(
        'downloaded',
        'Download complete & seeding! Inspect folder in Local Runner for custom/non-GGUF weights.',
        null,
        now,
        item.btih
      );
    }
  }
}

export function getActiveServerState(): RunningModelProcess | null {
  return activeState;
}

export async function stopActiveServer(): Promise<void> {
  if (activeProc && !activeProc.killed) {
    activeProc.kill('SIGTERM');
    await new Promise((r) => setTimeout(r, 400));
    if (activeProc && !activeProc.killed) {
      activeProc.kill('SIGKILL');
    }
  }
  activeProc = null;
  if (activeState) {
    activeState.status = 'stopped';
  }
  activeState = null;
}

export async function startLocalModel(
  modelId: string,
  options: { port?: number; contextSize?: number; gpuLayers?: number } = {}
): Promise<RunningModelProcess> {
  const models = await scanLocalModels();
  const model = models.find((m) => m.id === modelId);
  if (!model) {
    throw new Error(`Model ${modelId} not found in local library`);
  }

  await stopActiveServer();

  const port = options.port || 8089;
  const ctx = options.contextSize || 16384;
  const ngl = options.gpuLayers ?? 99;
  const sys = getSystemProfile();

  let bin: string;
  let args: string[];

  if (model.runtime === 'llama-server') {
    if (!sys.runtimes.llamaServer) {
      throw new Error(
        process.platform === 'darwin'
          ? 'llama-server is not installed. Run `brew install llama.cpp` first.'
          : 'llama-server was not found on PATH. Install llama.cpp (https://github.com/ggml-org/llama.cpp/releases) and ensure llama-server is on PATH.'
      );
    }
    bin = sys.runtimes.llamaServer;
    args = [
      '-m',
      model.primaryPath,
      '-ngl',
      String(ngl),
      '-fa',
      'on',
      '-c',
      String(ctx),
      '--jinja',
      '--metrics',
      '--host',
      '127.0.0.1',
      '--port',
      String(port),
    ];
    if (model.mmprojPath) {
      args.push('--mmproj', model.mmprojPath, '--mmproj-offload');
      if (model.name.toLowerCase().includes('qwen')) {
        args.push('--image-min-tokens', '1024');
      }
    }
  } else if (model.runtime === 'mlx-lm') {
    if (!sys.runtimes.mlxLm) {
      throw new Error('mlx-lm is not installed yet. Click "Install Apple MLX Runtime" in the Local Runner tab.');
    }
    bin = sys.runtimes.mlxLm;
    args = ['--model', model.primaryPath, '--host', '127.0.0.1', '--port', String(port)];
  } else {
    throw new Error(`Format ${model.format} cannot be auto-launched directly; convert to GGUF or MLX first.`);
  }

  const proc = spawn(bin, args, { stdio: ['ignore', 'pipe', 'pipe'] });
  activeProc = proc;

  const state: RunningModelProcess = {
    modelId: model.id,
    modelName: model.name,
    runtime: model.runtime,
    port,
    pid: proc.pid || 0,
    startedAt: new Date().toISOString(),
    status: 'starting',
    endpoint: `http://127.0.0.1:${port}/v1`,
    command: `${bin} ${args.join(' ')}`,
    hasVision: Boolean(model.mmprojPath),
    contextSize: ctx,
    logs: [`[dashboard] Launching ${model.name} on http://127.0.0.1:${port} (ctx=${ctx}, vision=${Boolean(model.mmprojPath)}, tools=jinja) ...`],
  };
  activeState = state;

  const pushLog = (chunk: Buffer) => {
    const lines = chunk.toString('utf8').split(/\r?\n/).filter(Boolean);
    for (const l of lines) {
      state.logs.push(l);
      if (state.logs.length > 250) state.logs.shift();
      if (
        l.includes('server is listening on') ||
        l.includes('HTTP server listening') ||
        l.includes('Starting httpd') ||
        l.includes('Uvicorn running')
      ) {
        state.status = 'ready';
      }
    }
  };

  proc.stdout?.on('data', pushLog);
  proc.stderr?.on('data', pushLog);
  proc.on('exit', (code) => {
    state.logs.push(`[dashboard] Process exited with code ${code}`);
    if (activeState === state) {
      state.status = code === 0 ? 'stopped' : 'error';
      activeProc = null;
    }
  });

  // Poll health in background so status transitions to ready even if log format varies
  void (async () => {
    for (let i = 0; i < 60; i++) {
      if (activeState !== state) return;
      try {
        const res = await fetch(`http://127.0.0.1:${port}/health`, { signal: AbortSignal.timeout(1000) });
        if (res.ok) {
          state.status = 'ready';
          return;
        }
      } catch {
        // still loading weights
      }
      try {
        const res = await fetch(`http://127.0.0.1:${port}/v1/models`, { signal: AbortSignal.timeout(1000) });
        if (res.ok) {
          state.status = 'ready';
          return;
        }
      } catch {
        // ignore
      }
      await new Promise((r) => setTimeout(r, 1000));
    }
  })();

  return state;
}

export function getMlxInstallStatus() {
  return mlxInstallState;
}

export function installMlxRuntime(): void {
  if (mlxInstallState.running) return;
  const sys = getSystemProfile();
  if (!sys.runtimes.uv) {
    mlxInstallState = {
      running: false,
      status: 'error',
      logs: ['`uv` was not found on PATH. Install uv or run `pip install mlx-lm`.'],
    };
    return;
  }

  mlxInstallState = {
    running: true,
    status: 'running',
    logs: [`Creating managed Python venv at ${MLX_VENV_DIR} and installing mlx-lm via uv...`],
  };

  const proc = spawn(
    'bash',
    ['-lc', `"${sys.runtimes.uv}" venv "${MLX_VENV_DIR}" && "${sys.runtimes.uv}" pip install --python "${MLX_VENV_DIR}/bin/python" mlx-lm`],
    { stdio: ['ignore', 'pipe', 'pipe'] }
  );

  const push = (chunk: Buffer) => {
    for (const line of chunk.toString('utf8').split(/\r?\n/).filter(Boolean)) {
      mlxInstallState.logs.push(line);
      if (mlxInstallState.logs.length > 120) mlxInstallState.logs.shift();
    }
  };
  proc.stdout?.on('data', push);
  proc.stderr?.on('data', push);
  proc.on('exit', (code) => {
    mlxInstallState.running = false;
    mlxInstallState.status = code === 0 ? 'done' : 'error';
    mlxInstallState.logs.push(
      code === 0 ? 'mlx-lm installed successfully! You can now launch Apple MLX models with 1 click.' : `Failed with exit code ${code}`
    );
  });
}
