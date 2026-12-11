import fs from 'node:fs';
import path from 'node:path';
import { getIndexMeta, setIndexMeta } from './db.ts';
import { AI_MODELS_DIR } from './hardware.ts';

export const DEFAULT_WORKSPACE_DIR = path.join(AI_MODELS_DIR, 'Workspace');

export function getWorkspaceDir(): string {
  const meta = getIndexMeta();
  const dir = meta.runner_workspace_dir || DEFAULT_WORKSPACE_DIR;
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function setWorkspaceDir(newDir: string): string {
  const resolved = path.resolve(newDir.trim());
  fs.mkdirSync(resolved, { recursive: true });
  setIndexMeta('runner_workspace_dir', resolved);
  return resolved;
}

export function resolveSafePath(workspaceRoot: string, inputPath: string): string {
  const root = path.resolve(workspaceRoot);
  const cleaned = (inputPath || '.').trim() || '.';
  const candidate = path.isAbsolute(cleaned) ? path.resolve(cleaned) : path.resolve(root, cleaned);
  if (candidate !== root && !candidate.startsWith(root + path.sep)) {
    throw new Error(`Access denied: path "${inputPath}" is outside workspace "${root}"`);
  }
  return candidate;
}

export interface WorkspaceTreeItem {
  name: string;
  relPath: string;
  isDir: boolean;
  size: number;
  mtimeMs: number;
}

export function listWorkspaceFiles(workspaceRoot: string, relDir = '', maxEntries = 200): WorkspaceTreeItem[] {
  const root = path.resolve(workspaceRoot);
  fs.mkdirSync(root, { recursive: true });
  const target = resolveSafePath(root, relDir);
  if (!fs.existsSync(target)) return [];

  const out: WorkspaceTreeItem[] = [];
  function walk(dir: string, depth: number) {
    if (depth > 3 || out.length >= maxEntries) return;
    let entries: fs.Dirent[];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => {
      if (a.isDirectory() !== b.isDirectory()) return a.isDirectory() ? -1 : 1;
      return a.name.localeCompare(b.name);
    });
    for (const e of entries) {
      if (out.length >= maxEntries) break;
      if (e.name === '.DS_Store' || e.name === 'node_modules' || e.name === '.git') continue;
      const full = path.join(dir, e.name);
      const rel = path.relative(root, full);
      let size = 0;
      let mtimeMs = 0;
      try {
        const st = fs.statSync(full);
        size = st.size;
        mtimeMs = st.mtimeMs;
      } catch {
        // ignore
      }
      out.push({
        name: e.name,
        relPath: rel,
        isDir: e.isDirectory(),
        size,
        mtimeMs,
      });
      if (e.isDirectory()) walk(full, depth + 1);
    }
  }

  walk(target, 0);
  return out;
}

export function saveUploadedFileToWorkspace(
  workspaceRoot: string,
  filename: string,
  content: string,
  isBase64: boolean
): { relPath: string; size: number } {
  const safeName = path.basename(filename).replace(/[^a-zA-Z0-9._ -]/g, '_') || `upload-${Date.now()}`;
  const uploadsDir = path.join(path.resolve(workspaceRoot), 'uploads');
  fs.mkdirSync(uploadsDir, { recursive: true });
  const dest = path.join(uploadsDir, safeName);
  const buf = isBase64 ? Buffer.from(content, 'base64') : Buffer.from(content, 'utf8');
  fs.writeFileSync(dest, buf);
  return {
    relPath: path.relative(path.resolve(workspaceRoot), dest),
    size: buf.length,
  };
}

// ---------- OpenAI-Compatible Tool Definitions for ALL Local Models ----------

export const WORKSPACE_TOOLS = [
  {
    type: 'function',
    function: {
      name: 'list_directory',
      description: 'List files and folders inside the local workspace directory (or a subdirectory).',
      parameters: {
        type: 'object',
        properties: {
          path: {
            type: 'string',
            description: 'Relative path inside workspace (omit or "." for workspace root).',
          },
        },
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'read_file',
      description: 'Read a text/code file from the local workspace with line numbers.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path of the file inside the workspace.' },
          start_line: { type: 'integer', description: 'Optional 1-based start line.' },
          end_line: { type: 'integer', description: 'Optional 1-based end line (inclusive).' },
        },
        required: ['path'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'write_file',
      description: 'Create or overwrite a file in the local workspace. Automatically creates parent folders.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path of the file to write inside the workspace.' },
          content: { type: 'string', description: 'Full text content to write to the file.' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'append_file',
      description: 'Append text to the end of an existing or new file in the local workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path of the file inside the workspace.' },
          content: { type: 'string', description: 'Text to append.' },
        },
        required: ['path', 'content'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'edit_file',
      description: 'Replace an exact text target inside an existing file in the local workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path of the file inside the workspace.' },
          target: { type: 'string', description: 'Exact existing text to replace.' },
          replacement: { type: 'string', description: 'New replacement text.' },
        },
        required: ['path', 'target', 'replacement'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'search_files',
      description: 'Search for a text substring (case-insensitive) across files in the local workspace.',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Text substring to search for.' },
          path: { type: 'string', description: 'Optional subdirectory relative path.' },
        },
        required: ['query'],
      },
    },
  },
  {
    type: 'function',
    function: {
      name: 'delete_file',
      description: 'Delete a file inside the local workspace.',
      parameters: {
        type: 'object',
        properties: {
          path: { type: 'string', description: 'Relative path of the file to delete.' },
        },
        required: ['path'],
      },
    },
  },
];

export interface ToolExecutionResult {
  ok: boolean;
  summary: string;
  output: string;
  changedPath?: string;
}

export function executeWorkspaceTool(
  workspaceRoot: string,
  name: string,
  rawArgs: Record<string, unknown>
): ToolExecutionResult {
  try {
    const root = path.resolve(workspaceRoot);
    fs.mkdirSync(root, { recursive: true });

    switch (name) {
      case 'list_directory': {
        const rel = String(rawArgs.path || '');
        const items = listWorkspaceFiles(root, rel, 150);
        if (items.length === 0) {
          return { ok: true, summary: `Listed ${rel || '/'} (empty)`, output: '(Directory is empty)' };
        }
        const lines = items.map((i) => `${i.isDir ? '[DIR] ' : '[FILE]'} ${i.relPath} (${i.size} bytes)`);
        return {
          ok: true,
          summary: `Listed ${items.length} item(s) in ${rel || '/'}`,
          output: lines.join('\n'),
        };
      }

      case 'read_file': {
        const rel = String(rawArgs.path || '');
        const full = resolveSafePath(root, rel);
        if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
          return { ok: false, summary: `File not found: ${rel}`, output: `Error: File does not exist: ${rel}` };
        }
        const content = fs.readFileSync(full, 'utf8');
        const allLines = content.split(/\r?\n/);
        const start = Math.max(1, Number(rawArgs.start_line || 1));
        const end = Math.min(allLines.length, Number(rawArgs.end_line || start + 299));
        const slice = allLines.slice(start - 1, end).map((l, idx) => `${start + idx}: ${l}`);
        const truncated = end < allLines.length ? `\n... (${allLines.length - end} more lines)` : '';
        return {
          ok: true,
          summary: `Read ${rel} (lines ${start}-${end} of ${allLines.length})`,
          output: slice.join('\n') + truncated,
        };
      }

      case 'write_file': {
        const rel = String(rawArgs.path || '');
        const content = String(rawArgs.content ?? '');
        const full = resolveSafePath(root, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.writeFileSync(full, content, 'utf8');
        const bytes = Buffer.byteLength(content, 'utf8');
        return {
          ok: true,
          summary: `Wrote ${rel} (${bytes.toLocaleString()} bytes)`,
          output: `Successfully wrote ${bytes} bytes to ${path.relative(root, full)}.`,
          changedPath: path.relative(root, full),
        };
      }

      case 'append_file': {
        const rel = String(rawArgs.path || '');
        const content = String(rawArgs.content ?? '');
        const full = resolveSafePath(root, rel);
        fs.mkdirSync(path.dirname(full), { recursive: true });
        fs.appendFileSync(full, content, 'utf8');
        const bytes = Buffer.byteLength(content, 'utf8');
        return {
          ok: true,
          summary: `Appended ${bytes.toLocaleString()} bytes to ${rel}`,
          output: `Successfully appended ${bytes} bytes to ${path.relative(root, full)}.`,
          changedPath: path.relative(root, full),
        };
      }

      case 'edit_file': {
        const rel = String(rawArgs.path || '');
        const target = String(rawArgs.target ?? '');
        const replacement = String(rawArgs.replacement ?? '');
        const full = resolveSafePath(root, rel);
        if (!fs.existsSync(full)) {
          return { ok: false, summary: `File not found: ${rel}`, output: `Error: File does not exist: ${rel}` };
        }
        const existing = fs.readFileSync(full, 'utf8');
        if (!target || !existing.includes(target)) {
          return {
            ok: false,
            summary: `Target text not found in ${rel}`,
            output: `Error: Exact target text was not found in ${rel}. Read the file first to verify exact text.`,
          };
        }
        const updated = existing.replace(target, replacement);
        fs.writeFileSync(full, updated, 'utf8');
        return {
          ok: true,
          summary: `Edited ${rel}`,
          output: `Successfully updated ${path.relative(root, full)}.`,
          changedPath: path.relative(root, full),
        };
      }

      case 'search_files': {
        const query = String(rawArgs.query || '').toLowerCase();
        const rel = String(rawArgs.path || '');
        if (!query) return { ok: false, summary: 'Empty search query', output: 'Error: query is required.' };
        const items = listWorkspaceFiles(root, rel, 250).filter((i) => !i.isDir && i.size < 2 * 1024 * 1024);
        const matches: string[] = [];
        for (const item of items) {
          if (matches.length >= 60) break;
          const full = path.join(root, item.relPath);
          try {
            const text = fs.readFileSync(full, 'utf8');
            const lines = text.split(/\r?\n/);
            for (let i = 0; i < lines.length; i++) {
              if (lines[i].toLowerCase().includes(query)) {
                matches.push(`${item.relPath}:${i + 1}: ${lines[i].trim().slice(0, 180)}`);
                if (matches.length >= 60) break;
              }
            }
          } catch {
            // skip binary/unreadable files
          }
        }
        return {
          ok: true,
          summary: `Found ${matches.length} match(es) for "${rawArgs.query}"`,
          output: matches.length > 0 ? matches.join('\n') : 'No matches found.',
        };
      }

      case 'delete_file': {
        const rel = String(rawArgs.path || '');
        const full = resolveSafePath(root, rel);
        if (!fs.existsSync(full) || fs.statSync(full).isDirectory()) {
          return { ok: false, summary: `File not found: ${rel}`, output: `Error: File does not exist: ${rel}` };
        }
        fs.unlinkSync(full);
        return {
          ok: true,
          summary: `Deleted ${rel}`,
          output: `Successfully deleted ${path.relative(root, full)}.`,
          changedPath: path.relative(root, full),
        };
      }

      default:
        return { ok: false, summary: `Unknown tool: ${name}`, output: `Error: Unknown tool "${name}"` };
    }
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return { ok: false, summary: `${name} failed`, output: `Error: ${msg}` };
  }
}

/**
 * Fallback parser for local models that emit `<tool_call>{...}</tool_call>` in plain text
 * instead of structured OpenAI `tool_calls`.
 */
export function extractTextToolCalls(
  text: string
): Array<{ id: string; name: string; arguments: Record<string, unknown> }> {
  const out: Array<{ id: string; name: string; arguments: Record<string, unknown> }> = [];
  const regex = /<tool_call>\s*([\s\S]*?)\s*<\/tool_call>/gi;
  let m: RegExpExecArray | null;
  let idx = 0;
  while ((m = regex.exec(text)) !== null) {
    try {
      const parsed = JSON.parse(m[1]);
      if (parsed && typeof parsed.name === 'string') {
        out.push({
          id: `text_tc_${Date.now()}_${idx++}`,
          name: parsed.name,
          arguments: (parsed.arguments && typeof parsed.arguments === 'object' ? parsed.arguments : {}) as Record<
            string,
            unknown
          >,
        });
      }
    } catch {
      // ignore malformed JSON
    }
  }
  return out;
}
