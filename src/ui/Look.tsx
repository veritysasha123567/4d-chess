'use client';
import { motion } from 'framer-motion';
import { useGame } from '../store/game';
import { BOARD_THEMES, PIECE_SKINS, type BoardTheme, type PieceSkin } from '../three/themes';

export function Look({ close }: { close: () => void }) {
  const skin = useGame((s) => s.skin);
  const theme = useGame((s) => s.theme);
  const setLook = useGame((s) => s.setLook);
  return (
    <motion.div initial={{ opacity: 0, y: 20 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0, y: 20 }} className="glass pointer-events-auto absolute right-2 top-24 z-20 grid w-64 gap-3 p-4">
      <h3 className="font-semibold text-amber-200">Фигуры</h3>
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(PIECE_SKINS) as PieceSkin[]).map((k) => (
          <button key={k} className={`btn ${skin === k ? 'btn-active' : ''}`} onClick={() => setLook({ skin: k })}>{PIECE_SKINS[k]}</button>
        ))}
      </div>
      <h3 className="font-semibold text-amber-200">Доски</h3>
      <div className="grid grid-cols-2 gap-2">
        {(Object.keys(BOARD_THEMES) as BoardTheme[]).map((k) => (
          <button key={k} className={`btn ${theme === k ? 'btn-active' : ''}`} onClick={() => setLook({ theme: k })}>{BOARD_THEMES[k].name}</button>
        ))}
      </div>
      <button className="btn" onClick={close}>Готово</button>
    </motion.div>
  );
}
