import { bestMove, type Level } from '../engine/ai';
import type { GameState, Move } from '../engine/types';

export interface AiRequest { id: number; state: GameState; level: Level }
export interface AiResponse { id: number; move: Move | null }

self.onmessage = (e: MessageEvent<AiRequest>) => {
  const { id, state, level } = e.data;
  const response: AiResponse = { id, move: bestMove(state, level, state.reps) };
  self.postMessage(response);
};
