import { coords } from '../engine/types';

export const LAYER_GAP = 3.6;
export const LAYER_COLORS = ['#22d3ee', '#f5c76a', '#c084fc'];

export const layerY = (z: number) => (z - 1) * LAYER_GAP;
export function cellPosition(cell: number): [number, number, number] {
  const { x, y, z } = coords(cell);
  return [x - 3.5, layerY(z), 3.5 - y];
}
