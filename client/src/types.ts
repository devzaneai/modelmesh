export type CompatLevel = 'native' | 'supported' | 'partial' | 'incompatible';
export type LabTier = 'official' | 'quantizer' | 'community';

export interface ModelItem {
  id: number;
  btih: string;
  btmh: string | null;
  org: string;
  repo: string;
  full_name: string;
  commit_sha: string | null;
  shard: string;
  magnet: string;
  webseed: string | null;
  is_btv2: number;
  lab_tier: LabTier;
  lab_group: string;
  family: string;
  category: string;
  format: string;
  quant: string | null;
  params_b: number | null;
  active_params_b: number | null;
  is_moe: number;
  size_bucket: string;
  est_ram_gb: number | null;
  compat_macos_arm: CompatLevel;
  compat_macos_intel: CompatLevel;
  compat_linux_cuda: CompatLevel;
  compat_linux_cpu: CompatLevel;
  compat_windows: CompatLevel;
  auto_runnable: number;
  recommended_runtime: string;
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
}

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

export interface FacetItem {
  value: string;
  count: number;
}

export interface FacetsResponse {
  lab_tiers: FacetItem[];
  official_labs: FacetItem[];
  quantizer_labs: FacetItem[];
  families: FacetItem[];
  categories: FacetItem[];
  formats: FacetItem[];
  size_buckets: FacetItem[];
  shards: FacetItem[];
  os_summary: {
    macos_arm_native: number;
    macos_arm_compat: number;
    macos_intel_compat: number;
    linux_cuda_native: number;
    linux_cpu_compat: number;
    windows_compat: number;
    auto_runnable: number;
    moe_count: number;
    total: number;
  };
}

export interface CatalogFilters {
  q: string;
  lab_tier: string[];
  lab_group: string[];
  org: string[];
  family: string[];
  category: string[];
  format: string[];
  shard: string[];
  size_bucket: string[];
  os: string;
  os_level: 'native' | 'compatible';
  max_ram_gb: number | null;
  auto_runnable: boolean;
  is_moe: boolean;
  is_btv2: boolean;
  min_seeders: number | null;
  sort: string;
  page: number;
  limit: number;
}

export interface SystemInfoResponse {
  system: {
    platform: string;
    arch: string;
    osVersion: string;
    cpuModel: string;
    isAppleSilicon: boolean;
    gpu?: {
      vendor: 'apple' | 'nvidia' | 'amd' | 'intel' | 'none';
      name: string;
      vramGb: number;
      count: number;
    };
    recommendedOsFilter?: 'macos_arm' | 'macos_intel' | 'linux_cuda' | 'linux_cpu' | 'windows';
    totalMemoryGb: number;
    recommendedMaxModelGb: number;
    memoryLabel?: string;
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
  };
  index: {
    last_indexed_at?: string;
    shards_dir: string;
    shards_dir_exists?: boolean;
    shard_files?: string;
    total_models: number;
    removed_hashes: number;
    index_duration_ms?: string;
    progress: {
      running: boolean;
      stage: string;
      filesProcessed: number;
      totalFiles: number;
      rowsIndexed: number;
      removedCount: number;
      downloadBytes?: number;
      downloadTotalBytes?: number;
      downloadPct?: number;
      durationMs: number;
      error: string | null;
    };
  };
}

export interface TransmissionStatusResponse {
  connected: boolean;
  error: string | null;
  url: string;
  config: {
    url: string;
    username?: string;
    password?: string;
  };
  prefs: {
    installed: boolean;
    running: boolean;
    rpcEnabled: boolean | null;
    rpcPort: number;
    rpcAuthRequired: boolean;
    incompleteFolder: string | null;
  };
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

export interface ManagedDownload {
  btih: string;
  full_name: string;
  org: string;
  repo: string;
  format: string;
  magnet: string;
  download_dir: string;
  auto_setup: number;
  setup_status: string;
  setup_message: string | null;
  local_model_id: string | null;
  created_at: string;
  updated_at: string;
}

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

export interface WorkspaceTreeItem {
  name: string;
  relPath: string;
  isDir: boolean;
  size: number;
  mtimeMs: number;
}

export interface ExchangeMetrics {
  tokPerSec: number;
  promptTokPerSec: number | null;
  completionTokens: number;
  promptTokens: number | null;
  ttftMs: number | null;
  totalMs: number;
  toolRounds: number;
  source: 'llama-timings' | 'stream-estimate';
  live?: boolean;
}

export interface ChatAttachment {
  id: string;
  kind: 'image' | 'file';
  name: string;
  mimeType: string;
  size: number;
  dataUrl?: string;
  textContent?: string;
  workspaceRelPath?: string;
}

export interface ChatToolEvent {
  id: string;
  name: string;
  args: Record<string, unknown>;
  status: 'running' | 'done' | 'error';
  summary?: string;
  output?: string;
  changedPath?: string | null;
}

export interface RunnerChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  reasoning?: string;
  attachments?: ChatAttachment[];
  toolEvents?: ChatToolEvent[];
  metrics?: ExchangeMetrics;
  streaming?: boolean;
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
