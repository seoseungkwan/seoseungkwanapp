import type { BoardData, BoardSources } from '@/components/stats/board/collect'
import type { BoardItem, CardModel, ItemId } from '@/types/statsBoard'

// 의원 비교 '통계 나란히 보기'의 공통 모양(spec compare-all design.md §3). 타입만 둔다

/** 좋은 방향: 1 = 높을수록 좋음 · -1 = 낮을수록 좋음 · 0 = 좋고 나쁨 없음 */
export type Dir = 1 | -1 | 0

/** 빈칸 까닭 열다섯(차례 = 표 아래 글 차례). 앞 여섯은 시안, 뒤 아홉은 더한 것 */
export type Why =
  | '저장 안 됨'
  | '의사랑'
  | '옛 달'
  | '도우미 옛 판'
  | '원장님 한 분'
  | '90일 뒤 셈'
  | '목표 없음'
  | '광고비 없음'
  | '진료시간 없음'
  | '근무표 없음'
  | '재고 단가 없음'
  | '예약 없음'
  | '수납일지 없음'
  | '묶음 없음'
  | '셀 것 없음'

/** 화면에 그릴 칸 하나. late = 늦은 저장본에서 나온 값(흐리게 그리고 견주는 셈에서 뺀다) */
export type Cell =
  | { kind: 'num'; value: number; text: string; small: string | null; title: string | null; late: boolean }
  | { kind: 'text'; big: string; small: string | null; title: string | null; late: boolean }
  | { kind: 'open' } // 펼쳐 보기
  | { kind: 'none'; why: Why; long: string }
  | { kind: 'wait' }
  | { kind: 'failed' }

/** 그 의원이 골라 둔 처방(c43) */
export type RxPickRow = { code: string; name: string }

export type CellInput = { item: BoardItem; data: BoardData; model: CardModel; src: BoardSources; picks: readonly RxPickRow[] }

/** 카드 하나가 낸 값. null = 모델이 낸 글로 까닭을 찾는다(reasons.ts) */
export type CellOut =
  | { kind: 'num'; value: number; small?: string; title?: string }
  | { kind: 'text'; big: string; small?: string; title?: string }
  | { kind: 'why'; why: Why; long?: string }
  | null

/** 줄 작은 글에 넣는 달 이름: last '11월' · before '10월'(오늘 기준) · goal '이번 달'|'11월' · prevName '앞 달' */
export type NoteWords = { last: string; before: string; goal: string; prevName: string }

export type CardSpec = {
  id: ItemId
  shape: 'num' | 'text' | 'open' | 'skip'
  dir: Dir
  /** 줄 이름 아래 작은 글 */
  note: (words: NoteWords) => string
  /** num만. 가운데값과 칸이 같은 함수를 쓴다 */
  fmt?: (value: number) => string
  /** 끝 묶음(c101 · c92) */
  tail?: true
  /** 고른 기간 저장본이 있어야 하나 */
  snap: boolean
  /** 오늘 기준 달 조각만 쓰는 카드 다섯(c32 · c33 · c35 · c36 · c46) */
  months?: true
  /** 옛 달에 되나: 안 됨 · 날 숫자로 됨 · 오늘 기준이라 됨 */
  old: 'no' | 'month' | 'today'
  /** 의사랑에서 되나 */
  uis: boolean
  /** 원장님이 한 분일 때 */
  single?: 'show' | 'blank'
  cell: (input: CellInput) => CellOut
  /** 펼친 카드에 그릴 모델(없으면 model 그대로) */
  view?: (input: CellInput) => CardModel
}

export type CompareHospital = { id: string; name: string; own: boolean; region: string }

/** 고른 기간 저장본. uisarang = 의사랑 의원인데 할 수 있는 것 표가 든 저장본이 없음(있으면 ready) */
export type SavedState = 'ready' | 'none' | 'old' | 'uisarang'

/**
 * savedEnd = 고른 기간 저장본의 끝 날(asOf, 없으면 null),
 * monthsEnd = 달 조각 가운데 말일까지 다 찬 가장 새 달의 말일(없거나 안 읽었으면 null)
 */
export type CompareSource = {
  src: BoardSources
  picks: readonly RxPickRow[]
  saved: SavedState
  savedEnd: string | null
  monthsEnd: string | null
}

export type HospitalState = { kind: 'wait' } | { kind: 'failed' } | ({ kind: 'ready'; data: BoardData } & CompareSource)

export type TableCell = { hospitalId: string; cell: Cell; end: 'high' | 'low' | null; tone: 'good' | 'bad' | 'flat' }
/** how = 의사랑 의원이 있어 [?] 글이 비트 글과 다를 때만(없으면 item.how) */
export type TableRow = { spec: CardSpec; item: BoardItem; note: string; how?: string; mid: string | null; cells: TableCell[] }

/** 의원 머리 칸. until = 날짜 칩 글('12/8까지') */
export type HospitalHead = {
  hospitalId: string
  chip: '내 의원' | '못 읽음' | '저장 안 됨' | '의사랑' | '도우미 옛 판' | null
  until: string | null
  title: string | null
}
