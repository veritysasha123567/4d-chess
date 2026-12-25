'use client';
import { Environment, Lightformer, OrbitControls, Sparkles, Stars } from '@react-three/drei';
import { Canvas, useFrame, useThree, type ThreeEvent } from '@react-three/fiber';
import { Bloom, EffectComposer, Vignette } from '@react-three/postprocessing';
import { useEffect, useRef } from 'react';
import * as THREE from 'three';
import type { OrbitControls as OrbitImpl } from 'three-stdlib';
import { legalMovesFrom } from '../engine/rules';
import { shown, useGame } from '../store/game';
import { Boards } from './Boards';
import { Pieces } from './Pieces';
import { layerY } from './layout';
import { BOARD_THEMES } from './themes';

function CameraRig() {
  const controls = useRef<OrbitImpl>(null);
  const { camera, size } = useThree();
  const preset = useGame((s) => s.preset);
  const focus = useGame((s) => s.focus);
  const tick = useGame((s) => s.cameraTick);
  const screen = useGame((s) => s.screen);
  const flip = useGame((s) => (s.mode === 'ai' ? s.human === 1 : s.mode === 'lan' && s.net.role === 1));
  const goal = useRef({ pos: new THREE.Vector3(12, 8, 17), target: new THREE.Vector3(), flying: true });

  useEffect(() => {
    // на узком экране камера отъезжает, чтобы доска помещалась по ширине
    const fit = Math.max(1, 1.05 / Math.max(0.3, size.width / size.height));
    const y = focus === null ? 0 : layerY(focus);
    const g = goal.current;
    g.target.set(0, y, 0);
    const offset = preset === 'top' ? new THREE.Vector3(0, focus === null ? 25 : 15, 0.3)
      : preset === 'side' ? new THREE.Vector3(19, 2.5, 0)
      : focus === null ? new THREE.Vector3(8.5, 8.5, 16) : new THREE.Vector3(0, 9, 10.5);
    if (flip) offset.applyAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI);
    g.pos.copy(g.target).addScaledVector(offset, fit);
    g.flying = true;
  }, [preset, focus, tick, flip, size.width, size.height]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    c.autoRotate = screen === 'menu';
    const g = goal.current;
    if (g.flying && screen !== 'menu') {
      const k = 1 - Math.exp(-Math.min(dt, 0.4) * 4.5);
      camera.position.lerp(g.pos, k);
      c.target.lerp(g.target, k);
      if (camera.position.distanceTo(g.pos) < 0.05) {
        camera.position.copy(g.pos);
        c.target.copy(g.target);
        g.flying = false;
      }
    }
    c.update();
  });

  return (
    <OrbitControls
      ref={controls}
      enableDamping
      enablePan={false}
      minDistance={6}
      maxDistance={60}
      autoRotateSpeed={0.5}
      onStart={() => { goal.current.flying = false; }}
    />
  );
}

/**
 * Доски полупрозрачны и перекрывают друг друга, поэтому из всех пересечений луча
 * берётся самое осмысленное: легальная цель, затем своя фигура, затем клетка.
 */
function pick(e: ThreeEvent<MouseEvent>): void {
  e.stopPropagation();
  if (e.delta > 8) return; // это было вращение камеры
  const s = useGame.getState();
  const state = shown(s);
  const cells: number[] = [];
  for (const hit of e.intersections) {
    let o: THREE.Object3D | null = hit.object;
    while (o && typeof o.userData.cell !== 'number') o = o.parent;
    if (o && (s.focus === null || Math.floor(o.userData.cell / 64) === s.focus)) cells.push(o.userData.cell as number);
  }
  if (!cells.length) return;
  const targets = new Set(s.selected === null ? [] : legalMovesFrom(state, s.selected).map((m) => m.to));
  const cell = cells.find((c) => targets.has(c)) ?? cells.find((c) => state.board[c]?.color === state.turn) ?? cells[0];
  s.clickCell(cell);
}

export default function Scene() {
  const quality = useGame((s) => s.quality);
  const background = BOARD_THEMES[useGame((s) => s.theme)].background;
  return (
    <Canvas
      shadows={quality}
      dpr={quality ? [1, 1.75] : 1}
      camera={{ position: [12, 8, 17], fov: 42 }}
      gl={{ antialias: true, powerPreference: 'high-performance' }}
    >
      <color attach="background" args={[background]} />
      <fog attach="fog" args={[background, 28, 75]} />
      <ambientLight intensity={0.45} />
      <directionalLight position={[6, 14, 8]} intensity={1.6} castShadow shadow-mapSize={[1024, 1024]} />
      <pointLight position={[-9, 2, -7]} intensity={90} color="#7c3aed" />
      <pointLight position={[9, -3, 7]} intensity={70} color="#06b6d4" />
      <Environment resolution={128} frames={1}>
        <Lightformer intensity={3} position={[0, 8, 0]} scale={[12, 12, 1]} rotation-x={Math.PI / 2} color="#e0e7ff" />
        <Lightformer intensity={2} position={[-10, 1, 2]} scale={[2, 14, 1]} rotation-y={Math.PI / 2} color="#a855f7" />
        <Lightformer intensity={2} position={[10, 1, -2]} scale={[2, 14, 1]} rotation-y={-Math.PI / 2} color="#22d3ee" />
        <Lightformer intensity={1.2} position={[0, 2, 12]} scale={[14, 4, 1]} color="#fde68a" />
      </Environment>
      <Stars radius={70} depth={30} count={quality ? 2500 : 700} factor={3} fade speed={0.6} />
      <Sparkles count={quality ? 120 : 40} scale={[18, 12, 18]} size={2.2} speed={0.25} color="#a5b4fc" />
      <group onClick={pick}>
        <Boards />
        <Pieces />
      </group>
      <CameraRig />
      {quality && (
        <EffectComposer>
          <Bloom mipmapBlur intensity={0.75} luminanceThreshold={0.75} luminanceSmoothing={0.2} />
          <Vignette offset={0.25} darkness={0.75} />
        </EffectComposer>
      )}
    </Canvas>
  );
}
