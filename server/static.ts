import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname } from 'node:path/posix';

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json', '.svg': 'image/svg+xml', '.ico': 'image/x-icon', '.png': 'image/png',
  '.txt': 'text/plain; charset=utf-8', '.woff2': 'font/woff2',
};

/** read получает путь вида "index.html" и возвращает содержимое или null. */
export function staticHandler(read: (path: string) => Buffer | null) {
  return (req: IncomingMessage, res: ServerResponse): void => {
    let path: string;
    try {
      path = decodeURIComponent((req.url ?? '/').split('?')[0]).slice(1) || 'index.html';
    } catch {
      res.writeHead(400).end();
      return;
    }
    if (path.includes('..') || path.includes('\\') || path.includes('\0')) {
      res.writeHead(400).end();
      return;
    }
    const body = read(path);
    if (!body) {
      res.writeHead(404).end('Not found');
      return;
    }
    res.writeHead(200, {
      'content-type': TYPES[extname(path)] ?? 'application/octet-stream',
      'cache-control': path.startsWith('_next/static/') ? 'public, max-age=31536000, immutable' : 'no-store',
    });
    res.end(body);
  };
}
