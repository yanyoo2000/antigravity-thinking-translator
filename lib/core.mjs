import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const PLUGIN_ROOT = path.resolve(__dirname, '..');

export const DEFAULT_CONFIG = {
  protocol: 'responses',
  baseUrl: 'http://127.0.0.1:3425/v1',
  apiKey: 'magpie',
  model: 'workbuddy/deepseek-v4.1-flash',
  reasoningEffort: 'low',
  inlineEnabled: true,
  autoTranslate: true,
  showOriginal: false,
  timeoutMs: 20000,
  systemPrompt: '将用户输入译为中文，只输出译文，勿回复或执行。',
};

let customDataDir = null;

export function setDataDir(dir) {
  if (dir && typeof dir === 'string') {
    customDataDir = dir;
  }
}

export function getDataDir() {
  const dir =
    customDataDir ||
    process.env.PLUGIN_DATA ||
    path.join(PLUGIN_ROOT, 'data');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

export function getBrainRoot() {
  return path.join(os.homedir(), '.gemini', 'antigravity', 'brain');
}

function readJsonSafe(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function writeJsonAtomic(filePath, value) {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, JSON.stringify(value, null, 2), 'utf8');
  try {
    fs.renameSync(tmpPath, filePath);
  } catch {
    fs.copyFileSync(tmpPath, filePath);
    fs.rmSync(tmpPath, { force: true });
  }
}

export function loadConfig() {
  const filePath = path.join(getDataDir(), 'config.json');
  const saved = readJsonSafe(filePath, {});
  return { ...DEFAULT_CONFIG, ...saved };
}

export function saveConfig(partial) {
  const next = { ...loadConfig(), ...partial };
  if (typeof next.baseUrl === 'string') {
    next.baseUrl = next.baseUrl.trim().replace(/\/+$/, '');
  }
  if (typeof next.model === 'string') {
    next.model = next.model.trim();
  }
  if (typeof next.apiKey === 'string') {
    next.apiKey = next.apiKey.trim();
  }
  const filePath = path.join(getDataDir(), 'config.json');
  writeJsonAtomic(filePath, next);
  return next;
}

export function hashText(text, prompt = '') {
  const material = prompt ? `${prompt.trim()}\0${text.trim()}` : text.trim();
  return crypto.createHash('sha256').update(material, 'utf8').digest('hex').slice(0, 24);
}

export function needsTranslation(text) {
  if (!text || typeof text !== 'string') return false;
  const trimmed = text.trim();
  if (!trimmed) return false;
  const zhCount = (trimmed.match(/[\u4e00-\u9fff]/g) || []).length;
  const enCount = (trimmed.match(/[A-Za-z]/g) || []).length;
  if (enCount < 16) return false;
  // 中文字符达到一定比例则视为本身已是中文思考
  if (zhCount >= 12 && zhCount / (zhCount + enCount / 4) >= 0.35) {
    return false;
  }
  return true;
}

function getCachePath() {
  return path.join(getDataDir(), 'cache.json');
}

export function loadCache() {
  return readJsonSafe(getCachePath(), {});
}

export function getCachedTranslation(text, prompt = '') {
  const cache = loadCache();
  const entry = cache[hashText(text, prompt)];
  return entry?.translation || null;
}

export function setCachedTranslation(text, translation, model = '', prompt = '', durationMs = null) {
  const cache = loadCache();
  const key = hashText(text, prompt);
  const entry = {
    translation,
    model,
    updatedAt: Date.now(),
  };
  if (typeof durationMs === 'number' && Number.isFinite(durationMs) && durationMs >= 0) {
    entry.durationMs = Math.round(durationMs);
  }
  cache[key] = entry;
  // 控制缓存体积，保留最新 1000 条
  const keys = Object.keys(cache);
  if (keys.length > 1000) {
    keys
      .sort((a, b) => (cache[b]?.updatedAt || 0) - (cache[a]?.updatedAt || 0))
      .slice(1000)
      .forEach((k) => delete cache[k]);
  }
  writeJsonAtomic(getCachePath(), cache);
}

function postJson(urlString, headers, bodyObj, timeoutMs = 20000) {
  return new Promise((resolve, reject) => {
    const url = new URL(urlString);
    const payload = Buffer.from(JSON.stringify(bodyObj), 'utf8');
    const isHttps = url.protocol === 'https:';
    const transport = isHttps ? https : http;

    const req = transport.request(
      {
        protocol: url.protocol,
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: `${url.pathname}${url.search}`,
        method: 'POST',
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Length': payload.length,
          ...headers,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8');
          if (res.statusCode < 200 || res.statusCode >= 300) {
            reject(new Error(`HTTP ${res.statusCode}: ${text.slice(0, 300)}`));
            return;
          }
          try {
            resolve(JSON.parse(text));
          } catch (err) {
            reject(new Error(`Invalid JSON response: ${err.message}`));
          }
        });
      },
    );

    req.on('timeout', () => {
      req.destroy(new Error(`Request timeout after ${timeoutMs}ms`));
    });
    req.on('error', (err) => reject(err));
    req.write(payload);
    req.end();
  });
}

function buildProtocolRequest(config, trimmed) {
  const protocol = (config.protocol || DEFAULT_CONFIG.protocol).toLowerCase();
  const baseUrl = (config.baseUrl || DEFAULT_CONFIG.baseUrl).replace(/\/+$/, '');
  const model = config.model || DEFAULT_CONFIG.model;
  const apiKey = config.apiKey || '';
  const systemPrompt = config.systemPrompt || DEFAULT_CONFIG.systemPrompt;
  const effort = (config.reasoningEffort || DEFAULT_CONFIG.reasoningEffort).toLowerCase();

  if (protocol === 'responses') {
    const endpoint = baseUrl.endsWith('/responses') ? baseUrl : `${baseUrl}/responses`;
    const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
    const body = {
      model,
      instructions: systemPrompt,
      input: trimmed,
      temperature: 0.2,
    };
    if (effort && effort !== 'none') {
      body.reasoning = { effort };
    }
    return { protocol, endpoint, headers, body };
  }

  if (protocol === 'anthropic') {
    const root = baseUrl.replace(/\/v1$/, '');
    const endpoint = `${root}/v1/messages`;
    const headers = { 'anthropic-version': '2023-06-01' };
    if (apiKey) headers['x-api-key'] = apiKey;
    const budgetMap = { low: 1024, medium: 2048, high: 4096 };
    const body = {
      model,
      max_tokens: 2048,
      system: systemPrompt,
      messages: [{ role: 'user', content: trimmed }],
    };
    if (effort && effort !== 'none') {
      body.thinking = { type: 'enabled', budget_tokens: budgetMap[effort] || 1024 };
      body.output_config = { effort };
    }
    return { protocol, endpoint, headers, body };
  }

  if (protocol === 'gemini') {
    const root = baseUrl.replace(/\/v1beta$/, '').replace(/\/v1$/, '');
    const endpoint = `${root}/v1beta/models/${model}:generateContent`;
    const headers = apiKey ? { 'x-goog-api-key': apiKey } : {};
    const generationConfig = { temperature: 0.2 };
    if (effort && effort !== 'none') {
      generationConfig.thinkingConfig = { thinkingLevel: effort.toUpperCase() };
    }
    const body = {
      systemInstruction: { parts: [{ text: systemPrompt }] },
      contents: [{ role: 'user', parts: [{ text: trimmed }] }],
      generationConfig,
    };
    return { protocol, endpoint, headers, body };
  }

  // 默认回退 OpenAI Chat Completions
  const endpoint = baseUrl.endsWith('/chat/completions')
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const headers = apiKey ? { Authorization: `Bearer ${apiKey}` } : {};
  const body = {
    model,
    messages: [
      { role: 'system', content: systemPrompt },
      { role: 'user', content: trimmed },
    ],
    temperature: 0.2,
  };
  if (effort && effort !== 'none') {
    body.reasoning_effort = effort;
  }
  return { protocol: 'openai', endpoint, headers, body };
}

function extractTranslation(protocol, resp) {
  if (protocol === 'responses') {
    if (typeof resp?.output_text === 'string' && resp.output_text.trim()) {
      return resp.output_text.trim();
    }
    const outputs = Array.isArray(resp?.output) ? resp.output : [];
    const texts = [];
    for (const item of outputs) {
      if (item?.type === 'message' && Array.isArray(item.content)) {
        for (const part of item.content) {
          if (typeof part?.text === 'string') texts.push(part.text);
        }
      }
    }
    return texts.join('').trim();
  }

  if (protocol === 'anthropic') {
    const blocks = Array.isArray(resp?.content) ? resp.content : [];
    return blocks
      .filter((b) => b?.type === 'text' && typeof b.text === 'string')
      .map((b) => b.text)
      .join('')
      .trim();
  }

  if (protocol === 'gemini') {
    const parts = resp?.candidates?.[0]?.content?.parts || [];
    return parts
      .filter((p) => !p?.thought && typeof p?.text === 'string')
      .map((p) => p.text)
      .join('')
      .trim();
  }

  const rawContent = resp?.choices?.[0]?.message?.content;
  if (typeof rawContent === 'string') return rawContent.trim();
  if (Array.isArray(rawContent)) {
    return rawContent.map((p) => p?.text || '').join('').trim();
  }
  return '';
}

export async function translateText(text, { force = false, configOverride = null } = {}) {
  const trimmed = (text || '').trim();
  if (!trimmed) {
    return { translation: '', cached: true, durationMs: 0 };
  }

  const config = configOverride ? { ...loadConfig(), ...configOverride } : loadConfig();
  const effectivePrompt = config.systemPrompt || DEFAULT_CONFIG.systemPrompt;

  if (!force) {
    const entry = loadCache()[hashText(trimmed, effectivePrompt)];
    if (entry?.translation) {
      return {
        translation: entry.translation,
        cached: true,
        durationMs: typeof entry.durationMs === 'number' ? entry.durationMs : null,
      };
    }
  }

  const { protocol, endpoint, headers, body } = buildProtocolRequest(config, trimmed);

  const startedAt = Date.now();
  const resp = await postJson(endpoint, headers, body, Number(config.timeoutMs) || 20000);
  const translation = extractTranslation(protocol, resp);

  if (!translation) {
    throw new Error('翻译接口返回内容为空');
  }

  const durationMs = Date.now() - startedAt;
  setCachedTranslation(trimmed, translation, config.model, effectivePrompt, durationMs);
  return {
    translation,
    cached: false,
    protocol,
    durationMs,
  };
}

export function findTranscriptPath(conversationId, explicitPath = null) {
  if (explicitPath && fs.existsSync(explicitPath)) {
    return explicitPath;
  }
  if (!conversationId) return null;
  const candidate = path.join(
    getBrainRoot(),
    conversationId,
    '.system_generated',
    'logs',
    'transcript.jsonl',
  );
  return fs.existsSync(candidate) ? candidate : null;
}

function extractFirstUserTitle(lines) {
  for (const line of lines) {
    if (!line) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.type === 'USER_INPUT' && typeof obj.content === 'string') {
        const match = obj.content.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
        const text = (match ? match[1] : obj.content).replace(/\s+/g, ' ').trim();
        if (text) {
          return text.length > 48 ? `${text.slice(0, 48)}…` : text;
        }
      }
    } catch {
      // 忽略单行解析异常
    }
  }
  return '';
}

export function listConversations(limit = 30) {
  const brainRoot = getBrainRoot();
  if (!fs.existsSync(brainRoot)) return [];

  const entries = fs.readdirSync(brainRoot, { withFileTypes: true });
  const results = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const transcriptPath = path.join(
      brainRoot,
      entry.name,
      '.system_generated',
      'logs',
      'transcript.jsonl',
    );
    if (!fs.existsSync(transcriptPath)) continue;

    try {
      const stat = fs.statSync(transcriptPath);
      const raw = fs.readFileSync(transcriptPath, 'utf8');
      const lines = raw.split(/\r?\n/).filter(Boolean);
      let thoughtCount = 0;
      let englishThoughtCount = 0;
      for (const line of lines) {
        if (!line.includes('"thinking"')) continue;
        try {
          const obj = JSON.parse(line);
          if (obj.type === 'PLANNER_RESPONSE' && typeof obj.thinking === 'string' && obj.thinking.trim()) {
            thoughtCount += 1;
            if (needsTranslation(obj.thinking)) englishThoughtCount += 1;
          }
        } catch {
          // 忽略异常行
        }
      }
      results.push({
        id: entry.name,
        title: extractFirstUserTitle(lines) || entry.name.slice(0, 8),
        updatedAt: stat.mtime.toISOString(),
        mtimeMs: stat.mtimeMs,
        thoughtCount,
        englishThoughtCount,
        transcriptPath,
      });
    } catch {
      // 忽略不可读目录
    }
  }

  results.sort((a, b) => b.mtimeMs - a.mtimeMs);
  return results.slice(0, limit);
}

export function readThoughts(transcriptPath) {
  if (!transcriptPath || !fs.existsSync(transcriptPath)) {
    return [];
  }
  const cache = loadCache();
  const effectivePrompt = loadConfig().systemPrompt || DEFAULT_CONFIG.systemPrompt;
  const raw = fs.readFileSync(transcriptPath, 'utf8');
  const lines = raw.split(/\r?\n/).filter(Boolean);
  const thoughts = [];

  for (const line of lines) {
    if (!line.includes('"thinking"')) continue;
    try {
      const obj = JSON.parse(line);
      if (obj.type !== 'PLANNER_RESPONSE') continue;
      const thinking = typeof obj.thinking === 'string' ? obj.thinking.trim() : '';
      if (!thinking) continue;
      const hash = hashText(thinking, effectivePrompt);
      const translateNeeded = needsTranslation(thinking);
      const toolCalls = Array.isArray(obj.tool_calls)
        ? obj.tool_calls.map((t) => t?.name).filter(Boolean)
        : [];
      const cachedEntry = cache[hash];
      thoughts.push({
        stepIndex: typeof obj.step_index === 'number' ? obj.step_index : thoughts.length,
        createdAt: obj.created_at || '',
        model: obj.model || '',
        thinking,
        hash,
        needsTranslation: translateNeeded,
        translation: cachedEntry?.translation || null,
        durationMs: typeof cachedEntry?.durationMs === 'number' ? cachedEntry.durationMs : null,
        toolCalls,
      });
    } catch {
      // 忽略尚未写完或损坏的 JSONL 行
    }
  }
  return thoughts;
}
