// 웹 OCR(tesseract.js) 정확도 — 느려서(약 1~3분) 평소에는 건너뛴다. 재려면: OCR=1 npx vitest run tests/ocr.slow.test.ts
// 가상 영수증 30장을 읽어 합계 금액이 정답(receipts_key.csv)과 같은 장 수, 맞추기 결과를 센다.
import { describe, expect, it } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createWorker, PSM } from "tesseract.js";
import { INPUTS } from "./golden";
import { loadExample } from "./load";
import { decodeKr, readTable } from "../src/engine/csv";
import { classify } from "../src/engine/classify";
import { assignKey } from "../src/engine/assign";
import { matchReceipts, parseReceiptText, photoTime, type Receipt } from "../src/engine/receipts";

const RDIR = join(__dirname, "..", "public", "example-receipts");

describe.skipIf(!process.env.OCR)("웹 OCR 정확도 (가상 영수증 30장)", () => {
  it("합계 금액을 27장 이상 맞게 읽고, 맞추기에서 틀린 거래가 없다", async () => {
    const ex = loadExample();
    const key = readTable(decodeKr(new Uint8Array(readFileSync(join(INPUTS, "receipts_key.csv")))));
    const w = await createWorker(["kor", "eng"], 1);
    await w.setParameters({ tessedit_pageseg_mode: PSM.SINGLE_BLOCK, preserve_interword_spaces: "1" });
    const rc: Receipt[] = [];
    for (const ev of readdirSync(RDIR)) for (const f of readdirSync(join(RDIR, ev))) {
      const t = (await w.recognize(readFileSync(join(RDIR, ev, f)))).data.text;
      const p = parseReceiptText(t, 2026);
      rc.push({ 사진: f, 행사: ev, 금액: p.금액, 날짜: p.날짜, 시각: p.시각, 가게: p.가게, 품목: p.품목, 읽기: "", 고침: "", 다른금액: p.다른금액.join(";"), 사진시각: photoTime(f) });
    }
    await w.terminate();
    const truth = new Map(key.map((r) => [`${r.행사} ${r.파일}`, r]));
    const amountOk = rc.filter((r) => String(r.금액) === truth.get(`${r.행사} ${r.사진}`)?.금액).length;
    const keys = new Set(key.map((r) => r.거래키));
    const { cls } = classify(ex.bank.tx, ex.asg.filter((a) => !keys.has(assignKey(a))), ex.cfg);
    const m = matchReceipts(rc, cls, ex.cfg);
    const right = m.filter((r) => r.거래키 && r.거래키 === truth.get(`${r.행사} ${r.사진}`)?.거래키).length;
    const wrong = m.filter((r) => r.거래키 && r.거래키 !== truth.get(`${r.행사} ${r.사진}`)?.거래키).length;
    console.log(`웹 OCR: 합계 금액 ${amountOk}/30 정확, 맞추기 ${right}장 맞음 · 틀림 ${wrong}`);
    expect(amountOk).toBeGreaterThanOrEqual(27);
    expect(wrong).toBe(0);
  }, 600_000);
});
