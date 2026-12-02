// 테스트용: R 이 뽑은 기준 파일(fixtures/golden) 읽기. 기준 파일은 tools/export_golden.R 이 만든다.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
export const GOLDEN = join(ROOT, "fixtures", "golden");
export const INPUTS = join(ROOT, "fixtures", "inputs");

export function golden<T = unknown>(name: string): T {
  return JSON.parse(readFileSync(join(GOLDEN, `${name}.json`), "utf8")) as T;
}

export interface GoldenTx {
  account: string;
  file: string;
  file_row: number;
  dt_str: string;
  datetime: string;
  type: string;
  amount: number;
  balance: number;
  category: string;
  desc: string;
  memo: string;
  seq: number;
  tx_key: string;
}
