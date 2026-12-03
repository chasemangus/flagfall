'use client';

import { createClient, type Session, type SupabaseClient } from '@supabase/supabase-js';

const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;

export const supabaseConfigured = Boolean(url && key);

let client: SupabaseClient | null = null;

export function getSupabase(): SupabaseClient {
  if (!url || !key) throw new Error('Supabase is not configured (see README).');
  if (!client) {
    client = createClient(url, key, {
      auth: { persistSession: true, autoRefreshToken: true, storageKey: 'flagfall-auth' },
      realtime: { params: { eventsPerSecond: 40 } },
    });
  }
  return client;
}

/** Every player gets a real (anonymous) Supabase user so RLS can identify them. */
export async function ensureSession(): Promise<Session> {
  const sb = getSupabase();
  const { data } = await sb.auth.getSession();
  if (data.session) return data.session;
  const { data: signed, error } = await sb.auth.signInAnonymously();
  if (error || !signed.session) {
    throw new Error(
      error?.message?.includes('Anonymous')
        ? 'Anonymous sign-ins are disabled. Enable them in Supabase → Authentication → Sign In / Providers.'
        : error?.message ?? 'Could not sign in',
    );
  }
  return signed.session;
}

/** Private Realtime channels need the user's JWT. */
export async function authorizeRealtime() {
  const sb = getSupabase();
  const session = await ensureSession();
  await sb.realtime.setAuth(session.access_token);
  return session;
}
