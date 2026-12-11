import React from 'react';
import { Check, Cloud, Cpu, HardDrive, Layers, Loader2, ShieldCheck, Sparkles, Users, Zap } from 'lucide-react';
import { formatBytes } from '../api';
import type { CompatLevel, LabTier, ModelItem } from '../types';

export function FormatBadge({ format, quant }: { format: string; quant?: string | null }) {
  const styles: Record<string, string> = {
    GGUF: 'bg-emerald-500/15 text-emerald-300 border-emerald-500/30',
    MLX: 'bg-violet-500/15 text-violet-300 border-violet-500/30',
    CoreML: 'bg-pink-500/15 text-pink-300 border-pink-500/30',
    Safetensors: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
    ONNX: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/30',
    FP8: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    NVFP4: 'bg-orange-500/15 text-orange-300 border-orange-500/30',
    AWQ: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    GPTQ: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
    EXL2: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
    LoRA: 'bg-fuchsia-500/15 text-fuchsia-300 border-fuchsia-500/30',
    TensorRT: 'bg-lime-500/15 text-lime-300 border-lime-500/30',
  };
  const cls = styles[format] || 'bg-slate-500/15 text-slate-300 border-slate-500/30';

  return (
    <span className="inline-flex items-center gap-1">
      <span className={`inline-flex items-center px-2 py-0.5 rounded-md text-[11px] font-semibold border ${cls}`}>
        {format}
      </span>
      {quant && quant !== format && (
        <span className="inline-flex items-center px-1.5 py-0.5 rounded-md text-[10px] font-mono font-medium bg-white/5 text-slate-300 border border-white/10">
          {quant}
        </span>
      )}
    </span>
  );
}

export function LabTierBadge({ tier, labGroup }: { tier: LabTier; labGroup: string }) {
  if (tier === 'official') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/15 text-cyan-300 border border-cyan-400/30">
        <ShieldCheck className="w-3 h-3" />
        {labGroup}
      </span>
    );
  }
  if (tier === 'quantizer') {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-indigo-500/15 text-indigo-300 border border-indigo-400/30">
        <Sparkles className="w-3 h-3" />
        Quantizer
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-medium bg-white/5 text-slate-400 border border-white/10">
      Community
    </span>
  );
}

export function CompatPill({ label, level }: { label: string; level: CompatLevel }) {
  const map: Record<CompatLevel, { bg: string; dot: string; text: string }> = {
    native: { bg: 'bg-emerald-500/12 border-emerald-500/30', dot: 'bg-emerald-400', text: 'text-emerald-300' },
    supported: { bg: 'bg-sky-500/12 border-sky-500/25', dot: 'bg-sky-400', text: 'text-sky-300' },
    partial: { bg: 'bg-amber-500/12 border-amber-500/25', dot: 'bg-amber-400', text: 'text-amber-300' },
    incompatible: { bg: 'bg-white/[0.03] border-white/[0.06]', dot: 'bg-slate-600', text: 'text-slate-500 line-through' },
  };
  const s = map[level];
  return (
    <span
      title={`${label}: ${level}`}
      className={`inline-flex items-center gap-1.5 px-2 py-0.5 rounded-md border text-[10px] font-medium ${s.bg} ${s.text}`}
    >
      <span className={`w-1.5 h-1.5 rounded-full ${s.dot}`} />
      {label}
    </span>
  );
}

export function HardwareFitBadge({
  estRamGb,
  totalRamGb,
  recommendedMaxGb,
  compatMacArm,
}: {
  estRamGb: number | null;
  totalRamGb: number;
  recommendedMaxGb: number;
  compatMacArm: CompatLevel;
}) {
  if (compatMacArm === 'incompatible') {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-400/90">
        <Cpu className="w-3 h-3" />
        CUDA GPU Required
      </span>
    );
  }
  if (estRamGb === null) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-slate-400">
        <Layers className="w-3 h-3" />
        Size on metadata
      </span>
    );
  }

  const pct = Math.min(100, Math.round((estRamGb / totalRamGb) * 100));
  if (estRamGb <= recommendedMaxGb) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-emerald-300">
        <Check className="w-3 h-3 text-emerald-400" />
        ~{estRamGb} GB
        <span className="text-[10px] text-emerald-400/75">({pct}% RAM)</span>
      </span>
    );
  }
  if (estRamGb <= totalRamGb) {
    return (
      <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-amber-300">
        <Zap className="w-3 h-3 text-amber-400" />
        ~{estRamGb} GB (Tight)
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-[11px] font-mono text-rose-300">
      ~{estRamGb} GB (&gt;{totalRamGb} GB)
    </span>
  );
}

export function CompactOsBar({ model }: { model: ModelItem }) {
  return (
    <div className="flex flex-wrap gap-1">
      <CompatPill label="macOS ARM" level={model.compat_macos_arm} />
      <CompatPill label="Linux CUDA" level={model.compat_linux_cuda} />
      <CompatPill label="Win" level={model.compat_windows} />
    </div>
  );
}

export function DiskSizeBadge({
  diskBytes,
  fileCount,
  loading,
}: {
  diskBytes: number | null;
  fileCount?: number | null;
  loading?: boolean;
}) {
  if (diskBytes !== null && diskBytes > 0) {
    const isHuge = diskBytes >= 100 * 1024 ** 3;
    return (
      <span
        title={
          isHuge
            ? 'Full repository size across all quantizations — you can pick a single quant file in Transmission!'
            : 'Total hard drive space required for this model'
        }
        className={`inline-flex items-center gap-1 font-mono text-[11px] font-semibold ${
          isHuge ? 'text-amber-300' : 'text-cyan-200'
        }`}
      >
        <HardDrive className="w-3 h-3 shrink-0 opacity-80" />
        {formatBytes(diskBytes)}
        {fileCount ? <span className="text-[10px] text-slate-500 font-normal">({fileCount}f)</span> : null}
      </span>
    );
  }
  if (loading) {
    return (
      <span className="inline-flex items-center gap-1 text-[11px] text-slate-500 font-mono">
        <Loader2 className="w-3 h-3 animate-spin text-cyan-400/70" />
        Fetching...
      </span>
    );
  }
  return <span className="text-[11px] text-slate-500 font-mono">—</span>;
}

export function LivePeersBadge({
  seeders,
  leechers,
  hasWebseed,
  loading,
}: {
  seeders: number | null;
  leechers: number | null;
  hasWebseed: boolean;
  loading?: boolean;
}) {
  if (seeders === null && loading) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.04] text-slate-400 border border-white/[0.08]">
        <Loader2 className="w-2.5 h-2.5 animate-spin text-cyan-400" />
        Checking peers
      </span>
    );
  }
  if (seeders === null) {
    return (
      <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.04] text-slate-500 border border-white/[0.08]">
        <Users className="w-2.5 h-2.5" />
        —
      </span>
    );
  }
  const totalPeers = seeders + (leechers || 0);
  if (seeders > 0) {
    return (
      <span
        title={`${seeders} live seeder(s) with 100% of files, ${leechers || 0} leecher(s) downloading right now`}
        className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full text-[10px] font-mono font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35"
      >
        <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
        {seeders} {seeders === 1 ? 'seeder' : 'seeders'}
        {leechers ? <span className="text-emerald-400/75">· {leechers} dl</span> : null}
      </span>
    );
  }
  return (
    <span
      title={
        hasWebseed
          ? '0 P2P seeders online right now — downloads directly via embedded .torrent HTTP WebSeed so you become the first seeder!'
          : '0 P2P seeders currently online on tracker'
      }
      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-mono bg-sky-500/10 text-sky-300 border border-sky-500/25"
    >
      <Cloud className="w-2.5 h-2.5 text-sky-400" />
      {totalPeers > 0 ? `0 seeds · ${leechers} dl` : '0 peers'}
      {hasWebseed ? <span className="text-sky-200/90">· WebSeed</span> : null}
    </span>
  );
}
