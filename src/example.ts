// 2026 익명 예시 (이름을 '학생01' 형식으로 바꾼 사본). fixtures/inputs 를 그대로 쓴다.
const cfgFiles = import.meta.glob("../fixtures/inputs/config/*.csv", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const bankFiles = import.meta.glob("../fixtures/inputs/bank/*.csv", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
import assignmentsCsv from "../fixtures/inputs/assignments.csv?raw";
import answerKeyCsv from "../fixtures/inputs/answer_key.csv?raw";

const base = (p: string) => p.split("/").pop()!;
export const EXAMPLE = {
  config: Object.fromEntries(Object.entries(cfgFiles).map(([p, t]) => [base(p), t])),
  bank: Object.entries(bankFiles).map(([p, t]) => ({ name: base(p), text: t })),
  assignments: assignmentsCsv,
  answerKey: answerKeyCsv,
};
