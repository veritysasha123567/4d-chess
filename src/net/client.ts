import type { ClientMsg, ServerMsg } from './protocol';

export type LinkStatus = 'off' | 'connecting' | 'online' | 'lost';

interface Handlers {
  message: (msg: ServerMsg) => void;
  status: (status: LinkStatus, rtt: number) => void;
  open: () => void;
}

/** WebSocket с пингом и переподключением. */
export class LanClient {
  private ws: WebSocket | null = null;
  private queue: ClientMsg[] = [];
  private pinger: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private attempts = 0;
  private lastPong = 0;
  private closed = false;

  constructor(private h: Handlers) {}

  connect(): void {
    this.closed = false;
    clearTimeout(this.retry);
    if (this.ws && this.ws.readyState <= WebSocket.OPEN) return;
    this.h.status('connecting', 0);
    const ws = new WebSocket(`${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`);
    this.ws = ws;
    ws.onopen = () => {
      this.attempts = 0;
      this.lastPong = Date.now();
      this.h.status('online', 0);
      this.h.open();
      for (const m of this.queue.splice(0)) ws.send(JSON.stringify(m));
      clearInterval(this.pinger);
      this.pinger = setInterval(() => {
        if (Date.now() - this.lastPong > 7000) return this.drop(ws);
        this.send({ t: 'ping', ts: Date.now() });
      }, 2000);
    };
    ws.onmessage = (e) => {
      const msg = JSON.parse(String(e.data)) as ServerMsg;
      if (msg.t === 'pong') {
        this.lastPong = Date.now();
        this.h.status('online', Date.now() - msg.ts);
      } else this.h.message(msg);
    };
    ws.onclose = (e) => {
      if (this.ws !== ws) return;
      if (e.code === 4000) this.closed = true; // сеанс открыт в другом окне
      this.drop(ws);
    };
  }

  private drop(ws: WebSocket): void {
    if (this.ws !== ws) return;
    this.ws = null;
    clearInterval(this.pinger);
    ws.onclose = ws.onmessage = ws.onopen = null;
    ws.close();
    if (this.closed) return this.h.status('off', 0);
    this.h.status('lost', 0);
    this.retry = setTimeout(() => this.connect(), Math.min(5000, 600 * 2 ** this.attempts++));
  }

  /** Ходы при обрыве не копятся: после переподключения придёт снимок состояния. */
  send(msg: ClientMsg): void {
    if (this.ws?.readyState === WebSocket.OPEN) this.ws.send(JSON.stringify(msg));
    else if (msg.t === 'create' || msg.t === 'join') this.queue = [msg];
  }

  close(): void {
    this.closed = true;
    clearTimeout(this.retry);
    this.queue = [];
    if (this.ws) this.drop(this.ws);
  }
}
