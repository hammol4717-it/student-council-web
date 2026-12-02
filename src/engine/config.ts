// 기준표 — R 01_config.R (load_config, cfg_value) 와 04_assign.R 의 처리 값 말 바꾸기.
import { readTable } from "./csv";

export type Row = Record<string, string>;
export interface Config {
  accounts: Row[];
  settings: Row[];
  units: Row[];
  codes: Row[];
  rules: Row[];
  anon_exclude: Row[];
  anon_replace: Row[];
  items_standard: Row[];
}
export const CONFIG_FILES = ["accounts", "settings", "units", "codes", "rules", "anon_exclude", "anon_replace", "items_standard"] as const;

/** 내부 값: 일반 / 상계 / 제외 / 가승인. 화면 글자(보통, 잘못 결제 후 환불, 결산에서 빼기)와 예전 글자도 받는다. */
export const ACTION_LABEL: Record<string, string> = { 일반: "보통", 상계: "잘못 결제 후 환불", 제외: "결산에서 빼기" };
export function normalizeAction(v: string): string {
  v = (v ?? "").trim();
  for (const [k, lab] of Object.entries(ACTION_LABEL)) if (v === lab) return k;
  if (["오결제·반환", "오결제", "오결제반환", "오결제·환불", "반환", "환불", "잘못 결제", "잘못 결제 환불"].includes(v)) return "상계";
  if (["0원 등 무의미 거래", "무의미", "0원", "0원 거래", "빼기"].includes(v)) return "제외";
  return v;
}
export const actionLabel = (v: string) => ACTION_LABEL[v] ?? v;

/** 파일 이름 → CSV 글자 (accounts.csv …). items_standard 는 없어도 된다. */
export function loadConfig(files: Record<string, string>): Config {
  const cfg = {} as Config;
  for (const nm of CONFIG_FILES) {
    const text = files[`${nm}.csv`] ?? files[nm];
    if (text === undefined) {
      if (nm === "items_standard") {
        cfg[nm] = [];
        continue;
      }
      throw new Error(`기준표 파일이 없습니다: config/${nm}.csv`);
    }
    cfg[nm] = readTable(text);
  }
  cfg.rules = cfg.rules.map((r) => ({ ...r, 처리: normalizeAction(r.처리) }));
  return cfg;
}

export function cfgValue(cfg: Config, key: string, dflt = ""): string {
  const r = cfg.settings.find((s) => s.키 === key);
  return r ? r.값 : dflt;
}
