// A static server for the browser tests. `cacheSeconds` imitates GitHub
// Pages, which lets browsers reuse files for 10 minutes; `overrides` swaps a
// file's content in memory, to stand in for a deploy.
import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join } from 'node:path';

const TYPES = {
  '.html': 'text/html', '.js': 'text/javascript', '.webmanifest': 'application/manifest+json',
  '.png': 'image/png', '.svg': 'image/svg+xml',
};

export function serve({ cacheSeconds = 0, overrides = {} } = {}) {
  const root = new URL('.', import.meta.url).pathname;
  const server = http.createServer(async (req, res) => {
    try {
      const path = new URL(req.url, 'http://x').pathname;
      const file = path === '/' ? '/index.html' : path;
      const body = overrides[file] ?? await readFile(join(root, file));
      res.writeHead(200, {
        'content-type': TYPES[extname(file)] ?? 'application/octet-stream',
        'cache-control': cacheSeconds ? `max-age=${cacheSeconds}` : 'no-store',
      });
      res.end(body);
    } catch {
      res.writeHead(404).end();
    }
  });
  return new Promise((ok) => server.listen(0, '127.0.0.1', () => ok(server)));
}
