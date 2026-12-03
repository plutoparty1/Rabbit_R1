// Embeds the static UI into a ChatGPT Sites Worker at dist/server/index.js.
// That host runs export default { fetch(request, env, ctx) } and does not provide
// Wrangler's env.ASSETS binding. dist/server/ is generated and is not committed.
import { readFile, writeFile, mkdir, copyFile, readdir } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
const distDir = path.join(root, 'dist');
const outDir = path.join(distDir, 'server');

const TEXT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.txt': 'text/plain; charset=utf-8',
  '.map': 'application/json; charset=utf-8',
};
const BINARY_TYPES = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
};

async function collect(dir, prefix = '') {
  const assets = {};
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (prefix === '' && (entry.name === 'server' || entry.name === '.openai')) continue;
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      Object.assign(assets, await collect(full, rel));
      continue;
    }
    if (!entry.isFile()) continue;
    const ext = path.extname(entry.name).toLowerCase();
    const key = `/${rel.split(path.sep).join('/')}`;
    if (TEXT_TYPES[ext]) {
      assets[key] = { type: TEXT_TYPES[ext], body: await readFile(full, 'utf8') };
    } else {
      assets[key] = {
        type: BINARY_TYPES[ext] || 'application/octet-stream',
        encoding: 'base64',
        body: (await readFile(full)).toString('base64'),
      };
    }
  }
  return assets;
}

const assets = await collect(distDir);
await mkdir(outDir, { recursive: true });
await copyFile(path.join(root, 'src', 'worker.js'), path.join(outDir, 'worker.js'));
await writeFile(
  path.join(outDir, 'assets.mjs'),
  '// Static UI embedded for hosts that do not provide env.ASSETS.\nexport default ' + JSON.stringify(assets) + ';\n',
  'utf8',
);

const index = [
  '// ChatGPT Sites entry. Serves the embedded UI and /api/* without env.ASSETS.',
  "import embeddedAssets from './assets.mjs';",
  "import { createFetch } from './worker.js';",
  '',
  'const handler = createFetch(embeddedAssets);',
  '',
  'export default {',
  '  fetch(request, env, ctx) {',
  '    return handler(request, env, ctx);',
  '  },',
  '};',
  '',
].join('\n');
await writeFile(path.join(outDir, 'index.js'), index, 'utf8');

const hostingPath = path.join(root, '.openai', 'hosting.json');
let hosting = { d1: null, r2: 'REPLY_BLOBS' };
try {
  const parsed = JSON.parse(await readFile(hostingPath, 'utf8'));
  if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) hosting = { ...parsed, r2: 'REPLY_BLOBS' };
} catch {
  /* The committed manifest is the default. */
}
if (!('d1' in hosting)) hosting.d1 = null;
const hostingOut = path.join(distDir, '.openai');
await mkdir(hostingOut, { recursive: true });
await writeFile(path.join(hostingOut, 'hosting.json'), JSON.stringify(hosting, null, 2) + '\n', 'utf8');
console.log(`ChatGPT Sites bundle ready (${Object.keys(assets).length} static files).`);
