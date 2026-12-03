// 팀 공간 동시 수정 규칙 (서버 없이). 실제 서버로 하는 시험은 tests/team.live.test.ts (TEAM=1)
import { describe, expect, it } from "vitest";
import type { Assignment } from "../src/engine/assign";
import { applyRemote, applySaveResult, diffRows, rowKey } from "../src/lib/teamSync";

const row = (dt: string, 행사: string, 비고 = ""): Assignment => ({ 통장: "비학생회비", 거래일시: dt, 거래금액: "-10000", 순번: "1", 행사, 항목: "식비", 처리: "일반", 상계그룹: "", 확인완료: "", 비고, 설명: "" });
const A = row("2026.03.05 10:00:00", "개강총회"), B = row("2026.03.05 11:00:00", "개강총회");

describe("바뀐 줄만 보낸다", () => {
  it("새 줄은 expected=null, 고친 줄은 내가 본 버전, 지운 줄은 data=null", () => {
    const v = new Map([[rowKey(A), 3]]);
    const A2 = { ...A, 비고: "피자" };
    expect(diffRows([A], [A2, B], v)).toEqual([
      { key: rowKey(A), data: A2, expected: 3 },
      { key: rowKey(B), data: B, expected: null },
    ]);
    expect(diffRows([A, B], [B], v)).toEqual([{ key: rowKey(A), data: null, expected: 3 }]);
    expect(diffRows([A], [{ ...A }], v)).toEqual([]);                 // 값이 같으면 보내지 않음
  });
});

describe("저장 결과 반영", () => {
  it("저장된 줄은 새 버전, 충돌한 줄은 다른 부원 값으로 바뀐다", () => {
    const v = new Map([[rowKey(A), 1]]);
    const mine = [{ ...A, 행사: "단합대회" }, B];
    const theirs = { ...A, 행사: "OT" };
    const out = applySaveResult(mine, v, { [rowKey(B)]: 1 }, [rowKey(A)], [{ key: rowKey(A), data: theirs, version: 2 }]);
    expect(out.find((x) => rowKey(x) === rowKey(A))!.행사).toBe("OT");
    expect(v.get(rowKey(A))).toBe(2);
    expect(v.get(rowKey(B))).toBe(1);
  });
  it("충돌했는데 서버에서 지워졌으면 내 화면에서도 지운다", () => {
    const v = new Map([[rowKey(A), 1]]);
    const out = applySaveResult([A], v, {}, [rowKey(A)], []);
    expect(out).toEqual([]);
    expect(v.has(rowKey(A))).toBe(false);
  });
});

describe("다른 부원의 변경 받기", () => {
  it("내 버전보다 새 것만 반영하고, 내가 저장한 것이 돌아온 것은 무시한다", () => {
    const v = new Map([[rowKey(A), 2]]);
    expect(applyRemote([A], v, { key: rowKey(A), data: { ...A, 행사: "OT" }, version: 2 })).toBeNull();
    const out = applyRemote([A], v, { key: rowKey(A), data: { ...A, 행사: "OT" }, version: 3 })!;
    expect(out[0].행사).toBe("OT");
    expect(v.get(rowKey(A))).toBe(3);
    expect(applyRemote(out, v, { key: rowKey(A), deleted: true })).toEqual([]);
  });
});
