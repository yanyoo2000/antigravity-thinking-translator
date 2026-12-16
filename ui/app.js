import {
  App,
  applyDocumentTheme,
  applyHostStyleVariables,
} from '@modelcontextprotocol/ext-apps';

const app = new App({ name: 'Thinking Translator', version: '0.1.0' }, {});

const state = {
  conversations: [],
  selectedConversationId: '__latest__',
  activeConversationId: '',
  thoughts: [],
  config: null,
  translatingHashes: new Set(),
  failedHashes: new Map(),
  expandedOriginals: new Set(),
  reverseOrder: true,
  settingsOpen: false,
  lastSignature: '',
  pollTimer: null,
  statusText: '正在连接…',
  testMessage: '',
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
    convs: state.conversations.map((c) => `${c.id}:${c.thoughtCount}`),
    thoughts: state.thoughts.map((t) => `${t.stepIndex}:${t.hash}:${Boolean(t.translation)}`),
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
  try {
    const cid =
      state.selectedConversationId === '__latest__' ? '' : state.selectedConversationId;
    const data = await callTool('get_state', cid ? { conversationId: cid } : {});
    state.statusText = state.activeConversationId
      ? `共 ${state.thoughts.length} 条思考`
      : '等待会话记录';
    applyServerState(data, { fromPoll });
    updateStatusBadge();
  } catch (err) {
    state.statusText = `刷新失败: ${err.message}`;
    updateStatusBadge();
  }
}

async function translateThought(thought, { force = false } = {}) {
  if (!thought?.thinking || state.translatingHashes.has(thought.hash)) return;
  state.translatingHashes.add(thought.hash);
  state.failedHashes.delete(thought.hash);
  renderThoughts();

  try {
    const res = await callTool('translate', {
      text: thought.thinking,
      force,
    });
    if (res?.translation) {
      thought.translation = res.translation;
      state.lastSignature = '';
    }
  } catch (err) {
    state.failedHashes.set(thought.hash, err.message || '翻译失败');
  } finally {
    state.translatingHashes.delete(thought.hash);
    renderThoughts();
    if (state.config?.autoTranslate) {
      schedulePendingTranslations();
    }
  }
}

function schedulePendingTranslations() {
  if (state.translatingHashes.size >= 2) return;
  const pending = [...state.thoughts]
    .reverse()
    .filter(
      (t) =>
        t.needsTranslation &&
        !t.translation &&
        !state.translatingHashes.has(t.hash) &&
        !state.failedHashes.has(t.hash),
    );

  for (const item of pending) {
    if (state.translatingHashes.size >= 2) break;
    void translateThought(item);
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
    state.testMessage = `保存失败: ${err.message}`;
    renderSettingsFeedback();
  }
}

function updateStatusBadge() {
  const el = document.getElementById('status-text');
  if (!el) return;
  const activeCount = state.translatingHashes.size;
  el.textContent = activeCount > 0 ? `正在翻译 ${activeCount} 条…` : state.statusText;
}

function renderHeaderControls() {
  const select = document.getElementById('conv-select');
  if (select) {
    const options = [
      `<option value="__latest__">自动跟随最新活跃会话</option>`,
      ...state.conversations.map((c) => {
        const label = `${c.title} (${c.thoughtCount}条)`;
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
  setToggle('btn-order', state.reverseOrder);
  setToggle('btn-settings', state.settingsOpen);

  const orderBtn = document.getElementById('btn-order');
  if (orderBtn) {
    orderBtn.textContent = state.reverseOrder ? '最新优先' : '时间正序';
  }

  const drawer = document.getElementById('settings-drawer');
  if (drawer) {
    drawer.hidden = !state.settingsOpen;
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
  setVal('cfg-effort', state.config.reasoningEffort || 'low');
  setVal('cfg-base-url', state.config.baseUrl);
  setVal('cfg-api-key', state.config.apiKey);
  setVal('cfg-model', state.config.model);
  setVal('cfg-prompt', state.config.systemPrompt);
}

function renderSettingsFeedback() {
  const el = document.getElementById('settings-feedback');
  if (el) el.textContent = state.testMessage;
}

function renderThoughts() {
  const container = document.getElementById('thought-list');
  if (!container) return;

  if (!state.thoughts.length) {
    container.innerHTML = `
      <div class="empty-state">
        <div class="empty-title">暂无思考记录</div>
        <div class="empty-desc">在对话中触发模型思考后，这里会自动捕获并翻译为中文。</div>
      </div>
    `;
    updateStatusBadge();
    return;
  }

  const list = state.reverseOrder ? [...state.thoughts].reverse() : state.thoughts;

  container.innerHTML = list
    .map((item) => {
      const isTranslating = state.translatingHashes.has(item.hash);
      const errMsg = state.failedHashes.get(item.hash);
      const showOrig = Boolean(state.config?.showOriginal) || state.expandedOriginals.has(item.hash);
      const toolsText = item.toolCalls?.length ? item.toolCalls.join(', ') : '';

      let bodyHtml = '';
      let badgeHtml = '';

      if (!item.needsTranslation) {
        badgeHtml = `<span class="badge badge-zh">原为中文</span>`;
        bodyHtml = `<div class="thought-body md">${renderMarkdown(item.thinking)}</div>`;
      } else if (item.translation) {
        badgeHtml = `<span class="badge badge-done">已译</span>`;
        bodyHtml = `<div class="thought-body md">${renderMarkdown(item.translation)}</div>`;
      } else if (isTranslating) {
        badgeHtml = `<span class="badge badge-loading">翻译中…</span>`;
        bodyHtml = `<div class="thought-body muted">正在调用 ${escapeHtml(state.config?.model || '翻译模型')} 翻译这段思考…</div>`;
      } else if (errMsg) {
        badgeHtml = `<span class="badge badge-err">翻译失败</span>`;
        bodyHtml = `<div class="thought-body err">${escapeHtml(errMsg)}</div>`;
      } else {
        badgeHtml = `<span class="badge badge-pending">待翻译</span>`;
        bodyHtml = `<div class="thought-body muted">点击「翻译」或开启「自动翻译」查看中文译文。</div>`;
      }

      const originalSection =
        item.needsTranslation && showOrig
          ? `<div class="original-box"><div class="original-label">英文原文</div><div class="original-text">${escapeHtml(item.thinking)}</div></div>`
          : '';

      const actionButtons = item.needsTranslation
        ? `
          <button class="mini-btn" data-action="toggle-orig" data-hash="${escapeHtml(item.hash)}">
            ${showOrig ? '隐藏原文' : '原文'}
          </button>
          <button class="mini-btn" data-action="translate" data-hash="${escapeHtml(item.hash)}" ${isTranslating ? 'disabled' : ''}>
            ${item.translation ? '重译' : '翻译'}
          </button>
          ${item.translation ? `<button class="mini-btn" data-action="copy" data-hash="${escapeHtml(item.hash)}">复制</button>` : ''}
        `
        : `<button class="mini-btn" data-action="copy" data-hash="${escapeHtml(item.hash)}">复制</button>`;

      return `
        <article class="card">
          <div class="card-head">
            <div class="card-meta">
              <span class="step-tag">Step ${item.stepIndex}</span>
              ${badgeHtml}
              ${item.createdAt ? `<span class="time-tag">${escapeHtml(formatTime(item.createdAt))}</span>` : ''}
              ${toolsText ? `<span class="tool-tag" title="${escapeHtml(toolsText)}">${escapeHtml(toolsText)}</span>` : ''}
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

  document.getElementById('btn-save-settings')?.addEventListener('click', async () => {
    const protocol = document.getElementById('cfg-protocol')?.value || 'responses';
    const reasoningEffort = document.getElementById('cfg-effort')?.value || 'low';
    const baseUrl = document.getElementById('cfg-base-url')?.value || '';
    const apiKey = document.getElementById('cfg-api-key')?.value || '';
    const model = document.getElementById('cfg-model')?.value || '';
    const systemPrompt = document.getElementById('cfg-prompt')?.value || '';
    state.testMessage = '正在保存…';
    renderSettingsFeedback();
    await updateConfig({ protocol, reasoningEffort, baseUrl, apiKey, model, systemPrompt });
    state.testMessage = '已保存（AB 方案即时生效）';
    renderSettingsFeedback();
  });

  document.getElementById('btn-test-conn')?.addEventListener('click', async () => {
    const protocol = document.getElementById('cfg-protocol')?.value || 'responses';
    const reasoningEffort = document.getElementById('cfg-effort')?.value || 'low';
    const baseUrl = document.getElementById('cfg-base-url')?.value || '';
    const apiKey = document.getElementById('cfg-api-key')?.value || '';
    const model = document.getElementById('cfg-model')?.value || '';
    state.testMessage = '正在测试翻译接口…';
    renderSettingsFeedback();
    try {
      const res = await callTool('test_conn', {
        protocol,
        reasoningEffort,
        baseUrl,
        apiKey,
        model,
      });
      state.testMessage = `连接成功 [${res.protocol || protocol}] (${res.durationMs}ms)：${res.sample}`;
    } catch (err) {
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
        btn.textContent = '已复制';
        setTimeout(() => {
          btn.textContent = '复制';
        }, 1200);
      } catch {
        btn.textContent = '复制受限';
      }
    }
  });
}

// 必须在 connect() 前注册全部处理器
app.ontoolinput = () => {
  state.statusText = '加载思考记录…';
  updateStatusBadge();
};

app.ontoolresult = (result) => {
  const data = parseToolResult(result);
  if (data) {
    applyServerState(data);
    state.statusText = `共 ${state.thoughts.length} 条思考`;
    updateStatusBadge();
  }
};

app.onhostcontextchanged = (ctx) => {
  applyHostContext(ctx);
};

async function boot() {
  bindEvents();
  await app.connect();
  applyHostContext(app.getHostContext());
  await refreshState();
  state.pollTimer = setInterval(() => {
    void refreshState({ fromPoll: true });
  }, 2500);
}

boot().catch((err) => {
  state.statusText = `初始化失败: ${err.message}`;
  updateStatusBadge();
});
