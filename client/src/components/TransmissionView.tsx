import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowDown,
  ArrowUp,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  FileCode2,
  FolderOpen,
  Pause,
  Play,
  RefreshCw,
  Settings,
  ShieldCheck,
  Sparkles,
  Trash2,
  Wand2,
  Wifi,
  WifiOff,
  X,
  Zap,
} from 'lucide-react';
import { api, formatBytes, formatSpeed } from '../api';
import type { ManagedDownload, TorrentInfo, TransmissionStatusResponse, TurboJob } from '../types';

interface Props {
  status: TransmissionStatusResponse | null;
  torrents: TorrentInfo[];
  turboJobs: TurboJob[];
  managedByHash: Record<string, ManagedDownload>;
  platform: string;
  onRefresh: () => Promise<void>;
  onOpenRunnerTab: () => void;
}

function formatEta(sec: number | null): string {
  if (sec === null || sec < 0) return '—';
  if (sec < 60) return `${sec}s`;
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  if (m < 60) return `${m}m ${s}s`;
  const h = Math.floor(m / 60);
  return `${h}h ${m % 60}m`;
}

export function TransmissionView({
  status,
  torrents,
  turboJobs,
  managedByHash,
  platform,
  onRefresh,
  onOpenRunnerTab,
}: Props) {
  const [enablingRpc, setEnablingRpc] = useState(false);
  const [rpcMessage, setRpcMessage] = useState<string | null>(null);
  const [showConfig, setShowConfig] = useState(false);
  const [rpcUrl, setRpcUrl] = useState(status?.config?.url || 'http://127.0.0.1:9091/transmission/rpc');
  const [rpcUser, setRpcUser] = useState(status?.config?.username || '');
  const [rpcPass, setRpcPass] = useState('');
  const [expandedId, setExpandedId] = useState<number | null>(null);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [upgradeNotice, setUpgradeNotice] = useState<string | null>(null);

  useEffect(() => {
    if (status?.config?.url) setRpcUrl(status.config.url);
    if (status?.config?.username) setRpcUser(status.config.username);
  }, [status?.config?.url, status?.config?.username]);

  const handleEnableRpc = async () => {
    setEnablingRpc(true);
    setRpcMessage(null);
    try {
      const res = await api.enableTransmissionRpc();
      setRpcMessage(res.message);
      await onRefresh();
    } catch (err) {
      setRpcMessage(err instanceof Error ? err.message : String(err));
    } finally {
      setEnablingRpc(false);
    }
  };

  const handleSaveConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    await api.updateTransmissionConfig({ url: rpcUrl, username: rpcUser, password: rpcPass });
    setShowConfig(false);
    await onRefresh();
  };

  const handleControl = async (id: number, action: 'start' | 'stop' | 'verify' | 'remove') => {
    setBusyId(id);
    try {
      await api.controlTorrent(id, action);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handleUpgradeStuck = async (t: TorrentInfo) => {
    setBusyId(t.id);
    setUpgradeNotice(null);
    try {
      const res = await api.upgradeStuckMagnet(t.id, t.hashString, t.downloadDir);
      setUpgradeNotice(res.message);
      await onRefresh();
    } catch (err) {
      setUpgradeNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleTurboAccelerate = async (t: TorrentInfo) => {
    setBusyId(t.id);
    setUpgradeNotice(null);
    try {
      await api.startTurboJob(t.hashString, { downloadDir: t.downloadDir });
      setUpgradeNotice(
        `Turbo Direct-to-Seed started for ${t.name}! Streaming weights from CDN at full speed — Transmission will automatically hash-verify to 100% Seeding when finished.`
      );
      await onRefresh();
    } catch (err) {
      setUpgradeNotice(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleCancelTurbo = async (btih: string) => {
    await api.cancelTurboJob(btih);
    await onRefresh();
  };

  const handleToggleFile = async (t: TorrentInfo, index: number, wanted: boolean) => {
    setBusyId(t.id);
    try {
      await api.setTorrentFiles(t.id, wanted ? [index] : [], wanted ? [] : [index]);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  const handlePickRecommendedQuant = async (t: TorrentInfo) => {
    const ggufs = t.files.filter((f) => f.name.toLowerCase().endsWith('.gguf'));
    if (ggufs.length <= 1) return;

    // Prefer Q4_K_M, then UD-Q4_K_XL, then Q6_K, then Q8_0, else smallest non-Q2
    const preferredPatterns = [/q4_k_m/i, /ud-q4_k_xl/i, /q6_k/i, /q8_0/i, /q5_k_m/i, /iq4_xs/i];
    let chosenPrefix: string | null = null;

    for (const pat of preferredPatterns) {
      const hit = ggufs.find((f) => pat.test(f.name) && !f.name.toLowerCase().includes('mmproj'));
      if (hit) {
        // Keep all shards matching the same quant pattern or directory
        chosenPrefix = hit.name.replace(/-\d{5}-of-\d{5}\.gguf$/i, '');
        break;
      }
    }

    const wanted: number[] = [];
    const unwanted: number[] = [];
    for (const f of t.files) {
      const low = f.name.toLowerCase();
      if (!low.endsWith('.gguf')) {
        // Keep small README/config files (<10MB)
        if (f.length < 10 * 1024 * 1024) wanted.push(f.index);
        else unwanted.push(f.index);
        continue;
      }
      if (low.includes('mmproj')) {
        wanted.push(f.index);
        continue;
      }
      const norm = f.name.replace(/-\d{5}-of-\d{5}\.gguf$/i, '');
      if (chosenPrefix && norm === chosenPrefix) wanted.push(f.index);
      else unwanted.push(f.index);
    }

    if (wanted.length === 0) return;
    setBusyId(t.id);
    try {
      await api.setTorrentFiles(t.id, wanted, unwanted);
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-5">
      {/* Connection & Telemetry Banner */}
      <div className="glass-panel rounded-2xl p-5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div
              className={`p-3 rounded-2xl border ${
                status?.connected
                  ? 'bg-emerald-500/15 border-emerald-400/35 text-emerald-300'
                  : 'bg-amber-500/15 border-amber-400/35 text-amber-300'
              }`}
            >
              {status?.connected ? <Wifi className="w-6 h-6" /> : <WifiOff className="w-6 h-6" />}
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-lg font-bold text-white">Transmission Seeding & Queue Control</h2>
                <span
                  className={`px-2 py-0.5 rounded-full text-[11px] font-semibold border ${
                    status?.connected
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/30'
                  }`}
                >
                  {status?.connected ? `Connected · v${status.session?.version}` : 'RPC Not Connected'}
                </span>
              </div>
              <p className="text-xs text-slate-400 mt-1">
                {status?.connected
                  ? `Connected to ${status.url} · Default folder: ${status.session?.downloadDir}`
                  : 'Enable Transmission Remote Access (localhost:9091) for 1-click torrenting, selective quant downloads, and automatic local model setup.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setShowConfig((s) => !s)}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-white/[0.05] hover:bg-white/10 text-slate-200 border border-white/10"
            >
              <Settings className="w-3.5 h-3.5" />
              RPC Settings
            </button>
            <button
              type="button"
              onClick={() => void onRefresh()}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/30"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Refresh
            </button>
          </div>
        </div>

        {/* Optional RPC Config Form */}
        {showConfig && (
          <form
            onSubmit={handleSaveConfig}
            className="mt-4 pt-4 border-t border-white/[0.08] grid grid-cols-1 md:grid-cols-4 gap-3 items-end"
          >
            <div className="md:col-span-2">
              <label className="block text-[11px] text-slate-400 mb-1">Transmission RPC URL</label>
              <input
                type="text"
                value={rpcUrl}
                onChange={(e) => setRpcUrl(e.target.value)}
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs font-mono text-white"
              />
            </div>
            <div>
              <label className="block text-[11px] text-slate-400 mb-1">Username (optional)</label>
              <input
                type="text"
                value={rpcUser}
                onChange={(e) => setRpcUser(e.target.value)}
                placeholder="blank if none"
                className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
              />
            </div>
            <div className="flex gap-2">
              <div className="flex-1">
                <label className="block text-[11px] text-slate-400 mb-1">Password</label>
                <input
                  type="password"
                  value={rpcPass}
                  onChange={(e) => setRpcPass(e.target.value)}
                  placeholder="••••••••"
                  className="w-full bg-black/40 border border-white/10 rounded-xl px-3 py-2 text-xs text-white"
                />
              </div>
              <button
                type="submit"
                className="self-end px-4 py-2 rounded-xl bg-cyan-500 hover:bg-cyan-400 text-slate-950 font-bold text-xs"
              >
                Save
              </button>
            </div>
          </form>
        )}

        {/* Global Stats when connected */}
        {status?.connected && status.stats && (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mt-5 pt-4 border-t border-white/[0.07]">
            <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <ArrowDown className="w-3 h-3 text-cyan-400" />
                Download Speed
              </div>
              <div className="text-lg font-mono font-bold text-cyan-300 mt-0.5">
                {formatSpeed(status.stats.downloadSpeed)}
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <ArrowUp className="w-3 h-3 text-emerald-400" />
                Seeding Upload
              </div>
              <div className="text-lg font-mono font-bold text-emerald-300 mt-0.5">
                {formatSpeed(status.stats.uploadSpeed)}
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <Activity className="w-3 h-3 text-violet-400" />
                Active / Total Torrents
              </div>
              <div className="text-lg font-mono font-bold text-white mt-0.5">
                {status.stats.activeTorrentCount}{' '}
                <span className="text-sm text-slate-500">/ {status.stats.torrentCount}</span>
              </div>
            </div>
            <div className="rounded-xl bg-white/[0.025] border border-white/[0.06] p-3">
              <div className="text-[10px] uppercase tracking-wider text-slate-400 flex items-center gap-1">
                <ShieldCheck className="w-3 h-3 text-emerald-400" />
                Lifetime Seeded
              </div>
              <div className="text-lg font-mono font-bold text-slate-100 mt-0.5">
                {formatBytes(status.stats.cumulativeUploadedBytes)}
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Interactive Setup Wizard when RPC is Offline */}
      {!status?.connected && (
        <div className="glass-panel rounded-2xl p-6 border border-amber-400/30 bg-gradient-to-br from-amber-500/8 via-transparent to-cyan-500/8 space-y-5">
          <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
            <div>
              <h3 className="text-base font-bold text-white flex items-center gap-2">
                <Wand2 className="w-5 h-5 text-cyan-400" />
                {platform === 'darwin'
                  ? 'Connect Transmission in One Click (Localhost Only)'
                  : 'Connect Transmission RPC (Localhost Port 9091)'}
              </h3>
              <p className="text-xs text-slate-300 mt-1 max-w-2xl leading-relaxed">
                Turning on Transmission&apos;s built-in local Remote Access (port <code className="text-cyan-300">9091</code>,
                restricted strictly to <code className="text-cyan-300">127.0.0.1</code>) lets ModelMesh send full{' '}
                <code className="text-cyan-300">.torrent</code> files straight to Transmission, pick individual quant
                files, monitor seeding ratios, and auto-setup models the instant they finish.
              </p>
            </div>
            {platform === 'darwin' && (
              <button
                type="button"
                disabled={enablingRpc}
                onClick={handleEnableRpc}
                className="shrink-0 inline-flex items-center justify-center gap-2 px-5 py-3 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-bold text-sm shadow-lg shadow-cyan-500/20 disabled:opacity-50"
              >
                <Wand2 className="w-4 h-4" />
                {enablingRpc ? 'Configuring & Connecting...' : 'Enable Transmission RPC Now'}
              </button>
            )}
          </div>

          {rpcMessage && (
            <div className="p-3 rounded-xl bg-cyan-500/10 border border-cyan-400/30 text-xs text-cyan-200">
              {rpcMessage}
            </div>
          )}

          {platform === 'darwin' ? (
            <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-xs">
              <div className="p-3.5 rounded-xl bg-black/30 border border-white/[0.06] space-y-1">
                <div className="font-bold text-cyan-300">Detected macOS State</div>
                <div className="text-slate-300">
                  App Installed: <strong>{status?.prefs.installed ? 'Yes' : 'No'}</strong>
                </div>
                <div className="text-slate-300">
                  Currently Running: <strong>{status?.prefs.running ? 'Yes' : 'No'}</strong>
                </div>
                <div className="text-slate-300">
                  RPC Setting: <strong>{status?.prefs.rpcEnabled ? 'Enabled' : 'Disabled (Default)'}</strong>
                </div>
              </div>
              <div className="md:col-span-2 p-3.5 rounded-xl bg-black/30 border border-white/[0.06] space-y-1.5">
                <div className="font-bold text-slate-200">Or Enable Manually in Transmission.app (10 seconds):</div>
                <ol className="list-decimal list-inside space-y-1 text-slate-400">
                  <li>
                    Open <strong className="text-slate-200">Transmission</strong> → press{' '}
                    <kbd className="px-1.5 py-0.5 rounded bg-white/10 text-white font-mono">⌘ ,</kbd> (Settings)
                  </li>
                  <li>
                    Click the <strong className="text-slate-200">Remote</strong> tab and check{' '}
                    <strong className="text-cyan-300">Enable remote access</strong> (default port 9091)
                  </li>
                  <li>
                    Keep IP whitelist set to <code className="text-slate-200">127.0.0.1</code> and click{' '}
                    <strong className="text-slate-200">Refresh</strong> above.
                  </li>
                </ol>
              </div>
            </div>
          ) : platform === 'win32' ? (
            <div className="p-3.5 rounded-xl bg-black/30 border border-white/[0.06] space-y-1.5 text-xs">
              <div className="font-bold text-slate-200">Enable Transmission RPC on Windows:</div>
              <ol className="list-decimal list-inside space-y-1 text-slate-400">
                <li>
                  Install &amp; open <strong className="text-slate-200">Transmission Qt</strong> for Windows.
                </li>
                <li>
                  Go to <strong className="text-slate-200">Edit → Preferences → Remote</strong> and check{' '}
                  <strong className="text-cyan-300">Allow remote access</strong> (port <code className="text-slate-200">9091</code>).
                </li>
                <li>
                  Keep whitelist set to <code className="text-slate-200">127.0.0.1</code> and click{' '}
                  <strong className="text-slate-200">Refresh</strong> above.
                </li>
              </ol>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-black/30 border border-white/[0.06] space-y-1.5 text-xs">
              <div className="font-bold text-slate-200">Enable Transmission RPC on Linux:</div>
              <ol className="list-decimal list-inside space-y-1 text-slate-400">
                <li>
                  In <strong className="text-slate-200">Transmission GTK / Qt</strong>: open{' '}
                  <strong>Preferences → Remote</strong> and enable remote access on port <code className="text-slate-200">9091</code>.
                </li>
                <li>
                  Or if using <code className="text-cyan-300">transmission-daemon</code>, ensure{' '}
                  <code className="text-slate-200">&quot;rpc-enabled&quot;: true</code> and{' '}
                  <code className="text-slate-200">&quot;rpc-port&quot;: 9091</code> in{' '}
                  <code className="text-slate-200">~/.config/transmission-daemon/settings.json</code> (and set credentials in{' '}
                  <strong>RPC Settings</strong> above if authentication is enabled).
                </li>
              </ol>
            </div>
          )}
        </div>
      )}

      {/* Active Turbo Direct-to-Seed Downloads */}
      {turboJobs.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-300">
            <Zap className="w-4 h-4 text-cyan-400" />
            Turbo Direct-to-Seed Transfers ({turboJobs.length})
          </div>
          {turboJobs.map((job) => {
            const isActive =
              job.status === 'fetching_torrent' ||
              job.status === 'downloading' ||
              job.status === 'verifying_transmission';
            const isDone = job.status === 'seeding' || job.status === 'ready_no_transmission';
            return (
              <div
                key={job.btih}
                className="glass-card rounded-2xl p-4 border border-cyan-400/35 bg-gradient-to-br from-cyan-500/8 via-transparent to-emerald-500/8 space-y-2.5"
              >
                <div className="flex flex-col md:flex-row md:items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2 mb-1">
                      <span
                        className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                          isDone
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                            : job.status === 'error'
                              ? 'bg-rose-500/20 text-rose-300 border-rose-400/40'
                              : 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                        }`}
                      >
                        ⚡ {job.status.replace(/_/g, ' ')}
                      </span>
                      <span className="text-[11px] text-slate-300">{job.message}</span>
                    </div>
                    <h3 className="text-sm font-bold text-white truncate">{job.fullName}</h3>
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-400 mt-1">
                      <span>
                        {formatBytes(job.downloadedBytes)} / {formatBytes(job.totalBytes)}
                      </span>
                      {isActive && <span className="text-cyan-300 font-bold">↓ {formatSpeed(job.speedBytesPerSec)}</span>}
                      {isActive && job.etaSeconds !== null && <span>ETA: {formatEta(job.etaSeconds)}</span>}
                      <span>
                        Files: {job.filesDone}/{job.filesTotal}
                      </span>
                      {job.currentFile && (
                        <span className="text-slate-500 truncate max-w-xs">{job.currentFile}</span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    {isDone && (
                      <button
                        type="button"
                        onClick={onOpenRunnerTab}
                        className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-bold bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 border border-emerald-400/40"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        Launch in Runner
                      </button>
                    )}
                    {isActive && (
                      <button
                        type="button"
                        onClick={() => void handleCancelTurbo(job.btih)}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/30 text-rose-200 border border-rose-400/35"
                      >
                        <X className="w-3.5 h-3.5" />
                        Cancel
                      </button>
                    )}
                  </div>
                </div>

                <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isDone
                        ? 'bg-gradient-to-r from-emerald-400 to-teal-400'
                        : 'bg-gradient-to-r from-cyan-400 via-sky-400 to-blue-500'
                    }`}
                    style={{ width: `${Math.max(1, job.percent)}%` }}
                  />
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Active Torrents List */}
      {status?.connected && (
        <div className="space-y-3">
          {upgradeNotice && (
            <div className="p-3 rounded-xl bg-emerald-500/12 border border-emerald-400/35 text-xs text-emerald-200">
              {upgradeNotice}
            </div>
          )}
          {torrents.length === 0 ? (
            <div className="glass-panel rounded-2xl p-12 text-center space-y-2">
              <Sparkles className="w-9 h-9 text-slate-500 mx-auto" />
              <h3 className="text-base font-semibold text-white">No torrents in Transmission yet</h3>
              <p className="text-xs text-slate-400">
                Head to the Model Catalog, filter for a GGUF or MLX model, and click{' '}
                <strong className="text-cyan-300">Download &amp; Setup</strong>!
              </p>
            </div>
          ) : (
            torrents.map((t) => {
              const managed = managedByHash[t.hashString.toLowerCase()];
              const expanded = expandedId === t.id;
              const pct = Math.round(t.percentDone * 1000) / 10;
              const isSeeding = t.percentDone >= 1;
              const multiGguf = t.files.filter((f) => f.name.toLowerCase().endsWith('.gguf')).length > 1;

              return (
                <div key={t.id} className="glass-card rounded-2xl p-4 space-y-3">
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-3">
                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span
                          className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase tracking-wider border ${
                            isSeeding
                              ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                              : t.status === 4
                                ? 'bg-cyan-500/15 text-cyan-300 border-cyan-500/35'
                                : 'bg-white/[0.06] text-slate-300 border-white/10'
                          }`}
                        >
                          {t.statusLabel}
                        </span>
                        {managed && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-violet-500/15 text-violet-300 border border-violet-500/30">
                            Auto-Setup: {managed.setup_status}
                          </span>
                        )}
                        {t.metadataPercentComplete < 1 && (
                          <button
                            type="button"
                            disabled={busyId === t.id}
                            onClick={() => handleUpgradeStuck(t)}
                            className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-amber-500/20 hover:bg-amber-500/35 text-amber-200 border border-amber-400/45 transition-colors"
                          >
                            <Wand2 className="w-3 h-3" />
                            Stuck on Metadata (0 peers) · Fix with Full .torrent + WebSeed
                          </button>
                        )}
                        {!isSeeding &&
                          t.metadataPercentComplete >= 1 &&
                          t.peersSendingToUs === 0 &&
                          t.rateDownload < 250_000 &&
                          !turboJobs.some((j) => j.btih === t.hashString.toLowerCase() && j.status === 'downloading') && (
                            <button
                              type="button"
                              disabled={busyId === t.id}
                              onClick={() => handleTurboAccelerate(t)}
                              className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[10px] font-bold bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 border border-cyan-400/45 transition-colors"
                            >
                              <Zap className="w-3 h-3" />
                              0 Peers / Slow WebSeed · Turbo-Finish via CDN &amp; Seed
                            </button>
                          )}
                      </div>
                      <h3 className="text-sm font-bold text-white truncate">{managed?.full_name || t.name}</h3>
                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono text-slate-400 mt-1">
                        <span>{formatBytes(t.sizeWhenDone || t.totalSize)}</span>
                        <span className="text-cyan-300">↓ {formatSpeed(t.rateDownload)}</span>
                        <span className="text-emerald-300">↑ {formatSpeed(t.rateUpload)}</span>
                        <span>Ratio: {t.uploadRatio >= 0 ? t.uploadRatio.toFixed(2) : '0.00'}</span>
                        <span>
                          Peers: {t.peersConnected} ({t.peersSendingToUs}↓ / {t.peersGettingFromUs}↑)
                        </span>
                        <span className="inline-flex items-center gap-1 text-slate-500 truncate max-w-xs">
                          <FolderOpen className="w-3 h-3" />
                          {t.downloadDir}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5 shrink-0">
                      {isSeeding && (
                        <button
                          type="button"
                          onClick={onOpenRunnerTab}
                          className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-200 border border-emerald-400/35"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          Run Model
                        </button>
                      )}
                      {t.status === 0 ? (
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => handleControl(t.id, 'start')}
                          className="p-2 rounded-xl bg-white/[0.05] hover:bg-cyan-500/20 text-slate-200 border border-white/10"
                          title="Resume Torrent"
                        >
                          <Play className="w-3.5 h-3.5" />
                        </button>
                      ) : (
                        <button
                          type="button"
                          disabled={busyId === t.id}
                          onClick={() => handleControl(t.id, 'stop')}
                          className="p-2 rounded-xl bg-white/[0.05] hover:bg-amber-500/20 text-slate-200 border border-white/10"
                          title="Pause Torrent"
                        >
                          <Pause className="w-3.5 h-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        disabled={busyId === t.id}
                        onClick={() => handleControl(t.id, 'remove')}
                        className="p-2 rounded-xl bg-white/[0.05] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 border border-white/10"
                        title="Remove from Transmission (keeps files on disk)"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {/* Progress Bar */}
                  <div className="space-y-1">
                    <div className="h-2 rounded-full bg-white/[0.06] overflow-hidden">
                      <div
                        className={`h-full rounded-full transition-all duration-500 ${
                          isSeeding
                            ? 'bg-gradient-to-r from-emerald-400 to-teal-400'
                            : 'bg-gradient-to-r from-cyan-400 to-blue-500'
                        }`}
                        style={{ width: `${Math.max(1, pct)}%` }}
                      />
                    </div>
                    <div className="flex items-center justify-between text-[11px]">
                      <span className="font-mono text-slate-300">{pct.toFixed(1)}%</span>
                      <div className="flex items-center gap-3">
                        {t.errorString && <span className="text-rose-400">{t.errorString}</span>}
                        {t.files.length > 0 && (
                          <button
                            type="button"
                            onClick={() => setExpandedId(expanded ? null : t.id)}
                            className="inline-flex items-center gap-1 text-cyan-300 hover:text-cyan-200 font-medium"
                          >
                            {expanded ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                            <FileCode2 className="w-3.5 h-3.5" />
                            Files & Quant Picker ({t.files.filter((f) => f.wanted).length}/{t.files.length})
                          </button>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Interactive File / Quant Picker */}
                  {expanded && t.files.length > 0 && (
                    <div className="pt-3 border-t border-white/[0.07] space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-xs text-slate-400">
                          Uncheck unused quantizations to save disk space &amp; download faster.
                        </span>
                        {multiGguf && (
                          <button
                            type="button"
                            disabled={busyId === t.id}
                            onClick={() => handlePickRecommendedQuant(t)}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-semibold bg-violet-500/20 hover:bg-violet-500/30 text-violet-200 border border-violet-400/35"
                          >
                            <Wand2 className="w-3.5 h-3.5" />
                            Smart-Pick Recommended Quant Only
                          </button>
                        )}
                      </div>
                      <div className="max-h-64 overflow-y-auto space-y-1 pr-1">
                        {t.files.map((f) => {
                          const fpct = f.length > 0 ? Math.round((f.bytesCompleted / f.length) * 100) : 0;
                          return (
                            <label
                              key={f.index}
                              className={`flex items-center justify-between gap-3 px-3 py-1.5 rounded-lg border text-xs cursor-pointer transition-colors ${
                                f.wanted
                                  ? 'bg-white/[0.03] border-white/[0.08] text-slate-200'
                                  : 'bg-black/20 border-white/[0.03] text-slate-500'
                              }`}
                            >
                              <div className="flex items-center gap-2.5 min-w-0">
                                <input
                                  type="checkbox"
                                  checked={f.wanted}
                                  disabled={busyId === t.id}
                                  onChange={(e) => handleToggleFile(t, f.index, e.target.checked)}
                                  className="accent-cyan-400 rounded"
                                />
                                <span className="font-mono truncate">{f.name}</span>
                              </div>
                              <div className="flex items-center gap-3 shrink-0 font-mono text-[11px]">
                                <span className="text-slate-400">{formatBytes(f.length)}</span>
                                <span className={fpct >= 100 ? 'text-emerald-400' : 'text-cyan-300'}>{fpct}%</span>
                              </div>
                            </label>
                          );
                        })}
                      </div>
                    </div>
                  )}
                </div>
              );
            })
          )}
        </div>
      )}
    </div>
  );
}
