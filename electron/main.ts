import { app, BrowserWindow, dialog, Menu } from 'electron';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { startHost } from '../server/host';
import { staticHandler } from '../server/static';

const port = Number(process.env.PORT) || 3000;
let window: BrowserWindow | null = null;
let stop: (() => void) | null = null;

function open(url: string): void {
  window = new BrowserWindow({
    width: 1400, height: 900, minWidth: 420, minHeight: 640,
    backgroundColor: '#05060f', title: '4D Шахматы', autoHideMenuBar: true,
  });
  window.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  window.webContents.on('will-navigate', (e, target) => {
    if (new URL(target).origin !== url) e.preventDefault();
  });
  window.webContents.on('before-input-event', (e, input) => {
    if (input.type === 'keyDown' && input.key === 'F11') {
      window?.setFullScreen(!window.isFullScreen());
      e.preventDefault();
    }
  });
  window.on('closed', () => { window = null; });
  void window.loadURL(url);
}

// вторая копия не нужна: порт уже занят первой
if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  void app.whenReady().then(() => {
    Menu.setApplicationMenu(null);
    const root = join(app.getAppPath(), 'out');
    stop = startHost({
      port,
      lan: true,
      http: staticHandler((path) => {
        const file = join(root, path);
        return existsSync(file) && statSync(file).isFile() ? readFileSync(file) : null;
      }),
      onListening: open,
      onError: (message) => {
        dialog.showErrorBox('4D Шахматы', message);
        app.exit(1);
      },
    });
  });
  app.on('window-all-closed', () => {
    if (stop) stop();
    else app.quit();
  });
}
