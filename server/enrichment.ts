import { getDb } from './db.ts';

const TRACKER_SCRAPE_URL = 'http://tracker.pirateface.co:6969/scrape';
const PIRATEFACE_BASE = 'https://pirateface.co';
const SCRAPE_TTL_MS = 90_000; // Refresh live peer counts if older than 90s

export interface LiveEnrichment {
  btih: string;
  seeders: number | null;
  leechers: number | null;
  snatched: number | null;
  scraped_at: number | null;
  disk_size_bytes: number | null;
  file_count: number | null;
  license: string | null;
  hf_likes: number | null;
  hf_downloads: number | null;
}

export interface RemoteFileEntry {
  path: string;
  size: number;
}

// ---------- Minimal Binary-Safe Bencode Decoder (for Tracker Scrape) ----------

type BencodeVal = number | Buffer | BencodeVal[] | Map<string, BencodeVal>;

function decodeBencode(buf: Buffer): BencodeVal | null {
  let pos = 0;

  function parse(): BencodeVal {
    if (pos >= buf.length) throw new Error('Unexpected EOF');
    const c = buf[pos];

    // Integer: i<num>e
    if (c === 0x69) {
      pos++;
      const end = buf.indexOf(0x65, pos);
      if (end === -1) throw new Error('Unterminated int');
      const num = Number(buf.subarray(pos, end).toString('ascii'));
      pos = end + 1;
      return num;
    }

    // List: l...e
    if (c === 0x6c) {
      pos++;
      const arr: BencodeVal[] = [];
      while (pos < buf.length && buf[pos] !== 0x65) {
        arr.push(parse());
      }
      pos++;
      return arr;
    }

    // Dict: d...e (keep raw binary keys as hex when 20 bytes inside `files`, else utf8)
    if (c === 0x64) {
      pos++;
      const map = new Map<string, BencodeVal>();
      while (pos < buf.length && buf[pos] !== 0x65) {
        const keyBuf = parse() as Buffer;
        const val = parse();
        const keyStr = keyBuf.length === 20 ? keyBuf.toString('hex') : keyBuf.toString('utf8');
        map.set(keyStr, val);
      }
      pos++;
      return map;
    }

    // Byte string: <len>:<bytes>
    const colon = buf.indexOf(0x3a, pos);
    if (colon === -1) throw new Error('Missing colon');
    const len = Number(buf.subarray(pos, colon).toString('ascii'));
    if (Number.isNaN(len) || len < 0) throw new Error('Invalid byte string len');
    pos = colon + 1;
    const slice = buf.subarray(pos, pos + len);
    pos += len;
    return slice;
  }

  try {
    return parse();
  } catch {
    return null;
  }
}

function encodeInfoHashQuery(hexHash: string): string {
  const bytes = Buffer.from(hexHash, 'hex');
  let out = '';
  for (const b of bytes) {
    // Unreserved URI chars: A-Z a-z 0-9 - _ . ~
    if (
      (b >= 0x30 && b <= 0x39) ||
      (b >= 0x41 && b <= 0x5a) ||
      (b >= 0x61 && b <= 0x7a) ||
      b === 0x2d ||
      b === 0x2e ||
      b === 0x5f ||
      b === 0x7e
    ) {
      out += String.fromCharCode(b);
    } else {
      out += '%' + b.toString(16).toUpperCase().padStart(2, '0');
    }
  }
  return out;
}

// ---------- Batch Tracker Scrape (Real-Time Seeders & Leechers) ----------

export async function scrapeTrackerBatch(
  btihs: string[]
): Promise<Map<string, { seeders: number; leechers: number; snatched: number }>> {
  const results = new Map<string, { seeders: number; leechers: number; snatched: number }>();
  const valid = btihs.map((h) => h.toLowerCase()).filter((h) => /^[0-9a-f]{40}$/.test(h));
  if (valid.length === 0) return results;

  // Scrape in chunks of 45 hashes per HTTP request
  const chunkSize = 45;
  for (let i = 0; i < valid.length; i += chunkSize) {
    const chunk = valid.slice(i, i + chunkSize);
    const qs = chunk.map((h) => `info_hash=${encodeInfoHashQuery(h)}`).join('&');
    try {
      const res = await fetch(`${TRACKER_SCRAPE_URL}?${qs}`, {
        headers: { 'User-Agent': 'Transmission/4.0.6' },
        signal: AbortSignal.timeout(5000),
      });
      if (!res.ok) continue;
      const buf = Buffer.from(await res.arrayBuffer());
      const decoded = decodeBencode(buf);
      if (!(decoded instanceof Map)) continue;
      const filesMap = decoded.get('files');
      if (!(filesMap instanceof Map)) continue;

      for (const h of chunk) {
        const entry = filesMap.get(h);
        if (entry instanceof Map) {
          results.set(h, {
            seeders: Number(entry.get('complete') || 0),
            leechers: Number(entry.get('incomplete') || 0),
            snatched: Number(entry.get('downloaded') || 0),
          });
        } else {
          // Hash not active on tracker right now => 0 peers
          results.set(h, { seeders: 0, leechers: 0, snatched: 0 });
        }
      }
    } catch {
      // Tracker unreachable or timeout — leave unpopulated
    }
  }

  return results;
}

// ---------- Exact Disk Size & File Manifest from Pirate-Face / Hugging Face ----------

interface FetchedRepoMeta {
  disk_size_bytes: number | null;
  file_count: number | null;
  license: string | null;
  hf_likes: number | null;
  hf_downloads: number | null;
  files: RemoteFileEntry[];
}

export async function fetchRepoSizeAndFiles(org: string, repo: string): Promise<FetchedRepoMeta> {
  // 1. Primary: Pirate-Face Model API (has exact torrent sizeBytes + manifest + snapshot.files)
  try {
    const url = `${PIRATEFACE_BASE}/api/models/${encodeURIComponent(org)}/${encodeURIComponent(repo)}`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'ModelMesh/1.0' },
      signal: AbortSignal.timeout(6500),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        modelRow?: {
          sizeBytes?: number;
          repoBytes?: number;
          license?: string;
          likes?: number;
          downloads?: number;
          snapshot?: {
            sizeBytes?: number;
            repoBytes?: number;
            license?: string;
            likes?: number;
            downloads?: number;
            files?: Array<{ path: string; size: number }>;
          };
        };
        torrent?: {
          sizeBytes?: number;
          manifest?: Array<{ path: string; size?: number; length?: number }>;
        };
      };

      const mr = data.modelRow;
      const snap = mr?.snapshot;
      const tor = data.torrent;

      const files: RemoteFileEntry[] = [];
      if (Array.isArray(snap?.files) && snap.files.length > 0) {
        for (const f of snap.files) {
          files.push({ path: f.path, size: Number(f.size || 0) });
        }
      } else if (Array.isArray(tor?.manifest) && tor.manifest.length > 0) {
        for (const f of tor.manifest) {
          files.push({ path: f.path, size: Number(f.size ?? f.length ?? 0) });
        }
      }

      const summedFiles = files.reduce((acc, f) => acc + f.size, 0);
      const diskBytes =
        Number(tor?.sizeBytes || 0) ||
        Number(mr?.sizeBytes || 0) ||
        Number(snap?.sizeBytes || 0) ||
        Number(mr?.repoBytes || 0) ||
        summedFiles ||
        null;

      if (diskBytes !== null || files.length > 0) {
        return {
          disk_size_bytes: diskBytes,
          file_count: files.length || null,
          license: mr?.license || snap?.license || null,
          hf_likes: typeof mr?.likes === 'number' ? mr.likes : typeof snap?.likes === 'number' ? snap.likes : null,
          hf_downloads:
            typeof mr?.downloads === 'number'
              ? mr.downloads
              : typeof snap?.downloads === 'number'
                ? snap.downloads
                : null,
          files,
        };
      }
    }
  } catch {
    // Fall through to HF API fallback
  }

  // 2. Fallback: Hugging Face API with ?blobs=true
  try {
    const hfUrl = `https://huggingface.co/api/models/${encodeURIComponent(org)}/${encodeURIComponent(repo)}?blobs=true`;
    const res = await fetch(hfUrl, {
      headers: { 'User-Agent': 'ModelMesh/1.0' },
      signal: AbortSignal.timeout(6500),
    });
    if (res.ok) {
      const data = (await res.json()) as {
        likes?: number;
        downloads?: number;
        cardData?: { license?: string };
        siblings?: Array<{ rfilename: string; size?: number; lfs?: { size?: number } }>;
      };
      const files: RemoteFileEntry[] = (data.siblings || []).map((s) => ({
        path: s.rfilename,
        size: Number(s.lfs?.size ?? s.size ?? 0),
      }));
      const totalBytes = files.reduce((acc, f) => acc + f.size, 0);
      return {
        disk_size_bytes: totalBytes > 0 ? totalBytes : null,
        file_count: files.length || null,
        license: data.cardData?.license || null,
        hf_likes: typeof data.likes === 'number' ? data.likes : null,
        hf_downloads: typeof data.downloads === 'number' ? data.downloads : null,
        files,
      };
    }
  } catch {
    // ignore
  }

  return {
    disk_size_bytes: null,
    file_count: null,
    license: null,
    hf_likes: null,
    hf_downloads: null,
    files: [],
  };
}

// ---------- Enrich a Page of Models (Batch Live Peers + Cached Disk Sizes) ----------

const inFlightSizeFetches = new Map<string, Promise<FetchedRepoMeta>>();

async function getRepoMetaDedup(org: string, repo: string): Promise<FetchedRepoMeta> {
  const key = `${org}/${repo}`;
  const existing = inFlightSizeFetches.get(key);
  if (existing) return existing;
  const p = fetchRepoSizeAndFiles(org, repo).finally(() => {
    inFlightSizeFetches.delete(key);
  });
  inFlightSizeFetches.set(key, p);
  return p;
}

export async function enrichModelsBatch(
  btihs: string[],
  opts: { forceScrape?: boolean } = {}
): Promise<Record<string, LiveEnrichment>> {
  const clean = Array.from(new Set(btihs.map((b) => b.toLowerCase()))).slice(0, 60);
  if (clean.length === 0) return {};

  const db = getDb();
  const placeholders = clean.map(() => '?').join(', ');
  const rows = db
    .prepare(
      `SELECT btih, org, repo, disk_size_bytes, file_count, size_fetched_at, seeders, leechers, snatched, scraped_at, license, hf_likes, hf_downloads
       FROM models WHERE btih IN (${placeholders})`
    )
    .all(...clean) as Array<{
    btih: string;
    org: string;
    repo: string;
    disk_size_bytes: number | null;
    file_count: number | null;
    size_fetched_at: number | null;
    seeders: number | null;
    leechers: number | null;
    snatched: number | null;
    scraped_at: number | null;
    license: string | null;
    hf_likes: number | null;
    hf_downloads: number | null;
  }>;

  const now = Date.now();
  const out: Record<string, LiveEnrichment> = {};
  const needScrape: string[] = [];
  const needSize: Array<{ btih: string; org: string; repo: string }> = [];

  for (const r of rows) {
    out[r.btih] = {
      btih: r.btih,
      seeders: r.seeders,
      leechers: r.leechers,
      snatched: r.snatched,
      scraped_at: r.scraped_at,
      disk_size_bytes: r.disk_size_bytes,
      file_count: r.file_count,
      license: r.license,
      hf_likes: r.hf_likes,
      hf_downloads: r.hf_downloads,
    };
    if (opts.forceScrape || !r.scraped_at || now - r.scraped_at > SCRAPE_TTL_MS) {
      needScrape.push(r.btih);
    }
    if (r.disk_size_bytes === null && !r.size_fetched_at && r.org !== 'unknown') {
      needSize.push({ btih: r.btih, org: r.org, repo: r.repo });
    }
  }

  // Run tracker batch scrape + bounded parallel size fetches simultaneously!
  const scrapePromise = needScrape.length > 0 ? scrapeTrackerBatch(needScrape) : Promise.resolve(new Map());

  const sizeResults = new Map<string, FetchedRepoMeta>();
  const concurrency = 8;
  const queue = [...needSize];
  const workers = Array.from({ length: Math.min(concurrency, queue.length) }, async () => {
    while (queue.length > 0) {
      const item = queue.shift();
      if (!item) break;
      const meta = await getRepoMetaDedup(item.org, item.repo);
      sizeResults.set(item.btih, meta);
    }
  });

  const [scrapedMap] = await Promise.all([scrapePromise, Promise.all(workers)]);

  // Persist updates to SQLite in one fast transaction
  const updateScrape = db.prepare(
    `UPDATE models SET seeders = ?, leechers = ?, snatched = ?, scraped_at = ? WHERE btih = ?`
  );
  const updateSize = db.prepare(
    `UPDATE models SET disk_size_bytes = ?, file_count = ?, license = ?, hf_likes = ?, hf_downloads = ?, size_fetched_at = ? WHERE btih = ?`
  );

  db.exec('BEGIN TRANSACTION;');
  try {
    for (const [btih, s] of scrapedMap.entries()) {
      updateScrape.run(s.seeders, s.leechers, s.snatched, now, btih);
      if (out[btih]) {
        out[btih].seeders = s.seeders;
        out[btih].leechers = s.leechers;
        out[btih].snatched = s.snatched;
        out[btih].scraped_at = now;
      }
    }
    for (const [btih, m] of sizeResults.entries()) {
      updateSize.run(m.disk_size_bytes, m.file_count, m.license, m.hf_likes, m.hf_downloads, now, btih);
      if (out[btih]) {
        out[btih].disk_size_bytes = m.disk_size_bytes;
        out[btih].file_count = m.file_count;
        out[btih].license = m.license;
        out[btih].hf_likes = m.hf_likes;
        out[btih].hf_downloads = m.hf_downloads;
      }
    }
    db.exec('COMMIT;');
  } catch {
    db.exec('ROLLBACK;');
  }

  return out;
}

// ---------- Fetch Full .torrent Metainfo (Eliminates "Metadata Needed" Stall!) ----------

export async function fetchTorrentFileBase64(btih: string): Promise<string | null> {
  const clean = btih.toLowerCase();
  if (!/^[0-9a-f]{40}$/.test(clean)) return null;
  try {
    const url = `${PIRATEFACE_BASE}/api/torrents/${clean}.torrent`;
    const res = await fetch(url, {
      headers: { 'User-Agent': 'ModelMesh/1.0' },
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    // Valid bencoded torrent dictionary always starts with 'd' (0x64) and contains 'info'
    if (buf.length > 50 && buf[0] === 0x64 && buf.includes('4:info')) {
      return buf.toString('base64');
    }
    return null;
  } catch {
    return null;
  }
}
