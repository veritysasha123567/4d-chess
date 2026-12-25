'use client';
import { create } from 'zustand';
import type { Level } from '../engine/ai';
import type { AiRequest, AiResponse } from '../ai/worker';
import { initialState, legalMovesFrom, parseMove, playMove, replay } from '../engine/rules';
import type { Color, GameState, Move, Promotion, Result } from '../engine/types';
import { LanClient, type LinkStatus } from '../net/client';
import type { Clocks, Member, OfferKind, Role, ServerMsg } from '../net/protocol';
import { playSfx, type Sfx } from '../audio/sound';
import { BOARD_THEMES, PIECE_SKINS, type BoardTheme, type PieceSkin } from '../three/themes';

export type Mode = 'ai' | 'local' | 'lan';
export type CameraPreset = 'overview' | 'side' | 'top';

const TOTAL_MS = 15 * 60_000;
const TURN_MS = 3 * 60_000;
const INCREMENT_MS = 5_000;
const SAVE_KEY = 'chess4d.save';
const SESSION_KEY = 'chess4d.session';
const LOOK_KEY = 'chess4d.look';
const MAX_IMPORT_MOVES = 2000;

interface Session { code: string; playerId: string }

interface Net {
  status: LinkStatus;
  rtt: number;
  code: string | null;
  role: Role | null;
  members: Member[];
  started: boolean;
  offer: { kind: OfferKind; by: Color } | null;
  chat: { from: string; text: string }[];
  version: number;
  pending: boolean;
  error: string | null;
}

const NET0: Net = {
  status: 'off', rtt: 0, code: null, role: null, members: [], started: false,
  offer: null, chat: [], version: 0, pending: false, error: null,
};

const freshClocks = (): Clocks => ({ total: [TOTAL_MS, TOTAL_MS], turn: TURN_MS, running: false });

export interface Store {
  screen: 'menu' | 'game';
  mode: Mode;
  states: GameState[];
  moves: Move[];
  /** номер полухода в режиме просмотра истории, null — живая позиция */
  view: number | null;
  external: Result | null;
  selected: number | null;
  promo: Move[] | null;
  level: Level;
  human: Color;
  clocks: Clocks;
  thinking: boolean;
  preset: CameraPreset;
  cameraTick: number;
  focus: number | null;
  sound: boolean;
  quality: boolean;
  skin: PieceSkin;
  theme: BoardTheme;
  threats: boolean;
  net: Net;

  start: (mode: 'ai' | 'local', level?: Level, human?: Color) => void;
  resumeSave: () => boolean;
  toMenu: () => void;
  clickCell: (cell: number) => void;
  choosePromo: (p: Promotion | null) => void;
  undo: () => void;
  restart: () => void;
  resign: () => void;
  draw: () => void;
  setView: (ply: number | null) => void;
  setCamera: (preset: CameraPreset) => void;
  setFocus: (layer: number | null) => void;
  toggleSound: () => void;
  toggleQuality: () => void;
  setLook: (look: Partial<Pick<Store, 'skin' | 'theme' | 'threats'>>) => void;
  loadLook: () => void;
  exportGame: () => void;
  importGame: (json: string) => boolean;
  tick: (ms: number) => void;

  lanCreate: (name: string, color: Color | 'random', pin: string) => void;
  lanJoin: (name: string, code: string, pin: string, spectate: boolean) => void;
  lanReconnect: () => void;
  lanReady: (ready: boolean) => void;
  lanAnswer: (accept: boolean) => void;
  lanChat: (text: string) => void;
  lanLeave: () => void;
}

export const live = (s: Store): GameState => s.states[s.states.length - 1];
export const shown = (s: Store): GameState => (s.view === null ? live(s) : s.states[s.view]);
export const resultOf = (s: Store): Result | null => s.external ?? live(s).result;

/** Чьи фигуры защищает подсветка угроз на этом экране. */
export function defendedColor(s: Store): Color {
  if (s.mode === 'ai') return s.human;
  if (s.mode === 'lan' && (s.net.role === 0 || s.net.role === 1)) return s.net.role;
  return shown(s).turn;
}

/** Может ли сидящий за этим экраном сейчас ходить. */
export function canAct(s: Store): boolean {
  if (s.view !== null || resultOf(s)) return false;
  const turn = live(s).turn;
  if (s.mode === 'ai') return turn === s.human;
  if (s.mode === 'lan') return s.net.started && !s.net.pending && s.net.status === 'online' && s.net.role === turn;
  return true;
}

let client: LanClient | null = null;
let worker: Worker | null = null;
let aiRequest = 0;

const readSession = (storage: Storage): Session | null => {
  try {
    return JSON.parse(storage.getItem(SESSION_KEY) ?? 'null') as Session | null;
  } catch {
    return null;
  }
};
export const savedRoom = (): string | null =>
  typeof window === 'undefined' ? null : readSession(localStorage)?.code ?? null;

function writeSession(s: Session | null) {
  for (const storage of [sessionStorage, localStorage]) {
    try {
      if (s) storage.setItem(SESSION_KEY, JSON.stringify(s));
      else storage.removeItem(SESSION_KEY);
    } catch { /* приватный режим */ }
  }
}

export const useGame = create<Store>()((set, get) => {
  const sfx = (s: Sfx) => { if (get().sound) playSfx(s); };

  const moveSound = (before: GameState, move: Move, after: GameState) => {
    if (after.result) sfx('win');
    else if (move.kind === 'time') sfx('time');
    else if (before.board[move.to]) sfx('capture');
    else sfx('move');
    if (after.check && !after.result) sfx('check');
  };

  const save = () => {
    const s = get();
    if (s.mode === 'lan' || s.screen !== 'game') return;
    try {
      localStorage.setItem(SAVE_KEY, JSON.stringify(serialize(s)));
    } catch { /* хранилище недоступно */ }
  };

  const serialize = (s: Store) => ({
    format: 'chess4d', version: 1, mode: s.mode === 'lan' ? 'local' : s.mode,
    level: s.level, human: s.human, moves: s.moves, clocks: s.clocks, external: s.external,
  });

  const stopAi = () => {
    aiRequest++;
    worker?.terminate();
    worker = null;
    set({ thinking: false });
  };

  const askAi = () => {
    const s = get();
    if (s.mode !== 'ai' || s.screen !== 'game' || resultOf(s) || live(s).turn === s.human) return;
    stopAi();
    worker = new Worker(new URL('../ai/worker.ts', import.meta.url));
    const id = aiRequest;
    const startedAt = performance.now();
    set({ thinking: true });
    worker.onmessage = (e: MessageEvent<AiResponse>) => {
      const { move } = e.data;
      // пауза, чтобы доиграла анимация хода игрока
      setTimeout(() => {
        if (e.data.id !== aiRequest) return;
        set({ thinking: false });
        if (move) apply(move);
      }, Math.max(0, 900 - (performance.now() - startedAt)));
    };
    worker.onerror = () => set({ thinking: false });
    const request: AiRequest = { id, state: live(get()), level: get().level };
    worker.postMessage(request);
  };

  /** Ход в локальной партии и против ИИ. */
  const apply = (move: Move) => {
    const s = get();
    if (resultOf(s)) return;
    const before = live(s);
    const next = playMove(before, move);
    if (!next) return;
    const total: [number, number] = [s.clocks.total[0], s.clocks.total[1]];
    total[before.turn] += INCREMENT_MS;
    set({
      states: [...s.states, next], moves: [...s.moves, move], selected: null, promo: null,
      clocks: { total, turn: TURN_MS, running: !next.result },
    });
    moveSound(before, move, next);
    save();
    askAi();
  };

  const submit = (move: Move) => {
    const s = get();
    if (s.mode !== 'lan') return apply(move);
    const moveId = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
    set({ selected: null, promo: null, net: { ...s.net, pending: true, error: null } });
    client?.send({ t: 'move', moveId, version: s.net.version, move });
  };

  const patchNet = (p: Partial<Net>) => set((s) => ({ net: { ...s.net, ...p } }));

  const onServer = (msg: ServerMsg) => {
    const s = get();
    switch (msg.t) {
      case 'joined':
        writeSession({ code: msg.code, playerId: msg.playerId });
        patchNet({ code: msg.code, role: msg.role, error: null });
        break;
      case 'room':
        patchNet({ members: msg.members, started: msg.started, offer: msg.offer });
        if (msg.started && s.mode === 'lan' && s.screen !== 'game') set({ screen: 'game', preset: 'overview', cameraTick: s.cameraTick + 1 });
        break;
      case 'snapshot': {
        const states = replay(msg.moves);
        if (!states) return patchNet({ error: 'Версии игры на сервере и клиенте не совпадают' });
        const changed = msg.moves.length !== s.moves.length;
        set({
          states, moves: msg.moves, clocks: msg.clocks, external: msg.result,
          view: null, selected: changed ? null : s.selected, promo: changed ? null : s.promo,
          net: { ...s.net, version: msg.version, pending: false },
        });
        if (msg.result && !s.external) sfx('win');
        break;
      }
      case 'moved': {
        const before = live(s);
        const next = msg.version === s.net.version + 1 ? playMove(before, msg.move) : null;
        if (!next) return client?.send({ t: 'sync' });
        set({
          states: [...s.states, next], moves: [...s.moves, msg.move], clocks: msg.clocks,
          external: msg.result, selected: null, promo: null,
          net: { ...s.net, version: msg.version, pending: false },
        });
        moveSound(before, msg.move, next);
        break;
      }
      case 'chat':
        patchNet({ chat: [...s.net.chat.slice(-29), { from: msg.from, text: msg.text }] });
        sfx('click');
        break;
      case 'error':
        if (msg.code === 'expired') {
          writeSession(null);
          set({ screen: 'menu', net: { ...NET0, status: s.net.status, error: msg.message } });
        } else patchNet({ error: msg.message, pending: false });
        break;
      case 'shutdown':
        patchNet({ error: 'Сервер остановлен хостом. Запустите его снова и создайте новую комнату.' });
        break;
    }
  };

  const link = () => {
    client ??= new LanClient({
      message: onServer,
      status: (status, rtt) => patchNet({ status, rtt, ...(status === 'online' ? {} : { pending: false }) }),
      open: () => {
        const session = readSession(sessionStorage);
        if (session && get().net.code) client?.send({ t: 'resume', ...session });
      },
    });
    client.connect();
    return client;
  };

  const enterLan = () => {
    stopAi();
    set({
      mode: 'lan', screen: 'menu', states: [initialState()], moves: [], view: null, external: null,
      selected: null, promo: null, clocks: freshClocks(),
      net: { ...NET0, status: get().net.status },
    });
    return link();
  };

  return {
    screen: 'menu', mode: 'local', states: [initialState()], moves: [], view: null, external: null,
    selected: null, promo: null, level: 2, human: 0, clocks: freshClocks(), thinking: false,
    preset: 'overview', cameraTick: 0, focus: null, sound: true, quality: true, skin: 'classic', theme: 'space', threats: true, net: NET0,

    start: (mode, level = get().level, human = get().human) => {
      stopAi();
      client?.close();
      set((s) => ({
        screen: 'game', mode, level, human, states: [initialState()], moves: [], view: null, external: null,
        selected: null, promo: null, clocks: freshClocks(), net: NET0, preset: 'overview', focus: null,
        cameraTick: s.cameraTick + 1,
      }));
      save();
      askAi();
    },

    resumeSave: () => {
      try {
        return get().importGame(localStorage.getItem(SAVE_KEY) ?? '');
      } catch {
        return false;
      }
    },

    toMenu: () => {
      stopAi();
      if (get().mode === 'lan') get().lanLeave();
      set({ screen: 'menu', selected: null, promo: null });
    },

    clickCell: (cell) => {
      const s = get();
      if (!canAct(s)) return;
      const state = live(s);
      if (s.selected !== null) {
        const options = legalMovesFrom(state, s.selected).filter((m) => m.to === cell);
        if (options.length > 1 && options[0].promo) return set({ promo: options });
        if (options.length) return submit(options[0]);
      }
      const piece = state.board[cell];
      if (piece && piece.color === state.turn && s.selected !== cell) {
        sfx('click');
        set({ selected: cell, promo: null });
      } else set({ selected: null, promo: null });
    },

    choosePromo: (p) => {
      const move = get().promo?.find((m) => m.promo === p);
      if (move && canAct(get())) submit(move);
      else set({ promo: null });
    },

    undo: () => {
      const s = get();
      if (s.mode === 'lan') return client?.send({ t: 'offer', kind: 'undo' });
      if (!s.moves.length) return;
      stopAi();
      let n = s.moves.length - 1;
      if (s.mode === 'ai') while (n > 0 && s.states[n].turn !== s.human) n--;
      set({
        states: s.states.slice(0, n + 1), moves: s.moves.slice(0, n), view: null, selected: null, promo: null,
        external: null, clocks: { ...s.clocks, turn: TURN_MS, running: n > 0 },
      });
      sfx('time');
      save();
      askAi();
    },

    restart: () => {
      const s = get();
      if (s.mode === 'lan') return client?.send({ t: 'offer', kind: 'rematch' });
      s.start(s.mode, s.level, s.human);
    },

    resign: () => {
      const s = get();
      if (resultOf(s)) return;
      if (s.mode === 'lan') return client?.send({ t: 'resign' });
      stopAi();
      const loser = s.mode === 'ai' ? s.human : live(s).turn;
      set({ external: { winner: (1 - loser) as Color, reason: 'resign' }, selected: null });
      sfx('win');
      save();
    },

    draw: () => {
      const s = get();
      if (resultOf(s)) return;
      if (s.mode === 'lan') return client?.send({ t: 'offer', kind: 'draw' });
      if (s.mode !== 'local') return;
      set({ external: { winner: null, reason: 'agreement' }, selected: null });
      save();
    },

    setView: (ply) => {
      const n = get().moves.length;
      set({ view: ply === null || ply >= n ? null : Math.max(0, ply), selected: null, promo: null });
      sfx('click');
    },
    setCamera: (preset) => set((s) => ({ preset, cameraTick: s.cameraTick + 1 })),
    setFocus: (focus) => set((s) => ({ focus, cameraTick: s.cameraTick + 1 })),
    toggleSound: () => set((s) => ({ sound: !s.sound })),
    toggleQuality: () => set((s) => ({ quality: !s.quality })),
    setLook: (look) => {
      set(look);
      const { skin, theme, threats } = get();
      try {
        localStorage.setItem(LOOK_KEY, JSON.stringify({ skin, theme, threats }));
      } catch { /* хранилище недоступно */ }
    },
    loadLook: () => {
      try {
        const v = JSON.parse(localStorage.getItem(LOOK_KEY) ?? '{}') as Record<string, unknown>;
        set({
          ...(typeof v.skin === 'string' && Object.hasOwn(PIECE_SKINS, v.skin) ? { skin: v.skin as PieceSkin } : {}),
          ...(typeof v.theme === 'string' && Object.hasOwn(BOARD_THEMES, v.theme) ? { theme: v.theme as BoardTheme } : {}),
          ...(typeof v.threats === 'boolean' ? { threats: v.threats } : {}),
        });
      } catch { /* повреждённая запись */ }
    },

    exportGame: () => {
      const url = URL.createObjectURL(new Blob([JSON.stringify(serialize(get()), null, 2)], { type: 'application/json' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = '4d-chess-game.json';
      a.click();
      URL.revokeObjectURL(url);
    },

    importGame: (json) => {
      try {
        const data = JSON.parse(json) as Record<string, unknown>;
        if (data.format !== 'chess4d' || data.version !== 1 || !Array.isArray(data.moves)) return false;
        if (data.moves.length > MAX_IMPORT_MOVES) return false;
        const moves = data.moves.map(parseMove);
        if (moves.some((m) => m === null)) return false;
        const states = replay(moves as Move[]);
        if (!states) return false;
        const c = data.clocks as Clocks | undefined;
        const num = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n >= 0;
        const clocks = c && Array.isArray(c.total) && num(c.total[0]) && num(c.total[1]) && num(c.turn)
          ? { total: [c.total[0], c.total[1]] as [number, number], turn: c.turn, running: moves.length > 0 }
          : freshClocks();
        const ex = data.external as Result | null | undefined;
        const external = ex && ['resign', 'agreement', 'timeout'].includes(ex.reason) && [0, 1, null].includes(ex.winner)
          ? { winner: ex.winner, reason: ex.reason }
          : null;
        stopAi();
        client?.close();
        set((s) => ({
          screen: 'game', mode: data.mode === 'ai' ? 'ai' : 'local',
          level: data.level === 1 || data.level === 3 ? data.level : 2, human: data.human === 1 ? 1 : 0,
          states, moves: moves as Move[], view: null, external, selected: null, promo: null, clocks,
          net: NET0, cameraTick: s.cameraTick + 1,
        }));
        askAi();
        return true;
      } catch {
        return false;
      }
    },

    tick: (ms) => {
      const s = get();
      if (s.screen !== 'game' || resultOf(s)) return;
      if (s.mode === 'lan' ? !s.clocks.running || s.net.status !== 'online' : !s.moves.length) return;
      const turn = live(s).turn;
      const total: [number, number] = [s.clocks.total[0], s.clocks.total[1]];
      total[turn] = Math.max(0, total[turn] - ms);
      const left = Math.max(0, s.clocks.turn - ms);
      set({ clocks: { ...s.clocks, total, turn: left } });
      // в LAN время судит сервер
      if (s.mode !== 'lan' && (!total[turn] || !left)) {
        stopAi();
        set({ external: { winner: (1 - turn) as Color, reason: 'timeout' }, selected: null });
        sfx('win');
        save();
      }
    },

    lanCreate: (name, color, pin) => enterLan().send({ t: 'create', name, color, pin }),
    lanJoin: (name, code, pin, spectate) => enterLan().send({ t: 'join', name, code, pin, spectate }),
    lanReconnect: () => {
      const session = readSession(localStorage);
      if (!session) return;
      writeSession(session);
      const c = enterLan();
      patchNet({ code: session.code });
      c.send({ t: 'resume', ...session }); // если сокет ещё не открыт, resume отправит open()
    },
    lanReady: (ready) => client?.send({ t: 'ready', ready }),
    lanAnswer: (accept) => {
      const offer = get().net.offer;
      if (offer) client?.send({ t: 'answer', kind: offer.kind, accept });
    },
    lanChat: (text) => client?.send({ t: 'chat', text }),
    lanLeave: () => {
      if (get().net.status === 'online') {
        client?.send({ t: 'leave' });
        writeSession(null);
      }
      client?.close();
      client = null;
      set({ net: NET0, mode: 'local' });
    },
  };
});
