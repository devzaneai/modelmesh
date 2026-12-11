import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export interface GpuInfo {
  vendor: 'apple' | 'nvidia' | 'amd' | 'intel' | 'none';
  name: string;
  vramGb: number;
  count: number;
}

export interface SystemProfile {
  platform: string;
  arch: string;
  osVersion: string;
  cpuModel: string;
  isAppleSilicon: boolean;
  gpu: GpuInfo;
  recommendedOsFilter: 'macos_arm' | 'macos_intel' | 'linux_cuda' | 'linux_cpu' | 'windows';
  totalMemoryGb: number;
  recommendedMaxModelGb: number;
  memoryLabel: string;
  freeDiskGb: number | null;
  libraryDir: string;
  aiModelsDir: string;
  runtimes: {
    llamaServer: string | null;
    llamaCli: string | null;
    mlxLm: string | null;
    ollama: string | null;
    uv: string | null;
    python3: string | null;
    transmissionApp: boolean;
  };
}

function resolveDefaultAiModelsDir(): string {
  if (process.env.AI_MODELS_DIR?.trim()) {
    return path.resolve(process.env.AI_MODELS_DIR.trim());
  }
  const home = os.homedir();
  const devCandidate = path.join(home, 'Dev', 'AI_Models');
  if (fs.existsSync(devCandidate)) return devCandidate;
  return path.join(home, 'AI_Models');
}

export const AI_MODELS_DIR = resolveDefaultAiModelsDir();
export const LIBRARY_DIR = process.env.LIBRARY_DIR?.trim()
  ? path.resolve(process.env.LIBRARY_DIR.trim())
  : path.join(AI_MODELS_DIR, 'Library');
export const MLX_VENV_DIR = path.resolve(import.meta.dirname, '..', '.venv-mlx');

function whichBin(name: string): string | null {
  const isWin = process.platform === 'win32';
  const exe = isWin && !name.endsWith('.exe') ? `${name}.exe` : name;
  const home = os.homedir();

  const candidates = isWin
    ? [
        path.join(home, '.local', 'bin', exe),
        path.join(home, 'AppData', 'Local', 'Programs', 'llama.cpp', exe),
        path.join(home, 'scoop', 'shims', exe),
      ]
    : [
        path.join(MLX_VENV_DIR, 'bin', name),
        `/opt/homebrew/bin/${name}`,
        `/usr/local/bin/${name}`,
        path.join(home, '.local', 'bin', name),
        `/usr/bin/${name}`,
      ];

  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }

  try {
    const cmd = isWin ? 'where' : 'which';
    const out = execFileSync(cmd, [exe], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] })
      .split(/\r?\n/)[0]
      ?.trim();
    return out || null;
  } catch {
    return null;
  }
}

function getCpuModel(): string {
  if (process.platform === 'darwin') {
    try {
      return execFileSync('sysctl', ['-n', 'machdep.cpu.brand_string'], { encoding: 'utf8' }).trim();
    } catch {
      // fallback
    }
  }
  return os.cpus()[0]?.model?.trim() || 'Unknown CPU';
}

function getOsVersion(): string {
  if (process.platform === 'darwin') {
    try {
      const name = execFileSync('sw_vers', ['-productName'], { encoding: 'utf8' }).trim();
      const ver = execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim();
      return `${name} ${ver}`;
    } catch {
      // fallback
    }
  }
  if (process.platform === 'win32') {
    return `Windows ${os.release()}`;
  }
  return `${os.type()} ${os.release()}`;
}

function detectNvidiaGpu(): GpuInfo | null {
  try {
    const bin = process.platform === 'win32' ? 'nvidia-smi.exe' : 'nvidia-smi';
    const out = execFileSync(
      bin,
      ['--query-gpu=name,memory.total', '--format=csv,noheader,nounits'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 2500 }
    ).trim();
    if (!out) return null;
    const lines = out.split(/\r?\n/).filter(Boolean);
    let totalMb = 0;
    let firstName = 'NVIDIA GPU';
    for (let i = 0; i < lines.length; i++) {
      const parts = lines[i].split(',').map((s) => s.trim());
      if (i === 0 && parts[0]) firstName = parts[0];
      const mb = Number(parts[1] || 0);
      if (!Number.isNaN(mb)) totalMb += mb;
    }
    const vramGb = Math.round((totalMb / 1024) * 10) / 10;
    return {
      vendor: 'nvidia',
      name: lines.length > 1 ? `${lines.length}x ${firstName}` : firstName,
      vramGb,
      count: lines.length,
    };
  } catch {
    return null;
  }
}

function detectTransmissionInstalled(): boolean {
  if (process.platform === 'darwin') {
    return fs.existsSync('/Applications/Transmission.app');
  }
  if (process.platform === 'win32') {
    return (
      fs.existsSync('C:\\Program Files\\Transmission\\transmission-qt.exe') ||
      fs.existsSync('C:\\Program Files (x86)\\Transmission\\transmission-qt.exe') ||
      Boolean(whichBin('transmission-qt'))
    );
  }
  return Boolean(whichBin('transmission-daemon') || whichBin('transmission-gtk') || whichBin('transmission-qt'));
}

function getFreeDiskGb(targetDir: string): number | null {
  try {
    const dir = fs.existsSync(targetDir) ? targetDir : os.homedir();
    const stat = fs.statfsSync(dir);
    return Math.round(((stat.bavail * stat.bsize) / 1024 ** 3) * 10) / 10;
  } catch {
    return null;
  }
}

export function getSystemProfile(): SystemProfile {
  const totalMemoryGb = Math.round(os.totalmem() / 1024 ** 3);
  const isAppleSilicon = process.platform === 'darwin' && process.arch === 'arm64';
  const cpuModel = getCpuModel();

  let gpu: GpuInfo = { vendor: 'none', name: 'CPU Only', vramGb: 0, count: 0 };
  let recommendedOsFilter: SystemProfile['recommendedOsFilter'] = 'linux_cpu';
  let recommendedMaxModelGb = Math.round(totalMemoryGb * 0.7);
  let memoryLabel = `${totalMemoryGb} GB RAM`;

  if (isAppleSilicon) {
    gpu = { vendor: 'apple', name: cpuModel, vramGb: totalMemoryGb, count: 1 };
    recommendedOsFilter = 'macos_arm';
    recommendedMaxModelGb = Math.round(totalMemoryGb * 0.78);
    memoryLabel = `${totalMemoryGb} GB Unified`;
  } else if (process.platform === 'darwin') {
    recommendedOsFilter = 'macos_intel';
  } else {
    const nvidia = detectNvidiaGpu();
    if (nvidia && nvidia.vramGb > 0) {
      gpu = nvidia;
      recommendedOsFilter = process.platform === 'win32' ? 'windows' : 'linux_cuda';
      recommendedMaxModelGb = Math.max(4, Math.round(nvidia.vramGb * 0.9));
      memoryLabel = `${nvidia.vramGb} GB VRAM (${totalMemoryGb} GB RAM)`;
    } else if (process.platform === 'win32') {
      recommendedOsFilter = 'windows';
    } else {
      recommendedOsFilter = 'linux_cpu';
    }
  }

  return {
    platform: process.platform,
    arch: process.arch,
    osVersion: getOsVersion(),
    cpuModel,
    isAppleSilicon,
    gpu,
    recommendedOsFilter,
    totalMemoryGb,
    recommendedMaxModelGb,
    memoryLabel,
    freeDiskGb: getFreeDiskGb(AI_MODELS_DIR),
    libraryDir: LIBRARY_DIR,
    aiModelsDir: AI_MODELS_DIR,
    runtimes: {
      llamaServer: whichBin('llama-server'),
      llamaCli: whichBin('llama-cli'),
      mlxLm: isAppleSilicon ? whichBin('mlx_lm.server') || whichBin('mlx_lm') : null,
      ollama: whichBin('ollama'),
      uv: whichBin('uv'),
      python3: whichBin('python3') || whichBin('python'),
      transmissionApp: detectTransmissionInstalled(),
    },
  };
}
