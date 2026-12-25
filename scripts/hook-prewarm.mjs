import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  findTranscriptPath,
  getDataDir,
  isTranslationConfigured,
  loadConfig,
  readThoughts,
  translateText,
} from '../lib/core.mjs';

const __filename = fileURLToPath(import.meta.url);

function readStdin() {
  return new Promise((resolve) => {
    const chunks = [];
    process.stdin.on('data', (c) => chunks.push(c));
    process.stdin.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    process.stdin.on('error', () => resolve(''));
  });
}

function getPrewarmStatePath() {
  return path.join(getDataDir(), 'prewarm-state.json');
}

function loadPrewarmState() {
  try {
    const p = getPrewarmStatePath();
    if (!fs.existsSync(p)) return {};
    return JSON.parse(fs.readFileSync(p, 'utf8')) || {};
  } catch {
    return {};
  }
}

function savePrewarmState(state) {
  const now = Date.now();
  const pruned = {};
  for (const [k, ts] of Object.entries(state)) {
    if (typeof ts === 'number' && now - ts < 600000) {
      pruned[k] = ts;
    }
  }
  const p = getPrewarmStatePath();
  fs.mkdirSync(path.dirname(p), { recursive: true });
  const tmp = `${p}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(pruned), 'utf8');
  try {
    fs.renameSync(tmp, p);
  } catch {
    fs.copyFileSync(tmp, p);
    fs.rmSync(tmp, { force: true });
  }
}

async function runWorker(transcriptPath, stepIndexStr) {
  const config = loadConfig();
  if (!isTranslationConfigured(config)) return;
  const thoughts = readThoughts(transcriptPath);
  if (!thoughts.length) return;
  const stepIndex = Number(stepIndexStr);
  const target =
    thoughts.find((t) => t.stepIndex === stepIndex) || thoughts[thoughts.length - 1];
  if (!target || !target.needsTranslation || target.translation) return;
  await translateText(target.thinking);
}

async function runHook() {
  const rawInput = await readStdin();
  if (!rawInput.trim()) {
    process.stdout.write('{"decision":"allow"}');
    return;
  }

  let input;
  try {
    input = JSON.parse(rawInput);
  } catch {
    process.stdout.write('{"decision":"allow"}');
    return;
  }

  const config = loadConfig();
  if (!isTranslationConfigured(config) || (!config.inlineEnabled && !config.autoTranslate)) {
    process.stdout.write('{"decision":"allow"}');
    return;
  }

  const conversationId = input.conversationId || 'default';
  const transcriptPath = findTranscriptPath(conversationId, input.transcriptPath);
  if (!transcriptPath) {
    process.stdout.write('{"decision":"allow"}');
    return;
  }

  const thoughts = readThoughts(transcriptPath);
  const latest = thoughts[thoughts.length - 1];
  if (!latest || !latest.needsTranslation || latest.translation) {
    process.stdout.write('{"decision":"allow"}');
    return;
  }

  // 同一步骤并行调用多个工具时只拉起 1 次后台预热
  const dedupKey = `${conversationId}:${latest.stepIndex}:${latest.hash}`;
  const state = loadPrewarmState();
  const lastTs = state[dedupKey];
  if (typeof lastTs === 'number' && Date.now() - lastTs < 60000) {
    process.stdout.write('{"decision":"allow"}');
    return;
  }

  state[dedupKey] = Date.now();
  savePrewarmState(state);

  const child = spawn(
    process.execPath,
    [__filename, '--worker', transcriptPath, String(latest.stepIndex)],
    {
      detached: true,
      stdio: 'ignore',
      windowsHide: true,
      env: process.env,
    },
  );
  child.unref();

  process.stdout.write('{"decision":"allow"}');
}

if (process.argv[2] === '--worker') {
  runWorker(process.argv[3], process.argv[4])
    .catch(() => {})
    .finally(() => process.exit(0));
} else {
  runHook()
    .catch(() => {
      process.stdout.write('{"decision":"allow"}');
    })
    .finally(() => process.exit(0));
}
