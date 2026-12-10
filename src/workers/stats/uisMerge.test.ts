import { afterEach, describe, expect, it, vi } from 'vitest'
import { makeFakeUisarang, UIS_FAKE_MONTH, UIS_FAKE_TODAY, type UisFakeFile, type UisFakeMonth } from '../../../fixtures/make-fake-uisarang'
import { eachDay } from '@/lib/analytics/dates'
import { uisCapsOf } from '@/lib/analytics/uisCaps'
import { readHapbon } from '@/lib/parsers/uisarang/hapbon/read'
import { emptyUisStore } from '@/lib/parsers/uisarang/merge/store'
import { toStatsRows } from '@/lib/parsers/uisarang/merge/toStatsRows'
import { readUisFile } from '@/lib/parsers/uisarang/readFile'
import { bookBytes, codesRows, paidRows, rxlogRows, rxRows, TODAY as BOOK_TODAY, type RxlogLine } from '@/lib/parsers/uisarang/testBooks'
import type { StatsWorkerMessage } from '@/types/stats'
import type { StatsUisMergeRequest, UisMergeReply } from '@/types/uisMerge'
import { boardJob } from './board'
import { createStatsHost, loadJob } from './jobs'
import { uisHapbonJob, uisMergeJob, type UisMergeOutcome } from './uisMerge'

// 통계 Worker의 의사랑 합치기 일(specs/uis-merge design.md §1 · §9, TASK-15). 파일 바이트 → 읽기 → 같은 번 정리 → 창 메모리 → StatsRowsData →
// 지금 loadJob → 저장 계획 → 숫자만 든 답. 큰 시험 자료는 TASK-2 가짜 의사랑 한 달(실제 환자 자료 아님)이고, 작은 것은 testBooks 꾸러미다

// toStatsRows가 70만 줄을 넘었다고 답하게 할 수 있게 흉내(spy)로 감싼다. 하는 일은 진짜 함수 그대로다
vi.mock('@/lib/parsers/uisarang/merge/toStatsRows', async (importOriginal) => {
  const real = await importOriginal<typeof import('@/lib/parsers/uisarang/merge/toStatsRows')>()
  return { ...real, toStatsRows: vi.fn(real.toStatsRows) }
})

const SLOW = { timeout: 120_000 }
const MONTH = { from: UIS_FAKE_MONTH.from, to: UIS_FAKE_MONTH.to }

afterEach(() => {
  vi.unstubAllGlobals()
})

// ── 시험 자료 ───────────────────────────────────────────

let fake: UisFakeMonth | null = null
/** 가짜 한 달(한 번만 만든다) */
const month = (): UisFakeMonth => (fake ??= makeFakeUisarang())
/** 한 번에 넣을 원본: 환자별 수납은 날 칸 있는 한 달 파일 하나(하루 파일은 같은 자료의 다른 판) */
const looseFiles = (): UisFakeFile[] => month().files.filter((file) => file.dated !== false)
const fileOf = (kind: UisFakeFile['kind']): UisFakeFile => {
  const found = looseFiles().find((file) => file.kind === kind)
  if (found === undefined) throw new Error(kind)
  return found
}
/** 바이트 사본(화면이 transfer로 보낸 ArrayBuffer 꼴) */
const bufferOf = (bytes: Uint8Array): ArrayBuffer => bytes.slice().buffer as ArrayBuffer
const buffersOf = (files: readonly UisFakeFile[]) => files.map((file) => bufferOf(file.bytes))

type MergeAsk = Omit<StatsUisMergeRequest, 'type' | 'streamId'>
const askOf = (files: MergeAsk['files'], over: Partial<MergeAsk> = {}): MergeAsk => ({ files, today: UIS_FAKE_TODAY, closeToday: false, groups: [], ...over })

function mustMerge(outcome: UisMergeOutcome) {
  if (!outcome.ok) throw new Error(outcome.code)
  return outcome
}

let monthDone: ReturnType<typeof mustMerge> | null = null
/** 가짜 한 달 원본을 빈 창에 한 번에 넣은 결과(한 번만 만든다) */
const mergedMonth = () => (monthDone ??= mustMerge(uisMergeJob(emptyUisStore(), askOf(buffersOf(looseFiles())), loadJob)))

/** 작은 꾸러미(testBooks): 처방 기록 이틀 · 환자별 수납 하루 · 처방 목록 */
const SMALL = () => [bookBytes(rxlogRows()), bookBytes(paidRows()), bookBytes(codesRows())].map(bufferOf)
const smallAsk = (files: MergeAsk['files'] = SMALL()): MergeAsk => ({ files, today: BOOK_TODAY, closeToday: false, groups: [] })
const mergeRequest = (streamId: string, files: ArrayBuffer[] = SMALL()): StatsUisMergeRequest => ({ type: 'uis-merge', streamId, ...smallAsk(files) })
/** 11-02 처방 기록 숫자가 다른 판(같은 날 다른 줄) */
const OTHER_RXLOG: readonly RxlogLine[] = [
  { day: '2026-11-02', chart: '880077', code: 'PT02', name: '물리치료 간섭파', doctor: '원장 A', visit: '초진', room: '원장 A' },
  { day: '2026-11-03', chart: '880077', code: 'PT01', name: '물리치료 표층열', doctor: '원장 A', visit: '재진', room: '원장 A' },
]

function hostUnderTest() {
  const sent: Array<{ message: StatsWorkerMessage; transfer: Transferable[] | undefined }> = []
  const host = createStatsHost((message, transfer) => sent.push({ message, transfer }))
  return { host, sent, messages: () => sent.map(({ message }) => message) }
}

function replyOf(message: StatsWorkerMessage | undefined): UisMergeReply {
  if (message?.type !== 'uis-merged') throw new Error(JSON.stringify(message))
  return message.reply
}

// 답 안의 글자(열쇠 포함)
function textsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (Array.isArray(value)) return value.flatMap(textsIn)
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([k, v]) => [k, ...textsIn(v)])
  return []
}

const countBy = <T>(items: readonly T[], keyOf: (item: T) => string) => {
  const counts = new Map<string, number>()
  for (const item of items) counts.set(keyOf(item), (counts.get(keyOf(item)) ?? 0) + 1)
  return counts
}

// ── 시험 ────────────────────────────────────────────────

describe('AC-11109.1 uis-merge 일: 읽기 · 같은 번 정리 · 합치기 · StatsRowsData · loadJob · 저장 계획 → 숫자만 든 답', () => {
  it('AC-11109.1: 답은 파일 결과 · 알림 · 덮은 날 · 처방 목록 코드 · 합친 범위 · 저장 계획 · 처방량 기간 · (날, 코드) 건수 · StatsLoaded다', SLOW, () => {
    const { reply } = mergedMonth()
    expect(Object.keys(reply).sort()).toEqual(['codeDays', 'codes', 'coverage', 'files', 'notices', 'range', 'rxPeriods', 'save', 'view'])
  })

  it('AC-11109.1: 파일 결과는 넣은 차례 그대로 종류 · 덮는 날이다', SLOW, () => {
    const { reply } = mergedMonth()
    const files = looseFiles()
    expect(reply.files).toHaveLength(files.length)
    reply.files.forEach((result, i) => {
      const file = files[i]
      expect(result.status, file.name).toBe('read')
      if (result.status !== 'read') return
      expect(result.kind, file.name).toBe(file.kind)
      if ('covered' in result) expect(result.covered, file.name).toStrictEqual(file.span)
      if ('span' in result) expect({ from: result.span.from, to: result.span.to }, file.name).toStrictEqual(file.span)
    })
    expect(reply.notices).toEqual([])
  })

  it('AC-11109.1: 덮은 날 · 일한 날 · 합친 범위 · 처방 목록 코드는 가짜 한 달 정답과 같다', SLOW, () => {
    const { reply } = mergedMonth()
    const { answer } = month()
    const worked = answer.days.map((day) => day.day)
    expect(reply.range).toStrictEqual(MONTH)
    expect(reply.coverage.range).toStrictEqual(MONTH)
    for (const kind of ['rxlog', 'paid', 'dayppl', 'daysum'] as const) expect(reply.coverage.kinds[kind], kind).toStrictEqual([MONTH])
    expect(reply.coverage.kinds.paysum.flatMap((range) => eachDay(range))).toEqual(worked)
    expect(reply.coverage.rxPeriods).toStrictEqual([MONTH])
    expect(reply.coverage.worked).toEqual(worked)

    const codes = readUisFile(fileOf('codes').bytes, UIS_FAKE_TODAY, 'merge')
    if (codes.status !== 'read' || codes.read.kind !== 'codes') throw new Error('처방 목록')
    expect(reply.codes).toEqual(codes.read.rows.map((row) => row.code))
    expect(reply.coverage.codes).toBe(reply.codes.length)
  })

  it('AC-11109.1: 처방량 기간 합은 기간별처방통계 그대로(코드 · 이름 · 양 · 금액만)', SLOW, () => {
    const { reply } = mergedMonth()
    const { answer } = month()
    expect(reply.rxPeriods.map(({ from, to }) => ({ from, to }))).toStrictEqual([MONTH])
    const [period] = reply.rxPeriods
    expect(Object.keys(period).sort()).toEqual(['from', 'payload', 'to'])
    expect(period.payload.rows.map(({ code, qty, amount }) => ({ code, qty, amount })).sort((a, b) => a.code.localeCompare(b.code))).toEqual(
      answer.rx.map(({ code, qty, amount }) => ({ code, qty, amount })).sort((a, b) => a.code.localeCompare(b.code)),
    )
  })

  it('AC-11109.1: (날, 코드) 건수는 처방 기록 (차트, 날, 코드) 줄 수다', SLOW, () => {
    const { reply } = mergedMonth()
    const rxlog = readUisFile(fileOf('rxlog').bytes, UIS_FAKE_TODAY, 'merge')
    if (rxlog.status !== 'read' || rxlog.read.kind !== 'rxlog') throw new Error('처방 기록')
    const expected = [...countBy(rxlog.read.rows, (row) => `${row.day}|${row.code}`)]
      .map(([key, count]): [string, string, number] => [key.slice(0, 10), key.slice(11), count])
      .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]))
    expect(reply.codeDays).toEqual(expected)
    const visitsWithCode = countBy(reply.codeDays, ([, code]) => code)
    for (const [code] of visitsWithCode) expect(month().answer.rx.some((rx) => rx.code === code), code).toBe(true)
  })

  it('AC-11109.1: 저장 계획은 날 합계 한 달 · 날마다 매출 · 처방량 한 기간 · 날마다 나이대(가짜 한 달 정답과 같음)다', SLOW, () => {
    const { reply } = mergedMonth()
    const { answer } = month()
    const worked = answer.days.map((day) => day.day)
    expect(reply.save.refused).toEqual([])
    expect(reply.save.stats.map((line) => line.covered)).toStrictEqual([MONTH])
    expect(reply.save.stats[0].days.map((day) => day.day)).toEqual(worked)
    expect(reply.save.revenue.map((line) => line.row.date)).toEqual(worked)
    const rx = reply.save.periods.filter((line) => line.kind === 'rx')
    expect(rx.map(({ from, to }) => ({ from, to }))).toStrictEqual([MONTH])
    const ages = reply.save.periods.filter((line) => line.kind === 'age')
    expect(ages.map((line) => ({ day: line.from, ...('bands' in line.payload ? { bands: line.payload.bands, newBands: line.payload.newBands } : {}) }))).toEqual(
      answer.ages,
    )
  })

  it('AC-11109.1: StatsLoaded는 합친 StatsRowsData로 지금 loadJob을 부른 답이고, 메모리의 날 숫자는 가짜 한 달 정답과 같다', SLOW, () => {
    const { reply, loaded } = mergedMonth()
    const { answer } = month()
    expect(reply.view).not.toBeNull()
    expect(reply.view?.range).toStrictEqual(MONTH)
    expect(reply.view?.checks.noFirst).toBe(answer.counts.noFirst)
    expect(loaded).not.toBeNull()
    expect(loaded?.memory.range).toStrictEqual(MONTH)
    expect(loaded?.memory.days.filter((day) => day.patients > 0).map(({ date, patients, newPatients }) => ({ day: date, patients, newPatients }))).toEqual(
      answer.days.map(({ day, patients, newPatients }) => ({ day, patients, newPatients })),
    )
    expect(loaded?.bit.range).toStrictEqual(MONTH)
  })

  it('AC-11109.1: 덮은 날이 하나도 없으면(처방 목록만) StatsLoaded는 null이고 메모리를 만들지 않는다', () => {
    const outcome = mustMerge(uisMergeJob(emptyUisStore(), smallAsk([bufferOf(bookBytes(codesRows()))]), loadJob))
    expect(outcome.reply.view).toBeNull()
    expect(outcome.loaded).toBeNull()
    expect(outcome.reply.codes).toEqual(['PT01', 'IN03', 'MT30', 'ES1'])
    expect(outcome.reply.range).toBeNull()
  })

  it('AC-11109.1: 화면이 꺼내지 못한 파일 자리(번호)는 그 번호로 받지 않고, 나머지는 읽는다', () => {
    const [rxlog] = SMALL()
    const outcome = mustMerge(uisMergeJob(emptyUisStore(), smallAsk(['E-UIS-TOO-BIG', rxlog, 'E-UIS-UNREADABLE']), loadJob))
    expect(outcome.reply.files).toEqual([
      { status: 'refused', code: 'E-UIS-TOO-BIG', kind: null, span: null },
      { status: 'read', kind: 'rxlog', covered: { from: '2026-11-02', to: '2026-11-03' } },
      { status: 'refused', code: 'E-UIS-UNREADABLE', kind: null, span: null },
    ])
  })

  it('AC-11109.1: 엑셀이 아닌 바이트는 그 파일만 받지 않는다', () => {
    const junk = bufferOf(new TextEncoder().encode('가짜 아닌 파일'))
    const outcome = mustMerge(uisMergeJob(emptyUisStore(), smallAsk([junk, ...SMALL()]), loadJob))
    expect(outcome.reply.files[0]).toMatchObject({ status: 'refused' })
    expect(outcome.reply.files.slice(1).map((file) => file.status)).toEqual(['read', 'read', 'read'])
  })
})

describe('AC-11109.2 Worker 답에는 환자 글자가 없다', () => {
  it('AC-11109.2: 가짜 파일의 차트번호 · 이름 · 생년월일 · 동네 · 주민번호 · 전화 · 주소 글자가 답 JSON 어디에도 없다', SLOW, () => {
    const { reply } = mergedMonth()
    const { people } = month()
    const texts = textsIn(reply)
    const leaked = (values: readonly string[]) => values.filter((value) => texts.some((text) => text.includes(value)))
    expect(leaked(people.charts)).toEqual([])
    expect(leaked(people.names)).toEqual([])
    expect(leaked(people.births)).toEqual([])
    expect(leaked(people.areas)).toEqual([])
    expect(leaked(people.rrns)).toEqual([])
    expect(leaked(people.phones)).toEqual([])
    expect(leaked(people.addresses)).toEqual([])
    // 구조화 복제로 화면에 가는 그대로도 같다
    const cloned = JSON.stringify(structuredClone(reply))
    for (const chart of people.charts) expect(cloned.includes(`"${chart}"`), chart).toBe(false)
  })

  it('AC-11109.2: Worker 입구가 보내는 uis-merged 메시지에도 환자 글자가 없다', SLOW, () => {
    const { host, messages } = hostUnderTest()
    host.uisMerge({ type: 'uis-merge', streamId: 'm1', ...askOf(buffersOf(looseFiles())) })
    const [message] = messages()
    expect(message.type).toBe('uis-merged')
    const texts = textsIn(message)
    for (const value of [...month().people.charts, ...month().people.names, ...month().people.births, ...month().people.areas]) {
      expect(texts.some((text) => text.includes(value)), value).toBe(false)
    }
  })
})

describe('AC-11109.5 다음 넣기는 앞 합친 자료에 더해 다시 만들고 다시 loadJob한다', () => {
  it('AC-11109.5: 두 번에 나눠 넣어도 한 번에 넣은 것과 덮은 날 · StatsLoaded · 메모리가 같다', SLOW, () => {
    const files = looseFiles()
    const first = files.filter((file) => ['rxlog', 'dayppl', 'codes'].includes(file.kind))
    const second = files.filter((file) => !['rxlog', 'dayppl', 'codes'].includes(file.kind))
    const one = mustMerge(uisMergeJob(emptyUisStore(), askOf(buffersOf(first)), loadJob))
    expect(one.reply.coverage.kinds.paid).toEqual([])
    const two = mustMerge(uisMergeJob(one.store, askOf(buffersOf(second)), loadJob))
    const whole = mergedMonth()
    expect(two.reply.coverage).toStrictEqual(whole.reply.coverage)
    expect(two.reply.view).toStrictEqual(whole.reply.view)
    expect(two.loaded?.memory.days).toStrictEqual(whole.loaded?.memory.days)
    expect(two.reply.files).toHaveLength(second.length)
    // 저장 계획은 이번에 새로 덮인 것만: 처방 기록만 다시 든 날이 아니라 수납 · 날 합계 · 처방량 · 매출
    expect(two.reply.save.stats.map((line) => line.covered)).toStrictEqual([MONTH])
    expect(two.reply.save.periods.filter((line) => line.kind === 'rx')).toHaveLength(1)
  })

  it('AC-11109.5: 앞 번과 같은 날 숫자가 다르면 나중 번이 이기고 알림(E-UIS-REPLACED)이 답에 실린다', () => {
    const one = mustMerge(uisMergeJob(emptyUisStore(), smallAsk(), loadJob))
    const other = bufferOf(bookBytes(rxlogRows({ lines: OTHER_RXLOG })))
    const two = mustMerge(uisMergeJob(one.store, smallAsk([other]), loadJob))
    expect(two.reply.notices).toEqual([{ file: 0, kind: 'rxlog', days: ['2026-11-02', '2026-11-03'] }])
    expect(two.reply.codeDays).toEqual([
      ['2026-11-02', 'PT02', 1],
      ['2026-11-03', 'PT01', 1],
    ])
  })

  it('AC-11109.5: 읽기 뒤 실패(loadJob 예외)면 E-ANALYZE-FAILED이고 넘긴 창 메모리는 그대로다(예외 글을 옮기지 않음)', () => {
    const one = mustMerge(uisMergeJob(emptyUisStore(), smallAsk(), loadJob))
    const before = JSON.stringify(one.store.snapshot())
    const leak = '차트 880077'
    const outcome = uisMergeJob(one.store, smallAsk([bufferOf(bookBytes(rxlogRows({ lines: OTHER_RXLOG })))]), () => {
      throw new Error(leak)
    })
    expect(outcome).toEqual({ ok: false, code: 'E-ANALYZE-FAILED' })
    expect(JSON.stringify(outcome)).not.toContain(leak)
    expect(JSON.stringify(one.store.snapshot())).toBe(before)
  })

  it('AC-11109.5: 오늘이 날짜가 아니면 읽지 않고 E-ANALYZE-FAILED', () => {
    expect(uisMergeJob(emptyUisStore(), { ...smallAsk(), today: '어제' }, loadJob)).toEqual({ ok: false, code: 'E-ANALYZE-FAILED' })
  })
})

describe('AC-11108.10 70만 줄을 넘으면 그 번 전체를 합치지 않는다', () => {
  it('AC-11108.10: toStatsRows가 E-UIS-MERGE-BIG이면 그 번호로 실패하고 창 메모리는 앞 상태 그대로다', () => {
    const one = mustMerge(uisMergeJob(emptyUisStore(), smallAsk(), loadJob))
    vi.mocked(toStatsRows).mockReturnValueOnce({ ok: false, code: 'E-UIS-MERGE-BIG' })
    const before = JSON.stringify(one.store.snapshot())
    expect(uisMergeJob(one.store, smallAsk([bufferOf(bookBytes(rxlogRows({ lines: OTHER_RXLOG })))]), loadJob)).toEqual({
      ok: false,
      code: 'E-UIS-MERGE-BIG',
    })
    expect(JSON.stringify(one.store.snapshot())).toBe(before)
  })

  it('AC-11108.10: Worker 입구는 failed E-UIS-MERGE-BIG을 보내고 창 메모리 · 통계 메모리를 앞 것 그대로 둔다', () => {
    const { host, messages } = hostUnderTest()
    host.uisMerge(mergeRequest('m1'))
    const store = host.uisStore()
    const memory = host.memory()
    expect(memory).not.toBeNull()
    vi.mocked(toStatsRows).mockReturnValueOnce({ ok: false, code: 'E-UIS-MERGE-BIG' })
    host.uisMerge(mergeRequest('m2', [bufferOf(bookBytes(rxlogRows({ lines: OTHER_RXLOG })))]))
    expect(messages()[1]).toEqual({ type: 'failed', streamId: 'm2', code: 'E-UIS-MERGE-BIG' })
    expect(host.uisStore()).toBe(store)
    expect(host.memory()).toBe(memory)
    // 다시 넣으면 앞 번(m1)과 견줘 알림이 난다 — 실패한 번은 남지 않았다
    host.uisMerge(mergeRequest('m3', [bufferOf(bookBytes(rxlogRows({ lines: OTHER_RXLOG })))]))
    expect(replyOf(messages()[2]).notices).toEqual([{ file: 0, kind: 'rxlog', days: ['2026-11-02', '2026-11-03'] }])
  })

  it('AC-11109.5: Worker 입구의 그 밖 실패는 failed E-ANALYZE-FAILED이고 창 메모리는 그대로다', () => {
    const { host, messages } = hostUnderTest()
    host.uisMerge(mergeRequest('m1'))
    const store = host.uisStore()
    host.uisMerge({ ...mergeRequest('m2'), today: `틀린날짜${'880077'}` })
    expect(messages()[1]).toEqual({ type: 'failed', streamId: 'm2', code: 'E-ANALYZE-FAILED' })
    expect(host.uisStore()).toBe(store)
  })
})

describe('AC-11107.5 합친 자료는 Worker 메모리에만 있다', () => {
  it('AC-11107.5: 새 Worker(창을 새로 열거나 새로 고침)는 빈 창 메모리에서 시작한다', () => {
    const first = hostUnderTest()
    first.host.uisMerge(mergeRequest('m1'))
    expect(first.host.uisStore().coverage().range).not.toBeNull()
    const second = hostUnderTest()
    expect(second.host.uisStore().coverage().range).toBeNull()
    expect(second.host.memory()).toBeNull()
  })

  it('AC-11107.5: 합치기 · 합본 만들기는 브라우저 저장소를 건드리지 않는다', () => {
    const touched: string[] = []
    const trap = (name: string) =>
      new Proxy(
        {},
        {
          get(_target, key) {
            touched.push(`${name}.${String(key)}`)
            throw new Error(name)
          },
        },
      )
    for (const name of ['localStorage', 'sessionStorage', 'indexedDB', 'caches']) vi.stubGlobal(name, trap(name))
    const { host, messages } = hostUnderTest()
    host.uisMerge(mergeRequest('m1'))
    host.uisHapbon({ type: 'uis-hapbon', streamId: 'h1', today: BOOK_TODAY, nowHm: '09:30' })
    expect(messages().map((message) => message.type)).toEqual(['uis-merged', 'uis-hapbon-result'])
    expect(touched).toEqual([])
  })
})

describe('AC-11113.2 uis-hapbon 일: 창 메모리 전체로 합본 바이트와 이름', () => {
  it('AC-11113.2: 합친 범위 이름(의사랑합본_시작-끝.xlsx)과 xlsx 바이트를 만들고, 다시 읽으면 만든 때가 오늘 · 지금이다', SLOW, () => {
    const { store } = mergedMonth()
    const made = uisHapbonJob(store, { today: UIS_FAKE_TODAY, nowHm: '09:30' })
    expect(made.fileName).toBe('의사랑합본_20261101-20261130.xlsx')
    expect(made.bytes).toBeInstanceOf(ArrayBuffer)
    const back = readHapbon(new Uint8Array(made.bytes), UIS_FAKE_TODAY)
    if (back.status !== 'read') throw new Error(back.code)
    expect(back.read.made).toBe('2026-12-10 09:30')
    expect(back.read.covered).toStrictEqual(MONTH)
  })

  it('AC-11113.2: Worker 입구는 uis-hapbon-result로 바이트 · 이름을 보내고 바이트는 transfer 목록에 싣는다. 창 메모리는 바꾸지 않는다', () => {
    const { host, sent } = hostUnderTest()
    host.uisMerge(mergeRequest('m1'))
    const store = host.uisStore()
    host.uisHapbon({ type: 'uis-hapbon', streamId: 'h1', today: BOOK_TODAY, nowHm: '18:05' })
    const { message, transfer } = sent[1]
    if (message.type !== 'uis-hapbon-result') throw new Error(message.type)
    expect(message).toStrictEqual({ type: 'uis-hapbon-result', streamId: 'h1', bytes: message.bytes, fileName: '의사랑합본_20261102-20261103.xlsx' })
    expect(transfer).toEqual([message.bytes])
    expect(transfer?.[0]).toBe(message.bytes)
    expect(host.uisStore()).toBe(store)
  })

  it.each([
    ['시각이 HH:MM이 아님', { today: BOOK_TODAY, nowHm: '9시 30분' }],
    ['오늘이 날짜가 아님', { today: '오늘', nowHm: '09:30' }],
  ])('AC-11113.2: %s이면 failed E-ANALYZE-FAILED(번호뿐)', (_name, over) => {
    const { host, messages } = hostUnderTest()
    host.uisMerge(mergeRequest('m1'))
    host.uisHapbon({ type: 'uis-hapbon', streamId: 'h1', ...over })
    expect(messages()[1]).toEqual({ type: 'failed', streamId: 'h1', code: 'E-ANALYZE-FAILED' })
  })
})

describe('AC-11114.5 합본으로 덮은 날 = 그 합본 합본 정보의 종류별 덮은 날', () => {
  it('AC-11114.5: 합본 하나만 넣은 새 창의 덮은 날 · 처방량 기간 · 처방 목록 수 · 합친 범위가 합본을 만든 창과 같다', SLOW, () => {
    const made = mergedMonth()
    const { bytes } = uisHapbonJob(made.store, { today: UIS_FAKE_TODAY, nowHm: '09:30' })
    const again = mustMerge(uisMergeJob(emptyUisStore(), askOf([bytes]), loadJob))
    expect(again.reply.files).toEqual([{ status: 'hapbon', from: MONTH.from, to: MONTH.to }])
    expect(again.reply.coverage).toStrictEqual(made.reply.coverage)
    expect(again.reply.range).toStrictEqual(MONTH)
    expect(again.reply.view).toStrictEqual(made.reply.view)
  })

  it('AC-11114.5: 망가진 합본 바이트는 그 파일만 받지 않는다', () => {
    const { host, messages } = hostUnderTest()
    host.uisMerge(mergeRequest('m1'))
    host.uisHapbon({ type: 'uis-hapbon', streamId: 'h1', today: BOOK_TODAY, nowHm: '09:30' })
    const made = messages()[1]
    if (made.type !== 'uis-hapbon-result') throw new Error(made.type)
    const outcome = mustMerge(uisMergeJob(emptyUisStore(), smallAsk([made.bytes.slice(0, 200)]), loadJob))
    expect(outcome.reply.files[0]).toMatchObject({ status: 'refused' })
  })
})

describe('AC-11115.2 새 Worker 파일은 환자 자료 구역 규칙을 지킨다', () => {
  it('AC-11115.2: uisMerge.ts · jobs.ts · stats.worker.ts · statsClient.ts는 lint 오류가 없다(네트워크 · console · 저장소 · React/supabase import 막기)', { timeout: 60_000 }, async () => {
    const files = ['src/workers/stats/uisMerge.ts', 'src/workers/stats/jobs.ts', 'src/workers/stats.worker.ts', 'src/workers/statsClient.ts']
    const { ESLint } = await import('eslint')
    const results = await new ESLint({ cwd: process.cwd() }).lintFiles(files)
    expect(results).toHaveLength(files.length)
    const errors = results.flatMap((r) => r.messages.filter((m) => m.severity === 2).map((m) => `${r.filePath}:${m.line} ${m.ruleId}`))
    expect(errors).toEqual([])
  })
})

describe('AC-11109.4 화면과 Worker가 같은 합친 범위를 본다(처방량 기간도 든다)', () => {
  // 1월에 11월 합본 + 12월 처방량(기간별처방통계)만 넣고 지난달(12월)을 본다. 화면은 답의 range로 보드 덮개 · 의사랑 글을 고르고(boardCovers),
  // Worker 보드는 통계 메모리 범위(view.range)로 답한다 — 둘이 다르면 화면은 옛 의사랑 글을 그리는데 Worker는 0명 합계를 준다
  const JAN = '2027-01-15'
  const DECEMBER = { from: '2026-12-01', to: '2026-12-31' }

  it('AC-11109.4 · AC-11108.1: 11월 합본 + 12월 처방량만 → 답의 합친 범위 = 통계 메모리 범위 = 11-01 ~ 12-31, 12월 보드를 Worker가 답하고 화면 셈도 그 범위 안으로 본다', SLOW, () => {
    const hapbon = uisHapbonJob(mergedMonth().store, { today: UIS_FAKE_TODAY, nowHm: '18:00' })
    const december = bufferOf(bookBytes(rxRows({ span: '2026-12-01 ~ 2026-12-31' })))
    const outcome = mustMerge(uisMergeJob(emptyUisStore(), askOf([hapbon.bytes, december], { today: JAN }), loadJob))
    expect(outcome.reply.files.map((file) => file.status)).toEqual(['hapbon', 'read'])

    expect(outcome.reply.range).toStrictEqual({ from: MONTH.from, to: DECEMBER.to })
    expect(outcome.reply.range).toStrictEqual(outcome.reply.view?.range)
    expect(outcome.reply.coverage.range).toStrictEqual(outcome.reply.range)
    const totals = boardJob(outcome.loaded?.bit ?? null, { ...DECEMBER, previous: null, today: JAN, appts: [] })
    expect(totals).not.toBeNull()

    // 화면 셈(uisCapsOf): 12월은 합친 범위 안인데 일한 날이 없다 — 환자별 수납 카드는 0명 숫자가 아니라 '환자별 수납 엑셀을 넣으면 보여요'
    const view = uisCapsOf({ coverage: outcome.reply.coverage, range: DECEMBER, lastDay: DECEMBER.to, periodName: '지난달' })
    expect(view.state).toBe('part')
    expect(view.caps.pay).toBe(false)
    expect(view.missing).toEqual(expect.arrayContaining(['rxlog', 'paid', 'dayppl', 'daysum']))
  })
})
