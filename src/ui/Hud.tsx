'use client';
import { AnimatePresence, motion } from 'framer-motion';
import { useRef, useState } from 'react';
import { LAYERS, squareName, type EndReason, type Promotion } from '../engine/types';
import { live, resultOf, shown, useGame } from '../store/game';
import { Chat, Diagnostics } from './Lan';

const REASONS: Record<EndReason, string> = {
  mate: 'мат', stalemate: 'пат', repetition: 'троекратное повторение', fifty: 'правило 50 ходов',
  material: 'недостаточно фигур', timeout: 'время вышло', resign: 'сдача', agreement: 'по согласию',
};
const OFFERS = { draw: 'ничью', undo: 'отменить ход', rematch: 'реванш' };
const PROMOS: [Promotion, string][] = [['q', '♕ Ферзь'], ['r', '♖ Ладья'], ['b', '♗ Слон'], ['n', '♘ Конь']];
const clock = (ms: number) => `${Math.floor(ms / 60000)}:${String(Math.ceil(ms / 1000) % 60).padStart(2, '0')}`;

function Player({ color }: { color: 0 | 1 }) {
  const turn = useGame((s) => live(s).turn === color && !resultOf(s));
  const time = useGame((s) => s.clocks.total[color]);
  const charges = useGame((s) => shown(s).charges[color]);
  const name = useGame((s) => s.net.members.find((m) => m.role === color)?.name);
  return (
    <div className={`rounded-xl px-3 py-1.5 transition ${turn ? 'bg-white/15 ring-1 ring-amber-300/60' : 'bg-white/5'}`}>
      <div className="max-w-28 truncate text-xs text-slate-400">{color === 0 ? '♔' : '♚'} {name ?? (color === 0 ? 'Белые' : 'Чёрные')}</div>
      <div className="font-mono text-lg leading-tight">{clock(time)}</div>
      <div className="text-xs tracking-widest text-fuchsia-300" title="Заряды времени">{'◆'.repeat(charges) || '—'}</div>
    </div>
  );
}

export function Hud({ openRules, openLook }: { openRules: () => void; openLook: () => void }) {
  const s = useGame();
  const [panel, setPanel] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const [importError, setImportError] = useState(false);
  const state = shown(s);
  const result = resultOf(s);
  const lan = s.mode === 'lan';
  const spectator = lan && s.net.role === 'spectator';
  const offer = s.net.offer;
  const signal = s.net.status !== 'online' ? 'bg-rose-500' : s.net.rtt > 150 ? 'bg-amber-400' : 'bg-emerald-400';

  const status = result
    ? `${result.winner === null ? 'Ничья' : result.winner === 0 ? 'Победа белых' : 'Победа чёрных'}: ${REASONS[result.reason]}`
    : s.view !== null ? `Просмотр: полуход ${s.view}`
    : s.thinking ? 'Компьютер думает…'
    : lan && s.net.pending ? 'Отправка хода…'
    : `${state.turn === 0 ? 'Ход белых' : 'Ход чёрных'}${state.check ? ' — шах!' : ''}`;

  return (
    <>
      <div className="pointer-events-auto absolute inset-x-2 top-2 flex items-start justify-between gap-2">
        <Player color={0} />
        <motion.div key={status} initial={{ opacity: 0, y: -8 }} animate={{ opacity: 1, y: 0 }} className="glass min-w-0 px-3 py-2 text-center">
          <div className={`text-sm font-semibold sm:text-base ${state.check && !result ? 'text-rose-300' : 'text-white'}`}>{status}</div>
          <div className="text-xs text-slate-400">
            Ход {Math.floor(state.ply / 2) + 1}{!result && ` · на ход ${clock(s.clocks.turn)}`}
            {lan && <span className="ml-2 inline-flex items-center gap-1"><i className={`h-2 w-2 rounded-full ${signal}`} />{s.net.code} {s.net.status === 'online' ? `${s.net.rtt} мс` : 'нет связи'}</span>}
          </div>
        </motion.div>
        <Player color={1} />
      </div>

      <div className="pointer-events-auto absolute left-2 top-1/2 grid -translate-y-1/2 gap-1">
        {Array.from({ length: LAYERS }, (_, i) => LAYERS - 1 - i).map((z) => (
          <button key={z} className={`btn w-12 ${s.focus === z ? 'btn-active' : ''}`} onClick={() => s.setFocus(z)}>Z{z}</button>
        ))}
        <button className={`btn w-12 ${s.focus === null ? 'btn-active' : ''}`} onClick={() => s.setFocus(null)}>3D</button>
      </div>

      <div className="pointer-events-auto absolute inset-x-2 bottom-2 flex flex-wrap items-center justify-center gap-1.5">
        {!spectator && <button className="btn" disabled={!s.moves.length || (lan && !!result)} onClick={s.undo}>↶ Отменить</button>}
        {!spectator && <button className="btn" disabled={lan && !result} onClick={s.restart}>⟳ {lan ? 'Реванш' : 'Рестарт'}</button>}
        {!spectator && s.mode !== 'ai' && <button className="btn" disabled={!!result} onClick={s.draw}>½ Ничья</button>}
        {!spectator && <button className="btn" disabled={!!result} onClick={() => confirm('Сдаться?') && s.resign()}>⚑ Сдаться</button>}
        <button className="btn" onClick={() => s.setCamera(s.preset === 'overview' ? 'side' : s.preset === 'side' ? 'top' : 'overview')}>
          🎥 {s.preset === 'overview' ? 'Обзор' : s.preset === 'side' ? 'Сбоку' : 'Сверху'}
        </button>
        <button className="btn" onClick={() => setPanel(!panel)}>☰ История</button>
        <button className={`btn ${s.threats ? 'btn-active' : ''}`} aria-pressed={s.threats} onClick={() => s.setLook({ threats: !s.threats })}>⚠ Угрозы</button>
        <button className="btn" onClick={openLook}>🎨 Вид</button>
        <button className="btn" onClick={openRules}>? Правила</button>
        <button className="btn" onClick={s.toggleSound}>{s.sound ? '🔊' : '🔇'}</button>
        <button className="btn" onClick={s.toggleQuality} title="Свечение и тени">{s.quality ? '✨' : '⚡'}</button>
        <button className="btn" onClick={() => (!lan || result || confirm('Выйти из комнаты? Партия будет засчитана как сдача.')) && s.toMenu()}>⌂ Меню</button>
      </div>

      <AnimatePresence>
        {panel && (
          <motion.aside initial={{ x: 320, opacity: 0 }} animate={{ x: 0, opacity: 1 }} exit={{ x: 320, opacity: 0 }} className="glass pointer-events-auto absolute bottom-28 right-2 top-24 z-10 flex w-64 flex-col gap-2 p-3 sm:bottom-16">
            <h3 className="font-semibold text-fuchsia-300">Таймлайн</h3>
            <input type="range" min={0} max={s.moves.length} value={s.view ?? s.moves.length} onChange={(e) => s.setView(Number(e.target.value))} className="accent-fuchsia-400" />
            <ol className="min-h-0 flex-1 overflow-y-auto font-mono text-xs">
              {s.moves.map((m, i) => (
                <li key={i}>
                  <button className={`w-full rounded px-2 py-1 text-left hover:bg-white/10 ${s.view === i + 1 ? 'bg-fuchsia-500/25' : ''}`} onClick={() => s.setView(i + 1)}>
                    {i + 1}. {i % 2 ? '♚' : '♔'} {squareName(m.from)} → {squareName(m.to)} {m.kind === 'time' ? '⏳' : ''}
                  </button>
                </li>
              ))}
            </ol>
            {s.view !== null && <button className="btn" onClick={() => s.setView(null)}>К текущей позиции</button>}
            <div className="grid grid-cols-2 gap-1">
              <button className="btn" onClick={s.exportGame}>Экспорт</button>
              <button className="btn" disabled={lan} onClick={() => file.current?.click()}>Импорт</button>
            </div>
            <input ref={file} type="file" accept="application/json" hidden onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (f) setImportError(f.size > 500_000 || !s.importGame(await f.text()));
            }} />
            {importError && <p className="text-xs text-rose-300">Файл не подходит или содержит нелегальные ходы.</p>}
            {lan && <Chat />}
          </motion.aside>
        )}
      </AnimatePresence>

      <div className="pointer-events-none absolute inset-x-2 bottom-28 flex flex-col items-center gap-2 sm:bottom-16">
        {lan && s.net.status !== 'online' && <div className="pointer-events-auto max-w-sm"><Diagnostics /></div>}
        {lan && s.net.error && <div className="glass px-4 py-2 text-sm text-rose-200">{s.net.error}</div>}
        {lan && !result && s.net.members.some((m) => m.role !== 'spectator' && !m.online) && <div className="glass px-4 py-2 text-sm">Соперник отключился, часы остановлены.</div>}
        {lan && offer && !spectator && (
          <div className="glass pointer-events-auto flex items-center gap-2 px-4 py-2 text-sm">
            {offer.by === s.net.role ? `Ждём ответа на ${OFFERS[offer.kind]}…` : (
              <>
                Соперник предлагает {OFFERS[offer.kind]}
                <button className="btn btn-primary" onClick={() => s.lanAnswer(true)}>Да</button>
                <button className="btn" onClick={() => s.lanAnswer(false)}>Нет</button>
              </>
            )}
          </div>
        )}
        {result && s.view === null && (
          <motion.div initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} className="glass px-6 py-3 text-center text-xl font-bold text-amber-200">{status}</motion.div>
        )}
      </div>

      {s.promo && (
        <div className="pointer-events-auto fixed inset-0 z-20 grid place-items-center bg-black/60">
          <div className="glass grid grid-cols-2 gap-2 p-4">
            {PROMOS.map(([p, t]) => <button key={p} className="btn text-lg" onClick={() => s.choosePromo(p)}>{t}</button>)}
            <button className="btn col-span-2" onClick={() => s.choosePromo(null)}>Отмена</button>
          </div>
        </div>
      )}
    </>
  );
}
