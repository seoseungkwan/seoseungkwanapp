import { addMonths, eachDay, monthOf } from '@/lib/analytics/dates'
import { BIT_FILL_KEYS } from '@/lib/worklog/bitFill'
import { expectedWon } from '@/lib/worklog/cashFloat'
import {
  CASH_COUNT_KEYS,
  CASH_FLOAT_DEFAULT,
  CASH_PIECES,
  emptyWorklogCash,
  emptyWorklogDay,
  MEMO_FONT_DEFAULT,
  WORKLOG_CASH_COLUMNS,
  WORKLOG_CELL_KEYS,
  WORKLOG_COLUMNS,
  type WorklogCash,
  type WorklogCashKey,
  type WorklogDay,
} from '@/types/worklog'
import type { DemoWorld, Row } from '../../types'
import { sumVisits } from '../../world'
import { rngOf, seedOf } from '../../world/rng'
import { spendsOn } from './spends'

// 업무일지의 처음 자료(표 worklog_days): 최근 석 달의 문 연 날. 숫자는 그날 접수의 합이라 비트에서 다시 불러와도 같다.
// 오늘은 업무사항과 지출만 적혀 있고 나머지 숫자는 화면이 비트에서 채운다

/** 업무사항 칸은 네 줄이라 짧게 적는다(넘치면 '글이 칸보다 길어서' 경고가 뜬다) */
const MEMOS = [
  '정수기 필터 갈았어요',
  '초음파 젤 주문했어요',
  'ICT 패드 새로 바꿈',
  'C-arm 대장 정리함',
  '오전 대기 40분 안내',
  '주차 안내판 고쳤어요',
  '2번 방 조명 고침',
  '서류 발급 많은 날',
  '멸균기 점검 이상 없음',
  '약품 냉장고 4도 정상',
  '수요일 점심에 교육',
  '단말기 용지 갈았어요',
  '충격파 소모품 주문함',
  '엑스레이실 문 고침',
  '휴진 안내문 붙였어요',
  '대기 길면 순서표 드림',
  '세탁물 오후 4시 수거',
  '우산 다섯 개 두었어요',
]
const SHORT_REASON = '거스름돈을 1,000원 더 드린 것 같아요'
/** 문 연 날 이만큼마다 한 번 시재가 1,000원 모자란다 */
const SHORT_EVERY = 23

function memoOf(date: string): string {
  const rng = rngOf(seedOf(`worklog:${date}`))
  const left = [...MEMOS]
  return Array.from({ length: rng.int(2, 3) }, (_, i) => `${i + 1}. ${left.splice(rng.int(0, left.length - 1), 1)[0]}`).join('\n')
}

/** 서랍에 늘 두는 거스름돈(장수): 1만원 12 · 5천원 10 · 1천원 40 · 500원 30 · 100원 40 = 229,000원 */
const CHANGE: Partial<Record<(typeof CASH_PIECES)[number], number>> = { 10000: 12, 5000: 10, 1000: 40, 500: 30, 100: 40 }
const CHANGE_WON = CASH_PIECES.reduce((sum, piece) => sum + piece * (CHANGE[piece] ?? 0), 0)

/** 서랍에 있는 돈을 센 장수: 거스름돈을 두고 나머지는 큰 돈부터 */
function countOf(won: number): WorklogCash {
  const cash = emptyWorklogCash()
  const kept = won >= CHANGE_WON
  let left = kept ? won - CHANGE_WON : won
  CASH_PIECES.forEach((piece, i) => {
    cash[CASH_COUNT_KEYS[i]!] = Math.floor(left / piece) + (kept ? (CHANGE[piece] ?? 0) : 0)
    left %= piece
  })
  return cash
}

function dayRow(w: DemoWorld, date: string, short: boolean): Row {
  const open = date === w.today
  const day: WorklogDay = emptyWorklogDay()
  day.memo = memoOf(date)
  const spends = spendsOn(w, date)
  for (const [kinds, amount, note] of [[['cash', 'parking'], 'spendCash', 'noteCash'], [['card'], 'spendCard', 'noteCard']] as const) {
    const list = spends.filter((spend) => (kinds as readonly string[]).includes(spend.kind))
    if (list.length === 0) continue
    day[amount] = String(list.reduce((sum, spend) => sum + spend.amount, 0))
    day[note] = list.map((spend) => spend.memo).join(', ')
  }
  let cash = emptyWorklogCash()
  if (!open) {
    const sum = sumVisits(w.visitsOn(date))
    Object.assign(day, {
      newPatients: String(sum.new),
      returnPatients: String(sum.visits - sum.new),
      totalFee: String(sum.total),
      claimAmount: String(sum.claim),
      cashIn: String(sum.cash),
      cardIn: String(sum.card),
      transferIn: String(sum.transfer),
      unpaidNew: sum.unpaid > 0 ? String(sum.unpaid) : '',
      unpaidPaid: '0',
    } satisfies Partial<WorklogDay>)
    cash = { ...countOf(expectedWon(day, cash, CASH_FLOAT_DEFAULT)! - (short ? 1_000 : 0)), floatWon: CASH_FLOAT_DEFAULT, reason: short ? SHORT_REASON : '' }
  }
  return {
    work_date: date,
    ...Object.fromEntries(WORKLOG_CELL_KEYS.map((key) => [WORKLOG_COLUMNS[key], day[key] || null])),
    ...cashColumns(cash),
    bit_fields: open ? [] : BIT_FILL_KEYS.map((key) => WORKLOG_COLUMNS[key]),
    memo_font_pt: MEMO_FONT_DEFAULT,
  }
}

const cashColumns = (cash: WorklogCash): Row =>
  Object.fromEntries((Object.keys(WORKLOG_CASH_COLUMNS) as WorklogCashKey[]).map((key) => [WORKLOG_CASH_COLUMNS[key], cash[key] === '' ? null : cash[key]]))

/** 새 줄에 DB가 채우는 값 */
export const worklogDefaults = (): Row => ({ bit_fields: [], memo_font_pt: MEMO_FONT_DEFAULT, ...cashColumns(emptyWorklogCash()) })

export const worklogRows = (w: DemoWorld): Row[] =>
  eachDay({ from: `${addMonths(monthOf(w.today), -3)}-01`, to: w.today })
    .filter((date) => w.isOpen(date))
    .map((date, i) => dayRow(w, date, i % SHORT_EVERY === 11))

export const worklogSettingRows = (): Row[] => [{ cash_float: CASH_FLOAT_DEFAULT }]
