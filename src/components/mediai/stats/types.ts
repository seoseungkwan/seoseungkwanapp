import type { AnySpan } from '@/components/admin/compare/stats/period'
import type { Recent } from '@/lib/mediai/numbers/days'
import type { AskHospital, Heard } from '@/lib/mediai/numbers/types'
import type { DateRange } from '@/types/dates'
import type { ItemId, RxPick } from '@/types/statsBoard'

// MediAi에서 통계 89개 묻기의 모양(spec mediai-stats design.md 2절). 질문 → StatsAsk(read.ts) → StatsWhen(when.ts) → Look(match.ts) → Told(tell.ts · answer.ts)

/**
 * 견주는 말이 가리킨 것. cmp만으로는 '지난달보다'와 '10월보다'를 가를 수 없어 따로 둔다(바로 앞 기간이 아니면 when.ts가 막는다).
 * DateRange = 그 말의 날짜(지난달보다 → 지난달, 작년 11월보다 → 작년 11월) · 'day' · 'week' · 'month' = 전일 · 전주 · 전월 대비 ·
 * 'before' = 무엇이라고 적지 않음(앞 기간보다)
 */
export type Than = DateRange | 'day' | 'week' | 'month' | 'before'

export type StatsAsk = {
  kind: 'stats'
  hospitals: AskHospital[]
  card: ItemId
  /** 적은 날짜(없으면 null → 지난달). 견주는 말의 날짜는 넣지 않는다(than) */
  days: DateRange | null
  /** '최근 N…'으로 적었으면 그 길이(findDays의 recent 그대로) */
  recent: Recent | null
  cmp: 'prev' | 'yoy'
  /** 견주는 말이 없거나, 날짜 없이 '작년보다' · '작년 같은 때보다'로만 적었으면 null */
  than: Than | null
  /** 병원 자료를 읽은 뒤 맞출 말(화요일 · 나래봄 · 충격파 · MT200) */
  words: string[]
  /** 날마다 적힌 표의 줄까지 */
  daily: boolean
  /** 오타를 고쳐 읽은 말. 답 맨 끝에 적는다 */
  heard: Heard[]
}
/** 숫자 대신 정해 둔 글 */
export type Say = { kind: 'say'; text: string }
/** null = 통계 질문이 아니다(메뉴얼로) */
export type StatsRead = StatsAsk | Say | null

/**
 * span = 읽을 기간, note = 'lastMonth'면 날짜를 적지 않아 지난달로 답했다고 알린다.
 * months = 달마다 적힌 표에서 고른 달('YYYY-MM', 옛 달부터). 비어 있으면 카드 통째다. 들어 있으면 큰 숫자 · 풀이는 빼고 그 달 줄(c52 · c53a는 그 달 칸)만 보인다
 */
export type StatsWhen = { span: AnySpan; note: 'none' | 'lastMonth'; months: string[] } | Say

/** 카드 하나를 보는 눈: 표 줄 고르기 + 원장님 · 처방 거르기 */
export type Look = {
  rows: string[]
  doc: { code: string; name: string } | null
  rx: { pick: RxPick; name: string } | null
  heard: Heard[]
}
/** 답 글과 찾은 곳(정해 둔 글이면 null) */
export type Told = { text: string; found: string | null }
