import React, { useEffect, useState } from 'react';
import {
  AlertTriangle,
  ArrowDownToLine,
  Check,
  Copy,
  Cpu,
  ExternalLink,
  FileCode2,
  HardDrive,
  Info,
  Loader2,
  Magnet,
  Sparkles,
  Users,
  X,
  Zap,
} from 'lucide-react';
import { api, formatBytes, formatParams } from '../api';
import type { CompatLevel, ManagedDownload, ModelItem, RemoteFileEntry } from '../types';
import { CompatPill, FormatBadge, LabTierBadge, LivePeersBadge } from './badges';

interface Props {
  btih: string | null;
  systemRamGb: number;
  recommendedMaxGb: number;
  rpcConnected: boolean;
  onClose: () => void;
  onSelectModel: (btih: string) => void;
  onDownload: (model: ModelItem, opts: { autoSetup: boolean; paused: boolean; fallbackToApp?: boolean }) => Promise<void>;
  onOpenTransmissionTab: () => void;
}

const OS_MATRIX_META: Array<{
  key: keyof Pick<
    ModelItem,
    'compat_macos_arm' | 'compat_macos_intel' | 'compat_linux_cuda' | 'compat_linux_cpu' | 'compat_windows'
  >;
  label: string;
  desc: string;
}> = [
  { key: 'compat_macos_arm', label: 'macOS Apple Silicon', desc: 'M1–M5 Unified Memory (Metal / MLX)' },
  { key: 'compat_macos_intel', label: 'macOS Intel', desc: 'x86_64 CPU inference' },
  { key: 'compat_linux_cuda', label: 'Linux NVIDIA CUDA', desc: 'vLLM, llama.cpp CUDA, ExLlamaV2' },
  { key: 'compat_linux_cpu', label: 'Linux CPU', desc: 'llama.cpp CPU / ONNX / OpenVINO' },
  { key: 'compat_windows', label: 'Windows', desc: 'CUDA / Vulkan / DirectML / CPU' },
];

const COMPAT_EXPLAIN: Record<CompatLevel, string> = {
  native: 'Hardware accelerated & ideal for this platform',
  supported: 'Works well (may use CPU/MPS or benefit from conversion)',
  partial: 'Limited speed or requires extra tooling / base model',
  incompatible: 'Format requires different hardware/OS framework',
};

export function ModelDrawer({
  btih,
  systemRamGb,
  recommendedMaxGb,
  rpcConnected,
  onClose,
  onSelectModel,
  onDownload,
  onOpenTransmissionTab,
}: Props) {
  const [loading, setLoading] = useState(false);
  const [model, setModel] = useState<ModelItem | null>(null);
  const [related, setRelated] = useState<ModelItem[]>([]);
  const [managed, setManaged] = useState<ManagedDownload | null>(null);
  const [remoteFiles, setRemoteFiles] = useState<RemoteFileEntry[]>([]);
  const [autoSetup, setAutoSetup] = useState(true);
  const [paused, setPaused] = useState(false);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);

  useEffect(() => {
    if (!btih) {
      setModel(null);
      setRemoteFiles([]);
      return;
    }
    let cancelled = false;
    setLoading(true);
    api
      .getModelDetail(btih)
      .then((res) => {
        if (cancelled) return;
        setModel(res.model);
        setRelated(res.related);
        setManaged(res.managed);
        setRemoteFiles(res.files || []);
        // Automatically suggest "Add paused" if multi-quant repo > 80 GB
        const ggufCount = (res.files || []).filter((f) => f.path.toLowerCase().endsWith('.gguf')).length;
        setPaused(Boolean(res.model.disk_size_bytes && res.model.disk_size_bytes > 80 * 1024 ** 3 && ggufCount > 2));
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [btih]);

  if (!btih) return null;

  const copyText = (key: string, text: string) => {
    navigator.clipboard.writeText(text);
    setCopied(key);
    setTimeout(() => setCopied(null), 1600);
  };

  const handleDownload = async (fallbackToApp = false) => {
    if (!model) return;
    setBusy(true);
    try {
      await onDownload(model, { autoSetup, paused, fallbackToApp });
      const refreshed = await api.getModelDetail(model.btih);
      setManaged(refreshed.managed);
    } finally {
      setBusy(false);
    }
  };

  const ramPct =
    model?.est_ram_gb && systemRamGb ? Math.min(100, Math.round((model.est_ram_gb / systemRamGb) * 100)) : null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="fixed inset-0 bg-black/70 backdrop-blur-sm" onClick={onClose} />
      <div className="relative z-10 w-full max-w-2xl bg-[#0a0f1c] border-l border-white/10 h-full overflow-y-auto shadow-2xl flex flex-col">
        {/* Sticky Drawer Header */}
        <div className="sticky top-0 z-20 bg-[#0a0f1c]/95 backdrop-blur-xl border-b border-white/[0.08] px-6 py-4 flex items-start justify-between gap-4">
          <div className="min-w-0">
            {model ? (
              <>
                <div className="flex items-center gap-2 mb-1">
                  <LabTierBadge tier={model.lab_tier} labGroup={model.lab_group} />
                  <span className="text-xs font-mono text-slate-400 truncate">{model.org}</span>
                </div>
                <h2 className="text-lg font-bold text-white break-words leading-snug">{model.repo}</h2>
              </>
            ) : (
              <div className="text-sm text-slate-400">Loading model details...</div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/[0.05] hover:bg-white/10 text-slate-300"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {loading || !model ? (
          <div className="flex-1 flex items-center justify-center p-12">
            <Loader2 className="w-8 h-8 text-cyan-400 animate-spin" />
          </div>
        ) : (
          <div className="p-6 space-y-6">
            {/* Key Badges */}
            <div className="flex flex-wrap items-center gap-2">
              <FormatBadge format={model.format} quant={model.quant} />
              <span className="px-2.5 py-0.5 rounded-md text-xs font-medium bg-white/[0.05] text-slate-200 border border-white/10">
                {model.family}
              </span>
              <span className="px-2.5 py-0.5 rounded-md text-xs text-slate-300 bg-white/[0.03] border border-white/10">
                {model.category}
              </span>
              <span className="px-2.5 py-0.5 rounded-md text-xs font-mono text-slate-300 bg-white/[0.03] border border-white/10">
                Shard {model.shard}
              </span>
              {model.is_btv2 === 1 && (
                <span className="px-2 py-0.5 rounded-md text-[11px] font-mono bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
                  BitTorrent v2 Hybrid
                </span>
              )}
            </div>

            {/* Disk Size + Live Swarm Health Strip */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="glass-panel rounded-2xl p-3.5 flex items-center justify-between gap-2">
                <div>
                  <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                    <HardDrive className="w-3.5 h-3.5 text-cyan-400" />
                    Hard Drive Space Required
                  </div>
                  <div className="text-xl font-mono font-extrabold text-white mt-0.5">
                    {model.disk_size_bytes ? formatBytes(model.disk_size_bytes) : 'Unknown'}
                  </div>
                  <div className="text-[11px] text-slate-400">
                    {remoteFiles.length > 0
                      ? `${remoteFiles.length} file${remoteFiles.length === 1 ? '' : 's'} in torrent`
                      : model.file_count
                        ? `${model.file_count} files`
                        : 'Full torrent payload'}
                  </div>
                </div>
                {model.license && (
                  <span className="px-2 py-1 rounded-lg text-[10px] font-mono uppercase bg-white/[0.05] text-slate-300 border border-white/10">
                    {model.license}
                  </span>
                )}
              </div>

              <div className="glass-panel rounded-2xl p-3.5 space-y-1.5">
                <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 flex items-center gap-1.5">
                  <Users className="w-3.5 h-3.5 text-emerald-400" />
                  Live Swarm Peers (Real-Time)
                </div>
                <div>
                  <LivePeersBadge
                    seeders={model.seeders}
                    leechers={model.leechers}
                    hasWebseed={Boolean(model.webseed)}
                  />
                </div>
                <div className="text-[11px] text-slate-400 leading-snug">
                  {model.seeders && model.seeders > 0
                    ? `${model.seeders} seeder(s) online right now + full .torrent WebSeed acceleration.`
                    : '0 P2P seeders online right now — our full .torrent download uses the HTTP WebSeed so it downloads immediately!'}
                </div>
              </div>
            </div>

            {model.disk_size_bytes && model.disk_size_bytes > 80 * 1024 ** 3 && remoteFiles.length > 2 && (
              <div className="p-3 rounded-xl bg-amber-500/12 border border-amber-400/35 text-xs text-amber-200 flex items-start gap-2.5">
                <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
                <div>
                  <strong>Large Multi-Quant Repository ({formatBytes(model.disk_size_bytes)} total):</strong> We checked{' '}
                  <em>&ldquo;Add paused&rdquo;</em> below so you can use our <strong>Smart-Pick Recommended Quant</strong>{' '}
                  in the Transmission tab and download just one quantization instead of every file!
                </div>
              </div>
            )}

            {/* Download & Auto-Setup Action Card */}
            <div className="rounded-2xl p-4 bg-gradient-to-br from-cyan-500/12 via-blue-500/8 to-violet-500/12 border border-cyan-400/30 space-y-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Zap className="w-4 h-4 text-cyan-300" />
                  <span className="text-sm font-bold text-white">Download & Auto-Setup via Transmission</span>
                </div>
                <span
                  className={`text-[11px] font-mono px-2 py-0.5 rounded-full border ${
                    rpcConnected
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                  }`}
                >
                  {rpcConnected ? 'RPC Connected' : 'RPC Offline'}
                </span>
              </div>

              <p className="text-xs text-slate-300 leading-relaxed">
                Downloads into your dedicated Library folder so Transmission keeps{' '}
                <strong className="text-white">seeding cleanly without disruption</strong>.{' '}
                {model.auto_runnable
                  ? `Once complete, this ${model.format} model is automatically configured for 1-click launch with ${model.recommended_runtime}.`
                  : `Format is ${model.format} (${model.recommended_runtime}). Once downloaded, it stays seeding and appears in your local library.`}
              </p>

              {rpcConnected && (
                <div className="flex flex-wrap gap-4 text-xs text-slate-300">
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={autoSetup}
                      onChange={(e) => setAutoSetup(e.target.checked)}
                      className="accent-cyan-400 rounded"
                    />
                    Auto-configure & create launcher when finished
                  </label>
                  <label className="inline-flex items-center gap-2 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={paused}
                      onChange={(e) => setPaused(e.target.checked)}
                      className="accent-cyan-400 rounded"
                    />
                    Add paused (pick specific quant files first)
                  </label>
                </div>
              )}

              {managed && (
                <div className="p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs text-emerald-200 flex items-center justify-between gap-2">
                  <span>
                    <strong>Status:</strong> {managed.setup_message || managed.setup_status}
                  </span>
                  <button
                    type="button"
                    onClick={onOpenTransmissionTab}
                    className="underline font-semibold text-emerald-300 shrink-0"
                  >
                    View Queue →
                  </button>
                </div>
              )}

              <div className="flex flex-wrap gap-2 pt-1">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => handleDownload(false)}
                  className="flex-1 inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-semibold text-sm shadow-lg shadow-cyan-500/20 disabled:opacity-50 transition-all"
                >
                  {busy ? <Loader2 className="w-4 h-4 animate-spin" /> : <ArrowDownToLine className="w-4 h-4" />}
                  {paused
                    ? 'Add Paused to Pick Quants'
                    : rpcConnected
                      ? 'Download & Auto-Seed Now'
                      : '⚡ Turbo Download & Auto-Setup'}
                </button>
                {!rpcConnected && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => handleDownload(true)}
                    className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10 text-xs font-semibold"
                  >
                    <ExternalLink className="w-3.5 h-3.5" />
                    Open Magnet
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => copyText('magnet', model.magnet)}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2.5 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10 text-xs font-semibold"
                >
                  {copied === 'magnet' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  {copied === 'magnet' ? 'Copied!' : 'Copy Magnet'}
                </button>
              </div>
            </div>

            {/* Hardware & Memory Fit Card */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <HardDrive className="w-4 h-4 text-cyan-400" />
                  Hardware Fit (Your Mac · {systemRamGb} GB Unified)
                </h3>
                <span className="text-xs font-mono text-slate-300">
                  {formatParams(model.params_b, model.active_params_b)} params
                </span>
              </div>

              {model.est_ram_gb ? (
                <div className="space-y-1.5">
                  <div className="flex justify-between text-xs">
                    <span className="text-slate-400">
                      Estimated Memory Footprint ({model.format} {model.quant || ''})
                    </span>
                    <span className="font-mono font-semibold text-white">
                      ~{model.est_ram_gb} GB / {systemRamGb} GB
                    </span>
                  </div>
                  <div className="h-2.5 rounded-full bg-white/[0.06] overflow-hidden">
                    <div
                      className={`h-full rounded-full transition-all ${
                        model.compat_macos_arm === 'incompatible'
                          ? 'bg-amber-500'
                          : model.est_ram_gb <= recommendedMaxGb
                            ? 'bg-gradient-to-r from-emerald-400 to-cyan-400'
                            : model.est_ram_gb <= systemRamGb
                              ? 'bg-amber-400'
                              : 'bg-rose-500'
                      }`}
                      style={{ width: `${Math.max(4, ramPct || 0)}%` }}
                    />
                  </div>
                  <p className="text-[11px] text-slate-400">
                    Recommended runtime: <strong className="text-slate-200">{model.recommended_runtime}</strong>
                  </p>
                </div>
              ) : (
                <p className="text-xs text-slate-400">
                  Parameter size is not encoded in the repository name. Exact file sizes appear immediately inside
                  Transmission once magnet metadata resolves. Recommended runtime:{' '}
                  <strong className="text-slate-200">{model.recommended_runtime}</strong>.
                </p>
              )}
            </div>

            {/* 5-Platform OS Compatibility Matrix */}
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                <Cpu className="w-4 h-4 text-cyan-400" />
                OS & Hardware Compatibility Matrix
              </h3>
              <div className="divide-y divide-white/[0.06]">
                {OS_MATRIX_META.map((row) => {
                  const level = model[row.key];
                  return (
                    <div key={row.key} className="py-2.5 flex items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-white">{row.label}</div>
                        <div className="text-[11px] text-slate-500">{row.desc}</div>
                      </div>
                      <div className="text-right">
                        <CompatPill label={level.toUpperCase()} level={level} />
                        <div className="text-[10px] text-slate-500 mt-0.5 max-w-[210px]">
                          {COMPAT_EXPLAIN[level]}
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Remote File List & Sizes (Before Downloading!) */}
            {remoteFiles.length > 0 && (
              <div className="glass-panel rounded-2xl p-4 space-y-2.5">
                <div className="flex items-center justify-between">
                  <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                    <FileCode2 className="w-4 h-4 text-cyan-400" />
                    Files Inside This Torrent ({remoteFiles.length})
                  </h3>
                  <span className="text-[11px] font-mono text-cyan-300">
                    Total: {formatBytes(remoteFiles.reduce((s, f) => s + f.size, 0))}
                  </span>
                </div>
                <div className="max-h-56 overflow-y-auto space-y-1 pr-1">
                  {[...remoteFiles]
                    .sort((a, b) => b.size - a.size)
                    .map((f) => (
                      <div
                        key={f.path}
                        className="flex items-center justify-between gap-3 px-2.5 py-1.5 rounded-lg bg-black/30 border border-white/[0.05] text-[11px] font-mono"
                      >
                        <span className="text-slate-200 truncate" title={f.path}>
                          {f.path}
                        </span>
                        <span className="text-cyan-300 shrink-0 font-semibold">{formatBytes(f.size)}</span>
                      </div>
                    ))}
                </div>
              </div>
            )}

            {/* Magnet & WebSeed Anatomy */}
            <div className="glass-panel rounded-2xl p-4 space-y-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                <Magnet className="w-4 h-4 text-violet-400" />
                Magnet & Torrent Anatomy
              </h3>
              <div className="grid grid-cols-1 gap-2 text-xs font-mono">
                <div className="bg-black/30 rounded-xl p-2.5 border border-white/[0.06] flex items-center justify-between gap-2">
                  <div className="truncate">
                    <span className="text-slate-500 mr-2">BTIH v1:</span>
                    <span className="text-cyan-300">{model.btih}</span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText('btih', model.btih)}
                    className="text-slate-400 hover:text-white shrink-0"
                  >
                    {copied === 'btih' ? <Check className="w-3.5 h-3.5 text-emerald-400" /> : <Copy className="w-3.5 h-3.5" />}
                  </button>
                </div>

                {model.btmh && (
                  <div className="bg-black/30 rounded-xl p-2.5 border border-white/[0.06] truncate">
                    <span className="text-slate-500 mr-2">BTMH v2:</span>
                    <span className="text-violet-300">{model.btmh}</span>
                  </div>
                )}

                {model.commit_sha && (
                  <div className="bg-black/30 rounded-xl p-2.5 border border-white/[0.06] truncate">
                    <span className="text-slate-500 mr-2">Commit:</span>
                    <span className="text-slate-300">{model.commit_sha}</span>
                  </div>
                )}

                {model.webseed && (
                  <div className="bg-black/30 rounded-xl p-2.5 border border-white/[0.06]">
                    <div className="flex items-center justify-between mb-1">
                      <span className="text-emerald-400 text-[10px] font-sans font-semibold uppercase tracking-wider flex items-center gap-1">
                        <Info className="w-3 h-3" />
                        BEP-19 HTTP WebSeed Included (High-Speed Fallback)
                      </span>
                    </div>
                    <div className="text-[11px] text-slate-400 break-all">{model.webseed}</div>
                  </div>
                )}
              </div>
            </div>

            {/* Related Variants / Other Formats */}
            {related.length > 0 && (
              <div className="space-y-2.5">
                <h3 className="text-xs font-bold uppercase tracking-wider text-slate-300 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-cyan-400" />
                  Related Variants & Formats (GGUF / MLX / Other Quants)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {related.map((r) => (
                    <button
                      key={r.btih}
                      type="button"
                      onClick={() => onSelectModel(r.btih)}
                      className="text-left p-3 rounded-xl bg-white/[0.03] hover:bg-white/[0.07] border border-white/[0.08] hover:border-cyan-400/40 transition-all space-y-1.5"
                    >
                      <div className="text-[10px] font-mono text-slate-400 truncate">{r.org}</div>
                      <div className="text-xs font-semibold text-white truncate">{r.repo}</div>
                      <div className="flex items-center justify-between gap-2">
                        <FormatBadge format={r.format} quant={r.quant} />
                        {r.auto_runnable === 1 && (
                          <span className="text-[10px] text-emerald-300 font-semibold">Auto-Run</span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
