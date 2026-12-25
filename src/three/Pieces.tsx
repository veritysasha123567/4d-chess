'use client';
import { Trail } from '@react-three/drei';
import { useFrame } from '@react-three/fiber';
import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import type { Color, Piece, PieceType } from '../engine/types';
import { shown, useGame } from '../store/game';
import { PieceModel } from './PieceModel';
import { cellPosition } from './layout';
import { BOARD_THEMES } from './themes';

const DURATION = 0.75;
const ease = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

interface Ghost { key: number; cell: number; type: PieceType; color: Color; delay: number }
interface Burst { key: number; at: [number, number, number]; color: string; delay: number }

function AnimatedPiece({ piece, cell, selected, dim }: { piece: Piece; cell: number; selected: boolean; dim: boolean }) {
  const group = useRef<THREE.Group>(null);
  const body = useRef<THREE.Group>(null);
  const anim = useRef({ from: new THREE.Vector3(...cellPosition(cell)), to: new THREE.Vector3(...cellPosition(cell)), t: 1, jump: false });
  const [flying, setFlying] = useState(false);

  useEffect(() => {
    const a = anim.current;
    const to = new THREE.Vector3(...cellPosition(cell));
    if (to.equals(a.to) || !group.current) return;
    a.from.copy(group.current.position);
    a.to.copy(to);
    a.t = 0;
    // смена слоя играется как телепорт через время
    a.jump = Math.abs(a.from.y - to.y) > 0.5;
    setFlying(true);
  }, [cell]);

  useFrame(({ clock }, dt) => {
    const g = group.current;
    const b = body.current;
    if (!g || !b) return;
    const a = anim.current;
    let scale = 1;
    if (a.t < 1) {
      a.t = Math.min(1, a.t + Math.min(dt, 0.1) / DURATION);
      if (a.jump) {
        const half = a.t < 0.5;
        const k = half ? ease(a.t * 2) : ease((a.t - 0.5) * 2);
        g.position.copy(half ? a.from : a.to);
        g.position.y += half ? -0.9 * k : 0.9 * (1 - k);
        scale = half ? 1 - k * 0.95 : 0.05 + k * 0.95;
        b.rotation.y = a.t * Math.PI * 4;
      } else {
        const k = ease(a.t);
        g.position.lerpVectors(a.from, a.to, k);
        g.position.y += Math.sin(k * Math.PI) * Math.min(1.6, 0.4 + a.from.distanceTo(a.to) * 0.18);
      }
      if (a.t === 1) {
        b.rotation.y = 0;
        setFlying(false);
      }
    } else g.position.copy(a.to);
    const lift = selected ? 0.28 + Math.sin(clock.elapsedTime * 4) * 0.06 : 0;
    b.position.y = THREE.MathUtils.damp(b.position.y, lift, 12, dt);
    b.scale.setScalar(scale * (dim ? 0.82 : 1));
  });

  const model = (
    <group ref={body}>
      <PieceModel type={piece.type} color={piece.color} />
    </group>
  );

  return (
    <>
      <group ref={group} position={cellPosition(cell)} userData={{ cell }}>
        {model}
        {selected && <pointLight position={[0, 0.9, 0]} intensity={4} distance={2.6} color="#7dd3fc" />}
      </group>
      {flying && <Trail width={1.4} length={5} color={piece.color === 0 ? '#ffd37a' : '#a78bfa'} attenuation={(w) => w} target={group as React.RefObject<THREE.Object3D>} />}
    </>
  );
}

function Particles({ at, color, delay, done }: Omit<Burst, 'key'> & { done: () => void }) {
  const points = useRef<THREE.Points>(null);
  const age = useRef(-delay);
  const { geometry, velocity } = useMemo(() => {
    const n = 90;
    const v = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      const d = new THREE.Vector3().randomDirection().multiplyScalar(0.6 + Math.random() * 2.4);
      v.set([d.x, Math.abs(d.y) + 0.4, d.z], i * 3);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    return { geometry: g, velocity: v };
  }, []);
  useEffect(() => () => geometry.dispose(), [geometry]);

  useFrame((_, dt) => {
    const p = points.current;
    if (!p) return;
    age.current += Math.min(dt, 0.05);
    const t = age.current;
    p.visible = t > 0;
    if (t <= 0) return;
    if (t > 1.1) return done();
    const pos = geometry.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      pos.setXYZ(i, velocity[i * 3] * t, velocity[i * 3 + 1] * t - 1.6 * t * t, velocity[i * 3 + 2] * t);
    }
    pos.needsUpdate = true;
    (p.material as THREE.PointsMaterial).opacity = 1 - t / 1.1;
  });

  return (
    <points ref={points} geometry={geometry} position={at} frustumCulled={false} visible={false}>
      <pointsMaterial color={color} size={0.09} transparent depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </points>
  );
}

/** Растворяющийся силуэт взятой фигуры. */
function Dying({ ghost, done }: { ghost: Ghost; done: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const age = useRef(-ghost.delay);
  useFrame((_, dt) => {
    const g = ref.current;
    if (!g) return;
    age.current += Math.min(dt, 0.05);
    const t = Math.max(0, age.current) / 0.6;
    if (t >= 1) return done();
    g.scale.set(1 - t * 0.6, 1 - t, 1 - t * 0.6);
    g.rotation.y = t * 5;
  });
  return (
    <group position={cellPosition(ghost.cell)}>
      <group ref={ref}>
        <PieceModel type={ghost.type} color={ghost.color} />
      </group>
    </group>
  );
}

export function Pieces() {
  const state = useGame(shown);
  const selected = useGame((s) => s.selected);
  const focus = useGame((s) => s.focus);
  const [ghosts, setGhosts] = useState<Ghost[]>([]);
  const [bursts, setBursts] = useState<Burst[]>([]);
  const previous = useRef(state);
  const key = useRef(0);

  useEffect(() => {
    const before = previous.current;
    previous.current = state;
    if (state.ply !== before.ply + 1 || !state.last) return; // эффекты только для хода вперёд
    const { from, to } = state.last;
    const alive = new Set(state.board.filter(Boolean).map((p) => (p as Piece).id));
    before.board.forEach((p, cell) => {
      if (!p || alive.has(p.id)) return;
      setGhosts((g) => [...g, { key: ++key.current, cell, type: p.type, color: p.color, delay: DURATION * 0.7 }]);
      setBursts((b) => [...b, { key: ++key.current, at: cellPosition(cell), color: '#ff5470', delay: DURATION * 0.7 }]);
    });
    const a = cellPosition(from), b = cellPosition(to);
    if (a[1] !== b[1]) {
      setBursts((list) => [
        ...list,
        { key: ++key.current, at: a, color: BOARD_THEMES[useGame.getState().theme].layers[1], delay: 0 },
        { key: ++key.current, at: b, color: '#67e8f9', delay: DURATION / 2 },
      ]);
    }
  }, [state]);

  const entries = state.board
    .map((piece, cell) => ({ piece, cell }))
    .filter((e): e is { piece: Piece; cell: number } => e.piece !== null);

  return (
    <>
      {entries.map(({ piece, cell }) => (
        <AnimatedPiece
          key={`${piece.id}-${piece.type}`}
          piece={piece}
          cell={cell}
          selected={selected === cell}
          dim={focus !== null && Math.floor(cell / 64) !== focus}
        />
      ))}
      {ghosts.map((g) => <Dying key={g.key} ghost={g} done={() => setGhosts((l) => l.filter((x) => x.key !== g.key))} />)}
      {bursts.map(({ key: id, ...b }) => <Particles key={id} {...b} done={() => setBursts((l) => l.filter((x) => x.key !== id))} />)}
    </>
  );
}
