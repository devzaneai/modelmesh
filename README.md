# ModelMesh

**Open-weights P2P AI model explorer, Transmission seeding manager, and multimodal Local AI Studio — built for macOS, Linux, and Windows.**

ModelMesh indexes 100,000+ open-weights AI model magnets (such as the Pirate-Face weekly magnet shards) into a blazing-fast local SQLite FTS5 catalog, connects directly to **Transmission** so you can download and seed models cleanly without breaking seeding ratios, and ships with a full **Local AI Studio** featuring photo/file uploads, live `tok/s` telemetry, Read/Write workspace tools, and live internet search.

---

## Features

### 1. Instant Catalog & Precision Filters
- **SQLite FTS5 Search (~11 ms across 139,000+ models):** Uses Node.js built-in `node:sqlite` (zero native C++ build dependencies).
- **5-Platform OS Compatibility Matrix:** Filter by **macOS Apple Silicon (Metal / MLX)**, **macOS Intel**, **Linux NVIDIA CUDA**, **Linux CPU**, and **Windows** — with *Native Accelerated* vs *Native + Supported* granularity.
- **Automatic Hardware Detection:** Detects Apple Silicon Unified Memory on macOS and NVIDIA GPU VRAM via `nvidia-smi` on Linux/Windows, calculating memory fit for every model.
- **Rich Facets:** Filter by Official Labs (Google, Qwen, Meta, DeepSeek, Mistral, NVIDIA, OpenAI, AllenAI, IBM Granite, Z.ai, etc.), Top Quantizers (`unsloth`, `bartowski`, `mlx-community`, `mradermacher`, `lmstudio-community`), Model Family, Weight Format (`GGUF`, `MLX`, `Safetensors`, `ONNX`, `FP8`, `NVFP4`, `AWQ`, `GPTQ`, `EXL2`, `CoreML`, `LoRA`), Parameter Scale, MoE, BitTorrent v2, and Shard Date.
- **Exact Disk Sizes & Live Swarm Peers:** Displays exact hard-drive sizes in MB/GB/TB, pre-download file manifests, and real-time BitTorrent tracker seeder/leecher counts.

### 2. Turbo Direct-to-Seed & Transmission Manager
- **Turbo Direct-to-Seed (Fixes 0-Peer Stalls Globally):** When a model has `0` P2P seeders online (or Transmission's webseed stalls), ModelMesh streams the weights directly from the high-speed CDN with automatic resume, generates exact BitTorrent v2 `.pad/*` alignment files locally, and hands the completed folder straight to Transmission to **hash-verify to 100% Seeding** — turning you into the first verified seeder for the network! Works even if Transmission isn't installed yet.
- **Full `.torrent` + Interactive Multi-Quant File Picker:** Multi-quant GGUF repositories can exceed 400 GB–1.7 TB total. Expand any torrent in the **Transmission** tab and click **Smart-Pick Recommended Quant Only** (`Q4_K_M` / `Q8_0` + `mmproj`) to download just the quantization you want.
- **Seeding-Safe In-Place Execution:** ModelMesh never moves or renames files inside Transmission's download directory.

### 3. Local AI Studio & Multimodal Runner
- **1-Click Launch (`llama-server` & Apple `mlx-lm`):** Auto-discovers downloaded models (including split GGUF shards and `mmproj` vision projectors) and runs them with Metal / CUDA / Vulkan GPU offloading (`-ngl 99 -fa on --jinja --metrics`).
- **Photo & File Uploads:** Drag-and-drop, upload, or paste (`⌘V`/`Ctrl+V`) images for multimodal/MoE vision models and attach code, Markdown, JSON, CSV, or documents.
- **Live Streaming & Per-Exchange `tok/s`:** Real-time token streaming, collapsible `<think>` reasoning panels, and exact hardware timings (`tok/s`, prompt `tok/s`, TTFT, session average).
- **Read/Write Workspace Tools:** Equips every local model with safe, path-jailed filesystem tools (`list_directory`, `read_file`, `write_file`, `append_file`, `edit_file`, `search_files`, `delete_file`) plus a live Workspace File Explorer & inline editor.
- **Live Web Access (Zero API Keys):** Built-in `web_search`, `web_news`, and `fetch_webpage` tools with an independent **Web Access: ON/OFF** toggle so local models can research live news, docs, and current events.

---

## Requirements

- **Node.js v22.5+ or v24+** (uses built-in `node:sqlite`)
- **Transmission** (for P2P downloading & seeding):
  - **macOS:** [Transmission.app](https://transmissionbt.com/) (`brew install --cask transmission`)
  - **Linux:** `transmission-daemon`, `transmission-gtk`, or `transmission-qt`
  - **Windows:** [Transmission Qt for Windows](https://transmissionbt.com/download)
- **Local Inference Runtime** (for running models locally):
  - **macOS:** `brew install llama.cpp` (optional: `uv` for 1-click Apple `mlx-lm` install)
  - **Linux / Windows:** [llama.cpp releases](https://github.com/ggml-org/llama.cpp/releases) (`llama-server` on `PATH`)

---

## Quick Start

### macOS & Linux
```bash
git clone https://github.com/devzaneai/modelmesh.git
cd modelmesh
./start.sh
```
That's it! On first run, **ModelMesh automatically downloads and builds the 139,000+ model shards catalog into `data/shards/`** and opens **http://127.0.0.1:4321** — zero manual folder setup required.

### Windows (PowerShell or Double-Click)
```powershell
git clone https://github.com/devzaneai/modelmesh.git
cd modelmesh
.\start.ps1
```
*(Or double-click `start.bat`.)*

### Native macOS Desktop App (`ModelMesh.app` & `.dmg`)
Build a lightweight (~40 MB RAM) native Apple Silicon / Intel Swift + AppKit + `WKWebView` macOS app with a custom retina icon and automatic backend lifecycle management:

```bash
# Build ModelMesh.app
npm run build:mac
ditto "macos/build/ModelMesh.app" "/Applications/ModelMesh.app"

# Or build a drag-to-Applications .dmg installer
npm run build:dmg
```

---

## Connecting Transmission RPC

ModelMesh communicates with Transmission's local JSON-RPC endpoint (`http://127.0.0.1:9091/transmission/rpc`, localhost-only):

- **macOS:** Open the **Transmission** tab and click **Enable Transmission RPC Now**, or enable **Transmission → Settings (`⌘ ,`) → Remote → Enable remote access**.
- **Linux:** Enable Remote Access in Transmission GTK/Qt preferences, or set `"rpc-enabled": true` in `~/.config/transmission-daemon/settings.json`.
- **Windows:** Open **Transmission Qt → Edit → Preferences → Remote → Allow remote access** (port `9091`, whitelist `127.0.0.1`).

---

## Configuration

All paths work out-of-the-box and can be overridden via environment variables (see `.env.example`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `4321` | Local HTTP server port |
| `SHARDS_DIR` | Auto-detected (configurable in UI) | Folder containing `YYYY-MM-DD.txt` magnet shards |
| `AI_MODELS_DIR` | `~/Dev/AI_Models` (if present) or `~/AI_Models` | Root directory scanned for local models |
| `LIBRARY_DIR` | `<AI_MODELS_DIR>/Library` | Per-model Transmission download & seeding folders |
| `TRANSMISSION_RPC_URL` | `http://127.0.0.1:9091/transmission/rpc` | Transmission JSON-RPC endpoint |

---

## Architecture

```
modelmesh/
├── server/
│   ├── index.ts            # Express 5 API, static serving, 5s auto-setup watcher
│   ├── db.ts               # node:sqlite schema, FTS5 search, faceted queries
│   ├── indexer.ts          # Streaming magnet shard & removed-list parser
│   ├── classifier.ts       # Lab, family, format, quant, RAM & 5-OS classifier
│   ├── enrichment.ts       # Batch tracker bencode scraper, disk sizes, .torrent fetcher
│   ├── transmission.ts     # Cross-platform Transmission RPC client & quant picker
│   ├── runner.ts           # Local model scanner (split GGUF/mmproj/MLX) & server runner
│   ├── workspace-tools.ts  # Path-jailed Read/Write filesystem tools for local models
│   ├── web-tools.ts        # Zero-key live web_search, web_news & fetch_webpage tools
│   ├── chat-stream.ts      # SSE streaming chat + multi-round tool loop + tok/s timings
│   └── hardware.ts         # Cross-platform Apple Silicon / NVIDIA VRAM / CPU detector
├── client/                 # React 19 + TypeScript + Tailwind CSS v4 + Vite
├── macos/                  # Native Swift 6 macOS .app & .dmg builder
├── start.sh                # macOS / Linux launcher
├── start.ps1 / start.bat   # Windows launchers
└── .github/workflows/      # Cross-platform CI (Linux, macOS, Windows)
```

---

## License

[MIT](./LICENSE) — built to help grow a faster, open, community-seeded peer-to-peer network for open-weights AI.
