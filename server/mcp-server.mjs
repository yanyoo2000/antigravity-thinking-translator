import fs from 'node:fs';
import path from 'node:path';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import {
  RESOURCE_MIME_TYPE,
  registerAppResource,
  registerAppTool,
} from '@modelcontextprotocol/ext-apps/server';
import { z } from 'zod';
import {
  PLUGIN_ROOT,
  findTranscriptPath,
  listConversations,
  loadConfig,
  readThoughts,
  saveConfig,
  setDataDir,
  translateText,
} from '../lib/core.mjs';

for (const arg of process.argv.slice(2)) {
  if (arg.startsWith('--data_dir=')) {
    setDataDir(arg.slice('--data_dir='.length));
  }
}

const APP_URI = 'ui://thinking-translator/panel.html';
const PANEL_HTML_PATH =
  process.env.THINKING_TRANSLATOR_HTML || path.join(PLUGIN_ROOT, 'dist', 'panel.html');

const server = new McpServer({
  name: 'thinking-translator',
  version: '0.3.0',
});

let cachedHtml = null;
let cachedHtmlMtimeMs = -1;

function loadPanelHtml() {
  const stat = fs.statSync(PANEL_HTML_PATH);
  if (cachedHtml !== null && cachedHtmlMtimeMs === stat.mtimeMs) {
    return cachedHtml;
  }
  cachedHtml = fs.readFileSync(PANEL_HTML_PATH, 'utf8');
  cachedHtmlMtimeMs = stat.mtimeMs;
  return cachedHtml;
}

function buildStatePayload(conversationId = '') {
  const conversations = listConversations(30);
  const config = loadConfig();

  let activeConv = null;
  if (conversationId) {
    activeConv = conversations.find((c) => c.id === conversationId) || null;
  }
  if (!activeConv && conversations.length > 0) {
    activeConv = conversations[0];
  }

  const transcriptPath = activeConv
    ? activeConv.transcriptPath
    : findTranscriptPath(conversationId);
  const thoughts = transcriptPath ? readThoughts(transcriptPath) : [];
  if (activeConv) {
    activeConv.thoughtCount = thoughts.length;
  }

  return {
    conversations: conversations.map(({ transcriptPath: _tp, ...rest }) => rest),
    activeConversationId: activeConv?.id || conversationId || '',
    thoughts,
    config,
  };
}

registerAppResource(
  server,
  'Thinking Translator Panel',
  APP_URI,
  {
    description: '实时展示并翻译 Gemini 英文思考过程的中文对照面板',
    mimeType: RESOURCE_MIME_TYPE,
    _meta: {
      ui: {
        prefersBorder: false,
      },
    },
  },
  async () => {
    const html = loadPanelHtml();
    return {
      contents: [
        {
          uri: APP_URI,
          mimeType: RESOURCE_MIME_TYPE,
          text: html,
          _meta: {
            ui: {
              prefersBorder: false,
            },
          },
        },
      ],
    };
  },
);

registerAppTool(
  server,
  'open_panel',
  {
    title: '思考译文',
    description: '打开「思考译文」右侧辅助面板，实时查看并翻译 Gemini 模型的英文思考过程。',
    inputSchema: z.object({
      conversationId: z
        .string()
        .optional()
        .describe('可选，指定会话 ID；留空则自动跟随最新活跃会话。'),
    }),
    _meta: {
      ui: {
        resourceUri: APP_URI,
      },
      'com.google.antigravity/ui': {
        entrypoints: [
          { type: 'aux_pane', title: '思考译文' },
          { type: 'global', title: '思考译文' },
        ],
      },
    },
  },
  async ({ conversationId } = {}) => {
    const payload = buildStatePayload(conversationId || '');
    return {
      content: [
        {
          type: 'text',
          text: `已打开「思考译文」面板（当前会话共 ${payload.thoughts.length} 条思考记录，对话内联翻译 A：${payload.config.inlineEnabled ? '开启' : '关闭'}）。`,
        },
      ],
      structuredContent: payload,
    };
  },
);

registerAppTool(
  server,
  'get_state',
  {
    title: '获取思考译文状态',
    description: '读取会话列表、思考记录和配置（仅面板内部调用）。',
    inputSchema: z.object({
      conversationId: z.string().optional(),
    }),
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ conversationId } = {}) => {
    const payload = buildStatePayload(conversationId || '');
    return {
      content: [{ type: 'text', text: JSON.stringify(payload) }],
      structuredContent: payload,
    };
  },
);

registerAppTool(
  server,
  'translate',
  {
    title: '翻译单条思考',
    description: '调用已配置的 OpenAI 兼容模型翻译单条思考或单段原文并写入共享缓存。',
    inputSchema: z.object({
      text: z.string(),
      force: z.boolean().optional(),
      split: z.boolean().optional(),
    }),
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ text, force = false, split = true }) => {
    const res = await translateText(text, { force, split });
    return {
      content: [{ type: 'text', text: res.translation }],
      structuredContent: res,
    };
  },
);

registerAppTool(
  server,
  'save_config',
  {
    title: '保存翻译配置',
    description: '持久化保存翻译网关、模型和 AB 方案开关配置。',
    inputSchema: z.object({
      protocol: z.enum(['responses', 'openai', 'anthropic', 'gemini']).optional(),
      baseUrl: z.string().optional(),
      apiKey: z.string().optional(),
      model: z.string().optional(),
      reasoningEffort: z.enum(['low', 'medium', 'high', 'none']).optional(),
      inlineEnabled: z.boolean().optional(),
      autoTranslate: z.boolean().optional(),
      showOriginal: z.boolean().optional(),
      systemPrompt: z.string().optional(),
    }),
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async (args = {}) => {
    const clean = {};
    for (const [k, v] of Object.entries(args)) {
      if (v !== undefined) clean[k] = v;
    }
    const config = saveConfig(clean);
    return {
      content: [{ type: 'text', text: 'ok' }],
      structuredContent: { config },
    };
  },
);

registerAppTool(
  server,
  'test_conn',
  {
    title: '测试翻译接口连通性',
    description: '使用指定或当前配置测试一次最小英译中请求。',
    inputSchema: z.object({
      protocol: z.enum(['responses', 'openai', 'anthropic', 'gemini']).optional(),
      baseUrl: z.string().optional(),
      apiKey: z.string().optional(),
      model: z.string().optional(),
      reasoningEffort: z.enum(['low', 'medium', 'high', 'none']).optional(),
    }),
    _meta: {
      ui: {
        visibility: ['app'],
      },
    },
  },
  async ({ protocol, baseUrl, apiKey, model, reasoningEffort } = {}) => {
    const override = {};
    if (protocol) override.protocol = protocol;
    if (baseUrl) override.baseUrl = baseUrl;
    if (apiKey !== undefined) override.apiKey = apiKey;
    if (model) override.model = model;
    if (reasoningEffort) override.reasoningEffort = reasoningEffort;
    const res = await translateText('Checking plugin configuration and local gateway connectivity.', {
      force: true,
      configOverride: override,
    });
    const payload = {
      ok: true,
      protocol: res.protocol,
      durationMs: res.durationMs,
      sample: res.translation,
    };
    return {
      content: [{ type: 'text', text: JSON.stringify(payload) }],
      structuredContent: payload,
    };
  },
);

async function main() {
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((err) => {
  process.stderr.write(`thinking-translator MCP error: ${err.stack || err.message}\n`);
  process.exit(1);
});
