import { formatCount } from '@/components/charts/format'
import { formatWon } from '@/components/revenue/money'
import type { InjCell, InjFate, InjFee, InjWeekMonth, InjWeekPage, InjWeekSpan } from '@/types/injWeek'
import { injOneDoctor, injSkipDoctor } from './injDoctor'
import type { InjSales } from './injSales'

// 주차별 치료 현황 종이의 글자·계산 보기 (spec inj-week REQ-8403 · REQ-8405, treat-week REQ-1901 · REQ-1904 · REQ-1905, design.md §4, 시안 docs/mockups/treat-week 2판 page1()·page2()).
// React 없는 순수 함수: Worker가 센 한 장(InjWeekPage) → 종이 두 장(1장 주차별 현황 · 2장 원장님 비교)에 그릴 글자·숫자·막대 폭.
// 화면(InjWeekPaper)은 글자를 그대로 놓고 대비 방향에 색만, 막대는 폭(0~1)만 입힌다. 원장님 색 = color(장의 원장님 줄에서 그 이름이 처음 나온 차례, cat-1~).
// 금액은 원 미만 버림(N,NNN원), 치료율·1회 신환율·하루 재진·대비는 소수 한 자리(시안 toFixed), 몫은 반올림 %.
// 1회 신환(칸의 once)은 1회 신환을 세기 전 옛 저장본에는 없다 — 그 값·대비·2장 칸은 '–'·옛 저장본 글(AC-1904.1·1904.2·1905.3).
// 집계 중 = 그 달을 말일까지 불러오지 않은 장(month.to < month.last) — 1회 신환은 말일 뒤에 굳는다.
// 원장님 전월 대비는 앞 달의 같은 이름 줄과 견준다(시안은 순번). 나눌 수가 0이면 그 값과 대비는 '–'.
// 저장본 종이(spec inj-save AC-8205.4·8205.5): 머리 오른쪽 '… 저장'(ctx.savedAt)과 저장 시각·저장된 달 글(savedStamp·savedClock·savedMonths, 한국 시각).
// 묶음 이름(spec treat-rate REQ-2561 · REQ-2562): 요약 칸 앞 둘·원장님 표 제목·총평·그래프 앞 둘에 고른 묶음 이름({g}), 원장님 표 위 '읽는 법' 한 줄(guide).
// 원장님별 치료율 장(injRate.ts)이 같은 글을 쓰도록 달 범위·머리 오른쪽·비율 글·원장님 색을 내보낸다(injMonthRange·injBandRight·injPct·injColorOf).
// 원장님 한 분만 보기(spec doctor-pick REQ-2722, design.md §1): ctx.only = X면 X 것만 거른 장(injOneDoctor)으로 센다 — 머리 띠 셋째 꼬리표 '{X}만 보기',
// 요약 칸 이름 앞말 '병원 ' 없음, 총평 첫 줄 앞말 '{X}: '·견주기 줄 없음, 2장 원장님 나란히 없음. 2장 1회 신환 '병원 N%'만 거르기 전 병원 합으로 센다.
// 원장님 색은 거른 달 차례라 X가 첫째 색이다. ctx.only가 없으면 지금과 한 글자도 다르지 않다
// 원장님 한 분 빼고 보기(spec doctor-skip REQ-2732, design.md §1): ctx.skip = X면 X를 뺀 장(injSkipDoctor)으로 센다 — 머리 띠 셋째 꼬리표 '{X} 빼고 보기',
// 요약 칸 이름 앞말 '병원 ' 없음(요약 칸은 나머지 합), 총평 첫 줄 앞말 '{X} 빼고: ', 견주기 줄 · 2장 원장님 나란히는 나머지가 둘 이상일 때 나머지끼리.
// 원장님 색은 나머지 줄 차례(첫째 색부터), 2장 1회 신환 '병원 N%'는 병원 전체 그대로. 그 달에 X가 없으면 '전체'와 같고 꼬리표만 다르다(AC-2732.3).
// 꼬리표 글은 injViewChip 하나가 내고 원장님별 치료율 · 신환 따라가기가 같이 쓴다
// 원장님 체크 칸(spec doctor-check AC-2742.4, design.md §1): ctx.skip은 뺀 이름 목록 — 꼬리표 '{이름들} 빼고 보기', 총평 앞말 '{이름들} 빼고: '
// (이름들 = 받은 차례로 ' · '로 잇는다, 부르는 쪽이 이름 목록 차례로 준다). 빈 목록이면 '전체'와 같다
// 1장 맨 위 돈 세 칸 = 매출 탭(spec stats-board REQ-10056, design.md §36): 요약 칸이 병원 전체(앞말 '병원 ')이고 ctx.hospitalSales가 있으면
// 일평균 진료비 · 1회 진료비 · 병원 총 진료비 값 · 대비를 매출 탭 셈(injSales)으로, 1장 계산 글 끝에 한 문장 — 그 밖은 지금 그대로
// 1장 '맨 위 요약' 병원 전체(spec stats-board REQ-10055, design.md §35): ctx.hospitalKpis = true면 요약 칸 일곱만 거르기 전 장(병원 합 · 앞 달 병원 합, 앞말 '병원 ')으로 센다 — 그 밖은 지금처럼 거른 장

/** 그 주 신환(또는 재진)이 이보다 적으면 그 치료율은 흐리고 전주 대비를 뺀다(AC-8403.4). 1회 신환율은 신환 치료가 이보다 적을 때 흐림(AC-1904.2) */
export const INJ_THIN = 10
/** 요약 칸 대비 글 앞에 붙는 말(색 밖). 대비 글은 InjKpi.delta(둥근 꼬리표) */
export const INJ_KPI_LEAD = '전월 대비 '
/** 머리 띠 오른쪽 표 글(AC-8403.1·8405.1) */
export const INJ_BADGE = 'MONTHLY REPORT'

export type InjDir = 'up' | 'down' | 'same' | null
/** 대비 글. dir null = 견줄 수 없음('–' 등, 색 없음) */
export type InjDelta = { text: string; dir: InjDir }
export type InjKpi = { label: string; value: string; delta: InjDelta }
/**
 * 표 칸 하나. lead는 색 밖 앞 글('전월 '), dir은 text에 입힐 색, rate = 주차 줄 율 칸(굵게 — 치료율·1회 신환율), thin = 흐린 율(막대도 옅게),
 * bar = 글 뒤 원장님 색 막대 폭(0~1) — 주차 줄 율 칸(율 ÷ 100, '–'면 없음)과 2장 몫 칸(몫 ÷ 100, '–'면 0)
 */
export type InjTd = { text: string; dir?: InjDir; lead?: string; rate?: true; thin?: true; bar?: number }
/** 주차 줄·총합 줄은 칸 14개, 불러오지 않은 주차는 머리 칸 + 한 칸 글 */
export type InjRow = { kind: 'week' | 'total'; cells: InjTd[] } | { kind: 'wait'; label: string; text: string }
/** 머리 띠: 제목 · 꼬리표 넷 · 오른쪽 두 줄(그 위 INJ_BADGE 표) */
export type InjBand = { title: string; chips: string[]; right: [string, string] }
/** 원장님 머리 오른쪽 값(값은 굵게) */
export type InjStat = { label: string; value: string }
/** 원장님 표. 머리 = 색 점 + 굵은 name + sub, title = 이름까지 붙인 한 줄(aria 등) */
export type InjRoom = { name: string; color: number; title: string; sub: string; stats: InjStat[]; columns: readonly string[]; rows: InjRow[] }
/** 총평 한 줄: 글 조각과 대비 조각(색) */
export type InjLine = (string | InjDelta)[]
/** series = 원장님마다(doctors 차례) 주차별 값, null = 점 없음. ticks = 0 · 가운데 · 위 */
export type InjChart = { name: string; series: (number | null)[][]; ticks: [string, string, string]; top: number; weeks: string[] }
/** 2장 신환 행방 한 줄: 쌓은 막대 세 칸(같은 원장님 · 다른 원장님 · 안 옴, 폭 0~1, 8% 이상인 칸만 글) · 큰 재방문율 · 명수 줄 */
export type InjFateRow = {
  name: string
  color: number
  parts: { kind: 'same' | 'other' | 'none'; width: number; label: string | null }[]
  big: string
  bigLabel: string
  note: string
}
/** 2장 1회 신환 환자 한 줄: 쌓은 막대 둘(1회 · 다시 받음, 폭 0~1, 8% 이상인 칸만 글) · 큰 1회 신환율 · 명수 줄 */
export type InjOnceRow = {
  name: string
  color: number
  parts: { kind: 'once' | 'again'; width: number; label: string | null }[]
  big: string
  bigLabel: string
  note: string
}
/** 2장 치료한 날 vs 안 한 날 한 줄: 막대 둘(soft = 같은 색 옅게, 폭 0~1) · 차이 꼬리표 */
export type InjFeeRow = {
  name: string
  color: number
  bars: { label: string; text: string; width: number; soft: boolean }[]
  diff: { text: string; dir: InjDir; note: string | null }
}
/** 2장 원장님 비교(REQ-8405). 칸 차례 = side → fate → once → fee(AC-1905.1) */
export type InjComparePaper = {
  band: InjBand
  foot: string
  side: { title: string; sub: string; columns: readonly string[]; rows: { color: number; cells: InjTd[] }[] } | null
  fate: { title: string; sub: string; rows: InjFateRow[]; empty: string | null; keys: [string, string, string]; note: string }
  once: { title: string; sub: string; rows: InjOnceRow[]; empty: string | null; note: string }
  fee: { title: string; sub: string; rows: InjFeeRow[]; empty: string | null; note: string | null }
}
/** 1장 주차별 현황(REQ-8403) + 2장(compare) */
export type InjPaperView = {
  band: InjBand
  kpis: InjKpi[]
  rooms: InjRoom[]
  review: { title: string; lines: InjLine[]; mine: string | null }
  doctors: string[] // 그래프 범례 이름(끝의 ' 원장' 뺌, 차례 = charts.series 차례)
  charts: InjChart[]
  foot: string
  compare: InjComparePaper
  /** 원장님 표 위 '읽는 법' 한 줄(treat-rate AC-2562.1) */
  guide: string
}
/**
 * savedAt = 저장본 종이의 저장 시각('YYYY-MM-DD HH:mm', 한국 시각). 있으면 머리 오른쪽 둘째 줄이 '… 저장'(inj-save AC-8205.5), 없으면 '{loadedOn} 불러옴'.
 * only = 그 원장님만 보기 이름(doctor-pick). 없으면 '전체'. 부르는 쪽은 그 달에 그 이름이 있는 장에만 준다(없으면 '전체'로 그린다).
 * skip = 뺀 이름 목록(doctor-skip · doctor-check). only와 함께 오지 않는다. 부르는 쪽은 그 달 원장님이 모두 뺀 이름인 장에는 주지 않는다(받으면 '전체'로 그린다).
 * hospitalKpis = true면 only · skip이 있어도 1장 요약 칸 일곱은 병원 전체(stats-board AC-10055.1). 없거나 false면 요약 칸도 거른 장
 * hospitalSales = 그 달(now) · 앞 달(before, 모르면 null)의 매출 탭 셈. 요약 칸이 병원 전체일 때만 돈 세 칸 · 계산 글에 쓴다(stats-board AC-10056.2 · AC-10056.3)
 */
export type InjPaperContext = {
  hospitalName: string
  groupName: string
  loadedOn: string
  note: string
  savedAt?: string
  only?: string
  skip?: readonly string[]
  hospitalKpis?: boolean
  hospitalSales?: { now: InjSales; before: InjSales | null }
}

const DASH = '–'
const NONE: InjDelta = { text: DASH, dir: null }
const WAIT = '아직 불러오지 않았어요'
/** 원장님 표 칸 이름 열넷(AC-1904.2). 집계 중이면 1회 신환 칸에 (집계 중) */
const roomColumns = (partial: boolean): readonly string[] => [
  '구분',
  '진료일수',
  '신환',
  '신환 치료',
  '신환치료율',
  '신환 전주 대비',
  partial ? '1회 신환 (집계 중)' : '1회 신환',
  '1회 신환율',
  '재진',
  '재진 치료',
  '재진치료율',
  '재진 전주 대비',
  '총 진료비',
  '일평균 진료비',
]
const SIDE_COLUMNS = ['원장님', '신환(몫)', '재진(몫)', '하루 재진', '1회 진료비', '진료비(몫)', '일평균 진료비 전월 대비'] as const
const RIGHT_LEAD = '통계 보고서 · 비트 숫자로 저절로 계산'
const RATE_TICKS: [string, string, string] = ['0%', '50%', '100%']
const MONEY_HEADROOM = 1.15
const WON_PER_MAN = 10_000
const LEGEND_TAIL = ' 원장'
/** 요약 칸 이름 앞말(한 분 보기면 없음, doctor-pick AC-2722.1) */
const HOSPITAL_LEAD = '병원 '
/** 매출 탭 셈을 쓴 1장 계산 글 끝 한 문장(stats-board AC-10056.2) */
const SALES_FOOT = '맨 위 병원 진료비 세 칸(일평균 진료비 · 1회 진료비 · 병원 총 진료비) = 매출 탭과 같은 셈(진료의가 없는 돈도 넣어요 · 일평균 = ÷ 진료한 날 · 1회 = ÷ 접수 건수)'
// 1장 계산 글(AC-1904.4)
const foot1 = (group: string) =>
  `계산: 원장님 = 접수할 때 정한 진료의 · 주차 = 그 달 안 일~토 · 신환 = 비트 신환 표시가 있는 환자·날, 재진 = 그 밖의 환자·날(하루에 여러 번 접수해도 1건) · 치료 = 그날 '${group}' 묶음 처방을 받음 · 진료일수 = 그 원장님이 환자를 본 날 · 진료비 = 비트 총진료비(수납한 날·수납 진료의, '원장님별 환자·매출'과 같음) · 일평균 = 총 진료비 ÷ 진료일수 · 1회 진료비 = 총 진료비 ÷ (신환+재진) · 회색 치료율 = 그 주 건수가 ${INJ_THIN}건보다 적어 흔들림이 커요(전주 대비도 빼요) · 1회 신환 = 그 주 '${group}' 묶음을 받은 신환 중 그 달 말일까지 그 묶음을 다시 안 받은 사람(이번 달은 말일 뒤에 굳어요) · 1회 신환율 = 1회 신환 ÷ 신환 치료`
// 원장님 표 위 읽는 법 한 줄(treat-rate AC-2562.1)
const guide = (group: string) =>
  `읽는 법 · 신환치료율 = 그 주 신환 중 첫날 '${group}' 묶음을 받은 비율 · 재진치료율 = 재진 중 그날 '${group}' 묶음을 받은 비율 · 1회 신환율 = '${group}' 묶음을 받은 신환 중 그 달 다시 안 받은 비율`
// 2장(AC-8405.1~8405.4 · AC-1905.4)
const foot2 = (group: string) =>
  `계산: 몫 = 병원 합 가운데 그 원장님 몫 · 신환이 다시 왔나 = 그 달 신환이 첫날 다음 날부터 30일 안에 처음 다시 온 날의 원장님(30일이 안 지난 신환은 빼요) · 1회 신환율 = 그 달 '${group}' 묶음을 받은 신환 중 그 달 말일까지 그 묶음을 다시 안 받은 사람의 비율 · 치료한 날 1회 진료비 = 그 원장님 환자·날의 비트 총진료비 평균(수납한 날이 진료한 날과 같은 것만, 그날 함께 낸 미수금이 섞일 수 있어요)`
const FATE_KEYS: [string, string, string] = ['같은 원장님', '다른 원장님', '안 옴']
const FATE_NOTE = '처음 다시 온 날의 원장님으로 나눠요. 30일이 안 지난 신환은 빼고 셌어요.'
/** 쌓은 막대 칸 안 글은 이 % 이상인 칸만 */
const FATE_LABEL_MIN = 8
const FEE_NOTE = '그날 그 환자의 비트 총진료비(공단 부담 포함) 평균이에요(수납한 날이 진료한 날과 같은 것만, 그날 함께 낸 미수금이 섞일 수 있어요).'
const FEE_OLD = '도우미를 0.11.0으로 올리면 볼 수 있어요.'
// 2장 1회 신환 환자(AC-1905.1~1905.3)
const ONCE_NOTE = '1회 신환율이 높을수록 첫날 치료 뒤 그 치료로 다시 오지 않은 신환이 많아요. 다른 진료로 다시 온 것은 상관없어요.'
const ONCE_OLD = '이 종이를 저장할 때는 1회 신환을 세지 않았어요. 다음 저장부터 보여요.'
const NO_FRESH = '이달 신환이 없어요.'
/** 짝 막대 폭의 끝 = 가장 큰 평균 × 이 값 */
const FEE_HEADROOM = 1.08

// ── 숫자 → 글자 ──────────────────────────────────────────

/** 치료율(%) — 분모 0이면 null. 정수 곱을 먼저 해 75·80 같은 값이 딱 떨어지게 */
const rate = (part: number, whole: number) => (whole > 0 ? (part * 100) / whole : null)
const ratio = (part: number, whole: number) => (whole > 0 ? part / whole : null)
/** 비율 글(1장과 같은 꼴: '67.9%', null이면 '–') — 원장님별 치료율 장도 씀 */
export function injPct(v: number | null): string {
  return v === null ? DASH : `${v.toFixed(1)}%`
}
const pct = injPct
const won = (v: number | null) => (v === null ? DASH : formatWon(Math.floor(v)))
const count = (v: number | null) => (v === null ? DASH : `${v.toFixed(1)}건`)
/** 몫: 반올림 %, 전체가 0이면 null */
const sharePct = (part: number, whole: number) => (whole > 0 ? Math.round((part * 100) / whole) : null)
/** 몫 글: 반올림 %, 전체가 0이면 – */
const share = (part: number, whole: number) => {
  const p = sharePct(part, whole)
  return p === null ? DASH : `${p}%`
}
/** 만 원 눈금: 만 원 반올림, 0이면 '0' */
function man(v: number): string {
  const n = Math.round(v / WON_PER_MAN)
  return n === 0 ? '0' : `${formatCount(n)}만`
}

// 율 차이(%p). paren = 괄호로 감쌈(표·총평 병원 줄), 요약 칸 꼬리표·총평 견주기 줄은 괄호 없이
function pp(now: number | null, before: number | null, paren = true): InjDelta {
  if (now === null || before === null) return NONE
  const d = now - before
  const size = Math.abs(d).toFixed(1)
  const wrap = (s: string) => (paren ? `(${s})` : s)
  if (size === '0.0') return { text: wrap('＝ 0.0%p'), dir: 'same' }
  return { text: wrap(`${d > 0 ? '▲' : '▼'} ${size}%p`), dir: d > 0 ? 'up' : 'down' }
}
// 늘고 준 것(시안 delta·rel): 0 이상이면 ▲
function step(d: number, unit: string): InjDelta {
  const up = d >= 0
  return { text: `${up ? '▲' : '▼'} ${Math.abs(d).toFixed(1)}${unit}`, dir: up ? 'up' : 'down' }
}
/** 차이(건) */
const diff = (now: number | null, before: number | null, unit: string) => (now === null || before === null ? NONE : step(now - before, unit))
/** 늘어난 몫(%) — 앞 값이 없거나 0이면 – */
const rel = (now: number | null, before: number | null) => (now === null || !before ? NONE : step(((now - before) / before) * 100, '%'))

// ── 날짜 → 글자 ──────────────────────────────────────────

const monthNo = (ymd: string) => Number(ymd.slice(5, 7))
const dayNo = (ymd: string) => Number(ymd.slice(8, 10))
const dotted = (ymd: string) => ymd.replaceAll('-', '.')
const weekLabel = (span: InjWeekSpan, k: number) => `${k + 1}주차 (${monthNo(span.from)}/${dayNo(span.from)}~${monthNo(span.to)}/${dayNo(span.to)})`
const yearMonth = (m: InjWeekMonth) => `${m.month.slice(0, 4)}년 ${monthNo(`${m.month}-01`)}월`

// ── 저장본 시각·달 글(inj-save AC-8205.4·8205.5) ─────────────
// updated_at(ISO)을 한국 시각 부품으로 나눈다(시는 00~23 두 자리)
const SEOUL = new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit' })
function seoulParts(iso: string) {
  const parts = new Map(SEOUL.formatToParts(new Date(iso)).map((part) => [part.type, part.value]))
  const at = (type: Intl.DateTimeFormatPartTypes) => parts.get(type) ?? ''
  return { year: at('year'), month: at('month'), day: at('day'), hour: at('hour'), minute: at('minute') }
}
/** 종이 머리 저장 시각: 'YYYY-MM-DD HH:mm'(한국 시각) */
export function savedStamp(iso: string): string {
  const t = seoulParts(iso)
  return `${t.year}-${t.month}-${t.day} ${t.hour}:${t.minute}`
}
/** 안내 한 줄 저장 시각: 'M월 D일 HH:mm'(한국 시각) */
export function savedClock(iso: string): string {
  const t = seoulParts(iso)
  return `${Number(t.month)}월 ${Number(t.day)}일 ${t.hour}:${t.minute}`
}
/** 저장된 달 범위: 같은 해 '2026년 9월 ~ 11월' · 해가 다르면 '2025년 12월 ~ 2026년 2월' · 한 달이면 '2026년 9월' */
export function savedMonths(months: readonly string[]): string {
  const sorted = [...months].sort()
  const first = sorted[0]
  const last = sorted.at(-1)
  if (first === undefined || last === undefined) return ''
  const name = (month: string, withYear: boolean) => `${withYear ? `${Number(month.slice(0, 4))}년 ` : ''}${Number(month.slice(5, 7))}월`
  if (first === last) return name(first, true)
  return `${name(first, true)} ~ ${name(last, first.slice(0, 4) !== last.slice(0, 4))}`
}

// ── 칸 셈 ────────────────────────────────────────────────

const freshRate = (c: InjCell) => rate(c.freshInj, c.fresh)
const againRate = (c: InjCell) => rate(c.againInj, c.again)
const perDay = (c: InjCell) => ratio(c.again, c.days) // 하루 재진
const daily = (c: InjCell) => ratio(c.amount, c.days) // 일평균 진료비
const perVisit = (c: InjCell) => ratio(c.amount, c.fresh + c.again) // 1회 진료비
/** 1회 신환율 = 1회 신환 ÷ 신환 치료(once가 없는 옛 칸·신환 치료 0이면 null) */
const onceRate = (c: InjCell) => (c.once === undefined ? null : rate(c.once, c.freshInj))
/** 1회 신환 수(천 단위 쉼표, once가 없는 옛 칸은 –) */
const onceCount = (c: InjCell) => (c.once === undefined ? DASH : formatCount(c.once))

type Doctor = InjWeekMonth['doctors'][number]
const sameName = (prev: InjWeekMonth | null, name: string) => prev?.doctors.find((d) => d.name === name) ?? null
/** 원장님 색 = 장의 원장님 줄에서 그 이름이 처음 나온 차례(1장·그래프·2장·원장님별 치료율 같은 색). 줄에 없는 이름은 줄 뒤 새 색(원장님 수) */
export function injColorOf(m: InjWeekMonth, name: string): number {
  const k = m.doctors.findIndex((d) => d.name === name)
  return k < 0 ? m.doctors.length : k
}
const colorOf = injColorOf
/** 불러온 주차의 칸(불러오지 않았으면 null) */
const loadedCell = (month: InjWeekMonth, doc: Doctor, k: number) => (month.weeks[k]?.loaded ? (doc.weeks[k] ?? null) : null)

// ── 종이 한 장 ──────────────────────────────────────────

export function lineText(line: InjLine): string {
  return line.map((part) => (typeof part === 'string' ? part : part.text)).join('')
}

export function injPaper(page: InjWeekPage, ctx: InjPaperContext): InjPaperView {
  // 한 분 보기(doctor-pick): X 것만 거른 장으로 센다. 그 달에 X가 없으면(부르는 쪽이 부르지 않는 경우) 전체 보기
  const one = ctx.only === undefined ? null : injOneDoctor(page, ctx.only)
  const only = one === null ? null : (ctx.only ?? null)
  // 빼고 보기(doctor-skip · doctor-check): 뺀 이름들을 뺀 장으로 센다. 그 달에 뺀 이름이 없으면 받은 장 그대로(꼬리표만 다름),
  // 그 달이 모두 뺀 이름이면(부르는 쪽이 부르지 않는 경우) 전체 보기
  const dropped = ctx.only !== undefined || ctx.skip === undefined || ctx.skip.length === 0 ? null : ctx.skip
  const rest = dropped === null ? null : injSkipDoctor(page, dropped)
  const skip = rest === null || dropped === null ? null : skipNames(dropped)
  // 실제로 뺐는지(그 달에 뺀 이름이 있었음) — 요약 칸 · 총평 앞말이 바뀐다
  const cut = skip !== null && rest !== page
  const chip = only !== null ? injOnlyChip(only) : skip !== null ? skipChip(skip) : null
  const seen = one ?? rest ?? page
  // 요약 칸을 셀 장: '맨 위 요약' 병원 전체(stats-board AC-10055.1)면 거르기 전 장, 아니면 거른 장
  const hospitalKpis = ctx.hospitalKpis === true
  const kpiOf = hospitalKpis ? page : seen
  // 요약 칸이 병원 전체(앞말 '병원 ')면 매출 탭 셈을 돈 세 칸 · 계산 글에 쓴다(stats-board AC-10056.2 · AC-10056.3)
  const hospitalTop = hospitalKpis || (only === null && !cut)
  const money = hospitalTop ? (ctx.hospitalSales ?? null) : null
  const m = seen.month
  const prev = seen.previous
  const M = monthNo(`${m.month}-01`)
  const partial = m.to < m.last
  const upTo = dayNo(m.to)
  const g = ctx.groupName

  return {
    band: band(`${yearMonth(m)} 주차별 치료 현황`, m, ctx, true, chip),
    kpis: kpis(kpiOf.month.total, kpiOf.previous?.total ?? null, partial ? upTo : null, g, hospitalTop ? HOSPITAL_LEAD : '', money),
    rooms: m.doctors.map((doc) => room(m, doc, sameName(prev, doc.name), M, partial, g)),
    review: review(m, prev, M, partial ? upTo : null, ctx.note, g, only ?? (cut ? `${skip} 빼고` : '병원'), only === null),
    doctors: m.doctors.map((d) => (d.name.endsWith(LEGEND_TAIL) ? d.name.slice(0, -LEGEND_TAIL.length) : d.name)),
    charts: charts(m, g),
    foot: money === null ? foot1(g) : `${foot1(g)} · ${SALES_FOOT}`,
    compare: {
      band: band(`${yearMonth(m)} 원장님 비교`, m, ctx, false, chip),
      foot: foot2(ctx.groupName),
      side: only !== null || m.doctors.length < 2 ? null : side(m, prev, M),
      fate: fate(m, seen.fates, M),
      once: onceSection(m, M, ctx.groupName, partial, page.month.total),
      fee: fee(m, seen.fees, M),
    },
    guide: guide(g),
  }
}

/** 1장 머리 띠 둘째 꼬리표와 같은 달 범위 글: '2026.10.01 ~ 2026.10.31' (+ ' (14일까지)') */
export function injMonthRange(m: InjWeekMonth): string {
  const partial = m.to < m.last
  return `${dotted(`${m.month}-01`)} ~ ${dotted(m.last)}${partial ? ` (${dayNo(m.to)}일까지)` : ''}`
}

/** 머리 띠 오른쪽 두 줄(1장과 같음): 저장본이면 '… 저장', 아니면 '… 불러옴' */
export function injBandRight(ctx: InjPaperContext): [string, string] {
  return [RIGHT_LEAD, ctx.savedAt === undefined ? `${ctx.loadedOn} 불러옴` : `${ctx.savedAt} 저장`]
}

/** 한 분 보기 머리 띠 셋째 꼬리표(doctor-pick AC-2722.1 · AC-2722.3 · AC-2723.1) — 원장님별 치료율 · 신환 따라가기도 씀 */
export function injOnlyChip(name: string): string {
  return `${name}만 보기`
}
/** 뺀 이름들 글: 받은 차례로 ' · '로 잇는다(doctor-check AC-2742.4 — 예 '이지영 · 김병진원장님') */
const skipNames = (names: readonly string[]) => names.join(' · ')
/** 빼고 보기 머리 띠 셋째 꼬리표(doctor-skip AC-2732.1 · AC-2732.2, doctor-check AC-2742.4). names = 뺀 이름들 글 */
const skipChip = (names: string) => `${names} 빼고 보기`

/** '원장님' 칸 머리 띠 셋째 꼬리표: 한 분만 보기 '{X}만 보기', 빼고 보기 '{뺀 이름들} 빼고 보기', '전체'(빈 목록 포함)면 null — 원장님별 치료율 · 신환 따라가기가 씀 */
export function injViewChip(ctx: InjPaperContext): string | null {
  if (ctx.only !== undefined) return injOnlyChip(ctx.only)
  return ctx.skip === undefined || ctx.skip.length === 0 ? null : skipChip(skipNames(ctx.skip))
}

// 머리 띠(AC-8403.1·8405.1): 꼬리표 넷. ' 통합'은 1장에서 원장님이 둘 이상일 때만. 원장님 칸에서 고르면 셋째가 chip('{X}만 보기' · '{X} 빼고 보기')
function band(title: string, m: InjWeekMonth, ctx: InjPaperContext, merged: boolean, chip: string | null): InjBand {
  const n = m.doctors.length
  return {
    title,
    chips: [ctx.hospitalName, injMonthRange(m), chip ?? `원장님 ${n}명${merged && n > 1 ? ' 통합' : ''}`, `치료 묶음: ${ctx.groupName}`],
    right: injBandRight(ctx),
  }
}

// 요약 칸 일곱(AC-8403.2 · AC-1904.1 · AC-2561.1). 대비는 둥근 꼬리표 글(괄호 없음). upTo = 덜 불러온 달의 끝 날(총 진료비는 견주지 않음, 1회 신환율은 집계 중).
// 앞 둘 이름에 묶음 이름(g). lead = 이름 앞말('병원 ', 한 분 보기 · 빼고 보기면 없음 — doctor-pick AC-2722.1 · doctor-skip AC-2732.1,
// '맨 위 요약' 병원 전체면 병원 합에 '병원 ' — stats-board AC-10055.1). money = 매출 탭 셈(stats-board AC-10056.2)이면 돈 세 칸 값 · 대비는 그것으로
function kpis(h: InjCell, ph: InjCell | null, upTo: number | null, g: string, lead: string, money: NonNullable<InjPaperContext['hospitalSales']> | null): InjKpi[] {
  const before = <T>(pick: (c: InjCell) => T) => (ph === null ? null : pick(ph))
  const partial = upTo !== null
  // 돈 칸 하나의 이 달 · 앞 달 값: 매출 탭 셈이 있으면 그것(앞 달 모르면 null), 없으면 장의 병원 합
  const pair = (sales: (s: InjSales) => number | null, mine: (c: InjCell) => number | null) =>
    money === null ? { now: mine(h), before: before(mine) } : { now: sales(money.now), before: money.before === null ? null : sales(money.before) }
  const dayPay = pair((s) => s.daily, daily)
  const visitPay = pair((s) => s.perVisit, perVisit)
  const allPay = pair((s) => s.total, (c) => c.amount)
  return [
    { label: `${lead}신환 ${g} 치료율`, value: pct(freshRate(h)), delta: pp(freshRate(h), before(freshRate), false) },
    { label: `${lead}재진 ${g} 치료율`, value: pct(againRate(h)), delta: pp(againRate(h), before(againRate), false) },
    {
      label: `${lead}1회 신환율${partial ? ' (집계 중)' : ''}`,
      value: pct(onceRate(h)),
      // 이 달 칸에 once가 없으면(옛 저장본) 대비도 – · 집계 중이면 앞 달과 견주지 않음
      delta: h.once === undefined ? NONE : partial ? { text: `${DASH} (이번 달은 말일 뒤에 굳어요)`, dir: null } : pp(onceRate(h), before(onceRate), false),
    },
    { label: '하루 재진', value: count(perDay(h)), delta: diff(perDay(h), before(perDay), '건') },
    { label: '일평균 진료비', value: won(dayPay.now), delta: rel(dayPay.now, dayPay.before) },
    { label: '1회 진료비', value: won(visitPay.now), delta: rel(visitPay.now, visitPay.before) },
    {
      label: `${lead}총 진료비`,
      value: won(allPay.now),
      delta: upTo !== null ? { text: `${DASH} (${upTo}일까지라 견주지 않아요)`, dir: null } : rel(allPay.now, allPay.before),
    },
  ]
}

// 주차 줄 율 칸: 굵게, 흐리면 thin, 막대 = 율 ÷ 100('–'면 없음)
const rateTd = (v: number | null, thin: boolean): InjTd => ({
  text: pct(v),
  rate: true,
  ...(thin ? { thin: true as const } : {}),
  ...(v === null ? {} : { bar: v / 100 }),
})

// 원장님 표(AC-8403.3·8403.4 · AC-1904.2). 전주 대비는 흐리지 않은 가장 가까운 앞 주와 견준다. 치료율·1회 신환율 칸 막대 = 율 ÷ 100('–'면 없음).
// 1회 신환율은 신환 치료가 INJ_THIN보다 적거나 집계 중이면 흐리고 전주 대비 칸이 없다. 제목·작은 글에 묶음 이름(g, AC-2561.2)
function room(m: InjWeekMonth, doc: Doctor, before: Doctor | null, M: number, partial: boolean, g: string): InjRoom {
  let lastFresh: number | null = null
  let lastAgain: number | null = null
  const rows: InjRow[] = m.weeks.map((span, k) => {
    const label = weekLabel(span, k)
    const cell = loadedCell(m, doc, k)
    if (cell === null) return { kind: 'wait', label, text: WAIT }
    const fresh = freshRate(cell)
    const again = againRate(cell)
    const freshThin = cell.fresh < INJ_THIN
    const againThin = cell.again < INJ_THIN
    const freshDelta = freshThin ? NONE : pp(fresh, lastFresh)
    const againDelta = againThin ? NONE : pp(again, lastAgain)
    if (!freshThin) lastFresh = fresh
    if (!againThin) lastAgain = again
    return {
      kind: 'week',
      cells: [
        { text: label },
        { text: formatCount(cell.days) },
        { text: formatCount(cell.fresh) },
        { text: formatCount(cell.freshInj) },
        rateTd(fresh, freshThin),
        { ...freshDelta },
        { text: onceCount(cell) },
        rateTd(onceRate(cell), cell.freshInj < INJ_THIN || partial),
        { text: formatCount(cell.again) },
        { text: formatCount(cell.againInj) },
        rateTd(again, againThin),
        { ...againDelta },
        { text: won(cell.amount) },
        { text: won(daily(cell)) },
      ],
    }
  })
  const t = doc.total
  // 총합 줄 전월: 앞 달 같은 이름 줄과 견줌, 견줄 수 없으면 '–' 하나
  const lastMonth = (now: number | null, then: number | null): InjTd => {
    const d = pp(now, then)
    return d.dir === null ? { ...NONE } : { lead: '전월 ', ...d }
  }
  rows.push({
    kind: 'total',
    cells: [
      { text: '총합' },
      { text: formatCount(t.days) },
      { text: formatCount(t.fresh) },
      { text: formatCount(t.freshInj) },
      { text: pct(freshRate(t)) },
      lastMonth(freshRate(t), before && freshRate(before.total)),
      { text: onceCount(t) },
      { text: pct(onceRate(t)) },
      { text: formatCount(t.again) },
      { text: formatCount(t.againInj) },
      { text: pct(againRate(t)) },
      lastMonth(againRate(t), before && againRate(before.total)),
      { text: won(t.amount) },
      { text: won(daily(t)) },
    ],
  })
  return {
    name: doc.name,
    color: colorOf(m, doc.name),
    title: `${doc.name} · ${M}월 주차별 ${g} 치료 현황`,
    sub: `· ${M}월 주차별 ${g} 치료 현황`,
    stats: [
      { label: '하루 재진', value: count(perDay(t)) },
      { label: '1회 진료비', value: won(perVisit(t)) },
    ],
    columns: roomColumns(partial),
    rows,
  }
}

// 이달의 총평(AC-8403.5 · AC-1904.3): ① 병원(1회 신환율 — 집계 중이면 대비 대신 (집계 중)) ② 진료비 가장 많은 원장님 기준 견주기 ③ 덜 불러온 달 + 직접 쓴 말(따로).
// ①·②의 치료율 글에 묶음 이름(g, AC-2561.3). who = ① 앞말('병원' · 한 분 보기 '{X}' · 빼고 보기 '{뺀 이름들} 빼고'), compare = ② 견주기 줄을 쓰는지
// (한 분 보기면 없음 — doctor-pick AC-2722.2, 빼고 보기는 나머지끼리 — doctor-skip AC-2732.1)
function review(m: InjWeekMonth, prev: InjWeekMonth | null, M: number, upTo: number | null, note: string, g: string, who: string, compare: boolean): InjPaperView['review'] {
  const h = m.total
  const ph = prev?.total ?? null
  const partial = upTo !== null
  const lines: InjLine[] = [
    [
      `${who}: 신환 ${g} 치료율 ${pct(freshRate(h))} `,
      pp(freshRate(h), ph && freshRate(ph)),
      ` · 1회 신환율 ${pct(onceRate(h))}${partial ? '(집계 중)' : ' '}`,
      ...(partial ? [] : [pp(onceRate(h), ph && onceRate(ph))]),
      ` · 재진 ${g} 치료율 ${pct(againRate(h))} `,
      pp(againRate(h), ph && againRate(ph)),
      ` · 하루 재진 ${count(perDay(h))} `,
      diff(perDay(h), ph && perDay(ph), '건'),
      ' · 일평균 진료비 ',
      rel(daily(h), ph && daily(ph)),
    ],
  ]
  if (compare && m.doctors.length > 1) {
    // 같으면 줄 차례가 앞인 분
    const lead = m.doctors.reduce((best, d) => (d.total.amount > best.total.amount ? d : best), m.doctors[0])
    for (const x of m.doctors) {
      if (x === lead) continue
      lines.push([
        `${lead.name}(진료비 가장 많음) 기준 ${x.name}: 신환 ${g} 치료율 `,
        pp(freshRate(x.total), freshRate(lead.total), false),
        ` · 재진 ${g} 치료율 `,
        pp(againRate(x.total), againRate(lead.total), false),
        ` · 진료비 ${share(x.total.amount, lead.total.amount)}`,
      ])
    }
  }
  if (upTo !== null) lines.push([`${M}월은 ${upTo}일까지 불러온 숫자예요.`])
  const mine = note.trim()
  return { title: `이달의 총평 · ${M}월`, lines, mine: mine ? `직접 쓴 말: ${mine}` : null }
}

// 2장 원장님 나란히(AC-8405.2, 둘 이상일 때만). 몫 칸 막대 = 반올림 몫 ÷ 100(병원 합 0이면 0)
function side(m: InjWeekMonth, prev: InjWeekMonth | null, M: number): NonNullable<InjComparePaper['side']> {
  const h = m.total
  const bar = (part: number, whole: number) => (sharePct(part, whole) ?? 0) / 100
  return {
    title: '원장님 나란히',
    sub: `· ${M}월`,
    columns: SIDE_COLUMNS,
    rows: m.doctors.map((doc) => {
      const t = doc.total
      const before = sameName(prev, doc.name)
      return {
        color: colorOf(m, doc.name),
        cells: [
          { text: doc.name },
          { text: `${formatCount(t.fresh)} (${share(t.fresh, h.fresh)})`, bar: bar(t.fresh, h.fresh) },
          { text: `${formatCount(t.again)} (${share(t.again, h.again)})`, bar: bar(t.again, h.again) },
          { text: count(perDay(t)) },
          { text: won(perVisit(t)) },
          { text: share(t.amount, h.amount), bar: bar(t.amount, h.amount) },
          { ...rel(daily(t), before && daily(before.total)) },
        ],
      }
    }),
  }
}

// 2장 신환이 다시 왔나(AC-8405.3). 글 = cohort 대비 반올림 %, 폭 = 명 ÷ cohort(반올림 없음 — 세 조각 합이 100%, bar-scale AC-5703.2).
// cohort 0이면 폭 0 · 큰 글 –
function fate(m: InjWeekMonth, fates: readonly InjFate[], M: number): InjComparePaper['fate'] {
  const rows = fates.map((f): InjFateRow => {
    const part = (kind: 'same' | 'other' | 'none', v: number, key: string) => {
      const p = sharePct(v, f.cohort) ?? 0
      return { kind, width: f.cohort > 0 ? v / f.cohort : 0, label: p >= FATE_LABEL_MIN ? `${key} ${p}%` : null }
    }
    const back = sharePct(f.same + f.other, f.cohort)
    return {
      name: f.name,
      color: colorOf(m, f.name),
      parts: [part('same', f.same, FATE_KEYS[0]), part('other', f.other, FATE_KEYS[1]), part('none', f.none, FATE_KEYS[2])],
      big: back === null ? DASH : `${back}%`,
      bigLabel: '30일 안 재방문',
      note:
        `신환 ${formatCount(f.cohort)}명 · 같은 원장님 ${formatCount(f.same)}명 · 다른 원장님 ${formatCount(f.other)}명 · 안 옴 ${formatCount(f.none)}명` +
        (f.waiting > 0 ? ` · 아직 30일 안 지남 ${formatCount(f.waiting)}명(뺌)` : ''),
    }
  })
  return {
    title: '신환이 다시 왔나',
    sub: `· ${M}월 신환, 첫날 뒤 30일 안`,
    rows,
    empty: rows.length === 0 ? NO_FRESH : null,
    keys: FATE_KEYS,
    note: FATE_NOTE,
  }
}

// 2장 1회 신환 환자(AC-1905.1~1905.3). 원장님 합 칸마다 한 줄(장의 원장님 줄 차례). 폭 = 명 ÷ 신환 치료(반올림 없음 — 두 조각 합 100%),
// 글 = 반올림 %가 8 이상인 조각만, 큰 글 = 그 원장님 1회 신환율. 병원 합에 once가 없으면(옛 저장본) 줄 대신 옛 저장본 글.
// 줄 끝 '병원 N%' = whole(거르기 전 병원 합 — 한 분 보기여도 병원 전체, doctor-pick AC-2722.3)
function onceSection(m: InjWeekMonth, M: number, group: string, partial: boolean, whole: InjCell): InjComparePaper['once'] {
  const head = { title: '1회 신환 환자', sub: `· ${M}월 '${group}' 받은 신환 중, 그 달 말일까지 다시 안 받음${partial ? ' · 집계 중' : ''}`, note: ONCE_NOTE }
  if (m.total.once === undefined) return { ...head, rows: [], empty: ONCE_OLD }
  if (m.doctors.length === 0) return { ...head, rows: [], empty: NO_FRESH }
  const hospital = pct(onceRate(whole))
  const rows = m.doctors.map((doc): InjOnceRow => {
    const t = doc.total
    const cohort = t.freshInj
    const once = t.once ?? 0
    const again = cohort - once
    const part = (kind: 'once' | 'again', v: number, key: string) => {
      const p = sharePct(v, cohort) ?? 0
      return { kind, width: cohort > 0 ? v / cohort : 0, label: p >= FATE_LABEL_MIN ? `${key} ${p}%` : null }
    }
    return {
      name: doc.name,
      color: colorOf(m, doc.name),
      parts: [part('once', once, '1회'), part('again', again, '다시 받음')],
      big: pct(onceRate(t)),
      bigLabel: partial ? '1회 신환율(집계 중)' : '1회 신환율',
      note: `'${group}' 받은 신환 ${formatCount(cohort)}명 · 1회 ${formatCount(once)}명 · 그 달 안에 다시 받음 ${formatCount(again)}명 · 병원 ${hospital}`,
    }
  })
  return { ...head, rows, empty: null }
}

// 2장 치료한 날 vs 안 한 날(AC-8405.4 · AC-1901.3). 평균 = amount ÷ n 원 미만 버림, 폭 = 평균 ÷ (n > 0인 가장 큰 평균 × 1.08)
function fee(m: InjWeekMonth, fees: readonly InjFee[] | null, M: number): InjComparePaper['fee'] {
  const head = { title: '치료한 날 vs 안 한 날', sub: `· ${M}월 1회 진료비` }
  if (fees === null) return { ...head, rows: [], empty: FEE_OLD, note: null }
  const avg = (s: InjFee['inj']) => (s.n > 0 ? Math.trunc(s.amount / s.n) : null)
  const avgs = fees.flatMap((f) => [avg(f.inj), avg(f.plain)]).filter((v): v is number => v !== null)
  const top = avgs.length > 0 ? Math.max(...avgs) : 0
  const width = (v: number | null) => (v === null || top <= 0 ? 0 : Math.max(0, v / (top * FEE_HEADROOM)))
  const rows = fees.map((f): InjFeeRow => {
    const a = avg(f.inj)
    const b = avg(f.plain)
    const bar = (label: string, s: InjFee['inj'], v: number | null, soft: boolean) => ({
      label,
      text: v === null ? DASH : `${formatWon(v)} · ${formatCount(s.n)}건`,
      width: width(v),
      soft,
    })
    return {
      name: f.name,
      color: colorOf(m, f.name),
      bars: [bar('치료한 날', f.inj, a, false), bar('안 한 날', f.plain, b, true)],
      diff: feeDiff(a, b),
    }
  })
  return { ...head, rows, empty: rows.length === 0 ? '이달 셀 날이 없어요.' : null, note: FEE_NOTE }
}

// 차이 꼬리표: 치료한 날 평균 − 안 한 날 평균(어느 쪽이든 n 0이면 –)
function feeDiff(a: number | null, b: number | null): InjFeeRow['diff'] {
  if (a === null || b === null) return { text: DASH, dir: null, note: null }
  const d = a - b
  if (d > 0) return { text: `+${formatWon(d)}`, dir: 'up', note: '치료한 날이 더' }
  if (d < 0) return { text: formatWon(d), dir: 'down', note: '안 한 날이 더' }
  return { text: formatWon(0), dir: 'same', note: '같아요' }
}

// 그래프 넷(AC-8403.7). 불러오지 않은 주차·나눌 수 0인 주는 점이 없다(null). 앞 둘 이름에 묶음 이름(g, AC-2561.4)
function charts(m: InjWeekMonth, g: string): InjChart[] {
  const weeks = m.weeks.map((_, k) => `${k + 1}주`)
  const series = (pick: (c: InjCell) => number | null) => m.doctors.map((doc) => m.weeks.map((_, k) => {
    const cell = loadedCell(m, doc, k)
    return cell === null ? null : pick(cell)
  }))
  const rateChart = (name: string, pick: (c: InjCell) => number | null): InjChart => ({ name, series: series(pick), ticks: RATE_TICKS, top: 100, weeks })
  const moneyChart = (name: string, pick: (c: InjCell) => number | null): InjChart => {
    const values = series(pick)
    const max = Math.max(0, ...values.flat().filter((v): v is number => v !== null))
    // 금액이 모두 0이면 그리는 쪽이 0으로 나누지 않게 위를 1로 둔다(눈금은 모두 '0')
    const top = max > 0 ? max * MONEY_HEADROOM : 1
    return { name, series: values, ticks: [man(0), man(top / 2), man(top)], top, weeks }
  }
  return [
    rateChart(`신환 ${g} 치료율 추이`, freshRate),
    rateChart(`재진 ${g} 치료율 추이`, againRate),
    moneyChart('일평균 진료비 추이', (c) => (c.days > 0 ? Math.floor(c.amount / c.days) : null)),
    moneyChart('주차별 총 진료비', (c) => c.amount),
  ]
}
