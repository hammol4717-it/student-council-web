# 학생회 재무 결산 웹

카카오뱅크 거래내역을 올리면 거래마다 어느 행사 돈인지 정하고, 학교 양식(별지 제2호)의 **한글 결산안(.hwpx)** 을 받는 웹입니다.
R·Shiny 버전(`../student-council-finance`, 통계프로그래밍 과제)의 계산을 TypeScript 로 옮겼고, **R 버전이 정답 기준**입니다.
첫 화면은 로그인입니다. 로그인하면 결산 공간(한 학기 = 공간 하나)을 고르고, 초대된 재무부원끼리 Supabase 로 함께 정리합니다. 계산 엔진과 2026 예시 데이터는 로그인한 뒤에 내려받는 코드 묶음(`Workspace`)에만 들어 있습니다.

주소: https://hammol4717-it.github.io/student-council-web/

## 화면

로그인 → 공간 고르기 → **한눈에**(남은 일·다음에 할 일) → 1 통장 내역 → 2 거래 정리(묶음 확인 → 영수증 → 한 건씩) → 3 제출 전 확인 → 4 결산안 받기. 관리: 학기 설정, 부원·기록(초대·수정 기록·공간 지우기), 사용법. 화면 그림은 `docs/screens/` (지금 디자인은 `v2_*`).

- 2026 익명 예시로 '처음부터 정리해 보기' / '정리가 끝난 결과 보기' / 내 통장 파일(xlsx·CSV)로 시작
- 묶음 안에서 나머지와 다른 줄(◆), 체크한 줄만 정하기, 추천 행사(같은 상대·바로 앞뒤에 정한 거래), 앞뒤 3일 거래, 되돌리기(30번)
- 결산안 미리 보기·코드별 비고 고치기·한글 결산안 9부 zip·정리 기록 CSV(R 버전에서 그대로 읽힘)

### R·Shiny 에 없는 것

- **팀 공간**: 로그인한 부원끼리 같은 학기를 함께 정리. 실시간 반영(Realtime), 누가 어느 묶음을 보는지(Presence), 같은 거래를 동시에 고치면 먼저 저장한 값이 남고 알림(버전 확인), 수정 기록, 역할(국장·부원·회장단). 표와 권한은 `supabase/schema.sql` (공간별 행 단위 권한).
- **휴대폰으로 영수증 찍기**: 카메라 → 브라우저 안 OCR(tesseract.js) → R 과 같은 규칙으로 카드 결제에 맞추기. 가상 영수증 30장: 합계 금액 29/30, 맞추기 29·틀림 0 (`OCR=1 npx vitest run tests/ocr.slow.test.ts`).
- **엑셀 그대로 올리기**(카카오뱅크 xlsx), '한 건씩' 단축키(1·2·3 추천 행사, Enter 저장).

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

## 팀 공간 서버 준비 (한 번만)

Supabase 프로젝트 → SQL Editor 에서 `supabase/schema.sql`, `supabase/grants.sql`, `supabase/receipts.sql` 실행 → Authentication 에서 Site URL 등록 → 프로젝트 주소와 공개(publishable) 키를 저장소 Variables `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` 에 넣는다 (내 PC 는 `.env.local`).

## 다음 단계 (설계 문서 「학생회 재무 결산 웹 — 설계 문서」)

초대한 이메일만 가입하게 막기, 결산 확정·잠금과 1년 뒤 자동 삭제.

## 지키는 것

- 실명이 든 거래내역은 저장소에 넣지 않습니다. 시험은 이름을 '학생01'로 바꾼 2026 예시로만 합니다.
- Supabase 주소·키는 `.env.local` 에만 둡니다(`.env.example` 참고).
- 계산 결과가 R 과 다르면 웹 쪽을 고칩니다.
