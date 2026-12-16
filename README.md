# Thinking Translator（思考译文）

面向 **Google Antigravity Desktop / CLI** 的插件：当 Gemini 模型以英文输出思考过程（Thinking）时，自动调用本地或自定义大模型 API 将其翻译为中文，并同时提供**对话流内联显示**与**右侧辅助面板实时对照**两种视图。

## 功能特性

- **方案 A · 对话流内联译文（`PostInvocation` Hook）**
  - 每轮模型思考结束后自动读取本地 `transcript.jsonl` 新增的英文 `thinking`；
  - 通过 `metadata.user_markdown` 将译文直接内联渲染在对话流中（`systemMessage` 置空，**模型完全不可见，不消耗额外上下文 Token**）；
  - 本身已是中文的思考自动跳过；内置步骤去重与容错，绝不阻塞正常对话。
- **方案 B · 右侧辅助面板 & 侧栏全局视图（MCP App）**
  - 注册「思考译文」入口（支持右侧面板 `+ -> Plugins -> 思考译文` 与左侧导航栏入口）；
  - 自动跟随最新活跃会话，支持切换历史会话、展开/隐藏英文原文、单条重译、复制、倒序/正序浏览及 Markdown 渲染；
  - 内置设置抽屉，可直接切换协议、模型、Base URL、API Key、思考强度、翻译提示词以及**一键开关对话内联（方案 A）**。
- **共享缓存与零外部运行依赖**
  - AB 方案共用 `PLUGIN_DATA` 下的配置与缓存（缓存键绑定原文与提示词，修改提示词后自动重译，不重复调 API）；
  - 已预打包单文件 `dist/mcp-server.mjs` 与 `dist/panel.html`，**安装后无需 `npm install`**，本机具备 Node.js >= 20 即可开箱使用。

## 安装

### 方式一：通过 Antigravity CLI 一键安装（推荐）

```bash
agy plugin install https://github.com/yanyoo2000/antigravity-thinking-translator
```

安装完成后重启或刷新 Antigravity Desktop，即可在左侧栏和右侧 `+ -> Plugins` 中看到 **思考译文**。

### 方式二：手动克隆到全局插件目录

```bash
# macOS / Linux
git clone https://github.com/yanyoo2000/antigravity-thinking-translator.git ~/.gemini/config/plugins/thinking-translator

# Windows (PowerShell)
git clone https://github.com/yanyoo2000/antigravity-thinking-translator.git "$env:USERPROFILE\.gemini\config\plugins\thinking-translator"
```

## 翻译接口配置

默认配置直接适配本地 **Magpie** 网关：

| 配置项 | 默认值 | 说明 |
| :--- | :--- | :--- |
| API 协议 | `responses` | 支持 `responses` / `openai` / `anthropic` / `gemini` |
| Base URL | `http://127.0.0.1:3425/v1` | 任意兼容端点地址 |
| API Key | `magpie` | 对应服务的 API 密钥 |
| 模型 ID | `workbuddy/deepseek-v4.1-flash` | 翻译所用模型 |
| 思考强度 | `low` | 支持 `low` / `medium` / `high` / `none` |
| 翻译提示词 | `翻译` | 可在右侧面板「设置」中随时自定义 |

如果你使用其他服务（如 DeepSeek 官方、硅基流动、OpenAI、本地 Ollama 等），打开 **思考译文** 面板点击 **设置**，填入对应的协议、Base URL、模型 ID 和 API Key，点击 **测试连接** 并 **保存配置** 即可（AB 两套方案实时共用）。

## 本地开发与构建

```bash
npm install
npm run build        # 重新打包 dist/panel.html 和 dist/mcp-server.mjs
agy plugin validate --strict .
```

## License

[MIT](./LICENSE)
