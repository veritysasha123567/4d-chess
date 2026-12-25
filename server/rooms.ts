import { randomBytes, randomInt } from 'node:crypto';
import { initialState, parseMove, playMove, replay } from '../src/engine/rules';
import type { Color, GameState, Move, Result } from '../src/engine/types';
import type { Clocks, OfferKind, Role, ServerMsg } from '../src/net/protocol';

const MAX_ROOMS = 50;
const MAX_SPECTATORS = 8;
const TOTAL_MS = 15 * 60_000;
const TURN_MS = 3 * 60_000;
const INCREMENT_MS = 5_000;
const IDLE_ROOM_MS = 30 * 60_000;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface Conn {
  send(msg: ServerMsg): void;
  close(): void;
}

interface Member {
  playerId: string;
  name: string;
  role: Role;
  ready: boolean;
  conn: Conn | null;
}

interface Room {
  code: string;
  pin: string;
  pinFailures: number;
  members: Member[];
  moves: Move[];
  state: GameState;
  result: Result | null;
  version: number;
  started: boolean;
  offer: { kind: OfferKind; by: Color } | null;
  total: [number, number];
  turnLeft: number;
  since: number | null;
  timer: NodeJS.Timeout | null;
  moveIds: Set<string>;
  emptySince: number | null;
}

const text = (v: unknown, max: number): string =>
  typeof v === 'string' ? v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max) : '';

export class Lobby {
  private rooms = new Map<string, Room>();
  private seats = new Map<Conn, { room: Room; member: Member }>();

  constructor(private log: (line: string) => void = console.log) {}

  handle(conn: Conn, raw: unknown): void {
    if (typeof raw !== 'object' || raw === null) return this.fail(conn, 'bad', 'Некорректный пакет');
    const msg = raw as Record<string, unknown>;
    switch (msg.t) {
      case 'ping':
        if (typeof msg.ts === 'number') conn.send({ t: 'pong', ts: msg.ts });
        return;
      case 'create': return this.create(conn, msg);
      case 'join': return this.join(conn, msg);
      case 'resume': return this.resume(conn, msg);
    }
    const seat = this.seats.get(conn);
    if (!seat) return this.fail(conn, 'noroom', 'Вы не в комнате');
    const { room, member } = seat;
    switch (msg.t) {
      case 'leave': return this.leave(conn);
      case 'sync': return conn.send(this.snapshot(room));
      case 'chat': {
        const line = text(msg.text, 200);
        if (line) this.broadcast(room, { t: 'chat', from: member.name, text: line });
        return;
      }
    }
    if (member.role === 'spectator') return this.fail(conn, 'spectator', 'Зрители не управляют партией');
    const color = member.role;
    switch (msg.t) {
      case 'ready':
        member.ready = msg.ready === true;
        this.maybeStart(room);
        return this.sendRoom(room);
      case 'move': return this.move(conn, room, color, msg);
      case 'resign':
        if (room.started && !room.result) this.finish(room, { winner: (1 - color) as Color, reason: 'resign' });
        return;
      case 'offer': {
        const kind = msg.kind;
        if (kind !== 'draw' && kind !== 'undo' && kind !== 'rematch') return;
        const allowed = kind === 'rematch' ? room.result !== null
          : room.started && !room.result && (kind === 'draw' || room.moves.length > 0);
        if (!allowed || room.offer) return;
        room.offer = { kind, by: color };
        return this.sendRoom(room);
      }
      case 'answer': return this.answer(room, color, msg);
      default: return this.fail(conn, 'bad', 'Неизвестная команда');
    }
  }

  disconnect(conn: Conn): void {
    const seat = this.seats.get(conn);
    if (!seat) return;
    this.seats.delete(conn);
    seat.member.conn = null;
    this.log(`[room ${seat.room.code}] offline: ${seat.member.name}`);
    this.settleClock(seat.room);
    this.armClock(seat.room);
    if (!seat.room.members.some((m) => m.conn)) seat.room.emptySince = Date.now();
    this.sendRoom(seat.room);
    this.broadcast(seat.room, this.snapshot(seat.room));
  }

  sweep(now = Date.now()): void {
    for (const room of this.rooms.values()) {
      if (room.emptySince !== null && now - room.emptySince > IDLE_ROOM_MS) {
        if (room.timer) clearTimeout(room.timer);
        this.rooms.delete(room.code);
        this.log(`[room ${room.code}] удалена по простою`);
      }
    }
  }

  dispose(): void {
    for (const room of this.rooms.values()) if (room.timer) clearTimeout(room.timer);
  }

  private create(conn: Conn, msg: Record<string, unknown>): void {
    if (this.seats.has(conn)) this.leave(conn);
    if (this.rooms.size >= MAX_ROOMS) return this.fail(conn, 'limit', 'Слишком много комнат на сервере');
    let code: string;
    do code = Array.from({ length: 5 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    while (this.rooms.has(code));
    const color: Color = msg.color === 0 || msg.color === 1 ? msg.color : (randomInt(2) as Color);
    const room: Room = {
      code, pin: text(msg.pin, 8), pinFailures: 0, members: [], moves: [], state: initialState(), result: null,
      version: 0, started: false, offer: null, total: [TOTAL_MS, TOTAL_MS], turnLeft: TURN_MS,
      since: null, timer: null, moveIds: new Set(), emptySince: null,
    };
    this.rooms.set(code, room);
    this.log(`[room ${code}] создана`);
    this.seat(conn, room, text(msg.name, 20) || 'Игрок 1', color);
  }

  private join(conn: Conn, msg: Record<string, unknown>): void {
    const room = this.rooms.get(text(msg.code, 6).toUpperCase());
    if (!room) return this.fail(conn, 'notfound', 'Комната не найдена');
    if (room.pin) {
      if (room.pinFailures >= 10) return this.fail(conn, 'pin', 'Комната заблокирована: слишком много неверных PIN');
      if (text(msg.pin, 8) !== room.pin) {
        room.pinFailures++;
        return this.fail(conn, 'pin', 'Неверный PIN комнаты');
      }
    }
    if (this.seats.has(conn)) this.leave(conn);
    const taken = new Set(room.members.map((m) => m.role));
    const free = ([0, 1] as Color[]).find((c) => !taken.has(c));
    const role: Role = msg.spectate === true || free === undefined ? 'spectator' : free;
    if (role === 'spectator' && room.members.filter((m) => m.role === 'spectator').length >= MAX_SPECTATORS) {
      return this.fail(conn, 'full', 'Комната заполнена');
    }
    this.seat(conn, room, text(msg.name, 20) || (role === 'spectator' ? 'Зритель' : 'Игрок 2'), role);
  }

  private resume(conn: Conn, msg: Record<string, unknown>): void {
    const room = this.rooms.get(text(msg.code, 6).toUpperCase());
    const member = room?.members.find((m) => m.playerId === msg.playerId);
    if (!room || !member) return this.fail(conn, 'expired', 'Комната больше не существует');
    if (member.conn && member.conn !== conn) {
      this.seats.delete(member.conn);
      member.conn.close();
    }
    this.attach(conn, room, member);
  }

  private seat(conn: Conn, room: Room, name: string, role: Role): void {
    const member: Member = { playerId: randomBytes(16).toString('hex'), name, role, ready: false, conn: null };
    room.members.push(member);
    this.attach(conn, room, member);
  }

  private attach(conn: Conn, room: Room, member: Member): void {
    this.settleClock(room);
    member.conn = conn;
    room.emptySince = null;
    this.seats.set(conn, { room, member });
    this.armClock(room);
    this.log(`[room ${room.code}] online: ${member.name} (${member.role})`);
    conn.send({ t: 'joined', code: room.code, playerId: member.playerId, role: member.role });
    this.sendRoom(room);
    this.broadcast(room, this.snapshot(room));
  }

  private leave(conn: Conn): void {
    const seat = this.seats.get(conn);
    if (!seat) return;
    const { room, member } = seat;
    if (member.role !== 'spectator' && room.started && !room.result) {
      this.finish(room, { winner: (1 - member.role) as Color, reason: 'resign' });
    }
    this.seats.delete(conn);
    room.members = room.members.filter((m) => m !== member);
    room.offer = null;
    if (!room.members.length) room.emptySince = Date.now();
    this.sendRoom(room);
  }

  private move(conn: Conn, room: Room, color: Color, msg: Record<string, unknown>): void {
    const moveId = text(msg.moveId, 40);
    if (!moveId) return this.fail(conn, 'bad', 'Нет moveId');
    if (room.moveIds.has(moveId)) return conn.send(this.snapshot(room));
    this.settleClock(room);
    if (!room.started || room.result) return conn.send(this.snapshot(room));
    if (msg.version !== room.version) return conn.send(this.snapshot(room));
    const move = parseMove(msg.move);
    const next = move && room.state.turn === color ? playMove(room.state, move) : null;
    if (!move || !next) {
      this.fail(conn, 'illegal', 'Ход отклонён сервером');
      return conn.send(this.snapshot(room));
    }
    room.moveIds.add(moveId);
    room.state = next;
    room.moves.push(move);
    room.version++;
    room.total[color] += INCREMENT_MS;
    room.turnLeft = TURN_MS;
    room.offer = null;
    room.result = next.result;
    this.armClock(room);
    this.broadcast(room, { t: 'moved', version: room.version, move, moveId, clocks: this.clocks(room), result: room.result });
    this.sendRoom(room);
  }

  private answer(room: Room, color: Color, msg: Record<string, unknown>): void {
    const offer = room.offer;
    if (!offer || offer.by === color || offer.kind !== msg.kind) return;
    room.offer = null;
    if (msg.accept === true) {
      this.settleClock(room);
      if (room.result && offer.kind !== 'rematch') return this.sendRoom(room);
      if (offer.kind === 'draw') return this.finish(room, { winner: null, reason: 'agreement' });
      if (offer.kind === 'undo') {
        // откатываем до хода предложившего
        const count = room.state.turn === offer.by ? 2 : 1;
        room.moves = room.moves.slice(0, Math.max(0, room.moves.length - count));
        const states = replay(room.moves) as GameState[];
        room.state = states[states.length - 1];
        room.turnLeft = TURN_MS;
      } else {
        room.moves = [];
        room.state = initialState();
        room.result = null;
        room.total = [TOTAL_MS, TOTAL_MS];
        room.turnLeft = TURN_MS;
        room.moveIds.clear();
        for (const m of room.members) if (m.role !== 'spectator') m.role = (1 - m.role) as Color;
        for (const m of room.members) m.conn?.send({ t: 'joined', code: room.code, playerId: m.playerId, role: m.role });
      }
      room.version++;
      this.armClock(room);
      this.broadcast(room, this.snapshot(room));
    }
    this.sendRoom(room);
  }

  private maybeStart(room: Room): void {
    if (room.started) return;
    const players = room.members.filter((m) => m.role !== 'spectator');
    if (players.length === 2 && players.every((m) => m.ready)) {
      room.started = true;
      this.armClock(room);
      this.broadcast(room, this.snapshot(room));
      this.log(`[room ${room.code}] партия началась`);
    }
  }

  private settleClock(room: Room): void {
    if (room.since === null) return;
    const spent = Date.now() - room.since;
    room.total[room.state.turn] -= spent;
    room.turnLeft -= spent;
    room.since = Date.now();
    if (room.total[room.state.turn] <= 0 || room.turnLeft <= 0) {
      room.total[room.state.turn] = Math.max(0, room.total[room.state.turn]);
      this.finish(room, { winner: (1 - room.state.turn) as Color, reason: 'timeout' });
    }
  }

  /** Часы идут, только когда оба игрока в сети. */
  private armClock(room: Room): void {
    if (room.timer) clearTimeout(room.timer);
    room.timer = null;
    const online = room.members.filter((m) => m.role !== 'spectator' && m.conn).length === 2;
    if (!room.started || room.result || !online) {
      room.since = null;
      return;
    }
    room.since = Date.now();
    const left = Math.min(room.total[room.state.turn], room.turnLeft);
    room.timer = setTimeout(() => this.settleClock(room), Math.max(0, left) + 5);
  }

  private finish(room: Room, result: Result): void {
    if (room.result) return;
    room.result = result;
    room.offer = null;
    room.version++;
    room.since = null;
    if (room.timer) clearTimeout(room.timer);
    this.broadcast(room, this.snapshot(room));
    this.sendRoom(room);
  }

  private clocks(room: Room): Clocks {
    const spent = room.since === null ? 0 : Date.now() - room.since;
    const total: [number, number] = [room.total[0], room.total[1]];
    total[room.state.turn] = Math.max(0, total[room.state.turn] - spent);
    return { total, turn: Math.max(0, room.turnLeft - spent), running: room.since !== null };
  }

  private snapshot(room: Room): ServerMsg {
    return { t: 'snapshot', version: room.version, moves: room.moves, clocks: this.clocks(room), result: room.result };
  }

  private sendRoom(room: Room): void {
    this.broadcast(room, {
      t: 'room',
      members: room.members.map((m) => ({ name: m.name, role: m.role, ready: m.ready, online: m.conn !== null })),
      started: room.started,
      offer: room.offer,
    });
  }

  private broadcast(room: Room, msg: ServerMsg): void {
    for (const m of room.members) m.conn?.send(msg);
  }

  private fail(conn: Conn, code: string, message: string): void {
    conn.send({ t: 'error', code, message });
  }
}
