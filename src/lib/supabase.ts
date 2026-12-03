// Supabase 연결. 주소·공개 키는 .env.local 에서 읽고, 없으면 null (연결 전 미리 보기).
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const anonKey = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const supabase: SupabaseClient | null = url && anonKey ? createClient(url, anonKey) : null;

/** 서버에서 켜 둔 외부 로그인(구글 등). 켜지지 않은 버튼은 숨긴다. */
export async function enabledProviders(): Promise<Record<string, boolean>> {
  if (!url || !anonKey) return {};
  try { const r = await fetch(`${url}/auth/v1/settings`, { headers: { apikey: anonKey } }); return r.ok ? ((await r.json()).external ?? {}) : {}; }
  catch { return {}; }
}
