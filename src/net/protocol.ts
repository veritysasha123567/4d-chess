import type { Move, Result, Color } from '../engine/types';

export type Role = Color | 'spectator';
export type OfferKind = 'draw' | 'undo' | 'rematch';

export type ClientMsg =
  | { t: 'create'; name: string; color: Color | 'random'; pin?: string }
  | { t: 'join'; code: string; name: string; pin?: string; spectate?: boolean }
  | { t: 'resume'; code: string; playerId: string }
  | { t: 'ready'; ready: boolean }
  | { t: 'move'; moveId: string; version: number; move: Move }
  | { t: 'resign' }
  | { t: 'offer'; kind: OfferKind }
  | { t: 'answer'; kind: OfferKind; accept: boolean }
  | { t: 'chat'; text: string }
  | { t: 'sync' }
  | { t: 'leave' }
  | { t: 'ping'; ts: number };

export interface Member { name: string; role: Role; ready: boolean; online: boolean }

export interface Clocks {
  total: [number, number];
  turn: number;
  running: boolean;
}

export type ServerMsg =
  | { t: 'joined'; code: string; playerId: string; role: Role }
  | { t: 'room'; members: Member[]; started: boolean; offer: { kind: OfferKind; by: Color } | null }
  | { t: 'snapshot'; version: number; moves: Move[]; clocks: Clocks; result: Result | null }
  | { t: 'moved'; version: number; move: Move; moveId: string; clocks: Clocks; result: Result | null }
  | { t: 'chat'; from: string; text: string }
  | { t: 'error'; code: string; message: string }
  | { t: 'shutdown' }
  | { t: 'pong'; ts: number };
