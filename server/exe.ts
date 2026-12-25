import { spawn } from 'node:child_process';
import { getAsset } from 'node:sea';
import { startHost } from './host';
import { staticHandler } from './static';

const port = Number(process.env.PORT) || 3000;
const local = process.argv.includes('--local');

startHost({
  port,
  lan: !local,
  http: staticHandler((path) => {
    try {
      return Buffer.from(getAsset(path));
    } catch {
      return null;
    }
  }),
  onListening: (url) => {
    console.log('Не закрывайте это окно, пока играете.');
    if (process.platform === 'win32' && !process.argv.includes('--no-open')) {
      spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore' }).unref();
    }
  },
});

// при ошибке запуска окно не должно закрыться раньше, чем прочитают сообщение
process.on('beforeExit', () => {
  if (process.exitCode && process.stdin.isTTY) {
    console.log('Нажмите Enter для выхода.');
    process.stdin.once('data', () => process.exit(1));
  }
});
