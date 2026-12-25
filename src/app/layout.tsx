import type { Metadata, Viewport } from 'next';
import './globals.css';

export const metadata: Metadata = { title: '4D Шахматы', description: 'Шахматы в четырёх измерениях' };
export const viewport: Viewport = { width: 'device-width', initialScale: 1, maximumScale: 1, viewportFit: 'cover', themeColor: '#05060f' };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ru">
      <body>{children}</body>
    </html>
  );
}
