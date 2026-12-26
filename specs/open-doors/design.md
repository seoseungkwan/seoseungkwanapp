# 설계: 가입 안 한 사람에게 새는 문 막기

## 1. 훑는 시험 `supabase/doors.rls.test.ts`
- 다른 권한 시험과 같은 방법(PGlite = 진짜 Postgres, 실제 Supabase에는 붙지 않음)으로 지금 있는 모든 migration을 차례로 넣는다. 표 · 함수 · 바구니 이름을 적지 않고 카탈로그(`pg_class` · `pg_proc` · `storage.buckets`)에서 읽으므로 새로 생긴 것도 저절로 든다.
- 사람 일곱: 로그인 안 함 · 신청 안 함 · 기다림 · 거절 · 다른 의원 원장 · 다른 의원 데스크 · A 의원 원장(시험이 헛돌지 않는지 보는 짝: 원장은 의원 번호가 든 표 대부분을 볼 수 있어야 한다).
- 줄 넣기: 시험 DB에서만 검사 제약과 not null을 풀고 트리거를 멈춘 채 칸 종류마다 정해 둔 값으로 한 줄씩 넣는다. 의원 번호 칸은 A 의원, 사람 칸은 A 의원 원장, 나머지 uuid는 같은 값이라 부모-자식 표가 서로 이어진다. 참거짓 칸은 `true`다(공개 · 보임 표시가 켜져 있을 때가 더 잘 샌다). A 의원 줄에는 글 표시(`zz-home`)와 정해 둔 금액을 넣어, 남이 받은 답에 그것이 있으면 샌 것으로 본다.
- 열어 두는 목록은 시험 파일 맨 위에 까닭과 함께 적는다: 로그인 안 한 사람이 읽는 표 1, 승인 안 된 사람이 읽는 공용 표 2, 승인된 원장 · 데스크가 읽는 공용 표, 로그인 안 한 사람이 부르는 함수(올리기 열쇠).

## 2. 틈 막기 SQL `supabase/migrations/20261227060000_open_doors.sql`
- `ai_reports` · `ai_usage`의 원장 읽기 정책에 `status = 'approved'`를 더한다(`drop policy if exists` → `create policy`). 보기(admin-view) 정책은 그대로다. 두 번 넣어도 같다.

## 3. 사이트
- `next.config.ts`: `poweredByHeader: false`, 전체 줄에 `Permissions-Policy: camera=(), microphone=(), geolocation=()`. 앱은 셋 다 쓰지 않는다. 복사하기(clipboard-write)와 카카오 로드뷰가 쓰는 것은 막지 않는다.
- `next` 15.5.28 → 15.5.31(같은 15.5 안의 고침 판). `package.json` · `package-lock.json`만 바뀐다.
- `src/app/doors.test.ts`: `src/app` 폴더의 `page.tsx` · `route.ts`를 모두 찾아 주소로 바꾸고 `decideRoute`로 확인한다. 서버 주소 파일은 글자로 읽어 승인 확인(`currentMe` · `guardAdmin` 꼴)이 있는지 본다.
- 결정은 `docs/ADR.md` ADR-116에 적는다.
