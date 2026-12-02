// 테스트용: fixtures/inputs 의 2026 익명 예시를 엔진으로 읽는다
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { INPUTS } from "./golden";
import { decodeKr, readRaw } from "../src/engine/csv";
import { loadConfig } from "../src/engine/config";
import { readBankFiles } from "../src/engine/read";
import { loadAssignments } from "../src/engine/assign";

const text = (p: string) => decodeKr(new Uint8Array(readFileSync(p)));

export function loadExample() {
  const cdir = join(INPUTS, "config");
  const cfg = loadConfig(Object.fromEntries(readdirSync(cdir).map((f) => [f, text(join(cdir, f))])));
  const bdir = join(INPUTS, "bank");
  const bank = readBankFiles(readdirSync(bdir).map((f) => ({ name: f, raw: readRaw(text(join(bdir, f))) })), cfg);
  const asg = loadAssignments(text(join(INPUTS, "assignments.csv")));
  const answerKey = text(join(INPUTS, "answer_key.csv"));
  return { cfg, bank, asg, answerKey };
}
