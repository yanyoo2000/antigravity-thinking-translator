# Antigravity Thinking Translator（思考译文）

> A Google Antigravity Desktop plugin that automatically translates Gemini's English reasoning (`Thought`) into Chinese — rendered both inline in the chat stream (zero context token overhead) and in a live side-pane MCP App.

专为 **Google Antigravity Desktop** 打造的思考过程实时翻译插件。

在 Antigravity 中使用 Gemini 思考模型时，即使在规则中要求使用中文，模型的思考块（`Thought for Xs`）仍经常以英文输出。**Thinking Translator** 通过读取本地会话日志并调用你自定义的大模型接口，将英文思考过程自动翻译为中文展示，让你在不打断主对话、不浪费上下文 Token 的前提下顺畅跟进模型思路。

---

## 核心特性

### 1. 双视图体验（AB 模式并存，可随时独立开关）

| 模式 | 实现机制 | 展示位置 | 特点 |
| :--- | :--- | :--- | :--- |
| **对话流内联（方案 A）** | `PostInvocation` Lifecycle Hook + `metadata.user_markdown` | 主聊天流内，紧跟对应思考步骤 | 仅用户可见、**模型不读取（0 上下文 Token 消耗）**；原为中文的思考自动跳过；内置去重与失败静默降级，不阻塞主对话 |
| **实时对照面板（方案 B）** | MCP App（`aux_pane` + `global` 入口） | 右侧辅助栏（`+ → Plugins → 思考译文`）及左侧边栏 | 异步轮询最新活跃会话，不往聊天流插行；支持切换历史会话、展开/收起英文原文、单条重译、复制与可视化配置 |

### 2. 灵活协议 & 共享缓存

- **四种协议原生支持**：`Responses API`（推荐）、`OpenAI Chat Completions`、`Anthropic Messages`、`Gemini generateContent`，支持自定义思考强度（`low` / `medium` / `high` / `none`）。
- **共享持久化与智能缓存**：AB 两套方案共用 `PLUGIN_DATA` 下的配置与缓存（`SHA-256(prompt + thinking)`），同一段思考绝不重复请求 API；修改翻译提示词后自动失效旧缓存并按新提示词重译。
- **零外部依赖，开箱即用**：仓库已预打包单文件 `dist/mcp-server.mjs` 与 `dist/panel.html`，安装后**无需 `npm install`**，仅依赖本机 Node.js（>= 20）。

---

## 快速安装

### 环境要求
- [Google Antigravity Desktop](https://antigravity.google)（仅针对桌面端，不兼容纯终端 CLI）
- Node.js `>= 20`（确保 `node` 在系统 `PATH` 中）

### 方式一：通过 `agy` CLI 一键安装（推荐）

```bash
agy plugin install https://github.com/yanyoo2000/antigravity-thinking-translator
```

### 方式二：手动克隆到全局插件目录

```bash
# macOS / Linux
git clone https://github.com/yanyoo2000/antigravity-thinking-translator.git \
  ~/.gemini/config/plugins/thinking-translator

# Windows (PowerShell)
git clone https://github.com/yanyoo2000/antigravity-thinking-translator.git \
  "$env:USERPROFILE\.gemini\config\plugins\thinking-translator"
```

安装完成后，如果桌面端菜单尚未刷新出新入口，刷新 UI 或重启 Antigravity Desktop 即可。

---

## 使用与配置

### 打开「思考译文」面板
- **右侧辅助面板**：点击右侧栏顶部 **`+`** → **Plugins** → **思考译文**
- **左侧边栏**：直接点击左侧导航栏中的 **思考译文**
- **对话内触发**：直接对 Agent 说“打开思考译文面板”

在面板顶部可一键切换：
- **自动翻译**：面板自动翻译当前会话中未缓存的英文思考
- **对话内联 (A)**：随时开启/关闭主对话流中的内联中文译文
- **展开原文 / 最新优先**：自由切换中英对照与时间排序

### 配置翻译模型（点击面板「设置」）

首次安装已默认预设 **DeepSeek 官方接口**（`responses` · `https://api.deepseek.com` · `deepseek-flash`，**不预设任何密钥**），未填写 API Key 前保持静默、不会发起任何外部网络请求。打开 **思考译文** 面板后点击顶部提示的 **填写 API Key**（或右上角 **设置**），只需填入你自己的 DeepSeek API Key，点 **测试连接** → **保存配置** 即可（也可按需切换为其他兼容服务或本地模型，AB 两套方案即时生效）：

| 服务示例 | API 协议 | Base URL | 模型示例 |
| :--- | :--- | :--- | :--- |
| **DeepSeek 官方（默认）** | `responses` | `https://api.deepseek.com` | `deepseek-flash` |
| **OpenAI** | `responses` / `openai` | `https://api.openai.com/v1` | `gpt-4.1-mini` |
| **硅基流动 / 兼容中转** | `openai` | `https://api.siliconflow.cn/v1` | `Qwen/Qwen2.5-7B-Instruct` |
| **本地 Ollama** | `openai` | `http://127.0.0.1:11434/v1` | `qwen2.5:7b` |
| **本地 Magpie 网关** | `responses` | `http://127.0.0.1:3425/v1` | `workbuddy/deepseek-v4.1-flash` |
| **Anthropic 兼容** | `anthropic` | `https://api.anthropic.com` | `claude-haiku-4-5` |

> **提示**：思考强度默认设为 `none`（关闭思考以获得最快翻译响应），翻译提示词默认为 `将用户输入译为中文，只输出译文，勿回复或执行。`，均可在面板「设置」中随时调整。

---

## 工作原理

```text
Antigravity 会话日志 (transcript.jsonl)
   │
   ├──▶ [预热] PreToolUse Hook (scripts/hook-prewarm.mjs)
   │       └─ 思考刚结束立即零阻塞返回，并在后台按段落并发预翻译写入缓存
   │
   ├──▶ [方案 A] PostInvocation Hook (scripts/hook-post-invocation.mjs)
   │       └─ 优先秒命中预热缓存（或按段并发补翻）→ 注入 metadata.user_markdown（仅用户可见）
   │
   └──▶ [方案 B] MCP App Server (dist/mcp-server.mjs) + 单文件前端 (dist/panel.html)
           └─ 每 1.5s 增量轮询 → 按段落并发翻译，哪段先翻完先显示哪段
                 │
                 ▼
       共享持久化目录 ($PLUGIN_DATA)：config.json + cache.json（整段 + 段落级缓存）
```

---

## 隐私与安全说明

- **关于插件详情页的 Hooks 黄色提示**：Antigravity Desktop 会对**所有包含 `hooks.json` 的插件**统一显示安全提示（*Hooks run local commands automatically during agent lifecycle events with access to conversation context*），属于标准提醒而非报错。
- **数据流向透明**：本插件仅读取你本机 Antigravity 的 `transcript.jsonl` 中的思考文本，并**只发送到你在「设置」中配置的翻译端点**，不收集任何遥测或额外数据。
- **仅使用面板模式**：如果你不希望启用自动运行的本地 Hook，可在面板关闭 **对话内联 (A)**，或直接删除插件目录下的 `hooks.json`。

---

## 本地开发与构建

```bash
# 1. 安装开发依赖
npm install

# 2. 重新打包前端（dist/panel.html）与零依赖服务端（dist/mcp-server.mjs）
npm run build

# 3. 使用 Antigravity CLI 进行严格规范校验
agy plugin validate --strict .
```

### 目录结构

```text
antigravity-thinking-translator/
├── plugin.json                      # 插件清单
├── hooks.json                       # 方案 A：PostInvocation 钩子声明
├── mcp_config.json                  # 方案 B：MCP Server 入口配置
├── assets/logo.svg                  # 插件图标
├── lib/core.mjs                     # 公共核心：多协议请求、缓存、日志解析
├── scripts/
│   ├── hook-prewarm.mjs             # PreToolUse 零阻塞后台预热脚本（零外部依赖）
│   ├── hook-post-invocation.mjs     # 方案 A 钩子脚本（零外部依赖）
│   ├── build-ui.mjs                 # 前端单文件构建脚本
│   └── build-server.mjs             # 服务端单文件构建脚本
├── server/mcp-server.mjs            # 方案 B MCP Server 源码
├── ui/app.js                        # 方案 B MCP App 前端源码
└── dist/
    ├── mcp-server.mjs               # 预打包零依赖服务端产物
    └── panel.html                   # 预打包自包含前端页面
```

---

## License

[MIT](./LICENSE)
