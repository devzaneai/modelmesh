import fs from 'node:fs';
import path from 'node:path';
import { getDb, getModelByBtih } from './db.ts';
import { fetchTorrentFileBase64 } from './enrichment.ts';
import { LIBRARY_DIR } from './hardware.ts';
import { runAutoSetupCheck } from './runner.ts';
import {
  getModelDownloadDir,
  getTransmissionStatus,
  listTorrents,
  rpcCall,
  setTorrentFileSelection,
} from './transmission.ts';

export interface ParsedTorrentFile {
  index: number;
  relPath: string;
  length: number;
  isPad: boolean;
}

export interface ParsedTorrent {
  name: string;
  files: ParsedTorrentFile[];
  totalSize: number;
  webseeds: string[];
  rawBase64: string;
}

export interface TurboJob {
  btih: string;
  fullName: string;
  org: string;
  repo: string;
  format: string;
  downloadDir: string;
  status:
    | 'fetching_torrent'
    | 'downloading'
    | 'verifying_transmission'
    | 'seeding'
    | 'ready_no_transmission'
    | 'cancelled'
    | 'error';
  message: string;
  totalBytes: number;
  downloadedBytes: number;
  percent: number;
  speedBytesPerSec: number;
  etaSeconds: number | null;
  currentFile: string;
  filesDone: number;
  filesTotal: number;
  startedAt: number;
  updatedAt: number;
  error: string | null;
}

const activeJobs = new Map<string, TurboJob>();
const jobControllers = new Map<string, AbortController>();

// ---------- Binary-Safe Bencode Parser for .torrent Files ----------

type BVal = number | Buffer | BVal[] | Map<string, BVal>;

function bdecode(buf: Buffer): BVal {
  let pos = 0;

  function parse(): BVal {
    if (pos >= buf.length) throw new Error('Unexpected EOF in .torrent');
    const c = buf[pos];
    if (c === 0x69) {
      pos++;
      const end = buf.indexOf(0x65, pos);
      if (end === -1) throw new Error('Unterminated bencode int');
      const num = Number(buf.subarray(pos, end).toString('ascii'));
      pos = end + 1;
      return num;
    }
    if (c === 0x6c) {
      pos++;
      const list: BVal[] = [];
      while (pos < buf.length && buf[pos] !== 0x65) {
        list.push(parse());
      }
      pos++;
      return list;
    }
    if (c === 0x64) {
      pos++;
      const map = new Map<string, BVal>();
      while (pos < buf.length && buf[pos] !== 0x65) {
        const k = parse() as Buffer;
        const v = parse();
        map.set(k.toString('utf8'), v);
      }
      pos++;
      return map;
    }
    const colon = buf.indexOf(0x3a, pos);
    if (colon === -1) throw new Error('Invalid bencode string');
    const len = Number(buf.subarray(pos, colon).toString('ascii'));
    pos = colon + 1;
    const out = buf.subarray(pos, pos + len);
    pos += len;
    return out;
  }

  return parse();
}

export function parseTorrentBase64(base64: string): ParsedTorrent {
  const buf = Buffer.from(base64, 'base64');
  const root = bdecode(buf);
  if (!(root instanceof Map)) throw new Error('Invalid .torrent root');

  const info = root.get('info');
  if (!(info instanceof Map)) throw new Error('Missing info dict in .torrent');

  const nameBuf = info.get('name');
  const name = Buffer.isBuffer(nameBuf) ? nameBuf.toString('utf8') : 'model';

  const webseeds: string[] = [];
  const urlList = root.get('url-list');
  if (Buffer.isBuffer(urlList)) {
    webseeds.push(urlList.toString('utf8'));
  } else if (Array.isArray(urlList)) {
    for (const item of urlList) {
      if (Buffer.isBuffer(item)) webseeds.push(item.toString('utf8'));
    }
  }

  const files: ParsedTorrentFile[] = [];
  const rawFiles = info.get('files');
  if (Array.isArray(rawFiles)) {
    let idx = 0;
    for (const entry of rawFiles) {
      if (!(entry instanceof Map)) continue;
      const length = Number(entry.get('length') || 0);
      const pathList = entry.get('path');
      const attrBuf = entry.get('attr');
      const attr = Buffer.isBuffer(attrBuf) ? attrBuf.toString('utf8') : '';
      const segs = Array.isArray(pathList)
        ? pathList.filter(Buffer.isBuffer).map((b) => b.toString('utf8'))
        : [];
      const relPath = segs.join('/');
      const isPad = attr.includes('p') || segs[0] === '.pad';
      files.push({ index: idx++, relPath, length, isPad });
    }
  } else {
    const length = Number(info.get('length') || 0);
    files.push({ index: 0, relPath: name, length, isPad: false });
  }

  const totalSize = files.reduce((s, f) => s + f.length, 0);
  return { name, files, totalSize, webseeds, rawBase64: base64 };
}

function encodePathSegments(relPath: string): string {
  return relPath
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
}

function buildDownloadUrls(
  torrent: ParsedTorrent,
  file: ParsedTorrentFile,
  fallbackMeta: { org?: string; repo?: string; commit?: string | null }
): string[] {
  const urls: string[] = [];
  const encodedRel = encodePathSegments(file.relPath);
  const encodedName = encodeURIComponent(torrent.name);

  // 1. Direct Hugging Face CDN URL (fastest, zero redirect overhead, full Range resume!)
  let org = fallbackMeta.org || '';
  let repo = fallbackMeta.repo || '';
  let commit = fallbackMeta.commit || '';

  for (const ws of torrent.webseeds) {
    try {
      const u = new URL(ws);
      const parts = u.pathname.replace(/^\/+|\/+$/g, '').split('/');
      if (parts.length >= 5 && parts[0] === 'api' && parts[1] === 'ws') {
        org = decodeURIComponent(parts[2]);
        repo = decodeURIComponent(parts[3]);
        commit = parts[4];
      }
    } catch {
      // ignore
    }
  }

  if (org && repo && commit && org !== 'unknown') {
    urls.push(
      `https://huggingface.co/${encodeURIComponent(org)}/${encodeURIComponent(repo)}/resolve/${encodeURIComponent(commit)}/${encodedRel}`
    );
  }

  // 2. Embedded BEP-19 WebSeed URL fallback
  for (const ws of torrent.webseeds) {
    const base = ws.endsWith('/') ? ws : `${ws}/`;
    const isSingle = torrent.files.length === 1 && file.relPath === torrent.name;
    urls.push(isSingle ? `${base}${encodedName}` : `${base}${encodedName}/${encodedRel}`);
  }

  return Array.from(new Set(urls));
}

function writePadFile(destPath: string, length: number): void {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });
  if (fs.existsSync(destPath) && fs.statSync(destPath).size === length) return;

  const fd = fs.openSync(destPath, 'w');
  try {
    const chunkSize = Math.min(1024 * 1024, Math.max(1, length));
    const zeroBuf = Buffer.alloc(chunkSize);
    let remaining = length;
    while (remaining > 0) {
      const toWrite = Math.min(chunkSize, remaining);
      fs.writeSync(fd, zeroBuf, 0, toWrite);
      remaining -= toWrite;
    }
  } finally {
    fs.closeSync(fd);
  }
}

async function probeRangeSupport(
  url: string,
  signal: AbortSignal
): Promise<{ ok: boolean; acceptsRanges: boolean; finalUrl: string; contentLength: number }> {
  const res = await fetch(url, {
    method: 'HEAD',
    headers: { 'User-Agent': 'ModelMesh/1.0' },
    redirect: 'follow',
    signal,
  });
  if (!res.ok) {
    return { ok: false, acceptsRanges: false, finalUrl: url, contentLength: 0 };
  }
  const acceptRanges = (res.headers.get('accept-ranges') || '').toLowerCase();
  const len = Number(res.headers.get('content-length') || 0);
  return {
    ok: true,
    acceptsRanges: acceptRanges.includes('bytes') || len > 0,
    finalUrl: res.url || url,
    contentLength: len,
  };
}

async function downloadParallelRanges(
  url: string,
  partPath: string,
  expectedLength: number,
  signal: AbortSignal,
  onBytes: (deltaBytes: number) => void
): Promise<void> {
  // Split into 8 MB chunks across 6 concurrent HTTP Range workers for maximum throughput on high-BDP/fiber links.
  const CONCURRENCY = 6;
  const CHUNK_SIZE = 8 * 1024 * 1024;
  const fh = await fs.promises.open(partPath, 'w');
  try {
    await fh.truncate(expectedLength);

    const chunks: Array<{ start: number; end: number }> = [];
    for (let start = 0; start < expectedLength; start += CHUNK_SIZE) {
      chunks.push({ start, end: Math.min(expectedLength - 1, start + CHUNK_SIZE - 1) });
    }

    let nextIdx = 0;
    const worker = async () => {
      while (true) {
        if (signal.aborted) throw new Error('Cancelled');
        const idx = nextIdx++;
        if (idx >= chunks.length) break;
        const { start, end } = chunks[idx];

        let attempt = 0;
        while (true) {
          attempt++;
          if (signal.aborted) throw new Error('Cancelled');
          let chunkWritten = 0;
          try {
            const res = await fetch(url, {
              headers: {
                'User-Agent': 'ModelMesh/1.0',
                Range: `bytes=${start}-${end}`,
              },
              redirect: 'follow',
              signal,
            });
            if (res.status !== 206 || !res.body) {
              throw new Error(`HTTP ${res.status} on Range ${start}-${end}`);
            }

            let writeOffset = start;
            const reader = res.body.getReader();
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              if (value && value.byteLength > 0) {
                await fh.write(value, 0, value.byteLength, writeOffset);
                writeOffset += value.byteLength;
                chunkWritten += value.byteLength;
                onBytes(value.byteLength);
              }
            }
            const expectedChunkLen = end - start + 1;
            if (chunkWritten !== expectedChunkLen) {
              throw new Error(`Short read: ${chunkWritten}/${expectedChunkLen}`);
            }
            break;
          } catch (err) {
            if (signal.aborted) throw err;
            if (chunkWritten > 0) onBytes(-chunkWritten);
            if (attempt >= 4) throw err;
            await new Promise((r) => setTimeout(r, attempt * 600));
          }
        }
      }
    };

    await Promise.all(Array.from({ length: Math.min(CONCURRENCY, chunks.length) }, () => worker()));
  } finally {
    await fh.close();
  }
}

async function streamFileWithResume(
  urls: string[],
  destPath: string,
  expectedLength: number,
  signal: AbortSignal,
  onBytes: (deltaBytes: number) => void
): Promise<void> {
  fs.mkdirSync(path.dirname(destPath), { recursive: true });

  // Already complete on disk? Skip immediately!
  if (fs.existsSync(destPath)) {
    const existingSize = fs.statSync(destPath).size;
    if (existingSize === expectedLength) {
      onBytes(expectedLength);
      return;
    }
  }

  const partPath = `${destPath}.modelmesh-part`;
  let lastError: Error | null = null;

  for (const url of urls) {
    if (signal.aborted) throw new Error('Cancelled');
    try {
      // Use 6-stream parallel Range downloads for files >= 16 MB for higher throughput on high-latency links.
      if (expectedLength >= 16 * 1024 * 1024 && !fs.existsSync(partPath)) {
        const probe = await probeRangeSupport(url, signal).catch(() => null);
        if (probe?.ok && probe.acceptsRanges) {
          await downloadParallelRanges(probe.finalUrl, partPath, expectedLength, signal, onBytes);
          fs.renameSync(partPath, destPath);
          return;
        }
      }

      // Single-stream fallback with byte-offset resume
      let existingBytes = 0;
      if (fs.existsSync(partPath)) {
        const st = fs.statSync(partPath);
        if (st.size > 0 && st.size < expectedLength) {
          existingBytes = st.size;
        }
      }

      const headers: Record<string, string> = {
        'User-Agent': 'ModelMesh/1.0',
      };
      if (existingBytes > 0) {
        headers['Range'] = `bytes=${existingBytes}-`;
      }

      const res = await fetch(url, {
        headers,
        redirect: 'follow',
        signal,
      });

      if (!res.ok || !res.body) {
        throw new Error(`HTTP ${res.status} ${res.statusText} from ${new URL(url).hostname}`);
      }

      const isResumed = res.status === 206 && existingBytes > 0;
      if (isResumed) {
        onBytes(existingBytes);
      } else {
        existingBytes = 0;
      }

      const ws = fs.createWriteStream(partPath, { flags: isResumed ? 'a' : 'w' });
      const reader = res.body.getReader();

      try {
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          if (value && value.byteLength > 0) {
            if (!ws.write(value)) {
              await new Promise<void>((resolve, reject) => {
                ws.once('drain', resolve);
                ws.once('error', reject);
              });
            }
            onBytes(value.byteLength);
          }
        }
      } finally {
        await new Promise<void>((resolve, reject) => {
          ws.end(() => resolve());
          ws.on('error', reject);
        });
      }

      const finalSize = fs.statSync(partPath).size;
      if (expectedLength > 0 && finalSize !== expectedLength) {
        throw new Error(`Size mismatch for ${path.basename(destPath)}: got ${finalSize}, expected ${expectedLength}`);
      }
      fs.renameSync(partPath, destPath);
      return;
    } catch (err) {
      if (signal.aborted) throw err;
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  throw lastError || new Error(`Failed to download ${path.basename(destPath)}`);
}

function selectSmartQuantFiles(files: ParsedTorrentFile[]): Set<number> {
  const ggufs = files.filter((f) => !f.isPad && f.relPath.toLowerCase().endsWith('.gguf'));
  if (ggufs.length <= 1) {
    return new Set(files.map((f) => f.index));
  }

  const preferredPatterns = [/q4_k_m/i, /ud-q4_k_xl/i, /q6_k/i, /q8_0/i, /q5_k_m/i, /iq4_xs/i];
  let chosenPrefix: string | null = null;
  for (const pat of preferredPatterns) {
    const hit = ggufs.find((f) => pat.test(f.relPath) && !f.relPath.toLowerCase().includes('mmproj'));
    if (hit) {
      chosenPrefix = hit.relPath.replace(/-\d{5}-of-\d{5}\.gguf$/i, '');
      break;
    }
  }

  const selected = new Set<number>();
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (f.isPad) {
      // Keep pad file if the preceding real file was selected
      if (i > 0 && selected.has(files[i - 1].index)) selected.add(f.index);
      continue;
    }
    const low = f.relPath.toLowerCase();
    if (!low.endsWith('.gguf')) {
      if (f.length < 25 * 1024 * 1024) selected.add(f.index);
      continue;
    }
    if (low.includes('mmproj')) {
      selected.add(f.index);
      continue;
    }
    const norm = f.relPath.replace(/-\d{5}-of-\d{5}\.gguf$/i, '');
    if (chosenPrefix && norm === chosenPrefix) {
      selected.add(f.index);
    }
  }

  // Safety fallback if nothing matched
  if (selected.size === 0) return new Set(files.map((f) => f.index));
  return selected;
}

// ---------- Public API ----------

export function listTurboJobs(): TurboJob[] {
  return Array.from(activeJobs.values()).sort((a, b) => b.startedAt - a.startedAt);
}

export function cancelTurboJob(btih: string): boolean {
  const key = btih.toLowerCase();
  const ctrl = jobControllers.get(key);
  if (ctrl) {
    ctrl.abort();
    jobControllers.delete(key);
  }
  const job = activeJobs.get(key);
  if (job && (job.status === 'fetching_torrent' || job.status === 'downloading')) {
    job.status = 'cancelled';
    job.message = 'Cancelled by user';
    job.speedBytesPerSec = 0;
    job.updatedAt = Date.now();
    return true;
  }
  return false;
}

export async function startTurboDirectToSeed(params: {
  btih: string;
  downloadDir?: string;
  smartQuantOnly?: boolean;
}): Promise<TurboJob> {
  const key = params.btih.toLowerCase();
  const existing = activeJobs.get(key);
  if (existing && (existing.status === 'fetching_torrent' || existing.status === 'downloading' || existing.status === 'verifying_transmission')) {
    return existing;
  }

  const model = getModelByBtih(key) as Record<string, unknown> | undefined;
  const org = model ? String(model.org) : 'unknown';
  const repo = model ? String(model.repo) : key.slice(0, 12);
  const fullName = model ? String(model.full_name) : repo;
  const format = model ? String(model.format) : 'GGUF';
  const magnet = model ? String(model.magnet) : `magnet:?xt=urn:btih:${key}`;
  const commit = model?.commit_sha ? String(model.commit_sha) : null;

  const downloadDir = params.downloadDir || getModelDownloadDir(LIBRARY_DIR, org, repo);
  fs.mkdirSync(downloadDir, { recursive: true });

  const now = Date.now();
  const job: TurboJob = {
    btih: key,
    fullName,
    org,
    repo,
    format,
    downloadDir,
    status: 'fetching_torrent',
    message: 'Fetching verified .torrent manifest...',
    totalBytes: 0,
    downloadedBytes: 0,
    percent: 0,
    speedBytesPerSec: 0,
    etaSeconds: null,
    currentFile: '',
    filesDone: 0,
    filesTotal: 0,
    startedAt: now,
    updatedAt: now,
    error: null,
  };

  activeJobs.set(key, job);
  const controller = new AbortController();
  jobControllers.set(key, controller);

  // Register in managed_downloads so Auto-Setup tracks it cleanly
  const isoNow = new Date().toISOString();
  getDb()
    .prepare(
      `INSERT OR REPLACE INTO managed_downloads (
        btih, full_name, org, repo, format, magnet, download_dir,
        auto_setup, setup_status, setup_message, local_model_id, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
    )
    .run(
      key,
      fullName,
      org,
      repo,
      format,
      magnet,
      downloadDir,
      1,
      'downloading',
      'Turbo Direct-to-Seed: streaming from CDN at full speed...',
      null,
      isoNow,
      isoNow
    );

  // Run asynchronously in background
  void (async () => {
    try {
      const base64 = await fetchTorrentFileBase64(key);
      if (!base64) {
        throw new Error('Could not fetch .torrent file from Pirate-Face for this hash.');
      }
      const parsed = parseTorrentBase64(base64);

      const selectedSet = params.smartQuantOnly
        ? selectSmartQuantFiles(parsed.files)
        : new Set(parsed.files.map((f) => f.index));
      const targetFiles = parsed.files.filter((f) => selectedSet.has(f.index));
      const realFiles = targetFiles.filter((f) => !f.isPad);
      const padFiles = targetFiles.filter((f) => f.isPad);

      const totalRealBytes = realFiles.reduce((s, f) => s + f.length, 0);
      job.totalBytes = totalRealBytes;
      job.filesTotal = realFiles.length;
      job.status = 'downloading';
      job.message = `Streaming ${realFiles.length} file(s) from high-speed CDN...`;
      job.updatedAt = Date.now();

      const isSingleFile = parsed.files.length === 1 && parsed.files[0].relPath === parsed.name;
      const baseFolder = isSingleFile ? downloadDir : path.join(downloadDir, parsed.name);
      fs.mkdirSync(baseFolder, { recursive: true });

      // 1. Write BEP-47 .pad/* zero-byte alignment files locally in milliseconds (guarantees 100% BitTorrent hash match!)
      for (const pad of padFiles) {
        if (controller.signal.aborted) throw new Error('Cancelled');
        const dest = path.join(baseFolder, ...pad.relPath.split('/'));
        writePadFile(dest, pad.length);
      }

      // 2. Stream all real model weights from CDN with rolling speed calculation
      let downloaded = 0;
      let speedWindowBytes = 0;
      let speedWindowStart = Date.now();

      for (const file of realFiles) {
        if (controller.signal.aborted) throw new Error('Cancelled');
        job.currentFile = file.relPath;
        job.updatedAt = Date.now();

        const dest = isSingleFile
          ? path.join(downloadDir, path.basename(file.relPath))
          : path.join(baseFolder, ...file.relPath.split('/'));
        const urls = buildDownloadUrls(parsed, file, { org, repo, commit });

        await streamFileWithResume(urls, dest, file.length, controller.signal, (delta) => {
          downloaded += delta;
          speedWindowBytes += delta;
          const nowTs = Date.now();
          const elapsed = nowTs - speedWindowStart;
          if (elapsed >= 400) {
            job.speedBytesPerSec = Math.round((speedWindowBytes / elapsed) * 1000);
            speedWindowBytes = 0;
            speedWindowStart = nowTs;
          }
          job.downloadedBytes = Math.min(downloaded, totalRealBytes);
          job.percent = totalRealBytes > 0 ? Math.min(100, Math.round((downloaded / totalRealBytes) * 1000) / 10) : 100;
          if (job.speedBytesPerSec > 0 && totalRealBytes > downloaded) {
            job.etaSeconds = Math.ceil((totalRealBytes - downloaded) / job.speedBytesPerSec);
          } else {
            job.etaSeconds = 0;
          }
          job.updatedAt = nowTs;
        });

        job.filesDone++;
      }

      job.downloadedBytes = totalRealBytes;
      job.percent = 100;
      job.speedBytesPerSec = 0;
      job.etaSeconds = 0;
      job.currentFile = '';

      // 3. Hand off to Transmission for 100% cryptographic hash verification & P2P seeding!
      job.status = 'verifying_transmission';
      job.message = 'Files complete! Handing off to Transmission to hash-verify & start seeding...';
      job.updatedAt = Date.now();

      const txStatus = await getTransmissionStatus();
      if (txStatus.connected) {
        // Remove any previously stalled torrent for the same hash WITHOUT deleting our downloaded files
        const currentTorrents = await listTorrents().catch(() => []);
        const existingTx = currentTorrents.find((t) => t.hashString.toLowerCase() === key);
        if (existingTx) {
          await rpcCall('torrent-remove', { ids: [existingTx.id], 'delete-local-data': false });
          // Give Transmission ~500ms to finish releasing the old infohash before re-adding
          await new Promise((r) => setTimeout(r, 500));
        }

        // Add full .torrent pointing directly to the completed downloadDir (retry once if Transmission still releasing old id)
        let addRes = await rpcCall<Record<string, Record<string, unknown>>>('torrent-add', {
          metainfo: parsed.rawBase64,
          'download-dir': downloadDir,
          paused: true,
        });
        if (!addRes['torrent-added'] && addRes['torrent-duplicate']) {
          await new Promise((r) => setTimeout(r, 600));
          addRes = await rpcCall<Record<string, Record<string, unknown>>>('torrent-add', {
            metainfo: parsed.rawBase64,
            'download-dir': downloadDir,
            paused: true,
          });
        }
        const added = addRes['torrent-added'] || addRes['torrent-duplicate'];
        const txId = added ? Number(added.id) : null;

        if (txId !== null) {
          // If selective quant mode was used, mark unselected files unwanted before verify/start
          if (params.smartQuantOnly && targetFiles.length < parsed.files.length) {
            const wantedIdx = parsed.files.filter((f) => selectedSet.has(f.index)).map((f) => f.index);
            const unwantedIdx = parsed.files.filter((f) => !selectedSet.has(f.index)).map((f) => f.index);
            await setTorrentFileSelection(txId, wantedIdx, unwantedIdx);
          }
          await rpcCall('torrent-verify', { ids: [txId] });
          await rpcCall('torrent-start', { ids: [txId] });
        }

        job.status = 'seeding';
        job.message = '100% downloaded, handed to Transmission for verification & P2P seeding, and ready in Local Runner!';
        job.updatedAt = Date.now();
      } else {
        job.status = 'ready_no_transmission';
        job.message = '100% downloaded & ready in Local Runner! (Connect Transmission anytime to seed this model.)';
        job.updatedAt = Date.now();
      }

      // Immediately update managed_downloads & trigger Auto-Setup scan
      getDb()
        .prepare(`UPDATE managed_downloads SET setup_status = ?, setup_message = ?, updated_at = ? WHERE btih = ?`)
        .run('ready', job.message, new Date().toISOString(), key);
      await runAutoSetupCheck();
    } catch (err) {
      if (controller.signal.aborted) {
        job.status = 'cancelled';
        job.message = 'Cancelled';
      } else {
        const msg = err instanceof Error ? err.message : String(err);
        job.status = 'error';
        job.error = msg;
        job.message = `Turbo download failed: ${msg}`;
      }
      job.speedBytesPerSec = 0;
      job.updatedAt = Date.now();
    } finally {
      jobControllers.delete(key);
    }
  })();

  return job;
}
