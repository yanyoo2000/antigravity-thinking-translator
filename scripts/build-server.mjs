import path from 'node:path';
import { fileURLToPath } from 'node:url';
import esbuild from 'esbuild';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');

async function build() {
  const outFile = path.join(ROOT, 'dist', 'mcp-server.mjs');
  await esbuild.build({
    entryPoints: [path.join(ROOT, 'server', 'mcp-server.mjs')],
    outfile: outFile,
    bundle: true,
    platform: 'node',
    format: 'esm',
    charset: 'utf8',
    target: ['node20'],
    minify: true,
    banner: {
      js: `import { createRequire as __createRequire } from 'node:module'; const require = __createRequire(import.meta.url);`,
    },
  });
  process.stdout.write(`Built ${outFile}\n`);
}

build().catch((err) => {
  process.stderr.write(`${err.stack || err.message}\n`);
  process.exit(1);
});
