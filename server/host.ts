import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import type { Duplex } from 'node:stream';
import QRCode from 'qrcode';
import qrTerminal from 'qrcode-terminal';
import { WebSocket, WebSocketServer } from 'ws';
import { Lobby, type Conn } from './rooms';

const MAX_CONNECTIONS = 100;

export interface HostOptions {
  port: number;
  lan: boolean;
  http: (req: IncomingMessage, res: ServerResponse) => void;
  otherUpgrade?: (req: IncomingMessage, socket: Duplex, head: Buffer) => void;
  onListening?: (localUrl: string) => void;
  onError?: (message: string) => void;
}

/** Физические адаптеры идут первыми: адреса VPN, WSL и Docker телефону недоступны. */
export function lanAddresses(): string[] {
  const virtual = /vethernet|wsl|docker|br-|veth|virtualbox|vmware|vpn|tun|tap|hamachi|zerotier|tailscale|radmin/i;
  const rank = (name: string, ip: string) =>
    (virtual.test(name) ? 10 : 0) + (ip.startsWith('192.168.') ? 0 : ip.startsWith('10.') ? 1 : 2);
  return Object.entries(networkInterfaces())
    .flatMap(([name, list]) => (list ?? [])
      .filter((a) => a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.'))
      .map((a) => ({ ip: a.address, rank: rank(name, a.address) })))
    .sort((a, b) => a.rank - b.rank)
    .map((a) => a.ip);
}

/** Возвращает функцию остановки: предупреждает клиентов и завершает процесс. */
export function startHost({ port, lan, http, otherUpgrade, onListening, onError }: HostOptions): () => void {
  const server = createServer(async (req, res) => {
    if (req.url === '/lan-info') {
      const urls = lan ? lanAddresses().map((ip) => `http://${ip}:${port}`) : [];
      const qr = urls[0] ? await QRCode.toDataURL(urls[0], { margin: 1, width: 240 }) : null;
      res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify({ lan, urls, qr }));
      return;
    }
    http(req, res);
  });

  const lobby = new Lobby((line) => console.log(`${new Date().toLocaleTimeString()} ${line}`));
  const wss = new WebSocketServer({ noServer: true, maxPayload: 4096 });
  const alive = new WeakSet<WebSocket>();

  server.on('upgrade', (req, socket, head) => {
    if (req.url !== '/ws') {
      if (otherUpgrade) otherUpgrade(req, socket, head);
      else socket.destroy();
      return;
    }
    let sameOrigin = false;
    try {
      sameOrigin = !req.headers.origin || new URL(req.headers.origin).host === req.headers.host;
    } catch { /* мусорный Origin */ }
    if (!sameOrigin || wss.clients.size >= MAX_CONNECTIONS) return void socket.destroy();
    wss.handleUpgrade(req, socket, head, (ws) => wss.emit('connection', ws, req));
  });

  wss.on('connection', (ws, req) => {
    console.log(`+ подключение ${req.socket.remoteAddress}`);
    alive.add(ws);
    const conn: Conn = {
      send: (msg) => { if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg)); },
      close: () => ws.close(4000, 'replaced'),
    };
    let tokens = 30;
    const refill = setInterval(() => { tokens = Math.min(30, tokens + 10); }, 1000);
    ws.on('pong', () => alive.add(ws));
    ws.on('error', () => ws.terminate());
    ws.on('message', (data, isBinary) => {
      if (isBinary || tokens-- <= 0) return ws.close(1008, 'flood');
      let parsed: unknown;
      try { parsed = JSON.parse(data.toString()); } catch { return ws.close(1003, 'json'); }
      try { lobby.handle(conn, parsed); } catch (e) { console.error(e); }
    });
    ws.on('close', () => {
      clearInterval(refill);
      lobby.disconnect(conn);
      console.log(`- отключение ${req.socket.remoteAddress}`);
    });
  });

  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) { ws.terminate(); continue; }
      alive.delete(ws);
      ws.ping();
    }
    lobby.sweep();
  }, 10_000);

  server.on('error', (e: NodeJS.ErrnoException) => {
    const message = e.code === 'EADDRINUSE' ? `Порт ${port} занят. Закройте другую копию игры или задайте переменную PORT.` : e.message;
    console.error(message);
    process.exitCode = 1;
    clearInterval(heartbeat);
    onError?.(message);
  });

  server.listen(port, lan ? '0.0.0.0' : '127.0.0.1', () => {
    console.log(`\n4D Шахматы: http://localhost:${port}`);
    onListening?.(`http://localhost:${port}`);
    if (!lan) return;
    const ips = lanAddresses();
    if (!ips.length) return console.log('Локальный IP не найден, подключитесь к Wi-Fi.');
    console.log('\nС других устройств в той же сети:');
    for (const ip of ips) console.log(`   http://${ip}:${port}`);
    qrTerminal.generate(`http://${ips[0]}:${port}`, { small: true });
    console.log('Windows: разрешите доступ в брандмауэре для ЧАСТНОЙ сети.\n');
  });

  const stop = () => {
    clearInterval(heartbeat);
    lobby.dispose();
    for (const ws of wss.clients) {
      ws.send(JSON.stringify({ t: 'shutdown' }));
      ws.close(1001);
    }
    setTimeout(() => process.exit(0), 200);
  };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
  process.on('SIGHUP', stop);
  return stop;
}
