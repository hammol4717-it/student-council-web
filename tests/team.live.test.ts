// 실제 서버(Supabase)로 하는 동시 수정 시험. 평소에는 건너뛴다. 하려면: TEAM=1 npx vitest run tests/team.live.test.ts
// 체험 계정 두 개(국장·부원)가 '2026 예시 (체험용)' 공간에서 같은 시험용 줄을 동시에 고친다. 끝나면 그 줄을 지운다.
import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";

const env = Object.fromEntries((() => { try { return readFileSync(".env.local", "utf8"); } catch { return ""; } })()
  .split(/\r?\n/).filter((l) => l.includes("=")).map((l) => [l.slice(0, l.indexOf("=")), l.slice(l.indexOf("=") + 1)]));
const URL = process.env.VITE_SUPABASE_URL ?? env.VITE_SUPABASE_URL, KEY = process.env.VITE_SUPABASE_ANON_KEY ?? env.VITE_SUPABASE_ANON_KEY;
const PW = "council2026!";

describe.skipIf(!process.env.TEAM || !URL)("동시 수정 (실서버)", () => {
  it("먼저 저장한 사람 값이 남고, 나중 사람은 충돌로 돌려받는다. 부원이 아닌 계정은 못 쓴다", async () => {
    const mk = async (email: string) => {
      const c = createClient(URL!, KEY!, { auth: { persistSession: false } });
      const { error } = await c.auth.signInWithPassword({ email, password: PW });
      if (error) throw error;
      return c;
    };
    const head = await mk("demo.professor@scf-demo.dev"), member = await mk("demo.member@scf-demo.dev");
    const ws = (await member.from("workspaces").select("id, name").eq("name", "2026 예시 (체험용)").single()).data!.id as string;
    const key = `시험|동시 수정|${Date.now()}|1`;
    const data = (행사: string) => ({ 통장: "시험", 거래일시: "동시 수정", 거래금액: "0", 순번: "1", 행사, 항목: "", 처리: "일반", 상계그룹: "", 확인완료: "", 비고: "", 설명: "" });
    const save = (c: typeof head, 행사: string | null, expected: number | null) =>
      c.rpc("save_assignments", { p_ws: ws, p_rows: [{ key, data: 행사 === null ? null : data(행사), expected }] }).then((r) => { if (r.error) throw r.error; return r.data as { conflicts: string[]; versions: Record<string, number> }; });
    try {
      // 1) 국장이 새 줄을 만든다 → 버전 1
      expect((await save(head, "OT", null)).versions[key]).toBe(1);
      // 2) 부원은 그 줄이 있는 줄 모르고 새 줄로 만들려 함 → 충돌
      expect((await save(member, "단합대회", null)).conflicts).toEqual([key]);
      // 3) 두 사람 모두 버전 1을 보고 고침: 먼저 보낸 부원만 저장(버전 2), 국장은 충돌
      const [m, h] = [await save(member, "새터", 1), await save(head, "과잠", 1)];
      expect(m.versions[key]).toBe(2);
      expect(h.conflicts).toEqual([key]);
      const now = await head.from("assignments").select("data, version, updated_by").eq("workspace_id", ws).eq("key", key).single();
      expect(now.data!.data.행사).toBe("새터");
      expect(now.data!.updated_by).toBe("demo.member@scf-demo.dev");
      // 4) 수정 기록에 두 번의 저장이 남는다
      const log = await head.from("audit_log").select("by, after").eq("workspace_id", ws).eq("key", key).order("at");
      expect(log.data!.map((l) => l.by)).toEqual(["demo.professor@scf-demo.dev", "demo.member@scf-demo.dev"]);
      // 5) 초대받지 않은 계정은 같은 공간에 못 쓴다
      const out = createClient(URL!, KEY!, { auth: { persistSession: false } });
      await out.auth.signInWithPassword({ email: "outsider.test@scf-demo.dev", password: "outsider-2026!" });
      const bad = await out.rpc("save_assignments", { p_ws: ws, p_rows: [{ key, data: data("x"), expected: 2 }] });
      expect(bad.error?.message).toMatch(/권한/);
    } finally {
      await Promise.resolve(save(head, null, 2)).catch(() => Promise.resolve(save(head, null, 1)).catch(() => undefined));   // 시험 줄 지우기
    }
  }, 60_000);
  it("영수증 공유: 부원이 올린 읽은 결과·사진을 국장이 바로 받고, 외부인은 못 본다", async () => {
    const mk = async (email: string, password = PW) => {
      const c = createClient(URL!, KEY!, { auth: { persistSession: false } });
      const { error } = await c.auth.signInWithPassword({ email, password });
      if (error) throw error;
      return c;
    };
    const head = await mk("demo.professor@scf-demo.dev"), member = await mk("demo.member@scf-demo.dev");
    const out = await mk("outsider.test@scf-demo.dev", "outsider-2026!");
    const ws = (await member.from("workspaces").select("id").eq("name", "2026 예시 (체험용)").single()).data!.id as string;
    const key = `시험/영수증-${Date.now()}.jpg`, path = `${ws}/test-${Date.now()}.jpg`;
    // 국장 쪽은 실시간으로 기다린다
    let res!: (k: string) => void;
    const got = new Promise<string>((r) => { res = r; });
    await new Promise<void>((ready) => {
      head.channel(`rc-test-${Date.now()}`).on("postgres_changes", { event: "*", schema: "public", table: "receipts", filter: `workspace_id=eq.${ws}` },
        (p) => { if ((p.new as { key?: string }).key === key) res(key); }).subscribe((s) => { if (s === "SUBSCRIBED") ready(); });
    });
    await new Promise((r) => setTimeout(r, 1000));
    try {
      const up = await member.storage.from("receipts").upload(path, new Blob([new Uint8Array([0xff, 0xd8, 0xff, 0xd9])]), { contentType: "image/jpeg" });
      expect(up.error).toBeNull();
      const ins = await member.from("receipts").upsert({ workspace_id: ws, key, data: { 사진: key, 금액: 12000 }, photo: path, updated_by: "demo.member@scf-demo.dev" });
      expect(ins.error).toBeNull();
      expect(await Promise.race([got, new Promise((r) => setTimeout(() => r("시간 초과"), 10_000))])).toBe(key);   // 실시간으로 도착
      const row = await head.from("receipts").select("data, photo").eq("workspace_id", ws).eq("key", key).single();
      expect(row.data!.data.금액).toBe(12000);
      const url = await head.storage.from("receipts").createSignedUrl(path, 60);
      expect(url.error).toBeNull();
      expect((await fetch(url.data!.signedUrl)).status).toBe(200);               // 국장이 사진을 받는다
      expect((await out.from("receipts").select("key").eq("workspace_id", ws)).data).toEqual([]);     // 외부인: 줄이 안 보임
      expect((await out.storage.from("receipts").createSignedUrl(path, 60)).error).not.toBeNull();  // 외부인: 사진 못 받음
      expect((await out.from("receipts").insert({ workspace_id: ws, key: key + "x", data: {} })).error).not.toBeNull();
    } finally {
      await member.from("receipts").delete().eq("workspace_id", ws).eq("key", key);
      await member.storage.from("receipts").remove([path]);
      await head.removeAllChannels();
    }
  }, 60_000);
});
