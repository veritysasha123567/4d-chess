export type BoardTheme = 'space' | 'marble' | 'emerald' | 'sunset';
export type PieceSkin = 'classic' | 'metal' | 'crystal' | 'neon';

interface Theme {
  name: string;
  light: string;
  dark: string;
  background: string;
  layers: [string, string, string];
}

export const BOARD_THEMES: Record<BoardTheme, Theme> = {
  space: { name: 'Космос', light: '#eef4ff', dark: '#05081a', background: '#05060f', layers: ['#22d3ee', '#f5c76a', '#c084fc'] },
  marble: { name: 'Мрамор', light: '#fff6e8', dark: '#3b2f2a', background: '#0e0b0a', layers: ['#d9b38c', '#f5d9a8', '#e8c4b0'] },
  emerald: { name: 'Изумруд', light: '#d8ffe9', dark: '#03271c', background: '#020c0a', layers: ['#34d399', '#a3e635', '#2dd4bf'] },
  sunset: { name: 'Закат', light: '#ffe3d1', dark: '#2a0a2e', background: '#10040f', layers: ['#fb7185', '#fbbf24', '#e879f9'] },
};

export const PIECE_SKINS: Record<PieceSkin, string> = {
  classic: 'Классика', metal: 'Металл', crystal: 'Кристалл', neon: 'Неон',
};
