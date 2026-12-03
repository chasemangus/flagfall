'use client';

import { useRouter } from 'next/navigation';
import GameApp from '../components/GameApp';
import { createRoom } from '../lib/rooms';
import { ensureSession, supabaseConfigured } from '../lib/supabase';

export default function Home() {
  const router = useRouter();
  return (
    <GameApp
      online={
        supabaseConfigured
          ? {
              createRoom: async (name) => {
                await ensureSession();
                return createRoom(name);
              },
              openRoom: (code) => router.push(`/room/${code}`),
            }
          : undefined
      }
    />
  );
}
