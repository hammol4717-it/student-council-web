// 팀 공간 동기화의 판단 부분 (서버와 화면 없이 시험할 수 있게 따로 둔다).
// 규칙: 정리 기록 한 줄마다 버전 번호가 있다. 내가 고칠 때 '내가 본 버전'을 같이 보내고,
// 서버의 버전이 그사이 올라갔으면(다른 부원이 먼저 고침) 내 값은 저장되지 않고 그 사람 값이 남는다.
import { assignKey, CODE_NOTE_ACC, isCodeNote, type Assignment } from "../engine/assign";

export const rowKey = (a: Assignment) => (isCodeNote(a) ? `${CODE_NOTE_ACC}|${a.거래일시}|${a.순번}` : assignKey(a));
export interface Change { key: string; data: Assignment | null; expected: number | null }
export interface ServerRow { key: string; data: Assignment; version: number }

/** 앞뒤 정리 기록을 비교해 서버로 보낼 줄 (바뀐 줄·새 줄·지운 줄). expected = 내가 본 버전 */
export function diffRows(prev: Assignment[], next: Assignment[], versions: Map<string, number>): Change[] {
  const pm = new Map(prev.map((a) => [rowKey(a), a])), nm = new Map(next.map((a) => [rowKey(a), a]));
  const out: Change[] = [];
  for (const [k, a] of nm) if (JSON.stringify(pm.get(k)) !== JSON.stringify(a)) out.push({ key: k, data: a, expected: versions.get(k) ?? null });
  for (const k of pm.keys()) if (!nm.has(k)) out.push({ key: k, data: null, expected: versions.get(k) ?? null });
  return out;
}

/** 저장 결과 반영: 저장된 줄은 새 버전, 충돌한 줄은 서버 값(다른 부원 값)으로 바꾼다 */
export function applySaveResult(cur: Assignment[], versions: Map<string, number>, saved: Record<string, number>,
  conflicts: string[], fresh: ServerRow[]): Assignment[] {
  for (const [k, v] of Object.entries(saved)) { if (v === 0) versions.delete(k); else versions.set(k, v); }
  if (!conflicts.length) return cur;
  const fm = new Map(fresh.map((r) => [r.key, r]));
  for (const k of conflicts) { const r = fm.get(k); if (r) versions.set(k, r.version); else versions.delete(k); }
  return [...cur.filter((a) => !conflicts.includes(rowKey(a))), ...fresh.filter((r) => conflicts.includes(r.key)).map((r) => r.data)];
}

/** 다른 부원의 변경이 왔을 때: 내가 가진 버전보다 새 것만 반영 (내가 저장한 것이 돌아온 것은 무시) */
export function applyRemote(cur: Assignment[], versions: Map<string, number>, r: ServerRow | { key: string; deleted: true }): Assignment[] | null {
  if ("deleted" in r) {
    if (!versions.has(r.key)) return null;
    versions.delete(r.key);
    return cur.filter((a) => rowKey(a) !== r.key);
  }
  if ((versions.get(r.key) ?? 0) >= r.version) return null;
  versions.set(r.key, r.version);
  return [...cur.filter((a) => rowKey(a) !== r.key), r.data];
}
