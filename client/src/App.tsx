import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BookOpen,
  Cpu,
  Database,
  DownloadCloud,
  FolderOpen,
  HardDrive,
  Loader2,
  Magnet,
  RefreshCw,
  Settings,
  Terminal,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { api, formatSpeed } from './api';
import { FilterSidebar } from './components/FilterSidebar';
import { GuideView } from './components/GuideView';
import { ModelCatalog } from './components/ModelCatalog';
import { ModelDrawer } from './components/ModelDrawer';
import { RunnerView } from './components/RunnerView';
import { TransmissionView } from './components/TransmissionView';
import type {
  CatalogFilters,
  FacetsResponse,
  ManagedDownload,
  ModelItem,
  SystemInfoResponse,
  TorrentInfo,
  TransmissionStatusResponse,
  TurboJob,
} from './types';

type Tab = 'catalog' | 'transmission' | 'runner' | 'guide';

const DEFAULT_FILTERS: CatalogFilters = {
  q: '',
  lab_tier: [],
  lab_group: [],
  org: [],
  family: [],
  category: [],
  format: [],
  shard: [],
  size_bucket: [],
  os: '',
  os_level: 'compatible',
  max_ram_gb: null,
  auto_runnable: false,
  is_moe: false,
  is_btv2: false,
  min_seeders: null,
  sort: 'featured',
  page: 1,
  limit: 36,
};

interface ToastMessage {
  id: number;
  tone: 'success' | 'warn' | 'error';
  title: string;
  body?: string;
  actionLabel?: string;
  onAction?: () => void;
}

export default function App() {
  const [tab, setTab] = useState<Tab>('catalog');
  const [filters, setFilters] = useState<CatalogFilters>(DEFAULT_FILTERS);
  const [debouncedQ, setDebouncedQ] = useState('');
  const [viewMode, setViewMode] = useState<'grid' | 'table'>('grid');

  const [sysInfo, setSysInfo] = useState<SystemInfoResponse | null>(null);
  const [models, setModels] = useState<ModelItem[]>([]);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [facets, setFacets] = useState<FacetsResponse | null>(null);
  const [loadingCatalog, setLoadingCatalog] = useState(true);
  const [enriching, setEnriching] = useState(false);

  const [selectedBtih, setSelectedBtih] = useState<string | null>(null);
  const [downloadingBtih, setDownloadingBtih] = useState<string | null>(null);

  const [txStatus, setTxStatus] = useState<TransmissionStatusResponse | null>(null);
  const [torrents, setTorrents] = useState<TorrentInfo[]>([]);
  const [turboJobs, setTurboJobs] = useState<TurboJob[]>([]);
  const [managedByHash, setManagedByHash] = useState<Record<string, ManagedDownload>>({});

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const [showShardsModal, setShowShardsModal] = useState(false);
  const [shardsDirInput, setShardsDirInput] = useState('');

  const pushToast = useCallback((t: Omit<ToastMessage, 'id'>) => {
    const id = Date.now() + Math.random();
    setToasts((prev) => [...prev.slice(-2), { ...t, id }]);
    setTimeout(() => {
      setToasts((prev) => prev.filter((x) => x.id !== id));
    }, 6500);
  }, []);

  // Debounce search query
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedQ(filters.q), 180);
    return () => clearTimeout(timer);
  }, [filters.q]);

  const effectiveFilters = useMemo(() => ({ ...filters, q: debouncedQ }), [filters, debouncedQ]);

  const loadSystem = useCallback(async () => {
    try {
      const data = await api.getSystem();
      setSysInfo(data);
      setShardsDirInput((prev) => prev || data.index.shards_dir || '');
    } catch {
      // ignore
    }
  }, []);

  const refreshTransmission = useCallback(async () => {
    try {
      const [st, turboRes] = await Promise.all([
        api.getTransmissionStatus(),
        api.getTurboJobs().catch(() => ({ jobs: [] as TurboJob[] })),
      ]);
      setTxStatus(st);
      setTurboJobs(turboRes.jobs);
      if (st.connected) {
        const tRes = await api.getTorrents();
        setTorrents(tRes.torrents);
        setManagedByHash(tRes.managedByHash);
      } else {
        setTorrents([]);
      }
    } catch {
      // ignore
    }
  }, []);

  // Initial load + polling (faster 1.5s poll while Turbo jobs are actively downloading)
  const hasActiveTurbo = turboJobs.some(
    (j) => j.status === 'fetching_torrent' || j.status === 'downloading' || j.status === 'verifying_transmission'
  );
  useEffect(() => {
    void loadSystem();
    void refreshTransmission();
  }, [loadSystem, refreshTransmission]);

  useEffect(() => {
    const txTimer = setInterval(() => void refreshTransmission(), hasActiveTurbo ? 1200 : 4000);
    return () => clearInterval(txTimer);
  }, [refreshTransmission, hasActiveTurbo]);

  // Poll index progress if indexing is running
  useEffect(() => {
    if (!sysInfo?.index.progress.running) return;
    const t = setInterval(() => void loadSystem(), 1200);
    return () => clearInterval(t);
  }, [sysInfo?.index.progress.running, loadSystem]);

  const enrichVisibleModels = useCallback(async (items: ModelItem[], forceScrape = false) => {
    if (items.length === 0) return;
    setEnriching(true);
    try {
      const res = await api.enrichModels(
        items.map((m) => m.btih),
        forceScrape
      );
      const map = res.enriched;
      setModels((prev) =>
        prev.map((m) => {
          const e = map[m.btih.toLowerCase()];
          if (!e) return m;
          return {
            ...m,
            seeders: e.seeders ?? m.seeders,
            leechers: e.leechers ?? m.leechers,
            snatched: e.snatched ?? m.snatched,
            scraped_at: e.scraped_at ?? m.scraped_at,
            disk_size_bytes: e.disk_size_bytes ?? m.disk_size_bytes,
            file_count: e.file_count ?? m.file_count,
            license: e.license ?? m.license,
            hf_likes: e.hf_likes ?? m.hf_likes,
            hf_downloads: e.hf_downloads ?? m.hf_downloads,
          };
        })
      );
    } catch {
      // keep existing values if tracker/network temporarily unavailable
    } finally {
      setEnriching(false);
    }
  }, []);

  // Load models & facets whenever filters change
  useEffect(() => {
    let cancelled = false;
    setLoadingCatalog(true);
    Promise.all([api.getModels(effectiveFilters), api.getFacets(effectiveFilters)])
      .then(([mRes, fRes]) => {
        if (cancelled) return;
        setModels(mRes.items);
        setTotal(mRes.total);
        setTotalPages(mRes.totalPages);
        setFacets(fRes);
        void enrichVisibleModels(mRes.items, false);
      })
      .catch((err) => {
        if (!cancelled) {
          pushToast({ tone: 'error', title: 'Catalog query failed', body: err.message });
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingCatalog(false);
      });
    return () => {
      cancelled = true;
    };
  }, [effectiveFilters, sysInfo?.index.total_models, pushToast, enrichVisibleModels]);

  const activeTorrentsByHash = useMemo(() => {
    const map: Record<string, { percentDone: number; statusLabel: string }> = {};
    for (const t of torrents) {
      map[t.hashString.toLowerCase()] = { percentDone: t.percentDone, statusLabel: t.statusLabel };
    }
    for (const j of turboJobs) {
      if (j.status === 'downloading' || j.status === 'fetching_torrent' || j.status === 'verifying_transmission') {
        map[j.btih.toLowerCase()] = { percentDone: j.percent / 100, statusLabel: '⚡ Turbo' };
      }
    }
    return map;
  }, [torrents, turboJobs]);

  const handleDownloadModel = useCallback(
    async (
      model: ModelItem,
      opts: { autoSetup: boolean; paused: boolean; fallbackToApp?: boolean } = { autoSetup: true, paused: false }
    ) => {
      setDownloadingBtih(model.btih);
      try {
        const res = await api.addTorrent(model.btih, opts);
        if (res.mode === 'turbo') {
          pushToast({
            tone: 'success',
            title: `⚡ Turbo Direct-to-Seed started for ${model.repo}`,
            body: res.message || 'Streaming at full CDN speed, then handing off to Transmission to seed at 100%!',
            actionLabel: 'Watch Progress',
            onAction: () => setTab('transmission'),
          });
          void refreshTransmission();
        } else if (res.mode === 'rpc') {
          pushToast({
            tone: 'success',
            title: `Added ${model.repo} to Transmission`,
            body: opts.paused
              ? 'Added paused — open Queue to pick specific quant files.'
              : 'Downloading & will auto-setup while keeping seeding intact.',
            actionLabel: 'Open Queue',
            onAction: () => setTab('transmission'),
          });
          void refreshTransmission();
        } else {
          pushToast({
            tone: 'success',
            title: `Opened ${model.repo} in Transmission.app`,
            body: 'Enable Transmission RPC for live progress & automatic local setup.',
            actionLabel: 'Enable RPC',
            onAction: () => setTab('transmission'),
          });
        }
      } catch (err: unknown) {
        const e = err as { data?: { rpcOffline?: boolean }; message?: string };
        if (e?.data?.rpcOffline) {
          pushToast({
            tone: 'warn',
            title: 'Transmission Remote Access (RPC) is off',
            body: 'Enable RPC in 1 click on the Transmission tab for automated setup, or open directly in Transmission.app.',
            actionLabel: 'Setup Transmission RPC',
            onAction: () => setTab('transmission'),
          });
        } else {
          pushToast({
            tone: 'error',
            title: 'Could not add torrent',
            body: e?.message || String(err),
          });
        }
      } finally {
        setDownloadingBtih(null);
      }
    },
    [pushToast, refreshTransmission]
  );

  const handleSyncRemoteShards = async () => {
    try {
      await api.syncRemoteShards();
      pushToast({
        tone: 'success',
        title: 'Downloading & indexing magnet shards...',
        body: 'Pulling the latest open-weights shard bundle automatically.',
      });
      setShowShardsModal(false);
      await loadSystem();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Shard sync failed',
        body: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const handleReindex = async (customDir?: string) => {
    try {
      await api.rebuildIndex(customDir);
      pushToast({
        tone: 'success',
        title: 'Indexing magnet shards...',
        body: 'Parsing active magnet shards & exclusion lists into SQLite FTS5.',
      });
      setShowShardsModal(false);
      await loadSystem();
    } catch (err) {
      pushToast({
        tone: 'error',
        title: 'Could not index shards directory',
        body: err instanceof Error ? err.message : String(err),
      });
    }
  };

  const systemRamGb = sysInfo?.system.totalMemoryGb || 128;
  const recommendedMaxGb = sysInfo?.system.recommendedMaxModelGb || 100;
  const recommendedOs = sysInfo?.system.recommendedOsFilter || 'macos_arm';
  const hardwareChipLabel =
    sysInfo?.system.gpu?.vendor === 'nvidia'
      ? sysInfo.system.gpu.name
      : sysInfo?.system.cpuModel || 'Local Machine';
  const memoryPillLabel = sysInfo?.system.memoryLabel || `${systemRamGb} GB`;

  return (
    <div className="min-h-screen flex flex-col">
      {/* Top Glass Header */}
      <header className="sticky top-0 z-40 glass-panel border-x-0 border-t-0">
        <div className="max-w-[1680px] mx-auto px-4 lg:px-6 h-16 flex items-center justify-between gap-4">
          {/* Brand */}
          <div className="flex items-center gap-3 shrink-0">
            <div className="w-9 h-9 rounded-xl bg-gradient-to-br from-cyan-400 via-blue-500 to-violet-600 flex items-center justify-center shadow-lg shadow-cyan-500/25">
              <Magnet className="w-5 h-5 text-white" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-extrabold text-sm md:text-base tracking-tight text-white">
                  ModelMesh
                </span>
                <span className="hidden sm:inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-400/25">
                  <Database className="w-2.5 h-2.5" />
                  {(sysInfo?.index.total_models || 0).toLocaleString()} models
                </span>
              </div>
              <div className="text-[11px] text-slate-400 hidden md:block">
                Open-Weights P2P Vault · Transmission Seeding &amp; Local AI Studio
              </div>
            </div>
          </div>

          {/* Primary Navigation */}
          <nav className="flex items-center gap-1 bg-black/35 p-1 rounded-xl border border-white/[0.08]">
            {[
              { id: 'catalog' as Tab, label: 'Catalog', icon: Database },
              {
                id: 'transmission' as Tab,
                label: 'Transmission',
                icon: DownloadCloud,
                badge: torrents.length > 0 ? torrents.length : undefined,
              },
              { id: 'runner' as Tab, label: 'Local Runner', icon: Terminal },
              { id: 'guide' as Tab, label: 'Torrent Guide', icon: BookOpen },
            ].map((item) => {
              const Icon = item.icon;
              const active = tab === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setTab(item.id)}
                  className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                    active
                      ? 'bg-gradient-to-r from-cyan-500/25 to-blue-500/25 text-white border border-cyan-400/35'
                      : 'text-slate-400 hover:text-white border border-transparent'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{item.label}</span>
                  {item.badge !== undefined && (
                    <span className="px-1.5 py-0.2 rounded-full text-[10px] font-mono bg-emerald-500/25 text-emerald-300">
                      {item.badge}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Right Live Telemetry Pills */}
          <div className="hidden xl:flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => setTab('transmission')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-mono border transition-colors ${
                txStatus?.connected
                  ? 'bg-emerald-500/12 border-emerald-500/30 text-emerald-300'
                  : 'bg-amber-500/12 border-amber-500/30 text-amber-300 hover:bg-amber-500/20'
              }`}
              title="Transmission RPC Status"
            >
              {txStatus?.connected ? <Wifi className="w-3.5 h-3.5" /> : <WifiOff className="w-3.5 h-3.5" />}
              {txStatus?.connected
                ? `↓${formatSpeed(txStatus.stats?.downloadSpeed || 0)} · ↑${formatSpeed(txStatus.stats?.uploadSpeed || 0)}`
                : 'Transmission RPC Off'}
            </button>

            <div className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-[11px] font-mono bg-white/[0.04] border border-white/[0.08] text-slate-300">
              <Cpu className="w-3.5 h-3.5 text-cyan-400" />
              <span className="max-w-[160px] truncate">{hardwareChipLabel}</span>
              <span className="text-slate-500">·</span>
              <HardDrive className="w-3 h-3 text-violet-400" />
              <span>{memoryPillLabel}</span>
            </div>

            <button
              type="button"
              onClick={() => setShowShardsModal(true)}
              title="Configure Magnet Shards Directory & Re-Index"
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300"
            >
              <Settings className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => void handleReindex()}
              disabled={sysInfo?.index.progress.running}
              title="Rescan magnet shards"
              className="p-2 rounded-xl bg-white/[0.04] hover:bg-white/[0.1] border border-white/[0.08] text-slate-300 disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${sysInfo?.index.progress.running ? 'animate-spin text-cyan-400' : ''}`} />
            </button>
          </div>
        </div>
      </header>

      {/* Automatic First-Run Bootstrap & Indexing Progress Banner */}
      {sysInfo?.index.progress.running && (
        <div className="bg-cyan-500/15 border-b border-cyan-400/30 px-4 py-2.5 text-center text-xs text-cyan-100 flex flex-wrap items-center justify-center gap-2.5">
          <Loader2 className="w-3.5 h-3.5 animate-spin text-cyan-300" />
          {sysInfo.index.progress.stage === 'downloading_shards' ? (
            <span>
              First-run setup: downloading open-weights magnet shards automatically...{' '}
              <strong className="font-mono text-white">
                {sysInfo.index.progress.downloadPct ?? 0}%
              </strong>
            </span>
          ) : sysInfo.index.progress.stage === 'extracting_shards' ? (
            <span>Extracting magnet shards into local catalog...</span>
          ) : (
            <span>
              Building catalog ({sysInfo.index.progress.stage}) —{' '}
              <strong className="font-mono text-white">
                {sysInfo.index.progress.rowsIndexed.toLocaleString()}
              </strong>{' '}
              active models indexed ({sysInfo.index.progress.filesProcessed}/{sysInfo.index.progress.totalFiles} shards)...
            </span>
          )}
        </div>
      )}

      {/* Main Content */}
      <main className="flex-1 max-w-[1680px] w-full mx-auto px-4 lg:px-6 py-5">
        {tab === 'catalog' && (
          <div className="space-y-4">
            {sysInfo && sysInfo.index.total_models === 0 && !sysInfo.index.progress.running && (
              <div className="glass-panel rounded-2xl p-5 border border-cyan-400/35 bg-gradient-to-r from-cyan-500/10 to-violet-500/10 flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="space-y-1">
                  <div className="text-sm font-bold text-white flex items-center gap-2">
                    <DownloadCloud className="w-4 h-4 text-cyan-400" />
                    {sysInfo.index.progress.error
                      ? 'Automatic Shard Download Interrupted'
                      : 'Initializing Open-Weights Model Catalog'}
                  </div>
                  <p className="text-xs text-slate-300">
                    {sysInfo.index.progress.error
                      ? `${sysInfo.index.progress.error} — check your internet connection and click retry, or point to a local shards folder.`
                      : 'ModelMesh automatically downloads and indexes 139,000+ open-weights model magnets into your local database on first run.'}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    onClick={() => void handleSyncRemoteShards()}
                    className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white font-bold text-xs"
                  >
                    Download &amp; Build Shards Now
                  </button>
                  <button
                    type="button"
                    onClick={() => setShowShardsModal(true)}
                    className="px-3 py-2 rounded-xl bg-white/[0.06] text-slate-200 border border-white/10 font-semibold text-xs"
                  >
                    Custom Folder
                  </button>
                </div>
              </div>
            )}
            <div className="flex flex-col lg:flex-row gap-5 items-start">
              <FilterSidebar
                filters={filters}
                facets={facets}
                systemRamGb={systemRamGb}
                recommendedMaxGb={recommendedMaxGb}
                onChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
                onReset={() => setFilters(DEFAULT_FILTERS)}
              />
              <ModelCatalog
                items={models}
                total={total}
                page={filters.page}
                totalPages={totalPages}
                loading={loadingCatalog}
                enriching={enriching}
                filters={filters}
                viewMode={viewMode}
                systemRamGb={systemRamGb}
                recommendedMaxGb={recommendedMaxGb}
                recommendedOs={recommendedOs}
                activeTorrentsByHash={activeTorrentsByHash}
                downloadingBtih={downloadingBtih}
                onFilterChange={(patch) => setFilters((prev) => ({ ...prev, ...patch }))}
                onResetFilters={() => setFilters(DEFAULT_FILTERS)}
                onViewModeChange={setViewMode}
                onSelectModel={(m) => setSelectedBtih(m.btih)}
                onQuickDownload={(m) => void handleDownloadModel(m, { autoSetup: true, paused: false })}
                onRefreshPeers={() => void enrichVisibleModels(models, true)}
              />
            </div>
          </div>
        )}

        {tab === 'transmission' && (
          <TransmissionView
            status={txStatus}
            torrents={torrents}
            turboJobs={turboJobs}
            managedByHash={managedByHash}
            platform={sysInfo?.system.platform || 'darwin'}
            onRefresh={refreshTransmission}
            onOpenRunnerTab={() => setTab('runner')}
          />
        )}

        {tab === 'runner' && <RunnerView system={sysInfo?.system || null} />}

        {tab === 'guide' && (
          <GuideView
            onGoCatalog={() => {
              setFilters({
                ...DEFAULT_FILTERS,
                os: recommendedOs,
                os_level: 'native',
                auto_runnable: recommendedOs === 'macos_arm',
                max_ram_gb: recommendedMaxGb,
                sort: 'mac_ready',
              });
              setTab('catalog');
            }}
            onGoTransmission={() => setTab('transmission')}
            onGoRunner={() => setTab('runner')}
          />
        )}
      </main>

      {/* Model Detail Slide-Over Drawer */}
      <ModelDrawer
        btih={selectedBtih}
        systemRamGb={systemRamGb}
        recommendedMaxGb={recommendedMaxGb}
        rpcConnected={Boolean(txStatus?.connected)}
        onClose={() => setSelectedBtih(null)}
        onSelectModel={(btih) => setSelectedBtih(btih)}
        onDownload={handleDownloadModel}
        onOpenTransmissionTab={() => {
          setSelectedBtih(null);
          setTab('transmission');
        }}
      />

      {/* Shards Directory & Index Settings Modal */}
      {showShardsModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setShowShardsModal(false)} />
          <div className="relative z-10 w-full max-w-lg glass-panel rounded-2xl border border-white/15 p-5 space-y-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white flex items-center gap-2">
                <FolderOpen className="w-4 h-4 text-cyan-400" />
                ModelMesh Catalog &amp; Directories
              </h3>
              <button type="button" onClick={() => setShowShardsModal(false)} className="text-slate-400 hover:text-white">
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="space-y-3 text-xs">
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Magnet Index Shards Directory</label>
                <input
                  type="text"
                  value={shardsDirInput}
                  onChange={(e) => setShardsDirInput(e.target.value)}
                  placeholder="/path/to/magnet-index/shards"
                  className="w-full bg-black/45 border border-white/10 rounded-xl px-3 py-2 font-mono text-xs text-white focus:outline-none focus:border-cyan-400/60"
                />
                <p className="text-[11px] text-slate-400 mt-1">
                  Folder containing <code className="text-slate-300">YYYY-MM-DD.txt</code> magnet shards and optional{' '}
                  <code className="text-slate-300">removed-*.txt</code> exclusion lists.
                </p>
              </div>
              <div className="grid grid-cols-1 gap-1.5 p-3 rounded-xl bg-black/30 border border-white/[0.06] font-mono text-[11px]">
                <div>
                  <span className="text-slate-500">Models Library: </span>
                  <span className="text-slate-200">{sysInfo?.system.libraryDir}</span>
                </div>
                <div>
                  <span className="text-slate-500">Indexed Models: </span>
                  <span className="text-cyan-300">{(sysInfo?.index.total_models || 0).toLocaleString()}</span>
                </div>
              </div>
            </div>
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => void handleSyncRemoteShards()}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-400/35 text-xs font-bold"
              >
                <DownloadCloud className="w-3.5 h-3.5" />
                Auto-Sync Latest Shards
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowShardsModal(false)}
                  className="px-3.5 py-2 rounded-xl bg-white/[0.05] text-slate-300 text-xs font-semibold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => void handleReindex(shardsDirInput)}
                  className="px-4 py-2 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-bold"
                >
                  Index Custom Folder
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Toast Notifications */}
      {toasts.length > 0 && (
        <div className="fixed bottom-5 right-5 z-50 space-y-2 max-w-sm w-full pointer-events-none">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`pointer-events-auto glass-panel rounded-2xl p-3.5 shadow-2xl border flex items-start justify-between gap-3 ${
                t.tone === 'success'
                  ? 'border-emerald-400/40 bg-emerald-950/80'
                  : t.tone === 'warn'
                    ? 'border-amber-400/40 bg-amber-950/80'
                    : 'border-rose-400/40 bg-rose-950/80'
              }`}
            >
              <div className="space-y-1">
                <div className="text-xs font-bold text-white">{t.title}</div>
                {t.body && <div className="text-[11px] text-slate-300 leading-snug">{t.body}</div>}
                {t.actionLabel && t.onAction && (
                  <button
                    type="button"
                    onClick={() => {
                      t.onAction?.();
                      setToasts((prev) => prev.filter((x) => x.id !== t.id));
                    }}
                    className="inline-block mt-1 text-[11px] font-bold text-cyan-300 hover:text-cyan-200 underline"
                  >
                    {t.actionLabel} →
                  </button>
                )}
              </div>
              <button
                type="button"
                onClick={() => setToasts((prev) => prev.filter((x) => x.id !== t.id))}
                className="text-slate-400 hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
