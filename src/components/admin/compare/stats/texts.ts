import { monthText, type Span } from './period'

// 의원 비교 화면 글자 한 곳(spec compare-all 요구사항 '화면 글자'). TEXT와 글 함수는 승인된 시안 글자 그대로이고(1표),
// ADDED와 날짜 글은 시안에 없어 더한 것(2표)이다. texts.test.ts가 시안 · 요구사항 글과 글자 그대로 견준다. 빈칸 까닭 글은 reasons.ts

/** 기간 단추 여섯(차례대로) */
export const SPAN_BUTTONS: readonly { kind: Span['kind']; text: string }[] = [
  { kind: 'month', text: '한 달' },
  { kind: 'q7d', text: '최근 7일' },
  { kind: 'q30d', text: '최근 30일' },
  { kind: 'q90d', text: '최근 90일' },
  { kind: 'q12m', text: '최근 12달' },
  { kind: 'ytd', text: '올해 누적' },
]

export const TEXT = {
  intro: '승인한 의원들의 숫자를 나란히 봐요. 의원마다 저장된 숫자로 세고, 환자 이름 같은 개인정보는 없어요.',
  pick: {
    region: '지역',
    period: '기간',
    hospitals: '견줄 의원',
    periodGroup: '기간 고르기',
    monthGroup: '달 고르기',
    prevMonth: '앞 달',
    nextMonth: '다음 달',
    dropAll: '모두 빼기',
    pickAll: '모두 고르기',
  },
  /** 구역 제목 = 바로가기 글 */
  section: { rank: '의원 순위', side: '통계 나란히 보기', pay: '직군별 월급', sales: '매출·환자 수' },
  bar: {
    note: '가장 높은 곳 · 가장 낮은 곳에 표시해요',
    good: '좋은 쪽',
    bad: '아쉬운 쪽',
    flat: '좋고 나쁨이 없는 숫자',
    unsort: '원래대로',
    closeAll: '모두 접기',
  },
  head: { hint: '왼쪽 화살표나 숫자를 누르면 카드가 펼쳐져요', mid: '가운데값' },
  chip: { mine: '내 의원', none: '저장 안 됨', uisarang: '의사랑', oldHelper: '도우미 옛 판' },
  end: { high: '높음', low: '낮음' },
  /** 줄 이름 단추 title */
  sortHint: '누르면 이 숫자로 의원을 줄 세워요',
  open: { show: '펼쳐 보기', hide: '접기', note: '의원마다 줄이 여럿이라 숫자 하나로 줄이지 않아요' },
  /** 끝 묶음 이름 */
  tail: '높고 낮음을 견주지 않는 카드',
  c92: '이 화면이 이미 의원끼리 견주는 곳이라 따로 세지 않아요. 여기서는 가운데값 칸이 그 일을 해요.',
  midNote: '가운데값은 고른 의원 가운데 숫자가 있는 곳을 차례로 세웠을 때 한가운데 값이에요.',
  /** midNote 바로 뒤(빈칸이 있을 때) */
  blankNote: ' –는 숫자가 없는 칸이에요.',
  /** 통계 탭 [?] 글 바로 뒤(눈금을 맞췄을 때) */
  sameScale: ' 그림은 의원끼리 같은 눈금이에요.',
  emptyPick: { title: '고른 의원 없음', text: '위에서 견줄 의원을 하나 이상 골라 주세요.' },
} as const

/** 시안에 없어 더한 글자(요구사항 '화면 글자' 2표) */
export const ADDED = {
  waiting: '…',
  waitingSr: '불러오는 중',
  failedChip: '못 읽음',
  failedCell: '–',
  retry: '다시 불러오기',
  /** 서버에 읽는 함수가 없음(SQL을 아직 안 돌림) */
  missing: { title: '준비 중', text: '서버에 읽는 함수가 아직 없어요. Supabase에 SQL을 한 번 실행하면 여기에 표가 나와요.' },
  /** 흐린 칸이 하나라도 있을 때 표 아래, 까닭 글 앞 */
  lateNote: ' 흐린 숫자는 의원 이름 아래 적힌 날까지만 저장된 숫자라 가운데값 · 높음 · 낮음을 정할 때 뺐어요.',
} as const

/** [제목, 글] — 옛 세 표의 빈 자리(RankTable Empty)와 같은 모양 */
export type EmptyText = [string, string]
const ALL_REGIONS = '전체'

export const emptyRegion = (region: string): EmptyText => ['의원 없음', `${region}에 승인된 의원이 없어요. 지역을 바꾸거나 전체로 봐 주세요.`]
/** period = 기간 이름('최근 30일' · '2026년 11월') */
export const emptyPeriod = (period: string): EmptyText => ['자료 없음', `${period}에 저장된 숫자가 있는 의원이 없어요. 의원 PC에서 그 기간 통계를 불러와 저장하면 채워져요.`]

/** 고르기 아래 줄에서 굵은 기간 이름 바로 뒤 글: ' · 11월 12일 – 12월 11일 · 부산 의원 6곳 가운데 4곳' */
export function pickRest(a: { dates: string; region: string; total: number; picked: number; old: boolean }): string {
  const region = a.region === ALL_REGIONS ? '' : `${a.region} `
  const some = a.picked === a.total ? '' : ` 가운데 ${a.picked}곳`
  return ` · ${a.dates} · ${region}의원 ${a.total}곳${some}${a.old ? ' · 12달이 넘은 달이라 날마다 저장한 숫자로 셀 수 있는 것만 보여요' : ''}`
}

/** 새 표 설명 */
export const sideDesc = (period: string) => `${period} · 통계 탭과 같은 카드를 의원마다 나란히 · 이름을 누르면 그 숫자로 의원을 줄 세워요`
/** 줄 세우는 중 글 */
export const sortedText = (title: string, dir: 'desc' | 'asc') => `‘${title}’ ${dir === 'desc' ? '높은' : '낮은'} 차례`
/** 줄 왼쪽 화살표 이름 */
export const foldLabel = (title: string, open: boolean) => `${title} ${open ? '접기' : '펼치기'}`

type OldMonth = { month: string; fixed: boolean } // period.ts oldTablesMonth의 답
const monthOnly = ({ month, fixed }: OldMonth) => (fixed ? ` · 달로만 세는 표라 ${monthText(month)} 숫자예요` : '')

/** 의원 순위 설명. 달이 아닌 기간이면 칸 이름 글 대신 달 안내 */
export const rankDesc = (a: OldMonth) => `${monthText(a.month)}${monthOnly(a) || ' · 칸 이름을 누르면 그 숫자로 줄을 세워요. 한 번 더 누르면 거꾸로예요.'}`
export const payDesc = (a: OldMonth) => `${monthText(a.month)} 급여 · 정규직·계약직 · 실수령 기준 · 평균과 가장 적은~많은${monthOnly(a)}`
export const salesDesc = (a: OldMonth) => `${monthText(a.month)} · 저장된 숫자 · 총진료비는 수납한 날 기준${monthOnly(a)}`

const monthOf = (ymd: string) => Number(ymd.slice(5, 7))
const dayOf = (ymd: string) => Number(ymd.slice(8, 10))

/** 늦은 저장본 날짜 칩: '12/8까지' */
export const untilChip = (ymd: string) => `${monthOf(ymd)}/${dayOf(ymd)}까지`
/** 의원 머리 칸 title: '12월 8일까지 저장된 숫자' */
export const untilTitle = (ymd: string) => `${monthOf(ymd)}월 ${dayOf(ymd)}일까지 저장된 숫자`
/** 흐린 칸 title: 칸에 다른 title이 있으면 그 뒤에 잇는다 */
export const lateTitle = (title: string | null, ymd: string) => (title === null ? untilTitle(ymd) : `${title} · ${untilTitle(ymd)}`)
