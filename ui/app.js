import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Thinking Translator', version: '0.3.0' }, {});

const ICONS = {
  refresh: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.4-3.65"/><path d="M13.5 2.75v2.6h-2.6"/></svg>`,
  orig: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 4h11M2.5 8h7.5M2.5 12h9.5"/></svg>`,
  retranslate: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M13 8a5 5 0 0 1-8.7 3.35M3 8a5 5 0 0 1 8.7-3.35"/><path d="M11.7 2.4v2.3H9.4M4.3 13.6v-2.3h2.3"/></svg>`,
  copy: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><rect x="5.5" y="5.5" width="8" height="8" rx="1.6"/><path d="M10.5 5.5V3.9A1.4 1.4 0 0 0 9.1 2.5H3.9A1.4 1.4 0 0 0 2.5 3.9v5.2a1.4 1.4 0 0 0 1.4 1.4h1.6"/></svg>`,
  check: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.2 8.4l3.1 3.1 6.5-6.8"/></svg>`,
  sort: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M5 3v10M2.8 10.8L5 13l2.2-2.2M11 13V3M8.8 5.2L11 3l2.2 2.2"/></svg>`,
  settings: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="8" r="2.2"/><path d="M8 2.2v1.4M8 12.4v1.4M3.9 3.9l1 1M11.1 11.1l1 1M2.2 8h1.4M12.4 8h1.4M3.9 12.1l1-1M11.1 4.9l1-1"/></svg>`,
  spark: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"><path d="M8 2.2l1.35 3.45L12.8 7l-3.45 1.35L8 11.8l-1.35-3.45L3.2 7l3.45-1.35L8 2.2z"/></svg>`,
  close: `<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>`,
};

const state = {
  conversations: [],
  selectedConversationId: '__latest__',
  activeConversationId: '',
  thoughts: [],
  config: null,
  translatingHashes: new Set(),
  translatingStartedAt: new Map(),
  failedHashes: new Map(),
  expandedOriginals: new Set(),
  reverseOrder: true,
  settingsOpen: false,
  lastSignature: '',
  pollTimer: null,
  elapsedTimer: null,
  statusText: '正在连接…',
  testMessage: '',
  testTone: '',
  isRefreshing: false,
};

function applyHostContext(ctx) {
  if (!ctx) return;
  if (ctx.theme) applyDocumentTheme(ctx.theme);
  if (ctx.styles?.variables) applyHostStyleVariables(ctx.styles.variables);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatInlineMd(escapedLine) {
  return escapedLine
    .replace(/`([^`\n]+)`/g, '<code>$1</code>')
    .replace(/\*\*([^*\n]+)\*\*/g, '<strong>$1</strong>');
}

function renderMarkdown(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let listTag = null;
  let para = [];

  const flushPara = () => {
    if (!para.length) return;
    out.push(`<p>${para.join('<br>')}</p>`);
    para = [];
  };
  const closeList = () => {
    if (!listTag) return;
    out.push(`</${listTag}>`);
    listTag = null;
  };

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line) {
      flushPara();
      closeList();
      continue;
    }

    const ulMatch = line.match(/^[-*•]\s+(.*)$/);
    const olMatch = line.match(/^\d+[.)]\s+(.*)$/);
    const hMatch = line.match(/^#{1,4}\s+(.*)$/);

    if (ulMatch) {
      flushPara();
      if (listTag !== 'ul') {
        closeList();
        out.push('<ul>');
        listTag = 'ul';
      }
      out.push(`<li>${formatInlineMd(escapeHtml(ulMatch[1]))}</li>`);
    } else if (olMatch) {
      flushPara();
      if (listTag !== 'ol') {
        closeList();
        out.push('<ol>');
        listTag = 'ol';
      }
      out.push(`<li>${formatInlineMd(escapeHtml(olMatch[1]))}</li>`);
    } else if (hMatch) {
      flushPara();
      closeList();
      out.push(`<div class="md-heading">${formatInlineMd(escapeHtml(hMatch[1]))}</div>`);
    } else {
      closeList();
      para.push(formatInlineMd(escapeHtml(line)));
    }
  }

  flushPara();
  closeList();
  return out.join('');
}

function formatTime(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toLocaleTimeString('zh-CN', { hour12: false });
}

function formatDuration(ms) {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms < 0) return '';
  if (ms < 1000) return `${Math.round(ms)}ms`;
  return `${(ms / 1000).toFixed(1)}s`;
}

function syncElapsedTimer() {
  if (state.translatingStartedAt.size > 0) {
    if (state.elapsedTimer) return;
    state.elapsedTimer = setInterval(() => {
      const now = Date.now();
      for (const el of document.querySelectorAll('[data-elapsed-hash]')) {
        const started = state.translatingStartedAt.get(el.dataset.elapsedHash);
        if (typeof started === 'number') {
          const prefix = el.dataset.elapsedPrefix || '翻译中';
          el.textContent = `${prefix} ${formatDuration(now - started)}`;
        }
      }
    }, 100);
  } else if (state.elapsedTimer) {
    clearInterval(state.elapsedTimer);
    state.elapsedTimer = null;
  }
}

function parseToolResult(res) {
  if (!res) return null;
  if (res.structuredContent && typeof res.structuredContent === 'object') {
    return res.structuredContent;
  }
  const textPart = Array.isArray(res.content)
    ? res.content.find((c) => c?.type === 'text' && c.text)
    : null;
  if (textPart) {
    try {
      return JSON.parse(textPart.text);
    } catch {
      return null;
    }
  }
  return null;
}

async function callTool(name, args = {}) {
  const res = await app.callServerTool({ name, arguments: args });
  if (res?.isError) {
    const msg = res.content?.map((c) => c.text).join('\n') || '工具调用失败';
    throw new Error(msg);
  }
  return parseToolResult(res);
}

function applyServerState(data, { fromPoll = false } = {}) {
  if (!data) return;
  if (Array.isArray(data.conversations)) {
    state.conversations = data.conversations;
  }
  if (data.activeConversationId) {
    state.activeConversationId = data.activeConversationId;
  }
  if (data.config) {
    const prevSettingsOpen = state.settingsOpen;
    state.config = data.config;
    if (!fromPoll || !prevSettingsOpen) {
      syncSettingsInputs();
    }
  }
  if (Array.isArray(data.thoughts)) {
    state.thoughts = data.thoughts;
  }

  const sig = JSON.stringify({
    cid: state.activeConversationId,
    convs: state.conversations.map((c) => `${c.id}:${c.thoughtCount ?? ''}`),
    thoughts: state.thoughts.map((t) => {
      const pSig = Array.isArray(t.paragraphs)
        ? t.paragraphs.map((p) => `${p.hash}:${Boolean(p.translation)}:${p.durationMs ?? ''}`).join(',')
        : '';
      return `${t.stepIndex}:${t.hash}:${Boolean(t.translation)}:${t.durationMs ?? ''}:${pSig}`;
    }),
    inline: state.config?.inlineEnabled,
    auto: state.config?.autoTranslate,
    showOrig: state.config?.showOriginal,
  });

  if (!fromPoll || sig !== state.lastSignature) {
    state.lastSignature = sig;
    renderHeaderControls();
    renderThoughts();
  }

  if (state.config?.autoTranslate) {
    schedulePendingTranslations();
  }
}

async function refreshState({ fromPoll = false } = {}) {
  if (!fromPoll) {
    state.isRefreshing = true;
    document.getElementById('btn-refresh')?.classList.add('spinning');
  }
  try {
    const cid =
      state.selectedConversationId === '__latest__' ? '' : state.selectedConversationId;
    const data = await callTool('get_state', cid ? { conversationId: cid } : {});
    state.statusText = state.activeConversationId
      ? `${state.thoughts.length} 条思考`
      : '等待会话记录';
    applyServerState(data, { fromPoll });
    updateStatusBadge();
  } catch (err) {
    state.statusText = `刷新失败: ${err.message}`;
    updateStatusBadge();
  } finally {
    if (!fromPoll) {
      state.isRefreshing = false;
      document.getElementById('btn-refresh')?.classList.remove('spinning');
    }
  }
}

const MAX_CONCURRENCY = 4;

function hasParagraphs(thought) {
  return Array.isArray(thought?.paragraphs) && thought.paragraphs.length > 1;
}

function isThoughtTranslating(thought) {
  if (state.translatingHashes.has(thought.hash)) return true;
  if (hasParagraphs(thought)) {
    return thought.paragraphs.some((p) => state.translatingHashes.has(p.hash));
  }
  return false;
}

function finalizeParagraphThought(thought) {
  if (!hasParagraphs(thought)) return;
  const allDone = thought.paragraphs.every((p) => !p.needsTranslation || p.translation);
  if (!allDone) return;
  thought.translation = thought.paragraphs.map((p) => p.translation || p.text).join('\n\n');
  const durs = thought.paragraphs.map((p) => p.durationMs).filter((d) => typeof d === 'number');
  if (durs.length) {
    thought.durationMs = Math.max(...durs);
  }
}

async function translateParagraph(thought, para, { force = false } = {}) {
  if (!para?.text || state.translatingHashes.has(para.hash)) return;
  const startedAt = Date.now();
  state.translatingHashes.add(para.hash);
  state.translatingStartedAt.set(para.hash, startedAt);
  state.failedHashes.delete(para.hash);
  syncElapsedTimer();
  renderThoughts();

  try {
    const res = await callTool('translate', {
      text: para.text,
      force,
      split: false,
    });
    if (res?.translation) {
      para.translation = res.translation;
      para.durationMs =
        typeof res.durationMs === 'number' ? res.durationMs : Date.now() - startedAt;
      finalizeParagraphThought(thought);
      state.lastSignature = '';
    }
  } catch (err) {
    state.failedHashes.set(para.hash, err.message || '翻译失败');
  } finally {
    state.translatingHashes.delete(para.hash);
    state.translatingStartedAt.delete(para.hash);
    syncElapsedTimer();
    renderThoughts();
    if (state.config?.autoTranslate) {
      schedulePendingTranslations();
    }
  }
}

async function translateThought(thought, { force = false } = {}) {
  if (!thought?.thinking) return;

  // 多段思考：按段落并发翻译，哪段先完成先显示哪段
  if (hasParagraphs(thought)) {
    const targets = thought.paragraphs.filter(
      (p) => p.needsTranslation && (force || !p.translation),
    );
    if (!targets.length) return;
    if (force) {
      thought.translation = null;
      thought.durationMs = null;
      for (const p of targets) {
        p.translation = null;
        p.durationMs = null;
      }
      renderThoughts();
    }
    await Promise.all(targets.map((p) => translateParagraph(thought, p, { force })));
    return;
  }

  if (state.translatingHashes.has(thought.hash)) return;
  const startedAt = Date.now();
  state.translatingHashes.add(thought.hash);
  state.translatingStartedAt.set(thought.hash, startedAt);
  state.failedHashes.delete(thought.hash);
  syncElapsedTimer();
  renderThoughts();

  try {
    const res = await callTool('translate', {
      text: thought.thinking,
      force,
      split: false,
    });
    if (res?.translation) {
      thought.translation = res.translation;
      thought.durationMs =
        typeof res.durationMs === 'number' ? res.durationMs : Date.now() - startedAt;
      state.lastSignature = '';
    }
  } catch (err) {
    state.failedHashes.set(thought.hash, err.message || '翻译失败');
  } finally {
    state.translatingHashes.delete(thought.hash);
    state.translatingStartedAt.delete(thought.hash);
    syncElapsedTimer();
    renderThoughts();
    if (state.config?.autoTranslate) {
      schedulePendingTranslations();
    }
  }
}

function isConfigured() {
  const baseUrl = state.config?.baseUrl?.trim() || '';
  const model = state.config?.model?.trim() || '';
  const apiKey = state.config?.apiKey?.trim() || '';
  if (!baseUrl || !model) return false;
  if (apiKey) return true;
  try {
    const host = new URL(baseUrl).hostname.toLowerCase();
    return host === 'localhost' || host === '127.0.0.1' || host === '::1' || host === '[::1]';
  } catch {
    return false;
  }
}

function schedulePendingTranslations() {
  if (!isConfigured()) return;
  if (state.translatingHashes.size >= MAX_CONCURRENCY) return;

  const ordered = [...state.thoughts].reverse();
  for (const item of ordered) {
    if (state.translatingHashes.size >= MAX_CONCURRENCY) break;
    if (!item.needsTranslation || item.translation) continue;

    if (hasParagraphs(item)) {
      for (const para of item.paragraphs) {
        if (state.translatingHashes.size >= MAX_CONCURRENCY) break;
        if (
          para.needsTranslation &&
          !para.translation &&
          !state.translatingHashes.has(para.hash) &&
          !state.failedHashes.has(para.hash)
        ) {
          void translateParagraph(item, para);
        }
      }
    } else if (
      !state.translatingHashes.has(item.hash) &&
      !state.failedHashes.has(item.hash)
    ) {
      void translateThought(item);
    }
  }
}

async function updateConfig(partial) {
  try {
    const res = await callTool('save_config', partial);
    if (res?.config) {
      state.config = res.config;
      syncSettingsInputs();
      renderHeaderControls();
      renderThoughts();
      if (state.config.autoTranslate) {
        schedulePendingTranslations();
      }
    }
  } catch (err) {
    state.testTone = 'err';
    state.testMessage = `保存失败: ${err.message}`;
    renderSettingsFeedback();
  }
}

function updateStatusBadge() {
  const el = document.getElementById('status-text');
  const dot = document.getElementById('status-dot');
  if (!el) return;
  const activeCount = state.translatingHashes.size;
  if (activeCount > 0) {
    el.textContent = `正在翻译 ${activeCount} 条…`;
    dot?.setAttribute('data-state', 'busy');
  } else if (state.config && !isConfigured()) {
    el.textContent = '待配置接口';
    dot?.setAttribute('data-state', 'warn');
  } else {
    el.textContent = state.statusText;
    dot?.setAttribute('data-state', state.thoughts.length ? 'ready' : 'idle');
  }
}

function renderHeaderControls() {
  const select = document.getElementById('conv-select');
  if (select) {
    const activeMeta = state.conversations.find((c) => c.id === state.activeConversationId);
    const followLabel = activeMeta
      ? `自动跟随 · ${activeMeta.title}`
      : '自动跟随最新活跃会话';
    const options = [
      `<option value="__latest__">${escapeHtml(followLabel)}</option>`,
      ...state.conversations.map((c) => {
        const label =
          typeof c.thoughtCount === 'number' ? `${c.title} (${c.thoughtCount})` : c.title;
        return `<option value="${escapeHtml(c.id)}">${escapeHtml(label)}</option>`;
      }),
    ];
    select.innerHTML = options.join('');
    select.value = state.selectedConversationId;
  }

  const setToggle = (id, active) => {
    const btn = document.getElementById(id);
    if (!btn) return;
    btn.classList.toggle('active', Boolean(active));
    btn.setAttribute('aria-pressed', String(Boolean(active)));
  };

  setToggle('btn-auto-translate', state.config?.autoTranslate);
  setToggle('btn-inline-hook', state.config?.inlineEnabled);
  setToggle('btn-show-original', state.config?.showOriginal);
  setToggle('btn-settings', state.settingsOpen);

  const orderLabel = document.getElementById('order-label');
  if (orderLabel) {
    orderLabel.textContent = state.reverseOrder ? '最新' : '正序';
  }

  const drawer = document.getElementById('settings-drawer');
  if (drawer) {
    drawer.hidden = !state.settingsOpen;
  }

  const banner = document.getElementById('setup-banner');
  if (banner) {
    banner.hidden = !state.config || isConfigured() || state.settingsOpen;
  }

  updateStatusBadge();
}

function syncSettingsInputs() {
  if (!state.config) return;
  const setVal = (id, val) => {
    const el = document.getElementById(id);
    if (el && document.activeElement !== el) el.value = val ?? '';
  };
  setVal('cfg-protocol', state.config.protocol || 'responses');
  setVal('cfg-effort', state.config.reasoningEffort || 'none');
  setVal('cfg-base-url', state.config.baseUrl);
  setVal('cfg-api-key', state.config.apiKey);
  setVal('cfg-model', state.config.model);
  setVal('cfg-prompt', state.config.systemPrompt);
}

function renderSettingsFeedback() {
  const el = document.getElementById('settings-feedback');
  if (!el) return;
  el.textContent = state.testMessage;
  el.dataset.tone = state.testTone || '';
}

function renderToolsPills(toolCalls) {
  if (!Array.isArray(toolCalls) || !toolCalls.length) return '';
  const unique = [...new Set(toolCalls)];
  const shown = unique.slice(0, 2);
  const more = unique.length - shown.length;
  const title = unique.join(', ');
  const pills = shown
    .map((name) => `<span class="tool-pill">${escapeHtml(name)}</span>`)
    .join('');
  const extra = more > 0 ? `<span class="tool-pill tool-more">+${more}</span>` : '';
  return `<span class="tools-wrap" title="${escapeHtml(title)}">${pills}${extra}</span>`;
}

function renderThoughts() {
  const container = document.getElementById('thought-list');
  if (!container) return;

  if (!state.thoughts.length) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-icon">${ICONS.spark}</div>
        <div class="empty-title">等待模型思考记录</div>
        <div class="empty-desc">在对话中触发思考后，这里会自动捕获并实时展示中文译文</div>
      </div>
    `;
    updateStatusBadge();
    return;
  }

  const list = state.reverseOrder ? [...state.thoughts].reverse() : state.thoughts;

  container.innerHTML = list
    .map((item) => {
      const multiPara = hasParagraphs(item);
      const isTranslating = isThoughtTranslating(item);
      const errMsg = state.failedHashes.get(item.hash);
      const showOrig = Boolean(state.config?.showOriginal) || state.expandedOriginals.has(item.hash);

      let statusDot = '';
      let bodyHtml = '';

      if (!item.needsTranslation) {
        statusDot = `<span class="dot-pill dot-zh">中文</span>`;
        bodyHtml = `<div class="thought-body md">${renderMarkdown(item.thinking)}</div>`;
      } else if (item.translation && !isTranslating) {
        statusDot = `<span class="dot-pill dot-done" title="已翻译"></span>`;
        bodyHtml = `<div class="thought-body md">${renderMarkdown(item.translation)}</div>`;
      } else if (multiPara && (isTranslating || item.paragraphs.some((p) => p.needsTranslation && (p.translation || state.failedHashes.has(p.hash))))) {
        const translatable = item.paragraphs.filter((p) => p.needsTranslation);
        const doneCount = translatable.filter((p) => Boolean(p.translation)).length;
        const anyErr = translatable.some((p) => state.failedHashes.has(p.hash));
        const activePara = translatable.find((p) => state.translatingHashes.has(p.hash));

        if (isTranslating && activePara) {
          const startedAt = state.translatingStartedAt.get(activePara.hash);
          const elapsedText =
            typeof startedAt === 'number' ? ` ${formatDuration(Date.now() - startedAt)}` : '';
          const prefix = `分段翻译 ${doneCount}/${translatable.length}`;
          statusDot = `<span class="dot-pill dot-loading" data-elapsed-hash="${escapeHtml(activePara.hash)}" data-elapsed-prefix="${escapeHtml(prefix)}">${prefix}${elapsedText}</span>`;
        } else if (anyErr) {
          statusDot = `<span class="dot-pill dot-err">部分失败 ${doneCount}/${translatable.length}</span>`;
        } else {
          statusDot = `<span class="dot-pill dot-pending">已译 ${doneCount}/${translatable.length}</span>`;
        }

        const segHtml = item.paragraphs
          .map((p, idx) => {
            if (!p.needsTranslation) {
              return `<div class="para-seg"><div class="thought-body md">${renderMarkdown(p.text)}</div></div>`;
            }
            if (p.translation) {
              const dur =
                typeof p.durationMs === 'number'
                  ? `<span class="para-dur" title="第 ${idx + 1} 段耗时 ${Math.round(p.durationMs)}ms">${escapeHtml(formatDuration(p.durationMs))}</span>`
                  : '';
              return `<div class="para-seg"><div class="thought-body md">${renderMarkdown(p.translation)}</div>${dur}</div>`;
            }
            if (state.translatingHashes.has(p.hash)) {
              const startedAt = state.translatingStartedAt.get(p.hash);
              const elapsedText =
                typeof startedAt === 'number' ? ` ${formatDuration(Date.now() - startedAt)}` : '';
              const prefix = `第 ${idx + 1} 段翻译中`;
              return `
                <div class="para-seg is-loading">
                  <div class="para-status" data-elapsed-hash="${escapeHtml(p.hash)}" data-elapsed-prefix="${escapeHtml(prefix)}">${prefix}${elapsedText}</div>
                  <div class="skeleton">
                    <div class="sk-line w90"></div>
                    <div class="sk-line w72"></div>
                  </div>
                </div>
              `;
            }
            const pErr = state.failedHashes.get(p.hash);
            if (pErr) {
              return `<div class="para-seg"><div class="thought-body err">第 ${idx + 1} 段失败：${escapeHtml(pErr)}</div></div>`;
            }
            return `<div class="para-seg"><div class="thought-body muted">第 ${idx + 1} 段等待翻译…</div></div>`;
          })
          .join('');
        bodyHtml = `<div class="para-list">${segHtml}</div>`;
      } else if (isTranslating) {
        const startedAt = state.translatingStartedAt.get(item.hash);
        const elapsedText =
          typeof startedAt === 'number' ? ` ${formatDuration(Date.now() - startedAt)}` : '';
        statusDot = `<span class="dot-pill dot-loading" data-elapsed-hash="${escapeHtml(item.hash)}">翻译中${elapsedText}</span>`;
        bodyHtml = `
          <div class="skeleton">
            <div class="sk-line w90"></div>
            <div class="sk-line w72"></div>
          </div>
        `;
      } else if (errMsg) {
        statusDot = `<span class="dot-pill dot-err">失败</span>`;
        bodyHtml = `<div class="thought-body err">${escapeHtml(errMsg)}</div>`;
      } else if (!isConfigured()) {
        statusDot = `<span class="dot-pill dot-pending">待配置</span>`;
        bodyHtml = `<div class="thought-body muted">已默认配置 DeepSeek 官网，请先在「设置」中填写 API Key</div>`;
      } else {
        statusDot = `<span class="dot-pill dot-pending">待译</span>`;
        bodyHtml = `<div class="thought-body muted">点击右上角重译图标，或开启「自动翻译」生成中文译文</div>`;
      }

      const originalSection =
        item.needsTranslation && showOrig
          ? `
            <div class="original-quote">
              <div class="original-label">Original</div>
              <div class="original-text">${escapeHtml(item.thinking)}</div>
            </div>
          `
          : '';

      const actionButtons = item.needsTranslation
        ? `
          <button class="icon-action ${showOrig ? 'is-on' : ''}" data-action="toggle-orig" data-hash="${escapeHtml(item.hash)}" title="${showOrig ? '隐藏英文原文' : '展开英文原文'}">
            ${ICONS.orig}<span>${showOrig ? '收起' : '原文'}</span>
          </button>
          <button class="icon-action" data-action="translate" data-hash="${escapeHtml(item.hash)}" title="${item.translation ? '重新翻译' : '立即翻译'}" ${isTranslating ? 'disabled' : ''}>
            ${ICONS.retranslate}<span>${item.translation ? '重译' : '翻译'}</span>
          </button>
          ${item.translation ? `<button class="icon-action" data-action="copy" data-hash="${escapeHtml(item.hash)}" title="复制译文">${ICONS.copy}<span>复制</span></button>` : ''}
        `
        : `<button class="icon-action" data-action="copy" data-hash="${escapeHtml(item.hash)}" title="复制内容">${ICONS.copy}<span>复制</span></button>`;

      const durationBadge =
        !isTranslating &&
        item.needsTranslation &&
        item.translation &&
        typeof item.durationMs === 'number'
          ? `<span class="duration-tag" title="翻译耗时 ${Math.round(item.durationMs)}ms">耗时 ${escapeHtml(formatDuration(item.durationMs))}</span>`
          : '';

      return `
        <article class="card ${isTranslating ? 'is-loading' : ''}">
          <div class="card-head">
            <div class="card-meta">
              ${statusDot}
              <span class="step-tag">Step ${item.stepIndex}</span>
              ${item.createdAt ? `<span class="time-tag">${escapeHtml(formatTime(item.createdAt))}</span>` : ''}
              ${durationBadge}
              ${renderToolsPills(item.toolCalls)}
            </div>
            <div class="card-actions">${actionButtons}</div>
          </div>
          ${bodyHtml}
          ${originalSection}
        </article>
      `;
    })
    .join('');

  updateStatusBadge();
}

function hydrateStaticIcons() {
  const inject = (id, svg) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = svg;
  };
  inject('icon-refresh', ICONS.refresh);
  inject('icon-sort', ICONS.sort);
  inject('icon-settings', ICONS.settings);
  inject('icon-close-settings', ICONS.close);
}

function bindEvents() {
  document.getElementById('conv-select')?.addEventListener('change', (e) => {
    state.selectedConversationId = e.target.value;
    state.failedHashes.clear();
    state.lastSignature = '';
    void refreshState();
  });

  document.getElementById('btn-refresh')?.addEventListener('click', () => {
    state.failedHashes.clear();
    state.lastSignature = '';
    void refreshState();
  });

  document.getElementById('btn-auto-translate')?.addEventListener('click', () => {
    void updateConfig({ autoTranslate: !state.config?.autoTranslate });
  });

  document.getElementById('btn-inline-hook')?.addEventListener('click', () => {
    void updateConfig({ inlineEnabled: !state.config?.inlineEnabled });
  });

  document.getElementById('btn-show-original')?.addEventListener('click', () => {
    void updateConfig({ showOriginal: !state.config?.showOriginal });
  });

  document.getElementById('btn-order')?.addEventListener('click', () => {
    state.reverseOrder = !state.reverseOrder;
    renderHeaderControls();
    renderThoughts();
  });

  document.getElementById('btn-settings')?.addEventListener('click', () => {
    state.settingsOpen = !state.settingsOpen;
    syncSettingsInputs();
    renderHeaderControls();
  });

  document.getElementById('btn-open-setup')?.addEventListener('click', () => {
    state.settingsOpen = true;
    syncSettingsInputs();
    renderHeaderControls();
    document.getElementById('cfg-api-key')?.focus();
  });

  document.getElementById('btn-close-settings')?.addEventListener('click', () => {
    state.settingsOpen = false;
    renderHeaderControls();
  });

  document.getElementById('btn-save-settings')?.addEventListener('click', async () => {
    const protocol = document.getElementById('cfg-protocol')?.value || 'responses';
    const reasoningEffort = document.getElementById('cfg-effort')?.value || 'none';
    const baseUrl = document.getElementById('cfg-base-url')?.value || '';
    const apiKey = document.getElementById('cfg-api-key')?.value || '';
    const model = document.getElementById('cfg-model')?.value || '';
    const systemPrompt = document.getElementById('cfg-prompt')?.value || '';
    state.testTone = '';
    state.testMessage = '正在保存…';
    renderSettingsFeedback();
    await updateConfig({ protocol, reasoningEffort, baseUrl, apiKey, model, systemPrompt });
    state.testTone = 'ok';
    state.testMessage = '已保存，AB 方案即时生效';
    renderSettingsFeedback();
  });

  document.getElementById('btn-test-conn')?.addEventListener('click', async () => {
    const protocol = document.getElementById('cfg-protocol')?.value || 'responses';
    const reasoningEffort = document.getElementById('cfg-effort')?.value || 'none';
    const baseUrl = document.getElementById('cfg-base-url')?.value || '';
    const apiKey = document.getElementById('cfg-api-key')?.value || '';
    const model = document.getElementById('cfg-model')?.value || '';
    state.testTone = '';
    state.testMessage = '正在测试连接…';
    renderSettingsFeedback();
    try {
      const res = await callTool('test_conn', {
        protocol,
        reasoningEffort,
        baseUrl,
        apiKey,
        model,
      });
      state.testTone = 'ok';
      state.testMessage = `连接成功 [${res.protocol || protocol}] ${res.durationMs}ms · ${res.sample}`;
    } catch (err) {
      state.testTone = 'err';
      state.testMessage = `连接失败：${err.message}`;
    }
    renderSettingsFeedback();
  });

  document.getElementById('thought-list')?.addEventListener('click', async (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn) return;
    const action = btn.dataset.action;
    const hash = btn.dataset.hash;
    const item = state.thoughts.find((t) => t.hash === hash);
    if (!item) return;

    if (action === 'toggle-orig') {
      if (state.expandedOriginals.has(hash)) {
        state.expandedOriginals.delete(hash);
      } else {
        state.expandedOriginals.add(hash);
      }
      renderThoughts();
    } else if (action === 'translate') {
      await translateThought(item, { force: Boolean(item.translation) });
    } else if (action === 'copy') {
      const text = item.translation || item.thinking;
      try {
        await navigator.clipboard.writeText(text);
        btn.innerHTML = `${ICONS.check}<span>已复制</span>`;
        btn.classList.add('is-copied');
        setTimeout(() => {
          btn.innerHTML = `${ICONS.copy}<span>复制</span>`;
          btn.classList.remove('is-copied');
        }, 1200);
      } catch {
        const label = btn.querySelector('span');
        if (label) label.textContent = '受限';
      }
    }
  });
}

// 必须在 connect() 前注册全部处理器
app.ontoolinput = () => {
  state.statusText = '加载思考记录…';
  updateStatusBadge();
};

let receivedInitialResult = false;

app.ontoolresult = (result) => {
  const data = parseToolResult(result);
  if (data) {
    receivedInitialResult = true;
    applyServerState(data);
    state.statusText = `${state.thoughts.length} 条思考`;
    updateStatusBadge();
  }
};

app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx);
};

async function boot() {
  hydrateStaticIcons();
  bindEvents();
  await app.connect();
  applyHostContext(app.getHostContext());
  // 优先复用宿主 open_panel 已返回的首屏数据，120ms 内未收到再主动拉取兜底
  setTimeout(() => {
    if (!receivedInitialResult) {
      void refreshState();
    }
  }, 120);
  state.pollTimer = setInterval(() => {
    void refreshState({ fromPoll: true });
  }, 1500);
}

boot().catch((err) => {
  state.statusText = `初始化失败: ${err.message}`;
  updateStatusBadge();
});
