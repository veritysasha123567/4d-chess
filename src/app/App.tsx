'use client';
import { AnimatePresence } from 'framer-motion';
import dynamic from 'next/dynamic';
import { useEffect, useState } from 'react';
import { unlockAudio } from '../audio/sound';
import { useGame } from '../store/game';
import { Hud } from '../ui/Hud';
import { Look } from '../ui/Look';
import { Menu } from '../ui/Menu';
import { Rules } from '../ui/Rules';

const Scene = dynamic(() => import('../three/Scene'), { ssr: false });

export default function App() {
  const screen = useGame((s) => s.screen);
  const tick = useGame((s) => s.tick);
  const [rules, setRules] = useState(false);
  const [look, setLook] = useState(false);
  const loadLook = useGame((s) => s.loadLook);
  useEffect(() => loadLook(), [loadLook]);

  useEffect(() => {
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      tick(now - last);
      last = now;
    }, 250);
    window.addEventListener('pointerdown', unlockAudio);
    return () => {
      clearInterval(timer);
      window.removeEventListener('pointerdown', unlockAudio);
    };
  }, [tick]);

  return (
    <main className="relative h-dvh w-screen overflow-hidden">
      <div className="absolute inset-0 touch-none"><Scene /></div>
      <div className="pointer-events-none absolute inset-0">
        {screen === 'menu'
          ? <Menu openRules={() => setRules(true)} openLook={() => setLook(true)} />
          : <Hud openRules={() => setRules(true)} openLook={() => setLook(!look)} />}
        <AnimatePresence>{look && <Look close={() => setLook(false)} />}</AnimatePresence>
        <AnimatePresence>{rules && <Rules close={() => setRules(false)} />}</AnimatePresence>
      </div>
    </main>
  );
}
