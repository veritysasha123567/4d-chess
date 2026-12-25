'use client';
import { useEffect, useState } from 'react';
import type { Color } from '../engine/types';
import { useGame } from '../store/game';

interface Info { lan: boolean; urls: string[]; qr: string | null }

export const Diagnostics = () => (
  <div className="rounded-lg bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-100">
    Нет связи с сервером. Проверьте:
    <br />1. окно сервера на компьютере открыто;
    <br />2. оба устройства в одной сети Wi-Fi (не гостевой, VPN выключен);
    <br />3. адрес и порт совпадают с тем, что напечатал сервер;
    <br />4. брандмауэр Windows разрешает программу для частной сети.
  </div>
);

export function Chat() {
  const chat = useGame((s) => s.net.chat);
  const send = useGame((s) => s.lanChat);
  const [text, setText] = useState('');
  return (
    <div className="grid gap-2">
      <div className="max-h-28 overflow-y-auto text-sm">
        {chat.map((m, i) => <div key={i}><span className="text-cyan-300">{m.from}:</span> {m.text}</div>)}
      </div>
      <div className="flex gap-1">
        {['👍', '🔥', '😮', '🤝', 'GG'].map((r) => <button key={r} className="btn flex-1 !px-1" onClick={() => send(r)}>{r}</button>)}
      </div>
      <form className="flex gap-1" onSubmit={(e) => { e.preventDefault(); if (text.trim()) send(text); setText(''); }}>
        <input className="input min-w-0 flex-1" value={text} maxLength={200} onChange={(e) => setText(e.target.value)} placeholder="Сообщение" />
        <button className="btn">→</button>
      </form>
    </div>
  );
}

export function Lan({ back }: { back: () => void }) {
  const net = useGame((s) => s.net);
  const create = useGame((s) => s.lanCreate);
  const join = useGame((s) => s.lanJoin);
  const ready = useGame((s) => s.lanReady);
  const leave = useGame((s) => s.lanLeave);
  const [info, setInfo] = useState<Info | null>(null);
  const [name, setName] = useState('');
  const [code, setCode] = useState('');
  const [pin, setPin] = useState('');
  const [color, setColor] = useState<Color | 'random'>('random');
  const [mine, setMine] = useState(false);

  useEffect(() => {
    fetch('/lan-info').then((r) => r.json() as Promise<Info>).then(setInfo).catch(() => setInfo(null));
  }, []);

  const exit = () => { leave(); setMine(false); back(); };

  return (
    <div className="grid gap-3">
      {info?.lan && info.urls.length > 0 && (
        <div className="flex items-center gap-3 rounded-xl bg-white/5 p-3">
          {info.qr && <img src={info.qr} alt="QR-код адреса игры" className="h-28 w-28 rounded-md" />}
          <div className="min-w-0 text-sm">
            <p className="text-slate-400">Второе устройство в той же Wi-Fi открывает:</p>
            {info.urls.slice(0, 3).map((u) => <p key={u} className="select-all break-all font-mono text-cyan-300">{u}</p>)}
          </div>
        </div>
      )}
      {info && !info.lan && <p className="text-sm text-amber-200">Сервер запущен только для этого компьютера. Для игры по сети используйте npm run lan или 4DChess.exe.</p>}
      {(net.status === 'lost') && <Diagnostics />}

      {net.role === null ? (
        <>
          <input className="input" placeholder="Ваше имя" maxLength={20} value={name} onChange={(e) => setName(e.target.value)} />
          <input className="input" placeholder="PIN комнаты (необязательно)" maxLength={8} value={pin} onChange={(e) => setPin(e.target.value)} />
          <div className="grid grid-cols-3 gap-2">
            {([[0, 'Белые'], [1, 'Чёрные'], ['random', 'Случайно']] as const).map(([v, t]) => (
              <button key={t} className={`btn ${color === v ? 'btn-active' : ''}`} onClick={() => setColor(v)}>{t}</button>
            ))}
          </div>
          <button className="btn btn-primary" onClick={() => create(name, color, pin)}>Создать комнату LAN</button>
          <input className="input text-center font-mono text-xl uppercase tracking-[0.4em]" placeholder="КОД" maxLength={5} value={code} onChange={(e) => setCode(e.target.value.toUpperCase())} />
          <div className="grid grid-cols-2 gap-2">
            <button className="btn" disabled={code.length !== 5} onClick={() => join(name, code, pin, false)}>Войти</button>
            <button className="btn" disabled={code.length !== 5} onClick={() => join(name, code, pin, true)}>Смотреть</button>
          </div>
        </>
      ) : (
        <>
          <p className="text-center text-sm text-slate-400">Код комнаты</p>
          <p className="select-all text-center font-mono text-4xl tracking-[0.3em] text-amber-200">{net.code}</p>
          {net.members.map((m, i) => (
            <div key={i} className="flex justify-between rounded-lg bg-white/5 px-3 py-2 text-sm">
              <span>{m.role === 0 ? '♔' : m.role === 1 ? '♚' : '👁'} {m.name}</span>
              <span className={!m.online ? 'text-rose-300' : m.ready ? 'text-emerald-300' : 'text-slate-400'}>
                {!m.online ? 'не в сети' : m.role === 'spectator' ? 'зритель' : m.ready ? 'готов' : 'ждёт'}
              </span>
            </div>
          ))}
          {net.role !== 'spectator' && (
            <button className="btn btn-primary" onClick={() => { setMine(!mine); ready(!mine); }}>{mine ? 'Отменить готовность' : 'Я готов'}</button>
          )}
          <Chat />
        </>
      )}
      <button className="btn" onClick={exit}>Выйти</button>
    </div>
  );
}
