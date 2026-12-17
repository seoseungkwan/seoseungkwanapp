# 설계: 청구 점검 결과를 편하게

> 기능 ID: `claim-easy`

## 안 보는 규칙
- 표 `sam_check_settings`(의원마다 한 줄, RLS 있음)에 칸 `hidden_rules jsonb not null default '[]'` 하나를 더한다. 칸 권한(insert · update)만 더 준다. 옛 사이트는 이 칸을 읽지도 쓰지도 않으므로 SQL을 먼저 넣어도 된다
- `lib/storage/claimRuleHide.ts`: 읽기 · 저장. `updated_at`이 같을 때만 고치고 아니면 다시 읽어 세 번까지(samSettings와 같은 방식). 저장은 '목록 → 목록' 함수를 받아 최신 목록 위에 적용한다
- `components/claim/useRuleHide.ts`: 화면 값 먼저, 저장은 차례대로. 실패하면 화면 값만 남기고 알린다
- 브라우저 저장소(localStorage)는 쓰지 않는다(AC-013.7 울타리)

## 필요 상병
- `dxNeed.name`(처방 이름)과 `ClaimView.rxNames`(처방 코드 → 이름)를 Worker가 더 싣는다. 둘 다 처방 사전 글이고 환자 값이 아니다
- `lib/precheck/ownDx.ts`: `addDx`(짝 + 처방들 + 상병 하나), `restoreRules`(누르기 전 그 처방 짝으로). 더한 규칙은 `{ code, dx, mode: 'ok', plus: true }`로 저장한다(plus = 청구 점검도 본다, plus가 없는 ok 짝 = SAM점검만 본다. 표 칸 · SAM점검의 점검은 그대로다). 등급은 저장하지 않는다(`OwnRule.grade`가 null): 같은 처방도 기본 등급이 진료마다 달라, 누른 줄의 등급을 적어 두면 다른 환자의 경고가 바뀐다(다시 검토에서 찾음). 기본 기준의 상병을 목록으로 베껴 저장하지 않는다: 화면에 보이는 상병은 예시라 통과 기준보다 좁다(검토에서 찾음). 저장 길은 지금의 `saveSamSettings` 그대로다
- 상병 이름은 `lib/precheck/sam/dxNames.ts`가 `dxNeeds.json`의 이름 표를 칸을 열 때 늦게 불러온다. 못 부르면 코드만 쓴다

## 검증
- 화면: `ResultStep.test.tsx` · `ClaimScreen.test.tsx`, 계산: `ownDx.test.ts`, 저장: `claimRuleHide.test.ts`, DB: `supabase/claimRuleHide.rls.test.ts`
