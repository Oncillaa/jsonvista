import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';

const root = new URL('./', import.meta.url);
const js = 'text/javascript; charset=utf-8';
const html = 'text/html; charset=utf-8';
const routes = new Map([
  ['/', ['index.html', html]],
  ['/index.html', ['index.html', html]],
  ['/src/app.js', ['src/app.js', js]],
  ['/src/core.js', ['src/core.js', js]],
  ['/src/demo.js', ['src/demo.js', js]],
  ['/src/i18n.js', ['src/i18n.js', js]],
  ['/src/style.css', ['src/style.css', 'text/css; charset=utf-8']],
  ['/assets/rainline-hero.jpg', ['assets/rainline-hero.jpg', 'image/jpeg; charset=utf-8']],
  ['/assets/rainline-loop.webp', ['assets/rainline-loop.webp', 'image/webp; charset=utf-8']],
  ['/assets/mark.svg', ['assets/mark.svg', 'image/svg+xml']],
]);
const raw = process.env.PORT ?? '8788';
if (!/^\d{1,5}$/.test(raw) || +raw > 65535) throw new Error('PORT must be a number from 0 to 65535.');

const server = createServer(async (req, res) => {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' }).end();
    return;
  }
  let address;
  try { address = new URL(req.url, 'http://127.0.0.1'); }
  catch { res.writeHead(400).end(); return; }
  const route = routes.get(address.pathname);
  if (!route) { res.writeHead(404).end('Not found'); return; }
  try {
    const [file, type] = route;
    const bytes = await readFile(new URL(file, root));
    res.writeHead(200, {
      'Content-Type': type,
      'Content-Length': bytes.length,
      'Cache-Control': 'no-store',
      'X-Content-Type-Options': 'nosniff',
    });
    res.end(req.method === 'HEAD' ? undefined : bytes);
  } catch {
    res.writeHead(500).end('Static asset unavailable');
  }
});
server.listen(+raw, '127.0.0.1', () => console.log(`JsonVista at http://127.0.0.1:${server.address().port}/`));
