'use client';
import { motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import type { Level } from '../engine/ai';
import type { Color } from '../engine/types';
import { savedRoom, useGame } from '../store/game';
import { Lan } from './Lan';

export function Menu({ openRules, openLook }: { openRules: () => void; openLook: () => void }) {
  const start = useGame((s) => s.start);
  const resume = useGame((s) => s.resumeSave);
  const lanReconnect = useGame((s) => s.lanReconnect);
  const inRoom = useGame((s) => s.mode === 'lan' && s.net.role !== null);
  const netError = useGame((s) => s.net.error);
  const [tab, setTab] = useState<'main' | 'ai' | 'lan'>('main');
  const [level, setLevel] = useState<Level>(2);
  const [color, setColor] = useState<Color>(0);
  const [room, setRoom] = useState<string | null>(null);
  const [saveError, setSaveError] = useState(false);

  useEffect(() => setRoom(savedRoom()), [inRoom]);
  const view = inRoom ? 'lan' : tab;

  return (
    <motion.div
      initial={{ opacity: 0, x: -30 }} animate={{ opacity: 1, x: 0 }}
      className="glass pointer-events-auto absolute inset-x-3 bottom-3 max-h-[82dvh] overflow-y-auto p-5 sm:inset-x-auto sm:left-8 sm:top-1/2 sm:bottom-auto sm:w-[380px] sm:-translate-y-1/2"
    >
      <h1 className="bg-gradient-to-r from-amber-200 via-fuchsia-300 to-cyan-300 bg-clip-text text-4xl font-bold tracking-tight text-transparent">4D Шахматы</h1>
      <p className="mb-4 mt-1 text-sm text-slate-400">Три доски, восемь рядов и ходы назад во времени</p>
      {netError && <p className="mb-3 rounded-lg bg-rose-500/15 p-2 text-sm text-rose-200">{netError}</p>}

      {view === 'main' && (
        <div className="grid gap-2">
          <button className="btn btn-primary" onClick={() => setTab('ai')}>Против компьютера</button>
          <button className="btn" onClick={() => start('local')}>Вдвоём на одном экране</button>
          <button className="btn" onClick={() => setTab('lan')}>Играть по LAN</button>
          <button className="btn" onClick={() => setSaveError(!resume())}>Продолжить сохранённую</button>
          {saveError && <p className="text-sm text-slate-400">Сохранённой партии нет.</p>}
          {room && <button className="btn" onClick={lanReconnect}>Вернуться в комнату {room}</button>}
          <button className="btn" onClick={openLook}>Скины и доски</button>
          <button className="btn" onClick={openRules}>Правила 4D</button>
        </div>
      )}

      {view === 'ai' && (
        <div className="grid gap-3">
          <div className="grid grid-cols-3 gap-2">
            {(['Лёгкий', 'Средний', 'Сильный'] as const).map((n, i) => (
              <button key={n} className={`btn ${level === i + 1 ? 'btn-active' : ''}`} onClick={() => setLevel((i + 1) as Level)}>{n}</button>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2">
            <button className={`btn ${color === 0 ? 'btn-active' : ''}`} onClick={() => setColor(0)}>Белые</button>
            <button className={`btn ${color === 1 ? 'btn-active' : ''}`} onClick={() => setColor(1)}>Чёрные</button>
          </div>
          <button className="btn btn-primary" onClick={() => start('ai', level, color)}>Начать</button>
          <button className="btn" onClick={() => setTab('main')}>Назад</button>
        </div>
      )}

      {view === 'lan' && <Lan back={() => setTab('main')} />}
    </motion.div>
  );
}
