import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import type { AppSettings, MemoryItem, UserProfile } from '../types/index.ts';

const SUPABASE_URL = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const SUPABASE_ANON_KEY = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

let cachedClient: SupabaseClient | null = null;

export function isSupabaseConfigured(): boolean {
  return Boolean(SUPABASE_URL?.trim() && SUPABASE_ANON_KEY?.trim());
}

export function getSupabaseClient(): SupabaseClient | null {
  if (!isSupabaseConfigured()) return null;
  if (!cachedClient) {
    cachedClient = createClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
      auth: {
        persistSession: true,
        autoRefreshToken: true,
      },
    });
  }
  return cachedClient;
}

export async function signInWithEmail(email: string, password: string): Promise<UserProfile> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error(
      'Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY to enable cloud authentication, or continue in Local Guest Mode.',
    );
  }
  const { data, error } = await client.auth.signInWithPassword({ email, password });
  if (error || !data.user) {
    throw new Error(error?.message || 'Unable to sign in with email.');
  }
  return {
    id: data.user.id,
    email: data.user.email || email,
    displayName:
      (data.user.user_metadata?.full_name as string | undefined) ||
      email.split('@')[0] ||
      'Nameless User',
    mode: 'supabase',
    lastSyncedAt: new Date().toISOString(),
  };
}

export async function signUpWithEmail(
  email: string,
  password: string,
  displayName: string,
): Promise<UserProfile> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase is not configured. Add VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  const { data, error } = await client.auth.signUp({
    email,
    password,
    options: { data: { full_name: displayName } },
  });
  if (error || !data.user) {
    throw new Error(error?.message || 'Unable to create account.');
  }
  return {
    id: data.user.id,
    email: data.user.email || email,
    displayName: displayName || email.split('@')[0],
    mode: 'supabase',
    lastSyncedAt: new Date().toISOString(),
  };
}

export async function signInWithGoogle(): Promise<void> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase is not configured for Google sign-in.');
  }
  const { error } = await client.auth.signInWithOAuth({
    provider: 'google',
    options: {
      redirectTo: window.location.origin,
    },
  });
  if (error) {
    throw new Error(error.message);
  }
}

export async function signOutSupabase(): Promise<void> {
  const client = getSupabaseClient();
  if (client) {
    await client.auth.signOut();
  }
}

export async function getActiveSupabaseUser(): Promise<UserProfile | null> {
  const client = getSupabaseClient();
  if (!client) return null;
  const { data } = await client.auth.getUser();
  if (!data.user) return null;
  return {
    id: data.user.id,
    email: data.user.email || '',
    displayName:
      (data.user.user_metadata?.full_name as string | undefined) ||
      data.user.email?.split('@')[0] ||
      'Nameless User',
    mode: 'supabase',
  };
}

export async function syncPreferencesToSupabase(
  userId: string,
  settings: AppSettings,
): Promise<string> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase cloud sync is unavailable without VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  }
  const now = new Date().toISOString();
  const { error } = await client.from('nameless_preferences').upsert(
    {
      user_id: userId,
      preferences: settings,
      updated_at: now,
    },
    { onConflict: 'user_id' },
  );
  if (error) {
    throw new Error(`Cloud preference sync failed: ${error.message}`);
  }
  return now;
}

export async function syncMemoriesToSupabase(
  userId: string,
  memories: MemoryItem[],
): Promise<string> {
  const client = getSupabaseClient();
  if (!client) {
    throw new Error('Supabase cloud sync is unavailable.');
  }
  const now = new Date().toISOString();
  const rows = memories.map((m) => ({
    id: m.id,
    user_id: userId,
    category: m.category,
    content: m.content,
    source: m.source,
    updated_at: now,
  }));
  if (rows.length > 0) {
    const { error } = await client.from('nameless_memories').upsert(rows, { onConflict: 'id' });
    if (error) {
      throw new Error(`Cloud memory sync failed: ${error.message}`);
    }
  }
  return now;
}
