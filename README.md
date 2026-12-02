# 학생회 재무 결산 웹 (시연판)

카카오뱅크 거래내역을 올리면 거래마다 어느 행사 돈인지 정하고, 학교 양식(별지 제2호)의 **한글 결산안(.hwpx)** 을 받는 웹입니다.
R·Shiny 버전(`../student-council-finance`, 통계프로그래밍 과제)의 계산을 TypeScript 로 옮겼고, **R 버전이 정답 기준**입니다.
시연판은 서버 없이 브라우저 안에서만 계산하고 저장합니다(파일이 서버로 가지 않음). 로그인·공유 DB 는 다음 단계입니다.

## 화면

① 통장 내역 올리기 → ② 거래 정리(1 묶음 확인 → 2 한 건씩) → ③ 제출 전 확인 → ④ 결산안 받기. 화면 그림은 `docs/screens/`.

- 2026 익명 예시로 '처음부터 정리해 보기' / '정리가 끝난 결과 보기' / 내 CSV 올리기
- 묶음 안에서 나머지와 다른 줄(◆), 체크한 줄만 정하기, 추천 행사(같은 상대·바로 앞뒤에 정한 거래), 앞뒤 3일 거래, 되돌리기(30번)
- 결산안 미리 보기·코드별 비고 고치기·한글 결산안 9부 zip·정리 기록 CSV(R 버전에서 그대로 읽힘)

## R 과 같은지 (자동 테스트 38개, `npm test`)

| 비교 | 결과 |
|---|---|
| 통장 읽기 432건 (모든 열·순서·거래 키) | R 과 같음 |
| 분류 432건 × 22열 (정리 기록 있음 / 새 학기) | R 과 같음 |
| 결산단위 9개: 합계·코드별 줄·세부 결산내역·잔액 대사·경고·짝 | R 과 같음 |
| 2026 실제 결산안 정답 대조 55칸 | PASS 55 · FAIL 0 |
| 묶음 27개(다른 줄 포함)·추천 행사·앞뒤 거래 | R 과 같음 |
| 한글 결산안 9부 본문(section0.xml) | R 이 만든 것과 한 글자도 다르지 않음 |
| 처음부터 끝까지 (화면 순서로 2026 예시 정리) | 결정 78번, 정리 기록 407건 실제와 같음 (R test-17 과 같음) |

## 명령

| 명령 | 하는 일 |
|---|---|
| `npm run dev` | 개발 서버 (http://localhost:5173) |
| `npm test` | 테스트 (R 기준 파일과 비교) |
| `npm run build` | 타입 검사 + 배포용 파일(`dist/`) |
| `Rscript tools/export_golden.R` | R 프로젝트에서 기준 파일을 다시 뽑기 (R 코드가 바뀌었을 때) |
| `Rscript tools/check_names.R` | 실명·학번 검사 (GitHub 에 올리기 전) |

`main` 에 올리면 `.github/workflows/deploy.yml` 이 테스트를 돌리고 통과하면 GitHub Pages 에 배포합니다.

## 폴더

```
src/engine/   계산 (R 에서 옮김): csv·config·read·assign·classify·settle·remarks·verify·bundles·flow·hwpx
src/pages/    화면: Upload(①) Flow(②) Check(③) Download(④) Guide(사용법) Login(서버 연결 후)
src/state/    정리 기록·되돌리기·브라우저 저장
tests/        Vitest. fixtures/golden(R 결과)과 비교
fixtures/     inputs = 2026 익명 예시 입력, golden = R 결과 (tools/export_golden.R 이 만듦)
tools/        R 로 도는 도우미 (기준 파일 뽑기, 실명 검사)
```

## 다음 단계 (설계 문서 「학생회 재무 결산 웹 — 설계 문서」)

로그인(이메일·구글) + Supabase DB 로 여러 재무부원이 함께 정리, 영수증 사진 읽기, 학기 설정 편집, xlsx 그대로 올리기.

## 지키는 것

- 실명이 든 거래내역은 저장소에 넣지 않습니다. 시험은 이름을 '학생01'로 바꾼 2026 예시로만 합니다.
- Supabase 주소·키는 `.env.local` 에만 둡니다(`.env.example` 참고).
- 계산 결과가 R 과 다르면 웹 쪽을 고칩니다.
