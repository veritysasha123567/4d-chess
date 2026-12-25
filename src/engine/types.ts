export const SIZE = 8;
export const LAYERS = 3;
export const CELLS = SIZE * SIZE * LAYERS;
export const START_CHARGES = 5;

export type Color = 0 | 1; // 0 белые, 1 чёрные
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
export type Promotion = 'q' | 'r' | 'b' | 'n';
export type MoveKind = 'normal' | 'time' | 'castle' | 'intercept';

export interface Piece {
  id: number;
  type: PieceType;
  color: Color;
  moved: boolean;
  /** прошлые клетки этой фигуры, последняя в конце (не длиннее ECHO_DEPTH) */
  trail: number[];
}

export interface Move {
  from: number;
  to: number;
  kind: MoveKind;
  promo?: Promotion;
}

export interface Position {
  board: (Piece | null)[];
  turn: Color;
  charges: [number, number];
  last: { from: number; to: number } | null;
  halfmove: number;
  ply: number;
}

export type EndReason =
  | 'mate' | 'stalemate' | 'repetition' | 'fifty' | 'material'
  | 'timeout' | 'resign' | 'agreement';

export interface Result {
  winner: Color | null;
  reason: EndReason;
}

export interface GameState extends Position {
  reps: Record<string, number>;
  check: boolean;
  result: Result | null;
}

export const idx = (x: number, y: number, z: number): number => x + y * SIZE + z * SIZE * SIZE;
export const coords = (i: number) => ({ x: i % SIZE, y: Math.floor(i / SIZE) % SIZE, z: Math.floor(i / (SIZE * SIZE)) });
export const squareName = (i: number): string => {
  const { x, y, z } = coords(i);
  return `${'abcdefgh'[x]}${y + 1}·Z${z}`;
};
