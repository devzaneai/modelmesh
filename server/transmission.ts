import { execFile, execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { fetchTorrentFileBase64 } from './enrichment.ts';

const execFileAsync = promisify(execFile);

export interface TransmissionConfig {
  url: string;
  username?: string;
  password?: string;
}

const config: TransmissionConfig = {
  url: process.env.TRANSMISSION_RPC_URL || 'http://127.0.0.1:9091/transmission/rpc',
  username: process.env.TRANSMISSION_RPC_USER || '',
  password: process.env.TRANSMISSION_RPC_PASSWORD || '',
};

let sessionId = '';

export function getTransmissionConfig(): TransmissionConfig {
  return { ...config, password: config.password ? '••••••••' : '' };
}

export function updateTransmissionConfig(next: Partial<TransmissionConfig>): void {
  if (next.url !== undefined && next.url.trim()) config.url = next.url.trim();
  if (next.username !== undefined) config.username = next.username;
  if (next.password !== undefined && next.password !== '••••••••') config.password = next.password;
  sessionId = '';
}

function buildAuthHeader(): string | null {
  if (!config.username && !config.password) return null;
  return 'Basic ' + Buffer.from(`${config.username || ''}:${config.password || ''}`).toString('base64');
}

export async function rpcCall<T = unknown>(method: string, args: Record<string, unknown> = {}): Promise<T> {
  const makeRequest = async () => {
    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
    };
    if (sessionId) headers['X-Transmission-Session-Id'] = sessionId;
    const auth = buildAuthHeader();
    if (auth) headers['Authorization'] = auth;

    return fetch(config.url, {
      method: 'POST',
      headers,
      body: JSON.stringify({ method, arguments: args }),
      signal: AbortSignal.timeout(4000),
    });
  };

  let res = await makeRequest();
  if (res.status === 409) {
    const newId = res.headers.get('x-transmission-session-id');
    if (newId) {
      sessionId = newId;
      res = await makeRequest();
    }
  }

  if (res.status === 401) {
    throw new Error('AUTH_REQUIRED: Transmission RPC requires username/password');
  }
  if (!res.ok) {
    throw new Error(`Transmission RPC HTTP ${res.status}: ${res.statusText}`);
  }

  const data = (await res.json()) as { result: string; arguments: T };
  if (data.result !== 'success') {
    throw new Error(`Transmission RPC error: ${data.result}`);
  }
  return data.arguments;
}

export interface TransmissionMacPrefs {
  installed: boolean;
  running: boolean;
  rpcEnabled: boolean | null;
  rpcPort: number;
  rpcAuthRequired: boolean;
  incompleteFolder: string | null;
}

export function readMacTransmissionPrefs(): TransmissionMacPrefs {
  const isMac = process.platform === 'darwin';
  const installed = isMac ? fs.existsSync('/Applications/Transmission.app') : false;
  let running = false;
  if (isMac) {
    try {
      execFileSync('pgrep', ['-x', 'Transmission'], { stdio: 'ignore' });
      running = true;
    } catch {
      running = false;
    }
  }

  let rpcEnabled: boolean | null = null;
  let rpcPort = 9091;
  let rpcAuthRequired = false;
  let incompleteFolder: string | null = null;

  if (process.platform === 'darwin') {
    const readKey = (k: string): string | null => {
      try {
        return execFileSync('defaults', ['read', 'org.m0k.transmission', k], {
          encoding: 'utf8',
          stdio: ['ignore', 'pipe', 'ignore'],
        }).trim();
      } catch {
        return null;
      }
    };
    const r = readKey('RPC');
    if (r !== null) rpcEnabled = r === '1' || r.toLowerCase() === 'true';
    const p = readKey('RPCPort');
    if (p && !Number.isNaN(Number(p))) rpcPort = Number(p);
    const a = readKey('RPCAuthorize');
    if (a !== null) rpcAuthRequired = a === '1' || a.toLowerCase() === 'true';
    incompleteFolder = readKey('IncompleteDownloadFolder');
  }

  return { installed, running, rpcEnabled, rpcPort, rpcAuthRequired, incompleteFolder };
}

export interface TransmissionStatus {
  connected: boolean;
  error: string | null;
  url: string;
  prefs: TransmissionMacPrefs;
  session?: {
    version: string;
    downloadDir: string;
    speedLimitDown: number;
    speedLimitUp: number;
  };
  stats?: {
    activeTorrentCount: number;
    pausedTorrentCount: number;
    torrentCount: number;
    downloadSpeed: number;
    uploadSpeed: number;
    cumulativeUploadedBytes: number;
    cumulativeDownloadedBytes: number;
  };
}

export async function getTransmissionStatus(): Promise<TransmissionStatus> {
  const prefs = readMacTransmissionPrefs();
  try {
    const [session, stats] = await Promise.all([
      rpcCall<Record<string, unknown>>('session-get'),
      rpcCall<Record<string, unknown>>('session-stats'),
    ]);
    const cum = (stats['cumulative-stats'] as Record<string, number>) || {};
    return {
      connected: true,
      error: null,
      url: config.url,
      prefs,
      session: {
        version: String(session.version || ''),
        downloadDir: String(session['download-dir'] || ''),
        speedLimitDown: Number(session['speed-limit-down'] || 0),
        speedLimitUp: Number(session['speed-limit-up'] || 0),
      },
      stats: {
        activeTorrentCount: Number(stats.activeTorrentCount || 0),
        pausedTorrentCount: Number(stats.pausedTorrentCount || 0),
        torrentCount: Number(stats.torrentCount || 0),
        downloadSpeed: Number(stats.downloadSpeed || 0),
        uploadSpeed: Number(stats.uploadSpeed || 0),
        cumulativeUploadedBytes: Number(cum.uploadedBytes || 0),
        cumulativeDownloadedBytes: Number(cum.downloadedBytes || 0),
      },
    };
  } catch (err) {
    return {
      connected: false,
      error: err instanceof Error ? err.message : String(err),
      url: config.url,
      prefs,
    };
  }
}

export interface TorrentFileItem {
  index: number;
  name: string;
  length: number;
  bytesCompleted: number;
  wanted: boolean;
  priority: number;
}

export interface TorrentInfo {
  id: number;
  name: string;
  hashString: string;
  status: number;
  statusLabel: string;
  percentDone: number;
  metadataPercentComplete: number;
  totalSize: number;
  sizeWhenDone: number;
  downloadedEver: number;
  uploadedEver: number;
  uploadRatio: number;
  rateDownload: number;
  rateUpload: number;
  eta: number;
  peersConnected: number;
  peersSendingToUs: number;
  peersGettingFromUs: number;
  downloadDir: string;
  error: number;
  errorString: string;
  isFinished: boolean;
  addedDate: number;
  files: TorrentFileItem[];
}

const STATUS_LABELS: Record<number, string> = {
  0: 'Paused',
  1: 'Queued to Verify',
  2: 'Verifying',
  3: 'Queued',
  4: 'Downloading',
  5: 'Queued to Seed',
  6: 'Seeding',
};

export async function listTorrents(): Promise<TorrentInfo[]> {
  const res = await rpcCall<{ torrents: Array<Record<string, unknown>> }>('torrent-get', {
    fields: [
      'id',
      'name',
      'hashString',
      'status',
      'percentDone',
      'metadataPercentComplete',
      'totalSize',
      'sizeWhenDone',
      'downloadedEver',
      'uploadedEver',
      'uploadRatio',
      'rateDownload',
      'rateUpload',
      'eta',
      'peersConnected',
      'peersSendingToUs',
      'peersGettingFromUs',
      'downloadDir',
      'error',
      'errorString',
      'isFinished',
      'addedDate',
      'files',
      'fileStats',
    ],
  });

  return (res.torrents || []).map((t) => {
    const rawFiles = (t.files as Array<{ name: string; length: number; bytesCompleted: number }>) || [];
    const rawStats = (t.fileStats as Array<{ wanted: boolean; priority: number }>) || [];
    const files: TorrentFileItem[] = rawFiles.map((f, index) => ({
      index,
      name: f.name,
      length: f.length,
      bytesCompleted: f.bytesCompleted,
      wanted: rawStats[index]?.wanted ?? true,
      priority: rawStats[index]?.priority ?? 0,
    }));

    const statusNum = Number(t.status ?? 0);
    return {
      id: Number(t.id),
      name: String(t.name || ''),
      hashString: String(t.hashString || '').toLowerCase(),
      status: statusNum,
      statusLabel: STATUS_LABELS[statusNum] || 'Unknown',
      percentDone: Number(t.percentDone ?? 0),
      metadataPercentComplete: Number(t.metadataPercentComplete ?? 0),
      totalSize: Number(t.totalSize ?? 0),
      sizeWhenDone: Number(t.sizeWhenDone ?? 0),
      downloadedEver: Number(t.downloadedEver ?? 0),
      uploadedEver: Number(t.uploadedEver ?? 0),
      uploadRatio: Number(t.uploadRatio ?? 0),
      rateDownload: Number(t.rateDownload ?? 0),
      rateUpload: Number(t.rateUpload ?? 0),
      eta: Number(t.eta ?? -1),
      peersConnected: Number(t.peersConnected ?? 0),
      peersSendingToUs: Number(t.peersSendingToUs ?? 0),
      peersGettingFromUs: Number(t.peersGettingFromUs ?? 0),
      downloadDir: String(t.downloadDir || ''),
      error: Number(t.error ?? 0),
      errorString: String(t.errorString || ''),
      isFinished: Boolean(t.isFinished),
      addedDate: Number(t.addedDate ?? 0),
      files,
    };
  });
}

export async function addMagnetToTransmission(
  magnet: string,
  downloadDir: string,
  paused = false,
  btih?: string
): Promise<{
  mode: 'rpc' | 'app';
  usedTorrentFile: boolean;
  id?: number;
  hashString?: string;
  name?: string;
  duplicate?: boolean;
}> {
  fs.mkdirSync(downloadDir, { recursive: true });

  // Prefer the full .torrent file (includes file tree + BEP-19 WebSeed url-list)
  // so Transmission NEVER stalls on "Magnetized transfer — torrent metadata needed" even with 0 peers!
  const metainfo = btih ? await fetchTorrentFileBase64(btih) : null;
  const payload: Record<string, unknown> = {
    'download-dir': downloadDir,
    paused,
  };
  if (metainfo) {
    payload.metainfo = metainfo;
  } else {
    payload.filename = magnet;
  }

  const res = await rpcCall<Record<string, Record<string, unknown>>>('torrent-add', payload);
  const added = res['torrent-added'] || res['torrent-duplicate'];
  return {
    mode: 'rpc',
    usedTorrentFile: Boolean(metainfo),
    id: added ? Number(added.id) : undefined,
    hashString: added ? String(added.hashString || '').toLowerCase() : undefined,
    name: added ? String(added.name || '') : undefined,
    duplicate: Boolean(res['torrent-duplicate']),
  };
}

export async function upgradeStuckMagnetToTorrent(
  torrentId: number,
  btih: string,
  downloadDir: string
): Promise<{ upgraded: boolean; message: string }> {
  const metainfo = await fetchTorrentFileBase64(btih);
  if (!metainfo) {
    return {
      upgraded: false,
      message: 'Could not download full .torrent file from Pirate-Face for this hash.',
    };
  }
  // Remove stuck metadata-less magnet (keep any local data) and re-add with full .torrent metainfo
  await rpcCall('torrent-remove', { ids: [torrentId], 'delete-local-data': false });
  await rpcCall('torrent-add', {
    metainfo,
    'download-dir': downloadDir,
    paused: false,
  });
  return {
    upgraded: true,
    message: 'Upgraded to full .torrent file with embedded WebSeed! Download should begin immediately even with 0 peers.',
  };
}

export async function openMagnetInApp(magnet: string): Promise<void> {
  if (process.platform === 'darwin') {
    await execFileAsync('open', ['-a', 'Transmission', magnet]);
  } else if (process.platform === 'win32') {
    await execFileAsync('cmd', ['/c', 'start', '', magnet]);
  } else {
    await execFileAsync('xdg-open', [magnet]);
  }
}

export async function enableTransmissionRpcOnMac(): Promise<{ message: string; restarted: boolean }> {
  if (process.platform !== 'darwin') {
    throw new Error('Automatic Transmission RPC setup is macOS-only');
  }
  const prefs = readMacTransmissionPrefs();
  if (!prefs.installed) {
    throw new Error('Transmission.app was not found in /Applications');
  }

  // Note: macOS defaults should be written cleanly; if Transmission is running it may overwrite prefs on quit,
  // so we quit Transmission cleanly via AppleScript first, update prefs, then relaunch it.
  let restarted = false;
  if (prefs.running) {
    try {
      await execFileAsync('osascript', ['-e', 'tell application "Transmission" to quit']);
      // Wait up to 3s for clean exit so prefs are flushed before we write
      for (let i = 0; i < 12; i++) {
        await new Promise((r) => setTimeout(r, 250));
        if (!readMacTransmissionPrefs().running) break;
      }
      restarted = true;
    } catch {
      // ignore if quit failed
    }
  }

  await execFileAsync('defaults', ['write', 'org.m0k.transmission', 'RPC', '-bool', 'true']);
  await execFileAsync('defaults', ['write', 'org.m0k.transmission', 'RPCPort', '-int', '9091']);
  await execFileAsync('defaults', ['write', 'org.m0k.transmission', 'RPCAuthorize', '-bool', 'false']);
  await execFileAsync('defaults', ['write', 'org.m0k.transmission', 'RPCUseWhitelist', '-bool', 'true']);
  await execFileAsync('defaults', ['write', 'org.m0k.transmission', 'RPCWhitelist', '-string', '127.0.0.1,::1']);

  await execFileAsync('open', ['-a', 'Transmission']);

  // Wait up to 4s for RPC to come online
  for (let i = 0; i < 16; i++) {
    await new Promise((r) => setTimeout(r, 250));
    const st = await getTransmissionStatus();
    if (st.connected) {
      return {
        message: 'Transmission Remote Access (RPC on localhost:9091) enabled and connected!',
        restarted,
      };
    }
  }

  return {
    message:
      'Updated Transmission preferences and launched Transmission.app. If RPC is not yet active, open Transmission → Settings → Remote and verify "Enable remote access" is checked.',
    restarted,
  };
}

export async function controlTorrent(
  id: number,
  action: 'start' | 'stop' | 'verify' | 'remove' | 'remove-data'
): Promise<void> {
  if (action === 'start') {
    await rpcCall('torrent-start', { ids: [id] });
  } else if (action === 'stop') {
    await rpcCall('torrent-stop', { ids: [id] });
  } else if (action === 'verify') {
    await rpcCall('torrent-verify', { ids: [id] });
  } else if (action === 'remove') {
    await rpcCall('torrent-remove', { ids: [id], 'delete-local-data': false });
  } else if (action === 'remove-data') {
    await rpcCall('torrent-remove', { ids: [id], 'delete-local-data': true });
  }
}

export async function setTorrentFileSelection(
  id: number,
  wantedIndices: number[],
  unwantedIndices: number[]
): Promise<void> {
  const args: Record<string, unknown> = { ids: [id] };
  if (wantedIndices.length > 0) args['files-wanted'] = wantedIndices;
  if (unwantedIndices.length > 0) args['files-unwanted'] = unwantedIndices;
  await rpcCall('torrent-set', args);
}

export function sanitizeFolderName(org: string, repo: string): string {
  return `${org}__${repo}`.replace(/[^a-zA-Z0-9._-]/g, '_');
}

export function getModelDownloadDir(libraryDir: string, org: string, repo: string): string {
  return path.join(libraryDir, sanitizeFolderName(org, repo));
}
