'use client';
import { memo } from 'react';
import * as THREE from 'three';
import type { Color, PieceType } from '../engine/types';
import { useGame } from '../store/game';
import type { PieceSkin } from './themes';

const lathe = (points: [number, number][]) =>
  new THREE.LatheGeometry(points.map(([r, y]) => new THREE.Vector2(r, y)), 28);

const base: [number, number][] = [[0, 0], [0.34, 0], [0.34, 0.07], [0.27, 0.11], [0.25, 0.15]];
const BODY: Record<PieceType, THREE.BufferGeometry> = {
  p: lathe([...base, [0.13, 0.24], [0.1, 0.45], [0.19, 0.49], [0.08, 0.52], [0, 0.52]]),
  r: lathe([...base, [0.19, 0.22], [0.17, 0.6], [0.27, 0.64], [0.27, 0.78], [0.18, 0.78], [0.18, 0.72], [0, 0.72]]),
  n: lathe([...base, [0.2, 0.24], [0.21, 0.3], [0, 0.3]]),
  b: lathe([...base, [0.14, 0.24], [0.09, 0.6], [0.19, 0.65], [0.08, 0.69], [0.16, 0.8], [0.14, 0.9], [0.04, 1.0], [0, 1.0]]),
  q: lathe([...base, [0.15, 0.25], [0.09, 0.75], [0.2, 0.8], [0.1, 0.84], [0.23, 1.07], [0.14, 1.03], [0.07, 1.1], [0, 1.1]]),
  k: lathe([...base, [0.16, 0.25], [0.11, 0.78], [0.22, 0.83], [0.11, 0.87], [0.19, 1.08], [0, 1.1]]),
};

function horseHead(): THREE.BufferGeometry {
  const s = new THREE.Shape();
  s.moveTo(-0.19, 0);
  s.quadraticCurveTo(-0.25, 0.32, -0.08, 0.55);
  s.lineTo(-0.06, 0.66);
  s.lineTo(0.04, 0.55);
  s.quadraticCurveTo(0.22, 0.47, 0.29, 0.28);
  s.lineTo(0.21, 0.19);
  s.quadraticCurveTo(0.08, 0.27, 0.02, 0.24);
  s.quadraticCurveTo(0.17, 0.11, 0.17, 0);
  const g = new THREE.ExtrudeGeometry(s, { depth: 0.14, bevelEnabled: true, bevelSize: 0.025, bevelThickness: 0.03, bevelSegments: 3 });
  g.translate(0, 0.28, -0.07);
  return g;
}

const HEAD = horseHead();
const BALL = new THREE.SphereGeometry(1, 20, 16);
const BAR = new THREE.BoxGeometry(1, 1, 1);
const RING = new THREE.TorusGeometry(0.29, 0.018, 8, 36);

const body = (p: THREE.MeshPhysicalMaterialParameters) => new THREE.MeshPhysicalMaterial({ clearcoat: 1, ...p });
const trimOf = (color: string, emissiveIntensity: number) =>
  new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity, metalness: 0.8, roughness: 0.2 });

/** [белые, чёрные] для тела фигуры и для отделки. */
const SKINS: Record<PieceSkin, { body: THREE.Material[]; trim: THREE.Material[] }> = {
  classic: {
    body: [
      body({ color: '#f4e7cb', metalness: 0.25, roughness: 0.22, emissive: '#5a3d0c', emissiveIntensity: 0.25 }),
      body({ color: '#1b1830', metalness: 0.75, roughness: 0.18, emissive: '#1c0f4a', emissiveIntensity: 0.55 }),
    ],
    trim: [trimOf('#ffb938', 0.9), trimOf('#8b5cf6', 2)],
  },
  metal: {
    body: [
      body({ color: '#ffcf6b', metalness: 1, roughness: 0.2 }),
      body({ color: '#8d97a8', metalness: 1, roughness: 0.28 }),
    ],
    trim: [trimOf('#fff2c4', 0.8), trimOf('#60a5fa', 1.8)],
  },
  crystal: {
    body: [
      body({ color: '#e0fbff', metalness: 0.1, roughness: 0.02, transparent: true, opacity: 0.62, emissive: '#67e8f9', emissiveIntensity: 0.25 }),
      body({ color: '#7a1f4f', metalness: 0.3, roughness: 0.02, transparent: true, opacity: 0.78, emissive: '#e11d74', emissiveIntensity: 0.35 }),
    ],
    trim: [trimOf('#a5f3fc', 1.4), trimOf('#fb7185', 1.6)],
  },
  neon: {
    body: [
      body({ color: '#0b3b44', metalness: 0.4, roughness: 0.3, emissive: '#22d3ee', emissiveIntensity: 0.85 }),
      body({ color: '#3a0b33', metalness: 0.4, roughness: 0.3, emissive: '#f0269c', emissiveIntensity: 0.85 }),
    ],
    trim: [trimOf('#cffafe', 2.2), trimOf('#fbcfe8', 2.2)],
  },
};

export const PieceModel = memo(function PieceModel({ type, color }: { type: PieceType; color: Color }) {
  const skin = useGame((s) => s.skin);
  const m = SKINS[skin].body[color];
  const trim = SKINS[skin].trim[color];
  return (
    <group rotation-y={type === 'n' ? (color === 0 ? Math.PI / 2 : -Math.PI / 2) : 0}>
      <mesh geometry={BODY[type]} material={m} castShadow />
      <mesh geometry={RING} material={trim} rotation-x={Math.PI / 2} position-y={0.09} />
      {type === 'p' && <mesh geometry={BALL} material={m} position-y={0.62} scale={0.13} castShadow />}
      {type === 'n' && <mesh geometry={HEAD} material={m} castShadow />}
      {type === 'b' && <mesh geometry={BALL} material={trim} position-y={1.05} scale={0.055} />}
      {type === 'q' && <mesh geometry={BALL} material={trim} position-y={1.17} scale={0.08} />}
      {type === 'k' && (
        <>
          <mesh geometry={BAR} material={trim} position-y={1.24} scale={[0.07, 0.28, 0.07]} />
          <mesh geometry={BAR} material={trim} position-y={1.27} scale={[0.22, 0.07, 0.07]} />
        </>
      )}
    </group>
  );
});
