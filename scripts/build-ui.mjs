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
      --bg-1: var(--color-background-primary, #17191e);
      --bg-2: var(--color-background-secondary, #1f2229);
      --bg-3: var(--color-background-tertiary, #292d36);
      --fg-1: var(--color-text-primary, #e8eaed);
      --fg-2: var(--color-text-secondary, #9aa0a6);
      --fg-3: var(--color-text-tertiary, #777d85);
      --bd-1: var(--color-border-primary, #303540);
      --bd-2: var(--color-border-secondary, #262a33);
      --accent: var(--color-text-info, #8ab4f8);
      --accent-bg: var(--color-background-info, rgba(138, 180, 248, 0.14));
      --ok: var(--color-text-success, #81c995);
      --ok-bg: var(--color-background-success, rgba(129, 201, 149, 0.14));
      --err: var(--color-text-danger, #f28b82);
      --err-bg: var(--color-background-danger, rgba(242, 139, 130, 0.14));
      --warn: var(--color-text-warning, #fdd663);
      --warn-bg: var(--color-background-warning, rgba(253, 214, 99, 0.14));
      --font: var(--font-sans, -apple-system, BlinkMacSystemFont, "Segoe UI", "PingFang SC", "Microsoft YaHei", sans-serif);
    }

    * { box-sizing: border-box; }
    html, body {
      margin: 0;
      padding: 0;
      height: 100%;
      background: var(--bg-1);
      color: var(--fg-1);
      font-family: var(--font);
      font-size: 13px;
      line-height: 1.55;
    }

    .shell {
      display: flex;
      flex-direction: column;
      height: 100vh;
      overflow: hidden;
    }

    .topbar {
      flex: 0 0 auto;
      padding: 10px 12px;
      background: var(--bg-2);
      border-bottom: 1px solid var(--bd-1);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .row {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
    }

    .row-main {
      flex-wrap: nowrap;
    }

    select, input, textarea {
      background: var(--bg-1);
      color: var(--fg-1);
      border: 1px solid var(--bd-1);
      border-radius: 6px;
      font-family: inherit;
      font-size: 12px;
      outline: none;
    }
    select:focus, input:focus, textarea:focus {
      border-color: var(--accent);
    }

    #conv-select {
      flex: 1 1 auto;
      min-width: 0;
      height: 28px;
      padding: 0 8px;
    }

    .btn, .chip {
      height: 26px;
      padding: 0 9px;
      border-radius: 6px;
      border: 1px solid var(--bd-1);
      background: var(--bg-1);
      color: var(--fg-2);
      font-size: 11.5px;
      cursor: pointer;
      display: inline-flex;
      align-items: center;
      gap: 4px;
      white-space: nowrap;
      transition: background 0.12s, color 0.12s, border-color 0.12s;
    }
    .btn:hover, .chip:hover {
      background: var(--bg-3);
      color: var(--fg-1);
    }
    .chip.active {
      background: var(--accent-bg);
      color: var(--accent);
      border-color: var(--accent);
      font-weight: 500;
    }
    .btn-primary {
      background: var(--accent-bg);
      color: var(--accent);
      border-color: var(--accent);
      font-weight: 500;
    }

    .status {
      margin-left: auto;
      font-size: 11px;
      color: var(--fg-3);
      white-space: nowrap;
    }

    .settings {
      flex: 0 0 auto;
      padding: 10px 12px;
      background: var(--bg-2);
      border-bottom: 1px solid var(--bd-1);
      display: flex;
      flex-direction: column;
      gap: 8px;
    }
    .settings[hidden] { display: none; }

    .field {
      display: flex;
      flex-direction: column;
      gap: 3px;
    }
    .field label {
      font-size: 11px;
      color: var(--fg-2);
    }
    .field input, .field select {
      height: 28px;
      padding: 0 8px;
    }
    .field textarea {
      padding: 6px 8px;
      min-height: 54px;
      resize: vertical;
    }
    .settings-grid {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 8px;
    }
    .feedback {
      font-size: 11.5px;
      color: var(--fg-2);
      min-height: 16px;
    }

    .list {
      flex: 1 1 auto;
      overflow-y: auto;
      padding: 10px 12px 18px;
      display: flex;
      flex-direction: column;
      gap: 10px;
    }

    .card {
      background: var(--bg-2);
      border: 1px solid var(--bd-1);
      border-radius: 8px;
      padding: 10px 12px;
      display: flex;
      flex-direction: column;
      gap: 8px;
    }

    .card-head {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
      flex-wrap: wrap;
    }

    .card-meta {
      display: flex;
      align-items: center;
      gap: 6px;
      flex-wrap: wrap;
      min-width: 0;
    }

    .step-tag {
      font-size: 11px;
      font-weight: 600;
      color: var(--fg-1);
    }

    .time-tag, .tool-tag {
      font-size: 11px;
      color: var(--fg-3);
      max-width: 180px;
      overflow: hidden;
      text-overflow: ellipsis;
      white-space: nowrap;
    }

    .badge {
      font-size: 10.5px;
      padding: 1px 6px;
      border-radius: 999px;
      font-weight: 500;
    }
    .badge-done { background: var(--ok-bg); color: var(--ok); }
    .badge-zh { background: var(--bg-3); color: var(--fg-2); }
    .badge-loading { background: var(--accent-bg); color: var(--accent); }
    .badge-pending { background: var(--warn-bg); color: var(--warn); }
    .badge-err { background: var(--err-bg); color: var(--err); }

    .card-actions {
      display: flex;
      align-items: center;
      gap: 4px;
    }

    .mini-btn {
      height: 22px;
      padding: 0 7px;
      border-radius: 5px;
      border: 1px solid var(--bd-1);
      background: var(--bg-1);
      color: var(--fg-2);
      font-size: 11px;
      cursor: pointer;
    }
    .mini-btn:hover:not(:disabled) {
      background: var(--bg-3);
      color: var(--fg-1);
    }
    .mini-btn:disabled {
      opacity: 0.5;
      cursor: default;
    }

    .thought-body {
      white-space: pre-wrap;
      word-break: break-word;
      color: var(--fg-1);
    }
    .thought-body.md {
      white-space: normal;
      display: flex;
      flex-direction: column;
      gap: 6px;
    }
    .thought-body.md p {
      margin: 0;
    }
    .thought-body.md ul,
    .thought-body.md ol {
      margin: 0;
      padding-left: 18px;
      display: flex;
      flex-direction: column;
      gap: 5px;
    }
    .thought-body.md li::marker {
      color: var(--accent);
    }
    .thought-body.md strong {
      color: var(--fg-1);
      font-weight: 600;
    }
    .thought-body.md code {
      font-family: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
      font-size: 11.5px;
      padding: 1px 5px;
      border-radius: 4px;
      background: var(--bg-3);
      color: var(--accent);
    }
    .thought-body.md .md-heading {
      font-weight: 600;
      color: var(--fg-1);
    }
    .thought-body.muted { color: var(--fg-3); }
    .thought-body.err { color: var(--err); }

    .original-box {
      padding: 8px 10px;
      border-radius: 6px;
      background: var(--bg-1);
      border: 1px solid var(--bd-2);
    }
    .original-label {
      font-size: 10.5px;
      color: var(--fg-3);
      margin-bottom: 4px;
    }
    .original-text {
      font-size: 12px;
      color: var(--fg-2);
      white-space: pre-wrap;
      word-break: break-word;
    }

    .empty-state {
      margin: auto;
      text-align: center;
      padding: 36px 16px;
      color: var(--fg-2);
    }
    .empty-title {
      font-size: 14px;
      font-weight: 600;
      color: var(--fg-1);
      margin-bottom: 6px;
    }
    .empty-desc {
      font-size: 12px;
      color: var(--fg-3);
    }
  </style>
</head>
<body>
  <div class="shell">
    <header class="topbar">
      <div class="row row-main">
        <select id="conv-select" title="选择会话"></select>
        <button id="btn-refresh" class="btn" title="立即刷新">刷新</button>
      </div>
      <div class="row">
        <button id="btn-auto-translate" class="chip" title="面板自动翻译新捕获的英文思考">自动翻译</button>
        <button id="btn-inline-hook" class="chip" title="方案 A：是否在主对话流内联显示思考译文">对话内联(A)</button>
        <button id="btn-show-original" class="chip" title="默认展开英文原文">展开原文</button>
        <button id="btn-order" class="chip" title="切换排序方式">最新优先</button>
        <button id="btn-settings" class="chip" title="配置翻译模型与接口">设置</button>
        <span id="status-text" class="status">加载中…</span>
      </div>
    </header>

    <section id="settings-drawer" class="settings" hidden>
      <div class="settings-grid">
        <div class="field">
          <label for="cfg-protocol">API 协议</label>
          <select id="cfg-protocol">
            <option value="responses">Responses (推荐/最快)</option>
            <option value="openai">OpenAI Chat Completions</option>
            <option value="anthropic">Anthropic Messages</option>
            <option value="gemini">Gemini generateContent</option>
          </select>
        </div>
        <div class="field">
          <label for="cfg-effort">思考强度</label>
          <select id="cfg-effort">
            <option value="low">low</option>
            <option value="medium">medium</option>
            <option value="high">high</option>
            <option value="none">none (关闭)</option>
          </select>
        </div>
      </div>
      <div class="field">
        <label for="cfg-base-url">Base URL</label>
        <input id="cfg-base-url" type="text" placeholder="http://127.0.0.1:3425/v1" />
      </div>
      <div class="settings-grid">
        <div class="field">
          <label for="cfg-model">模型 ID</label>
          <input id="cfg-model" type="text" placeholder="workbuddy/deepseek-v4.1-flash" />
        </div>
        <div class="field">
          <label for="cfg-api-key">API Key</label>
          <input id="cfg-api-key" type="password" placeholder="magpie" />
        </div>
      </div>
      <div class="field">
        <label for="cfg-prompt">翻译提示词</label>
        <textarea id="cfg-prompt"></textarea>
      </div>
      <div class="row">
        <button id="btn-save-settings" class="btn btn-primary">保存配置</button>
        <button id="btn-test-conn" class="btn">测试连接</button>
        <span id="settings-feedback" class="feedback"></span>
      </div>
    </section>

    <main id="thought-list" class="list"></main>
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
