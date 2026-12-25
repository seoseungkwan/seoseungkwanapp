// 통계 탭 관점별 정리 공용 타입(spec stats-board design.md §1·§6). 항목 목록(registry) · 모으기(collect) · 모델(models) · 카드 틀 ·
// 보고 탭 · 받는 HTML이 같이 쓴다. 카드에 실리는 값은 합계뿐이다 — 차트번호 · 환자 이름 · 생년월일 · 주소 · 환자별 날짜 줄은 없다

// ── 항목 목록 ─────────────────────────────────────────────

export type BoardTabId = 'summary' | 'revenue' | 'patients' | 'retention' | 'rx' | 'people' | 'ops'
export type BoardViewId = BoardTabId | 'deep' | 'report'
export type ItemId = string // 'c1'~'c101' · 'c53a'~'c53d' · 'cRX'
export type ItemSize = 'S' | 'M' | 'L'
// a 이미 있음 · b저장 저장된 숫자로 브라우저가 셈 · b비트 비트 PC 자료로 · b 새로 셈 · c 도우미·서버 고침 · d 비트 칸 확인
export type ItemStatus = 'a' | 'b저장' | 'b비트' | 'b' | 'c'
// 자료 출처 다섯 가지(notes 이름은 registry SOURCE_NAME)
export type ItemSource = 'saved' | 'web' | 'server' | 'helper'
// view = 보는 기간을 따름(회색 꼬리표). 나머지는 기간이 정해진 카드(노란 꼬리표)
export type PeriodKind = 'view' | 'year' | 'm12' | 'nextMonth' | 'week' | 'goalMonth' | 'lastMonthNew' | 'm6' | 'w5' | 'y3'
export type BoardItem = {
  id: ItemId
  cat: string // 목록 번호(stats-catalog.md) — '72' · '21+78' · '새'
  tab: BoardTabId
  group: string // BoardGroup.id
  title: string
  size: ItemSize
  status: ItemStatus
  source: ItemSource
  rx: boolean // 처방별로 나눌 수 있음
  doc: boolean // 원장님별로 나눌 수 있음
  bit: boolean // 보고 체크 목록의 초록 '비트' 꼬리표
  period: PeriodKind
  how: string // [?] '어떻게 세나요?' 글
  lowerIsBetter: boolean
}
export type BoardGroup = { id: string; tab: BoardTabId; name: string }
export type TemplateId = 'monthly' | 'weekly' | 'marketing' | 'sentence' | 'monthreport' | 'injweek'
export type BoardTemplate = { id: TemplateId; name: string; per: 'this' | 'last'; items: readonly ItemId[] }
// 위 4칸: 어느 카드 모델의 어느 값(pick = 'num'이면 모델 num, 아니면 그 카드가 내놓는 칸 이름)
export type SummaryCell = { name: string; item: ItemId; pick: string }

// ── 거르기 ───────────────────────────────────────────────

export type RxPick = { kind: 'all' } | { kind: 'group'; key: string } | { kind: 'code'; code: string }
/** 원장님 탭 묶음 고르기(REQ-10053): 카드 id → 고른 처방 묶음 이름(차례는 쓰지 않음 — 모델이 목록 차례로 놓음) */
export type GroupPicks = Readonly<Partial<Record<ItemId, readonly string[]>>>
/**
 * skip = 원장님 체크 칸에서 뺀 원장님 이름(REQ-10044, 없음 = 빈 목록). 원장님 줄 · 이름표 · 문장만 빼고 병원 숫자는 그대로.
 * picks = 묶음 고르기 기억(REQ-10053, c55 · c54 모델만 읽음). 고른 카드가 없으면 칸이 없다
 */
export type BoardCtx = { doc: string | null; rx: RxPick; cmp: 'prev' | 'yoy'; skip?: readonly string[]; picks?: GroupPicks }
/** 탭 그림의 고르기 자료(REQ-10053): 목록(이름 · 이 기간 없음) · 고른 이름(목록 차례) */
export type GroupPick = { card: ItemId; items: { name: string; none: boolean }[]; chosen: string[] }
/** 고르기 손잡이: 카드 · 새 고른 이름(목록 차례) · 그 목록의 고를 수 있는 이름(none 아님 — 이 기간 없음 이름은 넣지 않음) */
export type OnGroupPick = (card: ItemId, chosen: string[], all: string[]) => void

// ── 카드 모델 ─────────────────────────────────────────────

export type NumUnit = '건' | '명' | '원' | '만원' | '%' | '분' | '일' | '회' | '시간' | ''
export type Num = { value: number; unit: NumUnit; digits: 0 | 1 }
/** now = 비율 변화의 이번 값(큰 숫자가 없는 칸도 '앞%→이번%'로 쓰게, AC-10037.1). 넘긴 now가 있으면 그것이 이긴다 */
export type Delta = { abs: number; pct: number | null; unit: NumUnit; rate: boolean; better: 'up' | 'down'; now?: number } | null
export type TableModel = {
  head: string[]
  rows: (string | number | null)[][]
  lefts: number[]
  rowKeys?: string[]
  children?: Record<string, (string | number | null)[][]>
  /** 칸 글을 첫 ' · '에서 두 줄로 그림(AC-10049.1 · AC-10049.2). 이 표는 값 칸이 모두 0 · – 인 줄도 접지 않는다. 표 글 · 복사는 한 줄 그대로 */
  split?: boolean
  /** 칸 풍선(td title), rows와 같은 모양 — null · 빈 글이면 풍선 없음(AC-10049.3) */
  tips?: (string | null)[][]
}
export type Viz =
  | { kind: 'spark'; values: (number | null)[]; partialLast: boolean }
  // prev = 비교할 쪽 값(labels와 같은 자리, 회색 막대) · 범례 이름(spec stats-compare REQ-12609)
  | { kind: 'bars'; labels: string[]; values: (number | null)[]; unit: NumUnit; partialLast: boolean; color?: string; prev?: { name: string; nowName: string; values: (number | null)[] } }
  // keepNames = 좁을 때 이름을 끊지 않음(AC-10049.6). pairNames · 줄 prev = 비교할 쪽(줄 아래 얇은 회색 막대, 그쪽에 없는 이름은 null, stats-compare)
  | { kind: 'hbars'; rows: { label: string; value: number; text: string; max?: number; prev?: { value: number; text: string } | null }[]; keepNames?: boolean; pairNames?: [prev: string, now: string] }
  | { kind: 'lines'; labels: string[]; series: { name: string; values: (number | null)[] }[]; unit: NumUnit }
  | { kind: 'stack'; labels: string[]; series: { name: string; values: number[] }[]; prev?: { name: string; values: (number | null)[] } } // prev = 비교할 쪽 합계(회색 하나)
  // 두 줄 막대(stats-compare AC-12609.1): [비교할 쪽, 보는 쪽] 차례. value null = 비교할 값 없음('–'). wide · parts · legend = 카드 폭 두 줄(c19 하루: 줄을 종류로 나눔)
  | { kind: 'pair'; rows: { name: string; value: number | null; text: string; parts?: number[] }[]; wide?: true; legend?: string[] }
  | { kind: 'donut'; parts: { name: string; value: number }[] }
  | { kind: 'heat'; rows: string[]; cols: string[]; cells: (number | null)[][]; unit: NumUnit; docRows?: boolean } // docRows = 줄 머리가 원장님 이름(AC-10049.5)
  // charts = 줄 열쇠(rowKeys)마다 묶음 그래프(42, stats-restore AC-17705.1). 통계 탭 · 의원 비교 카드(stats 모드)만 줄을 눌러 열고, 보고 미리 보기 · 받는 HTML은 표만
  | { kind: 'table'; table: TableModel; sortable: boolean; expandable: boolean; clickRows: boolean; charts?: Record<string, GroupChart> }
  | { kind: 'progress'; rows: { label: string; value: number; goal: number; unit: NumUnit }[] }
  | { kind: 'waterfall'; steps: { label: string; value: number }[] }
  | { kind: 'stat4'; cells: { label: string; num: Num; delta: Delta }[] }
  | { kind: 'list'; rows: { dir: 'up' | 'down' | 'flat'; text: string; pct: number | null }[]; foot: string } // flat · 버려서 0 = 화살표 없이 '– 0', pct null = 앞 값 0(비율 없음)
  | { kind: 'tabs'; tabs: { name: string; viz: Viz; note?: string }[]; pick?: GroupPick } // 카드 안 탭(21 전체|신환 등). note = 그 칸을 고르면 그림 아래 작은 글(31, REQ-10030). pick = 묶음 고르기(c55 · c54만, REQ-10053)
  | { kind: 'custom'; key: string; data: unknown; fallback: TableModel } // 탭 특수 부품. 받는 HTML은 fallback 표
  | { kind: 'sentences'; rows: { text: string; tone: 'good' | 'bad' | null; sub: string | null }[] } // 쉬운 문장 줄(REQ-10035): 앞 점 색 + 글, 아래 작은 글
/** 그래프 칸(stats-restore AC-17705.5): 일별 · 주별(월요일 시작) · 월별 */
export type BoardGrain = 'day' | 'week' | 'month'
/**
 * 42 묶음 그래프 칸 하나(stats-restore AC-17705.3). label = 아래 칸 이름(`M/D` · `M월`), long = 숫자 표 · 풍선 글(`11월 2일 (월)` · `11월 2일 – 11월 8일` · `2026년 11월`).
 * 건수 = newCount + returning, patients = 그 칸 날들 총환자 합, before = 비교 기간 같은 차례 칸 건수(없으면 null), partial = 빗금 칸. 날짜 글(YYYY-MM-DD)은 담지 않는다.
 * 칸 이름을 prev로 하지 않는다 — 'prev' 칸은 두 쪽 나란히 보기(stats-compare)의 비교할 쪽 그림 자료라 base 없는 카드에 없어야 한다(AC-12611.2 시험)
 */
export type GroupChartCell = { label: string; long: string; newCount: number; returning: number; patients: number; before: number | null; partial: boolean }
/** 42 묶음 그래프 한 묶음: 칸 · 진료한 날(총환자 > 0인 날) · 기간 이름(요약 줄 `{name} 합계`) · 비교 이름(회색 막대 글 · 숫자 표 칸) */
export type GroupChart = { grain: BoardGrain; cells: GroupChartCell[]; openDays: number; name: string; prevName: string }
// 원장님 탭 특수 부품 자료(REQ-10049, design.md §32 '타입'). 모델(models/people.ts)이 만들고 custom/people.tsx가 그린다 —
// 모델이 React 파일을 부르지 않게 타입은 여기. 받는 HTML은 부품 대신 fallback 표를 그린다
/** 'c55:rates' 칸: 글(`27.5%` · `–`) · 막대 값(0~100, 없으면 null) · 풍선(없으면 null) */
export type RateCell = { text: string; value: number | null; tip: string | null }
/** 'c55:rates' 자료: 원장님 줄들 뒤 맨 아래 `병원 전체`(total 참) 줄, 칸은 신환(fresh) · 재진(again) */
export type RatesData = { rows: { name: string; total: boolean; fresh: RateCell; again: RateCell }[] }
/** 'c60:goals' 칸: 글(`{n}%` · `–`) · 풍선(없으면 null) · 목표를 채웠나(초록) */
export type GoalCell = { text: string; tip: string | null; good: boolean }
/** 'c60:goals' 자료: 원장님 줄마다 내원 · 신환 · 매출 칸 */
export type GoalsData = { rows: { name: string; visits: GoalCell; newPatients: GoalCell; revenue: GoalCell }[] }
/** tone 'need' = 넣을 엑셀이 모자라 아직 못 보는 카드(카드 틀이 노란 글 상자로 그림, specs/uis-merge design.md §5-2). 없으면 지금 까닭 한 줄 */
export type BoardNote = { title: string; text: string; tone?: 'need' }
export type CardModel =
  | {
      kind: 'ok'
      num: Num | null
      phrase: string | null
      delta: Delta
      viz: Viz | null
      alt: Viz | null
      compare: string | null
      table: TableModel
      tags: string[]
    }
  | { kind: 'dim'; why: 'rx' | 'doc' } // 거르기를 따를 수 없음 → 흐리게 + 꼬리표
  | { kind: 'empty'; note: BoardNote } // 자료 없음 · 옛 도우미 · 의사랑

// ── 기간 ─────────────────────────────────────────────────

export type BoardPeriodKey = 'q7d' | 'q30d' | 'q90d' | 'q12m' | 'this' | 'last' | 'ytd' | `m${string}` | 'custom'
export type BoardPeriod = {
  key: BoardPeriodKey
  name: string
  range: { from: string; to: string }
  prev: { from: string; to: string } | null
  prevName: string
  yoy: { from: string; to: string } | null
  partial: boolean
  savedAt: string | null
  today: string
  /** 하루 · 한 주 · 한 달 · 한 해로 볼 때(spec stats-compare · stats-restore AC-17704.7): prev가 고른 상대이고 카드가 두 쪽을 나란히 보인다 */
  span?: 'day' | 'week' | 'month' | 'year'
  /** 여러 날을 '작년 같은 때'와 볼 때: prev가 작년 같은 날짜다 */
  vs?: 'year'
  /** 그래프 칸을 고른 값(stats-restore AC-17704.6 — 보기 계획이 채움). 없으면 기간 길이로 정한다(board/grain.ts graphGrain) */
  grain?: BoardGrain
}

// ── 새 서버 표(design.md §6) — 칸 이름은 앱 모양(camelCase), DB 칸으로 바꾸는 것은 저장 모듈만 ──

/** stats_report_templates: 틀 하나에 저장한 항목 차례 */
export type SavedTemplate = { tpl: TemplateId; items: ItemId[] }
/** stats_ad_costs: 달('YYYY-MM')마다 광고비(원) */
export type AdCost = { month: string; amount: number }
/** stats_doctor_goals: 달 · 원장님 코드마다 내원 · 신환 · 매출 목표(빈 칸 = null) */
export type DoctorGoal = { month: string; doctor: string; visits: number | null; newPatients: number | null; revenue: number | null }
/** stats_group_goals: 묶음 열쇠(통계 탭 groupKey)마다 주(월–토) 목표 건수 */
export type GroupGoal = { grp: string; weekly: number }
/** stats_peer_medians(p_key): 지표마다 다른 병원 가운데값과 병원 수(병원 이름 · id 없음) */
export type PeerMedian = { metric: string; median: number; n: number }
