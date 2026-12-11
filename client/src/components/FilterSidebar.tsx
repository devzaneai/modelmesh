import React, { useState } from 'react';
import {
  ChevronDown,
  ChevronRight,
  Cpu,
  Filter,
  HardDrive,
  Laptop,
  RotateCcw,
  Search,
  Server,
  Sparkles,
  Zap,
} from 'lucide-react';
import type { CatalogFilters, FacetsResponse } from '../types';

interface Props {
  filters: CatalogFilters;
  facets: FacetsResponse | null;
  systemRamGb: number;
  recommendedMaxGb: number;
  onChange: (patch: Partial<CatalogFilters>) => void;
  onReset: () => void;
}

function Section({
  title,
  icon,
  defaultOpen = true,
  badge,
  children,
}: {
  title: string;
  icon: React.ReactNode;
  defaultOpen?: boolean;
  badge?: number;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div className="border-b border-white/[0.06] py-3">
      <button
        type="button"
        onClick={() => setOpen((o) => !o)}
        className="w-full flex items-center justify-between text-left group"
      >
        <span className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-slate-300 group-hover:text-white transition-colors">
          <span className="text-cyan-400/80">{icon}</span>
          {title}
          {badge ? (
            <span className="ml-1 px-1.5 py-0.5 text-[10px] rounded-full bg-cyan-500/20 text-cyan-300 font-mono">
              {badge}
            </span>
          ) : null}
        </span>
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-slate-500" />
        )}
      </button>
      {open && <div className="mt-2.5 space-y-1.5">{children}</div>}
    </div>
  );
}

const OS_OPTIONS = [
  { id: 'macos_arm', label: 'macOS Apple Silicon', sub: 'Metal & MLX' },
  { id: 'macos_intel', label: 'macOS Intel', sub: 'x86_64 CPU' },
  { id: 'linux_cuda', label: 'Linux NVIDIA CUDA', sub: 'vLLM / llama.cpp' },
  { id: 'linux_cpu', label: 'Linux CPU', sub: 'GGUF / ONNX' },
  { id: 'windows', label: 'Windows', sub: 'CUDA / DirectML' },
];

const SIZE_LABELS: Record<string, string> = {
  tiny: 'Tiny (< 1B)',
  small: 'Small (1B – 4B)',
  medium: 'Medium (5B – 15B)',
  large: 'Large (16B – 45B)',
  xl: 'XL (46B – 110B)',
  frontier: 'Frontier (110B+)',
  unknown: 'Unspecified Size',
};

const SIZE_ORDER = ['tiny', 'small', 'medium', 'large', 'xl', 'frontier', 'unknown'];

export function FilterSidebar({
  filters,
  facets,
  systemRamGb,
  recommendedMaxGb,
  onChange,
  onReset,
}: Props) {
  const [labSearch, setLabSearch] = useState('');

  const toggleMulti = (
    key: 'lab_tier' | 'lab_group' | 'family' | 'category' | 'format' | 'size_bucket' | 'shard',
    value: string
  ) => {
    const curr = filters[key];
    const next = curr.includes(value) ? curr.filter((v) => v !== value) : [...curr, value];
    onChange({ [key]: next, page: 1 });
  };

  const activeCount =
    filters.lab_tier.length +
    filters.lab_group.length +
    filters.family.length +
    filters.category.length +
    filters.format.length +
    filters.size_bucket.length +
    filters.shard.length +
    (filters.os ? 1 : 0) +
    (filters.max_ram_gb ? 1 : 0) +
    (filters.auto_runnable ? 1 : 0) +
    (filters.is_moe ? 1 : 0) +
    (filters.is_btv2 ? 1 : 0) +
    (filters.min_seeders ? 1 : 0);

  const officialLabs = (facets?.official_labs || []).filter(
    (l) => !labSearch || l.value.toLowerCase().includes(labSearch.toLowerCase())
  );
  const quantizerLabs = (facets?.quantizer_labs || []).filter(
    (l) => !labSearch || l.value.toLowerCase().includes(labSearch.toLowerCase())
  );

  const sizeMap = new Map((facets?.size_buckets || []).map((b) => [b.value, b.count]));

  return (
    <aside className="w-full lg:w-72 xl:w-80 shrink-0 glass-panel rounded-2xl p-4 lg:h-[calc(100vh-7.5rem)] lg:sticky lg:top-24 overflow-y-auto">
      <div className="flex items-center justify-between pb-3 border-b border-white/[0.08]">
        <div className="flex items-center gap-2">
          <Filter className="w-4 h-4 text-cyan-400" />
          <span className="text-sm font-bold text-white">Precision Filters</span>
          {activeCount > 0 && (
            <span className="px-1.5 py-0.5 text-[10px] font-mono font-semibold rounded-full bg-cyan-500/20 text-cyan-300">
              {activeCount}
            </span>
          )}
        </div>
        {activeCount > 0 && (
          <button
            type="button"
            onClick={onReset}
            className="inline-flex items-center gap-1 text-[11px] font-medium text-slate-400 hover:text-cyan-300 transition-colors"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        )}
      </div>

      {/* Quick Hardware & Automation Toggles */}
      <div className="py-3 border-b border-white/[0.06] space-y-2">
        <button
          type="button"
          onClick={() => onChange({ auto_runnable: !filters.auto_runnable, page: 1 })}
          className={`w-full flex items-center justify-between px-3 py-2 rounded-xl border text-left transition-all ${
            filters.auto_runnable
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
              : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:border-white/20'
          }`}
        >
          <span className="flex items-center gap-2 text-xs font-semibold">
            <Zap className="w-3.5 h-3.5 text-emerald-400" />
            1-Click Auto-Setup Only
          </span>
          <span className="text-[10px] font-mono text-slate-400">
            {(facets?.os_summary?.auto_runnable || 0).toLocaleString()}
          </span>
        </button>

        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => onChange({ is_moe: !filters.is_moe, page: 1 })}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-all flex items-center justify-between ${
              filters.is_moe
                ? 'bg-violet-500/15 border-violet-400/40 text-violet-200'
                : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>MoE Only</span>
            <span className="font-mono text-[10px] opacity-75">
              {(facets?.os_summary?.moe_count || 0).toLocaleString()}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onChange({ is_btv2: !filters.is_btv2, page: 1 })}
            className={`px-2.5 py-1.5 rounded-lg border text-[11px] font-medium transition-all flex items-center justify-between ${
              filters.is_btv2
                ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-200'
                : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:text-slate-200'
            }`}
          >
            <span>BT v2 Hybrid</span>
            <span className="font-mono text-[10px] opacity-75">v2</span>
          </button>
        </div>

        <button
          type="button"
          onClick={() => onChange({ min_seeders: filters.min_seeders ? null : 1, page: 1 })}
          className={`w-full flex items-center justify-between px-3 py-1.5 rounded-lg border text-left text-[11px] font-medium transition-all ${
            filters.min_seeders
              ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
              : 'bg-white/[0.02] border-white/[0.06] text-slate-400 hover:text-slate-200'
          }`}
        >
          <span>Cached Seeded Torrents (≥1)</span>
          <span className="font-mono text-[10px]">P2P</span>
        </button>
      </div>

      {/* OS & Platform Compatibility */}
      <Section
        title="OS Compatibility"
        icon={<Laptop className="w-3.5 h-3.5" />}
        badge={filters.os ? 1 : 0}
      >
        <div className="space-y-1">
          {OS_OPTIONS.map((opt) => {
            const active = filters.os === opt.id;
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => onChange({ os: active ? '' : opt.id, page: 1 })}
                className={`w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg text-left transition-all border ${
                  active
                    ? 'bg-cyan-500/15 border-cyan-400/40 text-cyan-100'
                    : 'bg-transparent border-transparent text-slate-300 hover:bg-white/[0.04]'
                }`}
              >
                <div>
                  <div className="text-xs font-medium">{opt.label}</div>
                  <div className="text-[10px] text-slate-500">{opt.sub}</div>
                </div>
                {active && (
                  <span className="w-2 h-2 rounded-full bg-cyan-400 shadow-[0_0_8px_rgba(34,211,238,0.8)]" />
                )}
              </button>
            );
          })}
        </div>

        {filters.os && (
          <div className="flex gap-1 pt-1.5">
            {(['native', 'compatible'] as const).map((lvl) => (
              <button
                key={lvl}
                type="button"
                onClick={() => onChange({ os_level: lvl, page: 1 })}
                className={`flex-1 py-1 rounded-md text-[10px] font-semibold uppercase tracking-wider border transition-colors ${
                  filters.os_level === lvl
                    ? 'bg-cyan-500/20 border-cyan-400/40 text-cyan-200'
                    : 'bg-white/[0.02] border-white/[0.07] text-slate-400 hover:text-slate-200'
                }`}
              >
                {lvl === 'native' ? 'Native Accelerated' : 'Native + Supported'}
              </button>
            ))}
          </div>
        )}
      </Section>

      {/* Memory Budget Filter */}
      <Section
        title="Memory Budget"
        icon={<HardDrive className="w-3.5 h-3.5" />}
        badge={filters.max_ram_gb ? 1 : 0}
      >
        <div className="flex items-center justify-between text-[11px] text-slate-400 mb-1">
          <span>Your Mac: {systemRamGb} GB Unified</span>
          <span className="font-mono text-cyan-300 font-semibold">
            {filters.max_ram_gb ? `≤ ${filters.max_ram_gb} GB` : 'Any RAM'}
          </span>
        </div>
        <div className="flex flex-wrap gap-1">
          {[8, 16, 32, 64, recommendedMaxGb, null].map((gb) => {
            const active = filters.max_ram_gb === gb;
            const label =
              gb === null ? 'Any' : gb === recommendedMaxGb ? `${gb}GB (Mac Safe)` : `≤${gb}GB`;
            return (
              <button
                key={String(gb)}
                type="button"
                onClick={() => onChange({ max_ram_gb: gb, page: 1 })}
                className={`px-2 py-1 rounded-md text-[10px] font-mono border transition-colors ${
                  active
                    ? 'bg-emerald-500/20 border-emerald-400/40 text-emerald-200'
                    : 'bg-white/[0.03] border-white/[0.07] text-slate-400 hover:text-slate-200'
                }`}
              >
                {label}
              </button>
            );
          })}
        </div>
      </Section>

      {/* Weight Format */}
      <Section
        title="Weight Format"
        icon={<Cpu className="w-3.5 h-3.5" />}
        badge={filters.format.length}
      >
        <div className="flex flex-wrap gap-1.5">
          {(facets?.formats || []).map((f) => {
            const active = filters.format.includes(f.value);
            return (
              <button
                key={f.value}
                type="button"
                onClick={() => toggleMulti('format', f.value)}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-medium border transition-all ${
                  active
                    ? 'bg-cyan-500/20 border-cyan-400/50 text-cyan-100'
                    : 'bg-white/[0.03] border-white/[0.07] text-slate-300 hover:border-white/20'
                }`}
              >
                <span>{f.value}</span>
                <span className="font-mono text-[10px] text-slate-500">{f.count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
      </Section>

      {/* Labs & Quantizers */}
      <Section
        title="AI Labs & Quantizers"
        icon={<Sparkles className="w-3.5 h-3.5" />}
        badge={filters.lab_tier.length + filters.lab_group.length}
      >
        <div className="grid grid-cols-3 gap-1 mb-2">
          {[
            { id: 'official', label: 'Official' },
            { id: 'quantizer', label: 'Quantizers' },
            { id: 'community', label: 'Community' },
          ].map((t) => {
            const active = filters.lab_tier.includes(t.id);
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => toggleMulti('lab_tier', t.id)}
                className={`py-1 rounded-md text-[10px] font-semibold border transition-all ${
                  active
                    ? 'bg-cyan-500/20 border-cyan-400/45 text-cyan-200'
                    : 'bg-white/[0.03] border-white/[0.07] text-slate-400 hover:text-slate-200'
                }`}
              >
                {t.label}
              </button>
            );
          })}
        </div>

        <div className="relative mb-2">
          <Search className="w-3 h-3 text-slate-500 absolute left-2.5 top-2" />
          <input
            type="text"
            value={labSearch}
            onChange={(e) => setLabSearch(e.target.value)}
            placeholder="Filter labs (Google, Qwen, unsloth...)"
            className="w-full bg-white/[0.04] border border-white/[0.08] rounded-lg pl-7 pr-2.5 py-1 text-[11px] text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
          />
        </div>

        <div className="max-h-48 overflow-y-auto pr-1 space-y-1">
          {officialLabs.length > 0 && (
            <div className="text-[10px] font-semibold uppercase tracking-wider text-cyan-400/70 pt-1">
              Official Labs
            </div>
          )}
          {officialLabs.map((l) => {
            const active = filters.lab_group.includes(l.value);
            return (
              <button
                key={`off-${l.value}`}
                type="button"
                onClick={() => toggleMulti('lab_group', l.value)}
                className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-[11px] transition-colors ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-100 font-semibold'
                    : 'text-slate-300 hover:bg-white/[0.04]'
                }`}
              >
                <span className="truncate">{l.value}</span>
                <span className="font-mono text-[10px] text-slate-500 ml-2">{l.count.toLocaleString()}</span>
              </button>
            );
          })}

          {quantizerLabs.length > 0 && (
            <div className="text-[10px] font-semibold uppercase tracking-wider text-indigo-400/70 pt-2">
              Top Quantizers
            </div>
          )}
          {quantizerLabs.map((l) => {
            const active = filters.lab_group.includes(l.value);
            return (
              <button
                key={`q-${l.value}`}
                type="button"
                onClick={() => toggleMulti('lab_group', l.value)}
                className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-[11px] transition-colors ${
                  active
                    ? 'bg-indigo-500/20 text-indigo-100 font-semibold'
                    : 'text-slate-300 hover:bg-white/[0.04]'
                }`}
              >
                <span className="truncate">{l.value}</span>
                <span className="font-mono text-[10px] text-slate-500 ml-2">{l.count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
      </Section>

      {/* Model Family */}
      <Section
        title="Model Family"
        icon={<Server className="w-3.5 h-3.5" />}
        badge={filters.family.length}
      >
        <div className="max-h-48 overflow-y-auto pr-1 space-y-0.5">
          {(facets?.families || []).map((fam) => {
            const active = filters.family.includes(fam.value);
            return (
              <button
                key={fam.value}
                type="button"
                onClick={() => toggleMulti('family', fam.value)}
                className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-[11px] transition-colors ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-100 font-semibold'
                    : 'text-slate-300 hover:bg-white/[0.04]'
                }`}
              >
                <span className="truncate">{fam.value}</span>
                <span className="font-mono text-[10px] text-slate-500">{fam.count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
      </Section>

      {/* Parameter Size */}
      <Section
        title="Parameter Scale"
        icon={<HardDrive className="w-3.5 h-3.5" />}
        badge={filters.size_bucket.length}
        defaultOpen={false}
      >
        <div className="space-y-1">
          {SIZE_ORDER.map((bucket) => {
            const count = sizeMap.get(bucket) || 0;
            const active = filters.size_bucket.includes(bucket);
            return (
              <button
                key={bucket}
                type="button"
                onClick={() => toggleMulti('size_bucket', bucket)}
                className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-[11px] transition-colors ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-100 font-semibold'
                    : 'text-slate-300 hover:bg-white/[0.04]'
                }`}
              >
                <span>{SIZE_LABELS[bucket]}</span>
                <span className="font-mono text-[10px] text-slate-500">{count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
      </Section>

      {/* Task Category */}
      <Section
        title="Modality & Task"
        icon={<Sparkles className="w-3.5 h-3.5" />}
        badge={filters.category.length}
        defaultOpen={false}
      >
        <div className="space-y-0.5">
          {(facets?.categories || []).map((c) => {
            const active = filters.category.includes(c.value);
            return (
              <button
                key={c.value}
                type="button"
                onClick={() => toggleMulti('category', c.value)}
                className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-[11px] transition-colors ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-100 font-semibold'
                    : 'text-slate-300 hover:bg-white/[0.04]'
                }`}
              >
                <span>{c.value}</span>
                <span className="font-mono text-[10px] text-slate-500">{c.count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
      </Section>

      {/* Shard Dates */}
      <Section
        title="Magnet Shards"
        icon={<Server className="w-3.5 h-3.5" />}
        badge={filters.shard.length}
        defaultOpen={false}
      >
        <div className="space-y-1">
          {(facets?.shards || []).map((s) => {
            const active = filters.shard.includes(s.value);
            return (
              <button
                key={s.value}
                type="button"
                onClick={() => toggleMulti('shard', s.value)}
                className={`w-full flex items-center justify-between px-2 py-1 rounded-md text-[11px] font-mono transition-colors ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-100 font-semibold'
                    : 'text-slate-300 hover:bg-white/[0.04]'
                }`}
              >
                <span>{s.value}.txt</span>
                <span className="text-[10px] text-slate-500">{s.count.toLocaleString()}</span>
              </button>
            );
          })}
        </div>
      </Section>
    </aside>
  );
}
