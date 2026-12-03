// Standalone solo build of FLAGFALL (no Next.js / Supabase needed).
// Same game code as the full app: menu, progression, simulation, bots, renderer, HUD.
// Build: node playground/build.mjs
import { createRoot } from 'react-dom/client';
import GameApp from '../src/components/GameApp';

createRoot(document.getElementById('root')!).render(<GameApp />);
