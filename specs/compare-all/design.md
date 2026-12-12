# 설계: 의원 비교에 통계 전부

> 기능 ID: `compare-all` · 요구사항 `requirements.md`(REQ-12501~12518) · 시안 `docs/mockups/compare-all/`(승인 2026-12-12).
> 바탕: `specs/admin-view`(의원 비교 · `admin_rows`) · `specs/stats-board`(모으기 · 모델 · 그리기) · `specs/stats-snapshot`(저장본).
> SQL 파일 하나(함수 셋, 새 표 없음) · 새 패키지 없음 · 서버 경로 없음 · 도우미/확장/저장본 모양 그대로.

## 1. 흐름

```
[ComparePage]  고르기(지역 · 기간 · 견줄 의원) ── 옛 세 표(순위 · 월급 · 매출): 지금 useCompareData(달로만, 종류 열둘)
   │  span(기간) · tab(지금 탭) · 보이는 의원
   ▼
[useCompareStats]  comparePlan(tab, span, today) → ReadStep[]          ← 이 탭 카드가 쓰는 것만, 저장본은 조각 하나가 읽기 하나
   │  세 의원씩(내 의원 먼저 · 이름 차례), 읽기마다 기억
   │  admin_rows · admin_uis_rows(지금 함수) + admin_compare_rows · admin_snapshot_rows(새 함수)
   ▼  의원 하나의 줄들 CompareParts
[compareSources]  줄 → BoardSourceParts + BoardExtras → boardSources()   ← 통계 탭과 같은 순수 함수
   ▼
[collectAll] → BoardData → [cardModel(item, data, CTX)]                  ← 통계 탭과 같은 셈, 식을 새로 짜지 않음
   ▼
[CardSpec.cell]  카드마다 '표 한 칸 값'(숫자 · 글 · 펼쳐 보기 · 까닭)     ← 새로 쓰는 곳은 여기뿐
   ▼
[buildRows]  가운데값 · 높음/낮음 · 줄 세우기 → [StatsTable] · [OpenRow(같은 눈금 · 통계 탭 Viz)]
```

- `CTX = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }` — 비교 화면은 거르기가 없다.
- 환자 줄은 어디에도 없다. 받는 것은 집계 숫자 · 날짜 · 처방 코드와 이름 · 원장님 이름뿐이다.
- 자료는 지금 탭의 읽기(`comparePlan(tab)`)만으로 만든다. 앞서 다른 탭에서 받은 조각이 기억에 있어도 섞지 않는다 → 탭을 여는 차례와 상관없이 숫자가 같다.

## 2. 파일

새 폴더 `src/components/admin/compare/stats/`(환자 자료 구역 아님, 공통 모양 시험의 `STATS_SCREEN_DIRS` 안이라 `--st-*` 토큰을 쓴다).

| 파일 | 하는 일 |
|---|---|
| `types.ts` | 공통 모양(아래 §3) |
| `math.ts` | 가운데값 · 높음/낮음 · 줄 세우기(순수) |
| `reasons.ts` | 까닭 열다섯 · 긴 글 · 모델 글 → 까닭 표 · 차례 |
| `period.ts` | 기간 단추 · 날짜 글 · 옛 달 판정 · 저장본 열쇠(통계 탭 `boardPeriod` · `wantOf`를 부름) · `monthText` |
| `texts.ts` | 화면 글자(요구사항 1 · 2표) |
| `plan.ts` | 탭 · 기간 → 읽을 것 목록 |
| `source.ts` | 의원 하나의 줄들 → `BoardSources` |
| `cells/{summary,revenue,patients,retention,rx,people,ops}.ts` | 카드마다 칸 값 |
| `cells/index.ts` · `rows.ts` | 89개 모음 · 표 줄 만들기 |
| `useCompareStats.ts` | 읽기 · 기억 · 세 의원씩 · 실패 · SQL 없음 |
| `StatsTable.tsx` · `OpenRow.tsx` · `Picks.tsx` · `StatsSection.tsx` | 화면 |

지금 파일에서 꺼내는 것: `src/components/stats/board/sources.ts`(`useBoardSources.ts`의 순수 함수). Supabase를 부르는 `boardWithAppts`(예약 읽기) · `readExportSources`(저장본 · 매출 읽기)는 훅 파일에 남긴다. 더하는 것: `src/components/stats/board/viz/scale.ts` + 그리기 부품의 선택 칸 `scale`.

## 3. 시그니처

```ts
// stats/types.ts
export type Dir = 1 | -1 | 0
export type Why = '저장 안 됨' | '의사랑' | '옛 달' | '도우미 옛 판' | '원장님 한 분' | '90일 뒤 셈'
  | '목표 없음' | '광고비 없음' | '진료시간 없음' | '근무표 없음' | '재고 단가 없음' | '예약 없음' | '수납일지 없음' | '묶음 없음' | '셀 것 없음'
export type Cell =
  | { kind: 'num'; value: number; text: string; small: string | null; title: string | null; late: boolean }   // late = 늦은 저장본에서 나온 숫자(흐리게, 견주는 셈에서 뺌)
  | { kind: 'text'; big: string; small: string | null; title: string | null; late: boolean }
  | { kind: 'open' }                                   // 펼쳐 보기
  | { kind: 'none'; why: Why; long: string }
  | { kind: 'wait' } | { kind: 'failed' }
export type RxPickRow = { code: string; name: string }                       // 그 의원이 골라 둔 처방(c43)
export type CellInput = { item: BoardItem; data: BoardData; model: CardModel; src: BoardSources; picks: readonly RxPickRow[] }
export type CellOut =
  | { kind: 'num'; value: number; small?: string; title?: string }
  | { kind: 'text'; big: string; small?: string; title?: string }
  | { kind: 'why'; why: Why; long?: string }
  | null                                               // 모델이 낸 글로 까닭을 찾는다(reasons.ts)
export type NoteWords = { last: string; before: string; goal: string; prevName: string } // '11월' · '10월' · '이번 달'|'11월' · '앞 달'
export type CardSpec = {
  id: ItemId
  shape: 'num' | 'text' | 'open' | 'skip'
  dir: Dir
  note: (words: NoteWords) => string                   // 줄 이름 아래 작은 글
  fmt?: (value: number) => string                      // num만. 가운데값 · 칸이 같은 함수를 쓴다
  tail?: true                                          // 끝 묶음(c101 · c92)
  snap: boolean                                        // 고른 기간 저장본이 있어야 하나
  months?: true                                        // 오늘 기준 달 조각만 쓰는 카드 다섯(c32 · c33 · c35 · c36 · c46)
  old: 'no' | 'month' | 'today'                        // 옛 달에 되나: 안 됨 · 날 숫자로 됨 · 달 조각(오늘 기준)으로 됨
  uis: boolean                                         // 의사랑에서 되나
  single?: 'show' | 'blank'                            // 원장님 한 분일 때
  cell: (input: CellInput) => CellOut
  view?: (input: CellInput) => CardModel               // 펼친 카드에 그릴 모델(없으면 model 그대로)
}
export type CompareHospital = { id: string; name: string; own: boolean; region: string }
export type SavedState = 'ready' | 'none' | 'old' | 'uisarang'   // 고른 기간 저장본
export type HospitalState =
  | { kind: 'wait' } | { kind: 'failed' }
  | ({ kind: 'ready'; data: BoardData } & CompareSource)
// savedEnd = 고른 기간 저장본의 끝 날(asOf, 없으면 null) · monthsEnd = 달 조각 가운데 말일까지 다 찬 가장 새 달의 말일(없거나 안 읽었으면 null)
export type CompareSource = { src: BoardSources; picks: readonly RxPickRow[]; saved: SavedState; savedEnd: string | null; monthsEnd: string | null }
export type TableCell = { hospitalId: string; cell: Cell; end: 'high' | 'low' | null; tone: 'good' | 'bad' | 'flat' }
export type TableRow = { spec: CardSpec; item: BoardItem; note: string; mid: string | null; cells: TableCell[] }
export type HospitalHead = { hospitalId: string; chip: '내 의원' | '못 읽음' | '저장 안 됨' | '의사랑' | '도우미 옛 판' | null; until: string | null; title: string | null } // until = '12/8까지'

// stats/math.ts
export function median(values: readonly number[]): number | null
export function endsOf(cells: readonly Cell[]): ('high' | 'low' | null)[]          // late 칸은 늘 null이고 견주지도 않음
export function toneOf(end: 'high' | 'low', dir: Dir): 'good' | 'bad' | 'flat'
export function sortHospitals<T extends { hospital: CompareHospital; cell: Cell }>(list: readonly T[], dir: 'desc' | 'asc'): T[]
// stats/reasons.ts
export const WHY_LONG: Readonly<Record<Why, string>>
export function whyOf(a: { spec: CardSpec; saved: SavedState; hasDays: boolean; out: CellOut; model: CardModel }): { why: Why; long: string } | null
// stats/period.ts
export type Span = { kind: 'month'; month: string } | { kind: 'q7d' | 'q30d' | 'q90d' | 'q12m' | 'ytd' }
export function comparePeriod(span: Span, today: string): BoardPeriod        // boardPeriod(pick, { today, savedAt: today }) — 저장본 길의 범위
export function compareWant(span: Span, today: string): SnapshotWant          // wantOf(pick, today)
export function compareRange(span: Span, today: string): { range: StatsRange; lastDay: string }   // 매출 · 코드 매출을 세는 범위와 끝 날(§6-3)
export function isLate(savedEnd: string | null, span: Span, today: string): boolean   // savedEnd < comparePeriod(span).range.to
export function isMonthsLate(monthsEnd: string | null, today: string): boolean         // monthsEnd < lastMonthEnd(today)
export function isOldMonth(span: Span, today: string): boolean                // 이번 달 −11보다 앞
export function spanText(range: DateRange): string                            // '11월 1일 – 11월 30일'
export function oldTablesMonth(span: Span, today: string): { month: string; fixed: boolean }
export const monthText: (month: string) => string                             // 옛 ComparePickers에서 옮김
// stats/plan.ts
export type ReadStep =
  | { id: string; fn: 'admin_rows' | 'admin_uis_rows' | 'compare'; kind: string; from: string; to: string }
  | { id: string; fn: 'snapshot'; key: SnapshotKey | 'months'; part: SnapshotPartName }        // 조각 하나 = 읽기 하나, id = 'snapshot|{열쇠}|{조각}'
export function comparePlan(tab: BoardTabId, span: Span, today: string): ReadStep[]
// stats/source.ts
export type CompareParts = { rows: ReadonlyMap<ReadStep, readonly unknown[]>; saved: readonly SavedSnapshotRow[] }
export function compareSources(a: { hospital: CompareHospital; parts: CompareParts; span: Span; today: string }): CompareSource
// stats/cells/index.ts · stats/rows.ts
export const CARD_SPECS: readonly CardSpec[]                                  // 89개, BOARD_ITEMS 차례
export function buildRows(a: { tab: BoardTabId; list: readonly { hospital: CompareHospital; state: HospitalState }[]; span: Span; today: string }): TableRow[]
export function headsOf(a: { rows: readonly TableRow[]; list: readonly { hospital: CompareHospital; state: HospitalState }[]; span: Span; today: string }): HospitalHead[]
// stats/useCompareStats.ts
export function useCompareStats(a: { hospitals: readonly CompareHospital[]; tab: BoardTabId; span: Span; today: string }): {
  status: 'ready' | 'missing'; byId: Readonly<Record<string, HospitalState>>; reading: boolean; failed: readonly CompareHospital[]; retry: () => void }
// lib/storage/compareRows.ts
export class CompareRowsError extends Error { readonly missing: boolean }
export async function readCompareRows(kind: CompareRowKind, hospitalId: string, from: string, to: string, deps?: Deps): Promise<unknown[]>
export async function readSnapshotPart(hospitalId: string, key: SnapshotKey | 'months', part: SnapshotPartName, deps?: Deps): Promise<SavedSnapshotRow[]>
// stats/board/viz/scale.ts
export type VizScale = { max?: number; min?: number; tabs?: readonly (VizScale | null)[] }
export function commonScale(list: readonly (Viz | null)[]): (VizScale | null)[]      // 자리마다. 같은 종류끼리만 맞춘다
```

## 4. SQL — `supabase/migrations/20261212000000_compare_all.sql`

모두 `create or replace`, 표 · 정책 · 트리거 없음, 여러 번 돌려도 같다. 두 읽기 함수의 문지기 차례는 `admin_rows`와 같다.

```
language plpgsql stable security definer set search_path = ''
1 로그인한 사람이 public.admins에 없으면                → 42501 'not an admin'      (인자 검사보다 먼저)
2 의원 목록 null · 0곳 · 30곳 넘음 · 날짜/열쇠/조각 틀림 → 22023 'rows not allowed'
3 v_ids = 받은 의원 가운데 status = 'approved'
4 종류마다 정해 둔 칸만 jsonb로. 모르는 종류            → 22023 'unknown kind'
returns table (hospital_id uuid, "row" jsonb)
revoke all on function … from public, anon, authenticated;  grant execute on function … to authenticated;
```

`admin_views`(본 기록)에는 쓰지 않는다. 의원 비교의 지금 읽기(`admin_rows` · `admin_uis_rows`)도 남기지 않는 것을 확인했고 같게 둔다.

### 4-1. `admin_snapshot_rows(p_hospital_ids uuid[], p_key text, p_part text)`

- `p_key`: `q7d` `q30d` `q90d` `q12m` `ytd` `m01`~`m12` | `all` | `months`(m01~m12 board 줄의 달 조각).
- `p_part`: 아래 이름 가운데 **하나**(한 번에 조각 하나 — 기억이 조각마다 이어지고, 서버가 한 번에 자르는 몸도 하나).

| 이름 | 되는 열쇠 | 주는 것 |
|---|---|---|
| `bit` · `rx` | 기간 열쇠 | 그 칸 몸 그대로(원장님 이름은 관리자 '보는 의원'이 이미 보는 범위) |
| `wide` | `all` | 그 칸 몸 그대로 |
| `board:summary` `board:revenue` `board:patients` `board:retention` `board:rx` `board:people` `board:ops` | 기간 열쇠 | §4-3으로 자른 그 탭 |
| `board:names` | 기간 열쇠 | `summary.docs` · `people.docs`만(원장님 이름 잇기) |
| `board:retention` `board:rx` `board:people` `board:ops` | `months` | §4-3 '달 조각' |

- 답 `row` = `{period_key, part, as_of, span, sig, body, updated_at}`. board 조각은 `part = 'board'`이고 `body.totals`의 안 고른 탭은 null이다. `split` · `report`는 이름이 없어 못 부른다. 차례 `order by hospital_id, period_key`(한 부름에 의원 · 열쇠마다 한 줄).

### 4-2. `admin_compare_rows(p_kind text, p_hospital_ids uuid[], p_from date, p_to date)`

| 종류 | 표 | 날 한도 | 주는 칸 | 차례(앞에 늘 hospital_id) |
|---|---|---|---|---|
| `day_lite` | stats_days | 800 | day · partial · source · updated_at · payload(`rx` · `groups`는 `[]`, `again` · `sunap` · `monthOnceTo` · `pickOnce` 뺌) | day |
| `day_groups` | stats_days | 400 | `day_lite` + payload.groups 그대로 | day |
| `rx_codes` | stats_days payload.rx | 400 | code(대문자로 묶음) · name · type(가장 새 날 것) · patients · new_patients · returning 합 | 대문자 code |
| `rx_picks` | stats_rx_picks | 안 봄 | code · name | pick_order, code |
| `appt_days` | calendar_appts | 400 | day · kind_id · kind_name · status · auto · moved(처음 자리가 있음) · n | 묶은 칸 여섯 그대로: day, kind_id, kind_name, status, auto, moved |
| `ad_costs` | stats_ad_costs | 400 | month · amount | month |
| `group_goals` | stats_group_goals | 안 봄 | grp · weekly | grp |
| `doctor_goals` | stats_doctor_goals | 400 | month · doctor · visits · new_patients · revenue | month, doctor |
| `material_costs` | inventory_items(숨김 아님 · 단가와 비트 코드 있음) | 안 봄 | bit_code · unit_price | 대문자 bit_code |
| `work_plans` | staff_week_plans | 안 봄 | staff_id · from_day · week · sat_rotation | staff_id, from_day |
| `work_changes` | staff_day_changes | 400 | staff_id · day · start_min · end_min · lunch_from · lunch_to | staff_id, day |
| `work_leaves` | staff_leaves(반차 빼고) | 400 | staff_id · day | staff_id, day |

- 직원은 줄을 잇는 번호(uuid)만 온다. 이름 · 직군 · 휴가 종류 · 메모는 주지 않는다. 예약은 건수만이고 시행자 이름(`staff_name`)도 주지 않는다.
- '안 봄'인 종류도 `admin_rows`처럼 날짜 인자는 받아 같은 검사를 지난다(400일까지).
- `rx_codes`는 날 줄 전체(처방 줄 수십 개 × 날 수)를 옮기지 않으려고 서버에서 더한다.
- 차례: Supabase 답은 한 번에 1,000줄까지라 앱이 이어 읽는다(`adminRows.ts`). 차례가 줄 하나를 꼭 집어야 쪽이 겹치거나 빠지지 않는다. 위 차례는 모두 그 표의 고유 열쇠(`stats_days` 의원+날 · `stats_rx_picks` 의원+대문자 코드 · `stats_ad_costs` 의원+달 · `stats_group_goals` 의원+묶음 · `stats_doctor_goals` 의원+달+원장님 · `inventory_items` 의원+대문자 비트 코드 · `staff_week_plans` 직원+첫날 · `staff_day_changes` · `staff_leaves` 직원+날)이거나 묶은 칸 모두다(AC-12503.6).

### 4-3. 자르기 도우미 `compare_board_cut(p_totals jsonb, p_part text, p_month boolean) returns jsonb`

`immutable`, 아무에게도 실행 권한이 없다(정의자 함수 안에서만). 안 고른 탭은 null. 고른 탭은 칸 이름을 하나도 빼지 않고, 안 쓰는 칸만 아래 '빈 모양'으로 덮어 앱의 저장본 검사(칸 이름 · 칸 수 · 종류를 꼭 맞게 봄)를 지나게 한다. `jsonb_typeof = 'object'`인 칸에만 덮는다(null에 `||`하면 배열이 됨).

| 탭 | 남기는 것 | 비우는 것 |
|---|---|---|
| summary | peer · week | docs |
| revenue | unit · labels · all · spread | byRx · byDoc · byDocRx |
| patients | v · range · bucket · buckets · sexKnown · paysKnown · all · doc.all | byRx · byDoc · byDocRx · doc.byDoc |
| retention | 칸마다 `all`(앞 기간 포함) · keep.cur의 byDoc · **byGrp**(c39 '원장님별 · 치료별' 막대가 씀) | 나머지 byRx · byDoc · byDocRx, keep.prev의 byDoc · byGrp |
| rx | cohort · all(lines · plain · together · flow · dx) | byDoc |
| people | docs · long · hours.docs · once.all · inj | rx · hours.rx · once.rx · **staff** |
| ops | arrivals · prevArrivals의 open · all, appts · prevAppts · stays · prevStays | arrivals · prevArrivals의 byDoc · byRx · byDocRx |

이름 조각(`board:names`): summary의 docs와 people의 docs만 남기고 두 탭의 나머지 칸은 빈 모양.
달 조각(`p_month`): retention = follow의 `all` · flow · cohort / rx = `all.plain` · cohort / people = docs · once.all · inj / ops = appts. 그 탭의 나머지 칸은 빈 모양, 다른 탭은 null.

**빈 모양**(앱 검사 `src/lib/payload/board/*.ts`가 받는 가장 작은 값. 코드로 확인):

| 탭 | 칸마다 빈 모양 |
|---|---|
| summary | docs `[]` · week `null` · peer `{"visits":null,"newPatients":null,"revenuePerVisit":null,"revisit30":null,"onceRate":null,"perDay":null}`(지표 여섯 이름이 다 있어야 함) |
| revenue | byRx · byDoc · byDocRx `{}`(labels는 한 칸 이상이라야 해 unit · labels · all은 늘 남김) |
| patients | byRx · byDoc · byDocRx · doc.byDoc `{}` |
| retention | 나눔 칸 `{}`. 칸 통째로 비울 때: fresh `{"cur":{"all":{"n":0,"d7":0,"d14":0,"d30":0,"later":0},"byRx":{},"byDoc":{},"byDocRx":{}},"prev":null}` · again `{"cur":{"all":{},"byDoc":{}},"prev":null}` · gaps `{"all":{},"byDoc":{}}` · dropoff `{"all":[],"byDoc":{}}` · fates `{"cur":{"all":[],"byRx":{}},"prev":null}` · lost `{"all":{},"byDoc":{}}` · keep `{"cur":{"all":{"n":0,"kept":0},"byDoc":{},"byGrp":{}},"prev":null}` · comeBack `{"cur":{"n7":0,"k7":0,"n14":0,"k14":0,"n30":0,"k30":0},"prev":null}`. follow는 달마다 `all`을 남기고 byRx · byDoc · byDocRx만 `{}` |
| rx | byDoc `{}`. 달 조각의 all: lines `{}` · together와 flow `{"base":{},"pairs":{}}` · dx `null`(plain은 남김) |
| people | docs · inj · staff `[]` · rx `{}` · long `null` · hours `{"docs":[],"rx":{}}` · once `{"all":[],"rx":{}}` |
| ops | arrivals · prevArrivals의 byDoc · byRx · byDocRx `{}`. 달 조각은 네 칸만 `{"arrivals":null,"prevArrivals":null,"appts":남김,"prevAppts":null}`. 기간 조각에서 `stays` · `prevStays`는 저장본에 있을 때만 그대로 둔다(옛 줄에 없는 칸을 만들면 '도우미 옛 판'을 못 알아봄) |

앞 기간 칸(prev…)이 저장본에서 null이면 null 그대로 둔다. `jsonb_set`은 없는 칸을 만들지 않게 쓴다.

자르기가 카드 값을 바꾸지 않는 것은 AC-12506.1 시험(통째 몸과 자른 몸, 카드 89개)이 지킨다. 그 시험에서 어떤 카드가 비운 칸을 쓰는 것이 드러나면 그 칸을 남기는 쪽으로 고친다(`staff`와 시행자 나눔은 예외 없이 비움).

## 5. 탭마다 읽는 것 (`comparePlan`)

`A` = 지금 `admin_rows`, `U` = `admin_uis_rows`, `C` = `admin_compare_rows`, `S` = `admin_snapshot_rows`(대괄호 하나 = 조각 하나 = 읽기 하나). '두 기간' = 고른 기간 + 앞 기간. **'고른 기간만' = 고른 기간 첫날 ~ 매출 끝 날(§6-3), 앞 기간은 넣지 않는다.**

| 탭 | 읽는 것 |
|---|---|
| 모든 탭 | U clinic_emr · A clinic_profiles · A stats_rx_groups · C day_lite(작년 1월 1일 ~ 어제) · A sales_days(같은 날, 해마다 나눔) · S 기간 열쇠 [bit] |
| 요약 | S [board:summary] · C group_goals · A stats_goals · C day_groups(두 기간 + 최근 5주) · C appt_days(최근 5주) |
| 매출 | S [board:revenue] · A sales_code_totals(**고른 기간만**) · A sales_codes(매출 끝 날이 든 달까지 12달, 옛 달이면 그 달도) · A staff_members · staff_pay · staff_settings(두 기간) · C material_costs |
| 환자 | S [board:patients] · S all [wide] · A sunap_settings · sunap_days(두 기간) · C ad_costs(6달) |
| 재방문·끊김 | S [board:retention] · S [board:names] · S months [board:retention] · S all [wide] |
| 진료·처방 | S [board:rx] · S months [board:rx] · C day_groups(두 기간) · C rx_codes(고른 기간 · 앞 기간 따로) · C rx_picks · A sales_code_totals(**고른 기간만**) |
| 원장님 | S [rx] · S [board:people] · S [board:names] · S months [board:people] · C doctor_goals · A sunap_settings |
| 운영·예약 | S [board:ops] · S months [board:ops] · C appt_days(이번 달 −11달 ~ 오늘) · A staff_members · C work_plans · work_changes · work_leaves(두 기간) |

- 저장본 읽기 하나 = 의원 하나 · 기간 열쇠 하나 · 조각 하나([bit] · [rx] · [wide] · [board:탭] · [board:names] · months [board:탭]). `split` 칸은 쓰지 않는다. 기억 열쇠도 그 셋이라, 어느 탭을 먼저 열어도 [bit] · [board:names] · [wide]는 한 번만 부르고 새 탭에서는 모자란 조각만 부른다.
- `sales_code_totals`는 받은 날을 통째로 더해 코드마다 한 줄을 준다(`admin_rows`) → 앞 기간을 함께 넣으면 두 기간 합이 된다. 통계 탭도 보는 기간만 부른다(`useStatsRevenue.ts`의 보는 범위). 앞 기간 코드 매출을 쓰는 카드는 없다.
- 고른 기간 · 앞 기간이 작년 1월 1일보다 앞이면(옛 달 · 12달의 앞 기간) 그 앞부분만 따로 읽는다. 날 범위는 함수 한도(400 · 800일)로 자른다.
- 옛 달: 기간 열쇠 S는 부르지 않는다. S months · S all과 나머지는 읽는다(달 조각으로 세는 카드 다섯과 c27).
- 의사랑 의원(U clinic_emr이 uisarang): S와 `rx_codes` · `day_groups`를 부르지 않는다. 그래서 한 의원의 첫 부름은 clinic_emr이다(처음 한 번).
- 한 의원은 남은 읽기를 함께 부르고, 의원은 세 곳씩. 기억 열쇠 = `의원 id + step.id`(저장본 = 기간 열쇠 · 조각 하나, 그 밖 = 함수 · 종류 · 날 범위), 화면이 사라지면 없어진다(브라우저 저장소에 쓰지 않음).
- 크기(한도로 어림): 자르기 앞 board 한 줄 1MB · rx 1MB · bit 128KB · wide 64KB. 자른 뒤 크기는 재지 못했다(§14).

## 6. 어댑터 (`compareSources`)

통계 탭 화면이 하는 순서를 그대로 밟는다.

1. 한 열쇠에 board 조각이 여럿이면 먼저 한 줄로 합친다: bit 줄과 같은 저장(`asOf` · `sig` · `span`)인 조각의 null 아닌 탭을 모으고, [board:names]는 그 탭 조각이 없으면 통째로, 있으면 `docs`만 얹는다. 저장이 다른 조각은 버린다(읽는 사이 새로 저장된 경우). 달 조각(months)은 여기에 섞지 않는다 — 한 달을 보면 기간 조각과 달 조각이 같은 열쇠(`m11`)의 board 줄로 둘 다 와서, 한 목록에 넣으면 덜 남긴 달 조각이 기간 자료를 가릴 수 있다. `composeSnapshot`을 기간 조각 줄과 달 조각 줄로 따로 불러 앞의 답에서는 열쇠 상태를, 뒤의 답에서는 `months`만 쓴다. 그다음 저장본 줄 → `composeSnapshot(rows, compareWant(span, today), today)` → bit · rx · wide · board · months. bit이 없으면 `saved = 'none'`, 옛 달이면 `'old'`, 의사랑이면 `'uisarang'`. `savedEnd` = 그 bit 줄의 `asOf`, `monthsEnd` = months 줄 가운데 `asOf`가 그 달 말일 이상인 가장 새 달의 말일.
2. `day_lite` 위에 `day_groups`(같은 날의 groups)를 얹고, `rx_codes` 합은 그 기간(앞 기간은 앞 기간)의 **마지막 저장된 날 줄** rx 칸에 넣는다. 처방 카드는 기간 합만 쓰므로 숫자가 같다(AC-12506.1이 지킴).
3. 지금 순수 함수(`rangeOf` · `statsChoiceOf` · 매출 · 목표 · 수납 · 예약 셈)로 `BoardSourceParts`를 채우고 `boardSources(parts, extras)`를 부른다. `range`와 `lastDay`(매출 끝 날)는 `compareRange`가 정한다 — 날 숫자를 세는 `comparePeriod(…).range.to`와 늘 같은 날이다:

   | 기간 | `range` | `lastDay` | 저장본이 센 끝 |
   |---|---|---|---|
   | 한 달 | `rangeOf(today, 그 달 일별, false)` | 그 달 말일 | 그 달 말일 |
   | 최근 7 · 30 · 90일 | `statsRange(today, …)` | 어제 | 어제 |
   | 최근 12달 | `statsRange(today, '12m')`(이번 달 −11달 1일부터) | **지난달 말일** | 지난달 말일 |
   | 올해 누적 | `rangeOf(today, 직접 1월 1일 ~ 지난달 말일 월별, false)`(저장본 ytd를 만드는 함수와 같은 부름) | **지난달 말일** | 지난달 말일 |

   한 달 · 7 · 30 · 90일은 통계 탭에서도 세 끝이 같은 날임을 코드로 확인했다(`periodRange` · `snapshotJobs` · `boardPeriod`). 12달 · 올해 누적은 통계 탭 매출 카드가 어제까지 세므로 비교에서만 `lastDay`를 당긴다(매출 · 치료별 · 급여 · 흐름 그림이 모두 `lastDay`를 봄). 저장본이 없는 의원 · 의사랑도 같은 표를 쓴다. 이 함수와 비공개 도우미는 `board/sources.ts`로 옮겨 훅과 비교가 함께 쓴다.
4. 작년 1월 1일부터의 매출로 `withYtd`를 얹는다(c89).
5. 예약 `appt_days`(건수 줄)는 지금 셈 함수(`monthTrend` · `rateSummary`)가 받는 한 건 한 줄 모양으로 n번 되풀이해 넣는다(새 셈 없음).
6. 목표: 고른 달이 끝난 달이면 `goals`를 `{ today: 그 달 말일, … }`로 넣어 `collect/summary`의 '끝난 달' 길을 탄다. 이때 `goals.revenue`도 그 달 창(그 달 말일 앞 56일)의 저장 매출로 넣는다 — 모으기가 'goals.today 앞 56일은 읽은 매출'로 믿기 때문에(`collect/summary.ts` `salesOf`) 오늘 앞 56일 값을 넣으면 안 읽은 날이 0원으로 셈된다. 다른 기간은 오늘이 든 달 · 오늘 앞 56일.
7. 직원: `work_*` 줄로 `WorkSchedule`을 만들되 이름 칸은 빈 글로 둔다(시간마다 몇 명인지만 쓰임).
8. `helper = { version: null, board: false }` — 관리자 '보는 의원'과 같다. 옛 판은 카드마다 '아는 답인지'로 드러난다.

통계 탭(관리자 보는 중)이 읽지 않아 비는 c16 · c17 · c76은 비교에서는 그 의원 자기 화면과 같은 숫자가 나온다(급여 · 단가 · 근무표를 읽으므로).

## 7. 카드 89개

- 꼴: 수 = 숫자(줄 세우기 · 가운데값 됨) · 글 = 짧은 글(큰 글 / 작은 글) · 펼 = 펼쳐 보기 · 끝 = 끝 묶음. 방향 ↑ 높을수록 좋음 · ↓ 낮을수록 좋음 · 0 중립.
- 자료: 날 = day_lite · 매 = sales_days · bit/rx/wide = 저장본 칸 · b.탭 = 저장본 board 조각 · m.탭 = 달 조각.
- 사 = 의사랑에서 됨(○, 22개) · 옛 = 옛 달에 됨(○ 31개 · ◎ 오늘 기준 6개).
- 작은 글의 `{지난달}` · `{지지난달}`은 오늘 기준 달 이름(오늘 2026-12-12면 `11월` · `10월`).
- 'num' = 지금 카드 모델의 큰 숫자를 그대로. 그 밖의 값은 `BoardData` 조각의 지금 값에서 고르거나 나눈 것뿐이다.

### 요약 8

| 번호 | 이름 | 꼴 | 방향 | 줄 작은 글 | 칸에 적는 것 | 자료 | 사 | 옛 | 빈칸 까닭(§8 밖) |
|---|---|---|---|---|---|---|---|---|---|
| c72 | 평소와 다른 것 | 수 | 0 | `평소와 다른 숫자` | 알림 줄 수 `n가지`(알림 없음 = `0가지`) | 날 5주 · day_groups · appt_days | ○ | ○ | 견줄 날 없음 = 셀 것 없음 |
| c85 | 목표를 얼마나 채웠나요? | 수 | ↑ | `이번 달 매출 목표 가운데`(끝난 달이면 `{그 달} 매출 목표 가운데`) | 매출 ÷ 목표 % | 매 · stats_goals | ○ | ○ | 목표 없음 |
| c91 | 치료별 이번 주 목표 | 글 | 0 | `이번 주 목표를 채운 치료` | 큰 `n가지` · 작은 `{목표 있는 묶음 수}가지 중` · title 그 주 날짜 | b.summary week · group_goals | | | 목표 없음 |
| c89 | 올해 매출 합계 | 수 | ↑ | `1월 1일부터 어제까지` | num 만 원 | 매 작년·올해 | ○ | ○ | |
| c101 | 빠진 자료 있나요? | 수·끝 | 0 | `내원 · 매출이 빠진 날` | 일한 날 − 다 찬 날 `n일` | 날 · 매 | ○ | ○ | |
| c87 | 크게 달라진 숫자 | 글 | 0 | `가장 크게 달라진 것` | 큰 이름 · 작은 `±n%`(변화 줄 가운데 크기가 가장 큰 것) | 날 · 매 · day_groups | ○ | ○ | 견줄 자료 없음 = 셀 것 없음 |
| c88 | 달마다 내원 건수 | 수 | ↑ | `{지난달} 내원` | 지난달 내원 건 | 날 12달 | ○ | ○ | |
| c92 | 다른 정형외과와 견주면? | 끝·건너뜀 | – | – | 의원 칸을 모두 이어 까닭 글 한 줄 | 없음 | | | |

### 매출 16

| 번호 | 이름 | 꼴 | 방향 | 줄 작은 글 | 칸에 적는 것 | 자료 | 사 | 옛 | 빈칸 까닭(§8 밖) |
|---|---|---|---|---|---|---|---|---|---|
| c1 | 총매출·하루 평균 | 수 | ↑ | `위는 총매출, 아래는 하루 평균` | num 만 원 · 작은 `하루 {만 원}` | 매 | ○ | ○ | |
| c5 | 한 번 올 때 평균 진료비 | 수 | ↑ | `총매출 ÷ 내원` | num 원 | 매 · 날 | ○ | ○ | |
| c15 | 진료 1시간당 매출 | 수 | ↑ | `총매출 ÷ 문 연 시간` | num 원 | 매 · clinic_profiles | ○ | ○ | 진료시간 없음 |
| c2 | 매출 흐름 | 글 | 0 | `매출이 가장 높은 날`(주 · 달로 그리면 `주` · `달`) | 큰 금액 · 작은 그 칸 이름 | 매 | ○ | ○ | |
| c3 | 급여·비급여·기타 | 수 | 0 | `매출 가운데 비급여` | 비급여 몫 % | 매 | ○ | ○ | |
| c4 | 치료별 매출 | 글 | 0 | `매출이 가장 많은 치료` | 큰 이름 · 작은 `매출의 n%`(나머지 줄 빼고 첫 줄) | sales_code_totals · 묶음 | | ○ | |
| c9 | 처방 한 건 값 흐름 | 글 | 0 | `한 건 값이 첫 달보다` | 큰 코드 이름 · 작은 `±n%`(금액이 가장 큰 코드, 첫 달 → 끝 달) | sales_codes 12달(통계 탭은 보는 기간의 달만) | | ○ | 값 있는 달이 하나뿐 = 셀 것 없음 |
| c14 | 한 번에 낸 진료비별 내원 | 수 | 0 | `3만 원 아래로 낸 내원` | 첫 두 칸 ÷ 모두 % | b.revenue | | | |
| c7 | 매출이 왜 늘고 줄었나요? | 수 | ↑ | `앞 기간과 매출 차이` | 차이 ±만 원 | 매 · bit | | | 앞 기간 구성 없음 = 저장 안 됨 |
| c8 | 무슨 요일에 매출이 많나요? | 글 | 0 | `매출이 가장 많은 요일` | 큰 `월요일` · 작은 `하루 {만 원}` | 매 | ○ | ○ | |
| c74 | 시간대별 매출 | 글 | 0 | `매출이 가장 많은 시각` | 큰 `n시` · 작은 `매출의 n%` | b.revenue | | | |
| c13 | 매출이 몇몇 환자에게 몰렸나요? | 수 | 0 | `많이 낸 10명 중 1명이 낸 몫` | 첫 칸 ÷ 모두 % | b.revenue spread | | | |
| c10 | 카드·계좌이체·현금 얼마씩? | 수 | 0 | `받은 돈 가운데 카드` | num % | 매 | ○ | ○ | |
| c11 | 밀린 진료비(미수금) 받은 돈 | 수 | 0 | `이 기간에 받은 미수금` | num 만 원 | 매 | | ○ | |
| c17 | 매출 가운데 직원 급여는 몇 %? | 수 | ↓ | `직원 급여 ÷ 총매출` | 급여 ÷ 매출 % | 매 · staff_pay | ○ | ○ | 급여 줄 없음 = 셀 것 없음 |
| c16 | 치료마다 재료비는 매출의 몇 %? | 글 | 0 | `재료비 비율이 가장 높은 치료` | 큰 이름 · 작은 `매출의 n%` | sales_code_totals · stats_rx_groups · material_costs | | ○ | 재고 단가 없음 |

### 환자 15

| 번호 | 이름 | 꼴 | 방향 | 줄 작은 글 | 칸에 적는 것 | 자료 | 사 | 옛 | 빈칸 까닭(§8 밖) |
|---|---|---|---|---|---|---|---|---|---|
| c18 | 신환 수 | 수 | ↑ | `처음 온 환자` | num 명 | 날 | ○ | ○ | |
| c20 | 90일초진 | 수 | ↑ | `90일 넘게 안 오다 다시 온 환자` | num 명 | 날 first90 | | ○ | 그 칸 없는 날이 있음 = 도우미 옛 판 |
| c6 | 신환 1명당 매출 | 수 | ↑ | `신환이 낸 돈 ÷ 신환 수` | num n.n만 원 | bit period · b.patients | | | |
| c23 | 다음 예약 잡고 간 신환 | 수 | ↑ | `신환 가운데` | num % | sunap_days | | ○ | 수납일지 없음 |
| c25 | 신환이 많이 오는 요일·시간 | 글 | 0 | `신환이 가장 많이 오는 때` | 큰 `월요일 10시` · 작은 `신환 n명` | b.patients heat | | | |
| c27 | 신환 1명당 광고비 | 수 | ↓ | `{지난달} 광고비 ÷ 신환` | num n.n만 원 | ad_costs · 날 6달 | ○ | ◎ | 광고비 없음 |
| c19 | 신환·90일초진·재진 내원 | 수 | ↑ | `내원 모두` | num 건 | 날 | ○ | ○ | |
| c22 | 처방별 신환·재진 | 글 | 0 | `신환이 가장 많이 받는 처방` | 큰 이름 · 작은 `n%가 신환` | b.patients split(30줄) | | | |
| c21 | 연령·보험·동네 | 수 | ↑ | `다녀간 환자 · 가장 많은 나이` | num 명 · 작은 나이대 | bit mix | | | |
| c79 | 성별 | 수 | 0 | `온 환자 가운데 여성` | 여 ÷ 모두 % | b.patients sex | | | 0.18.0 앞 = 도우미 옛 판 |
| c80 | 연령·동네별 재방문율·1명당 매출 | 글 | 0 | `30일 안에 가장 잘 다시 오는 나이` | 큰 `60대` · 작은 `n%가 다시 옴` | b.patients doc.all | | | |
| c83 | 연령대별 많이 받는 치료 | 글 | 0 | `가장 많이 받는 나이와 치료` | 큰 `40대 · {묶음}` · 작은 `100번 중 n번` | b.patients ageRx | | | 묶음 없음 |
| c81 | 보험 종류별 매출·한 번 평균 진료비 | 수 | 0 | `자보 환자 한 번 평균` | 자보 금액 ÷ 내원 원 | b.patients | | | 자보 내원 0 = 셀 것 없음 |
| c82 | 자보 따로 보기 | 수 | 0 | `매출 가운데 자보` | 자보 ÷ 모두 % | b.patients | | | |
| c84 | 자주 오는 환자가 내는 매출 | 수 | 0 | `1년에 21번 넘게 온 환자가 낸 몫` | 끝 칸 금액 몫 % | b.patients tiers | | | |

### 재방문·끊김 14

| 번호 | 이름 | 꼴 | 방향 | 줄 작은 글 | 칸에 적는 것 | 자료 | 사 | 옛 | 빈칸 까닭(§8 밖) |
|---|---|---|---|---|---|---|---|---|---|
| c28 | 신환이 다시 오나요? (7·14·30일 안) | 수 | ↑ | `30일 안에 다시 온 신환` | num % | 날 revisit | | ○ | |
| c29 | 신환이 며칠 만에 다시 오나 | 수 | ↑ | `다시 온 신환 가운데 7일 안` | 7일 안 ÷ 다시 온 신환 % | 날 revisit | | ○ | |
| c41 | 같은 치료 사이 며칠 걸리나 | 글 | 0 | `다음에 받기까지 보통` | 큰 묶음 · 작은 `n.n일`(건수가 가장 많은 묶음) | b.retention gaps | | | 묶음 없음 |
| c30 | 같은 치료 다시 받으러 오나 | 글 | 0 | `30일 안에 가장 많이 또 받는 치료` | 큰 묶음 · 작은 `n%가 또 받음` | b.retention again | | | 묶음 없음 |
| c31 | 치료를 몇 번까지 받나 | 글 | 0 | `3번 넘게 받은 신환` | 큰 묶음 · 작은 `신환의 n%` | wide dropoff · b.retention | | | 묶음 없음 |
| c32 | 한 번만 온 신환 | 수 | ↓ | `{지지난달} 신환 가운데` | num % | m.retention follow | | ◎ | |
| c33 | 지난달 신환, 그 뒤 어땠나 | 수 | ↑ | `다음 달 말까지 다시 온 신환` | 다시 옴 ÷ 신환 % | m.retention follow | | ◎ | |
| c34 | 신환은 다음에 어느 원장님께 왔나 | 수 | 0 | `같은 원장님께 다시 온 신환` | 같은 분 ÷ 다시 온 신환 % | b.retention fates | | | 원장님 한 분 = 비움 |
| c35 | 다니는 환자 수 (달마다) | 수 | ↑ | `최근 90일 안에 온 환자` | num 명 | m.retention flow | | ◎ | |
| c38 | 끊긴 환자의 마지막 치료 | 글 | 0 | `끊기기 전에 가장 많이 받은 치료` | 큰 묶음 · 작은 `끊긴 환자의 n%` | b.retention lost | | | 끊긴 환자 0 = 90일 뒤 셈 |
| c36 | 달마다 새로 온·돌아온·끊긴 환자 | 수 | ↓ | `{지난달}에 끊긴 환자` | num 명 | m.retention flow | | ◎ | |
| c37 | 신환이 몇 달 뒤에도 오나 (첫 내원 달마다) | 수 | ↑ | `{지지난달} 신환 가운데 다음 달에도 온` | 다음 달에 온 사람 ÷ 모두 % | b · m.retention cohort | | | |
| c39 | 예약한 날에 왔나요 | 수 | ↑ | `예약 날 앞뒤 3일 안에 옴` | num % | b.retention keep | | | 예약 없음 |
| c40 | 안 온 예약 뒤 다시 옴 | 수 | ↑ | `14일 안에 다시 온 환자` | num % | b.retention comeBack | | | 예약 없음 |

### 진료·처방 9

| 번호 | 이름 | 꼴 | 방향 | 줄 작은 글 | 칸에 적는 것 | 자료 | 사 | 옛 | 빈칸 까닭(§8 밖) |
|---|---|---|---|---|---|---|---|---|---|
| cRX | 처방별 한눈에 | 펼 | – | `처방마다 환자 · 매출 · 다시 옴` | [펼쳐 보기] | b.rx lines · sales_code_totals | | | |
| c42 | 어떤 치료가 늘었나요? | 글 | 0 | `{앞 기간}보다 가장 늘어난 치료` | 큰 묶음 · 작은 `+n%` | day_groups | | ○ | 묶음 없음 · 늘어난 것 없음 = 셀 것 없음 |
| c45 | 치료 건수 | 글 | 0 | `가장 많이 한 치료` | 큰 묶음 · 작은 `n건` | day_groups | | ○ | 묶음 없음 |
| c46 | 진찰·약만 받고 간 비율 | 수 | ↓ | `{지난달} 내원 가운데` | 마지막 다 찬 달 % | m.rx plain | | ◎ | |
| c43 | 처방 골라 보기 | 펼 | – | `의원마다 골라 둔 처방 코드 건수` | [펼쳐 보기] | rx_codes · rx_picks | | ○ | 고른 처방 없음 = 셀 것 없음 |
| c44 | 함께 받은 치료 | 글 | 0 | `같은 날 가장 자주 함께 받는 치료` | 큰 `A + B` · 작은 `100번 중 n번` | b.rx together | | | 묶음 없음 |
| c47 | 신환이 다음 번에 바꾼 치료 | 글 | 0 | `가장 많은 바꿈(첫날 → 다음 번)` | 큰 `A → B` · 작은 `신환의 n%` | b.rx flow | | | 묶음 없음 |
| c48 | 아픈 부위별 환자·매출 | 글 | 0 | `가장 많은 부위` | 큰 부위 · 작은 `환자의 n%` | b.rx dx | | | 0.18.0 앞 = 도우미 옛 판 |
| c49 | 부위마다 많이 받는 치료 | 글 | 0 | `다른 부위보다 많이 받는 치료` | 큰 `{부위} · {묶음}` · 작은 `100번 중 n번` | b.rx dx | | | 0.18.0 앞 = 도우미 옛 판 |

### 원장님 15

모두 의사랑 · 옛 달에서 안 된다. '한 분' = 원장님이 한 분인 의원에서 채움 / 비움.

| 번호 | 이름 | 꼴 | 방향 | 줄 작은 글 | 칸에 적는 것 | 자료 | 한 분 | 옛 | 빈칸 까닭(§8 밖) |
|---|---|---|---|---|---|---|---|---|---|
| c24 | 원장님별 신환 | 수 | ↑ | `원장님 한 분당 신환` | 신환 합 ÷ 원장님 수 명 | bit doctors · 날 | 채움(신환 합) | | |
| c56 | 원장님 하루 평균 매출 | 수 | ↑ | `원장님 한 분 하루 평균` | 매출 합 ÷ 진료일 합 만 원 | b.people docs | 채움 | | |
| c58 | 오래 다니는 환자 | 수 | ↑ | `6달 넘게 꾸준히 오는 환자` | num 명 | b.people long | 채움 | | |
| c59 | 원장님별 매출 중 비급여 비율 | 글 | 0 | `비급여가 가장 높은 원장님` | 큰 원장님 · 작은 `n%` | b.people docs | 비움 | | 0.18.0 앞 = 도우미 옛 판 |
| c50 | 원장님별 환자·매출 | 글 | 0 | `매출이 가장 많은 원장님` | 큰 원장님 · 작은 금액 | bit doctors | 비움 | | |
| c51 | 원장님별 Block·물리치료 받은 내원 | 수 | ↑ | `신환 가운데 Block 받은` | 합계 줄 first_block ÷ first_n % | bit sunapDoctors · sunap | 채움(병원 합) | | 수납일지 없음 |
| c52 | 원장님별 1회 신환 | 수 | ↓ | `{지지난달} 신환 가운데 한 번만` | 마지막 다 찬 달 한 번만 합 ÷ 신환 합 % | m.people once | 채움 | | |
| c60 | 원장님별 목표 | 글 | 0 | `매출 목표를 채운 원장님` | 큰 `n분 중 m분` | doctor_goals · b · m.people docs | 채움 | | 목표 없음 |
| c53a | 치료 뒤 30일 안에 다시 왔나요? | 수 | ↑ | `치료 받은 환자 가운데` | 첫 묶음 마지막 다 찬 달 30일 안 합 ÷ 모두 % | rx 칸 | 비움 | | 묶음 없음 |
| c53b | 원장님별 신환 재방문 | 수 | ↑ | `30일 안 · 원장님들 평균` | 30일 안 합 ÷ 신환 합 % | rx 칸 | 비움 | | |
| c53c | 원장님별 처방 비교 | 글 | 0 | `원장님끼리 차이가 가장 큰 치료` | 큰 묶음 · 작은 `100건에 a건 · b건` | rx 칸 | 비움 | | 묶음 없음 |
| c53d | 원장님별 총 투여량 | 펼 | – | `의원마다 골라 둔 약의 총 투여량` | [펼쳐 보기] | rx 칸 lines | 비움 | | 0.17.0 앞 = 도우미 옛 판 |
| c55 | 원장님별 신환·재진 치료율 | 수 | ↑ | `신환 가운데 그날 치료 받은` | 첫 묶음 합계 % · title 묶음 이름 | b.people inj | 채움 | | 묶음 없음 |
| c54 | 주마다 주사·도수 받은 비율 | 수 | ↑ | `지난주에 주사 받은 환자` | 첫 묶음 마지막 끝난 주 % · title 묶음 이름과 주 날짜 | b · m.people inj | 채움 | | 묶음 없음 |
| c57 | 원장님별 바쁜 시간 | 글 | 0 | `가장 바쁜 원장님과 시각` | 큰 `{원장님} · n시` · 작은 `하루 n.n건` | b.people hours | 비움 | | |

### 운영·예약 12

| 번호 | 이름 | 꼴 | 방향 | 줄 작은 글 | 칸에 적는 것 | 자료 | 사 | 옛 | 빈칸 까닭(§8 밖) |
|---|---|---|---|---|---|---|---|---|---|
| c70 | 시간대별 접수 | 글 | 0 | `가장 붐비는 때` | 큰 `월요일 10시` · 작은 `하루 n.n건` | bit hours | | | |
| c102 | 환자가 머문 시간 | 수 | ↓ | `접수부터 수납까지 보통` | 첫 종류 가운데값 분(모델이 큰 글에 쓰는 값) | b.ops stays | | | 0.20.0 앞 = 도우미 옛 판 |
| c69 | 요일별 내원 | 수 | ↑ | `하루 평균 내원` | num 건 | 날 | ○ | ○ | |
| c75 | 진료시간 밖 접수 | 수 | 0 | `접수 가운데 진료시간 밖` | 밖 ÷ 접수 % · 작은 `n건` | b.ops · clinic_profiles | | | 진료시간 없음 |
| c76 | 직원 1명이 맡는 접수 | 수 | 0 | `가장 바쁜 시간 하루 평균` | 가장 큰 칸 n.n건 | bit hours · work_* | | | 근무표 없음 |
| c77 | 해마다 같은 달 내원 견주기 | 수 | ↑ | `{지난달}이 작년 {지난달}보다` | ±n% | 날 작년부터 | ○ | ○ | 작년 자료 없음 = 셀 것 없음 |
| c71 | 연휴 앞뒤 날 내원 | 수 | 0 | `연휴 다음 날, 평소 날보다` | ±n% | 날 12달 | ○ | ○ | 연휴 다음 날 5일 미만 = 셀 것 없음 |
| c97 | 예약하고 온 비율 | 수 | ↑ | `내원 가운데` | num % | b.ops appts | | | 예약 없음 |
| c98 | 예약하고 안 와서 놓친 매출 | 수 | ↓ | `안 온 예약으로 놓친 돈(어림)` | num 만 원 | b.ops appts | | | 0.18.0 앞 = 도우미 옛 판 · 예약 없음 |
| c93 | 12달 예약·취소·안 옴 | 수 | ↓ | `{지난달} 예약 가운데 안 온` | 안 옴 ÷ 예약 % | appt_days | ○ | ○ | 예약 없음 |
| c94 | 종류별 예약 | 글 | 0 | `안 온 비율이 가장 높은 예약` | 큰 종류 · 작은 `n%가 안 옴` | appt_days 기간 | ○ | | 예약 없음 |
| c96 | 예약을 며칠 전에 잡나요? | 글 | 0 | `예약을 가장 많이 잡는 때` | 큰 구간(`당일` …) · 작은 `예약의 n%` | b.ops appts lead | | | 예약 없음 |

옛 달에 되는 것: ○ 31개(요약 6 · 매출 12 · 환자 4 · 재방문 2 · 진료·처방 3 · 운영 4). 시험(AC-12510.4)이 이 표의 목록을 그대로 쓴다. ◎ 6개 = c27 c32 c33 c35 c36 c46. `old: 'today'`는 ◎에만, 나머지 되는 카드는 `'month'`다(c72 · c88 · c89 · c9 · c77 · c71 · c93처럼 늘 오늘 기준이지만 날 · 매출 · 예약 숫자만으로 되는 카드도 `'month'`). c16은 저장본을 쓰지 않는다(`snap: false` — 코드 매출 합 + 처방 묶음 + 재고 단가, `collect/revenue.ts` `collectMaterial`). 단가는 지금 단가 하나뿐이라 옛 달도 지금 단가로 셈한다(통계 탭과 같음).

원장님 한 분인 의원의 여덟 장은 `people.single`만 거짓으로 바꾼 `BoardData` 사본으로 같은 `cardModel`을 다시 불러(`view`) 값과 그림을 얻는다. c24는 저장본에 원장님 표가 없어 그 기간 신환(c18 값), c51은 `src.bit.sunap`(병원 합)에서 얻고 그림은 없다. 통계 탭의 모델은 고치지 않는다.

숫자 글 꼴(`fmt`): 만 원 = `fmtMan(버린 만 원) + '만 원'`, 원 = `n,nnn원`, 비율 = `n.n%`, 명 · 건 · 분 · 가지 · 일 = 정수 + 단위, c6 · c27 = `n.n만 원`, c76 = `n.n건`, c7 · c77 · c71 = 앞에 `+`/`−`. 모두 지금 `format.ts`의 버림을 쓴다.

## 8. 빈칸 까닭 (`reasons.ts`)

차례: ① `snap`인 카드인데 `saved = 'none'`, 또는 날 숫자 카드인데 그 기간 날 줄이 0개 → `저장 안 됨` ② 의사랑이고 `uis = false` → `의사랑` ③ 옛 달이고 `old = 'no'` → `옛 달` ④ 카드가 낸 `why` ⑤ 모델 글 표(`NOTE_WHY`).
의사랑 의원은 `saved = 'uisarang'`이라 ①의 저장본 검사에 걸리지 않는다(날 줄도 없을 때만 `저장 안 됨`).

| 모델이 낸 글(`note.title` 또는 `text`의 앞부분) | 까닭 |
|---|---|
| `도우미를 업데이트하면 보여요` · `도우미 프로그램이 옛날 판` | 도우미 옛 판 |
| `의사랑 의원은 셀 수 없어요` | 의사랑 |
| phrase `원장님 한 분`(kind ok) | 원장님 한 분 |
| `비트 PC에서 불러오면 보여요` · `이 기간 숫자가 아직 없어요` · `저장된 숫자가 아직 없어요` · `이 기간에 셀 자료가 없어요` · `자료 없음` | 저장 안 됨 |
| `{달}에 적은 목표가 없어요` · 주 목표 없음 · 원장님 목표 없음 | 목표 없음 |
| 광고비 · 진료시간 · 근무표 · 재고 단가 · 예약 · 수납일지 · 묶음이 없다는 글 | 그 이름의 까닭 |
| 그 밖(이 기간에 신환이 없어요 · 비교할 자료가 없어요 …) | 셀 것 없음 |

시안 여섯은 `WHY_LONG` 고정 글, 새 아홉은 긴 글 = 모델 글(제목 + 글)이고 카드가 스스로 낸 까닭이면 `WHY_LONG`의 짧은 풀이다. 시험은 일곱 모델 파일마다 빈 상태를 모두 만들어 표에 없는 글이 나오면 실패한다.

## 9. 가운데값 · 높음/낮음 · 줄 세우기 (`math.ts`)

- **늦은 저장본(`late`)**: 저장본의 끝 날이 고른 기간의 끝보다 이른 의원의 `snap` 칸, 그리고 달 조각의 끝 달이 지난달이 아닌 의원의 `months` 칸(c32 · c33 · c35 · c36 · c46). 숫자와 글은 그대로 두고 흐리게만 하며, 아래 셈 셋(가운데값 · 높음/낮음 · 줄 세우기의 높고 낮음)에서 없는 것으로 친다.
- 늦음 판정은 '끝 날 < 고른 기간의 끝'이다. 통계 탭의 `isStale`과 7 · 30 · 90일 · 지난달 · 12달 · 올해 누적에서 답이 같다. 다른 곳은 하나: 지난달보다 앞 달은 `isStale`이 '지난달 말일까지 저장했나'를 봐서 그 달이 말일까지 다 찬 저장본도 오래됐다고 하지만, 숫자는 그 달을 다 센 것이라 여기서는 늦지 않은 것으로 둔다(시안의 2026년 9월까지만 저장한 의원이 9월에 보통 숫자로 나오는 것과 같음).
- 가운데값은 버리기 전 값으로 셈하고 `fmt`로 적는다. 늦지 않은 값이 둘 이상일 때만.
- 높음/낮음은 늦지 않은 칸끼리 **화면 글자**로 견준다: 값이 둘 이상 · 가장 큰 값 글과 가장 작은 값 글이 다름 · 그 글이 하나뿐. 세 곳 가운데 두 곳이 같은 최고면 최고 표시는 없고 최저만 붙는다.
- 줄 세우기는 세 무리: ① 늦지 않은 숫자(값으로, 같으면 이름 차례) ② 흐린 숫자(이름 차례) ③ 숫자 없는 칸 · 읽는 중 · 못 읽음(이름 차례). 높은 차례든 낮은 차례든 무리 차례는 같다. 옛 세 표의 차례는 바꾸지 않는다.

## 10. 표 모양 (`StatsTable`)

- 표 둘: 눈에 보이는 머리 표(`aria-hidden`, 누를 것 없음) + 본문 표(`aria-label = 통계 나란히 보기 · {탭}`). 본문 표는 안 보이는 `thead`(`sr-only`)에 `scope="col"` 의원 이름을 두고, 줄 머리는 `th scope="row"`, 묶음 줄은 `th scope="rowgroup"`이다. 두 표 모두 `table-layout: fixed`와 같은 `colgroup`.
- 너비: 이름 244px · 가운데값 112px · 의원마다 139px 이상 → 표 너비 `max(100%, 356px + N × 139px)`. 의원 10곳 = 1,746px라 1440 화면에서 표 칸만 밀린다. 30곳이어도 한 탭에 많아야 16줄이다.
- 붙는 것: 바로가기 102px(지금 자리) → 머리 표 155px → 이름 칸 `left: 0` · 가운데값 칸 `left: 244px`. 본문 표 칸만 `overflow-x: auto`이고 머리 표는 `overflow: hidden`으로 두고 `scrollLeft`를 따라 맞춘다.
- 색은 토큰만: 내 의원 열 · 줄 세운 줄은 `accent-soft` 계열, 높음/낮음은 `positive-soft` / `negative-soft` / `st-h0` + `st-muted`, 끝 묶음은 `st-muted`(시안의 `#F6F9FF` · `#7A8799`는 쓰지 않고 가장 가까운 토큰).
- 흐린 칸: 큰 글 · 작은 글을 `st-muted`로, 굵기는 보통. title은 `{M월 D일}까지 저장된 숫자`(그 칸이 쓴 저장본의 끝 날)이고, 화면 읽기에는 칸 글 뒤에 날짜 칩과 같은 글(`12/8까지`)을 `sr-only`로 붙인다. 다른 표시(`높음` · `낮음`)는 붙지 않는다.
- 의원 머리 칸: 이름 → 칩 줄(상태 칩 하나 + 날짜 칩 `12/8까지`). 날짜 칩은 눈에 보이는 글이고 색은 통계 화면의 옅은 노랑(`warning-soft` 바탕 · `st-warn-ink` 글자)이라 '아쉬운 쪽' 주황과 헷갈리지 않는다. 칩의 날 = 고른 기간 저장본이 늦으면 그 끝 날, 아니고 지금 탭에 흐린 달 조각 칸이 있으면 달 조각의 끝 날. 139px 안에서 칩은 줄을 바꾼다.
- 탭 일곱은 `role="tablist"`(이름 `통계 탭`, 왼쪽 · 오른쪽 화살표 키). 의원 이름은 시안처럼 두 줄(`정형외과의원` 앞에서 끊음).

## 11. 펼친 줄 · 같은 눈금 (`OpenRow`)

- 표 줄 하나(`colSpan` 모두)이고 안쪽은 `position: sticky; left: 0`, 너비는 표 칸의 보이는 너비(ResizeObserver → CSS 변수 `--cw`). 카드는 `repeat(auto-fill, minmax(266px, 1fr))`.
- 그림은 통계 탭 `Viz`(거르기 · 고르기 손잡이 없음). 서버를 읽거나 쓰는 부품 열쇠 `c85` · `c43` · `c53b:lines` · `c53d:lines` · `c102`는 `mode="report"`(지금 받는 HTML 길 = fallback 표)로 그린다. 그려도 되는 custom 열쇠는 목록으로 두고, 목록에 없는 열쇠가 새로 생기면 시험이 실패한다.
- c43은 모델의 `data.rows`에서 그 의원 `rx_picks` 차례대로 뽑아 표로 만든다(지금 부품과 같은 고르기, 없는 처방은 `0건`).
- 흐린 칸의 의원도 펼친 카드는 그대로 나오고(이름 옆에 날짜 칩) 공통 눈금 셈에는 넣는다 — 빼면 그 의원 막대가 칸 밖으로 나갈 수 있다.
- `commonScale`: 종류가 같은 것끼리 — 막대 · 쌓은 막대 · 증감 막대 · 칸 그림 · 가로 막대(`row.max`가 있는 비율 줄은 그대로)는 가장 큰 값, 선 · 작은 선은 가장 큰 값과 작은 값. 표 · 문장 · 도넛 · 채운 막대 · 네 칸 · custom은 맞추지 않는다.
- 부품은 선택 칸 `scale`이 있으면 자기 자료의 최대 대신 `scale.max`(선은 `min`도)를 넣고, 여유(막대 1.06배 등)는 지금 셈 그대로다. 없으면 지금과 같다 → 통계 탭 · 보고 · 받는 HTML은 바뀌지 않는다. `public/board-viewer.js`는 빌드 때 `scripts/build-board-viewer.mjs`가 저절로 만들어 손댈 것이 없다(커밋하지 않는 파일, 확인함).

## 12. 상태

- 의원마다 `wait` → `ready` | `failed`. 한 의원의 읽기 가운데 하나라도 실패하면 그 의원은 `failed`다(반쪽 숫자를 보이지 않음). [다시 불러오기]는 실패한 의원만, 기억에 있는 조각은 다시 읽지 않는다.
- `missing`(함수 없음)은 첫 의원에서 알면 더 부르지 않고 새 표 자리에 안내만 둔다. 옛 세 표는 `useCompareData`가 따로 읽으므로 영향이 없다.
- 늦은 저장본은 실패가 아니다: 머리 칸 날짜 칩 · 흐린 칸 · 표 아래 풀이 한 줄(흐린 칸이 하나라도 있을 때만)로 알린다.
- 관리자가 아닌 사람은 이 화면에 들어오지 못한다(지금 페이지 문지기 그대로).
- 보는 중 브라우저 거르기 목록(`VIEW_READ_RPCS`)에는 새 함수를 넣지 않는다. 관리자 화면(`/admin` 아래)의 요청은 거르지 않고(확인함), 다른 화면에서는 부르지 않는다 — `admin_memo_auto_list`와 같은 판단.

## 13. 바뀌는 지금 파일

- `useCompareData.ts`: `side`(옛 나란히 보기 자료)를 빼고 종류 열둘만 읽는다 — stats_days · stats_months · stats_rx_groups · stats_goals · sales_days · sunap_days · calendar_counts · clinic_emr · uis_periods · staff_members · staff_pay · staff_settings. 고르기 상태는 `{ region, span, off }`.
- 지우는 파일: `CompareStats.tsx` · `CompareCells.tsx` · `statsInput.ts` · `ComparePickers.tsx`와 그 시험 넷. `lib/admin/compare/uis.ts`의 `uisGroupQty`(옛 파일만 씀)도 지운다.
- `src/components/stats/viewSums.test.ts`는 옛 `compareStatsInput`과 맞춰 보는 시험 하나만 뺀다(비교가 이제 통계 탭과 같은 모으기를 쓰므로 AC-12506.1이 그 일을 한다). 나머지는 그대로.
- 지우는 파일을 글이나 import로 가리키는 시험(grep으로 모두 찾음): `RankTable.test.tsx`의 '폰 전용 모양 없음' 파일 목록이 `ComparePickers.tsx`를 글로 읽음 → TASK-20이 `stats/Picks.tsx`로 바꿈(지우는 TASK-21보다 앞 Phase) · `viewSums.test.ts`가 `statsInput`을 import → TASK-21 · `useCompareData.test.tsx` → TASK-21. `ComparePage.test.tsx`가 글로 읽는 것은 남는 파일 둘뿐이고, `CompareStats.test.tsx`(옛 명세 글을 읽음)는 함께 지운다.

## 14. 위험 · 확인하지 못한 것

- **실제 저장본 크기 · 걸리는 시간**을 재지 못했다. board 한 줄 한도는 1MB이고 자른 뒤 크기는 모른다. 서버가 큰 jsonb를 풀어 자르는 시간도 짐작이다. → 배포 뒤 첫날 관리자 화면에서 탭마다 몇 초인지 본다. 느리면 달 조각을 펼칠 때만 읽게 줄인다.
- 너무 오래 걸리는 부름은 Supabase가 끊는다(짐작: 8초). 의원 하나 · 열쇠 하나씩 부르고 `months`만 12줄이다. 끊기면 그 의원만 `못 읽음`이다.
- `rx_codes` 합을 마지막 날 줄에 넣는 길은 처방 카드가 기간 합만 쓴다는 것에 기댄다. AC-12506.1이 깨지면 처방 줄이 든 날 종류를 하나 더한다.
- 옛 도우미 판은 판 번호가 서버에 없어 '답에 그 칸이 있는지'로만 안다. 그래서 옛 판인데 `저장 안 됨`으로 보일 수 있다(통계 탭 보는 중과 같음).
- 의원마다 저장한 날이 달라 저장본의 끝 날이 다를 수 있다 → 날짜 칩 · 흐린 칸 · 견주는 셈에서 빼기(§9).
- **날 숫자 · 매출도 늦을 수 있다**: 저장본과 달리 이 둘이 며칠 늦은 의원은 흐리게 하지 않는다(정한 범위가 저장본). 그 의원의 최근 7일 매출은 빠진 날만큼 적게 나온다. c101(빠진 자료)로도 양쪽 다 없는 날은 드러나지 않는다. 써 보고 문제가 되면 '마지막 저장된 날 < 기간 끝'도 같은 길(`late`)로 넣는다.
- 최근 12달은 통계 탭 저장본 규칙 그대로 '이번 달을 넣은 12달 − 이번 달' = 다 찬 열한 달이고, 견주는 앞 기간은 작년 같은 **12달 전체**다. 그래서 날 숫자로 세는 카드의 변화(신환 수 · 내원 · c42 · c87)는 열한 달과 열두 달을 견준 값이다(매출 카드는 통계 탭 셈이 달을 맞춰 뺌). 통계 탭 보는 의원 화면과 같은 값이라 여기서 고치지 않았다.

## 15. ADR 초안 (번호는 합칠 때 정함)

### ADR-0XX: 의원 비교에 통계 카드 89개 — 저장본을 조각으로 잘라 주는 관리자 읽기 함수 둘, 셈은 통계 탭 그대로
**맥락**: 2026-12-12 사용자: "우리웹앱 의원비교있잖아 통계에 있는거 다 비교할수있게해"(`specs/compare-all`). 지금 비교는 카드 일곱 줄이고, 나머지 숫자는 의원마다 저장본(`stats_snapshots`)에 있지만 관리자가 여러 의원 것을 읽는 길이 없다. 저장본은 의원 하나 · 기간 하나에 많게는 2.4MB다.
**결정**: 관리자만 부르는 정의자 읽기 함수 `admin_snapshot_rows`(저장본에서 고른 칸 · board 탭 조각만)와 `admin_compare_rows`(날 숫자 가볍게 · 작은 표, 종류 열둘)를 더한다. `admin_rows`와 같은 문지기(관리자 · 승인 의원 · 30곳 · 날 한도)이고 이름 · 전화 · 차트번호 · 환자 줄 · 직원 이름 · 시행자 나눔을 주지 않는다. 앱은 받은 줄로 통계 탭과 같은 `BoardSources`를 만들어 같은 모으기 · 모델을 부르고, 카드마다 '표 한 칸 값'만 새로 정한다. 탭을 열 때 그 탭 조각만(조각 하나 = 부름 하나), 세 의원씩, 화면을 닫을 때까지 기억한다. 저장본의 끝 날이 고른 기간 끝보다 이른 의원은 숫자를 흐리게 두고 가운데값 · 높낮이에서 뺀다. 그림 눈금은 그리기 부품의 선택 칸으로 의원끼리 맞춘다.
**이유**: 식을 하나로 두면 통계 탭과 숫자가 늘 같다. 저장본을 통째로 읽으면 30곳에 수십 MB라 조각으로 잘라야 한다. 함수 한 쌍이면 권한 시험도 한 자리다.
**대안**: 저장본을 통째로 읽고 앱에서 자르기 — 너무 큼. 비교용 요약 표를 새로 저장 — 도우미 · 저장 길이 바뀌고 옛 저장본은 빈다. 서버에서 카드 값까지 셈하기 — 식이 두 벌이 된다. 처방 묶음 짝짓기 — 써 보고 정하기로 함.
**트레이드오프**: 자른 조각이 카드가 쓰는 칸과 어긋나면 숫자가 빈다(통째와 조각을 견주는 89개 시험으로 막음). 카드가 새로 생기면 칸 정의도 하나 써야 한다(목록 시험이 알림). 의사랑 의원은 22개만, 12달이 넘은 달은 37개만 나온다. 최근 12달 · 올해 누적은 의원끼리 같은 날까지 세려고 지난달 말일로 잘라, 통계 탭(매출은 어제까지)과 매출 숫자가 다를 수 있다.

`ADR-047`에 더할 줄: **바뀜(ADR-0XX)**: '통계 나란히 보기'는 통계 탭 카드 89개 표가 되고, 읽는 함수 둘(`admin_snapshot_rows` · `admin_compare_rows`)이 더해진다.
`ADR-061`에 더할 줄: **바뀜(ADR-0XX)**: 관리자 의원 비교가 저장본의 bit · rx · wide · board 조각을 정의자 함수로 읽는다(저장 모양 · 저장 길은 그대로).
