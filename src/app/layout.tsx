import type { Metadata, Viewport } from 'next';
import { Exo_2, Orbitron, Rajdhani } from 'next/font/google';
import './globals.css';

const display = Orbitron({ subsets: ['latin'], weight: ['500', '700', '900'], variable: '--font-display' });
// main-menu logo / Quick Play, and menu labels
const hero = Exo_2({ subsets: ['latin'], weight: ['800', '900'], style: ['italic'], variable: '--font-hero' });
const ui = Rajdhani({ subsets: ['latin'], weight: ['600', '700'], variable: '--font-ui' });

export const metadata: Metadata = {
  title: 'FLAGFALL',
  description: 'Real-time multiplayer capture-the-flag. 2–16 players, right in your browser.',
  appleWebApp: { capable: true, title: 'FLAGFALL', statusBarStyle: 'black-translucent' },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#060a1c',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" className={`${display.variable} ${hero.variable} ${ui.variable}`}>
      <body>{children}</body>
    </html>
  );
}
