'use client';
import { useFrame } from '@react-three/fiber';
import { useEffect, useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { applyRaw, inCheck, isAttacked, kingSquare, legalMovesFrom, threatsAgainst } from '../engine/rules';
import { LAYERS, idx, type Color, type Move } from '../engine/types';
import { defendedColor, shown, useGame } from '../store/game';
import { cellPosition, layerY } from './layout';
import { BOARD_THEMES } from './themes';

const TILE = new THREE.BoxGeometry(0.96, 0.06, 0.96);
const HIT = new THREE.BoxGeometry(1, 0.1, 1);
const HIT_MATERIAL = new THREE.MeshBasicMaterial({ visible: false });
const RING = new THREE.RingGeometry(0.3, 0.4, 36);
const DOT = new THREE.SphereGeometry(0.13, 16, 12);
const BEAM = new THREE.CylinderGeometry(0.035, 0.035, 1, 8);
const EDGE = new THREE.EdgesGeometry(new THREE.BoxGeometry(8.3, 0.09, 8.3));

function label(text: string, color: string): THREE.Texture {
  const c = document.createElement('canvas');
  c.width = c.height = 128;
  const g = c.getContext('2d') as CanvasRenderingContext2D;
  g.fillStyle = color;
  g.font = '600 62px system-ui, sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText(text, 64, 64);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

function Label({ text, color, position, size = 0.55 }: { text: string; color: string; position: [number, number, number]; size?: number }) {
  const map = useMemo(() => label(text, color), [text, color]);
  useEffect(() => () => map.dispose(), [map]);
  return (
    <sprite position={position} scale={size}>
      <spriteMaterial map={map} transparent depthWrite={false} opacity={0.85} />
    </sprite>
  );
}

function Board({ z }: { z: number }) {
  const focus = useGame((s) => s.focus);
  const dim = focus !== null && focus !== z;
  const theme = BOARD_THEMES[useGame((s) => s.theme)];
  const color = theme.layers[z];
  const materials = useMemo(
    () => [
      new THREE.MeshPhysicalMaterial({ color: theme.light, roughness: 0.08, metalness: 0.2, clearcoat: 1, transparent: true, depthWrite: false }),
      new THREE.MeshPhysicalMaterial({ color: theme.dark, roughness: 0.2, metalness: 0.4, clearcoat: 1, transparent: true, depthWrite: false }),
      new THREE.LineBasicMaterial({ color, transparent: true, toneMapped: false }),
    ] as const,
    [color, theme],
  );
  useEffect(() => () => materials.forEach((m) => m.dispose()), [materials]);
  useFrame((_, dt) => {
    [dim ? 0.05 : 0.55, dim ? 0.1 : 0.78, dim ? 0.15 : 0.95].forEach((target, i) => {
      materials[i].opacity = THREE.MathUtils.damp(materials[i].opacity, target, 8, dt);
    });
  });
  const y = layerY(z);
  return (
    <group>
      {Array.from({ length: 64 }, (_, i) => {
        const x = i % 8, row = Math.floor(i / 8), cell = idx(x, row, z);
        const p = cellPosition(cell);
        return (
          <group key={cell}>
            <mesh geometry={TILE} material={materials[(x + row) % 2 ? 0 : 1]} position={[p[0], y - 0.04, p[2]]} receiveShadow />
            <mesh geometry={HIT} material={HIT_MATERIAL} position={[p[0], y, p[2]]} userData={{ cell }} />
          </group>
        );
      })}
      <lineSegments geometry={EDGE} material={materials[2]} position={[0, y - 0.04, 0]} />
      <Label text={`Z${z}`} color={color} position={[-5.3, y, 4]} size={1} />
      {!dim && [...'abcdefgh'].map((f, i) => <Label key={f} text={f} color={color} position={[i - 3.5, y, 4.55]} />)}
      {!dim && Array.from({ length: 8 }, (_, i) => <Label key={i} text={String(i + 1)} color={color} position={[-4.55, y, 3.5 - i]} />)}
    </group>
  );
}

function Marker({ move, capture, risky }: { move: Move; capture: boolean; risky: boolean }) {
  const ref = useRef<THREE.Group>(null);
  const time = move.kind === 'time';
  const color = capture ? '#ff5470' : time ? '#c084fc' : move.kind === 'castle' ? '#f5c76a' : '#5eead4';
  useFrame(({ clock }) => {
    ref.current?.scale.setScalar(1 + Math.sin(clock.elapsedTime * 4 + move.to) * 0.1);
  });
  const p = cellPosition(move.to);
  return (
    <group position={[p[0], p[1] + 0.03, p[2]]} userData={{ cell: move.to }}>
      <group ref={ref}>
        <mesh geometry={RING} rotation-x={-Math.PI / 2} scale={capture ? 1.2 : 1}>
          <meshBasicMaterial color={color} transparent opacity={0.95} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
        {!capture && (
          <mesh geometry={DOT} position-y={time ? 0.35 : 0.08} scale={time ? 1.2 : 0.8}>
            <meshBasicMaterial color={color} transparent opacity={time ? 0.55 : 0.85} toneMapped={false} />
          </mesh>
        )}
      </group>
      {risky && (
        <mesh geometry={RING} rotation-x={-Math.PI / 2} position-y={0.02} scale={1.22} raycast={() => null}>
          <meshBasicMaterial color="#ff8a1f" transparent opacity={0.9} side={THREE.DoubleSide} toneMapped={false} />
        </mesh>
      )}
      <mesh geometry={HIT} material={HIT_MATERIAL} userData={{ cell: move.to }} />
    </group>
  );
}

/** Вертикальный луч между слоями: показывает, что ход или цель лежат на другом Z. */
function Beam({ from, to, color, lift = 0, opacity = 0.22 }: { from: number; to: number; color: string; lift?: number; opacity?: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useLayoutEffect(() => {
    const a = new THREE.Vector3(...cellPosition(from)), b = new THREE.Vector3(...cellPosition(to));
    const m = ref.current as THREE.Mesh;
    a.y += lift;
    b.y += lift;
    const d = b.clone().sub(a);
    m.position.copy(a).addScaledVector(d, 0.5);
    m.scale.set(1, d.length(), 1);
    m.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  }, [from, to, lift]);
  return (
    <mesh ref={ref} geometry={BEAM} raycast={() => null}>
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} blending={THREE.AdditiveBlending} toneMapped={false} />
    </mesh>
  );
}

/** Пульсирующее кольцо под фигурой, которой угрожают. */
function Danger({ cell }: { cell: number }) {
  const ref = useRef<THREE.Mesh>(null);
  useFrame(({ clock }) => ref.current?.scale.setScalar(1.12 + Math.sin(clock.elapsedTime * 6) * 0.1));
  const p = cellPosition(cell);
  return (
    <mesh ref={ref} geometry={RING} position={[p[0], p[1] + 0.02, p[2]]} rotation-x={-Math.PI / 2} raycast={() => null}>
      <meshBasicMaterial color="#ff2d55" transparent opacity={0.95} side={THREE.DoubleSide} toneMapped={false} />
    </mesh>
  );
}

function CellGlow({ cell, color, opacity }: { cell: number; color: string; opacity: number }) {
  const p = cellPosition(cell);
  return (
    <mesh position={[p[0], p[1], p[2]]} rotation-x={-Math.PI / 2} raycast={() => null}>
      <planeGeometry args={[0.94, 0.94]} />
      <meshBasicMaterial color={color} transparent opacity={opacity} depthWrite={false} toneMapped={false} />
    </mesh>
  );
}

export function Boards() {
  const state = useGame(shown);
  const selected = useGame((s) => s.selected);
  const moves = useMemo(() => {
    if (selected === null) return [];
    const all = legalMovesFrom(state, selected);
    return all.filter((m, i) => all.findIndex((o) => o.to === m.to) === i);
  }, [state, selected]);
  const showThreats = useGame((s) => s.threats);
  const owner = useGame(defendedColor);
  const threats = useMemo(() => (showThreats ? threatsAgainst(state, owner) : []), [state, owner, showThreats]);
  // клетки, где походившая фигура окажется под боем
  const risky = useMemo(() => {
    if (!showThreats || selected === null) return new Set<number>();
    return new Set(moves.filter((m) => isAttacked(applyRaw(state, m), m.to, (1 - state.turn) as Color)).map((m) => m.to));
  }, [state, selected, moves, showThreats]);
  // при выбранной фигуре под боем видны только её обидчики
  const focused = threats.find((t) => t.target === selected);
  const rays = focused ? [focused] : threats;
  const check = useMemo(() => (inCheck(state, state.turn) ? kingSquare(state, state.turn) : null), [state]);
  const trail = selected !== null ? state.board[selected]?.trail ?? [] : [];

  return (
    <group>
      {Array.from({ length: LAYERS }, (_, z) => <Board key={z} z={z} />)}
      {state.last && (
        <>
          <CellGlow cell={state.last.from} color="#f5c76a" opacity={0.18} />
          <CellGlow cell={state.last.to} color="#f5c76a" opacity={0.34} />
          {Math.floor(state.last.from / 64) !== Math.floor(state.last.to / 64) && <Beam from={state.last.from} to={state.last.to} color="#f5c76a" />}
        </>
      )}
      {check !== null && <CellGlow cell={check} color="#ff2d55" opacity={0.75} />}
      {selected !== null && <CellGlow cell={selected} color="#38bdf8" opacity={0.55} />}
      {trail.map((cell, i) => <CellGlow key={`${cell}-${i}`} cell={cell} color="#c084fc" opacity={0.18 + i * 0.08} />)}
      {threats.map((t) => <Danger key={t.target} cell={t.target} />)}
      {rays.flatMap((t) => t.attackers.map((from) => <Beam key={`${from}-${t.target}`} from={from} to={t.target} color="#ff2d55" lift={0.42} opacity={0.6} />))}
      {moves.map((m) => (
        <group key={m.to}>
          <Marker move={m} capture={state.board[m.to] !== null} risky={risky.has(m.to)} />
          {Math.floor(m.to / 64) !== Math.floor((selected as number) / 64) && (
            <Beam from={selected as number} to={m.to} color={m.kind === 'time' ? '#c084fc' : '#5eead4'} />
          )}
        </group>
      ))}
    </group>
  );
}
