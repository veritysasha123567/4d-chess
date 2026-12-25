import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { startHost } from './host';
import { staticHandler } from './static';

const args = process.argv.slice(2);
const lan = args.includes('--lan');
const port = Number(process.env.PORT) || 3000;

async function main() {
  if (args.includes('--dev')) {
    const next = (await import('next')).default;
    const app = next({ dev: true, hostname: lan ? '0.0.0.0' : 'localhost', port });
    await app.prepare();
    const handle = app.getRequestHandler();
    const upgrade = app.getUpgradeHandler();
    startHost({ port, lan, http: (req, res) => void handle(req, res), otherUpgrade: (r, s, h) => void upgrade(r, s, h) });
    return;
  }
  const root = join(process.cwd(), 'out');
  if (!existsSync(join(root, 'index.html'))) {
    console.error('Нет сборки интерфейса. Выполните: npm run build');
    process.exit(1);
  }
  startHost({
    port,
    lan,
    http: staticHandler((path) => {
      const file = join(root, path);
      return existsSync(file) && statSync(file).isFile() ? readFileSync(file) : null;
    }),
  });
}

void main();
