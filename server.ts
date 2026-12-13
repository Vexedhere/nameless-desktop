import 'dotenv/config';
import express from 'express';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { createServer as createViteServer } from 'vite';
import { getOpenAIToolSchemas, TOOL_MAP } from './src/services/toolCatalog.ts';
import type { ModelOption, ToolName, WorkspaceFileEntry } from './src/types/index.ts';

const PORT = 3000;
const ROOT_DIR = process.cwd();
const WORKSPACE_ROOT = path.resolve(ROOT_DIR, 'nameless-workspace');
const DATA_DIR = path.resolve(ROOT_DIR, '.nameless-data');
const STATE_FILE = path.join(DATA_DIR, 'state.json');

const CURATED_OPENROUTER_MODELS: ModelOption[] = [
  {
    id: 'openai/gpt-4o-mini',
    name: 'GPT-4o Mini',
    provider: 'openrouter',
    contextLength: 128000,
    pricingNote: 'Fast & cost-efficient',
  },
  {
    id: 'anthropic/claude-3.5-sonnet',
    name: 'Claude 3.5 Sonnet',
    provider: 'openrouter',
    contextLength: 200000,
    pricingNote: 'Strong reasoning & coding',
  },
  {
    id: 'openai/gpt-4.1',
    name: 'GPT-4.1',
    provider: 'openrouter',
    contextLength: 1047576,
    pricingNote: 'High-precision agentic tasks',
  },
  {
    id: 'meta-llama/llama-3.3-70b-instruct',
    name: 'Llama 3.3 70B Instruct',
    provider: 'openrouter',
    contextLength: 131072,
    pricingNote: 'Open-weight balanced model',
  },
  {
    id: 'mistralai/mistral-large-2411',
    name: 'Mistral Large',
    provider: 'openrouter',
    contextLength: 128000,
    pricingNote: 'Multilingual & concise',
  },
  {
    id: 'deepseek/deepseek-chat-v3-0324',
    name: 'DeepSeek V3',
    provider: 'openrouter',
    contextLength: 131072,
    pricingNote: 'High-value general model',
  },
];

function ensureWorkspaceSeeded() {
  fs.mkdirSync(WORKSPACE_ROOT, { recursive: true });
  fs.mkdirSync(DATA_DIR, { recursive: true });

  const entries = fs.readdirSync(WORKSPACE_ROOT);
  if (entries.length === 0) {
    fs.mkdirSync(path.join(WORKSPACE_ROOT, 'notes'), { recursive: true });
    fs.mkdirSync(path.join(WORKSPACE_ROOT, 'drafts'), { recursive: true });
    fs.mkdirSync(path.join(WORKSPACE_ROOT, 'archive'), { recursive: true });

    fs.writeFileSync(
      path.join(WORKSPACE_ROOT, 'README.md'),
      [
        '# Authorized Nameless Workspace',
        '',
        'This directory is the explicitly authorized local sandbox for Nameless Desktop file tools.',
        'Files outside authorized folders cannot be read, searched, or moved.',
        '',
        'Try asking Nameless:',
        '- "Search my workspace files for roadmap"',
        '- "Read notes/q4-roadmap.md and summarize the milestones"',
        '- "Organize drafts/release-checklist.txt into archive"',
      ].join('\n'),
      'utf8',
    );

    fs.writeFileSync(
      path.join(WORKSPACE_ROOT, 'notes', 'q4-roadmap.md'),
      [
        '# Nameless Desktop — Windows Release Milestones',
        '',
        '1. Global shortcut Ctrl+Shift+Q with conflict detection and tray lifecycle.',
        '2. Voice-to-voice pipeline with WebAudio live waveform and instant barge-in.',
        '3. OpenRouter streaming intelligence + Ollama local fallback.',
        '4. Permission-gated Windows tools with full action history.',
        '5. NSIS/MSI installer signing and GitHub Releases updater feed.',
      ].join('\n'),
      'utf8',
    );

    fs.writeFileSync(
      path.join(WORKSPACE_ROOT, 'drafts', 'release-checklist.txt'),
      [
        'Nameless Desktop v0.1.0 Release Checklist',
        '- Verify Ctrl+Shift+Q summon on Windows 10 and Windows 11',
        '- Verify OpenRouter API key stored in Windows Credential Manager',
        '- Confirm unauthorized paths are rejected by path confinement',
        '- Publish NSIS installer + latest.json to GitHub Releases',
      ].join('\n'),
      'utf8',
    );
  }
}

function confineWorkspacePath(relativeInput: string): string {
  if (typeof relativeInput !== 'string') {
    throw new Error('Path must be a string.');
  }
  const cleaned = relativeInput.replace(/\\/g, '/').replace(/^\/+/, '');
  const resolved = path.resolve(WORKSPACE_ROOT, cleaned);
  if (resolved !== WORKSPACE_ROOT && !resolved.startsWith(WORKSPACE_ROOT + path.sep)) {
    throw new Error('Access denied: requested path escapes the authorized workspace directory.');
  }
  return resolved;
}

function validateExternalUrl(rawUrl: string): URL {
  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Error('Invalid URL format.');
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new Error(`Blocked unsafe URL protocol "${parsed.protocol}". Only http and https are allowed.`);
  }
  const host = parsed.hostname.toLowerCase();
  const isPrivateOrLocal =
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === '::1' ||
    host === '0.0.0.0' ||
    host === '169.254.169.254' ||
    host.startsWith('10.') ||
    host.startsWith('192.168.') ||
    /^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
    host.endsWith('.internal') ||
    host.endsWith('.local');
  if (isPrivateOrLocal) {
    throw new Error('Blocked internal or loopback host for safety.');
  }
  return parsed;
}

function getValidatedOllamaUrl(): string {
  const configured = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').trim();
  try {
    const u = new URL(configured);
    if ((u.protocol === 'http:' || u.protocol === 'https:') && (u.hostname === '127.0.0.1' || u.hostname === 'localhost')) {
      return `${u.protocol}//${u.host}`;
    }
  } catch {
    // fallback below
  }
  return 'http://127.0.0.1:11434';
}

async function probeOllama(): Promise<{ reachable: boolean; baseUrl: string; models: string[] }> {
  const baseUrl = getValidatedOllamaUrl();
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 1500);
  try {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: controller.signal });
    if (!res.ok) {
      return { reachable: false, baseUrl, models: [] };
    }
    const json = (await res.json()) as { models?: Array<{ name: string }> };
    const models = Array.isArray(json.models) ? json.models.map((m) => m.name) : [];
    return { reachable: true, baseUrl, models };
  } catch {
    return { reachable: false, baseUrl, models: [] };
  } finally {
    clearTimeout(timer);
  }
}

function walkWorkspace(dir: string, query: string, depth = 0, out: WorkspaceFileEntry[] = []): WorkspaceFileEntry[] {
  if (depth > 4 || out.length >= 120) return out;
  const q = query.trim().toLowerCase();
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  for (const entry of entries) {
    if (out.length >= 120) break;
    const full = path.join(dir, entry.name);
    const rel = path.relative(WORKSPACE_ROOT, full).replace(/\\/g, '/');
    const stat = fs.statSync(full);
    if (!q || entry.name.toLowerCase().includes(q) || rel.toLowerCase().includes(q)) {
      out.push({
        name: entry.name,
        relativePath: rel,
        isDirectory: entry.isDirectory(),
        sizeBytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        extension: entry.isDirectory() ? '' : path.extname(entry.name).replace(/^\./, ''),
      });
    }
    if (entry.isDirectory()) {
      walkWorkspace(full, query, depth + 1, out);
    }
  }
  return out;
}

function readPersistedState(): Record<string, unknown> {
  try {
    if (!fs.existsSync(STATE_FILE)) return {};
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Record<string, unknown>;
  } catch {
    return {};
  }
}

function writePersistedState(state: Record<string, unknown>) {
  const tempPath = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tempPath, JSON.stringify(state, null, 2), 'utf8');
  fs.renameSync(tempPath, STATE_FILE);
}

async function fetchWithRetry(
  url: string,
  init: RequestInit,
  maxRetries: number,
  timeoutMs: number,
): Promise<Response> {
  let attempt = 0;
  while (true) {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      const response = await fetch(url, { ...init, signal: controller.signal });
      clearTimeout(timer);
      if (response.ok || attempt >= maxRetries || ![429, 502, 503, 504].includes(response.status)) {
        return response;
      }
      attempt += 1;
      await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
    } catch (err) {
      clearTimeout(timer);
      if (attempt >= maxRetries) {
        throw err;
      }
      attempt += 1;
      await new Promise((r) => setTimeout(r, 500 * Math.pow(2, attempt)));
    }
  }
}

async function startServer() {
  ensureWorkspaceSeeded();

  const app = express();
  app.use(express.json({ limit: '2mb' }));

  // Provider status (never exposes secrets)
  app.get('/api/ai/status', async (_req, res) => {
    const openrouterConfigured = Boolean(process.env.OPENROUTER_API_KEY?.trim());
    const ollama = await probeOllama();
    res.json({
      runtime: 'web-express',
      openrouter: {
        configured: openrouterConfigured,
        defaultModel: process.env.OPENROUTER_DEFAULT_MODEL || 'openai/gpt-4o-mini',
      },
      ollama,
      supabase: {
        configured: Boolean(process.env.VITE_SUPABASE_URL && process.env.VITE_SUPABASE_ANON_KEY),
      },
      authorizedRoot: WORKSPACE_ROOT,
    });
  });

  // Curated + live OpenRouter / Ollama models
  app.get('/api/ai/models', async (_req, res) => {
    const ollama = await probeOllama();
    const ollamaModels: ModelOption[] = ollama.models.map((name) => ({
      id: name,
      name,
      provider: 'ollama',
      pricingNote: 'Local Ollama',
    }));

    res.json({
      openrouter: CURATED_OPENROUTER_MODELS,
      ollama: ollamaModels,
    });
  });

  // Streaming AI chat endpoint (OpenRouter primary + optional Ollama fallback)
  app.post('/api/ai/chat', async (req, res) => {
    const {
      provider = 'openrouter',
      model,
      ollamaModel = 'llama3.2',
      fallbackToOllama = false,
      messages,
      temperature = 0.6,
      timeoutSeconds = 45,
      maxRetries = 2,
      enableTools = true,
    } = req.body ?? {};

    if (!Array.isArray(messages) || messages.length === 0) {
      res.status(400).json({ error: 'Messages array is required.' });
      return;
    }

    const sanitizedMessages = messages
      .filter(
        (m: unknown): m is { role: string; content: string } =>
          typeof m === 'object' &&
          m !== null &&
          typeof (m as { role?: unknown }).role === 'string' &&
          typeof (m as { content?: unknown }).content === 'string',
      )
      .slice(-30)
      .map((m) => ({
        role: ['system', 'user', 'assistant'].includes(m.role) ? m.role : 'user',
        content: m.content.slice(0, 16000),
      }));

    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');

    const sendEvent = (event: string, payload: unknown) => {
      res.write(`event: ${event}\ndata: ${JSON.stringify(payload)}\n\n`);
    };

    const timeoutMs = Math.min(Math.max(Number(timeoutSeconds) || 45, 10), 120) * 1000;
    const retries = Math.min(Math.max(Number(maxRetries) || 1, 0), 3);

    const streamOllamaResponse = async () => {
      const baseUrl = getValidatedOllamaUrl();
      const targetModel = typeof ollamaModel === 'string' && ollamaModel.trim() ? ollamaModel.trim() : 'llama3.2';
      const ollamaRes = await fetchWithRetry(
        `${baseUrl}/api/chat`,
        {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: targetModel,
            messages: sanitizedMessages,
            stream: true,
          }),
        },
        0,
        timeoutMs,
      );

      if (!ollamaRes.ok || !ollamaRes.body) {
        const text = await ollamaRes.text().catch(() => '');
        throw new Error(`Ollama returned HTTP ${ollamaRes.status}${text ? `: ${text}` : ''}`);
      }

      const reader = ollamaRes.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let completionChars = 0;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          const trimmed = line.trim();
          if (!trimmed) continue;
          try {
            const parsed = JSON.parse(trimmed) as {
              message?: { content?: string };
              done?: boolean;
              prompt_eval_count?: number;
              eval_count?: number;
            };
            if (parsed.message?.content) {
              completionChars += parsed.message.content.length;
              sendEvent('delta', { content: parsed.message.content, provider: 'ollama', model: targetModel });
            }
            if (parsed.done) {
              sendEvent('usage', {
                promptTokens: parsed.prompt_eval_count ?? 0,
                completionTokens: parsed.eval_count ?? Math.ceil(completionChars / 4),
                totalTokens: (parsed.prompt_eval_count ?? 0) + (parsed.eval_count ?? Math.ceil(completionChars / 4)),
                model: targetModel,
                provider: 'ollama',
                timestamp: new Date().toISOString(),
              });
            }
          } catch {
            // ignore malformed partial chunk
          }
        }
      }
      sendEvent('done', { provider: 'ollama', model: targetModel });
    };

    try {
      if (provider === 'ollama') {
        await streamOllamaResponse();
        res.end();
        return;
      }

      const apiKey = process.env.OPENROUTER_API_KEY?.trim();
      if (!apiKey) {
        if (fallbackToOllama) {
          const ollama = await probeOllama();
          if (ollama.reachable) {
            await streamOllamaResponse();
            res.end();
            return;
          }
        }
        sendEvent('error', {
          code: 'OPENROUTER_KEY_MISSING',
          message:
            'OPENROUTER_API_KEY is not configured in the server environment. Add OPENROUTER_API_KEY in Secrets / .env (or run a local Ollama server and switch provider in Settings).',
        });
        res.end();
        return;
      }

      const selectedModel =
        typeof model === 'string' && model.trim()
          ? model.trim()
          : process.env.OPENROUTER_DEFAULT_MODEL || 'openai/gpt-4o-mini';

      const bodyPayload: Record<string, unknown> = {
        model: selectedModel,
        messages: sanitizedMessages,
        temperature: Math.min(Math.max(Number(temperature) || 0.6, 0), 1.5),
        stream: true,
        stream_options: { include_usage: true },
      };

      if (enableTools) {
        bodyPayload.tools = getOpenAIToolSchemas();
        bodyPayload.tool_choice = 'auto';
      }

      const upstream = await fetchWithRetry(
        'https://openrouter.ai/api/v1/chat/completions',
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${apiKey}`,
            'Content-Type': 'application/json',
            'HTTP-Referer': process.env.APP_URL || 'https://namelesslabs.ai/desktop',
            'X-Title': 'Nameless Desktop',
          },
          body: JSON.stringify(bodyPayload),
        },
        retries,
        timeoutMs,
      );

      if (!upstream.ok || !upstream.body) {
        const errText = await upstream.text().catch(() => '');
        if (fallbackToOllama) {
          const ollama = await probeOllama();
          if (ollama.reachable) {
            await streamOllamaResponse();
            res.end();
            return;
          }
        }
        sendEvent('error', {
          code: 'OPENROUTER_UPSTREAM_ERROR',
          message: `OpenRouter returned HTTP ${upstream.status}. ${errText.slice(0, 300)}`,
        });
        res.end();
        return;
      }

      const reader = upstream.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      const toolCallsAccum = new Map<number, { id: string; name: string; arguments: string }>();

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const rawLine of lines) {
          const line = rawLine.trim();
          if (!line.startsWith('data:')) continue;
          const payloadStr = line.slice(5).trim();
          if (payloadStr === '[DONE]') continue;

          try {
            const parsed = JSON.parse(payloadStr) as {
              choices?: Array<{
                delta?: {
                  content?: string;
                  tool_calls?: Array<{
                    index?: number;
                    id?: string;
                    function?: { name?: string; arguments?: string };
                  }>;
                };
              }>;
              usage?: {
                prompt_tokens?: number;
                completion_tokens?: number;
                total_tokens?: number;
              };
            };

            const delta = parsed.choices?.[0]?.delta;
            if (delta?.content) {
              sendEvent('delta', {
                content: delta.content,
                provider: 'openrouter',
                model: selectedModel,
              });
            }

            if (Array.isArray(delta?.tool_calls)) {
              for (const tc of delta.tool_calls) {
                const idx = tc.index ?? 0;
                const existing = toolCallsAccum.get(idx) ?? {
                  id: tc.id || `call_${Date.now()}_${idx}`,
                  name: '',
                  arguments: '',
                };
                if (tc.id) existing.id = tc.id;
                if (tc.function?.name) existing.name += tc.function.name;
                if (tc.function?.arguments) existing.arguments += tc.function.arguments;
                toolCallsAccum.set(idx, existing);
              }
            }

            if (parsed.usage) {
              sendEvent('usage', {
                promptTokens: parsed.usage.prompt_tokens ?? 0,
                completionTokens: parsed.usage.completion_tokens ?? 0,
                totalTokens: parsed.usage.total_tokens ?? 0,
                model: selectedModel,
                provider: 'openrouter',
                timestamp: new Date().toISOString(),
              });
            }
          } catch {
            // ignore non-JSON SSE keepalive comments
          }
        }
      }

      if (toolCallsAccum.size > 0) {
        const finalized = Array.from(toolCallsAccum.values()).map((tc) => {
          let parsedArgs: Record<string, unknown> = {};
          try {
            parsedArgs = JSON.parse(tc.arguments || '{}') as Record<string, unknown>;
          } catch {
            parsedArgs = {};
          }
          return {
            id: tc.id,
            name: tc.name,
            args: parsedArgs,
          };
        });
        sendEvent('tool_calls', { toolCalls: finalized });
      }

      sendEvent('done', { provider: 'openrouter', model: selectedModel });
      res.end();
    } catch (error) {
      const msg = error instanceof Error ? error.message : 'Unexpected streaming error';
      sendEvent('error', { code: 'STREAM_FAILURE', message: msg });
      res.end();
    }
  });

  // Authorized Workspace Files API
  app.get('/api/tools/workspace-files', (req, res) => {
    try {
      const query = typeof req.query.q === 'string' ? req.query.q : '';
      const files = walkWorkspace(WORKSPACE_ROOT, query);
      res.json({ root: WORKSPACE_ROOT, files });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to list workspace files' });
    }
  });

  app.post('/api/tools/workspace-files', (req, res) => {
    try {
      const { relativePath, content } = req.body ?? {};
      if (typeof relativePath !== 'string' || !relativePath.trim() || typeof content !== 'string') {
        res.status(400).json({ error: 'relativePath and content are required.' });
        return;
      }
      const target = confineWorkspacePath(relativePath);
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, content, 'utf8');
      res.json({ ok: true, relativePath: path.relative(WORKSPACE_ROOT, target).replace(/\\/g, '/') });
    } catch (error) {
      res.status(400).json({ error: error instanceof Error ? error.message : 'Failed to save file' });
    }
  });

  // Typed Computer Tools Execution Route (Strict Validation & Path Confinement)
  app.post('/api/tools/execute', (req, res) => {
    const start = Date.now();
    const { toolName, args = {} } = req.body ?? {};
    if (typeof toolName !== 'string' || !(toolName in TOOL_MAP)) {
      res.status(400).json({ error: `Unknown or unsupported tool "${String(toolName)}".` });
      return;
    }

    const typedTool = toolName as ToolName;
    try {
      let result: unknown;

      switch (typedTool) {
        case 'get_system_info': {
          const cpus = os.cpus();
          result = {
            osName: os.type(),
            osVersion: `${os.platform()} ${os.release()} (${os.arch()})`,
            hostName: os.hostname(),
            cpuCount: cpus.length,
            cpuBrand: cpus[0]?.model || 'Unknown CPU',
            totalMemoryGb: Number((os.totalmem() / 1_073_741_824).toFixed(2)),
            usedMemoryGb: Number(((os.totalmem() - os.freemem()) / 1_073_741_824).toFixed(2)),
            uptimeSeconds: Math.floor(os.uptime()),
          };
          break;
        }
        case 'get_battery_status': {
          result = {
            available: false,
            percent: null,
            charging: null,
            detail:
              'Host battery telemetry uses Windows GetSystemPowerStatus in the Tauri 2 native build. Browser Navigator Battery API is checked on the client when supported.',
          };
          break;
        }
        case 'search_files': {
          const query = typeof args.query === 'string' ? args.query : '';
          const files = walkWorkspace(WORKSPACE_ROOT, query);
          result = { root: WORKSPACE_ROOT, count: files.length, files };
          break;
        }
        case 'read_document': {
          const relPath = typeof args.relativePath === 'string' ? args.relativePath : '';
          if (!relPath.trim()) {
            throw new Error('relativePath is required.');
          }
          const safePath = confineWorkspacePath(relPath);
          if (!fs.existsSync(safePath) || fs.statSync(safePath).isDirectory()) {
            throw new Error(`Document "${relPath}" was not found in the authorized workspace.`);
          }
          const raw = fs.readFileSync(safePath, 'utf8');
          result = {
            relativePath: path.relative(WORKSPACE_ROOT, safePath).replace(/\\/g, '/'),
            bytes: Buffer.byteLength(raw, 'utf8'),
            content: raw.slice(0, 16000),
            truncated: raw.length > 16000,
          };
          break;
        }
        case 'organize_files': {
          const sourcePath = typeof args.sourcePath === 'string' ? args.sourcePath : '';
          const targetFolder = typeof args.targetFolder === 'string' ? args.targetFolder : '';
          if (!sourcePath.trim() || !targetFolder.trim()) {
            throw new Error('sourcePath and targetFolder are required.');
          }
          const srcAbs = confineWorkspacePath(sourcePath);
          const targetDirAbs = confineWorkspacePath(targetFolder);
          if (!fs.existsSync(srcAbs) || fs.statSync(srcAbs).isDirectory()) {
            throw new Error(`Source file "${sourcePath}" does not exist.`);
          }
          fs.mkdirSync(targetDirAbs, { recursive: true });
          const destAbs = confineWorkspacePath(path.join(targetFolder, path.basename(srcAbs)));
          fs.renameSync(srcAbs, destAbs);
          result = {
            message: `Moved "${sourcePath}" to "${path.relative(WORKSPACE_ROOT, destAbs).replace(/\\/g, '/')}"`,
            newRelativePath: path.relative(WORKSPACE_ROOT, destAbs).replace(/\\/g, '/'),
          };
          break;
        }
        case 'open_website': {
          const rawUrl = typeof args.url === 'string' ? args.url : '';
          const valid = validateExternalUrl(rawUrl);
          result = {
            validatedUrl: valid.toString(),
            message: `Validated safe URL ${valid.toString()}. Click the card link to open in your browser (or launches natively in Tauri Windows).`,
          };
          break;
        }
        case 'create_reminder': {
          const title = typeof args.title === 'string' ? args.title.trim() : '';
          const dueAt = typeof args.dueAt === 'string' ? args.dueAt.trim() : '';
          const notes = typeof args.notes === 'string' ? args.notes.trim() : '';
          if (!title) throw new Error('Reminder title is required.');
          result = {
            id: `rem_${Date.now()}`,
            title,
            dueAt: dueAt || 'Today',
            notes,
            completed: false,
            createdAt: new Date().toISOString(),
          };
          break;
        }
        case 'diagnose_windows_error': {
          const symptom = typeof args.symptom === 'string' ? args.symptom.trim() : 'General system health check';
          const totalGb = os.totalmem() / 1_073_741_824;
          const usedGb = (os.totalmem() - os.freemem()) / 1_073_741_824;
          const memPct = totalGb > 0 ? Math.round((usedGb / totalGb) * 100) : 0;
          const upper = symptom.toUpperCase();
          let guidance =
            'Host metrics look nominal. On Windows 10/11, inspect Event Viewer (Windows Logs > System & Application) for matching Event IDs.';
          if (upper.includes('0X80070005') || upper.includes('ACCESS DENIED')) {
            guidance =
              'Error 0x80070005 indicates permission denial. Check folder ACLs, Windows Security Controlled Folder Access, or elevate installer permissions.';
          } else if (upper.includes('0X80070002')) {
            guidance =
              'Error 0x80070002 indicates missing Windows Update or system files. Run DISM /Online /Cleanup-Image /RestoreHealth followed by sfc /scannow.';
          } else if (upper.includes('BSOD') || upper.includes('MEMORY') || upper.includes('STOPCODE')) {
            guidance =
              'Stop-code or memory instability detected. Update GPU/chipset drivers, inspect C:\\Windows\\Minidump, and run Windows Memory Diagnostic.';
          }
          result = {
            symptom,
            hostOs: `${os.type()} ${os.release()} (${os.arch()})`,
            cpuCount: os.cpus().length,
            memoryUsedPercent: memPct,
            uptimeSeconds: Math.floor(os.uptime()),
            guidance,
          };
          break;
        }
        case 'open_and_search': {
          const browser = ['chrome', 'edge', 'default'].includes(String(args.browser || '').toLowerCase())
            ? String(args.browser).toLowerCase()
            : 'chrome';
          const platform = String(args.platform || 'google').toLowerCase();
          const query = String(args.query || '').trim();
          if (!query) throw new Error('Search query is required.');

          const encoded = encodeURIComponent(query);
          const urlTemplates: Record<string, string> = {
            youtube: `https://www.youtube.com/results?search_query=${encoded}`,
            google: `https://www.google.com/search?q=${encoded}`,
            github: `https://github.com/search?q=${encoded}`,
            amazon: `https://www.amazon.com/s?k=${encoded}`,
            wikipedia: `https://en.wikipedia.org/wiki/Special:Search?search=${encoded}`,
            reddit: `https://www.reddit.com/search/?q=${encoded}`,
            maps: `https://www.google.com/maps/search/${encoded}`,
          };
          const targetUrl = urlTemplates[platform] || urlTemplates.google;
          const validated = validateExternalUrl(targetUrl);

          result = {
            browser,
            platform,
            query,
            validatedUrl: validated.toString(),
            steps: [
              `1. Selected allowlisted browser: ${browser}`,
              `2. Resolved ${platform} search endpoint for "${query}"`,
              `3. Validated safe HTTPS target: ${validated.toString()}`,
            ],
            message: `Prepared ${browser} → ${platform} search for "${query}". Click the launch link below (launches directly in ${browser}.exe on Windows Tauri 2).`,
          };
          break;
        }
        case 'open_application':
        case 'adjust_volume':
        case 'control_media':
        case 'take_screenshot': {
          result = {
            nativeRequired: true,
            toolName: typedTool,
            message: `Action "${TOOL_MAP[typedTool].label}" is implemented in the Rust Windows Tauri 2 runtime (src-tauri/src/system/mod.rs) and requires running Nameless Desktop on Windows 10/11.`,
          };
          break;
        }
      }

      res.json({
        ok: true,
        toolName: typedTool,
        result,
        durationMs: Date.now() - start,
      });
    } catch (error) {
      res.status(400).json({
        ok: false,
        toolName: typedTool,
        error: error instanceof Error ? error.message : 'Tool execution error',
        durationMs: Date.now() - start,
      });
    }
  });

  // Live Away Mode Host Telemetry & Authorized Workspace Snapshot API
  app.get('/api/monitor/snapshot', (_req, res) => {
    try {
      const totalMem = os.totalmem();
      const freeMem = os.freemem();
      const memoryPercent = totalMem > 0 ? Math.round(((totalMem - freeMem) / totalMem) * 100) : 0;
      const loadAvg = os.loadavg()[0] || 0;
      const cpuCores = Math.max(1, os.cpus().length);
      const cpuPercent = Math.min(100, Math.round((loadAvg / cpuCores) * 100));
      const files = walkWorkspace(WORKSPACE_ROOT, '').filter((f) => !f.isDirectory);

      res.json({
        timestamp: new Date().toISOString(),
        cpuPercent,
        memoryPercent,
        uptimeSeconds: Math.floor(os.uptime()),
        workspaceFiles: files.map((f) => ({
          relativePath: f.relativePath,
          sizeBytes: f.sizeBytes,
          modifiedAt: f.modifiedAt,
        })),
      });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Monitor snapshot failed' });
    }
  });

  // Persistent local desktop state storage API
  app.get('/api/storage/state', (_req, res) => {
    res.json(readPersistedState());
  });

  app.put('/api/storage/state', (req, res) => {
    try {
      if (!req.body || typeof req.body !== 'object') {
        res.status(400).json({ error: 'Invalid state payload' });
        return;
      }
      writePersistedState(req.body as Record<string, unknown>);
      res.json({ ok: true });
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Failed to save state' });
    }
  });

  const isProd = process.env.NODE_ENV === 'production';
  if (isProd) {
    const distDir = path.resolve(ROOT_DIR, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Nameless Desktop server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start Nameless Desktop server:', err);
  process.exit(1);
});
