import fs from 'node:fs';
import path from 'node:path';
import {
  findTranscriptPath,
  getDataDir,
  isTranslationConfigured,
  loadConfig,
  readThoughts,
  translateText,
} from '../lib/core.mjs';

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(''));
  });
}

function getStatePath() {
  return path.join(getDataDir(), 'hook-state.json');
}

function loadState() {
  try {
    const p = getStatePath();
    if (!fs.existsSync(p)) return {};
    return JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch {
    return {};
  }
}

function saveState(state) {
  const keys = Object.keys(state);
  if (keys.length > 80) {
    keys
      .sort((a, b) => (state[b]?.updatedAt || 0) - (state[a]?.updatedAt || 0))
      .slice(80)
      .forEach((k) => delete state[k]);
  }
  const p = getStatePath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(state, null, 2), 'utf8');
  try {
    fs.renameSync(tmp, p);
  } catch {
    fs.copyFileSync(tmp, p);
    fs.rmSync(tmp, { force: true });
  }
}

function formatInlineMarkdown(items) {
  const blocks = items.map((item) => {
    const quoted = item.translation
      .split(/\r?\n/)
      .map((line) => (line.trim() ? `> ${line}` : '>'))
      .join('\n');
    return `**思考译文**\n\n${quoted}`;
  });
  return blocks.join('\n\n---\n\n');
}

async function main() {
  const rawInput = await readStdin();
  if (!rawInput.trim()) {
    process.stdout.write('{}');
    return;
  }

  let input;
  try {
    input = JSON.parse(rawInput);
  } catch {
    process.stdout.write('{}');
    return;
  }

  const config = loadConfig();
  if (!config.inlineEnabled || !isTranslationConfigured(config)) {
    process.stdout.write('{}');
    return;
  }

  const conversationId = input.conversationId || 'default';
  const transcriptPath = findTranscriptPath(conversationId, input.transcriptPath);
  if (!transcriptPath) {
    process.stdout.write('{}');
    return;
  }

  const thoughts = readThoughts(transcriptPath);
  if (!thoughts.length) {
    process.stdout.write('{}');
    return;
  }

  const state = loadState();
  const convState = state[conversationId] || { seen: [], updatedAt: Date.now() };
  const seenSet = new Set(Array.isArray(convState.seen) ? convState.seen : []);

  let candidates;
  if (typeof input.initialNumSteps === 'number') {
    const floor = Math.max(0, input.initialNumSteps - 1);
    candidates = thoughts.filter(
      (t) => t.stepIndex >= floor && !seenSet.has(t.stepIndex) && t.needsTranslation,
    );
  } else {
    const last = thoughts[thoughts.length - 1];
    candidates = last && !seenSet.has(last.stepIndex) && last.needsTranslation ? [last] : [];
  }

  if (!candidates.length) {
    process.stdout.write('{}');
    return;
  }

  const startedAt = Date.now();
  const translatedItems = [];
  for (const item of candidates) {
    if (Date.now() - startedAt > 16000) break;
    try {
      const res = await translateText(item.thinking);
      if (res.translation) {
        translatedItems.push({
          ...item,
          translation: res.translation,
        });
        seenSet.add(item.stepIndex);
      }
    } catch {
      // 翻译失败时静默跳过，绝不阻塞主流程
    }
  }

  if (!translatedItems.length) {
    process.stdout.write('{}');
    return;
  }

  state[conversationId] = {
    seen: Array.from(seenSet).slice(-300),
    updatedAt: Date.now(),
  };
  saveState(state);

  const output = {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: '',
          metadata: {
            user_markdown: formatInlineMarkdown(translatedItems),
          },
        },
      },
    ],
    terminationBehavior: '',
  };

  process.stdout.write(JSON.stringify(output));
}

main().catch(() => {
  process.stdout.write('{}');
});
