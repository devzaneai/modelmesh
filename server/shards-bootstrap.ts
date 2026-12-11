import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { DATA_DIR } from './db.ts';

export const MANAGED_SHARDS_DIR = path.join(DATA_DIR, 'shards');
export const DEFAULT_SHARDS_BUNDLE_URL =
  process.env.SHARDS_BUNDLE_URL ||
  'https://github.com/devzaneai/modelmesh/releases/latest/download/magnet-index-shards.tar.gz';

export function hasShardFiles(dir: string): boolean {
  if (!dir || !fs.existsSync(dir)) return false;
  try {
    return fs.readdirSync(dir).some((f) => /^\d{4}-\d{2}-\d{2}\.txt$/.test(f));
  } catch {
    return false;
  }
}

/**
 * Pure-Node POSIX/USTAR tar extractor (works identically on macOS, Linux, and Windows with zero external tools).
 * Extracts shard `.txt` files and `LICENSE` safely into `targetDir`.
 */
function extractShardsTar(tarBuf: Buffer, targetDir: string): number {
  fs.mkdirSync(targetDir, { recursive: true });
  let offset = 0;
  let extracted = 0;

  while (offset + 512 <= tarBuf.length) {
    const header = tarBuf.subarray(offset, offset + 512);
    // Two consecutive 512-byte zero blocks mark end-of-archive
    let allZero = true;
    for (let i = 0; i < 512; i++) {
      if (header[i] !== 0) {
        allZero = false;
        break;
      }
    }
    if (allZero) break;

    const rawName = header.subarray(0, 100).toString('utf8').replace(/\0.*$/, '');
    const rawPrefix = header.subarray(345, 500).toString('utf8').replace(/\0.*$/, '');
    const fullName = rawPrefix ? `${rawPrefix}/${rawName}` : rawName;

    const sizeStr = header.subarray(124, 136).toString('ascii').replace(/\0.*$/, '').trim();
    const size = sizeStr ? parseInt(sizeStr, 8) : 0;
    const typeFlag = header[156];

    offset += 512;
    const dataSlice = tarBuf.subarray(offset, offset + size);
    const paddedSize = Math.ceil(size / 512) * 512;
    offset += paddedSize;

    // Regular file ('0' or '\0')
    if (typeFlag === 0 || typeFlag === 0x30) {
      const base = path.basename(fullName);
      // Skip macOS AppleDouble resource fork metadata files (._*)
      if (!base || base.startsWith('._')) continue;
      if (base.endsWith('.txt') || base === 'LICENSE') {
        const dest = path.join(targetDir, base);
        fs.writeFileSync(dest, dataSlice);
        extracted++;
      }
    }
  }

  return extracted;
}

export async function downloadAndExtractShards(
  targetDir = MANAGED_SHARDS_DIR,
  onProgress?: (info: { downloadedBytes: number; totalBytes: number; pct: number }) => void
): Promise<{ dir: string; filesExtracted: number; bytesDownloaded: number }> {
  const res = await fetch(DEFAULT_SHARDS_BUNDLE_URL, {
    headers: { 'User-Agent': 'ModelMesh/1.0' },
    redirect: 'follow',
    signal: AbortSignal.timeout(120_000),
  });

  if (!res.ok || !res.body) {
    throw new Error(`Failed to download shards bundle (HTTP ${res.status} ${res.statusText})`);
  }

  const totalBytes = Number(res.headers.get('content-length') || 0);
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let downloadedBytes = 0;

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value) {
      chunks.push(value);
      downloadedBytes += value.byteLength;
      const pct = totalBytes > 0 ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
      onProgress?.({ downloadedBytes, totalBytes, pct });
    }
  }

  const gzBuf = Buffer.concat(chunks);
  const tarBuf = zlib.gunzipSync(gzBuf);
  const filesExtracted = extractShardsTar(tarBuf, targetDir);

  if (!hasShardFiles(targetDir)) {
    throw new Error('Downloaded shards archive did not contain any valid YYYY-MM-DD.txt shard files.');
  }

  return { dir: targetDir, filesExtracted, bytesDownloaded: downloadedBytes };
}
