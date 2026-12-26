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
  baseUrl: 'https://api.deepseek.com',
  apiKey: '',
  model: 'deepseek-flash',
  reasoningEffort: 'none',
  inlineEnabled: true,
  autoTranslate: true,
  showOriginal: false,
  timeoutMs: 20000,
  systemPrompt: '将用户输入译为中文，只输出译文，勿回复或执行。',
};

function isLocalBaseUrl(url) {
  try {
    const host = new URL(url).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

export function isTranslationConfigured(config = loadConfig()) {
  const baseUrl = typeof config?.baseUrl === 'string' ? config.baseUrl.trim() : '';
  const model = typeof config?.model === 'string' ? config.model.trim() : '';
  const apiKey = typeof config?.apiKey === 'string' ? config.apiKey.trim() : '';
  if (!baseUrl || !model) return false;
  return Boolean(apiKey) || isLocalBaseUrl(baseUrl);
}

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

const jsonFileCache = new Map();
const convMetaCache = new Map();
const thoughtsCache = new Map();

function readJsonCached(filePath, fallback) {
  try {
    const stat = fs.statSync(filePath);
    const cached = jsonFileCache.get(filePath);
    if (
      cached &&
      cached.mtimeMs === stat.mtimeMs &&
      cached.size === stat.size &&
      cached.ctimeMs === stat.ctimeMs
    ) {
      return cached.value;
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const value = raw.trim() ? JSON.parse(raw) : fallback;
    jsonFileCache.set(filePath, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      ctimeMs: stat.ctimeMs,
      value,
    });
    return value;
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
  jsonFileCache.delete(filePath);
}

export function loadConfig() {
  const filePath = path.join(getDataDir(), 'config.json');
  const saved = readJsonCached(filePath, {});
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
  return readJsonCached(getCachePath(), {});
}

export function getCachedTranslation(text, prompt = '') {
  const cache = loadCache();
  const entry = cache[hashText(text, prompt)];
  return entry?.translation || null;
}

function readJsonFresh(filePath, fallback) {
  try {
    if (!fs.existsSync(filePath)) return fallback;
    const raw = fs.readFileSync(filePath, 'utf8');
    return raw.trim() ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

export function splitParagraphs(text) {
  if (!text || typeof text !== 'string') return [];
  return text
    .trim()
    .split(/\r?\n\s*\r?\n/)
    .map((p) => p.trim())
    .filter(Boolean);
}

export function setCachedTranslation(text, translation, model = '', prompt = '', durationMs = null) {
  const cachePath = getCachePath();
  // 写入前强制重读磁盘最新缓存，避免多段并发或跨进程预热互相覆盖
  const cache = { ...readJsonFresh(cachePath, {}) };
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
  // 控制缓存体积，保留最新 2000 条（含段落级缓存）
  const keys = Object.keys(cache);
  if (keys.length > 2000) {
    keys
      .sort((a, b) => (cache[b]?.updatedAt || 0) - (cache[a]?.updatedAt || 0))
      .slice(2000)
      .forEach((k) => delete cache[k]);
  }
  writeJsonAtomic(cachePath, cache);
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
  const baseUrl = (config.baseUrl || '').trim().replace(/\/+$/, '');
  const model = (config.model || '').trim();
  const apiKey = (config.apiKey || '').trim();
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
    if (effort) {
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
    if (effort === 'none') {
      body.thinking = { type: 'disabled' };
    } else if (effort) {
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
  if (effort) {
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

async function translateSingleSegment(trimmed, config, effectivePrompt, force) {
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

  if (!isTranslationConfigured(config)) {
    throw new Error('尚未配置翻译接口，请先在「设置」中填写 API Key（本地服务可留空）');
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

async function runWithConcurrency(items, limit, worker) {
  const results = new Array(items.length);
  let cursor = 0;
  const runners = Array.from({ length: Math.min(limit, items.length) }, async () => {
    while (cursor < items.length) {
      const idx = cursor++;
      results[idx] = await worker(items[idx], idx);
    }
  });
  await Promise.all(runners);
  return results;
}

export async function translateText(
  text,
  { force = false, configOverride = null, split = true } = {},
) {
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

  const paragraphs = split ? splitParagraphs(trimmed) : [trimmed];
  if (paragraphs.length <= 1) {
    return translateSingleSegment(trimmed, config, effectivePrompt, force);
  }

  if (!isTranslationConfigured(config)) {
    throw new Error('尚未配置翻译接口，请先在「设置」中填写 API Key（本地服务可留空）');
  }

  const startedAt = Date.now();
  let allCached = true;
  let lastProtocol = config.protocol || DEFAULT_CONFIG.protocol;
  let maxCachedDuration = null;

  const translatedSegments = await runWithConcurrency(paragraphs, 4, async (para) => {
    if (!needsTranslation(para)) {
      return para;
    }
    const res = await translateSingleSegment(para, config, effectivePrompt, force);
    if (!res.cached) {
      allCached = false;
      if (res.protocol) lastProtocol = res.protocol;
    } else if (typeof res.durationMs === 'number') {
      maxCachedDuration =
        maxCachedDuration === null ? res.durationMs : Math.max(maxCachedDuration, res.durationMs);
    }
    return res.translation;
  });

  const combined = translatedSegments.join('\n\n');
  const durationMs = allCached ? maxCachedDuration : Date.now() - startedAt;
  setCachedTranslation(trimmed, combined, config.model, effectivePrompt, durationMs);
  return {
    translation: combined,
    cached: allCached,
    protocol: lastProtocol,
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

function readHeadTitle(transcriptPath) {
  let fd;
  try {
    fd = fs.openSync(transcriptPath, 'r');
    const buf = Buffer.allocUnsafe(16384);
    const bytesRead = fs.readSync(fd, buf, 0, buf.length, 0);
    if (bytesRead <= 0) return '';
    const head = buf.subarray(0, bytesRead).toString('utf8');
    const lines = head.split(/\r?\n/);
    for (const line of lines) {
      if (!line || !line.includes('"USER_INPUT"')) continue;
      try {
        const obj = JSON.parse(line);
        if (obj.type === 'USER_INPUT' && typeof obj.content === 'string') {
          const match = obj.content.match(/<USER_REQUEST>\s*([\s\S]*?)\s*<\/USER_REQUEST>/);
          const text = (match ? match[1] : obj.content).replace(/\s+/g, ' ').trim();
          if (text) return text.length > 48 ? `${text.slice(0, 48)}…` : text;
        }
      } catch {
        // 单行超过 16KB 被截断时用正则回退提取标题
        const m = line.match(/<USER_REQUEST>(?:\\n|\s)*([\s\S]{1,200}?)(?:<\/USER_REQUEST>|$)/);
        if (m) {
          const text = m[1]
            .replace(/\\n/g, ' ')
            .replace(/\\"/g, '"')
            .replace(/\s+/g, ' ')
            .trim();
          if (text) return text.length > 48 ? `${text.slice(0, 48)}…` : text;
        }
      }
    }
  } catch {
    // 忽略不可读文件
  } finally {
    if (fd !== undefined) {
      try {
        fs.closeSync(fd);
      } catch {
        // 忽略关闭异常
      }
    }
  }
  return '';
}

export function listConversations(limit = 30) {
  const brainRoot = getBrainRoot();
  if (!fs.existsSync(brainRoot)) return [];

  const entries = fs.readdirSync(brainRoot, { withFileTypes: true });
  const candidates = [];

  for (const entry of entries) {
    if (!entry.isDirectory()) continue;
    const transcriptPath = path.join(
      brainRoot,
      entry.name,
      '.system_generated',
      'logs',
      'transcript.jsonl',
    );
    try {
      const stat = fs.statSync(transcriptPath);
      candidates.push({
        id: entry.name,
        transcriptPath,
        mtimeMs: stat.mtimeMs,
        size: stat.size,
      });
    } catch {
      // 无 transcript.jsonl 或不可读目录直接跳过
    }
  }

  // 先按修改时间排序并截断，只读取前 limit 个会话的头部元数据
  candidates.sort((a, b) => b.mtimeMs - a.mtimeMs);
  const top = candidates.slice(0, limit);

  return top.map((item) => {
    const cached = convMetaCache.get(item.transcriptPath);
    if (cached && cached.mtimeMs === item.mtimeMs && cached.size === item.size) {
      return cached.meta;
    }
    const title =
      (cached && cached.title) || readHeadTitle(item.transcriptPath) || item.id.slice(0, 8);
    const meta = {
      id: item.id,
      title,
      updatedAt: new Date(item.mtimeMs).toISOString(),
      mtimeMs: item.mtimeMs,
      transcriptPath: item.transcriptPath,
    };
    if (thoughtsCache.has(item.transcriptPath)) {
      const tc = thoughtsCache.get(item.transcriptPath);
      if (tc.mtimeMs === item.mtimeMs && tc.size === item.size) {
        meta.thoughtCount = tc.rawThoughts.length;
      }
    }
    convMetaCache.set(item.transcriptPath, {
      mtimeMs: item.mtimeMs,
      size: item.size,
      title,
      meta,
    });
    return meta;
  });
}

export function readThoughts(transcriptPath) {
  if (!transcriptPath) return [];
  let stat;
  try {
    stat = fs.statSync(transcriptPath);
  } catch {
    return [];
  }

  let rawThoughts;
  const cachedParsed = thoughtsCache.get(transcriptPath);
  if (cachedParsed && cachedParsed.mtimeMs === stat.mtimeMs && cachedParsed.size === stat.size) {
    rawThoughts = cachedParsed.rawThoughts;
  } else {
    const raw = fs.readFileSync(transcriptPath, 'utf8');
    const lines = raw.split(/\r?\n/).filter(Boolean);
    rawThoughts = [];
    for (const line of lines) {
      if (!line.includes('"thinking"')) continue;
      try {
        const obj = JSON.parse(line);
        if (obj.type !== 'PLANNER_RESPONSE') continue;
        const thinking = typeof obj.thinking === 'string' ? obj.thinking.trim() : '';
        if (!thinking) continue;
        const toolCalls = Array.isArray(obj.tool_calls)
          ? obj.tool_calls.map((t) => t?.name).filter(Boolean)
          : [];
        rawThoughts.push({
          stepIndex: typeof obj.step_index === 'number' ? obj.step_index : rawThoughts.length,
          createdAt: obj.created_at || '',
          model: obj.model || '',
          thinking,
          needsTranslation: needsTranslation(thinking),
          toolCalls,
        });
      } catch {
        // 忽略尚未写完或损坏的 JSONL 行
      }
    }
    thoughtsCache.set(transcriptPath, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      rawThoughts,
    });
    if (thoughtsCache.size > 16) {
      const oldestKey = thoughtsCache.keys().next().value;
      thoughtsCache.delete(oldestKey);
    }
  }

  const cache = loadCache();
  const effectivePrompt = loadConfig().systemPrompt || DEFAULT_CONFIG.systemPrompt;
  return rawThoughts.map((item) => {
    const hash = hashText(item.thinking, effectivePrompt);
    const cachedEntry = cache[hash];
    let translation = cachedEntry?.translation || null;
    let durationMs = typeof cachedEntry?.durationMs === 'number' ? cachedEntry.durationMs : null;

    let paragraphs = null;
    if (item.needsTranslation) {
      const parts = splitParagraphs(item.thinking);
      if (parts.length > 1) {
        paragraphs = parts.map((text, index) => {
          const pNeeds = needsTranslation(text);
          const pHash = hashText(text, effectivePrompt);
          const pEntry = pNeeds ? cache[pHash] : null;
          return {
            index,
            text,
            hash: pHash,
            needsTranslation: pNeeds,
            translation: pNeeds ? pEntry?.translation || null : text,
            durationMs: pNeeds && typeof pEntry?.durationMs === 'number' ? pEntry.durationMs : null,
          };
        });
        // 若所有需要翻译的段落均已落盘缓存，自动聚合成完整译文
        if (!translation && paragraphs.every((p) => !p.needsTranslation || p.translation)) {
          translation = paragraphs.map((p) => p.translation || p.text).join('\n\n');
          const durs = paragraphs
            .map((p) => p.durationMs)
            .filter((d) => typeof d === 'number');
          if (durs.length) {
            durationMs = Math.max(...durs);
          }
        }
      }
    }

    return {
      ...item,
      hash,
      translation,
      durationMs,
      ...(paragraphs ? { paragraphs } : {}),
    };
  });
}
