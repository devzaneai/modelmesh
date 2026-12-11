import React from 'react';
import {
  ArrowRight,
  Cpu,
  Globe,
  HardDrive,
  Layers,
  Magnet,
  PlayCircle,
  ShieldCheck,
  Sparkles,
  Zap,
} from 'lucide-react';

interface Props {
  onGoCatalog: () => void;
  onGoTransmission: () => void;
  onGoRunner: () => void;
}

export function GuideView({ onGoCatalog, onGoTransmission, onGoRunner }: Props) {
  return (
    <div className="max-w-5xl mx-auto space-y-6">
      {/* Hero Banner */}
      <div className="glass-panel rounded-3xl p-7 bg-gradient-to-br from-cyan-500/12 via-[#0c1220] to-violet-500/12 border border-cyan-400/25 space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-cyan-500/15 border border-cyan-400/30 text-cyan-300 text-xs font-semibold">
          <Magnet className="w-3.5 h-3.5" />
          Zero-Jargon Interactive Guide
        </div>
        <h1 className="text-2xl md:text-3xl font-extrabold text-white tracking-tight">
          How ModelMesh, Transmission &amp; P2P AI Shards Work Together
        </h1>
        <p className="text-sm text-slate-300 max-w-3xl leading-relaxed">
          You don&apos;t need to be a BitTorrent expert to run cutting-edge open-weights AI models. Here&apos;s
          everything happening behind the scenes inside open-weights magnet shards — and how{' '}
          <strong className="text-white">ModelMesh</strong> automates the entire download → seed → run pipeline on
          macOS, Linux, and Windows.
        </p>
      </div>

      {/* Step-by-Step Workflow Cards */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="glass-card rounded-2xl p-5 space-y-2.5">
          <div className="w-9 h-9 rounded-xl bg-cyan-500/15 border border-cyan-400/30 flex items-center justify-center text-cyan-300 font-mono font-bold">
            01
          </div>
          <h3 className="text-base font-bold text-white">The Shards Are a Tiny Map</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            Your <code className="text-slate-200">shards/2026-*.txt</code> files (just ~54 MB total!) don&apos;t hold
            the AI weights themselves — they hold <strong className="text-slate-200">139,000+ magnet links</strong>.
            Each magnet link is a verified cryptographic fingerprint pointing to a complete Hugging Face model repo.
          </p>
          <button
            type="button"
            onClick={onGoCatalog}
            className="inline-flex items-center gap-1 text-xs font-semibold text-cyan-300 hover:text-cyan-200 pt-1"
          >
            Browse Catalog <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-2.5">
          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 border border-emerald-400/30 flex items-center justify-center text-emerald-300 font-mono font-bold">
            02
          </div>
          <h3 className="text-base font-bold text-white">Transmission Downloads &amp; Seeds</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            When you click <strong className="text-white">Download &amp; Setup</strong>, we send that magnet to
            Transmission. Transmission pulls pieces simultaneously from <strong className="text-slate-200">peers</strong>{' '}
            AND the built-in <strong className="text-emerald-300">HTTP WebSeed</strong>, verifies every byte with
            SHA-1/SHA-256, and keeps seeding back to the community.
          </p>
          <button
            type="button"
            onClick={onGoTransmission}
            className="inline-flex items-center gap-1 text-xs font-semibold text-emerald-300 hover:text-emerald-200 pt-1"
          >
            Open Transmission Queue <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="glass-card rounded-2xl p-5 space-y-2.5">
          <div className="w-9 h-9 rounded-xl bg-violet-500/15 border border-violet-400/30 flex items-center justify-center text-violet-300 font-mono font-bold">
            03
          </div>
          <h3 className="text-base font-bold text-white">Auto-Setup Without Breaking Seeding</h3>
          <p className="text-xs text-slate-400 leading-relaxed">
            The golden rule of seeding: <strong className="text-white">never move or rename files</strong> inside
            Transmission&apos;s folder. Our Auto-Setup Engine reads the completed weights{' '}
            <strong className="text-violet-300">in-place</strong> and launches <code className="text-slate-200">llama-server</code>{' '}
            or <code className="text-slate-200">mlx-lm</code> directly, so you can chat with a model while seeding it!
          </p>
          <button
            type="button"
            onClick={onGoRunner}
            className="inline-flex items-center gap-1 text-xs font-semibold text-violet-300 hover:text-violet-200 pt-1"
          >
            Open Local Runner &amp; Chat <ArrowRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Anatomy of a Pirate-Face Magnet Link */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-cyan-400" />
          Anatomy of a Pirate-Face Magnet Link
        </h2>
        <div className="p-3.5 rounded-xl bg-black/50 border border-white/[0.08] font-mono text-[11px] leading-relaxed break-all">
          <span className="text-slate-500">magnet:?</span>
          <span className="text-cyan-300 bg-cyan-500/10 px-1 rounded">xt=urn:btih:0008a344...</span>
          <span className="text-slate-500">&amp;</span>
          <span className="text-violet-300 bg-violet-500/10 px-1 rounded">xt=urn:btmh:12201c5d...</span>
          <span className="text-slate-500">&amp;</span>
          <span className="text-amber-300 bg-amber-500/10 px-1 rounded">tr=udp://tracker.pirateface.co:6969</span>
          <span className="text-slate-500">&amp;</span>
          <span className="text-emerald-300 bg-emerald-500/10 px-1 rounded">
            ws=https://pirateface.co/api/ws/nvidia/NVIDIA-Nemotron-3.5.../4172ee.../
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
          <div className="p-3.5 rounded-xl bg-white/[0.025] border border-cyan-500/20">
            <div className="font-mono font-bold text-cyan-300 mb-1">xt=urn:btih:... (InfoHash v1)</div>
            <p className="text-slate-400">
              The unique 40-character SHA-1 fingerprint of the torrent. Transmission uses this to verify every piece and
              avoid corrupted weights.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-white/[0.025] border border-violet-500/20">
            <div className="font-mono font-bold text-violet-300 mb-1">xt=urn:btmh:1220... (BitTorrent v2)</div>
            <p className="text-slate-400">
              Modern SHA-256 Merkle-tree hash per file! Allows downloading individual quant files cleanly without
              cross-file piece bleed.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-white/[0.025] border border-amber-500/20">
            <div className="font-mono font-bold text-amber-300 mb-1">tr=... (Tracker)</div>
            <p className="text-slate-400">
              The coordinator server that introduces your Transmission client to other people seeding the same model so
              you can share bandwidth.
            </p>
          </div>
          <div className="p-3.5 rounded-xl bg-white/[0.025] border border-emerald-500/20">
            <div className="font-mono font-bold text-emerald-300 mb-1">ws=... (BEP-19 WebSeed)</div>
            <p className="text-slate-400">
              Secret weapon! Even if zero peers are online for a niche model, Transmission automatically downloads from
              this high-speed HTTPS mirror while turning you into a seeder!
            </p>
          </div>
        </div>
      </div>

      {/* Picking the Right Model Format for Your Apple M5 Max */}
      <div className="glass-panel rounded-2xl p-6 space-y-4">
        <h2 className="text-base font-bold text-white flex items-center gap-2">
          <Cpu className="w-4 h-4 text-emerald-400" />
          Which Formats Should You Pick for Your Machine (macOS / Linux / Windows)?
        </h2>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
          <div className="p-4 rounded-xl bg-emerald-500/8 border border-emerald-500/25 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-emerald-300 text-sm">GGUF (Best Universal Choice)</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-emerald-500/20 text-emerald-200">
                1-Click Ready Now
              </span>
            </div>
            <p className="text-slate-300 leading-relaxed">
              Runs natively on your Mac&apos;s GPU via <code className="text-emerald-200">llama-server</code> (already
              installed!) as well as Linux &amp; Windows. Look for quantizers like{' '}
              <strong>unsloth</strong>, <strong>bartowski</strong>, <strong>lmstudio-community</strong>, and{' '}
              <strong>mradermacher</strong>.
            </p>
            <p className="text-slate-400">
              <strong>Pro Tip:</strong> Multi-quant GGUF torrents often contain 15+ quant files (100+ GB total). Check{' '}
              <em>&ldquo;Add paused&rdquo;</em> or open the <strong>Files &amp; Quant Picker</strong> in Transmission
              Queue and click <strong>Smart-Pick Recommended Quant Only</strong> to grab just{' '}
              <code className="text-white">Q4_K_M</code> or <code className="text-white">Q8_0</code>!
            </p>
          </div>

          <div className="p-4 rounded-xl bg-violet-500/8 border border-violet-500/25 space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="font-bold text-violet-300 text-sm">MLX (Fastest on Apple Silicon)</span>
              <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-violet-500/20 text-violet-200">
                macOS ARM Native
              </span>
            </div>
            <p className="text-slate-300 leading-relaxed">
              Built by Apple specifically for M-series unified memory. Look for{' '}
              <strong>mlx-community</strong> models (<code className="text-violet-200">4bit</code> or{' '}
              <code className="text-violet-200">8bit</code>). Click <strong>Install</strong> on the MLX card in the
              Local Runner tab once and they launch with 1 click!
            </p>
          </div>

          <div className="p-4 rounded-xl bg-sky-500/8 border border-sky-500/25 space-y-1.5">
            <div className="font-bold text-sky-300 text-sm">Safetensors / Hugging Face</div>
            <p className="text-slate-300 leading-relaxed">
              Full-precision (BF16/FP16) original lab releases from Google, Qwen, Meta, DeepSeek, etc. Great for
              archiving, seeding, fine-tuning, or converting to MLX/GGUF. On 128 GB RAM, up to ~40B models fit even in
              unquantized BF16!
            </p>
          </div>

          <div className="p-4 rounded-xl bg-amber-500/8 border border-amber-500/25 space-y-1.5">
            <div className="font-bold text-amber-300 text-sm">AWQ / GPTQ / FP8 / NVFP4 / EXL2</div>
            <p className="text-slate-300 leading-relaxed">
              Designed for <strong>Linux / Windows NVIDIA CUDA GPUs</strong> (vLLM, SGLang, ExLlamaV2). Our OS
              Compatibility filter automatically flags these so you don&apos;t accidentally download a CUDA-only quant
              for macOS — and the Model Drawer automatically shows you GGUF/MLX equivalents when available!
            </p>
          </div>
        </div>
      </div>

      {/* Quick Cheat Sheet */}
      <div className="glass-panel rounded-2xl p-5 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-3">
          <div className="p-2.5 rounded-xl bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
            <ShieldCheck className="w-5 h-5" />
          </div>
          <div>
            <div className="text-sm font-bold text-white">With 128 GB Unified Memory on M5 Max, What Can You Run?</div>
            <div className="text-xs text-slate-400">
              7B–14B Q8: blazing fast (~10–18 GB) · 27B–35B Q8/Q6: effortless (~25–40 GB) · 70B Q4–Q8: smooth (~45–75
              GB) · 120B–235B MoE Q4: fits comfortably (~70–100 GB)!
            </div>
          </div>
        </div>
        <button
          type="button"
          onClick={onGoCatalog}
          className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 text-white text-xs font-bold shadow-lg shadow-cyan-500/20"
        >
          <Zap className="w-4 h-4" />
          Explore Mac-Ready Models
        </button>
      </div>
    </div>
  );
}
