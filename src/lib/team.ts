// 팀 공간 (여러 재무부원이 함께): Supabase 의 공간·부원·정리 기록·수정 기록. 표와 권한은 supabase/schema.sql.
// 계산은 여전히 브라우저가 하고, 서버에는 입력(통장 파일·기준표)과 사람이 정한 내용만 둔다.
import type { RealtimeChannel } from "@supabase/supabase-js";
import { supabase } from "./supabase";
import type { Assignment } from "../engine/assign";
import type { Receipt } from "../engine/receipts";
import { rowKey } from "./teamSync";
export { rowKey };
import type { Dataset } from "../state/store";

export interface Workspace { id: string; name: string; created_at: string; role?: string }
export interface Member { email: string; role: string }
export interface AuditRow { id: number; key: string; before: Assignment | null; after: Assignment | null; by: string; at: string }
export interface Row { key: string; data: Assignment; version: number; updated_by: string | null; updated_at: string }

const sb = () => { if (!supabase) throw new Error("서버가 연결되지 않았습니다."); return supabase; };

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

/** 학기 설정·통장 파일 바꾸기 (국장만, RLS 가 지킴) */
export async function updateDataset(ws: string, ds: Dataset) {
  const { data, error } = await sb().from("workspaces").update({ dataset: ds }).eq("id", ws).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("학기 설정은 국장만 바꿀 수 있습니다.");
}

// ---- 영수증 공유: 읽은 결과는 receipts 표, 사진은 비공개 저장소 'receipts/<공간 id>/…' ----
export interface ReceiptRow { key: string; data: Receipt; photo: string | null }
export const receiptKey = (r: Receipt) => `${r.행사}/${r.사진}`;
export async function listReceipts(ws: string): Promise<ReceiptRow[]> {
  const { data, error } = await sb().from("receipts").select("key, data, photo").eq("workspace_id", ws);
  if (error) throw error;
  return data as ReceiptRow[];
}
export async function upsertReceipts(ws: string, rows: ReceiptRow[]) {
  if (!rows.length) return;
  const me = await myEmail();
  const { error } = await sb().from("receipts").upsert(rows.map((r) => ({ workspace_id: ws, key: r.key, data: r.data, photo: r.photo, updated_by: me, updated_at: new Date().toISOString() })));
  if (error) throw error;
}
export async function deleteReceipts(ws: string, keys: string[], photos: string[]) {
  if (!keys.length) return;
  const { error } = await sb().from("receipts").delete().eq("workspace_id", ws).in("key", keys);
  if (error) throw error;
  if (photos.length) await sb().storage.from("receipts").remove(photos);
}
/** 공간 지우기 (국장만). 영수증 사진을 먼저 지우고, 공간을 지우면 정리 기록·부원·수정 기록·영수증 줄은 함께 지워진다 */
export async function deleteWorkspace(ws: string) {
  const rc = await listReceipts(ws).catch(() => [] as ReceiptRow[]);
  const photos = rc.map((r) => r.photo).filter((p): p is string => !!p);
  if (photos.length) await sb().storage.from("receipts").remove(photos);
  const { data, error } = await sb().from("workspaces").delete().eq("id", ws).select("id");
  if (error) throw error;
  if (!data?.length) throw new Error("공간은 국장만 지울 수 있습니다.");
}
/** 사진 올리기 (긴 변 1600px JPEG 로 줄여서). 결과: 저장소 경로 */
export async function uploadPhoto(ws: string, blob: Blob): Promise<string> {
  let body: Blob = blob;
  try {
    const bmp = await createImageBitmap(blob, { imageOrientation: "from-image" });
    const k = Math.min(1, 1600 / Math.max(bmp.width, bmp.height));
    const cv = new OffscreenCanvas(Math.round(bmp.width * k), Math.round(bmp.height * k));
    cv.getContext("2d")!.drawImage(bmp, 0, 0, cv.width, cv.height);
    body = await cv.convertToBlob({ type: "image/jpeg", quality: 0.85 });
  } catch { /* 줄이지 못하면 원본 */ }
  const path = `${ws}/${crypto.randomUUID()}.jpg`;
  const { error } = await sb().storage.from("receipts").upload(path, body, { contentType: "image/jpeg" });
  if (error) throw error;
  return path;
}
/** 사진 보기용 임시 주소 (1시간) */
export async function photoUrls(paths: string[]): Promise<Record<string, string>> {
  if (!paths.length) return {};
  const { data, error } = await sb().storage.from("receipts").createSignedUrls(paths, 3600);
  if (error) throw error;
  return Object.fromEntries((data ?? []).filter((x) => x.signedUrl && x.path).map((x) => [x.path as string, x.signedUrl as string]));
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
export interface Listeners {
  onRow: (r: Row | { key: string; deleted: true }) => void;
  onPeople: (p: { email: string; where: string }[]) => void;
  onReceipt?: (r: ReceiptRow | { key: string; deleted: true }) => void;
  onDataset?: (ds: Dataset) => void;
}
export function subscribe(ws: string, me: string, l: Listeners): {
  channel: RealtimeChannel; where: (w: string) => void; close: () => void;
} {
  const ch = sb().channel(`ws-${ws}`, { config: { presence: { key: me } } });
  ch.on("postgres_changes", { event: "*", schema: "public", table: "assignments", filter: `workspace_id=eq.${ws}` }, (p) => {
    if (p.eventType === "DELETE") l.onRow({ key: (p.old as { key: string }).key, deleted: true });
    else l.onRow(p.new as Row);
  });
  ch.on("postgres_changes", { event: "*", schema: "public", table: "receipts", filter: `workspace_id=eq.${ws}` }, (p) => {
    if (p.eventType === "DELETE") l.onReceipt?.({ key: (p.old as { key: string }).key, deleted: true });
    else l.onReceipt?.(p.new as ReceiptRow);
  });
  ch.on("postgres_changes", { event: "UPDATE", schema: "public", table: "workspaces", filter: `id=eq.${ws}` }, (p) => {
    l.onDataset?.((p.new as { dataset: Dataset }).dataset);
  });
  ch.on("presence", { event: "sync" }, () => {
    const st = ch.presenceState<{ email: string; where: string }>();
    l.onPeople(Object.values(st).flat().map((x) => ({ email: x.email, where: x.where })).filter((x) => x.email !== me));
  });
  let where = "";
  ch.subscribe((s) => { if (s === "SUBSCRIBED") void ch.track({ email: me, where }); });
  return {
    channel: ch,
    where: (w) => { if (w !== where) { where = w; void ch.track({ email: me, where }); } },
    close: () => { void sb().removeChannel(ch); },
  };
}
