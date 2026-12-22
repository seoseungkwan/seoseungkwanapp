import { compareYmd, eachDay } from '@/lib/analytics/dates'
import type { Contact } from '@/lib/parsers/uisarang/contacts'
import { rxCodeOf } from '@/lib/parsers/uisarang/erp/rxCode'
import { readPullIncome, readPullPaid, readPullPeople, readPullRx, readPullVisits } from '@/lib/parsers/uisarang/pull'
import { readRxPatients, type RxPatientRow } from '@/lib/parsers/uisarang/rxPatients'
import { isUisRxText } from '@/lib/payload/uisarang'
import {
  dropRxlog,
  isFresh,
  noteGap,
  putGap,
  putPaid,
  putPaysum,
  putPeople,
  putRxlog,
  putRxqty,
  putVisits,
  rxqtySpanOf,
  type MonthDraft,
  type PullPart,
} from '@/lib/uispull/blob'
import { fitPaid, fitPeople } from '@/lib/uispull/fit'
import { boundsOf, isRxUnit, type PullChunk } from '@/lib/uispull/plan'
import type { DateRange } from '@/types/dates'
import type { UisPick } from '@/types/uisDoor'
import type { RxlogRow, Ymd } from '@/types/uisMerge'
import type { UisGapSheet, UisPullAsk, UisRxName } from '@/types/uisPull'
import type { UisRxPayload } from '@/types/uisarang'
import type { Meter } from './meter'
import { Halt, type Session, type SheetArgs } from './session'

// 달 한 조각 받기(specs/uis-helper REQ-18108 · 18109) [환자 자료 구역]:
// 위쪽 인원(기간) → 진료한 날마다 환자 목록 · 매출 → 처방(기간 한 번) → 처방량. 읽은 표는 바로 줄여 달 초안에 넣고 버린다

const PICKS: readonly UisPick[] = [0, 1, 2, 3, 4]
/** 저절로 채우는 저녁 회차는 그날 진료를 마친 뒤 돈다(AC-18118.1). 이 시각부터 저절로 받은 오늘은 다 센 날이다. 손으로 누른 것은 마감 뒤인지 모른다 */
const SHUT_HM = '17:00'
/** 읽으려던 처방이 이보다 많이 빠지면(셋 가운데 하나 초과) 그 기간 처방 줄을 쓰지 않는다(AC-18109.3) */
const MISS_SHARE = 3

export type MonthWork = {
  session: Session
  meter: Meter
  ask: UisPullAsk
  draft: MonthDraft
  chunk: PullChunk
  /** 이번에 받은 표(`날|표`) */
  got: Set<string>
  /** 이번에 못 받은 것(끝 말에 싣는다) */
  missed: { rx: Map<string, UisRxName>; sheets: UisGapSheet[] }
  contacts: (contacts: readonly Contact[]) => void
  /** 하루짜리 표를 다 받은 뒤 한 번 저장(처방을 받는 동안 꺼져도 남게) */
  checkpoint: () => Promise<void>
}

export const gotKey = (day: Ymd, part: PullPart) => `${day}|${part}`

function miss({ draft, missed }: MonthWork, day: Ymd, kind: 'dayppl' | 'paid' | 'paysum') {
  putGap(draft, day, kind)
  missed.sheets.push({ day, kind })
}
/** 처방을 못 받은 날. 다시 받기에서 못 받았으면 앞서 받아 둔 것이 그대로 남으므로 저장본에는 없는 날만 적는다 */
function missRx({ draft, missed }: MonthWork, days: readonly Ymd[], kind: 'rxlog' | 'rxqty') {
  for (const day of days) {
    if (!isFresh(draft, day, kind)) noteGap(draft, day, kind)
    missed.sheets.push({ day, kind })
  }
}

/** 이번에 이 날을 다 받았나. 다시 받기면 표마다 이번에 받은 것이어야 하고, 아니면 앞서 받아 둔 표도 친다 */
export function isReady({ draft, got, ask }: Pick<MonthWork, 'draft' | 'got' | 'ask'>, day: Ymd): boolean {
  const has = (part: PullPart) => got.has(gotKey(day, part)) || (!ask.again && isFresh(draft, day, part))
  if (!has('daysum')) return false
  return draft.daysum.get(day)?.patients === 0 || (['dayppl', 'paid', 'paysum', 'rxlog', 'rxqty'] as const).every(has)
}

export async function pullMonth(work: MonthWork): Promise<void> {
  const { ask, draft, chunk, got, meter } = work
  const need = (day: Ymd, part: PullPart) => ask.again || !isFresh(draft, day, part)

  meter.enter('visits')
  await pullVisits(work)
  // 인원 0명인 날은 매출 · 환자 표를 받지 않고, 못 읽은 날은 쉰 날로 치지 않고 건너뛴다(AC-18108.2 · .3)
  const worked = chunk.want.filter((day) => got.has(gotKey(day, 'daysum')) && (draft.daysum.get(day)?.patients ?? 0) > 0)
  const people = worked.filter((day) => need(day, 'dayppl'))
  const money = worked.filter((day) => need(day, 'paid') || need(day, 'paysum'))
  meter.left('visits', people.length)
  meter.left('income', money.length + money.filter((day) => need(day, 'paid')).length)

  for (const day of worked) {
    if (people.includes(day)) await pullPeople(work, day)
    if (money.includes(day)) await pullMoney(work, day, need(day, 'paid'))
  }
  meter.left('visits', 0)
  meter.left('income', 0)
  if (people.length + money.length > 0) await work.checkpoint()

  const rxDays = worked.filter((day) => need(day, 'rxlog'))
  const qtyDays = worked.filter((day) => need(day, 'rxqty'))
  if (rxDays.length + qtyDays.length > 0) meter.enter('rx')
  if (rxDays.length > 0) await pullRx(work, rxDays, rxDays.length === worked.length ? chunk.span : (boundsOf(rxDays) as DateRange), qtyDays.length)
  await pullRxQty(work, qtyDays)
  meter.left('rx', 0)
}

/** 내원일별환자현황 위쪽: 기간으로 한 번, 안 되면 하루씩(AC-18108.2 · .3) */
async function pullVisits({ session, meter, ask, draft, chunk, got }: MonthWork): Promise<void> {
  const { span, want } = chunk
  const wanted = new Set(want)
  const shut = ask.quiet && ask.nowHm >= SHUT_HM
  const put = (rows: ReturnType<typeof readPullVisits>) => {
    for (const row of rows ?? []) {
      if (!wanted.has(row.day)) continue // 이미 다 받은 날은 그대로 둔다
      putVisits(draft, row, ask.today, shut)
      got.add(gotKey(row.day, 'daysum'))
    }
  }
  if (span.from !== span.to) {
    const { value } = await session.sheet({ report: 'visits', grid: 'upper', ...span }, (bytes) => readPullVisits(bytes, span))
    meter.tick('visits')
    if (value !== null) return put(value)
  }
  for (const day of want) {
    const args: SheetArgs = { report: 'visits', grid: 'upper', from: day, to: day }
    const { value, code } = await session.sheet(args, (bytes) => readPullVisits(bytes, { from: day, to: day }))
    meter.tick('visits')
    session.tally(args, value !== null, code)
    put(value)
  }
}

/**
 * 하루짜리 아래쪽 표(AC-18108.5): 그냥 받은 표가 위쪽 합과 안 맞으면 위 줄을 0 ~ 4번째까지 차례로 눌러 받아 맞춘다. 끝내 안 맞으면 null.
 * 누르기는 바로 앞에 찾은 화면에서만 되므로 사이에 다른 표를 받지 않는다
 */
async function pullLower<T, R>(session: Session, args: SheetArgs, read: (bytes: Uint8Array) => T | null, fit: (tables: T[]) => R[] | null): Promise<R[] | null> {
  const first = await session.sheet(args, read)
  const tables = first.value === null ? [] : [first.value]
  let rows = fit(tables)
  for (const pick of PICKS) {
    if (rows !== null) break
    const { value, code } = await session.once({ ...args, pick }, read)
    if (value !== null) {
      tables.push(value)
      rows = fit(tables)
    } else if (code !== null && tables.length === 0) break // 화면이 안 되는 것이라 다른 줄도 안 된다
  }
  session.tally(args, tables.length > 0, first.code)
  return rows
}

async function pullPeople(work: MonthWork, day: Ymd): Promise<void> {
  const { session, meter, ask, draft, got, contacts } = work
  const want = draft.daysum.get(day)
  if (want === undefined) return
  const args: SheetArgs = { report: 'visits', grid: 'lower', from: day, to: day }
  const rows = await pullLower(
    session,
    args,
    (bytes) => readPullPeople(bytes, day),
    (tables) => {
      const fitted = fitPeople(tables.map((table) => table.rows), want)
      if (fitted !== null) {
        const charts = new Set(fitted.map((row) => row.chart))
        contacts(tables.flatMap((table) => table.contacts).filter(([chart]) => charts.has(chart)))
      }
      return fitted
    },
  )
  if (rows === null) miss(work, day, 'dayppl')
  else {
    putPeople(draft, day, rows, ask.today)
    got.add(gotKey(day, 'dayppl'))
  }
  meter.tick('visits')
}

/** 일일수입통계 하루: 위쪽(매출 합계) → 아래쪽(환자별 수납). 위쪽을 모르면 아래쪽을 맞출 수 없어 둘 다 못 받은 것 */
async function pullMoney(work: MonthWork, day: Ymd, needPaid: boolean): Promise<void> {
  const { session, meter, ask, draft, got } = work
  const args = (grid: SheetArgs['grid']): SheetArgs => ({ report: 'income', grid, from: day, to: day })
  const upper = await session.sheet(args('upper'), (bytes) => readPullIncome(bytes, day))
  if (upper.value === null) {
    miss(work, day, 'paysum')
    if (needPaid) {
      miss(work, day, 'paid')
      meter.tick('income')
    }
    meter.tick('income')
    session.tally(args('upper'), false, upper.code)
    return
  }
  const { row, total } = upper.value
  session.tally(args('upper'), true, null)
  putPaysum(draft, day, row, ask.today)
  got.add(gotKey(day, 'paysum'))
  meter.tick('income')
  if (!needPaid) return

  const rows = await pullLower(session, args('lower'), (bytes) => readPullPaid(bytes, day), (tables) => fitPaid(tables, total))
  if (rows === null) miss(work, day, 'paid')
  else {
    putPaid(draft, day, rows, ask.today)
    got.add(gotKey(day, 'paid'))
  }
  meter.tick('income')
}

const NO_NAME = ''
/** 화면 · 저장본에 싣는 처방 글자는 코드표 글자 규칙(전화 · 주민번호 모양 아님)을 지난 것만 */
const rxText = (text: string | undefined) => (isUisRxText(text) ? text : NO_NAME)

type RxSeen = UisRxName & { rows: RxPatientRow[] | null }

/** 기간별처방통계 한 번: 위쪽 표 + 코드마다 환자 줄(AC-18108.6, AC-18109.2 · .3). qtyDays = 처방량이 없는 날 수(위쪽 표가 처방량이 못 되는 기간이면 뒤이어 하루씩 받을 수) */
async function pullRx(work: MonthWork, days: readonly Ymd[], span: DateRange, qtyDays: number): Promise<void> {
  const { session, meter, ask, draft, got } = work
  const after = isRxUnit(span, ask.today) ? 0 : qtyDays
  const table: { upper: UisRxPayload | null } = { upper: null }
  const seen = new Map<string, RxSeen>()
  const picked = new Set(ask.codes.map(rxCodeOf))
  const rowOf = (code: string) => table.upper?.rows.find((row) => rxCodeOf(row.code) === rxCodeOf(code))
  const wanted = () => (table.upper?.rows ?? []).filter((row) => picked.size === 0 || picked.has(rxCodeOf(row.code)))
  // 위쪽 표의 글자를 쓴다(같은 코드가 표마다 같은 글자로 남게)
  const nameOf = (code: string, name: string | undefined): UisRxName => ({ code: rowOf(code)?.code ?? rxText(code), name: rowOf(code)?.name ?? rxText(name) })

  const code = await session.take('uis.pull.rx', { ...span, codes: ask.codes }, {
    file(file) {
      if (file.code === undefined) {
        table.upper = readPullRx(file.bytes, span)
        meter.left('rx', wanted().length + 1 + after)
      } else {
        const rows = readRxPatients(file.bytes, span, { name: file.name ?? '', qty: file.qty ?? rowOf(file.code)?.qty ?? null })
        seen.set(rxCodeOf(file.code), { ...nameOf(file.code, file.name), rows })
      }
      meter.tick('rx')
    },
    miss({ code: c, name }) {
      if (c === undefined) return
      seen.set(rxCodeOf(c), { ...nameOf(c, name), rows: null })
      meter.tick('rx')
    },
  })
  // 처방 부탁은 길고 달마다 하나뿐이다. 안 되면 다음 달도 안 될 것이라 여기서 끝낸다
  if (code !== null) throw new Halt(code)

  const { upper } = table
  if (upper !== null) putUnitQty(work, span, upper)

  // 부탁한 처방 = 위쪽 표에 있는 것. 아무 말 없이 안 온 것도 빠진 것이다
  for (const row of wanted()) {
    const key = rxCodeOf(row.code)
    if (!seen.has(key)) seen.set(key, { code: row.code, name: row.name, rows: null })
  }
  const missing = [...seen.values()].flatMap(({ code: c, name, rows }) => (rows === null && c !== '' ? [{ code: c, name }] : []))
  for (const rx of missing) work.missed.rx.set(rx.code, rx)

  if (upper === null || missing.length * MISS_SHARE > seen.size) {
    // 앞서 다 받아 둔 줄은 두고(다시 받기), 그 밖은 모자란 줄을 덮은 날로 두지 않는다
    for (const day of days) if (!isFresh(draft, day, 'rxlog')) dropRxlog(draft, day)
    addRxGaps(draft, missing, false)
    // 처방 이름도 모르게 표를 통째로 못 읽었으면 그 날들을 알린다
    if (upper === null) missRx(work, days, 'rxlog')
    return
  }
  const byDay = new Map<Ymd, RxlogRow[]>(days.map((day) => [day, []]))
  for (const rx of seen.values()) {
    if (rx.code === '') continue
    for (const { chart, day, dose } of rx.rows ?? []) {
      // 원장님 칸은 그날 환자 목록의 진료실로 채운다(blob.ts). 초진 · 재진은 이 표에 없다
      byDay.get(day)?.push({ chart, day, code: rx.code, name: rx.name === '' ? null : rx.name, doctor: null, first: null, room: null, patient: null, dose })
    }
  }
  const whole = [...draft.rxlog.keys()].every((day) => byDay.has(day))
  for (const [day, rows] of byDay) {
    putRxlog(draft, day, rows, ask.today)
    got.add(gotKey(day, 'rxlog'))
  }
  addRxGaps(draft, missing, whole)
}

/** 저장본의 빠진 처방 이름. 이 달 처방을 모두 새로 받았으면 바꾸고, 아니면 더한다 */
function addRxGaps(draft: MonthDraft, missing: readonly UisRxName[], whole: boolean) {
  const gaps = new Map((whole ? [] : draft.gaps.rx).map((rx) => [rx.code, rx]))
  for (const rx of missing) gaps.set(rx.code, rx)
  draft.gaps.rx = [...gaps.values()]
}

/** 처방 부탁의 위쪽 표가 처방량으로 쓰는 기간이면(isRxUnit) 그대로 그 기간의 처방량이다. 더 넓은 기간이 이미 있으면 그쪽을 다시 받는다(겹치지 않게) */
function putUnitQty({ draft, ask, got }: MonthWork, span: DateRange, upper: UisRxPayload) {
  const wide = rxqtySpanOf(draft, span.from)
  const inWide = compareYmd(wide.to, span.to) >= 0 && (wide.from !== span.from || wide.to !== span.to)
  if (!isRxUnit(span, ask.today) || inWide) return
  putRxqty(draft, span, upper, ask.today)
  for (const day of eachDay(span)) got.add(gotKey(day, 'rxqty'))
}

/** 아직 처방량이 없는 날: 하루씩(온 달 · 온 주가 이미 있으면 그 기간을 통째로) 위쪽 표만 받는다 */
async function pullRxQty(work: MonthWork, days: readonly Ymd[]): Promise<void> {
  const { session, meter, ask, draft, got } = work
  const rest = () => days.filter((day) => !got.has(gotKey(day, 'rxqty')))
  meter.left('rx', rest().length)
  for (const first of rest()) {
    if (got.has(gotKey(first, 'rxqty'))) continue
    const span = rxqtySpanOf(draft, first)
    const args: SheetArgs = { report: 'rx', grid: 'upper', ...span }
    const { value, code } = await session.sheet(args, (bytes) => readPullRx(bytes, span))
    meter.tick('rx')
    session.tally(args, value !== null, code)
    if (value === null) {
      missRx(work, days.filter((day) => compareYmd(span.from, day) <= 0 && compareYmd(day, span.to) <= 0), 'rxqty')
      continue
    }
    putRxqty(draft, span, value, ask.today)
    for (const day of eachDay(span)) got.add(gotKey(day, 'rxqty'))
  }
}
