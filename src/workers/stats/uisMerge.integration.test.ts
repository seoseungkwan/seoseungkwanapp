import * as XLSX from 'xlsx'
import { describe, expect, it } from 'vitest'
import { makeFakeUisarang, UIS_FAKE_ADDRESSES, UIS_FAKE_MONTH, UIS_FAKE_TODAY, type UisFakeFile, type UisFakeMonth } from '../../../fixtures/make-fake-uisarang'
import { blankSources, collectAll } from '@/components/stats/board/collect'
import { cardModel, MODELS } from '@/components/stats/board/models'
import { BOARD_ITEMS } from '@/components/stats/board/registry'
import { addDays } from '@/lib/analytics/dates'
import { uisCapsOf } from '@/lib/analytics/uisCaps'
import { emptyUisStore, type UisStore } from '@/lib/parsers/uisarang/merge/store'
import { toRegion } from '@/lib/parsers/region'
import { bookBytes, visitsRows, type Row, type VisitLine } from '@/lib/parsers/uisarang/testBooks'
import type { BoardCtx, BoardPeriod } from '@/types/statsBoard'
import type { StatsWorkerMessage } from '@/types/stats'
import type { UisMergeReply } from '@/types/uisMerge'
import { analyzeFiles } from '../analyzeFiles'
import { boardJob } from './board'
import { createStatsHost, loadJob, splitJob } from './jobs'
import { uisHapbonJob, uisMergeJob, type UisMerged } from './uisMerge'

// 의사랑 합쳐 보기 끝까지 잇는 시험(specs/uis-merge TASK-17). TASK-2 가짜 의사랑 한 달(실제 환자 자료 아님) 바이트를
// 통계 Worker 일(uis-merge · uis-hapbon)에 넣고, 가짜 정답 · 합본 왕복 · 지금 비트 파일 길(StatsSource 'file' = analyzeFiles)과 견준다.
// 9~10월 자료는 같은 가짜 한 달의 날짜를 그 달로 옮기고 차트번호 앞 두 자리를 바꾼 것이다(다른 환자 · 같은 모양)

const SLOW = { timeout: 180_000 }
const MONTH = { from: UIS_FAKE_MONTH.from, to: UIS_FAKE_MONTH.to }
const TODAY = UIS_FAKE_TODAY
const LAST_DAY = addDays(TODAY, -1)
const SEP = { from: '2026-09-01', to: '2026-09-30' }
const OCT = { from: '2026-10-01', to: '2026-10-31' }
const AUTUMN = { from: SEP.from, to: OCT.to }
const ALL_MONTHS = { from: SEP.from, to: MONTH.to }

// ── 시험 자료 ───────────────────────────────────────────

let fake: UisFakeMonth | null = null
const month = (): UisFakeMonth => (fake ??= makeFakeUisarang())
/** 한 번에 넣는 원본: 환자별 수납은 날 칸 있는 한 달 파일(하루 파일은 같은 자료의 다른 판) */
const looseFiles = (): UisFakeFile[] => month().files.filter((file) => file.dated !== false)
const bufferOf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer as ArrayBuffer

function mustMerge(store: UisStore, files: ArrayBuffer[]): UisMerged {
  const outcome = uisMergeJob(store, { files, today: TODAY, closeToday: false, groups: [] }, loadJob)
  if (!outcome.ok) throw new Error(outcome.code)
  return outcome
}
const mergeNew = (files: ArrayBuffer[]) => mustMerge(emptyUisStore(), files)
function bitOf(merged: UisMerged) {
  if (merged.loaded === null) throw new Error('통계 메모리 없음')
  return merged.loaded
}

// 같은 번 파일 차례 두 가지: 넣은 차례 · 뒤집은 차례(뒤집은 쪽 i번 = 넣은 차례 n−1−i번)
const forwardFiles = () => looseFiles().map((file) => bufferOf(file.bytes))
const backwardFiles = () => [...forwardFiles()].reverse()
let forwardDone: UisMerged | null = null
let backwardDone: UisMerged | null = null
const forward = () => (forwardDone ??= mergeNew(forwardFiles()))
const backward = () => (backwardDone ??= mergeNew(backwardFiles()))

let hapbonDone: { bytes: ArrayBuffer; fileName: string } | null = null
/** 넣은 차례 창에서 [의사랑 합본 받기] */
const novHapbon = () => (hapbonDone ??= uisHapbonJob(forward().store, { today: TODAY, nowHm: '09:30' }))
let againDone: UisMerged | null = null
/** 새 창(새 Worker)에 합본만 넣은 것 */
const hapbonOnly = () => (againDone ??= mergeNew([novHapbon().bytes.slice(0)]))

const boardAsk = (range: { from: string; to: string }, previous: { from: string; to: string } | null = null) => ({
  from: range.from,
  to: range.to,
  previous,
  today: TODAY,
  appts: [],
})

const ymd = (compact: string) => `${compact.slice(0, 4)}-${compact.slice(4, 6)}-${compact.slice(6, 8)}`
const byCode = <T extends { code: string }>(rows: readonly T[]) => [...rows].sort((a, b) => (a.code < b.code ? -1 : a.code > b.code ? 1 : 0))

/** 파일 결과 · 저장 계획의 파일 차례를 넣은 차례로 되돌린다(뒤집은 차례 → 넣은 차례) */
function inForwardOrder(reply: UisMergeReply, n: number): UisMergeReply {
  const back = (i: number) => n - 1 - i
  const files = (list: number[]) => list.map(back).sort((a, b) => a - b)
  const { save } = reply
  return {
    ...reply,
    files: [...reply.files].reverse(),
    notices: reply.notices.map((notice) => ({ ...notice, file: back(notice.file) })),
    save: {
      stats: save.stats.map((line) => ({ ...line, files: files(line.files) })),
      revenue: save.revenue.map((line) => ({ ...line, files: files(line.files) })),
      periods: save.periods.map((line) => ({ ...line, files: files(line.files) })),
      refused: files(save.refused),
    },
  }
}

// ── 9~10월: 가짜 11월을 그 달로 옮긴 원본(차트번호 77 → 55 · 07 → 05, 날짜 2026-11-DD → 그 달 DD) ──

const CHART = /^(77|07)(\d{4})$/
const DAY_IN_NOV = /2026-11-(\d{2})/g
const NOV_SPAN = `${UIS_FAKE_MONTH.from} ~ ${UIS_FAKE_MONTH.to}`

function movedCell(cell: Row[number], to: { from: string; to: string }): Row[number] {
  if (typeof cell !== 'string') return cell
  const chart = CHART.exec(cell)
  if (chart !== null) return `${chart[1] === '77' ? '55' : '05'}${chart[2]}`
  const ym = to.from.slice(0, 7)
  return cell.replace(NOV_SPAN, `${to.from} ~ ${to.to}`).replace(DAY_IN_NOV, `${ym}-$1`)
}
/** 가짜 11월 원본 한 벌을 그 달 원본으로(위 기간 글은 그 달 1일~말일 — 10월은 31일까지) */
const movedFiles = (to: { from: string; to: string }) =>
  looseFiles().map((file) => bufferOf(bookBytes(file.rows.map((row) => row.map((cell) => movedCell(cell, to))))))

// 11월 날 합계 원본 하나 — 한 날만 인원수가 정답보다 1 많다(합본과 숫자가 다른 날)
const CHANGED_DAY = () => month().answer.days[3].day
function changedDaysum(): ArrayBuffer {
  const lines: VisitLine[] = month().answer.days.map(({ day, patients, newPatients }) => [day, day === CHANGED_DAY() ? patients + 1 : patients, newPatients])
  return bufferOf(bookBytes(visitsRows({ lines, span: NOV_SPAN })))
}
const withChangedDaysum = () => looseFiles().map((file) => (file.kind === 'daysum' ? changedDaysum() : bufferOf(file.bytes)))

// ── 보드(시안 카드 표) ──────────────────────────────────

const PERIOD: BoardPeriod = {
  key: 'm2026-11',
  name: '11월 한 달',
  range: { ...MONTH },
  prev: null,
  prevName: '10월',
  yoy: null,
  partial: false,
  savedAt: null,
  today: TODAY,
}
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const NA_TITLE = '의사랑 엑셀로는 셀 수 없어요'
const LATER_TITLE = '다음 단계에서 보여요'
const NA_IDS = ['c74', 'c11', 'c25', 'c48', 'c49', 'c53d', 'c57', 'c70', 'c102', 'c75', 'c76']

// ── 합본 칸 훑기 ────────────────────────────────────────

type CellAt = { sheet: string; row: number; col: number; value: string | number }
function cellsOf(bytes: ArrayBuffer): { names: string[]; cells: CellAt[]; header: (sheet: string, row: number) => string[] } {
  const book = XLSX.read(new Uint8Array(bytes), { type: 'array' })
  const grids = new Map(book.SheetNames.map((name) => [name, XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name]!, { header: 1, raw: true, defval: null })]))
  const cells: CellAt[] = []
  for (const [sheet, grid] of grids) {
    grid.forEach((line, row) =>
      line.forEach((value, col) => {
        if (typeof value === 'string' || typeof value === 'number') cells.push({ sheet, row, col, value })
      }),
    )
  }
  return { names: book.SheetNames, cells, header: (sheet, row) => (grids.get(sheet)?.[row] ?? []).map((v) => String(v ?? '')) }
}

// 개인정보 든 원본: 환자 목록(아래쪽 표)의 빈 머리 칸 둘에 우편번호 · 이메일을 채운다(주민번호 · 전화 · 휴대전화 · 번지 주소는 생성기 그대로)
const postcodeOf = (i: number) => `63${String(i % 1000).padStart(3, '0')}`
const mailOf = (i: number) => `fake${i}@example.invalid`
function withContact(file: UisFakeFile): ArrayBuffer {
  const at = file.rows.findIndex((row) => row[0] === '차트번호')
  const rows = file.rows.map((row, i) => {
    if (i < at) return row
    const next = [...row]
    if (i === at) [next[7], next[8]] = ['우편번호', '이메일']
    else if (typeof row[0] === 'string' && row[0] !== '') [next[7], next[8]] = [postcodeOf(i), mailOf(i)]
    return next
  })
  return bufferOf(bookBytes(rows))
}

// ── 시험 ────────────────────────────────────────────────

describe('AC-11107.4 한 번에 넣은 파일 차례를 바꿔도 Worker 결과가 같다', () => {
  it('AC-11107.4: 가짜 한 달 원본을 넣은 차례 · 뒤집은 차례로 넣으면 StatsRowsData · StatsLoaded · 통계 메모리 · 답(파일 차례를 되돌림)이 같다', SLOW, () => {
    const one = forward()
    const two = backward()
    expect(bitOf(two).bit.data).toStrictEqual(bitOf(one).bit.data)
    expect(two.reply.view).toStrictEqual(one.reply.view)
    expect(bitOf(two).memory.days).toStrictEqual(bitOf(one).memory.days)
    expect(splitJob(bitOf(two).memory, MONTH)).toStrictEqual(splitJob(bitOf(one).memory, MONTH))
    expect(inForwardOrder(two.reply, looseFiles().length)).toStrictEqual(one.reply)
    expect(two.store.snapshot()).toStrictEqual(one.store.snapshot())
  })

  it('AC-11107.4: 두 차례 모두 보드 합계(한 달 · 한 주)가 같고, 합본 바이트를 다시 읽은 숫자도 같다', SLOW, () => {
    const week = { from: '2026-11-09', to: '2026-11-15' }
    for (const range of [MONTH, week]) {
      expect(boardJob(bitOf(backward()).bit, boardAsk(range)), range.from).toStrictEqual(boardJob(bitOf(forward()).bit, boardAsk(range)))
    }
    const other = uisHapbonJob(backward().store, { today: TODAY, nowHm: '09:30' })
    expect(other.fileName).toBe(novHapbon().fileName)
    expect(bitOf(mergeNew([other.bytes])).bit.data).toStrictEqual(bitOf(hapbonOnly()).bit.data)
  })
})

describe('AC-11114.3 · AC-11108.5 Worker에 넣은 가짜 한 달은 가짜 정답과 같다', () => {
  it('AC-11108.5 · AC-11108.2: 날마다 인원 · 신규 · 90일초진이 정답과 같다', SLOW, () => {
    const { answer } = month()
    const { memory, bit } = bitOf(forward())
    expect(memory.days.filter((day) => day.patients > 0).map(({ date, patients, newPatients }) => ({ day: date, patients, newPatients }))).toEqual(
      answer.days.map(({ day, patients, newPatients }) => ({ day, patients, newPatients })),
    )
    const first90 = new Map<string, number>()
    for (const [, day, , , f90] of bit.data.patientDays) {
      if (f90 === undefined) throw new Error('90일초진 칸 없음')
      first90.set(ymd(day), (first90.get(ymd(day)) ?? 0) + f90)
    }
    expect(answer.days.map(({ day }) => first90.get(day) ?? 0)).toEqual(answer.days.map((day) => day.first90))
    expect(bit.data.summary.noFirst).toBe(answer.counts.noFirst)
  })

  it('AC-11108.2 · AC-11108.4: 처방별 신환 · 재진 · 합계 · 이름이 정답과 같다(Worker split 일)', SLOW, () => {
    const view = splitJob(bitOf(forward()).memory, MONTH)
    if (view.kind !== 'split') throw new Error(view.kind)
    expect(byCode(view.split.lines.map(({ code, label, newPatients, returning, total }) => ({ code, name: label, newPatients, returning, total })))).toEqual(
      byCode(month().answer.rx.map(({ code, name, newPatients, returning, total }) => ({ code, name, newPatients, returning, total }))),
    )
  })

  it('AC-11108.8: 원장님별 총진료비(날마다 · 한 달)와 날마다 총진료비가 정답과 같다', SLOW, () => {
    const { answer } = month()
    const extra = bitOf(forward()).bit.data.extra
    if (extra === undefined) throw new Error('extra 없음')
    expect(extra.doctorDays.map(([day, doctor, amount]): [string, string, number] => [ymd(day), doctor, amount])).toEqual(answer.doctorDays)
    const totals = new Map<string, number>()
    for (const [, doctor, amount] of extra.doctorDays) totals.set(doctor, (totals.get(doctor) ?? 0) + amount)
    expect(answer.doctorTotals.map(({ doctor }) => ({ doctor, total: totals.get(doctor) ?? 0 }))).toEqual(answer.doctorTotals)
    const pays = new Map<string, number>()
    if (extra.pays === undefined) throw new Error('수납 줄 없음')
    for (const [, day, amount] of extra.pays) pays.set(ymd(day), (pays.get(ymd(day)) ?? 0) + amount)
    expect(answer.days.map(({ day }) => pays.get(day) ?? 0)).toEqual(answer.days.map((day) => day.total))
  })

  it('AC-11112.3: 저장 계획의 날마다 나이대가 정답과 같다', SLOW, () => {
    const ages = forward().reply.save.periods.filter((line) => line.kind === 'age')
    expect(ages.map((line) => ({ day: line.from, ...('bands' in line.payload ? { bands: line.payload.bands, newBands: line.payload.newBands } : {}) }))).toEqual(
      month().answer.ages,
    )
  })
})

describe('AC-11114.3 합본 받기 → 새 Worker에 합본만 넣기 왕복', () => {
  it('AC-11114.3: 합본만 넣은 새 창의 StatsRowsData · StatsLoaded · 덮은 날이 합본을 만든 창과 같다', SLOW, () => {
    const made = forward()
    const again = hapbonOnly()
    expect(novHapbon().fileName).toBe('의사랑합본_20261101-20261130.xlsx')
    expect(again.reply.files).toEqual([{ status: 'hapbon', from: MONTH.from, to: MONTH.to }])
    expect(again.reply.notices).toEqual([])
    expect(bitOf(again).bit.data).toStrictEqual(bitOf(made).bit.data)
    expect(again.reply.view).toStrictEqual(made.reply.view)
    expect(again.reply.coverage).toStrictEqual(made.reply.coverage)
    expect(again.reply.rxPeriods).toStrictEqual(made.reply.rxPeriods)
    expect(again.reply.codeDays).toStrictEqual(made.reply.codeDays)
    expect(again.reply.codes).toStrictEqual(made.reply.codes)
  })

  it('AC-11114.3: 같은 보드 합계(한 달 · 한 주 · 견줄 기간) · 처방별 신환·재진 · 저장 계획 숫자다', SLOW, () => {
    const made = forward()
    const again = hapbonOnly()
    const asks = [boardAsk(MONTH), boardAsk({ from: '2026-11-16', to: '2026-11-22' }, { from: '2026-11-09', to: '2026-11-15' })]
    for (const ask of asks) expect(boardJob(bitOf(again).bit, ask), ask.from).toStrictEqual(boardJob(bitOf(made).bit, ask))
    expect(splitJob(bitOf(again).memory, MONTH)).toStrictEqual(splitJob(bitOf(made).memory, MONTH))
    const numbers = (reply: UisMergeReply) => ({
      stats: reply.save.stats.map(({ covered, days }) => ({ covered, days })),
      revenue: reply.save.revenue.map(({ row }) => row),
      periods: reply.save.periods.map(({ kind, from, to, payload }) => ({ kind, from, to, payload })),
    })
    expect(numbers(again.reply)).toStrictEqual(numbers(made.reply))
  })

  it('AC-11114.3: Worker 입구로도 같다 — 합본 받기 메시지 바이트를 새 Worker에 넣으면 같은 StatsLoaded · 보드 합계', SLOW, () => {
    const sent: StatsWorkerMessage[] = []
    const first = createStatsHost((message) => sent.push(message))
    first.uisMerge({ type: 'uis-merge', streamId: 'm1', files: forwardFiles(), today: TODAY, closeToday: false, groups: [] })
    first.uisHapbon({ type: 'uis-hapbon', streamId: 'h1', today: TODAY, nowHm: '18:05' })
    first.board({ type: 'board', streamId: 'b1', ...boardAsk(MONTH) })
    const [merged, hapbon, board] = sent
    if (merged?.type !== 'uis-merged' || hapbon?.type !== 'uis-hapbon-result' || board?.type !== 'board-result') throw new Error('답 차례')

    const sentAgain: StatsWorkerMessage[] = []
    const second = createStatsHost((message) => sentAgain.push(message))
    second.uisMerge({ type: 'uis-merge', streamId: 'm2', files: [hapbon.bytes], today: TODAY, closeToday: false, groups: [] })
    second.board({ type: 'board', streamId: 'b2', ...boardAsk(MONTH) })
    const [mergedAgain, boardAgain] = sentAgain
    if (mergedAgain?.type !== 'uis-merged' || boardAgain?.type !== 'board-result') throw new Error('답 차례')
    expect(mergedAgain.reply.view).toStrictEqual(merged.reply.view)
    expect(boardAgain.totals).toStrictEqual(board.totals)
    expect(board.totals).not.toBeNull()
  })
})

describe('AC-11113.4 합본 첫 장을 지금 비트 파일 길로 읽으면 처방별 신환 · 재진이 합친 자료와 같다', () => {
  it('AC-11113.4: analyzeFiles(StatsSource file 길)가 합본 첫 장을 오류 없이 읽고, 한 달 칸 처방마다 신환 · 재진 · 합계가 Worker split · 정답과 같다', SLOW, () => {
    const out = analyzeFiles([new Uint8Array(novHapbon().bytes.slice(0))], TODAY)
    const [report] = out.files
    if (report === undefined || !report.ok) throw new Error(JSON.stringify(report))
    expect(report.period).toStrictEqual(MONTH)
    expect(report.rowCount).toBe(month().answer.counts.rxRows)
    expect(report.invalidRows).toBe(0)
    expect(report.unknownVisitRows).toBe(0)
    expect(out.result?.quality).toBe('valid')
    const bucket = out.result?.aggregates.month.find((one) => one.key === '2026-11')
    if (bucket === undefined) throw new Error('11월 칸 없음')
    const fromFile = byCode(bucket.rx.map(({ code, newPatients, returning, patients }) => ({ code, newPatients, returning, total: patients })))

    const view = splitJob(bitOf(forward()).memory, MONTH)
    if (view.kind !== 'split') throw new Error(view.kind)
    expect(fromFile).toEqual(byCode(view.split.lines.map(({ code, newPatients, returning, total }) => ({ code, newPatients, returning, total }))))
    expect(fromFile).toEqual(byCode(month().answer.rx.map(({ code, newPatients, returning, total }) => ({ code, newPatients, returning, total }))))
  })
})

describe('AC-11114.4 9~10월 합본 + 11월 합본 + 11월 원본 하나를 함께 넣기', () => {
  let autumnDone: { made: UisMerged; hapbon: { bytes: ArrayBuffer; fileName: string } } | null = null
  /** 9월 · 10월 원본을 한 창에 넣고 합본 받기 */
  const autumn = () => {
    if (autumnDone !== null) return autumnDone
    const made = mergeNew([...movedFiles(SEP), ...movedFiles(OCT)])
    return (autumnDone = { made, hapbon: uisHapbonJob(made.store, { today: TODAY, nowHm: '08:00' }) })
  }

  it('AC-11114.4: 옮긴 9 · 10월 원본은 모두 읽히고 합본은 9월 1일 ~ 10월 31일이다', SLOW, () => {
    const { made, hapbon } = autumn()
    expect(made.reply.files.filter((file) => file.status !== 'read' && file.status !== 'skipped')).toEqual([])
    expect(made.reply.range).toStrictEqual(AUTUMN)
    expect(hapbon.fileName).toBe('의사랑합본_20260901-20261031.xlsx')
  })

  it('AC-11114.4 · AC-11107.3: 함께 넣으면 9월 1일 ~ 11월 30일 한 범위가 되고, 숫자가 다른 날은 원본이 이겨 11월 합본 줄에 바꿈 알림이 하나 난다', SLOW, () => {
    const together = mergeNew([autumn().hapbon.bytes.slice(0), novHapbon().bytes.slice(0), changedDaysum()])
    expect(together.reply.files).toEqual([
      { status: 'hapbon', from: AUTUMN.from, to: AUTUMN.to },
      { status: 'hapbon', from: MONTH.from, to: MONTH.to },
      { status: 'read', kind: 'daysum', span: { from: MONTH.from, to: MONTH.to, unit: 'month' } },
    ])
    expect(together.reply.notices).toEqual([{ file: 1, kind: 'daysum', days: [CHANGED_DAY()] }])
    expect(together.reply.range).toStrictEqual(ALL_MONTHS)
    for (const kind of ['rxlog', 'paid', 'dayppl', 'daysum'] as const) expect(together.reply.coverage.kinds[kind], kind).toStrictEqual([ALL_MONTHS])
    expect(together.reply.coverage.rxPeriods).toStrictEqual([SEP, OCT, MONTH])
    const changed = bitOf(together).memory.days.find((day) => day.date === CHANGED_DAY())
    const answer = month().answer.days.find((day) => day.day === CHANGED_DAY())
    expect(changed?.patients).toBe((answer?.patients ?? 0) + 1)
  })

  it('AC-11114.4: 그 결과(StatsRowsData · 덮은 날 · 보드 합계)는 9 · 10 · 11월 원본을 모두 한 번에 넣은 것과 같다', SLOW, () => {
    const together = mergeNew([autumn().hapbon.bytes.slice(0), novHapbon().bytes.slice(0), changedDaysum()])
    const originals = mergeNew([...movedFiles(SEP), ...movedFiles(OCT), ...withChangedDaysum()])
    expect(bitOf(together).bit.data).toStrictEqual(bitOf(originals).bit.data)
    expect(together.reply.coverage).toStrictEqual(originals.reply.coverage)
    expect(together.reply.view).toStrictEqual(originals.reply.view)
    for (const range of [ALL_MONTHS, OCT, MONTH]) {
      expect(boardJob(bitOf(together).bit, boardAsk(range)), range.from).toStrictEqual(boardJob(bitOf(originals).bit, boardAsk(range)))
    }
  })

  it('AC-11114.4 · AC-11107.2: 번을 나눠 넣어도(9~10월 합본 → 11월 합본 + 원본) 같은 창 메모리이고, 원본이 이긴 날 알림은 둘째 번 11월 합본 줄에 난다', SLOW, () => {
    const one = mergeNew([autumn().hapbon.bytes.slice(0)])
    const two = mustMerge(one.store, [novHapbon().bytes.slice(0), changedDaysum()])
    const together = mergeNew([autumn().hapbon.bytes.slice(0), novHapbon().bytes.slice(0), changedDaysum()])
    expect(two.reply.notices).toEqual([{ file: 0, kind: 'daysum', days: [CHANGED_DAY()] }])
    expect(bitOf(two).bit.data).toStrictEqual(bitOf(together).bit.data)
    expect(two.reply.coverage).toStrictEqual(together.reply.coverage)
  })
})

describe('AC-11110.5 다 덮였을 때 89개 가운데 77개가 모델로 그려진다(가짜 한 달 → Worker → caps → 보드)', () => {
  it('AC-11110.5: 합친 덮은 날로 센 caps는 ok(환자별 수납 · 처방량 다 덮음)이고, Worker 보드 합계는 일곱 탭 모두 검사를 지난다', SLOW, () => {
    const view = uisCapsOf({ coverage: forward().reply.coverage, range: MONTH, lastDay: LAST_DAY, periodName: PERIOD.name })
    expect(view.state).toBe('ok')
    expect(view.missing).toEqual([])
    expect(view.caps).toMatchObject({ pay: true, rxAmount: true, rxMonths: [] })
    const totals = boardJob(bitOf(forward()).bit, boardAsk(MONTH))
    expect(totals).not.toBeNull()
    for (const tab of ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops'] as const) expect(totals?.[tab], tab).not.toBeNull()
  })

  it('AC-11110.5: 그 caps와 Worker 합계로 그리면 11개는 셀 수 없음 · c23은 다음 단계 · 나머지 77개는 덮개 없이 카드 모델 그대로다', SLOW, () => {
    const merged = forward()
    const { caps } = uisCapsOf({ coverage: merged.reply.coverage, range: MONTH, lastDay: LAST_DAY, periodName: PERIOD.name })
    const split = splitJob(bitOf(merged).memory, MONTH)
    const data = collectAll({
      ...blankSources(PERIOD),
      clinic: { name: '가짜의원', emr: 'uisarang', hours: null },
      totals: boardJob(bitOf(merged).bit, boardAsk(MONTH)),
      split: split.kind === 'split' ? split.split : null,
      uis: { caps },
    })
    expect(data.notes.uisarang).toBe(false)
    const models = BOARD_ITEMS.map((item) => [item, cardModel(item, data, ALL)] as const)
    const titled = (title: string) => models.filter(([, got]) => got.kind === 'empty' && got.note.title === title).map(([item]) => item.id)
    expect(BOARD_ITEMS).toHaveLength(89)
    expect([...titled(NA_TITLE)].sort()).toEqual([...NA_IDS].sort())
    expect(titled(LATER_TITLE)).toEqual(['c23'])
    const drawn = models.filter(([item]) => !NA_IDS.includes(item.id) && item.id !== 'c23')
    expect(drawn).toHaveLength(77)
    for (const [item, got] of drawn) {
      expect(got, item.id).toStrictEqual(MODELS[item.id]!(data, ALL))
      if (got.kind === 'empty') expect(got.note.tone, item.id).toBeUndefined()
    }
    // 환자별 수납 · 처방량이 있어야 보이는 카드 가운데 Worker 합계 · 나눔만으로 숫자가 나오는 것은 숫자 카드다(서버 숫자 · 매출 입력은 이 시험에 없음)
    const shown = new Map(drawn.map(([item, got]) => [item.id, got.kind]))
    for (const id of ['c14', 'c13', 'c6', 'c80', 'c81', 'c82', 'c84', 'c56', 'c59', 'cRX']) expect(shown.get(id), id).toBe('ok')
  })
})

describe('AC-11115.1 개인정보 든 가짜 원본으로 Worker가 만든 합본', () => {
  let doneBytes: ArrayBuffer | null = null
  const contactHapbon = () => {
    if (doneBytes !== null) return doneBytes
    const files = looseFiles().map((file) => (file.kind === 'dayppl' ? withContact(file) : bufferOf(file.bytes)))
    // 넣는 원본에는 정말 주민번호 · 전화 · 휴대전화 · 번지 주소 · 우편번호 · 이메일이 있다
    const original = cellsOf(files[looseFiles().findIndex((file) => file.kind === 'dayppl')]!).cells.map((cell) => String(cell.value))
    const { people } = month()
    for (const value of [people.rrns[0]!, people.phones[0]!, people.phones[1]!, people.addresses[0]!, '우편번호', '이메일', postcodeOf(10), mailOf(10)]) {
      expect(original, value).toContain(value)
    }
    const made = mergeNew(files)
    expect(made.reply.files.every((file) => file.status === 'read')).toBe(true)
    return (doneBytes = uisHapbonJob(made.store, { today: TODAY, nowHm: '10:00' }).bytes)
  }
  const RRN_SHAPE = /\d{6}\s*-\s*[\d*]{7}|\*{6}-\*{7}/
  const PHONE_SHAPE = /0\d{1,2}-\d{3,4}-\d{4}/

  it('AC-11115.1: 어느 장 어느 칸에도 주민번호 · 전화 · 휴대폰 모양, @ 메일, 우편번호 값, 번지까지 든 주소가 없다', SLOW, () => {
    const { cells } = cellsOf(contactHapbon())
    const texts = cells.filter((cell) => typeof cell.value === 'string').map((cell) => ({ ...cell, value: String(cell.value) }))
    expect(texts.length).toBeGreaterThan(10_000)
    const { people } = month()
    const postcodes = new Set(Array.from({ length: 400 }, (_, i) => postcodeOf(i)))
    for (const { sheet, row, col, value } of texts) {
      const at = `${sheet} ${row}:${col} ${value}`
      expect(RRN_SHAPE.test(value), at).toBe(false)
      expect(PHONE_SHAPE.test(value), at).toBe(false)
      expect(value.includes('@'), at).toBe(false)
      expect(postcodes.has(value), at).toBe(false)
    }
    const joined = texts.map((cell) => cell.value).join('\n')
    for (const value of [...people.rrns, ...people.phones, ...people.addresses]) expect(joined.includes(value), value).toBe(false)
  })

  it('AC-11115.1: 주소 · 동네 칸은 toRegion 결과뿐이고 성명은 첫 장 성명 칸에만 있다', SLOW, () => {
    const bytes = contactHapbon()
    const { cells, header } = cellsOf(bytes)
    const areas = new Set(UIS_FAKE_ADDRESSES.map((one) => one.area))
    const address = header('환자별 소모 통계', 3).indexOf('주소')
    const town = header('환자', 0).indexOf('동네')
    const name = header('환자별 소모 통계', 3).indexOf('성명')
    expect([address, town, name].every((col) => col >= 0)).toBe(true)
    const regionCells = cells.filter(
      (cell) => (cell.sheet === '환자별 소모 통계' && cell.row > 3 && cell.col === address) || (cell.sheet === '환자' && cell.row > 0 && cell.col === town),
    )
    expect(regionCells.length).toBeGreaterThan(100)
    for (const { sheet, row, value } of regionCells) {
      expect(areas.has(String(value)), `${sheet} ${row}`).toBe(true)
      expect(toRegion(String(value)), `${sheet} ${row}`).toBe(value)
    }
    const names = new Set(month().people.names)
    const named = cells.filter((cell) => names.has(String(cell.value)))
    expect(named.length).toBeGreaterThan(100)
    for (const cell of named) expect([cell.sheet, cell.col], `${cell.row}`).toEqual(['환자별 소모 통계', name])
  })
})
