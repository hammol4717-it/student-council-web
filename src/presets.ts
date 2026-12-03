// 기준표 묶음: 2027 새 학기용(항목 이름을 예산안 표현 12개로 통합, R 프로젝트 config/) / 2026 예시용(실제 결산안 이름, 정답 대조용)
import { EXAMPLE } from "./example";
const p27 = import.meta.glob("../fixtures/presets/2027/*.csv", { query: "?raw", import: "default", eager: true }) as Record<string, string>;
const base = (p: string) => p.split("/").pop()!;

export const PRESETS = {
  "2027": { label: "새 학기 기준표 (예산안 표현 12개 항목)", files: Object.fromEntries(Object.entries(p27).map(([p, t]) => [base(p), t])) },
  "2026": { label: "2026 예시 기준표 (실제 결산안 이름)", files: EXAMPLE.config },
} as const;
export type PresetId = keyof typeof PRESETS;
