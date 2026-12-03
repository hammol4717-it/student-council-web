import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { loadExample } from "./load";
import { decodeKr } from "../src/engine/csv";
import { loadConfig } from "../src/engine/config";
import { addEvent, configToFiles, setAccountLast4, setTitleYear, validateConfig } from "../src/engine/configEdit";
import { classify } from "../src/engine/classify";
import { findBundles } from "../src/engine/bundles";
import { workload } from "../src/engine/flow";
import { readBankFiles } from "../src/engine/read";
import { readRaw } from "../src/engine/csv";
import { INPUTS } from "./golden";

const ex = loadExample();
const dir = join(__dirname, "..", "fixtures", "presets", "2027");
const cfg27 = loadConfig(Object.fromEntries(readdirSync(dir).map((f) => [f, decodeKr(new Uint8Array(readFileSync(join(dir, f))))])));

describe("학기 설정 (R validate_config·add_event_cfg)", () => {
  it("2026 예시·2027 새 학기 기준표 모두 문제 없음", () => {
    expect(validateConfig(ex.cfg)).toEqual([]);
    expect(validateConfig(cfg27)).toEqual([]);
  });
  it("CSV 로 저장했다 다시 읽어도 같은 기준표 (R config 와 같은 파일)", () => {
    const back = loadConfig(configToFiles(ex.cfg));
    expect(back).toEqual(ex.cfg);
  });
  it("잘못된 값은 문장으로 알린다", () => {
    const bad = { ...ex.cfg, accounts: ex.cfg.accounts.map((a, i) => (i === 0 ? { ...a, 계좌끝4자리: "12a4" } : a)),
      units: [...ex.cfg.units, { ...ex.cfg.units[1], 문서제목: "2026.03.05 행사" }] };
    const p = validateConfig(bad);
    expect(p.some((x) => x.includes("계좌 끝 4자리"))).toBe(true);
    expect(p.some((x) => x.includes("이름이 겹칩니다"))).toBe(true);
    expect(p.some((x) => x.includes("날짜가 들어 있습니다"))).toBe(true);
  });
  it("새 행사: 결산안 목록 한 줄 + 표준 항목 코드, 검사 통과", () => {
    const c = addEvent(cfg27, "성년의 날", "비학생회비");
    expect(c.units.at(-1)).toMatchObject({ 결산단위: "성년의 날", 통장: "비학생회비", 유형: "행사", 순서: "6", 코드체계: "성년의 날" });
    expect(c.codes.filter((x) => x.코드체계 === "성년의 날").map((x) => x.항목)).toEqual(expect.arrayContaining(["참가비", "식비", "교통비"]));
    expect(validateConfig(c)).toEqual([]);
  });
  it("제목 연도 바꾸기, 바뀐 계좌 끝자리 등록 → 그 파일을 다시 읽음", () => {
    expect(setTitleYear(cfg27, "2027").units.every((u) => !u.문서제목.includes("2026년"))).toBe(true);
    const files = readdirSync(join(INPUTS, "bank")).map((f) => ({ name: f, raw: readRaw(decodeKr(new Uint8Array(readFileSync(join(INPUTS, "bank", f))))) }));
    const moved = setAccountLast4(ex.cfg, "학생회비", "7777");
    const r = readBankFiles(files, moved);
    expect(r.failed.map((f) => f.last4)).toEqual([ex.cfg.accounts.find((a) => a.통장 === "학생회비")!.계좌끝4자리]);
    const none = readBankFiles(files, setAccountLast4(moved, "비학생회비", "8888"));
    expect(none.tx).toEqual([]);
    expect(none.failed.length).toBe(2);
  });
});

describe("작업량 (손으로 할 일 vs 자동)", () => {
  it("2026 비학생회비 408건 = 규칙 14 + 묶음 354 + 한 건씩 40", () => {
    const { cls } = classify(ex.bank.tx, [], ex.cfg);
    const w = workload(cls, findBundles(cls, ex.cfg));
    const e = w.find((x) => x.통장 === "비학생회비")!;
    expect([e.전체, e.규칙, e.묶음, e.한건씩]).toEqual([408, 14, 354, 40]);
    const s = w.find((x) => x.통장 === "학생회비")!;
    expect(s.전체).toBe(24);
  });
});
