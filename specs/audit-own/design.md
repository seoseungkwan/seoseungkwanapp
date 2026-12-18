# 설계: 실사 대비에 내가 볼 것 더하기 (audit-own)

## 1. 흐름
화면(`useOwn`)이 `audit_own` 한 줄을 읽는다 → [살펴보기]가 항목을 `AuditOptions.own`에 실어 Worker로 → Worker가 달마다 `claimDays`(처방이 있는 날 모두, 차트 글 없는 날 포함)를 만들고 `ownHits` · 차트 글 없는 날을 찾는다 → 걸린 줄만 메모리에 → 보기를 부를 때 지금 항목 목록을 함께 주어 이름 · 메모는 그때 것을 쓰고 뺀 항목은 버린다. 도우미 명령은 그대로다

## 2. 모양 (`src/types/auditOwn.ts`)
```ts
export type OwnKind = 'code' | 'pair' | 'without' | 'dx' | 'word' | 'many'
export type OwnCode = { code: string; name: string }
/** id가 곧 ruleId다('own-…', '|' 없음). 조건(kind ~ max)을 바꾸면 새 id를 준다 */
export type OwnItem = { id: string; kind: OwnKind; codes: OwnCode[]; more: OwnCode[]; dx: OwnCode[]; words: string[]; max: number; name: string; memo: string }
export type OwnCase = { id: string; group: CaseGroup; title: string; text: string; check: string; where: string }
export type AuditOwn = { items: OwnItem[]; cases: OwnCase[] }
```
- `more` = 함께 청구한 처방(pair) · 없는 처방(without), `dx` = 없는 상병, `words` = 차트에 없는 말, `max` = 한 달에 N번. 그 조건이 쓰지 않는 칸은 빈 값
- 한도: 항목 30 · 사례 50 · 처방 · 상병 칸마다 10 · 말 10(30자) · 이름 60자 · 메모 300자 · 사례 제목 100 / 글 300 / 볼 것 200 / 어디서 100
- `AuditOptions`에 `own: OwnItem[]`, `AuditGroup.kind`에 `'own'` · `'blank'`, `AuditGroup.unseen?: string[]`(own만: 다 읽었는데 이 항목으로는 못 본 달), `AuditAsk`의 view · excel(risk · wrong)에 `own`, 새 물음 `names`(처방 코드 → 이름)

## 3. 찾기 (`src/lib/precheck/audit/days.ts` · `own.ts`) [환자 자료 구역]
- 날 = `month.rxByDay`의 차트번호 · 날짜(고른 날짜 안). 글 = 83 표 '증상' 칸의 원문(`raw.s83`)을 내원번호로 이어 기록날짜와 내원 날짜에 둔다. 점검용 `lines`는 머리말(S) · PE) · Dx: 같은 것)을 떼어 내므로 찾을 말에 쓰지 않는다. 칸이 없으면 글이 없는 날이다
- 글 없는 날의 상병: `history`의 내원번호(v · p · d)로 83D 줄을 잇는다(`shape.ts`의 `readDx`를 내보낸다). 이름은 같은 달 같은 차트번호, 없으면 보기 때 다른 달(`MonthScan.names`)
- 처방 맞추기: 줄의 비트 코드와 처방 목록의 보험코드를 `sam/pairs.ts`의 `codeFits`로. 상병은 배제상병을 빼고 앞자리로
- 차트 글 없는 날(`BLANK_RULE = 'chart-blank'`): 급여 줄이 하나라도 있을 때만
- `names`: 마지막으로 살펴본 달의 처방 목록에서 비트 코드와 보험코드 → 이름. 한 보험코드에 이름이 여럿이면 '첫 이름 외 n개'. 환자 정보가 아니다
- 처방 목록은 지금 쓰는 코드만 온다(도우미 `PrescriptionCatalogSql`): 없어진 비트 코드의 옛 청구는 보험코드로 적은 항목에 안 걸린다

## 4. 저장 (`audit_own`)
- `audit_prep`과 같은 꼴: 병원마다 한 줄, `items` · `cases` jsonb(배열), 합쳐 400,000바이트, RLS 그 병원 원장, 관리자 보는 중 쓰기 없음, 지우기 없음
- 읽고 저장하는 길은 `lib/storage/auditRow.ts`로 뽑아 `auditPrep.ts`와 같이 쓰고, 화면의 낙관적 저장도 `useSaved.ts`로 뽑아 `usePrep`과 같이 쓴다
- `lib/audit/own.ts`의 `cleanOwn`이 읽은 값과 보낼 값에서 아는 칸만 남긴다. 개인정보 모양 글은 비운다. 오류 번호 `E-AUDIT-OWN`

## 5. 화면
- `RiskTab`: 왼쪽 맨 위 `OwnPart`, 고른 항목 위 [고치기][빼기]. 창 `OwnItemDialog`(너비 720). 처방 찾기는 `OwnDxForm`의 `Finder`를 내보내 쓴다
- `CasesTab`: 묶음 '내가 더한 것', [사례 더하기], 창 `OwnCaseDialog`
- 뺀 직후 '뺐어요 · [되돌리기]' 한 줄

## 6. 되돌리기
앞 판으로 되돌려도 `audit_own`을 읽는 곳이 없어 그대로 돈다. SQL은 새 표 하나를 더할 뿐이다
