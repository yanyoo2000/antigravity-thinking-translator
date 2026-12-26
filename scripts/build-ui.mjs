import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

async function build() {
  const result = await esbuild.build({
    entryPoints: [path.join(ROOT, 'ui', 'app.js')],
    bundle: true,
    write: false,
    format: 'esm',
    charset: 'utf8',
    minify: true,
    target: ['es2022'],
  });

  const bundledJs = result.outputFiles[0].text;
  const safeJs = bundledJs.replace(/<\/script>/gi, '<\\/script>');

  const html = `<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1" />
  <title>思考译文 - Thinking Translator</title>
  <style>
    :root {
      color-scheme: light dark;
      --bg-1: var(--color-background-primary, #181a1f);
      --bg-2: var(--color-background-secondary, #20232a);
      --bg-3: var(--color-background-tertiary, #2a2e38);
      --fg-1: var(--color-text-primary, #eaedf2);
      --fg-2: var(--color-text-secondary, #9aa2b1);
      --fg-3: var(--color-text-tertiary, #6c7382);
      --bd-1: var(--color-border-primary, rgba(255, 255, 255, 0.09));
      --bd-2: var(--color-border-secondary, rgba(255, 255, 255, 0.055));
      --accent: var(--color-text-info, #7db1ff);
      --accent-bg: var(--color-background-info, rgba(125, 177, 255, 0.12));
      --ok: var(--color-text-success, #5ec98c);
      --ok-bg: var(--color-background-success, rgba(94, 201, 140, 0.13));
      --err: var(--color-text-danger, #f28b82);
      --err-bg: var(--color-background-danger, rgba(242, 139, 130, 0.13));
      --warn: var(--color-text-warning, #f6c453);
      --warn-bg: var(--color-background-warning, rgba(246, 196, 83, 0.14));
      --font: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
      --mono: ui-monospace, SFMono-Regular, "JetBrains Mono", Menlo, Consolas, monospace;
      --content-max: 820px;
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      background: var(--bg-1);
      color: var(--fg-1);
      font-family: var(--font);
      font-size: 13.5px;
      line-height: 1.65;
      -webkit-font-smoothing: antialiased;
    }

    /* 极细自定义滚动条 */
    ::-webkit-scrollbar { width: 6px; height: 6px; }
    ::-webkit-scrollbar-track { background: transparent; }
    ::-webkit-scrollbar-thumb {
      background: color-mix(in srgb, var(--fg-3) 35%, transparent);
      border-radius: 999px;
    }
    ::-webkit-scrollbar-thumb:hover {
      background: color-mix(in srgb, var(--fg-2) 55%, transparent);
    }

    .shell {
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }

    /* 顶部通透吸顶控制区 */
    .topbar {
      flex: 0 0 auto;
      background: color-mix(in srgb, var(--bg-1) 88%, var(--bg-2));
      border-bottom: 1px solid var(--bd-2);
      padding: 12px 18px 10px;
    }

    .topbar-inner {
      max-width: var(--content-max);
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 9px;
    }

    .row {
      display: flex;
      align-items: center;
      gap: 8px;
    }

    .row-controls {
      justify-content: space-between;
      flex-wrap: wrap;
      gap: 6px;
    }

    .control-group {
      display: flex;
      align-items: center;
      gap: 5px;
      flex-wrap: wrap;
    }

    /* 会话下拉选择器 */
    .select-wrap {
      position: relative;
      flex: 1 1 auto;
      min-width: 0;
    }

    .select-wrap::after {
      content: "";
      position: absolute;
      right: 11px;
      top: 50%;
      width: 6px;
      height: 6px;
      border-right: 1.5px solid var(--fg-3);
      border-bottom: 1.5px solid var(--fg-3);
      transform: translateY(-65%) rotate(45deg);
      pointer-events: none;
    }

    #conv-select {
      width: 100%;
      height: 34px;
      padding: 0 30px 0 12px;
      appearance: none;
      background: var(--bg-2);
      color: var(--fg-1);
      border: 1px solid var(--bd-1);
      border-radius: 9px;
      font-family: inherit;
      font-size: 12.5px;
      font-weight: 500;
      outline: none;
      cursor: pointer;
      transition: border-color 0.15s, background 0.15s;
    }
    #conv-select:hover {
      border-color: color-mix(in srgb, var(--fg-2) 35%, transparent);
    }
    #conv-select:focus {
      border-color: var(--accent);
    }

    /* 刷新图标按钮 */
    .icon-btn {
      width: 34px;
      height: 34px;
      padding: 0;
      border-radius: 9px;
      border: 1px solid var(--bd-1);
      background: var(--bg-2);
      color: var(--fg-2);
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      transition: background 0.15s, color 0.15s, border-color 0.15s;
    }
    .icon-btn svg { width: 15px; height: 15px; }
    .icon-btn:hover {
      background: var(--bg-3);
      color: var(--fg-1);
    }
    .icon-btn.spinning svg {
      animation: spin 0.7s linear infinite;
    }
    @keyframes spin {
      to { transform: rotate(360deg); }
    }

    /* 极简开关胶囊 */
    .toggle-pill {
      height: 27px;
      padding: 0 10px;
      border-radius: 999px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--fg-2);
      font-family: inherit;
      font-size: 12px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 6px;
      white-space: nowrap;
      transition: background 0.15s, color 0.15s, border-color 0.15s;
    }
    .toggle-pill:hover {
      background: color-mix(in srgb, var(--bg-3) 70%, transparent);
      color: var(--fg-1);
    }
    .toggle-pill .pill-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--fg-3);
      opacity: 0.55;
      transition: background 0.15s, opacity 0.15s, box-shadow 0.15s;
    }
    .toggle-pill.active {
      background: var(--bg-2);
      border-color: var(--bd-1);
      color: var(--fg-1);
      font-weight: 500;
    }
    .toggle-pill.active .pill-dot {
      background: var(--accent);
      opacity: 1;
      box-shadow: 0 0 0 2.5px var(--accent-bg);
    }

    .ghost-btn {
      height: 27px;
      padding: 0 8px;
      border-radius: 7px;
      border: 1px solid transparent;
      background: transparent;
      color: var(--fg-2);
      font-family: inherit;
      font-size: 12px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      transition: background 0.15s, color 0.15s;
    }
    .ghost-btn svg { width: 13.5px; height: 13.5px; }
    .ghost-btn:hover {
      background: color-mix(in srgb, var(--bg-3) 70%, transparent);
      color: var(--fg-1);
    }
    .ghost-btn.active {
      background: var(--accent-bg);
      color: var(--accent);
    }

    .status-chip {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11.5px;
      color: var(--fg-3);
      padding: 0 4px;
      white-space: nowrap;
      font-variant-numeric: tabular-nums;
    }
    .status-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      background: var(--fg-3);
    }
    .status-dot[data-state="ready"] { background: var(--ok); }
    .status-dot[data-state="warn"] { background: var(--warn); }
    .status-dot[data-state="busy"] {
      background: var(--accent);
      animation: pulse 1.2s ease-in-out infinite;
    }
    @keyframes pulse {
      0%, 100% { opacity: 0.4; transform: scale(0.9); }
      50% { opacity: 1; transform: scale(1.25); }
    }

    /* 主滚动区域 */
    .scroll-area {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 16px 18px 32px;
    }

    .container {
      max-width: var(--content-max);
      margin: 0 auto;
      display: flex;
      flex-direction: column;
      gap: 14px;
    }

    /* 未配置首次引导横幅 */
    .setup-banner {
      background: var(--bg-2);
      border: 1px solid color-mix(in srgb, var(--accent) 32%, var(--bd-1));
      border-radius: 12px;
      padding: 13px 16px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      flex-wrap: wrap;
    }
    .setup-banner[hidden] { display: none; }
    .setup-text {
      display: flex;
      flex-direction: column;
      gap: 2px;
    }
    .setup-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--fg-1);
    }
    .setup-desc {
      font-size: 12px;
      color: var(--fg-2);
    }

    /* 独立居中设置卡片 */
    .settings-card {
      background: var(--bg-2);
      border: 1px solid var(--bd-1);
      border-radius: 13px;
      padding: 16px 18px;
      display: flex;
      flex-direction: column;
      gap: 12px;
    }
    .settings-card[hidden] { display: none; }

    .settings-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
    }
    .settings-title {
      font-size: 13px;
      font-weight: 600;
      color: var(--fg-1);
    }
    .settings-sub {
      font-size: 11.5px;
      color: var(--fg-3);
      margin-top: 1px;
    }

    .settings-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 10px;
    }

    .field {
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .field label {
      font-size: 11.5px;
      font-weight: 500;
      color: var(--fg-2);
    }
    .field input,
    .field select,
    .field textarea {
      background: var(--bg-1);
      color: var(--fg-1);
      border: 1px solid var(--bd-1);
      border-radius: 8px;
      font-family: inherit;
      font-size: 12.5px;
      outline: none;
      transition: border-color 0.15s, box-shadow 0.15s;
    }
    .field input,
    .field select {
      height: 32px;
      padding: 0 10px;
    }
    .field textarea {
      padding: 8px 10px;
      min-height: 62px;
      line-height: 1.5;
      resize: vertical;
    }
    .field input:focus,
    .field select:focus,
    .field textarea:focus {
      border-color: var(--accent);
      box-shadow: 0 0 0 2.5px var(--accent-bg);
    }

    .settings-foot {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      padding-top: 2px;
    }

    .btn {
      height: 30px;
      padding: 0 13px;
      border-radius: 8px;
      border: 1px solid var(--bd-1);
      background: var(--bg-1);
      color: var(--fg-1);
      font-family: inherit;
      font-size: 12px;
      font-weight: 500;
      cursor: pointer;
      transition: background 0.15s, border-color 0.15s;
    }
    .btn:hover { background: var(--bg-3); }
    .btn-primary {
      background: var(--accent-bg);
      border-color: color-mix(in srgb, var(--accent) 45%, transparent);
      color: var(--accent);
    }
    .btn-primary:hover {
      background: color-mix(in srgb, var(--accent) 22%, transparent);
    }

    .feedback {
      font-size: 12px;
      color: var(--fg-2);
      flex: 1 1 auto;
    }
    .feedback[data-tone="ok"] { color: var(--ok); }
    .feedback[data-tone="err"] { color: var(--err); }

    /* 思考译文列表 */
    .list {
      display: flex;
      flex-direction: column;
      gap: 12px;
    }

    .card {
      background: var(--bg-2);
      border: 1px solid var(--bd-2);
      border-radius: 12px;
      padding: 15px 18px;
      display: flex;
      flex-direction: column;
      gap: 11px;
      transition: border-color 0.16s, background 0.16s;
    }
    .card:hover {
      border-color: var(--bd-1);
    }

    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 10px;
      min-height: 22px;
    }

    .card-meta {
      display: flex;
      align-items: center;
      gap: 8px;
      flex-wrap: wrap;
      min-width: 0;
    }

    .step-tag {
      font-size: 12px;
      font-weight: 600;
      color: var(--fg-1);
      font-variant-numeric: tabular-nums;
      letter-spacing: 0.01em;
    }

    .time-tag {
      font-size: 11.5px;
      color: var(--fg-3);
      font-variant-numeric: tabular-nums;
    }

    .duration-tag {
      font-size: 11px;
      color: var(--fg-2);
      background: color-mix(in srgb, var(--bg-3) 65%, transparent);
      padding: 1px 6px;
      border-radius: 5px;
      font-variant-numeric: tabular-nums;
      white-space: nowrap;
    }

    /* 克制的状态指示 */
    .dot-pill {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      font-size: 11px;
      font-weight: 500;
      border-radius: 999px;
    }
    .dot-done {
      width: 7px;
      height: 7px;
      background: var(--ok);
      box-shadow: 0 0 0 2.5px var(--ok-bg);
    }
    .dot-zh {
      padding: 1px 7px;
      background: var(--bg-3);
      color: var(--fg-2);
    }
    .dot-loading {
      padding: 1px 7px;
      background: var(--accent-bg);
      color: var(--accent);
    }
    .dot-pending {
      padding: 1px 7px;
      background: var(--warn-bg);
      color: var(--warn);
    }
    .dot-err {
      padding: 1px 7px;
      background: var(--err-bg);
      color: var(--err);
    }

    .tools-wrap {
      display: inline-flex;
      align-items: center;
      gap: 4px;
      max-width: 240px;
      overflow: hidden;
    }
    .tool-pill {
      font-family: var(--mono);
      font-size: 10.5px;
      color: var(--fg-3);
      background: color-mix(in srgb, var(--bg-1) 75%, transparent);
      padding: 1px 6px;
      border-radius: 5px;
      white-space: nowrap;
    }
    .tool-more {
      font-family: var(--font);
    }

    /* 卡片操作栏：默认低调，hover 时清晰呈现 */
    .card-actions {
      display: flex;
      align-items: center;
      gap: 2px;
      opacity: 0.5;
      transition: opacity 0.16s;
      flex-shrink: 0;
    }
    .card:hover .card-actions,
    .card:focus-within .card-actions {
      opacity: 1;
    }

    .icon-action {
      height: 24px;
      padding: 0 7px;
      border-radius: 6px;
      border: none;
      background: transparent;
      color: var(--fg-2);
      font-family: inherit;
      font-size: 11.5px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
      transition: background 0.14s, color 0.14s;
    }
    .icon-action svg { width: 12.5px; height: 12.5px; flex-shrink: 0; }
    .icon-action:hover:not(:disabled) {
      background: var(--bg-3);
      color: var(--fg-1);
    }
    .icon-action.is-on {
      color: var(--accent);
    }
    .icon-action.is-copied {
      color: var(--ok);
    }
    .icon-action:disabled {
      opacity: 0.4;
      cursor: default;
    }

    /* 译文正文：高舒适度阅读排版 */
    .thought-body {
      font-size: 14px;
      line-height: 1.74;
      letter-spacing: 0.01em;
      color: var(--fg-1);
      word-break: break-word;
    }
    .thought-body.md {
      display: flex;
      flex-direction: column;
      gap: 9px;
    }
    .thought-body.md p { margin: 0; }
    .thought-body.md ul,
    .thought-body.md ol {
      margin: 0;
      padding-left: 19px;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .thought-body.md li::marker {
      color: var(--accent);
    }
    .thought-body.md strong {
      color: var(--fg-1);
      font-weight: 600;
    }
    .thought-body.md code {
      font-family: var(--mono);
      font-size: 12px;
      padding: 1.5px 5.5px;
      border-radius: 5px;
      background: var(--bg-3);
      color: var(--accent);
    }
    .thought-body.md .md-heading {
      font-weight: 600;
      color: var(--fg-1);
    }
    .thought-body.muted {
      font-size: 12.5px;
      color: var(--fg-3);
    }
    .thought-body.err {
      font-size: 12.5px;
      color: var(--err);
    }

    /* 加载骨架屏与分段逐段渲染 */
    .para-list {
      display: flex;
      flex-direction: column;
      gap: 10px;
    }
    .para-seg {
      display: flex;
      flex-direction: column;
      gap: 4px;
    }
    .para-seg + .para-seg {
      padding-top: 8px;
      border-top: 1px dashed var(--bd-2);
    }
    .para-status {
      font-size: 11px;
      color: var(--accent);
      font-variant-numeric: tabular-nums;
    }
    .para-dur {
      align-self: flex-end;
      font-size: 10.5px;
      color: var(--fg-3);
      font-variant-numeric: tabular-nums;
    }

    .skeleton {
      display: flex;
      flex-direction: column;
      gap: 8px;
      padding: 4px 0;
    }
    .sk-line {
      height: 12px;
      border-radius: 6px;
      background: linear-gradient(
        90deg,
        color-mix(in srgb, var(--bg-3) 70%, transparent) 25%,
        color-mix(in srgb, var(--fg-3) 22%, var(--bg-3)) 50%,
        color-mix(in srgb, var(--bg-3) 70%, transparent) 75%
      );
      background-size: 200% 100%;
      animation: shimmer 1.4s infinite linear;
    }
    .sk-line.w90 { width: 92%; }
    .sk-line.w72 { width: 68%; }
    @keyframes shimmer {
      0% { background-position: 200% 0; }
      100% { background-position: -200% 0; }
    }

    /* 原文引用区：去套娃边框，改为克制的左细竖线引用 */
    .original-quote {
      margin-top: 2px;
      padding: 6px 0 6px 12px;
      border-left: 2px solid color-mix(in srgb, var(--fg-3) 38%, transparent);
    }
    .original-label {
      font-size: 10.5px;
      text-transform: uppercase;
      letter-spacing: 0.06em;
      color: var(--fg-3);
      margin-bottom: 4px;
    }
    .original-text {
      font-size: 12.5px;
      line-height: 1.6;
      color: var(--fg-2);
      opacity: 0.86;
      white-space: pre-wrap;
      word-break: break-word;
    }

    /* 空状态 */
    .empty-state {
      margin: 56px auto;
      text-align: center;
      padding: 24px 16px;
      max-width: 320px;
      display: flex;
      flex-direction: column;
      align-items: center;
      gap: 8px;
    }
    .empty-icon {
      width: 38px;
      height: 38px;
      border-radius: 11px;
      background: var(--bg-2);
      border: 1px solid var(--bd-1);
      color: var(--accent);
      display: flex;
      align-items: center;
      justify-content: center;
      margin-bottom: 4px;
    }
    .empty-icon svg { width: 18px; height: 18px; }
    .empty-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--fg-1);
    }
    .empty-desc {
      font-size: 12.5px;
      color: var(--fg-3);
    }

    /* 窄右侧面板（aux_pane）自适应收紧 */
    @media (max-width: 560px) {
      .topbar { padding: 10px 12px 9px; }
      .scroll-area { padding: 12px 12px 24px; }
      .card { padding: 13px 14px; border-radius: 10px; }
      .settings-grid { grid-template-columns: 1fr; }
      .icon-action span { display: none; }
      .card-actions { opacity: 0.85; }
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="topbar-inner">
        <div class="row">
          <div class="select-wrap">
            <select id="conv-select" title="选择会话"></select>
          </div>
          <button id="btn-refresh" class="icon-btn" title="刷新会话思考">
            <span id="icon-refresh"></span>
          </button>
        </div>

        <div class="row row-controls">
          <div class="control-group">
            <button id="btn-auto-translate" class="toggle-pill" title="自动翻译新捕获的英文思考">
              <span class="pill-dot"></span><span>自动翻译</span>
            </button>
            <button id="btn-inline-hook" class="toggle-pill" title="方案 A：是否在主对话流内联显示思考译文">
              <span class="pill-dot"></span><span>对话内联</span>
            </button>
            <button id="btn-show-original" class="toggle-pill" title="默认展开英文原文">
              <span class="pill-dot"></span><span>原文对照</span>
            </button>
          </div>

          <div class="control-group">
            <span class="status-chip">
              <span id="status-dot" class="status-dot"></span>
              <span id="status-text">连接中…</span>
            </span>
            <button id="btn-order" class="ghost-btn" title="切换排序方式">
              <span id="icon-sort"></span><span id="order-label">最新</span>
            </button>
            <button id="btn-settings" class="ghost-btn" title="配置翻译模型与接口">
              <span id="icon-settings"></span><span>设置</span>
            </button>
          </div>
        </div>
      </div>
    </header>

    <div class="scroll-area">
      <div class="container">
        <section id="setup-banner" class="setup-banner" hidden>
          <div class="setup-text">
            <div class="setup-title">首次使用：填写 DeepSeek API Key 即可开始</div>
            <div class="setup-desc">已默认连接 DeepSeek 官网（Responses · deepseek-flash），仅需填写 API Key；也可在设置中切换其他服务或本地模型。</div>
          </div>
          <button id="btn-open-setup" class="btn btn-primary">填写 API Key</button>
        </section>

        <section id="settings-drawer" class="settings-card" hidden>
          <div class="settings-head">
            <div>
              <div class="settings-title">翻译引擎设置</div>
              <div class="settings-sub">配置由对话内联（方案 A）与面板（方案 B）共享，保存后即时生效</div>
            </div>
            <button id="btn-close-settings" class="ghost-btn" title="收起设置">
              <span id="icon-close-settings"></span>
            </button>
          </div>

          <div class="settings-grid">
            <div class="field">
              <label for="cfg-protocol">API 协议</label>
              <select id="cfg-protocol">
                <option value="responses">Responses（最快）</option>
                <option value="openai">OpenAI Chat Completions</option>
                <option value="anthropic">Anthropic Messages</option>
                <option value="gemini">Gemini generateContent</option>
              </select>
            </div>
            <div class="field">
              <label for="cfg-effort">思考强度</label>
              <select id="cfg-effort">
                <option value="none">none（关闭，推荐）</option>
                <option value="low">low</option>
                <option value="medium">medium</option>
                <option value="high">high</option>
              </select>
            </div>
          </div>

          <div class="field">
            <label for="cfg-base-url">Base URL</label>
            <input id="cfg-base-url" type="text" placeholder="例如 https://api.deepseek.com 或 http://127.0.0.1:11434/v1" />
          </div>

          <div class="settings-grid">
            <div class="field">
              <label for="cfg-model">模型 ID</label>
              <input id="cfg-model" type="text" placeholder="例如 deepseek-flash / deepseek-chat / gpt-4.1-mini" />
            </div>
            <div class="field">
              <label for="cfg-api-key">API Key</label>
              <input id="cfg-api-key" type="password" placeholder="sk-...（本地免鉴权服务可留空）" />
            </div>
          </div>

          <div class="field">
            <label for="cfg-prompt">翻译提示词</label>
            <textarea id="cfg-prompt"></textarea>
          </div>

          <div class="settings-foot">
            <button id="btn-save-settings" class="btn btn-primary">保存配置</button>
            <button id="btn-test-conn" class="btn">测试连接</button>
            <span id="settings-feedback" class="feedback"></span>
          </div>
        </section>

        <main id="thought-list" class="list"></main>
      </div>
    </div>
  </div>

  <script type="module">${safeJs}</script>
</body>
</html>
`;

  const distDir = path.join(ROOT, 'dist');
  fs.mkdirSync(distDir, { recursive: true });
  const outPath = path.join(distDir, 'panel.html');
  fs.writeFileSync(outPath, html, 'utf8');
  process.stdout.write(`Built ${outPath} (${Buffer.byteLength(html, 'utf8')} bytes)\n`);
}

build().catch((err) => {
  process.stderr.write(`${err.stack || err.message}\n`);
  process.exit(1);
});
