// 로그인 상태. 서버(Supabase)에 연결된 사이트는 로그인해야 화면이 열린다.
import { useEffect, useState } from "react";
import type { Session } from "@supabase/supabase-js";
import { supabase } from "./supabase";

/** undefined = 아직 확인 중, null = 로그인 안 함 */
export function useSession(): Session | null | undefined {
  const [s, setS] = useState<Session | null | undefined>(supabase ? undefined : null);
  useEffect(() => {
    if (!supabase) return;
    supabase.auth.getSession().then(({ data }) => setS(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, x) => setS(x));
    return () => data.subscription.unsubscribe();
  }, []);
  return s;
}

/** 마지막으로 연 공간 (다시 열 때 바로 들어가게). 'solo' = 개인 연습 */
const LAST = "scf.web.lastSpace";
export const lastSpace = () => { try { return localStorage.getItem(LAST); } catch { return null; } };
export const rememberSpace = (id: string | null) => { try { if (id) localStorage.setItem(LAST, id); else localStorage.removeItem(LAST); } catch { /* 없어도 됨 */ } };
