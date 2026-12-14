import { addDays, eachDay, monthOf, weekdayOf } from '@/lib/analytics/dates'
import { buildLedger, closeLocal, dayTotals } from '@/lib/sunap/ledger'
import { classifyMemo } from '@/lib/sunap/memo'
import type { SunapEdit, SunapLocalDay, SunapLocalMonth, SunapTotals } from '@/types/sunap'
import type { DemoWorld, Row } from '../../types'
import { rngOf, seedOf } from '../../world/rng'
import { BLOCK_GROUP, PT_GROUP, RSV_KINDS } from './groups'
import { SUNAP_DAYS, sunapReply } from './sunapTargets'

// 수납일지의 처음 자료: 지난 문 연 날은 모두 마감돼 있고 오늘만 마감 전이다.
// 마감 숫자는 화면의 Worker와 같은 계산(lib/sunap/ledger)으로 만들어, 마감을 풀었다 다시 해도 숫자가 같다.
// 그 PC에 둔 것(pc_sunap)과 서버의 것(sunap_days · sunap_fixed · sunap_edits)이 글자까지 같아야 화면이 열자마자 다시 저장하지 않는다

type Edits = NonNullable<SunapLocalDay['edits']>

/** 손으로 적은 비고 */
const NOTES = ['실비 서류 드림', '영수증 다시 뽑아 드림', '다음에 MRI CD 가져오심', '주차 등록함', '보호자가 수납', '약 설명 다시 드림', '소견서 요청', '물리치료 다음에 받으심']

/** 직원이 고친 칸: 비고 조금, 모르는 예약 메모는 직접 고름, 전화로 잡은 예약. 금액은 고치지 않는다(비트와 합이 같아야 한다) */
function editsOn(w: DemoWorld, day: string): Edits {
  const edits: Edits = {}
  for (const row of sunapReply(w, day).rows) {
    const rng = rngOf(seedOf(`edit:${day}:${row[0]}`))
    const edit: SunapEdit = {}
    if (rng.chance(0.05)) edit.note = rng.pick(NOTES)
    if (row[9] === null) {
      if (rng.chance(0.015)) Object.assign(edit, { rsv: 'visit', note: '전화로 예약 잡으심' })
    } else if (day !== w.today && classifyMemo(row[9][1], RSV_KINDS) === 'unknown') edit.rsv = rng.pick(['visit', 'inj'])
    if (Object.keys(edit).length > 0) edits[row[0]] = edit
  }
  return edits
}

const clock = (day: string, minutes: number, seconds: number) =>
  new Date(`${day}T${[Math.floor(minutes / 60), minutes % 60, seconds].map((n) => String(n).padStart(2, '0')).join(':')}+09:00`)

/** 그날 마지막 손님이 가고 조금 뒤. 일찍 끝나도 진료 시간(평일 18:30, 토요일 13:00)은 채운다 */
function closingTime(w: DemoWorld, day: string): Date {
  const rng = rngOf(seedOf(`close:${day}`))
  const [hour = 0, minute = 0] = (w.visitsOn(day).at(-1)?.time ?? '').split(':').map(Number)
  const doors = (weekdayOf(day) === 6 ? 13 * 60 : 18 * 60 + 30) + rng.int(4, 12)
  return clock(day, Math.max(doors, hour * 60 + minute + rng.int(14, 34)), rng.int(0, 59))
}

type Book = { days: readonly { day: string; local: SunapLocalDay; totals: SunapTotals }[]; recent: string; today: Edits }

function makeBook(w: DemoWorld): Book {
  const settings = { kinds: RSV_KINDS, blockDef: BLOCK_GROUP, ptDef: PT_GROUP }
  // 장부로 다시 열 수 있는 날이 든 달부터 고친 칸과 고정값을 둔다
  const recent = `${monthOf(addDays(w.today, -SUNAP_DAYS))}-01`
  const open = eachDay({ from: w.from, to: addDays(w.today, -1) }).filter((day) => w.isOpen(day))
  const days = open.map((day, i) => {
    // 하루만 다음 날 아침에 늦게 마감했다
    const late = i === open.length - 2
    const closed = late ? clock(open[i + 1]!, 8 * 60 + 47, 12) : closingTime(w, day)
    const edits = day < recent ? {} : editsOn(w, day)
    const local: SunapLocalDay = Object.keys(edits).length > 0 ? { edits } : {}
    const ledger = buildLedger(sunapReply(w, day), local, settings)
    // 옛날은 합계만 쓰므로 고정값을 만들지 않는다
    return { day, local: day < recent ? { closedAt: closed.toISOString(), late } : closeLocal(local, ledger, closed), totals: dayTotals(ledger, RSV_KINDS) }
  })
  return { days, recent, today: editsOn(w, w.today) }
}

const books = new WeakMap<DemoWorld, Book>()
function bookOf(w: DemoWorld): Book {
  const book = books.get(w) ?? makeBook(w)
  books.set(w, book)
  return book
}

export const dayRows = (w: DemoWorld): Row[] =>
  bookOf(w).days.map(({ day, local, totals }) => ({ work_date: day, closed_at: local.closedAt, late: local.late, ...totals }))

export function fixedRows(w: DemoWorld): Row[] {
  const { days, recent } = bookOf(w)
  return days.filter(({ day }) => day >= recent).map(({ day, local }) => ({ work_date: day, late: local.late, fixed: local.fixed, updated_at: local.closedAt }))
}

export function editRows(w: DemoWorld): Row[] {
  const { days, today } = bookOf(w)
  const all = [...days.map(({ day, local }) => ({ day, edits: local.edits ?? {}, at: local.closedAt! })), { day: w.today, edits: today, at: clock(w.today, 14 * 60 + 52, 8).toISOString() }]
  return all.flatMap(({ day, edits, at }) =>
    Object.entries(edits).flatMap(([chart, edit]) => Object.entries(edit).map(([field, value]) => ({ work_date: day, chart, field, value, updated_at: at }))),
  )
}

/** 도우미가 그 PC에 두는 달 파일의 수납일지 칸 */
export function pcRows(w: DemoWorld): Row[] {
  const { days, recent, today } = bookOf(w)
  const months = new Map<string, SunapLocalMonth>()
  const put = (day: string, local: SunapLocalDay) => months.set(monthOf(day), { ...months.get(monthOf(day)), [day]: local })
  for (const { day, local } of days) if (day >= recent) put(day, local)
  if (Object.keys(today).length > 0) put(w.today, { edits: today })
  return [...months].map(([month, sunap]) => ({ month, sunap }))
}

export const settingRows = (): Row[] => [{ block_group: BLOCK_GROUP.id, pt_group: PT_GROUP.id, rsv_words: { kinds: RSV_KINDS } }]
