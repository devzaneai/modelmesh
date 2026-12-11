import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bot,
  Brain,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  Cpu,
  Download,
  Eye,
  FileCode2,
  FilePlus2,
  FileText,
  Folder,
  FolderOpen,
  Gauge,
  Globe,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  MessageSquare,
  Paperclip,
  Play,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
  SlidersHorizontal,
  Square,
  Terminal,
  Trash2,
  Upload,
  User,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { api, formatBytes } from '../api';
import type {
  ChatAttachment,
  ChatToolEvent,
  ExchangeMetrics,
  LocalModelEntry,
  RunnerChatMessage,
  RunningModelProcess,
  SystemInfoResponse,
  WorkspaceTreeItem,
} from '../types';
import { FormatBadge } from './badges';

interface Props {
  system: SystemInfoResponse['system'] | null;
}

const TEXT_EXTENSIONS = new Set([
  'txt', 'md', 'markdown', 'json', 'jsonl', 'csv', 'tsv', 'xml', 'yaml', 'yml', 'toml', 'ini', 'env',
  'js', 'mjs', 'cjs', 'jsx', 'ts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'c', 'cc',
  'cpp', 'h', 'hpp', 'cs', 'php', 'sh', 'bash', 'zsh', 'sql', 'html', 'htm', 'css', 'scss', 'log',
  'dockerfile', 'makefile', 'gitignore',
]);

function isTextFile(file: File): boolean {
  if (file.type.startsWith('text/') || file.type === 'application/json' || file.type === 'application/xml') {
    return true;
  }
  const ext = file.name.split('.').pop()?.toLowerCase() || '';
  return TEXT_EXTENSIONS.has(ext);
}

function readFileAsDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsDataURL(file);
  });
}

function readFileAsText(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result || ''));
    r.onerror = () => reject(r.error);
    r.readAsText(file);
  });
}

function buildApiMessageContent(msg: RunnerChatMessage): unknown {
  const images = (msg.attachments || []).filter((a) => a.kind === 'image' && a.dataUrl);
  const files = (msg.attachments || []).filter((a) => a.kind === 'file');

  let textBody = msg.content;
  if (files.length > 0) {
    const fileSections = files.map((f) => {
      const savedNote = f.workspaceRelPath ? ` (saved in workspace at "${f.workspaceRelPath}")` : '';
      if (f.textContent !== undefined) {
        const clipped =
          f.textContent.length > 60_000
            ? `${f.textContent.slice(0, 60_000)}\n... [truncated; read full file from "${f.workspaceRelPath || f.name}"]`
            : f.textContent;
        return `\n\n--- Attached File: ${f.name}${savedNote} ---\n${clipped}\n--- End of ${f.name} ---`;
      }
      return `\n\n[Attached Binary File: ${f.name} (${formatBytes(f.size)})${savedNote}]`;
    });
    textBody = `${textBody}${fileSections.join('')}`.trim();
  }

  if (images.length > 0) {
    const parts: Array<Record<string, unknown>> = [];
    const imgNotes = images
      .filter((i) => i.workspaceRelPath)
      .map((i) => `[Attached Photo: ${i.name}, saved at "${i.workspaceRelPath}"]`)
      .join('\n');
    const combinedText = [textBody, imgNotes].filter(Boolean).join('\n');
    if (combinedText) {
      parts.push({ type: 'text', text: combinedText });
    }
    for (const img of images) {
      parts.push({
        type: 'image_url',
        image_url: { url: img.dataUrl },
      });
    }
    return parts;
  }

  return textBody;
}

export function RunnerView({ system }: Props) {
  // Left sidebar mode: Models vs Workspace File Explorer
  const [leftTab, setLeftTab] = useState<'models' | 'workspace'>('models');
  const [models, setModels] = useState<LocalModelEntry[]>([]);
  const [activeServer, setActiveServer] = useState<RunningModelProcess | null>(null);
  const [mlxInstall, setMlxInstall] = useState<{ running: boolean; logs: string[]; status: string }>({
    running: false,
    logs: [],
    status: 'idle',
  });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Launch & Generation Parameters
  const [ctxSize, setCtxSize] = useState(16384);
  const [temperature, setTemperature] = useState(0.7);
  const [topP, setTopP] = useState(0.95);
  const [maxTokens, setMaxTokens] = useState(2048);
  const [systemPrompt, setSystemPrompt] = useState('');
  const [enableTools, setEnableTools] = useState(true);
  const [enableWeb, setEnableWeb] = useState(true);
  const [showSettings, setShowSettings] = useState(false);
  const [showLogs, setShowLogs] = useState(false);
  const [copiedCurl, setCopiedCurl] = useState(false);

  // Workspace Read/Write Explorer state
  const [workspaceDir, setWorkspaceDir] = useState('');
  const [workspaceInput, setWorkspaceInput] = useState('');
  const [workspaceFiles, setWorkspaceFiles] = useState<WorkspaceTreeItem[]>([]);
  const [editingFile, setEditingFile] = useState<{ path: string; content: string; isNew?: boolean } | null>(null);
  const [savingFile, setSavingFile] = useState(false);

  // Multimodal Streaming Chat Workbench state
  const [messages, setMessages] = useState<RunnerChatMessage[]>([]);
  const [prompt, setPrompt] = useState('');
  const [attachments, setAttachments] = useState<ChatAttachment[]>([]);
  const [streaming, setStreaming] = useState(false);
  const [dragActive, setDragActive] = useState(false);
  const [lightboxUrl, setLightboxUrl] = useState<string | null>(null);
  const [expandedReasoning, setExpandedReasoning] = useState<Record<string, boolean>>({});
  const [expandedTools, setExpandedTools] = useState<Record<string, boolean>>({});

  const abortRef = useRef<AbortController | null>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);
  const photoInputRef = useRef<HTMLInputElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const loadModels = useCallback(async () => {
    try {
      const res = await api.getLocalModels();
      setModels(res.models);
      setActiveServer(res.activeServer);
      setMlxInstall(res.mlxInstall);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadWorkspace = useCallback(async () => {
    try {
      const res = await api.getWorkspace();
      setWorkspaceDir(res.workspaceDir);
      setWorkspaceInput((prev) => prev || res.workspaceDir);
      setWorkspaceFiles(res.files);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    void loadModels();
    void loadWorkspace();
    const timer = setInterval(() => {
      void loadModels();
    }, 3000);
    return () => clearInterval(timer);
  }, [loadModels, loadWorkspace]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages]);

  // Session average tok/s across completed assistant exchanges
  const sessionStats = useMemo(() => {
    const done = messages.filter((m) => m.role === 'assistant' && m.metrics && m.metrics.tokPerSec > 0);
    if (done.length === 0) return null;
    const avgTok = done.reduce((s, m) => s + (m.metrics?.tokPerSec || 0), 0) / done.length;
    const totalTokens = done.reduce((s, m) => s + (m.metrics?.completionTokens || 0), 0);
    return {
      avgTokPerSec: Math.round(avgTok * 10) / 10,
      totalTokens,
      exchanges: done.length,
    };
  }, [messages]);

  const handleStart = async (model: LocalModelEntry) => {
    setBusyId(model.id);
    setError(null);
    setShowLogs(true);
    try {
      const res = await api.startLocalModel(model.id, { port: 8089, contextSize: ctxSize });
      setActiveServer(res.activeServer);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusyId(null);
    }
  };

  const handleStopServer = async () => {
    abortRef.current?.abort();
    await api.stopLocalModel();
    setActiveServer(null);
  };

  const handleInstallMlx = async () => {
    const res = await api.installMlx();
    setMlxInstall(res.mlxInstall);
  };

  const handleUpdateWorkspaceDir = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceInput.trim()) return;
    try {
      const res = await api.setWorkspaceDir(workspaceInput.trim());
      setWorkspaceDir(res.workspaceDir);
      setWorkspaceInput(res.workspaceDir);
      setWorkspaceFiles(res.files);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleOpenWorkspaceFile = async (relPath: string) => {
    try {
      const res = await api.readWorkspaceFile(relPath);
      setEditingFile({ path: res.path, content: res.content });
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleSaveWorkspaceFile = async () => {
    if (!editingFile || !editingFile.path.trim()) return;
    setSavingFile(true);
    try {
      await api.writeWorkspaceFile(editingFile.path.trim(), editingFile.content);
      setEditingFile(null);
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setSavingFile(false);
    }
  };

  const handleDeleteWorkspaceFile = async (relPath: string) => {
    try {
      await api.deleteWorkspaceFile(relPath);
      await loadWorkspace();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  const handleAttachWorkspaceFile = async (relPath: string) => {
    try {
      const res = await api.readWorkspaceFile(relPath);
      setAttachments((prev) => [
        ...prev,
        {
          id: `ws-${Date.now()}-${Math.random()}`,
          kind: 'file',
          name: relPath.split('/').pop() || relPath,
          mimeType: 'text/plain',
          size: res.size,
          textContent: res.content,
          workspaceRelPath: res.path,
        },
      ]);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    }
  };

  // Process uploaded photos & files (click, drag-and-drop, or clipboard paste!)
  const ingestFiles = useCallback(
    async (fileList: FileList | File[]) => {
      const arr = Array.from(fileList);
      if (arr.length === 0) return;

      const added: ChatAttachment[] = [];
      for (const file of arr) {
        const isImg = file.type.startsWith('image/') || /\.(png|jpe?g|webp|gif|bmp)$/i.test(file.name);
        if (isImg) {
          const dataUrl = await readFileAsDataUrl(file);
          const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          let workspaceRelPath: string | undefined;
          try {
            const saved = await api.uploadToWorkspace(file.name, b64, true);
            workspaceRelPath = saved.relPath;
          } catch {
            // non-fatal
          }
          added.push({
            id: `img-${Date.now()}-${Math.random()}`,
            kind: 'image',
            name: file.name || `photo-${Date.now()}.png`,
            mimeType: file.type || 'image/png',
            size: file.size,
            dataUrl,
            workspaceRelPath,
          });
        } else if (isTextFile(file)) {
          const textContent = await readFileAsText(file);
          let workspaceRelPath: string | undefined;
          try {
            const saved = await api.uploadToWorkspace(file.name, textContent, false);
            workspaceRelPath = saved.relPath;
          } catch {
            // non-fatal
          }
          added.push({
            id: `file-${Date.now()}-${Math.random()}`,
            kind: 'file',
            name: file.name,
            mimeType: file.type || 'text/plain',
            size: file.size,
            textContent,
            workspaceRelPath,
          });
        } else {
          // Binary file (PDF, archive, weights, etc.) — save into workspace/uploads/ so model has path access
          const dataUrl = await readFileAsDataUrl(file);
          const b64 = dataUrl.includes(',') ? dataUrl.split(',')[1] : '';
          let workspaceRelPath: string | undefined;
          try {
            const saved = await api.uploadToWorkspace(file.name, b64, true);
            workspaceRelPath = saved.relPath;
          } catch {
            // non-fatal
          }
          added.push({
            id: `bin-${Date.now()}-${Math.random()}`,
            kind: 'file',
            name: file.name,
            mimeType: file.type || 'application/octet-stream',
            size: file.size,
            workspaceRelPath,
          });
        }
      }

      if (added.length > 0) {
        setAttachments((prev) => [...prev, ...added]);
        void loadWorkspace();
      }
    },
    [loadWorkspace]
  );

  const handlePaste = (e: React.ClipboardEvent) => {
    const items = e.clipboardData?.items;
    if (!items) return;
    const files: File[] = [];
    for (const item of Array.from(items)) {
      if (item.kind === 'file') {
        const f = item.getAsFile();
        if (f) files.push(f);
      }
    }
    if (files.length > 0) {
      e.preventDefault();
      void ingestFiles(files);
    }
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    setDragActive(false);
    if (e.dataTransfer.files?.length) {
      void ingestFiles(e.dataTransfer.files);
    }
  };

  const handleStopGeneration = () => {
    abortRef.current?.abort();
    setStreaming(false);
    setMessages((prev) => prev.map((m) => (m.streaming ? { ...m, streaming: false } : m)));
  };

  const handleSendChat = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (streaming || activeServer?.status !== 'ready') return;
    if (!prompt.trim() && attachments.length === 0) return;

    const userMsg: RunnerChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: prompt.trim() || (attachments.some((a) => a.kind === 'image') ? 'Analyze the attached image(s).' : 'Inspect the attached file(s).'),
      attachments: attachments.length > 0 ? [...attachments] : undefined,
    };

    const assistantId = `a-${Date.now() + 1}`;
    const placeholderAssistant: RunnerChatMessage = {
      id: assistantId,
      role: 'assistant',
      content: '',
      reasoning: '',
      toolEvents: [],
      streaming: true,
    };

    const nextHistory = [...messages, userMsg];
    setMessages([...nextHistory, placeholderAssistant]);
    setPrompt('');
    setAttachments([]);
    setStreaming(true);
    setError(null);

    const apiMessages = nextHistory.map((m) => ({
      role: m.role,
      content: buildApiMessageContent(m),
    }));

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      const response = await fetch('/api/runner/chat/stream', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          messages: apiMessages,
          systemPrompt,
          temperature,
          top_p: topP,
          max_tokens: maxTokens,
          enableTools,
          enableWeb,
          workspaceDir: workspaceDir || undefined,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        const errData = await response.json().catch(() => ({ error: `HTTP ${response.status}` }));
        throw new Error(errData.error || `HTTP ${response.status}`);
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buf = '';
      let workspaceTouched = false;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buf += decoder.decode(value, { stream: true });

        let nlIdx: number;
        while ((nlIdx = buf.indexOf('\n')) !== -1) {
          const line = buf.slice(0, nlIdx).trim();
          buf = buf.slice(nlIdx + 1);
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw) continue;

          let evt: Record<string, unknown>;
          try {
            evt = JSON.parse(raw);
          } catch {
            continue;
          }

          if (evt.type === 'delta' && typeof evt.delta === 'string') {
            const delta = evt.delta;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, content: m.content + delta } : m))
            );
          } else if (evt.type === 'reasoning' && typeof evt.delta === 'string') {
            const delta = evt.delta;
            setMessages((prev) =>
              prev.map((m) => (m.id === assistantId ? { ...m, reasoning: (m.reasoning || '') + delta } : m))
            );
          } else if (evt.type === 'metrics') {
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      metrics: {
                        tokPerSec: Number(evt.tokPerSec || 0),
                        promptTokPerSec: null,
                        completionTokens: Number(evt.completionTokens || 0),
                        promptTokens: null,
                        ttftMs: evt.ttftMs !== undefined ? Number(evt.ttftMs) : null,
                        totalMs: 0,
                        toolRounds: 0,
                        source: 'stream-estimate',
                        live: true,
                      },
                    }
                  : m
              )
            );
          } else if (evt.type === 'tool_call') {
            const toolEvt: ChatToolEvent = {
              id: String(evt.id),
              name: String(evt.name),
              args: (evt.args || {}) as Record<string, unknown>,
              status: 'running',
            };
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, toolEvents: [...(m.toolEvents || []), toolEvt] } : m
              )
            );
          } else if (evt.type === 'tool_result') {
            if (evt.changedPath) workspaceTouched = true;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? {
                      ...m,
                      toolEvents: (m.toolEvents || []).map((t) =>
                        t.id === String(evt.id)
                          ? {
                              ...t,
                              status: evt.ok ? 'done' : 'error',
                              summary: String(evt.summary || ''),
                              output: String(evt.output || ''),
                              changedPath: evt.changedPath ? String(evt.changedPath) : null,
                            }
                          : t
                      ),
                    }
                  : m
              )
            );
          } else if (evt.type === 'done') {
            const metrics = evt.metrics as ExchangeMetrics;
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId ? { ...m, metrics: { ...metrics, live: false }, streaming: false } : m
              )
            );
          } else if (evt.type === 'error') {
            const errMsg = String(evt.error || 'Unknown error');
            setMessages((prev) =>
              prev.map((m) =>
                m.id === assistantId
                  ? { ...m, content: `${m.content}\n\n⚠️ Error: ${errMsg}`.trim(), streaming: false }
                  : m
              )
            );
          }
        }
      }

      if (workspaceTouched) {
        void loadWorkspace();
      }
    } catch (err) {
      if ((err as Error).name !== 'AbortError') {
        const msg = err instanceof Error ? err.message : String(err);
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? { ...m, content: `${m.content}\n\n⚠️ ${msg}`.trim(), streaming: false }
              : m
          )
        );
      }
    } finally {
      setStreaming(false);
      abortRef.current = null;
      setMessages((prev) => prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m)));
    }
  };

  const handleExportChat = () => {
    if (messages.length === 0) return;
    const md = messages
      .map((m) => {
        const header = m.role === 'user' ? '## User' : `## Assistant (${activeServer?.modelName || 'Local Model'})`;
        const stats = m.metrics
          ? `\n> ⚡ ${m.metrics.tokPerSec} tok/s · ${m.metrics.completionTokens} tokens · ${(m.metrics.totalMs / 1000).toFixed(2)}s\n`
          : '';
        return `${header}\n\n${m.content}\n${stats}`;
      })
      .join('\n---\n\n');
    const blob = new Blob([md], { type: 'text/markdown' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `local-runner-chat-${new Date().toISOString().slice(0, 16)}.md`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const curlSnippet = activeServer
    ? `curl ${activeServer.endpoint}/chat/completions \\\n  -H "Content-Type: application/json" \\\n  -d '{"model":"${activeServer.modelName}","messages":[{"role":"user","content":"Hello!"}]}'`
    : '';

  return (
    <div className="space-y-4">
      {/* Top Studio Header: Hardware + Runtime Readiness */}
      <div className="glass-panel rounded-2xl p-4">
        <div className="flex flex-col xl:flex-row xl:items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-cyan-400/30 text-cyan-300">
              <Cpu className="w-5 h-5" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-bold text-white">Local AI Workbench &amp; Multimodal Runner</h2>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                  {system?.gpu?.vendor === 'nvidia' ? system.gpu.name : system?.cpuModel || 'Local Hardware'} ·{' '}
                  {system?.memoryLabel || `${system?.totalMemoryGb} GB`}
                </span>
                <span className="px-2 py-0.5 rounded-full text-[10px] font-mono bg-white/[0.04] text-slate-300 border border-white/10">
                  {system?.freeDiskGb ?? '—'} GB Free
                </span>
              </div>
              <p className="text-[11px] text-slate-400 mt-0.5">
                Upload photos &amp; files for multimodal/MoE models, stream live <strong className="text-cyan-300">tok/s</strong> per exchange, and give every local model direct <strong className="text-emerald-300">Read/Write</strong> access to your workspace.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={ctxSize}
              onChange={(e) => setCtxSize(Number(e.target.value))}
              className="bg-black/40 border border-white/10 rounded-xl px-2.5 py-1.5 text-xs font-mono text-slate-200"
              title="Context Window Size when launching llama-server"
            >
              <option value={4096}>Ctx: 4K</option>
              <option value={8192}>Ctx: 8K</option>
              <option value={16384}>Ctx: 16K</option>
              <option value={32768}>Ctx: 32K</option>
              <option value={65536}>Ctx: 64K</option>
            </select>

            {system?.isAppleSilicon && !system?.runtimes.mlxLm && (
              <button
                type="button"
                disabled={mlxInstall.running}
                onClick={handleInstallMlx}
                className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-violet-500/15 hover:bg-violet-500/25 text-violet-200 border border-violet-400/35 disabled:opacity-50"
              >
                {mlxInstall.running ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Download className="w-3.5 h-3.5" />}
                {mlxInstall.running ? 'Installing MLX...' : 'Install Apple MLX'}
              </button>
            )}

            <button
              type="button"
              onClick={() => {
                void loadModels();
                void loadWorkspace();
              }}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-semibold bg-cyan-500/15 hover:bg-cyan-500/25 text-cyan-200 border border-cyan-400/30"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              Rescan
            </button>
          </div>
        </div>

        {mlxInstall.logs.length > 0 && (
          <div className="mt-3 p-2.5 rounded-xl bg-black/50 border border-violet-500/30 font-mono text-[11px] text-violet-200 max-h-28 overflow-y-auto">
            {mlxInstall.logs.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
          </div>
        )}
      </div>

      {error && (
        <div className="p-3 rounded-xl bg-rose-500/15 border border-rose-500/35 text-xs text-rose-200 flex items-center justify-between">
          <span>{error}</span>
          <button type="button" onClick={() => setError(null)} className="text-rose-300 hover:text-white">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* Main Two-Column Studio Workspace */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-4 items-start">
        {/* LEFT COLUMN: Models Library + Workspace R/W File Explorer */}
        <div className="xl:col-span-4 space-y-3">
          {/* Switcher Tabs */}
          <div className="glass-panel rounded-2xl p-1.5 grid grid-cols-2 gap-1">
            <button
              type="button"
              onClick={() => setLeftTab('models')}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all ${
                leftTab === 'models'
                  ? 'bg-cyan-500/20 text-cyan-100 border border-cyan-400/35'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              <HardDrive className="w-3.5 h-3.5" />
              Local Models ({models.length})
            </button>
            <button
              type="button"
              onClick={() => setLeftTab('workspace')}
              className={`flex items-center justify-center gap-1.5 py-2 rounded-xl text-xs font-bold transition-all ${
                leftTab === 'workspace'
                  ? 'bg-emerald-500/20 text-emerald-100 border border-emerald-400/35'
                  : 'text-slate-400 hover:text-white border border-transparent'
              }`}
            >
              <FolderOpen className="w-3.5 h-3.5" />
              Workspace R/W ({workspaceFiles.filter((f) => !f.isDir).length})
            </button>
          </div>

          {leftTab === 'models' ? (
            <div className="space-y-3">
              {loading ? (
                <div className="glass-panel rounded-2xl p-10 text-center">
                  <Loader2 className="w-6 h-6 text-cyan-400 animate-spin mx-auto" />
                </div>
              ) : models.length === 0 ? (
                <div className="glass-panel rounded-2xl p-8 text-center space-y-2">
                  <FolderOpen className="w-8 h-8 text-slate-500 mx-auto" />
                  <div className="text-sm font-semibold text-white">No local models found</div>
                  <p className="text-xs text-slate-400">
                    Download any GGUF or MLX model from the Catalog and it will auto-appear here.
                  </p>
                </div>
              ) : (
                models.map((m) => {
                  const isRunning = activeServer?.modelId === m.id && activeServer.status !== 'stopped';
                  return (
                    <div
                      key={m.id}
                      className={`glass-card rounded-2xl p-3.5 space-y-2.5 ${
                        isRunning ? 'border-emerald-400/55 shadow-[0_0_24px_-8px_rgba(16,185,129,0.4)]' : ''
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5 mb-1">
                            <FormatBadge format={m.format} quant={m.quantLabel} />
                            <span className="px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-emerald-500/12 text-emerald-300 border border-emerald-500/25">
                              Seeding Safe
                            </span>
                            {m.mmprojPath && (
                              <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full text-[10px] font-medium bg-cyan-500/15 text-cyan-200 border border-cyan-400/30">
                                <Eye className="w-2.5 h-2.5" />
                                Vision
                              </span>
                            )}
                          </div>
                          <h4 className="text-xs font-bold text-white break-words leading-snug">{m.name}</h4>
                          <div className="text-[11px] font-mono text-slate-400 mt-1 flex flex-wrap gap-2.5">
                            <span>{formatBytes(m.sizeBytes)}</span>
                            {m.shardCount > 1 && <span>{m.shardCount} shards</span>}
                            <span className="text-slate-500 capitalize">{m.source}</span>
                          </div>
                        </div>

                        {isRunning ? (
                          <button
                            type="button"
                            onClick={handleStopServer}
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-rose-500/20 hover:bg-rose-500/35 text-rose-200 border border-rose-400/40"
                          >
                            <Square className="w-3 h-3 fill-current" />
                            Stop
                          </button>
                        ) : (
                          <button
                            type="button"
                            disabled={!m.canLaunch || busyId === m.id}
                            onClick={() => handleStart(m)}
                            className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold bg-gradient-to-r from-emerald-500/25 to-cyan-500/25 hover:from-emerald-500/40 hover:to-cyan-500/40 text-emerald-100 border border-emerald-400/40 disabled:opacity-40"
                          >
                            {busyId === m.id ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Play className="w-3.5 h-3.5 fill-current" />
                            )}
                            Launch
                          </button>
                        )}
                      </div>
                      <div className="text-[10px] font-mono text-slate-500 truncate" title={m.primaryPath}>
                        {m.primaryPath}
                      </div>
                    </div>
                  );
                })
              )}

              {/* Collapsible Live Server Console */}
              {activeServer && (
                <div className="glass-panel rounded-2xl p-3 space-y-2">
                  <div className="flex items-center justify-between">
                    <button
                      type="button"
                      onClick={() => setShowLogs((s) => !s)}
                      className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-200 hover:text-white"
                    >
                      {showLogs ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                      <Terminal className="w-3.5 h-3.5 text-cyan-400" />
                      Server Console ({activeServer.logs.length})
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(curlSnippet);
                        setCopiedCurl(true);
                        setTimeout(() => setCopiedCurl(false), 1500);
                      }}
                      className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md text-[10px] font-mono bg-white/[0.05] text-cyan-300 border border-white/10"
                    >
                      {copiedCurl ? <Check className="w-3 h-3 text-emerald-400" /> : <Copy className="w-3 h-3" />}
                      Copy cURL
                    </button>
                  </div>
                  {showLogs && (
                    <div className="bg-black/65 rounded-xl p-2.5 border border-white/[0.06] font-mono text-[10px] text-slate-300 h-44 overflow-y-auto space-y-0.5">
                      {activeServer.logs.slice(-60).map((line, i) => (
                        <div key={i} className="break-all">
                          {line}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          ) : (
            /* WORKSPACE READ/WRITE EXPLORER */
            <div className="glass-panel rounded-2xl p-4 space-y-3">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4" />
                    Model Read/Write Root Folder
                  </span>
                  <button
                    type="button"
                    onClick={() => setEditingFile({ path: 'notes.md', content: '', isNew: true })}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-200 border border-emerald-400/30"
                  >
                    <FilePlus2 className="w-3 h-3" />
                    New File
                  </button>
                </div>
                <form onSubmit={handleUpdateWorkspaceDir} className="flex gap-1.5">
                  <input
                    type="text"
                    value={workspaceInput}
                    onChange={(e) => setWorkspaceInput(e.target.value)}
                    placeholder="~/AI_Models/Workspace"
                    className="flex-1 min-w-0 bg-black/45 border border-white/10 rounded-lg px-2.5 py-1.5 text-[11px] font-mono text-slate-200 focus:outline-none focus:border-emerald-400/50"
                  />
                  <button
                    type="submit"
                    className="px-2.5 py-1.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 border border-white/10 text-[11px] font-semibold"
                  >
                    Set
                  </button>
                </form>
                <p className="text-[10px] text-slate-400 leading-snug">
                  All local models can list, read, write, edit, search, and delete files inside this folder.
                </p>
              </div>

              <div className="border-t border-white/[0.07] pt-2.5 max-h-[500px] overflow-y-auto space-y-1 pr-1">
                {workspaceFiles.length === 0 ? (
                  <div className="py-8 text-center text-xs text-slate-500 space-y-1">
                    <FolderOpen className="w-7 h-7 mx-auto opacity-50" />
                    <div>Workspace is empty</div>
                    <div className="text-[10px]">Upload a file or ask your local model to create one!</div>
                  </div>
                ) : (
                  workspaceFiles.map((item) => (
                    <div
                      key={item.relPath}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white/[0.025] hover:bg-white/[0.06] border border-white/[0.05] text-xs group"
                    >
                      <button
                        type="button"
                        disabled={item.isDir}
                        onClick={() => !item.isDir && void handleOpenWorkspaceFile(item.relPath)}
                        className="flex items-center gap-2 min-w-0 text-left flex-1"
                      >
                        {item.isDir ? (
                          <Folder className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                        ) : (
                          <FileCode2 className="w-3.5 h-3.5 text-cyan-400 shrink-0" />
                        )}
                        <span className="font-mono text-[11px] text-slate-200 truncate" title={item.relPath}>
                          {item.relPath}
                        </span>
                      </button>

                      {!item.isDir && (
                        <div className="flex items-center gap-1 shrink-0">
                          <span className="font-mono text-[10px] text-slate-500 mr-1">{formatBytes(item.size)}</span>
                          <button
                            type="button"
                            onClick={() => void handleAttachWorkspaceFile(item.relPath)}
                            title="Attach file to chat"
                            className="p-1 rounded hover:bg-cyan-500/20 text-slate-400 hover:text-cyan-300"
                          >
                            <Paperclip className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDeleteWorkspaceFile(item.relPath)}
                            title="Delete file"
                            className="p-1 rounded hover:bg-rose-500/20 text-slate-400 hover:text-rose-300"
                          >
                            <Trash2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                    </div>
                  ))
                )}
              </div>
            </div>
          )}
        </div>

        {/* RIGHT COLUMN: Full-Featured Streaming Multimodal Chat Workbench */}
        <div
          className={`xl:col-span-8 glass-panel rounded-2xl flex flex-col h-[calc(100vh-13.5rem)] min-h-[580px] overflow-hidden relative transition-all ${
            dragActive ? 'ring-2 ring-cyan-400 border-cyan-400/60' : ''
          }`}
          onDragOver={(e) => {
            e.preventDefault();
            setDragActive(true);
          }}
          onDragLeave={() => setDragActive(false)}
          onDrop={handleDrop}
        >
          {/* Drag-and-Drop Overlay */}
          {dragActive && (
            <div className="absolute inset-0 z-30 bg-cyan-950/85 backdrop-blur-sm flex flex-col items-center justify-center gap-3 pointer-events-none">
              <Upload className="w-12 h-12 text-cyan-300 animate-bounce" />
              <div className="text-lg font-bold text-white">Drop photos or files here</div>
              <div className="text-xs text-cyan-200">
                Images attach for Vision/MoE models · Files attach &amp; save into Workspace
              </div>
            </div>
          )}

          {/* Chat Workbench Top Bar */}
          <div className="px-4 py-3 border-b border-white/[0.08] flex flex-wrap items-center justify-between gap-2 bg-black/20">
            <div className="flex flex-wrap items-center gap-2 min-w-0">
              <MessageSquare className="w-4 h-4 text-cyan-400 shrink-0" />
              <span className="text-xs font-bold text-white truncate max-w-[260px]">
                {activeServer ? activeServer.modelName : 'No Model Launched'}
              </span>
              {activeServer && (
                <span
                  className={`px-2 py-0.5 rounded-full text-[10px] font-bold uppercase border ${
                    activeServer.status === 'ready'
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : activeServer.status === 'starting'
                        ? 'bg-amber-500/15 text-amber-300 border-amber-500/35'
                        : 'bg-rose-500/15 text-rose-300 border-rose-500/35'
                  }`}
                >
                  {activeServer.status === 'starting' ? 'Loading GPU...' : activeServer.status}
                </span>
              )}
              {activeServer?.hasVision && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-cyan-500/15 text-cyan-200 border border-cyan-400/30">
                  <Eye className="w-2.5 h-2.5" />
                  Vision Ready
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {/* Session Average tok/s Pill */}
              {sessionStats && (
                <span
                  title={`Average across ${sessionStats.exchanges} exchange(s) (${sessionStats.totalTokens.toLocaleString()} total tokens)`}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-[11px] font-mono font-bold bg-cyan-500/15 text-cyan-200 border border-cyan-400/30"
                >
                  <Gauge className="w-3.5 h-3.5 text-cyan-300" />
                  Avg {sessionStats.avgTokPerSec} tok/s
                </span>
              )}

              {/* Live Internet Web Access Toggle */}
              <button
                type="button"
                onClick={() => setEnableWeb((v) => !v)}
                title="Give local models live internet access (web_search, web_news, fetch_webpage)"
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                  enableWeb
                    ? 'bg-sky-500/15 text-sky-200 border-sky-400/35'
                    : 'bg-white/[0.04] text-slate-400 border-white/10'
                }`}
              >
                <Globe className="w-3 h-3" />
                Web Access: {enableWeb ? 'ON' : 'OFF'}
              </button>

              {/* Read/Write Access Toggle */}
              <button
                type="button"
                onClick={() => setEnableTools((v) => !v)}
                title={`Workspace Read/Write Tools (${workspaceDir})`}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                  enableTools
                    ? 'bg-emerald-500/15 text-emerald-200 border-emerald-400/35'
                    : 'bg-white/[0.04] text-slate-400 border-white/10'
                }`}
              >
                <Wrench className="w-3 h-3" />
                R/W Access: {enableTools ? 'ON' : 'OFF'}
              </button>

              <button
                type="button"
                onClick={() => setShowSettings((s) => !s)}
                className={`p-1.5 rounded-lg border text-xs transition-colors ${
                  showSettings
                    ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/40'
                    : 'bg-white/[0.04] text-slate-300 border-white/10 hover:text-white'
                }`}
                title="Generation Parameters & System Prompt"
              >
                <SlidersHorizontal className="w-3.5 h-3.5" />
              </button>

              {messages.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={handleExportChat}
                    className="p-1.5 rounded-lg bg-white/[0.04] hover:bg-white/10 text-slate-300 border border-white/10"
                    title="Export conversation as Markdown"
                  >
                    <Download className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setMessages([])}
                    className="px-2 py-1 rounded-lg bg-white/[0.04] hover:bg-white/10 text-[11px] text-slate-300 border border-white/10"
                  >
                    New Chat
                  </button>
                </>
              )}
            </div>
          </div>

          {/* Collapsible Parameters & System Prompt Panel */}
          {showSettings && (
            <div className="px-4 py-3 border-b border-white/[0.08] bg-black/35 space-y-3 text-xs">
              <div className="grid grid-cols-3 gap-3">
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Temperature</span>
                    <span className="font-mono text-cyan-300">{temperature}</span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={2}
                    step={0.05}
                    value={temperature}
                    onChange={(e) => setTemperature(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Top-P</span>
                    <span className="font-mono text-cyan-300">{topP}</span>
                  </div>
                  <input
                    type="range"
                    min={0.1}
                    max={1}
                    step={0.05}
                    value={topP}
                    onChange={(e) => setTopP(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </div>
                <div>
                  <div className="flex justify-between text-[11px] text-slate-400 mb-1">
                    <span>Max Tokens</span>
                    <span className="font-mono text-cyan-300">{maxTokens}</span>
                  </div>
                  <input
                    type="range"
                    min={256}
                    max={8192}
                    step={256}
                    value={maxTokens}
                    onChange={(e) => setMaxTokens(Number(e.target.value))}
                    className="w-full accent-cyan-400"
                  />
                </div>
              </div>
              <div>
                <label className="block text-[11px] text-slate-400 mb-1">Custom System Prompt (optional)</label>
                <textarea
                  rows={2}
                  value={systemPrompt}
                  onChange={(e) => setSystemPrompt(e.target.value)}
                  placeholder="Default: Helpful local AI assistant with read/write access to your workspace..."
                  className="w-full bg-black/45 border border-white/10 rounded-xl px-3 py-1.5 text-xs text-slate-200 placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/50"
                />
              </div>
            </div>
          )}

          {/* Chat Message Stream */}
          <div className="flex-1 overflow-y-auto p-4 space-y-4">
            {messages.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-center space-y-4 px-4">
                <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-cyan-500/20 to-violet-500/20 border border-cyan-400/30 flex items-center justify-center">
                  <Bot className="w-7 h-7 text-cyan-300" />
                </div>
                <div className="space-y-1 max-w-md">
                  <h3 className="text-sm font-bold text-white">
                    {activeServer?.status === 'ready'
                      ? `${activeServer.modelName} is Live on Metal GPU`
                      : 'Launch a Local Model on the Left to Begin'}
                  </h3>
                  <p className="text-xs text-slate-400 leading-relaxed">
                    Drop or paste photos for multimodal MoE models, upload code/docs, measure real-time{' '}
                    <strong className="text-cyan-300">tok/s</strong> per response, and let models read &amp; write files
                    directly inside <code className="text-emerald-300">{workspaceDir || 'Workspace'}</code>.
                  </p>
                </div>

                {activeServer?.status === 'ready' && (
                  <div className="flex flex-wrap justify-center gap-2 max-w-xl">
                    {[
                      'Search the web for today’s top AI news and save a summary to news.md.',
                      'List all files in my workspace and create a welcome.md summary.',
                      'Benchmark test: explain Mixture-of-Experts (MoE) routing concisely.',
                    ].map((suggestion) => (
                      <button
                        key={suggestion}
                        type="button"
                        onClick={() => setPrompt(suggestion)}
                        className="px-3 py-1.5 rounded-xl bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.08] text-[11px] text-slate-300 text-left transition-colors"
                      >
                        {suggestion}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              messages.map((msg) => (
                <div key={msg.id} className={`flex gap-3 ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}>
                  {msg.role === 'assistant' && (
                    <div className="w-7 h-7 rounded-xl bg-cyan-500/20 border border-cyan-400/30 flex items-center justify-center shrink-0 mt-0.5">
                      <Bot className="w-4 h-4 text-cyan-300" />
                    </div>
                  )}

                  <div className={`max-w-[86%] space-y-2 ${msg.role === 'user' ? 'items-end flex flex-col' : 'flex-1'}`}>
                    {/* User Uploaded Photos & Files */}
                    {msg.attachments && msg.attachments.length > 0 && (
                      <div className="flex flex-wrap gap-2 justify-end">
                        {msg.attachments.map((att) =>
                          att.kind === 'image' && att.dataUrl ? (
                            <button
                              key={att.id}
                              type="button"
                              onClick={() => setLightboxUrl(att.dataUrl || null)}
                              className="relative group rounded-xl overflow-hidden border border-cyan-400/35 bg-black/40"
                            >
                              <img src={att.dataUrl} alt={att.name} className="h-28 w-auto max-w-[220px] object-cover" />
                              <div className="absolute bottom-0 inset-x-0 bg-black/70 px-2 py-0.5 text-[10px] font-mono text-slate-200 truncate">
                                {att.name}
                              </div>
                            </button>
                          ) : (
                            <span
                              key={att.id}
                              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-indigo-500/15 border border-indigo-400/30 text-[11px] font-mono text-indigo-200"
                            >
                              <FileText className="w-3.5 h-3.5" />
                              {att.name}
                              <span className="text-[10px] text-indigo-300/70">({formatBytes(att.size)})</span>
                            </span>
                          )
                        )}
                      </div>
                    )}

                    {/* Reasoning / Thinking Block */}
                    {msg.reasoning && (
                      <div className="rounded-xl bg-violet-500/8 border border-violet-400/25 overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedReasoning((p) => ({ ...p, [msg.id]: !p[msg.id] }))
                          }
                          className="w-full px-3 py-1.5 flex items-center justify-between text-[11px] font-semibold text-violet-300 hover:bg-violet-500/10"
                        >
                          <span className="inline-flex items-center gap-1.5">
                            <Brain className="w-3.5 h-3.5" />
                            Thinking Process ({msg.reasoning.length.toLocaleString()} chars)
                          </span>
                          {expandedReasoning[msg.id] ? (
                            <ChevronDown className="w-3.5 h-3.5" />
                          ) : (
                            <ChevronRight className="w-3.5 h-3.5" />
                          )}
                        </button>
                        {expandedReasoning[msg.id] && (
                          <div className="px-3 pb-2.5 pt-1 text-[11px] font-mono text-violet-200/80 whitespace-pre-wrap max-h-60 overflow-y-auto border-t border-violet-400/15">
                            {msg.reasoning}
                          </div>
                        )}
                      </div>
                    )}

                    {/* Workspace R/W & Live Web Tool Execution Cards */}
                    {msg.toolEvents && msg.toolEvents.length > 0 && (
                      <div className="space-y-1.5">
                        {msg.toolEvents.map((te) => {
                          const open = expandedTools[te.id];
                          const isWebTool =
                            te.name === 'web_search' || te.name === 'web_news' || te.name === 'fetch_webpage';
                          return (
                            <div
                              key={te.id}
                              className={`rounded-xl border text-xs overflow-hidden ${
                                te.status === 'error'
                                  ? 'bg-rose-500/10 border-rose-500/30'
                                  : isWebTool
                                    ? 'bg-sky-500/10 border-sky-400/30'
                                    : 'bg-emerald-500/8 border-emerald-500/25'
                              }`}
                            >
                              <div className="px-3 py-1.5 flex items-center justify-between gap-2">
                                <button
                                  type="button"
                                  onClick={() => setExpandedTools((p) => ({ ...p, [te.id]: !p[te.id] }))}
                                  className={`inline-flex items-center gap-1.5 font-mono text-[11px] hover:text-white min-w-0 truncate ${
                                    isWebTool ? 'text-sky-200' : 'text-emerald-200'
                                  }`}
                                >
                                  {te.status === 'running' ? (
                                    <Loader2 className="w-3 h-3 animate-spin text-cyan-300 shrink-0" />
                                  ) : isWebTool ? (
                                    <Globe className="w-3 h-3 text-sky-400 shrink-0" />
                                  ) : (
                                    <Wrench className="w-3 h-3 text-emerald-400 shrink-0" />
                                  )}
                                  <span className="font-bold">{te.name}</span>
                                  <span className="text-slate-400 truncate">
                                    {te.summary || JSON.stringify(te.args)}
                                  </span>
                                </button>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {te.changedPath && (
                                    <button
                                      type="button"
                                      onClick={() => void handleOpenWorkspaceFile(te.changedPath!)}
                                      className="px-2 py-0.5 rounded-md bg-emerald-500/20 hover:bg-emerald-500/35 text-emerald-200 text-[10px] font-mono font-semibold"
                                    >
                                      Open {te.changedPath}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    onClick={() => setExpandedTools((p) => ({ ...p, [te.id]: !p[te.id] }))}
                                    className="text-slate-400 hover:text-white"
                                  >
                                    {open ? <ChevronDown className="w-3.5 h-3.5" /> : <ChevronRight className="w-3.5 h-3.5" />}
                                  </button>
                                </div>
                              </div>
                              {open && (
                                <div className="px-3 py-2 border-t border-white/[0.07] bg-black/40 font-mono text-[10px] text-slate-300 space-y-1.5 max-h-48 overflow-y-auto">
                                  <div className="text-slate-400">Args: {JSON.stringify(te.args)}</div>
                                  {te.output && <pre className="whitespace-pre-wrap text-slate-200">{te.output}</pre>}
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    )}

                    {/* Message Bubble */}
                    {(msg.content || msg.streaming) && (
                      <div
                        className={`rounded-2xl px-4 py-3 text-xs leading-relaxed whitespace-pre-wrap break-words ${
                          msg.role === 'user'
                            ? 'bg-gradient-to-br from-cyan-500/25 to-blue-500/20 text-cyan-50 border border-cyan-400/35'
                            : 'bg-white/[0.04] text-slate-100 border border-white/[0.08]'
                        }`}
                      >
                        {msg.content || (
                          <span className="inline-flex items-center gap-1.5 text-cyan-300">
                            <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            Generating on Apple Silicon...
                          </span>
                        )}
                        {msg.streaming && msg.content && (
                          <span className="inline-block w-1.5 h-3.5 bg-cyan-400 ml-1 animate-pulse align-middle" />
                        )}
                      </div>
                    )}

                    {/* Per-Exchange Performance Telemetry Bar (tok/s!) */}
                    {msg.role === 'assistant' && msg.metrics && (
                      <div className="flex flex-wrap items-center gap-2 px-1 text-[10px] font-mono">
                        <span
                          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full font-bold border ${
                            msg.metrics.live
                              ? 'bg-cyan-500/20 text-cyan-200 border-cyan-400/45 animate-pulse'
                              : 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                          }`}
                        >
                          <Zap className="w-2.5 h-2.5" />
                          {msg.metrics.tokPerSec.toFixed(1)} tok/s
                        </span>

                        {msg.metrics.promptTokPerSec !== null && (
                          <span className="text-slate-400">
                            Prompt: <strong className="text-slate-200">{msg.metrics.promptTokPerSec} tok/s</strong>
                          </span>
                        )}

                        {msg.metrics.ttftMs !== null && (
                          <span className="text-slate-400">
                            TTFT: <strong className="text-slate-200">{(msg.metrics.ttftMs / 1000).toFixed(2)}s</strong>
                          </span>
                        )}

                        <span className="text-slate-400">
                          {msg.metrics.completionTokens.toLocaleString()} tok
                          {msg.metrics.totalMs > 0 ? ` · ${(msg.metrics.totalMs / 1000).toFixed(2)}s` : ''}
                        </span>

                        {msg.metrics.toolRounds > 0 && (
                          <span className="px-1.5 py-0.5 rounded bg-emerald-500/15 text-emerald-300 border border-emerald-500/25">
                            {msg.metrics.toolRounds} R/W round{msg.metrics.toolRounds > 1 ? 's' : ''}
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  {msg.role === 'user' && (
                    <div className="w-7 h-7 rounded-xl bg-indigo-500/20 border border-indigo-400/30 flex items-center justify-center shrink-0 mt-0.5">
                      <User className="w-4 h-4 text-indigo-300" />
                    </div>
                  )}
                </div>
              ))
            )}
            <div ref={chatEndRef} />
          </div>

          {/* Pending Attachments Preview Strip */}
          {attachments.length > 0 && (
            <div className="px-4 py-2 border-t border-white/[0.07] bg-black/30 flex flex-wrap gap-2">
              {attachments.map((att) => (
                <div
                  key={att.id}
                  className="relative flex items-center gap-2 px-2 py-1.5 rounded-xl bg-white/[0.05] border border-cyan-400/30 text-xs"
                >
                  {att.kind === 'image' && att.dataUrl ? (
                    <img src={att.dataUrl} alt={att.name} className="w-9 h-9 rounded-lg object-cover" />
                  ) : (
                    <FileText className="w-4 h-4 text-cyan-300" />
                  )}
                  <div className="max-w-[160px]">
                    <div className="text-[11px] font-mono text-white truncate">{att.name}</div>
                    <div className="text-[9px] text-slate-400">{formatBytes(att.size)}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => setAttachments((prev) => prev.filter((x) => x.id !== att.id))}
                    className="p-0.5 rounded-full bg-black/50 hover:bg-rose-500/40 text-slate-300 hover:text-white"
                  >
                    <X className="w-3 h-3" />
                  </button>
                </div>
              ))}
            </div>
          )}

          {/* Multimodal Composer Footer */}
          <form onSubmit={handleSendChat} className="p-3 border-t border-white/[0.08] bg-black/25 space-y-2">
            <input
              ref={photoInputRef}
              type="file"
              accept="image/*"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void ingestFiles(e.target.files);
                e.target.value = '';
              }}
            />
            <input
              ref={fileInputRef}
              type="file"
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) void ingestFiles(e.target.files);
                e.target.value = '';
              }}
            />

            <div className="flex items-end gap-2">
              <div className="flex gap-1">
                <button
                  type="button"
                  onClick={() => photoInputRef.current?.click()}
                  title="Upload Photo(s) for Vision / Multimodal MoE models (or paste with ⌘V)"
                  className="p-2.5 rounded-xl bg-white/[0.05] hover:bg-cyan-500/20 text-cyan-300 border border-white/10 transition-colors"
                >
                  <ImageIcon className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  title="Upload Code, Docs, JSON, CSV, or Binary Files"
                  className="p-2.5 rounded-xl bg-white/[0.05] hover:bg-violet-500/20 text-violet-300 border border-white/10 transition-colors"
                >
                  <Paperclip className="w-4 h-4" />
                </button>
              </div>

              <textarea
                rows={1}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                onPaste={handlePaste}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.shiftKey) {
                    e.preventDefault();
                    void handleSendChat();
                  }
                }}
                disabled={activeServer?.status !== 'ready'}
                placeholder={
                  activeServer?.status === 'ready'
                    ? 'Ask your model, paste a screenshot (⌘V), drag & drop files, or ask it to read/write files...'
                    : 'Launch a local model on the left to start chatting...'
                }
                className="flex-1 bg-black/45 border border-white/10 rounded-xl px-3.5 py-2.5 text-xs text-white placeholder:text-slate-500 focus:outline-none focus:border-cyan-400/60 disabled:opacity-50 resize-none max-h-32"
              />

              {streaming ? (
                <button
                  type="button"
                  onClick={handleStopGeneration}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-rose-500 hover:bg-rose-400 text-white font-bold text-xs shrink-0"
                >
                  <Square className="w-3.5 h-3.5 fill-current" />
                  Stop
                </button>
              ) : (
                <button
                  type="submit"
                  disabled={activeServer?.status !== 'ready' || (!prompt.trim() && attachments.length === 0)}
                  className="inline-flex items-center gap-1.5 px-4 py-2.5 rounded-xl bg-gradient-to-r from-cyan-500 to-blue-600 hover:from-cyan-400 hover:to-blue-500 text-white font-bold text-xs disabled:opacity-40 shrink-0"
                >
                  <Send className="w-3.5 h-3.5" />
                  Send
                </button>
              )}
            </div>
          </form>
        </div>
      </div>

      {/* Inline Workspace File Viewer / Editor Modal */}
      {editingFile && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4">
          <div className="fixed inset-0 bg-black/75 backdrop-blur-sm" onClick={() => setEditingFile(null)} />
          <div className="relative z-10 w-full max-w-3xl glass-panel rounded-2xl border border-white/15 shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
            <div className="px-4 py-3 border-b border-white/10 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 flex-1 min-w-0">
                <FileCode2 className="w-4 h-4 text-emerald-400 shrink-0" />
                {editingFile.isNew ? (
                  <input
                    type="text"
                    value={editingFile.path}
                    onChange={(e) => setEditingFile({ ...editingFile, path: e.target.value })}
                    placeholder="filename.md"
                    className="bg-black/45 border border-white/15 rounded-lg px-2.5 py-1 text-xs font-mono text-white flex-1"
                  />
                ) : (
                  <span className="text-xs font-mono font-bold text-white truncate">{editingFile.path}</span>
                )}
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={savingFile}
                  onClick={handleSaveWorkspaceFile}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-slate-950 font-bold text-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingFile ? 'Saving...' : 'Save'}
                </button>
                <button
                  type="button"
                  onClick={() => setEditingFile(null)}
                  className="p-1.5 rounded-lg bg-white/[0.06] text-slate-300 hover:text-white"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
            <textarea
              value={editingFile.content}
              onChange={(e) => setEditingFile({ ...editingFile, content: e.target.value })}
              className="flex-1 min-h-[420px] bg-[#060911] p-4 font-mono text-xs text-slate-100 focus:outline-none resize-none"
            />
          </div>
        </div>
      )}

      {/* Photo Lightbox */}
      {lightboxUrl && (
        <div
          className="fixed inset-0 z-50 bg-black/85 backdrop-blur-md flex items-center justify-center p-6"
          onClick={() => setLightboxUrl(null)}
        >
          <img src={lightboxUrl} alt="Preview" className="max-h-[90vh] max-w-[90vw] rounded-2xl shadow-2xl" />
        </div>
      )}
    </div>
  );
}
