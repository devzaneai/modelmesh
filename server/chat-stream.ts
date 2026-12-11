import type { Request, Response } from 'express';
import { getActiveServerState } from './runner.ts';
import { WEB_TOOLS, WEB_TOOL_NAMES, executeWebTool } from './web-tools.ts';
import {
  WORKSPACE_TOOLS,
  executeWorkspaceTool,
  extractTextToolCalls,
  getWorkspaceDir,
} from './workspace-tools.ts';

export interface ExchangeMetrics {
  tokPerSec: number;
  promptTokPerSec: number | null;
  completionTokens: number;
  promptTokens: number | null;
  ttftMs: number | null;
  totalMs: number;
  toolRounds: number;
  source: 'llama-timings' | 'stream-estimate';
}

interface IncomingMessage {
  role: 'system' | 'user' | 'assistant' | 'tool';
  content: unknown;
  tool_calls?: unknown[];
  tool_call_id?: string;
  name?: string;
}

function writeSse(res: Response, payload: Record<string, unknown>): void {
  if (res.writableEnded) return;
  res.write(`data: ${JSON.stringify(payload)}\n\n`);
}

function extractSearchQuery(rawText: string): string {
  // Take first sentence/question before formatting instructions like "Give 2 bullet points"
  let q = rawText
    .replace(/https?:\/\/\S+/g, ' ')
    .split(/[.!?\n]/)[0]
    .trim();

  // Strip common conversational filler so search engines return high-signal hits
  q = q
    .replace(
      /^(please\s+)?(can you\s+|could you\s+)?(tell me\s+|search(\s+the\s+web|\s+online)?(\s+for)?\s+|look up\s+|find(\s+me)?\s+|what('s|\s+is|\s+are)\s+(the\s+)?|who('s|\s+is|\s+are)\s+(the\s+)?|how\s+is\s+)/i,
      ''
    )
    .replace(/\b(today|right now|please|for me|online|on the internet|on the web)\b/gi, ' ')
    .replace(/[^\w\s'-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Keep up to 8 meaningful words
  const words = q.split(' ').filter(Boolean).slice(0, 8);
  return words.join(' ') || rawText.trim().slice(0, 80);
}

function extractUrlsFromText(text: string): string[] {
  const matches = text.match(/https?:\/\/[^\s<>)"']+/gi) || [];
  return Array.from(new Set(matches.map((u) => u.replace(/[.,;:!?]+$/, '')))).slice(0, 2);
}

function extractUserPlainText(content: unknown): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .map((part) => (part && typeof part === 'object' && 'text' in part ? String((part as { text?: unknown }).text || '') : ''))
      .join(' ')
      .trim();
  }
  return '';
}

function isSmallOrNonToolModelName(modelName: string): boolean {
  const low = modelName.toLowerCase();
  if (low.includes('smollm') || low.includes('tinyllama') || low.includes('phi-2') || low.includes('gpt2')) {
    return true;
  }
  const m = low.match(/(?:^|[-_.\s])(\d+(?:\.\d+)?)b(?:$|[-_.\s])/);
  if (m) {
    const b = parseFloat(m[1]);
    if (b > 0 && b <= 4.0) return true;
  }
  return false;
}

function looksLikeLiveWebQuery(text: string): { shouldSearch: boolean; isNews: boolean } {
  const trimmed = text.trim();
  if (trimmed.length < 6) return { shouldSearch: false, isNews: false };
  const low = trimmed.toLowerCase();

  // Pure greetings or local workspace-only commands don't need proactive web search
  if (/^(hi|hello|hey|yo|sup|thanks|thank you|ok|okay|yes|no|test|ping)[!.?\s]*$/i.test(trimmed)) {
    return { shouldSearch: false, isNews: false };
  }
  if (/\b(workspace|my files|list_directory|write_file|read_file|this photo|in the photo|this image)\b/i.test(low)) {
    return { shouldSearch: false, isNews: false };
  }

  const newsCue =
    /\b(news|latest|breaking|today|yesterday|this week|current events|headline|war|election|update|happening|recent|2025|2026|2027)\b/i.test(
      low
    );
  const webCue =
    /\b(search|look up|find online|internet|web|price|weather|forecast|stock|score|who won|who is the current|president|ceo of|release date|version of|how much does|what is the latest)\b/i.test(
      low
    );

  if (newsCue) return { shouldSearch: true, isNews: true };
  if (webCue) return { shouldSearch: true, isNews: false };
  // For small models, also search on explicit question-style factual queries (>= 4 words with ?)
  if (trimmed.includes('?') && trimmed.split(/\s+/).length >= 4) {
    return { shouldSearch: true, isNews: false };
  }
  return { shouldSearch: false, isNews: false };
}

function looksLikeNoInternetRefusal(text: string): boolean {
  const low = text.toLowerCase();
  return (
    /(don'?t|do not|cannot|can'?t|unable to|no|lack)\s+(have\s+)?(direct\s+)?(access\s+to\s+(the\s+)?(internet|web|real-?time|current|live|online)|browse|search\s+the\s+(web|internet))/i.test(
      low
    ) ||
    /(as an ai|knowledge cutoff|training data|cannot access real-?time|do not have live)/i.test(low)
  );
}

function buildSystemPrompt(
  userSystemPrompt: string,
  enableTools: boolean,
  enableWeb: boolean,
  workspaceDir: string,
  nativeToolsAvailable: boolean
): string {
  const nowStr = new Date().toLocaleString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    timeZoneName: 'short',
  });

  const sections: string[] = [
    userSystemPrompt.trim() ||
      'You are a helpful, accurate, and concise local AI assistant running directly on the user’s machine.',
    `Current date and time: ${nowStr}.`,
  ];

  if (enableWeb) {
    if (nativeToolsAvailable) {
      sections.push(
        `You have LIVE INTERNET ACCESS via these tools: web_search, web_news, fetch_webpage.
- For current events, breaking news, recent releases, live prices, sports, weather, or any question about facts that may have changed recently, ALWAYS call web_news or web_search first instead of guessing from training data.
- Use fetch_webpage when you need to read the full content of an article or documentation link returned by search.
- If live web search results are already provided in the conversation context, use them directly and cite sources with markdown links [Source](url) and dates. NEVER claim you lack internet access when live results are provided.`
      );
    } else {
      sections.push(
        `You have LIVE INTERNET ACCESS. ModelMesh automatically searches the web and provides live search/news results in the conversation context whenever needed. Use those live results directly to answer accurately, cite sources with links and dates, and NEVER claim you lack internet access when live results are provided.`
      );
    }
  }

  if (enableTools && nativeToolsAvailable) {
    sections.push(
      `You also have direct READ and WRITE access to the user's local workspace folder: "${workspaceDir}".
Available file tools: list_directory, read_file, write_file, append_file, edit_file, search_files, delete_file.
- When the user asks you to inspect, create, edit, organize, or save files, USE these tools directly.
- All relative paths resolve inside "${workspaceDir}". Any uploaded files are saved under "uploads/".`
    );
  }

  return sections.join('\n\n');
}

export async function handleStreamingChat(req: Request, res: Response): Promise<void> {
  const active = getActiveServerState();
  if (!active || active.status !== 'ready') {
    res.status(503).json({ error: 'No local model server is ready. Launch a model first.' });
    return;
  }

  const {
    messages = [],
    systemPrompt = '',
    temperature = 0.7,
    top_p = 0.95,
    max_tokens = 2048,
    enableTools = true,
    enableWeb = true,
    workspaceDir: reqWorkspaceDir,
  } = (req.body || {}) as {
    messages: IncomingMessage[];
    systemPrompt?: string;
    temperature?: number;
    top_p?: number;
    max_tokens?: number;
    enableTools?: boolean;
    enableWeb?: boolean;
    workspaceDir?: string;
  };

  const workspaceDir = reqWorkspaceDir ? String(reqWorkspaceDir) : getWorkspaceDir();
  const activeTools = [
    ...(enableWeb ? WEB_TOOLS : []),
    ...(enableTools ? WORKSPACE_TOOLS : []),
  ];
  const anyToolsEnabled = activeTools.length > 0;

  // Set up Server-Sent Events headers
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  res.flushHeaders?.();

  const abortController = new AbortController();
  res.on('close', () => {
    if (!res.writableEnded) {
      abortController.abort();
    }
  });

  const isSmallModel = isSmallOrNonToolModelName(active.modelName);
  let nativeToolsAvailable = anyToolsEnabled && !isSmallModel;

  const sysMsg: IncomingMessage = {
    role: 'system',
    content: buildSystemPrompt(systemPrompt, enableTools, enableWeb, workspaceDir, nativeToolsAvailable),
  };

  // Strip any client-side system message and prepend our unified one
  const conversation: IncomingMessage[] = [
    sysMsg,
    ...messages.filter((m) => m.role !== 'system'),
  ];

  const exchangeStart = performance.now();
  let firstTokenTime: number | null = null;
  let totalStreamedChunks = 0;
  let sumPredictedTokens = 0;
  let sumPredictedMs = 0;
  let lastPromptTokens: number | null = null;
  let lastPromptTokPerSec: number | null = null;
  let hasExactTimings = false;
  let toolRounds = 0;
  let autoWebGrounded = false;

  const lastUserMsg = [...messages].reverse().find((m) => m.role === 'user');
  const lastUserText = lastUserMsg ? extractUserPlainText(lastUserMsg.content) : '';

  // Helper to run universal live web grounding (works for ALL models, even tiny 1.7B or non-tool templates!)
  const runAutoWebGrounding = async (queryText: string, forceNews?: boolean): Promise<boolean> => {
    const cleanQ = queryText.replace(/https?:\/\/\S+/g, '').trim().slice(0, 220);
    const urls = extractUrlsFromText(queryText);
    const injectedBlocks: string[] = [];

    for (const url of urls) {
      const id = `auto_fetch_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      writeSse(res, { type: 'tool_call', id, name: 'fetch_webpage', args: { url } });
      const fetched = await executeWebTool('fetch_webpage', { url, max_chars: 6000 });
      writeSse(res, {
        type: 'tool_result',
        id,
        name: 'fetch_webpage',
        ok: fetched.ok,
        summary: fetched.summary,
        output: fetched.output.slice(0, 6000),
        changedPath: null,
      });
      if (fetched.ok) injectedBlocks.push(fetched.output.slice(0, 4500));
      toolRounds++;
    }

    if (cleanQ.length >= 3) {
      const searchQ = extractSearchQuery(cleanQ);
      const guess = looksLikeLiveWebQuery(cleanQ);
      const useNews = forceNews ?? guess.isNews;
      const primaryTool = useNews ? 'web_news' : 'web_search';
      const id = `auto_web_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      writeSse(res, { type: 'tool_call', id, name: primaryTool, args: { query: searchQ, max_results: 6 } });
      let result = await executeWebTool(primaryTool, { query: searchQ, max_results: 6 });

      // If web_news returns 0 results, automatically fall back to web_search!
      if (primaryTool === 'web_news' && (!result.ok || result.output === 'No results found.')) {
        const fb = await executeWebTool('web_search', { query: searchQ, max_results: 6 });
        if (fb.ok && fb.output !== 'No results found.') {
          result = fb;
        }
      }

      writeSse(res, {
        type: 'tool_result',
        id,
        name: primaryTool,
        ok: result.ok,
        summary: result.summary,
        output: result.output.slice(0, 6000),
        changedPath: null,
      });
      if (result.ok && result.output && result.output !== 'No results found.') {
        injectedBlocks.push(result.output.slice(0, 4500));
      }
      toolRounds++;
    }

    if (injectedBlocks.length === 0) return false;

    const groundingNote = `Use ONLY these live internet results retrieved right now to answer my question (do not invent facts outside them, and cite the source links):\n\n${injectedBlocks.join('\n\n---\n\n')}`;
    // Attach live web context directly onto the last user message so even tiny 1B-3B models faithfully read it!
    for (let i = conversation.length - 1; i >= 0; i--) {
      if (conversation[i].role === 'user') {
        const cur = conversation[i].content;
        if (typeof cur === 'string') {
          conversation[i] = { ...conversation[i], content: `${cur}\n\n${groundingNote}` };
        } else if (Array.isArray(cur)) {
          conversation[i] = {
            ...conversation[i],
            content: [...cur, { type: 'text', text: `\n\n${groundingNote}` }],
          };
        }
        break;
      }
    }
    autoWebGrounded = true;
    return true;
  };

  const MAX_TOOL_ROUNDS = 10;

  try {
    // 1. Always fetch URLs in the user's message, AND proactively web-ground small/non-tool models!
    if (enableWeb && lastUserText) {
      const hasUrls = extractUrlsFromText(lastUserText).length > 0;
      const liveHint = looksLikeLiveWebQuery(lastUserText);
      if (hasUrls || (isSmallModel && liveHint.shouldSearch)) {
        await runAutoWebGrounding(lastUserText, liveHint.isNews);
      }
    }

    for (let round = 0; round < MAX_TOOL_ROUNDS; round++) {
      if (abortController.signal.aborted) break;

      const bodyPayload: Record<string, unknown> = {
        model: active.modelName,
        messages: conversation,
        temperature: Number(temperature),
        top_p: Number(top_p),
        max_tokens: Number(max_tokens),
        stream: true,
        stream_options: { include_usage: true },
      };
      if (nativeToolsAvailable) {
        bodyPayload.tools = activeTools;
        bodyPayload.tool_choice = 'auto';
      }

      let upstream: globalThis.Response;
      try {
        upstream = await fetch(`${active.endpoint}/chat/completions`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(bodyPayload),
          signal: abortController.signal,
        });
      } catch (err) {
        if (abortController.signal.aborted) break;
        throw err;
      }

      // If upstream rejects `tools` (model's Jinja template does not support native OpenAI tool calling),
      // seamlessly fall back to Universal Auto-Web Grounding and retry WITHOUT native tools!
      if (!upstream.ok && nativeToolsAvailable && round === 0) {
        const errText = await upstream.text().catch(() => '');
        if (upstream.status === 400 || upstream.status === 500) {
          nativeToolsAvailable = false;
          conversation[0] = {
            role: 'system',
            content: buildSystemPrompt(systemPrompt, enableTools, enableWeb, workspaceDir, false),
          };
          if (enableWeb && !autoWebGrounded && lastUserText) {
            const liveHint = looksLikeLiveWebQuery(lastUserText);
            if (liveHint.shouldSearch) {
              await runAutoWebGrounding(lastUserText, liveHint.isNews);
            }
          }
          delete bodyPayload.tools;
          delete bodyPayload.tool_choice;
          bodyPayload.messages = conversation;
          upstream = await fetch(`${active.endpoint}/chat/completions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(bodyPayload),
            signal: abortController.signal,
          });
          if (!upstream.ok) {
            throw new Error(`Model server error ${upstream.status}: ${errText || upstream.statusText}`);
          }
        } else {
          throw new Error(`Model server error ${upstream.status}: ${errText || upstream.statusText}`);
        }
      } else if (!upstream.ok) {
        const errText = await upstream.text().catch(() => '');
        throw new Error(`Model server error ${upstream.status}: ${errText || upstream.statusText}`);
      }

      if (!upstream.body) {
        throw new Error('Empty stream from local model server');
      }

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      let roundText = '';
      let roundReasoning = '';
      let roundStreamTokens = 0;
      const roundStart = performance.now();
      let lastMetricEmit = roundStart;

      // Accumulate streamed OpenAI tool_calls by index
      const toolCallsMap = new Map<number, { id: string; name: string; argumentsStr: string }>();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let nlIdx: number;
        while ((nlIdx = buffer.indexOf('\n')) !== -1) {
          const line = buffer.slice(0, nlIdx).trim();
          buffer = buffer.slice(nlIdx + 1);
          if (!line.startsWith('data:')) continue;
          const raw = line.slice(5).trim();
          if (!raw || raw === '[DONE]') continue;

          let chunk: Record<string, unknown>;
          try {
            chunk = JSON.parse(raw);
          } catch {
            continue;
          }

          // Capture llama-server exact timings if present on final chunk
          const timings = chunk.timings as
            | {
                predicted_n?: number;
                predicted_ms?: number;
                predicted_per_second?: number;
                prompt_n?: number;
                prompt_ms?: number;
                prompt_per_second?: number;
              }
            | undefined;
          if (timings) {
            if (typeof timings.predicted_n === 'number' && typeof timings.predicted_ms === 'number') {
              hasExactTimings = true;
              sumPredictedTokens += timings.predicted_n;
              sumPredictedMs += timings.predicted_ms;
            }
            if (typeof timings.prompt_n === 'number') lastPromptTokens = timings.prompt_n;
            if (typeof timings.prompt_per_second === 'number') {
              lastPromptTokPerSec = Math.round(timings.prompt_per_second * 10) / 10;
            }
          }

          const usage = chunk.usage as { completion_tokens?: number; prompt_tokens?: number } | undefined;
          if (usage && !hasExactTimings) {
            if (typeof usage.completion_tokens === 'number' && usage.completion_tokens > 0) {
              roundStreamTokens = usage.completion_tokens;
            }
            if (typeof usage.prompt_tokens === 'number') lastPromptTokens = usage.prompt_tokens;
          }

          const choices = chunk.choices as Array<{
            delta?: {
              content?: string | null;
              reasoning_content?: string | null;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
          const delta = choices?.[0]?.delta;
          if (!delta) continue;

          if (delta.reasoning_content) {
            if (firstTokenTime === null) firstTokenTime = performance.now();
            roundReasoning += delta.reasoning_content;
            roundStreamTokens++;
            totalStreamedChunks++;
            writeSse(res, { type: 'reasoning', delta: delta.reasoning_content });
          }

          if (delta.content) {
            if (firstTokenTime === null) firstTokenTime = performance.now();
            roundText += delta.content;
            roundStreamTokens++;
            totalStreamedChunks++;
            writeSse(res, { type: 'delta', delta: delta.content });
          }

          if (Array.isArray(delta.tool_calls)) {
            if (firstTokenTime === null) firstTokenTime = performance.now();
            for (const tc of delta.tool_calls) {
              const idx = tc.index ?? 0;
              const existing = toolCallsMap.get(idx) || {
                id: tc.id || `tc_${round}_${idx}`,
                name: '',
                argumentsStr: '',
              };
              if (tc.id) existing.id = tc.id;
              if (tc.function?.name) existing.name += tc.function.name;
              if (tc.function?.arguments) existing.argumentsStr += tc.function.arguments;
              toolCallsMap.set(idx, existing);
              roundStreamTokens++;
              totalStreamedChunks++;
            }
          }

          // Emit live tok/s tick every 220ms
          const now = performance.now();
          if (now - lastMetricEmit >= 220 && firstTokenTime !== null) {
            lastMetricEmit = now;
            const genSec = Math.max(0.05, (now - firstTokenTime) / 1000);
            writeSse(res, {
              type: 'metrics',
              live: true,
              tokPerSec: Math.round((totalStreamedChunks / genSec) * 10) / 10,
              completionTokens: totalStreamedChunks,
              ttftMs: Math.round(firstTokenTime - exchangeStart),
            });
          }
        }
      }

      // Check for structured tool calls OR fallback `<tool_call>` tags
      let pendingCalls: Array<{ id: string; name: string; args: Record<string, unknown>; rawArgs: string }> = [];

      if (anyToolsEnabled && toolCallsMap.size > 0) {
        for (const tc of toolCallsMap.values()) {
          if (!tc.name) continue;
          let parsed: Record<string, unknown> = {};
          try {
            parsed = tc.argumentsStr ? JSON.parse(tc.argumentsStr) : {};
          } catch {
            parsed = {};
          }
          pendingCalls.push({ id: tc.id, name: tc.name, args: parsed, rawArgs: tc.argumentsStr || '{}' });
        }
      } else if (anyToolsEnabled && roundText.includes('<tool_call>')) {
        const extracted = extractTextToolCalls(roundText);
        pendingCalls = extracted.map((e) => ({
          id: e.id,
          name: e.name,
          args: e.arguments,
          rawArgs: JSON.stringify(e.arguments),
        }));
      }

      if (pendingCalls.length === 0) {
        // Self-healing web fallback: if Web Access is ON, model skipped tools, and claimed it lacks internet access,
        // automatically run a live web search and let the model re-answer with fresh live data!
        if (enableWeb && !autoWebGrounded && toolRounds === 0 && lastUserText && looksLikeNoInternetRefusal(roundText)) {
          const ok = await runAutoWebGrounding(lastUserText);
          if (ok) {
            writeSse(res, { type: 'delta', delta: '\n\n---\n**Live Web Lookup Activated:**\n\n' });
            continue;
          }
        }
        // Done! No more tool calls in this exchange.
        break;
      }

      // Execute each tool (web or workspace) and feed results back into conversation
      toolRounds++;
      conversation.push({
        role: 'assistant',
        content: roundText || null,
        tool_calls: pendingCalls.map((c) => ({
          id: c.id,
          type: 'function',
          function: { name: c.name, arguments: c.rawArgs },
        })),
      });

      for (const call of pendingCalls) {
        writeSse(res, {
          type: 'tool_call',
          id: call.id,
          name: call.name,
          args: call.args,
        });

        const execRes = WEB_TOOL_NAMES.has(call.name)
          ? enableWeb
            ? await executeWebTool(call.name, call.args)
            : { ok: false, summary: 'Web access is disabled', output: 'Error: Web access is disabled by user.' }
          : enableTools
            ? executeWorkspaceTool(workspaceDir, call.name, call.args)
            : { ok: false, summary: 'Workspace access is disabled', output: 'Error: Workspace R/W access is disabled by user.' };

        writeSse(res, {
          type: 'tool_result',
          id: call.id,
          name: call.name,
          ok: execRes.ok,
          summary: execRes.summary,
          output: execRes.output.slice(0, 6000),
          changedPath: execRes.changedPath || null,
        });

        conversation.push({
          role: 'tool',
          tool_call_id: call.id,
          name: call.name,
          content: execRes.output,
        });
      }

      // Add a tiny visual separator if the model already streamed text before tool calls
      if (roundText.trim() && !roundText.endsWith('\n')) {
        writeSse(res, { type: 'delta', delta: '\n\n' });
      }

      if (!hasExactTimings && roundStreamTokens > 0) {
        sumPredictedTokens += roundStreamTokens;
        sumPredictedMs += performance.now() - roundStart;
      }
    }

    const totalMs = Math.max(1, Math.round(performance.now() - exchangeStart));
    const ttftMs = firstTokenTime !== null ? Math.max(1, Math.round(firstTokenTime - exchangeStart)) : null;

    let finalTokens = hasExactTimings ? sumPredictedTokens : totalStreamedChunks;
    let tokPerSec = 0;
    if (hasExactTimings && sumPredictedMs > 0) {
      tokPerSec = Math.round((sumPredictedTokens / (sumPredictedMs / 1000)) * 10) / 10;
    } else if (firstTokenTime !== null && finalTokens > 0) {
      const genSec = Math.max(0.05, (performance.now() - firstTokenTime) / 1000);
      tokPerSec = Math.round((finalTokens / genSec) * 10) / 10;
    }

    const metrics: ExchangeMetrics = {
      tokPerSec,
      promptTokPerSec: lastPromptTokPerSec,
      completionTokens: finalTokens,
      promptTokens: lastPromptTokens,
      ttftMs,
      totalMs,
      toolRounds,
      source: hasExactTimings ? 'llama-timings' : 'stream-estimate',
    };

    writeSse(res, { type: 'done', metrics });
  } catch (err) {
    if (!abortController.signal.aborted) {
      writeSse(res, {
        type: 'error',
        error: err instanceof Error ? err.message : String(err),
      });
    }
  } finally {
    if (!res.writableEnded) res.end();
  }
}
