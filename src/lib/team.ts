// 팀 공간 (여러 재무부원이 함께): Supabase 의 공간·부원·정리 기록·수정 기록. 표와 권한은 supabase/schema.sql.
// 계산은 여전히 브라우저가 하고, 서버에는 입력(통장 파일·기준표)과 사람이 정한 내용만 둔다.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import { assignKey, CODE_NOTE_ACC, isCodeNote, type Assignment } from "../engine/assign";
import type { Dataset } from "../state/store";

export interface Workspace { id: string; name: string; created_at: string; role?: string }
export interface Member { email: string; role: string }
export interface AuditRow { id: number; key: string; before: Assignment | null; after: Assignment | null; by: string; at: string }
export interface Row { key: string; data: Assignment; version: number; updated_by: string | null; updated_at: string }

const sb = () => { if (!supabase) throw new Error("서버가 연결되지 않았습니다."); return supabase; };
export const rowKey = (a: Assignment) => (isCodeNote(a) ? `${CODE_NOTE_ACC}|${a.거래일시}|${a.순번}` : assignKey(a));

export async function myEmail(): Promise<string> {
  const { data } = await sb().auth.getUser();
  return (data.user?.email ?? "").toLowerCase();
}

export async function listWorkspaces(): Promise<Workspace[]> {
  const email = await myEmail();
  const { data, error } = await sb().from("workspace_members").select("role, workspaces(id, name, created_at)").eq("email", email);
  if (error) throw error;
  return (data ?? []).flatMap((m) => {
    const w = m.workspaces as unknown as Workspace | null;
    return w ? [{ ...w, role: m.role as string }] : [];
  }).sort((a, b) => (a.created_at < b.created_at ? 1 : -1));
}

export async function createWorkspace(name: string, ds: Dataset, asg: Assignment[]): Promise<string> {
  const { data, error } = await sb().rpc("create_workspace", { p_name: name, p_dataset: ds });
  if (error) throw error;
  const id = data as string;
  if (asg.length) {
    const c = await saveRows(id, asg.map((a) => ({ key: rowKey(a), data: a, expected: null })));
    if (c.conflicts.length) throw new Error(`정리 기록 ${c.conflicts.length}건을 넣지 못했습니다.`);
  }
  return id;
}

export async function loadWorkspace(id: string): Promise<{ name: string; ds: Dataset; rows: Row[]; role: string }> {
  const w = await sb().from("workspaces").select("name, dataset").eq("id", id).single();
  if (w.error) throw w.error;
  const rows: Row[] = [];
  for (let from = 0; ; from += 1000) {              // 한 번에 1,000줄씩
    const r = await sb().from("assignments").select("key, data, version, updated_by, updated_at").eq("workspace_id", id).range(from, from + 999);
    if (r.error) throw r.error;
    rows.push(...(r.data as Row[]));
    if ((r.data ?? []).length < 1000) break;
  }
  const email = await myEmail();
  const m = await sb().from("workspace_members").select("role").eq("workspace_id", id).eq("email", email).single();
  return { name: w.data.name, ds: w.data.dataset as Dataset, rows, role: (m.data?.role as string) ?? "" };
}

/** 저장. 다른 부원이 그사이 고친 키는 저장되지 않고 conflicts 로 돌아온다. versions = 저장된 줄의 새 버전 (지운 줄은 0) */
export async function saveRows(ws: string, rows: { key: string; data: Assignment | null; expected: number | null }[]): Promise<{ conflicts: string[]; versions: Record<string, number> }> {
  const out = { conflicts: [] as string[], versions: {} as Record<string, number> };
  for (let i = 0; i < rows.length; i += 400) {
    const { data, error } = await sb().rpc("save_assignments", { p_ws: ws, p_rows: rows.slice(i, i + 400) });
    if (error) throw error;
    const d = data as { conflicts: string[]; versions: Record<string, number> };
    out.conflicts.push(...(d.conflicts ?? []));
    Object.assign(out.versions, d.versions ?? {});
  }
  return out;
}

export async function fetchRows(ws: string, keys: string[]): Promise<Row[]> {
  if (!keys.length) return [];
  const { data, error } = await sb().from("assignments").select("key, data, version, updated_by, updated_at").eq("workspace_id", ws).in("key", keys);
  if (error) throw error;
  return data as Row[];
}

export async function members(ws: string): Promise<Member[]> {
  const { data, error } = await sb().from("workspace_members").select("email, role").eq("workspace_id", ws).order("added_at");
  if (error) throw error;
  return data as Member[];
}
export async function addMember(ws: string, email: string, role: string) {
  const { error } = await sb().from("workspace_members").upsert({ workspace_id: ws, email: email.trim().toLowerCase(), role });
  if (error) throw error;
}
export async function removeMember(ws: string, email: string) {
  const { error } = await sb().from("workspace_members").delete().eq("workspace_id", ws).eq("email", email);
  if (error) throw error;
}
export async function auditLog(ws: string, limit = 100): Promise<AuditRow[]> {
  const { data, error } = await sb().from("audit_log").select("id, key, before, after, by, at").eq("workspace_id", ws).order("at", { ascending: false }).limit(limit);
  if (error) throw error;
  return data as AuditRow[];
}

/** 다른 부원의 변경을 바로 받고(Realtime), 누가 어디를 보고 있는지 알린다(Presence) */
export function subscribe(ws: string, me: string, onRow: (r: Row | { key: string; deleted: true }) => void, onPeople: (p: { email: string; where: string }[]) => void): {
  channel: RealtimeChannel; where: (w: string) => void; close: () => void;
} {
  const ch = sb().channel(`ws-${ws}`, { config: { presence: { key: me } } });
  ch.on("postgres_changes", { event: "*", schema: "public", table: "assignments", filter: `workspace_id=eq.${ws}` }, (p) => {
    if (p.eventType === "DELETE") onRow({ key: (p.old as { key: string }).key, deleted: true });
    else onRow(p.new as Row);
  });
  ch.on("presence", { event: "sync" }, () => {
    const st = ch.presenceState<{ email: string; where: string }>();
    onPeople(Object.values(st).flat().map((x) => ({ email: x.email, where: x.where })).filter((x) => x.email !== me));
  });
  let where = "";
  ch.subscribe((s) => { if (s === "SUBSCRIBED") void ch.track({ email: me, where }); });
  return {
    channel: ch,
    where: (w) => { if (w !== where) { where = w; void ch.track({ email: me, where }); } },
    close: () => { void sb().removeChannel(ch); },
  };
}
