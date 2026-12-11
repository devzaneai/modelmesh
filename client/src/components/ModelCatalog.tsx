import React from 'react';
import {
  ArrowDownToLine,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  LayoutGrid,
  List,
  Loader2,
  Radio,
  Search,
  Sparkles,
  X,
  Zap,
} from 'lucide-react';
import { formatParams } from '../api';
import type { CatalogFilters, ModelItem } from '../types';
import { CompactOsBar, DiskSizeBadge, FormatBadge, HardwareFitBadge, LabTierBadge, LivePeersBadge } from './badges';

interface Props {
  items: ModelItem[];
  total: number;
  page: number;
  totalPages: number;
  loading: boolean;
  enriching: boolean;
  filters: CatalogFilters;
  viewMode: 'grid' | 'table';
  systemRamGb: number;
  recommendedMaxGb: number;
  recommendedOs: string;
  activeTorrentsByHash: Record<string, { percentDone: number; statusLabel: string }>;
  downloadingBtih: string | null;
  onFilterChange: (patch: Partial<CatalogFilters>) => void;
  onResetFilters: () => void;
  onViewModeChange: (mode: 'grid' | 'table') => void;
  onSelectModel: (model: ModelItem) => void;
  onQuickDownload: (model: ModelItem) => void;
  onRefreshPeers: () => void;
}

export function ModelCatalog({
  items,
  total,
  page,
  totalPages,
  loading,
  enriching,
  filters,
  viewMode,
  systemRamGb,
  recommendedMaxGb,
  recommendedOs,
  activeTorrentsByHash,
  downloadingBtih,
  onFilterChange,
  onResetFilters,
  onViewModeChange,
  onSelectModel,
  onQuickDownload,
  onRefreshPeers,
}: Props) {
  const isMacArm = recommendedOs === 'macos_arm';
  const presets = [
    {
      label: isMacArm ? 'Ready for My Mac' : 'Ready for My Machine',
      icon: '⚡',
      active: filters.os === recommendedOs && Boolean(filters.max_ram_gb),
      apply: () =>
        onFilterChange({
          os: recommendedOs,
          os_level: 'native',
          auto_runnable: isMacArm,
          max_ram_gb: recommendedMaxGb,
          sort: 'mac_ready',
          page: 1,
        }),
    },
    {
      label: 'Official Labs',
      icon: '🏛️',
      active: filters.lab_tier.includes('official') && filters.lab_tier.length === 1,
      apply: () =>
        onFilterChange({
          lab_tier: ['official'],
          page: 1,
        }),
    },
    {
      label: 'GGUF (llama.cpp)',
      icon: '🦙',
      active: filters.format.includes('GGUF') && filters.format.length === 1,
      apply: () => onFilterChange({ format: ['GGUF'], page: 1 }),
    },
    {
      label: 'Apple MLX Native',
      icon: '🍎',
      active: filters.format.includes('MLX') && filters.format.length === 1,
      apply: () => onFilterChange({ format: ['MLX'], page: 1 }),
    },
    {
      label: 'Reasoning',
      icon: '🧠',
      active: filters.category.includes('Reasoning'),
      apply: () => onFilterChange({ category: ['Reasoning'], page: 1 }),
    },
    {
      label: 'Coding',
      icon: '💻',
      active: filters.category.includes('Coding'),
      apply: () => onFilterChange({ category: ['Coding'], page: 1 }),
    },
    {
      label: 'Vision & VLM',
      icon: '👁️',
      active: filters.category.includes('Vision & Multimodal'),
      apply: () => onFilterChange({ category: ['Vision & Multimodal'], page: 1 }),
    },
    {
      label: 'Audio & Speech',
      icon: '🎙️',
      active: filters.category.includes('Audio & Speech'),
      apply: () => onFilterChange({ category: ['Audio & Speech'], page: 1 }),
    },
    {
      label: 'Image & Video Gen',
      icon: '🎨',
      active: filters.category.includes('Image & Video Gen'),
      apply: () => onFilterChange({ category: ['Image & Video Gen'], page: 1 }),
    },
  ];

  // Build active filter pills
  const activeChips: Array<{ label: string; remove: () => void }> = [];
  if (filters.os) {
    activeChips.push({
      label: `OS: ${filters.os.replace('_', ' ')} (${filters.os_level})`,
      remove: () => onFilterChange({ os: '', page: 1 }),
    });
  }
  if (filters.max_ram_gb) {
    activeChips.push({
      label: `RAM ≤ ${filters.max_ram_gb} GB`,
      remove: () => onFilterChange({ max_ram_gb: null, page: 1 }),
    });
  }
  if (filters.auto_runnable) {
    activeChips.push({
      label: '1-Click Auto-Setup',
      remove: () => onFilterChange({ auto_runnable: false, page: 1 }),
    });
  }
  if (filters.is_moe) {
    activeChips.push({ label: 'MoE Architecture', remove: () => onFilterChange({ is_moe: false, page: 1 }) });
  }
  if (filters.is_btv2) {
    activeChips.push({ label: 'BitTorrent v2', remove: () => onFilterChange({ is_btv2: false, page: 1 }) });
  }
  if (filters.min_seeders && filters.min_seeders > 0) {
    activeChips.push({
      label: `Seeders ≥ ${filters.min_seeders}`,
      remove: () => onFilterChange({ min_seeders: null, page: 1 }),
    });
  }
  for (const v of filters.lab_tier) {
    activeChips.push({
      label: `Tier: ${v}`,
      remove: () => onFilterChange({ lab_tier: filters.lab_tier.filter((x) => x !== v), page: 1 }),
    });
  }
  for (const v of filters.lab_group) {
    activeChips.push({
      label: `Lab: ${v}`,
      remove: () => onFilterChange({ lab_group: filters.lab_group.filter((x) => x !== v), page: 1 }),
    });
  }
  for (const v of filters.family) {
    activeChips.push({
      label: `Family: ${v}`,
      remove: () => onFilterChange({ family: filters.family.filter((x) => x !== v), page: 1 }),
    });
  }
  for (const v of filters.format) {
    activeChips.push({
      label: `Format: ${v}`,
      remove: () => onFilterChange({ format: filters.format.filter((x) => x !== v), page: 1 }),
    });
  }
  for (const v of filters.category) {
    activeChips.push({
      label: `Task: ${v}`,
      remove: () => onFilterChange({ category: filters.category.filter((x) => x !== v), page: 1 }),
    });
  }
  for (const v of filters.size_bucket) {
    activeChips.push({
      label: `Size: ${v}`,
      remove: () => onFilterChange({ size_bucket: filters.size_bucket.filter((x) => x !== v), page: 1 }),
    });
  }
  for (const v of filters.shard) {
    activeChips.push({
      label: `Shard: ${v}`,
      remove: () => onFilterChange({ shard: filters.shard.filter((x) => x !== v), page: 1 }),
    });
  }

  return (
    <div className="flex-1 min-w-0 space-y-4">
      {/* Search + Sort + View Controls */}
      <div className="glass-panel rounded-2xl p-4 space-y-3">
        <div className="flex flex-col md:flex-row gap-3">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-cyan-400/80 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={filters.q}
              onChange={(e) => onFilterChange({ q: e.target.value, page: 1 })}
              placeholder="Search 139,000+ models by name, lab, family, quant (e.g. Qwen3.5 GGUF, Gemma 4, DeepSeek, unsloth, whisper)..."
              className="w-full bg-[#090d16] border border-white/10 rounded-xl pl-10 pr-9 py-2.5 text-sm text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60 focus:ring-2 focus:ring-cyan-500/15 transition-all"
            />
            {filters.q && (
              <button
                type="button"
                onClick={() => onFilterChange({ q: '', page: 1 })}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>

          <div className="flex items-center gap-2">
            <select
              value={filters.sort}
              onChange={(e) => onFilterChange({ sort: e.target.value, page: 1 })}
              className="bg-[#090d16] border border-white/10 rounded-xl px-3 py-2.5 text-xs font-medium text-slate-200 focus:outline-none focus:border-cyan-400/60"
            >
              <option value="featured">Sort: Frontier & Best Match</option>
              <option value="mac_ready">Sort: Ready for My Mac</option>
              <option value="seeders_desc">Sort: Most Live Seeders</option>
              <option value="disk_asc">Sort: Smallest Disk Size</option>
              <option value="disk_desc">Sort: Largest Disk Size</option>
              <option value="newest">Sort: Newest Shard First</option>
              <option value="params_desc">Sort: Largest Parameters</option>
              <option value="params_asc">Sort: Smallest Parameters</option>
              <option value="ram_asc">Sort: Lowest Memory</option>
              <option value="name_asc">Sort: Name A → Z</option>
            </select>

            <button
              type="button"
              onClick={onRefreshPeers}
              disabled={enriching}
              title="Scrape live tracker peer/seeder counts & disk sizes for visible models"
              className="inline-flex items-center gap-1.5 px-3 py-2.5 rounded-xl bg-[#090d16] hover:bg-white/[0.06] border border-white/10 text-xs font-medium text-emerald-300 disabled:opacity-50"
            >
              <Radio className={`w-3.5 h-3.5 ${enriching ? 'animate-pulse text-cyan-400' : ''}`} />
              <span className="hidden sm:inline">{enriching ? 'Checking...' : 'Live Peers'}</span>
            </button>

            <div className="flex bg-[#090d16] border border-white/10 rounded-xl p-1">
              <button
                type="button"
                onClick={() => onViewModeChange('grid')}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'grid' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
                }`}
                title="Grid View"
              >
                <LayoutGrid className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => onViewModeChange('table')}
                className={`p-1.5 rounded-lg transition-colors ${
                  viewMode === 'table' ? 'bg-cyan-500/20 text-cyan-300' : 'text-slate-400 hover:text-white'
                }`}
                title="Table View"
              >
                <List className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>

        {/* One-Click Smart Presets */}
        <div className="flex flex-wrap items-center gap-1.5">
          {presets.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={p.apply}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full text-[11px] font-medium border transition-all ${
                p.active
                  ? 'bg-gradient-to-r from-cyan-500/25 to-indigo-500/25 border-cyan-400/50 text-white shadow-[0_0_16px_-4px_rgba(34,211,238,0.4)]'
                  : 'bg-white/[0.03] border-white/[0.08] text-slate-300 hover:border-cyan-400/35 hover:text-white'
              }`}
            >
              <span>{p.icon}</span>
              {p.label}
            </button>
          ))}
        </div>

        {/* Active Filter Chips + Result Count */}
        <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-white/[0.06]">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="text-xs text-slate-400 mr-1">
              Showing{' '}
              <strong className="text-white font-mono">{total.toLocaleString()}</strong> matching models
            </span>
            {activeChips.map((chip) => (
              <span
                key={chip.label}
                className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] bg-cyan-500/15 text-cyan-200 border border-cyan-400/30"
              >
                {chip.label}
                <button type="button" onClick={chip.remove} className="hover:text-white">
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
            {activeChips.length > 0 && (
              <button
                type="button"
                onClick={onResetFilters}
                className="text-[11px] text-slate-400 hover:text-cyan-300 underline ml-1"
              >
                Clear all
              </button>
            )}
          </div>
          {loading && (
            <span className="inline-flex items-center gap-1.5 text-xs text-cyan-300">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              Querying FTS5 index...
            </span>
          )}
        </div>
      </div>

      {/* Results Area */}
      {items.length === 0 && !loading ? (
        <div className="glass-panel rounded-2xl p-12 text-center space-y-3">
          <Sparkles className="w-10 h-10 text-slate-500 mx-auto" />
          <h3 className="text-lg font-semibold text-white">No models match those filters</h3>
          <p className="text-sm text-slate-400 max-w-md mx-auto">
            Try relaxing your OS compatibility, memory budget, or clearing a few lab/format filters.
          </p>
          <button
            type="button"
            onClick={onResetFilters}
            className="px-4 py-2 rounded-xl bg-cyan-500/20 text-cyan-200 border border-cyan-400/40 text-xs font-semibold hover:bg-cyan-500/30 transition-colors"
          >
            Reset All Filters
          </button>
        </div>
      ) : viewMode === 'grid' ? (
        <div className="grid grid-cols-1 md:grid-cols-2 2xl:grid-cols-3 gap-3.5">
          {items.map((m) => {
            const activeT = activeTorrentsByHash[m.btih.toLowerCase()];
            const isBusy = downloadingBtih === m.btih;
            return (
              <div
                key={m.btih}
                className="glass-card rounded-2xl p-4 flex flex-col justify-between gap-3 cursor-pointer group"
                onClick={() => onSelectModel(m)}
              >
                <div className="space-y-2.5">
                  <div className="flex items-start justify-between gap-2">
                    <LabTierBadge tier={m.lab_tier} labGroup={m.lab_group} />
                    <div className="flex items-center gap-1.5 shrink-0">
                      {m.auto_runnable === 1 && (
                        <span
                          title="1-Click Auto-Setup Ready on Apple Silicon"
                          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md text-[10px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/30"
                        >
                          <Zap className="w-2.5 h-2.5" />
                          Auto-Run
                        </span>
                      )}
                      <span className="text-[10px] font-mono text-slate-500">{m.shard}</span>
                    </div>
                  </div>

                  <div>
                    <div className="text-[11px] font-mono text-slate-400 truncate">{m.org}</div>
                    <h3 className="text-sm font-bold text-white group-hover:text-cyan-200 transition-colors break-words leading-snug">
                      {m.repo}
                    </h3>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <FormatBadge format={m.format} quant={m.quant} />
                    <span className="px-2 py-0.5 rounded-md text-[10px] font-medium bg-white/[0.04] text-slate-300 border border-white/[0.07]">
                      {m.family}
                    </span>
                    <span className="px-2 py-0.5 rounded-md text-[10px] text-slate-400 bg-white/[0.02] border border-white/[0.06]">
                      {m.category}
                    </span>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5 pt-1 text-xs">
                    <div className="bg-white/[0.025] rounded-lg px-2 py-1.5 border border-white/[0.05]">
                      <div className="text-[9px] text-slate-500 uppercase">Disk Size</div>
                      <div className="mt-0.5">
                        <DiskSizeBadge
                          diskBytes={m.disk_size_bytes}
                          fileCount={m.file_count}
                          loading={enriching && m.disk_size_bytes === null}
                        />
                      </div>
                    </div>
                    <div className="bg-white/[0.025] rounded-lg px-2 py-1.5 border border-white/[0.05]">
                      <div className="text-[9px] text-slate-500 uppercase">Params</div>
                      <div className="font-mono text-[11px] font-semibold text-slate-100 mt-0.5 truncate">
                        {formatParams(m.params_b, m.active_params_b)}
                        {m.is_moe === 1 && (
                          <span className="ml-1 text-[9px] px-1 rounded bg-violet-500/20 text-violet-300">
                            MoE
                          </span>
                        )}
                      </div>
                    </div>
                    <div className="bg-white/[0.025] rounded-lg px-2 py-1.5 border border-white/[0.05]">
                      <div className="text-[9px] text-slate-500 uppercase">Mac RAM</div>
                      <div className="mt-0.5 truncate">
                        <HardwareFitBadge
                          estRamGb={m.est_ram_gb}
                          totalRamGb={systemRamGb}
                          recommendedMaxGb={recommendedMaxGb}
                          compatMacArm={m.compat_macos_arm}
                        />
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-1.5">
                    <CompactOsBar model={m} />
                    <LivePeersBadge
                      seeders={m.seeders}
                      leechers={m.leechers}
                      hasWebseed={Boolean(m.webseed)}
                      loading={enriching}
                    />
                  </div>
                </div>

                {/* Footer Actions */}
                <div
                  className="pt-2.5 border-t border-white/[0.06] flex items-center justify-between gap-2"
                  onClick={(e) => e.stopPropagation()}
                >
                  {activeT ? (
                    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-300">
                      <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                      {activeT.statusLabel} ({Math.round(activeT.percentDone * 100)}%)
                    </span>
                  ) : (
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => onQuickDownload(m)}
                      className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-semibold bg-gradient-to-r from-cyan-500/25 to-blue-500/25 hover:from-cyan-500/40 hover:to-blue-500/40 text-cyan-100 border border-cyan-400/35 transition-all disabled:opacity-50"
                    >
                      {isBusy ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <ArrowDownToLine className="w-3.5 h-3.5" />
                      )}
                      {m.auto_runnable ? 'Download & Setup' : 'Download Torrent'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onSelectModel(m)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.1] text-slate-300 border border-white/[0.08] transition-colors"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    Inspect
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      ) : (
        <div className="glass-panel rounded-2xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-white/[0.08] text-[10px] uppercase tracking-wider text-slate-400 bg-white/[0.02]">
                  <th className="py-3 px-4">Model / Lab</th>
                  <th className="py-3 px-3">Format & Quant</th>
                  <th className="py-3 px-3">Disk Size</th>
                  <th className="py-3 px-3">Live Peers</th>
                  <th className="py-3 px-3">Params</th>
                  <th className="py-3 px-3">Mac Fit</th>
                  <th className="py-3 px-3">OS Compatibility</th>
                  <th className="py-3 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.05] text-xs">
                {items.map((m) => {
                  const activeT = activeTorrentsByHash[m.btih.toLowerCase()];
                  return (
                    <tr
                      key={m.btih}
                      onClick={() => onSelectModel(m)}
                      className="hover:bg-white/[0.03] cursor-pointer transition-colors"
                    >
                      <td className="py-3 px-4 max-w-xs">
                        <div className="flex items-center gap-1.5 mb-0.5">
                          <LabTierBadge tier={m.lab_tier} labGroup={m.lab_group} />
                          <span className="text-[11px] font-mono text-slate-500 truncate">{m.org}</span>
                        </div>
                        <div className="font-semibold text-white truncate">{m.repo}</div>
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <FormatBadge format={m.format} quant={m.quant} />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <DiskSizeBadge
                          diskBytes={m.disk_size_bytes}
                          fileCount={m.file_count}
                          loading={enriching && m.disk_size_bytes === null}
                        />
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <LivePeersBadge
                          seeders={m.seeders}
                          leechers={m.leechers}
                          hasWebseed={Boolean(m.webseed)}
                          loading={enriching}
                        />
                      </td>
                      <td className="py-3 px-3 font-mono text-slate-200 whitespace-nowrap">
                        {formatParams(m.params_b, m.active_params_b)}
                      </td>
                      <td className="py-3 px-3 whitespace-nowrap">
                        <HardwareFitBadge
                          estRamGb={m.est_ram_gb}
                          totalRamGb={systemRamGb}
                          recommendedMaxGb={recommendedMaxGb}
                          compatMacArm={m.compat_macos_arm}
                        />
                      </td>
                      <td className="py-3 px-3">
                        <CompactOsBar model={m} />
                      </td>
                      <td
                        className="py-3 px-4 text-right whitespace-nowrap"
                        onClick={(e) => e.stopPropagation()}
                      >
                        {activeT ? (
                          <span className="text-emerald-300 font-semibold">
                            {activeT.statusLabel} {Math.round(activeT.percentDone * 100)}%
                          </span>
                        ) : (
                          <button
                            type="button"
                            onClick={() => onQuickDownload(m)}
                            className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-cyan-500/20 hover:bg-cyan-500/35 text-cyan-200 border border-cyan-400/35 font-semibold"
                          >
                            <ArrowDownToLine className="w-3 h-3" />
                            Get
                          </button>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="glass-panel rounded-2xl px-4 py-3 flex items-center justify-between">
          <span className="text-xs text-slate-400 font-mono">
            Page <strong className="text-white">{page.toLocaleString()}</strong> of{' '}
            <strong className="text-white">{totalPages.toLocaleString()}</strong>
          </span>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={page <= 1}
              onClick={() => onFilterChange({ page: Math.max(1, page - 1) })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.09] text-slate-200 border border-white/[0.08] disabled:opacity-35"
            >
              <ChevronLeft className="w-4 h-4" />
              Previous
            </button>
            <button
              type="button"
              disabled={page >= totalPages}
              onClick={() => onFilterChange({ page: Math.min(totalPages, page + 1) })}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl text-xs font-medium bg-white/[0.04] hover:bg-white/[0.09] text-slate-200 border border-white/[0.08] disabled:opacity-35"
            >
              Next
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
