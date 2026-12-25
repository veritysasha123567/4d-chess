import {
  CELLS, LAYERS, SIZE, START_CHARGES, coords, idx,
  type Color, type GameState, type Move, type Piece, type PieceType, type Position, type Promotion, type Result,
} from './types';

/** Сколько своих прошлых клеток фигура помнит и может посетить прыжком по T. */
export const ECHO_DEPTH: Record<PieceType, number> = { p: 0, n: 2, b: 2, r: 3, q: 4, k: 1 };

type Vec = readonly [number, number, number];
const ALL: Vec[] = [];
for (let dx = -1; dx <= 1; dx++)
  for (let dy = -1; dy <= 1; dy++)
    for (let dz = -1; dz <= 1; dz++) if (dx || dy || dz) ALL.push([dx, dy, dz]);

const axes = (v: Vec) => Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]);
const ROOK = ALL.filter((v) => axes(v) === 1);
const BISHOP = ALL.filter((v) => axes(v) === 2);
const KNIGHT: Vec[] = [];
for (let dx = -2; dx <= 2; dx++)
  for (let dy = -2; dy <= 2; dy++)
    for (let dz = -2; dz <= 2; dz++)
      if ([Math.abs(dx), Math.abs(dy), Math.abs(dz)].sort().join() === '0,1,2') KNIGHT.push([dx, dy, dz]);

const inside = (x: number, y: number, z: number) =>
  x >= 0 && x < SIZE && y >= 0 && y < SIZE && z >= 0 && z < LAYERS;
const forward = (c: Color) => (c === 0 ? 1 : -1);

export function initialState(): GameState {
  const board: (Piece | null)[] = new Array<Piece | null>(CELLS).fill(null);
  const back: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  let id = 1;
  const put = (x: number, y: number, type: PieceType, color: Color) => {
    board[idx(x, y, 1)] = { id: id++, type, color, moved: false, trail: [] };
  };
  for (let x = 0; x < SIZE; x++) {
    put(x, 0, back[x], 0);
    put(x, 1, 'p', 0);
    put(x, 6, 'p', 1);
    put(x, 7, back[x], 1);
  }
  const pos: Position = { board, turn: 0, charges: [START_CHARGES, START_CHARGES], last: null, halfmove: 0, ply: 0 };
  return { ...pos, reps: { [positionKey(pos)]: 1 }, check: false, result: null };
}

export function positionKey(p: Position): string {
  let s = `${p.turn}${p.charges[0]},${p.charges[1]}|`;
  for (let i = 0; i < CELLS; i++) {
    const q = p.board[i];
    if (q) s += `${i}${q.color}${q.type}${q.moved ? 1 : 0}${q.trail.join('.')};`;
  }
  // перехват зависит от последнего хода
  return s + (p.last ? p.last.to : '');
}

/** Бьёт ли фигура с клетки from клетку target (включая прыжок по T). */
function attacks(p: Position, from: number, target: number): boolean {
  const piece = p.board[from] as Piece;
  const a = coords(from);
  const b = coords(target);
  const dx = b.x - a.x, dy = b.y - a.y, dz = b.z - a.z;
  const ax = Math.abs(dx), ay = Math.abs(dy), az = Math.abs(dz);

  if (ECHO_DEPTH[piece.type] && p.charges[piece.color] > 0 && piece.trail.includes(target)) return true;

  if (piece.type === 'p') {
    return dy === forward(piece.color) && ((ax === 1 && az === 0) || (ax === 0 && az === 1));
  }
  if (piece.type === 'n') {
    const m = Math.max(ax, ay, az);
    return m === 2 && ax + ay + az === 3 && (ax === 0 || ay === 0 || az === 0);
  }
  if (piece.type === 'k') return Math.max(ax, ay, az) === 1;

  const n = Math.max(ax, ay, az);
  if (n === 0) return false;
  if ((ax && ax !== n) || (ay && ay !== n) || (az && az !== n)) return false;
  const used = (ax ? 1 : 0) + (ay ? 1 : 0) + (az ? 1 : 0);
  if (piece.type === 'r' && used !== 1) return false;
  if (piece.type === 'b' && used !== 2) return false;
  const step = idx(Math.sign(dx), Math.sign(dy), Math.sign(dz));
  for (let s = 1, i = from + step; s < n; s++, i += step) if (p.board[i]) return false;
  return true;
}

function threatens(p: Position, from: number, target: number, by: Color): boolean {
  const q = p.board[from];
  if (!q || q.color !== by) return false;
  // перехват: пешка бьёт прямо перед собой то, что только что туда пришло
  return attacks(p, from, target) || (q.type === 'p' && p.last?.to === target && target === from + SIZE * forward(by));
}

export function isAttacked(p: Position, target: number, by: Color): boolean {
  for (let i = 0; i < CELLS; i++) if (threatens(p, i, target, by)) return true;
  return false;
}

export function attackersOf(p: Position, target: number, by: Color): number[] {
  const out: number[] = [];
  for (let i = 0; i < CELLS; i++) if (threatens(p, i, target, by)) out.push(i);
  return out;
}

export interface Threat { target: number; attackers: number[] }

/** Фигуры стороны owner, которые сейчас под боем (связки атакующих не учитываются). */
export function threatsAgainst(p: Position, owner: Color): Threat[] {
  const out: Threat[] = [];
  p.board.forEach((q, target) => {
    if (!q || q.color !== owner) return;
    const attackers = attackersOf(p, target, (1 - owner) as Color);
    if (attackers.length) out.push({ target, attackers });
  });
  return out;
}

export function kingSquare(p: Position, c: Color): number {
  return p.board.findIndex((q) => q !== null && q.type === 'k' && q.color === c);
}

export function inCheck(p: Position, c: Color): boolean {
  return isAttacked(p, kingSquare(p, c), (1 - c) as Color);
}

function pseudoMoves(p: Position, from: number): Move[] {
  const piece = p.board[from];
  if (!piece || piece.color !== p.turn) return [];
  const { x, y, z } = coords(from);
  const out: Move[] = [];
  const seen = new Set<number>();
  const push = (to: number, kind: Move['kind']) => {
    if (seen.has(to)) return;
    const target = p.board[to];
    if (target && (target.color === piece.color || target.type === 'k')) return;
    seen.add(to);
    const ry = coords(to).y;
    if (piece.type === 'p' && (ry === 0 || ry === SIZE - 1)) {
      for (const promo of ['q', 'r', 'b', 'n'] as Promotion[]) out.push({ from, to, kind, promo });
    } else out.push({ from, to, kind });
  };
  const step = (v: Vec, slide: boolean) => {
    for (let s = 1; ; s++) {
      const nx = x + v[0] * s, ny = y + v[1] * s, nz = z + v[2] * s;
      if (!inside(nx, ny, nz)) return;
      const to = idx(nx, ny, nz);
      push(to, 'normal');
      if (!slide || p.board[to]) return;
    }
  };

  switch (piece.type) {
    case 'r': ROOK.forEach((v) => step(v, true)); break;
    case 'b': BISHOP.forEach((v) => step(v, true)); break;
    case 'q': ALL.forEach((v) => step(v, true)); break;
    case 'n': KNIGHT.forEach((v) => step(v, false)); break;
    case 'k': {
      ALL.forEach((v) => step(v, false));
      const enemy = (1 - piece.color) as Color;
      if (!piece.moved && !isAttacked(p, from, enemy)) {
        for (const side of [-1, 1]) {
          const rook = p.board[idx(side < 0 ? 0 : SIZE - 1, y, z)];
          if (!rook || rook.type !== 'r' || rook.color !== piece.color || rook.moved) continue;
          let free = true;
          for (let cx = x + side; cx > 0 && cx < SIZE - 1; cx += side) if (p.board[idx(cx, y, z)]) free = false;
          if (free && !isAttacked(p, from + side, enemy)) push(from + 2 * side, 'castle');
        }
      }
      break;
    }
    case 'p': {
      const d = forward(piece.color);
      const quiet = (nx: number, ny: number, nz: number) => {
        if (!inside(nx, ny, nz) || p.board[idx(nx, ny, nz)]) return false;
        push(idx(nx, ny, nz), 'normal');
        return true;
      };
      if (quiet(x, y + d, z) && !piece.moved) quiet(x, y + 2 * d, z);
      quiet(x, y, z + d); // шаг между слоями: белые вверх, чёрные вниз
      for (const [cx, cz] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        if (!inside(x + cx, y + d, z + cz)) continue;
        const to = idx(x + cx, y + d, z + cz);
        if (p.board[to]) push(to, 'normal');
      }
      if (inside(x, y + d, z)) {
        const to = idx(x, y + d, z);
        if (p.board[to] && p.last?.to === to) push(to, 'intercept');
      }
      break;
    }
  }

  if (ECHO_DEPTH[piece.type] && p.charges[piece.color] > 0) {
    for (const to of piece.trail) if (to !== from) push(to, 'time');
  }
  return out;
}

/** Применяет ход без проверки легальности. */
export function applyRaw(p: Position, m: Move): Position {
  const board = p.board.slice();
  const piece = board[m.from] as Piece;
  const captured = board[m.to];
  const depth = ECHO_DEPTH[piece.type];
  const type = m.promo ?? piece.type;
  board[m.to] = {
    id: piece.id,
    type,
    color: piece.color,
    moved: true,
    trail: m.promo || !depth ? [] : [...piece.trail.filter((s) => s !== m.from), m.from].slice(-depth),
  };
  board[m.from] = null;
  if (m.kind === 'castle') {
    const side = m.to > m.from ? 1 : -1;
    const rookFrom = m.from - coords(m.from).x + (side > 0 ? SIZE - 1 : 0);
    const rook = board[rookFrom] as Piece;
    board[m.from + side] = { ...rook, moved: true, trail: [rookFrom] };
    board[rookFrom] = null;
  }
  const charges: [number, number] = [p.charges[0], p.charges[1]];
  if (m.kind === 'time') charges[piece.color]--;
  return {
    board,
    turn: (1 - p.turn) as Color,
    charges,
    last: { from: m.from, to: m.to },
    halfmove: captured || piece.type === 'p' ? 0 : p.halfmove + 1,
    ply: p.ply + 1,
  };
}

export function legalMovesFrom(p: Position, from: number): Move[] {
  return pseudoMoves(p, from).filter((m) => !inCheck(applyRaw(p, m), p.turn));
}

export function allPseudoMoves(p: Position): Move[] {
  const out: Move[] = [];
  for (let i = 0; i < CELLS; i++) if (p.board[i]?.color === p.turn) out.push(...pseudoMoves(p, i));
  return out;
}

export function hasLegalMove(p: Position): boolean {
  return allPseudoMoves(p).some((m) => !inCheck(applyRaw(p, m), p.turn));
}

export function checkGameState(p: Position, reps: Record<string, number>): { check: boolean; result: Result | null } {
  const check = inCheck(p, p.turn);
  if (!hasLegalMove(p)) {
    return { check, result: check ? { winner: (1 - p.turn) as Color, reason: 'mate' } : { winner: null, reason: 'stalemate' } };
  }
  if (p.board.every((q) => !q || q.type === 'k')) return { check, result: { winner: null, reason: 'material' } };
  if (p.halfmove >= 100) return { check, result: { winner: null, reason: 'fifty' } };
  if ((reps[positionKey(p)] ?? 0) >= 3) return { check, result: { winner: null, reason: 'repetition' } };
  return { check, result: null };
}

/** Возвращает новое состояние или null, если ход нелегален. */
export function playMove(state: GameState, move: Move): GameState | null {
  if (state.result) return null;
  const legal = legalMovesFrom(state, move.from).find(
    (m) => m.to === move.to && m.kind === move.kind && m.promo === move.promo,
  );
  if (!legal) return null;
  const next = applyRaw(state, legal);
  const key = positionKey(next);
  const reps = { ...state.reps, [key]: (state.reps[key] ?? 0) + 1 };
  return { ...next, reps, ...checkGameState(next, reps) };
}

/** Восстанавливает всю историю из списка ходов; null при любом нелегальном ходе. */
export function replay(moves: readonly Move[]): GameState[] | null {
  const states = [initialState()];
  for (const m of moves) {
    const next = playMove(states[states.length - 1], m);
    if (!next) return null;
    states.push(next);
  }
  return states;
}

const KINDS = ['normal', 'time', 'castle', 'intercept'];
/** Проверка формы хода из сети или файла. */
export function parseMove(v: unknown): Move | null {
  if (typeof v !== 'object' || v === null) return null;
  const { from, to, kind, promo } = v as Record<string, unknown>;
  const cell = (n: unknown): n is number => Number.isInteger(n) && (n as number) >= 0 && (n as number) < CELLS;
  if (!cell(from) || !cell(to) || typeof kind !== 'string' || !KINDS.includes(kind)) return null;
  if (promo !== undefined && !['q', 'r', 'b', 'n'].includes(promo as string)) return null;
  return { from, to, kind: kind as Move['kind'], ...(promo ? { promo: promo as Promotion } : {}) };
}
