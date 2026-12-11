import type {
  CatalogFilters,
  FacetsResponse,
  LiveEnrichment,
  LocalModelEntry,
  ManagedDownload,
  ModelItem,
  RemoteFileEntry,
  RunningModelProcess,
  SystemInfoResponse,
  TorrentInfo,
  TransmissionStatusResponse,
  TurboJob,
  WorkspaceTreeItem,
} from './types';

function toQueryString(filters: Partial<CatalogFilters>): string {
  const sp = new URLSearchParams();
  if (filters.q) sp.set('q', filters.q);
  const addList = (k: string, arr?: string[]) => {
    if (arr && arr.length > 0) sp.set(k, arr.join(','));
  };
  addList('lab_tier', filters.lab_tier);
  addList('lab_group', filters.lab_group);
  addList('org', filters.org);
  addList('family', filters.family);
  addList('category', filters.category);
  addList('format', filters.format);
  addList('shard', filters.shard);
  addList('size_bucket', filters.size_bucket);
  if (filters.os) {
    sp.set('os', filters.os);
    if (filters.os_level) sp.set('os_level', filters.os_level);
  }
  if (filters.max_ram_gb) sp.set('max_ram_gb', String(filters.max_ram_gb));
  if (filters.auto_runnable) sp.set('auto_runnable', 'true');
  if (filters.is_moe) sp.set('is_moe', 'true');
  if (filters.is_btv2) sp.set('is_btv2', 'true');
  if (filters.min_seeders && filters.min_seeders > 0) sp.set('min_seeders', String(filters.min_seeders));
  if (filters.sort) sp.set('sort', filters.sort);
  if (filters.page) sp.set('page', String(filters.page));
  if (filters.limit) sp.set('limit', String(filters.limit));
  return sp.toString();
}

async function apiFetch<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      ...(init?.headers || {}),
    },
  });
  const data = await res.json();
  if (!res.ok) {
    throw Object.assign(new Error(data?.error || `HTTP ${res.status}`), { status: res.status, data });
  }
  return data as T;
}

export const api = {
  getSystem: () => apiFetch<SystemInfoResponse>('/api/system'),
  rebuildIndex: (shardsDir?: string) =>
    apiFetch<{ started: boolean }>('/api/index/rebuild', {
      method: 'POST',
      body: JSON.stringify(shardsDir ? { shardsDir } : {}),
    }),
  syncRemoteShards: () =>
    apiFetch<{ started: boolean }>('/api/index/sync-remote', {
      method: 'POST',
      body: '{}',
    }),

  getModels: (filters: CatalogFilters) =>
    apiFetch<{ total: number; page: number; limit: number; totalPages: number; items: ModelItem[] }>(
      `/api/models?${toQueryString(filters)}`
    ),

  getFacets: (filters: CatalogFilters) =>
    apiFetch<FacetsResponse>(`/api/facets?${toQueryString({ ...filters, page: undefined, limit: undefined, sort: undefined })}`),

  getModelDetail: (btih: string) =>
    apiFetch<{
      model: ModelItem;
      related: ModelItem[];
      managed: ManagedDownload | null;
      files: RemoteFileEntry[];
    }>(`/api/models/${btih}`),

  enrichModels: (btihs: string[], forceScrape = false) =>
    apiFetch<{ enriched: Record<string, LiveEnrichment> }>('/api/models/enrich', {
      method: 'POST',
      body: JSON.stringify({ btihs, forceScrape }),
    }),

  getTransmissionStatus: () => apiFetch<TransmissionStatusResponse>('/api/transmission/status'),

  updateTransmissionConfig: (cfg: { url?: string; username?: string; password?: string }) =>
    apiFetch<TransmissionStatusResponse>('/api/transmission/config', {
      method: 'POST',
      body: JSON.stringify(cfg),
    }),

  enableTransmissionRpc: () =>
    apiFetch<{ message: string; restarted: boolean; status: TransmissionStatusResponse }>(
      '/api/transmission/enable-rpc',
      { method: 'POST', body: '{}' }
    ),

  getTorrents: () =>
    apiFetch<{ torrents: TorrentInfo[]; managedByHash: Record<string, ManagedDownload> }>('/api/transmission/torrents'),

  addTorrent: (
    btih: string,
    opts: { autoSetup?: boolean; paused?: boolean; fallbackToApp?: boolean; mode?: 'auto' | 'turbo' | 'transmission'; smartQuantOnly?: boolean } = {}
  ) =>
    apiFetch<{ ok: boolean; mode: 'rpc' | 'app' | 'turbo'; downloadDir?: string; message?: string; job?: TurboJob }>(
      '/api/transmission/add',
      {
        method: 'POST',
        body: JSON.stringify({ btih, ...opts }),
      }
    ),

  getTurboJobs: () => apiFetch<{ jobs: TurboJob[] }>('/api/turbo/jobs'),

  startTurboJob: (btih: string, opts: { downloadDir?: string; smartQuantOnly?: boolean } = {}) =>
    apiFetch<{ ok: boolean; job: TurboJob }>('/api/turbo/start', {
      method: 'POST',
      body: JSON.stringify({ btih, ...opts }),
    }),

  cancelTurboJob: (btih: string) =>
    apiFetch<{ ok: boolean }>('/api/turbo/cancel', {
      method: 'POST',
      body: JSON.stringify({ btih }),
    }),

  openMagnetInApp: (magnet: string) =>
    apiFetch<{ ok: boolean }>('/api/transmission/open-app', {
      method: 'POST',
      body: JSON.stringify({ magnet }),
    }),

  controlTorrent: (id: number, action: 'start' | 'stop' | 'verify' | 'remove' | 'remove-data') =>
    apiFetch<{ ok: boolean }>('/api/transmission/control', {
      method: 'POST',
      body: JSON.stringify({ id, action }),
    }),

  setTorrentFiles: (id: number, wanted: number[], unwanted: number[]) =>
    apiFetch<{ ok: boolean }>('/api/transmission/files', {
      method: 'POST',
      body: JSON.stringify({ id, wanted, unwanted }),
    }),

  upgradeStuckMagnet: (id: number, hashString: string, downloadDir: string) =>
    apiFetch<{ upgraded: boolean; message: string }>('/api/transmission/upgrade-magnet', {
      method: 'POST',
      body: JSON.stringify({ id, hashString, downloadDir }),
    }),

  getLocalModels: () =>
    apiFetch<{
      models: LocalModelEntry[];
      activeServer: RunningModelProcess | null;
      mlxInstall: { running: boolean; logs: string[]; status: string };
      system: SystemInfoResponse['system'];
    }>('/api/local-models'),

  startLocalModel: (modelId: string, opts: { port?: number; contextSize?: number; gpuLayers?: number } = {}) =>
    apiFetch<{ activeServer: RunningModelProcess }>('/api/runner/start', {
      method: 'POST',
      body: JSON.stringify({ modelId, ...opts }),
    }),

  stopLocalModel: () => apiFetch<{ ok: boolean }>('/api/runner/stop', { method: 'POST', body: '{}' }),

  installMlx: () =>
    apiFetch<{ mlxInstall: { running: boolean; logs: string[]; status: string } }>('/api/runner/install-mlx', {
      method: 'POST',
      body: '{}',
    }),

  getWorkspace: () => apiFetch<{ workspaceDir: string; files: WorkspaceTreeItem[] }>('/api/runner/workspace'),

  setWorkspaceDir: (workspaceDir: string) =>
    apiFetch<{ workspaceDir: string; files: WorkspaceTreeItem[] }>('/api/runner/workspace/dir', {
      method: 'POST',
      body: JSON.stringify({ workspaceDir }),
    }),

  readWorkspaceFile: (relPath: string) =>
    apiFetch<{ path: string; size: number; content: string }>(
      `/api/runner/workspace/file?path=${encodeURIComponent(relPath)}`
    ),

  writeWorkspaceFile: (relPath: string, content: string) =>
    apiFetch<{ ok: boolean; path: string; size: number }>('/api/runner/workspace/file', {
      method: 'POST',
      body: JSON.stringify({ path: relPath, content }),
    }),

  uploadToWorkspace: (filename: string, content: string, isBase64: boolean) =>
    apiFetch<{ ok: boolean; relPath: string; size: number; workspaceDir: string }>('/api/runner/workspace/upload', {
      method: 'POST',
      body: JSON.stringify({ filename, content, isBase64 }),
    }),

  deleteWorkspaceFile: (relPath: string) =>
    apiFetch<{ ok: boolean }>(`/api/runner/workspace/file?path=${encodeURIComponent(relPath)}`, {
      method: 'DELETE',
    }),
};

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const idx = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const val = bytes / 1024 ** idx;
  return `${val >= 100 ? val.toFixed(0) : val >= 10 ? val.toFixed(1) : val.toFixed(2)} ${units[idx]}`;
}

export function formatSpeed(bps: number): string {
  if (!bps || bps <= 0) return '0 B/s';
  return `${formatBytes(bps)}/s`;
}

export function formatParams(paramsB: number | null, activeB: number | null): string {
  if (paramsB === null || paramsB === undefined) return '—';
  const base = paramsB < 1 ? `${Math.round(paramsB * 1000)}M` : `${paramsB}B`;
  if (activeB) return `${base} (A${activeB}B)`;
  return base;
}
