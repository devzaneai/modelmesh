import type { ToolExecutionResult } from './workspace-tools.ts';

const BROWSER_UA =
  'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

export const WEB_TOOL_NAMES = new Set(['web_search', 'web_news', 'fetch_webpage']);

export const WEB_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'web_search',
      description:
        'Search the live internet for up-to-date information, documentation, facts, products, or web pages. Returns titles, URLs, snippets, and dates.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'The search query string.',
          },
          max_results: {
            type: 'integer',
            description: 'Maximum results to return (default 8, max 12).',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'web_news',
      description:
        'Search live breaking and recent news articles from global publishers with exact publication dates, headlines, sources, summaries, and URLs.',
      parameters: {
        type: 'object',
        properties: {
          query: {
            type: 'string',
            description: 'News topic or event to search for.',
          },
          max_results: {
            type: 'integer',
            description: 'Maximum news items to return (default 8, max 12).',
          },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'fetch_webpage',
      description:
        'Fetch and read the clean text content of a public webpage URL (e.g., an article or documentation page found via web_search or web_news).',
      parameters: {
        type: 'object',
        properties: {
          url: {
            type: 'string',
            description: 'Full http:// or https:// URL to read.',
          },
          max_chars: {
            type: 'integer',
            description: 'Maximum characters to return (default 10000, max 20000).',
          },
        },
        required: ['url'],
      },
    },
  },
];

// ---------- Helpers ----------

function decodeEntities(str: string): string {
  return str
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&nbsp;/g, ' ')
    .replace(/&#(\d+);/g, (_m, n) => String.fromCharCode(Number(n)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, h) => String.fromCharCode(parseInt(h, 16)))
    .trim();
}

function stripTags(html: string): string {
  return decodeEntities(html.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();
}

interface SearchHit {
  title: string;
  url: string;
  snippet: string;
  pubDate?: string;
  source?: string;
}

function unwrapBingNewsUrl(rawLink: string): string {
  try {
    const u = new URL(rawLink);
    if (u.hostname.endsWith('bing.com') && u.pathname.includes('apiclick')) {
      const target = u.searchParams.get('url');
      if (target && (target.startsWith('http://') || target.startsWith('https://'))) {
        return target;
      }
    }
  } catch {
    // ignore
  }
  return rawLink;
}

function parseRssItems(xml: string, isBingNews = false): SearchHit[] {
  const hits: SearchHit[] = [];
  const itemRegex = /<item>([\s\S]*?)<\/item>/gi;
  let match: RegExpExecArray | null;

  const extractTag = (block: string, tag: string): string => {
    const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
    const m = block.match(re);
    return m ? decodeEntities(m[1]) : '';
  };

  while ((match = itemRegex.exec(xml)) !== null) {
    const block = match[1];
    const title = stripTags(extractTag(block, 'title'));
    const rawLink = extractTag(block, 'link');
    const url = isBingNews ? unwrapBingNewsUrl(rawLink) : rawLink;
    const snippet = stripTags(extractTag(block, 'description'));
    const pubDate = extractTag(block, 'pubDate');
    const source = stripTags(extractTag(block, 'News:Source') || extractTag(block, 'source'));

    if (title && url) {
      hits.push({ title, url, snippet, pubDate: pubDate || undefined, source: source || undefined });
    }
  }
  return hits;
}

function isBlockedPrivateHost(urlStr: string): string | null {
  try {
    const u = new URL(urlStr);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') {
      return 'Only http:// and https:// URLs are allowed.';
    }
    const host = u.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host === '127.0.0.1' ||
      host === '::1' ||
      host === '0.0.0.0' ||
      host.endsWith('.local') ||
      /^10\./.test(host) ||
      /^192\.168\./.test(host) ||
      /^169\.254\./.test(host) ||
      /^172\.(1[6-9]|2\d|3[01])\./.test(host)
    ) {
      return `Blocked private/local host "${host}" for security.`;
    }
    return null;
  } catch {
    return 'Invalid URL format.';
  }
}

async function searchBingWeb(query: string, limit: number): Promise<SearchHit[]> {
  const url = `https://www.bing.com/search?q=${encodeURIComponent(query)}&format=rss&count=${limit}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/rss+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Bing Web RSS HTTP ${res.status}`);
  const xml = await res.text();
  return parseRssItems(xml, false).slice(0, limit);
}

async function searchBingNews(query: string, limit: number): Promise<SearchHit[]> {
  const url = `https://www.bing.com/news/search?q=${encodeURIComponent(query)}&format=rss&mkt=en-US`;
  const res = await fetch(url, {
    headers: { 'User-Agent': BROWSER_UA, Accept: 'application/rss+xml, application/xml, text/xml' },
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Bing News RSS HTTP ${res.status}`);
  const xml = await res.text();
  return parseRssItems(xml, true).slice(0, limit);
}

async function searchWikipedia(query: string, limit: number): Promise<SearchHit[]> {
  const url = `https://en.wikipedia.org/w/api.php?action=query&list=search&format=json&srlimit=${limit}&srsearch=${encodeURIComponent(query)}`;
  const res = await fetch(url, {
    headers: { 'User-Agent': 'ModelMesh/1.0' },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) return [];
  const data = (await res.json()) as {
    query?: { search?: Array<{ title: string; snippet: string; timestamp?: string }> };
  };
  return (data.query?.search || []).map((item) => ({
    title: `${item.title} — Wikipedia`,
    url: `https://en.wikipedia.org/wiki/${encodeURIComponent(item.title.replace(/ /g, '_'))}`,
    snippet: stripTags(item.snippet || ''),
    pubDate: item.timestamp,
    source: 'Wikipedia',
  }));
}

function formatHits(hits: SearchHit[]): string {
  if (hits.length === 0) return 'No results found.';
  return hits
    .map((h, i) => {
      const meta = [h.source, h.pubDate].filter(Boolean).join(' · ');
      return `[${i + 1}] ${h.title}${meta ? ` (${meta})` : ''}\nURL: ${h.url}\n${h.snippet}`;
    })
    .join('\n\n');
}

function htmlToReadableText(html: string): { title: string; text: string } {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? stripTags(titleMatch[1]) : '';

  let cleaned = html
    .replace(/<script[\s\S]*?<\/script>/gi, ' ')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<noscript[\s\S]*?<\/noscript>/gi, ' ')
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<nav[\s\S]*?<\/nav>/gi, ' ')
    .replace(/<footer[\s\S]*?<\/footer>/gi, ' ')
    .replace(/<header[\s\S]*?<\/header>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  // Prefer <article> or <main> if substantial
  const articleMatch = cleaned.match(/<article[^>]*>([\s\S]*?)<\/article>/i);
  if (articleMatch && articleMatch[1].length > 400) {
    cleaned = articleMatch[1];
  } else {
    const mainMatch = cleaned.match(/<main[^>]*>([\s\S]*?)<\/main>/i);
    if (mainMatch && mainMatch[1].length > 400) {
      cleaned = mainMatch[1];
    }
  }

  // Preserve paragraph breaks
  cleaned = cleaned
    .replace(/<\/(p|div|section|li|h[1-6]|tr|blockquote)>/gi, '\n')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<[^>]+>/g, ' ');

  const text = decodeEntities(cleaned)
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n')
    .replace(/\n{3,}/g, '\n\n');

  return { title, text };
}

// ---------- Main Web Tool Executor ----------

export async function executeWebTool(
  name: string,
  rawArgs: Record<string, unknown>
): Promise<ToolExecutionResult> {
  try {
    if (name === 'web_search') {
      const query = String(rawArgs.query || '').trim();
      if (!query) return { ok: false, summary: 'Empty search query', output: 'Error: query is required.' };
      const maxResults = Math.min(12, Math.max(1, Number(rawArgs.max_results || 8)));

      let hits: SearchHit[] = [];
      try {
        hits = await searchBingWeb(query, maxResults);
      } catch {
        // Fallback to news + wikipedia
      }
      if (hits.length < 3) {
        const wiki = await searchWikipedia(query, Math.max(3, maxResults - hits.length)).catch(() => []);
        hits = [...hits, ...wiki].slice(0, maxResults);
      }

      return {
        ok: true,
        summary: `Found ${hits.length} web result(s) for "${query}"`,
        output: formatHits(hits),
      };
    }

    if (name === 'web_news') {
      const query = String(rawArgs.query || '').trim();
      if (!query) return { ok: false, summary: 'Empty news query', output: 'Error: query is required.' };
      const maxResults = Math.min(12, Math.max(1, Number(rawArgs.max_results || 8)));

      let hits: SearchHit[] = [];
      try {
        hits = await searchBingNews(query, maxResults);
      } catch {
        hits = await searchBingWeb(`${query} news`, maxResults).catch(() => []);
      }

      return {
        ok: true,
        summary: `Found ${hits.length} live news article(s) for "${query}"`,
        output: formatHits(hits),
      };
    }

    if (name === 'fetch_webpage') {
      const url = String(rawArgs.url || '').trim();
      const maxChars = Math.min(20_000, Math.max(1000, Number(rawArgs.max_chars || 10_000)));
      const blocked = isBlockedPrivateHost(url);
      if (blocked) {
        return { ok: false, summary: `Blocked URL`, output: `Error: ${blocked}` };
      }

      const res = await fetch(url, {
        headers: {
          'User-Agent': BROWSER_UA,
          Accept: 'text/html,application/xhtml+xml,text/plain,application/json;q=0.9,*/*;q=0.8',
          'Accept-Language': 'en-US,en;q=0.9',
        },
        redirect: 'follow',
        signal: AbortSignal.timeout(10_000),
      });

      if (!res.ok) {
        return {
          ok: false,
          summary: `HTTP ${res.status} fetching webpage`,
          output: `Error: Could not fetch ${url} (HTTP ${res.status} ${res.statusText}).`,
        };
      }

      const contentType = res.headers.get('content-type') || '';
      const rawBody = await res.text();
      if (contentType.includes('text/html') || rawBody.trimStart().startsWith('<')) {
        const { title, text } = htmlToReadableText(rawBody);
        const clipped = text.length > maxChars ? `${text.slice(0, maxChars)}\n\n... [truncated at ${maxChars} chars]` : text;
        return {
          ok: true,
          summary: `Read "${title || new URL(url).hostname}" (${clipped.length.toLocaleString()} chars)`,
          output: `${title ? `Title: ${title}\n` : ''}URL: ${res.url || url}\n\n${clipped}`,
        };
      }

      const clipped =
        rawBody.length > maxChars ? `${rawBody.slice(0, maxChars)}\n\n... [truncated at ${maxChars} chars]` : rawBody;
      return {
        ok: true,
        summary: `Fetched ${new URL(url).hostname} (${clipped.length.toLocaleString()} chars)`,
        output: `URL: ${res.url || url}\n\n${clipped}`,
      };
    }

    return { ok: false, summary: `Unknown web tool: ${name}`, output: `Error: Unknown tool "${name}"` };
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, summary: `${name} failed`, output: `Error: ${msg}` };
  }
}
