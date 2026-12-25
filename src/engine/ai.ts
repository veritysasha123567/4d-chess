import { allPseudoMoves, applyRaw, inCheck, positionKey } from './rules';
import { coords, type Color, type Move, type PieceType, type Position } from './types';

export type Level = 1 | 2 | 3;
const VALUE: Record<PieceType, number> = { p: 100, n: 340, b: 360, r: 500, q: 1000, k: 0 };
const LIMITS: Record<Level, { depth: number; ms: number; noise: number }> = {
  1: { depth: 1, ms: 500, noise: 140 },
  2: { depth: 2, ms: 1800, noise: 15 },
  3: { depth: 4, ms: 4500, noise: 0 },
};
const MATE = 100_000;
class Timeout extends Error {}

function evaluate(p: Position): number {
  let s = 0;
  for (let i = 0; i < p.board.length; i++) {
    const q = p.board[i];
    if (!q) continue;
    const { x, y, z } = coords(i);
    let v = VALUE[q.type];
    const center = 7 - Math.abs(x - 3.5) - Math.abs(y - 3.5) - Math.abs(z - 1);
    if (q.type === 'p') v += (q.color === 0 ? y - 1 : 6 - y) * 9 + center * 2;
    else if (q.type === 'n' || q.type === 'b') v += center * 7;
    else if (q.type === 'k') v -= center * 6;
    else v += center * 2;
    s += q.color === 0 ? v : -v;
  }
  s += (p.charges[0] - p.charges[1]) * 12;
  return p.turn === 0 ? s : -s;
}

function order(p: Position, moves: Move[]): Move[] {
  const score = (m: Move) => {
    const t = p.board[m.to];
    return (t ? 10 * VALUE[t.type] - VALUE[(p.board[m.from] as { type: PieceType }).type] : 0) + (m.promo === 'q' ? 900 : 0);
  };
  return moves.map((m) => [score(m), m] as const).sort((a, b) => b[0] - a[0]).map((e) => e[1]);
}

function search(p: Position, depth: number, alpha: number, beta: number, ply: number, deadline: number): number {
  if (performance.now() > deadline) throw new Timeout();
  const quiet = depth <= 0;
  let moves = allPseudoMoves(p);
  if (quiet) {
    const stand = evaluate(p);
    if (stand >= beta || depth <= -3) return stand;
    alpha = Math.max(alpha, stand);
    moves = moves.filter((m) => p.board[m.to]);
  }
  let legal = 0;
  for (const m of order(p, moves)) {
    const next = applyRaw(p, m);
    if (inCheck(next, p.turn)) continue;
    legal++;
    const score = -search(next, depth - 1, -beta, -alpha, ply + 1, deadline);
    if (score >= beta) return score;
    if (score > alpha) alpha = score;
  }
  if (!quiet && legal === 0) return inCheck(p, p.turn) ? -MATE + ply : 0;
  return alpha;
}

export function bestMove(p: Position, level: Level, reps: Record<string, number> = {}): Move | null {
  const { depth, ms, noise } = LIMITS[level];
  const deadline = performance.now() + ms;
  let root = order(p, allPseudoMoves(p)).filter((m) => !inCheck(applyRaw(p, m), p.turn as Color));
  if (!root.length) return null;
  let best = root[0];
  for (let d = 1; d <= depth; d++) {
    const scored: (readonly [number, Move])[] = [];
    let alpha = -Infinity;
    try {
      for (const m of root) {
        const next = applyRaw(p, m);
        // на лёгком/среднем уровне окно полное, чтобы шум сравнивал точные оценки
        let s = -search(next, d - 1, -Infinity, noise ? Infinity : -alpha, 1, deadline);
        if ((reps[positionKey(next)] ?? 0) >= 1) s -= 40;
        scored.push([s + Math.random() * noise, m]);
        alpha = Math.max(alpha, s);
      }
    } catch (e) {
      if (!(e instanceof Timeout)) throw e;
      // первым всегда считается лучший ход прошлой глубины, поэтому частичный результат пригоден
      if (scored.length) best = scored.reduce((a, b) => (b[0] > a[0] ? b : a))[1];
      break;
    }
    scored.sort((a, b) => b[0] - a[0]);
    root = scored.map((e) => e[1]);
    best = root[0];
  }
  return best;
}
