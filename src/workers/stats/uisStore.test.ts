import { afterEach, describe, expect, it, vi } from 'vitest'
import { eachDay } from '@/lib/analytics/dates'
import { uisCapsOf } from '@/lib/analytics/uisCaps'
import { settleMergeBatch } from '@/lib/parsers/uisarang/merge/batch'
import { emptyUisStore } from '@/lib/parsers/uisarang/merge/store'
import { bookBytes, visitsRows } from '@/lib/parsers/uisarang/testBooks'
import { packBlob, unpackBlob } from '@/lib/uispull/blob'
import type { DateRange } from '@/types/dates'
import type { StatsWorkerMessage } from '@/types/stats'
import type { StatsUisMergeRequest, StatsUisStoreRequest, UisMergeReply } from '@/types/uisMerge'
import type { UisMonthBlob, UisPullAsk } from '@/types/uisPull'
import { requestUisStore, type WorkerLike } from '../statsClient'
import { createPullHost } from '../uispull/host'
import { clinicOf, fakeDoor, SECRETS, visitsLower, peopleOn, type FakeDoorOptions } from '../uispull/testDoor'
import { createStatsHost } from './jobs'

// 저장한 달 자료를 통계 Worker에 넣기(specs/uis-helper AC-18109.4 · .5). 불러오기 Worker가 만든 진짜 덩이를 쓴다(합성 자료)

const SLOW = { timeout: 60_000 }
const TODAY = '2026-12-18'
const SPAN = { from: '2026-12-07', to: '2026-12-09' }
const NOV = { from: '2026-11-26', to: '2026-11-27' }
const DAY = '2026-12-08'

type Door = ReturnType<typeof fakeDoor>
async function pulled(span: DateRange, over: Partial<FakeDoorOptions> = {}): Promise<Door> {
  const door = fakeDoor({ clinic: clinicOf(NOV.from, SPAN.to), ...over })
  const host = createPullHost(() => {}, { wait: () => Promise.resolve() })
  host.port(door.port)
  const ask: UisPullAsk = { type: 'pull', span, again: false, today: TODAY, nowHm: '09:30', codes: [], quiet: false }
  await host.request(ask)
  door.clear()
  return door
}

function statsHost(door?: Door) {
  const sent: StatsWorkerMessage[] = []
  const host = createStatsHost((message) => sent.push(message))
  if (door !== undefined) host.uisPort(door.port)
  return { host, sent }
}
const storeAsk = (streamId: string, span: DateRange | null = SPAN): StatsUisStoreRequest => ({ type: 'uis-store', streamId, span, today: TODAY, closeToday: false, groups: [] })
const mergeAsk = (streamId: string, files: Uint8Array<ArrayBuffer>[]): StatsUisMergeRequest => ({
  type: 'uis-merge', streamId, files: files.map((f) => f.slice().buffer as ArrayBuffer), today: TODAY, closeToday: false, groups: [],
})
function replyOf(message: StatsWorkerMessage | undefined): UisMergeReply {
  if (message?.type !== 'uis-merged') throw new Error(JSON.stringify(message))
  return message.reply
}
/** 손으로 넣은 원본: 12-08 위쪽 표(다른 숫자) · 아래쪽 표(다른 사람 수) */
const LOOSE = () => [
  bookBytes(visitsRows({ span: DAY, lines: [[DAY, 9, 4]] })),
  bookBytes(visitsLower(peopleOn(0).slice(0, 1), DAY)),
]

afterEach(() => vi.restoreAllMocks())

describe('AC-18109.4 저장한 달 자료가 합본과 같은 자리로', SLOW, () => {
  it('AC-18109.4 덮은 날 · 진료한 날 · 처방 건수가 나오고 통계 메모리가 생긴다', async () => {
    const door = await pulled(SPAN)
    const { host, sent } = statsHost(door)
    await host.uisLoad(storeAsk('s1'))
    expect(sent).toHaveLength(1)
    const reply = replyOf(sent[0])
    expect(reply.files).toEqual([{ status: 'hapbon', ...SPAN }])
    expect(reply.range).toEqual(SPAN)
    expect(reply.coverage.worked).toEqual(eachDay(SPAN))
    for (const kind of ['rxlog', 'paid', 'dayppl', 'daysum', 'paysum'] as const) expect(reply.coverage.kinds[kind]).toEqual([SPAN])
    expect(reply.view).not.toBeNull()
    expect(host.memory()).not.toBeNull()
    expect(reply.codeDays).toContainEqual([DAY, 'PT01', 2]) // 셋이 온 날
    const { caps } = uisCapsOf({ coverage: reply.coverage, range: SPAN, lastDay: SPAN.to, periodName: '이 기간' })
    expect(caps).toMatchObject({ pay: true, rxAmount: true, rxMonths: [] })
  })

  it('AC-18109.4 같은 자료를 합본으로 넣은 것과 창 메모리가 같다', async () => {
    const door = await pulled(SPAN)
    const { host } = statsHost(door)
    await host.uisLoad(storeAsk('s1'))
    const saved = (await unpackBlob(door.store.get('m-2026-12') as string)) as UisMonthBlob
    const { drop } = settleMergeBatch([{ status: 'read', read: { kind: 'hapbon', made: saved.made, covered: SPAN, parts: saved.parts } }])
    expect(host.uisStore().snapshot()).toEqual(emptyUisStore().add(drop).snapshot())
    // 총투여량은 줄에 그대로 남는다
    expect(host.uisStore().snapshot().days.rxlog[DAY].map((r) => r.dose).sort()).toEqual([0.5, 1, 1, 2])
  })

  it.each([['저장 자료 먼저', true], ['손으로 넣은 엑셀 먼저', false]])('AC-18109.4 손으로 넣은 원본 엑셀이 이긴다(%s)', async (_name, storeFirst) => {
    const door = await pulled(SPAN)
    const { host, sent } = statsHost(door)
    if (storeFirst) {
      await host.uisLoad(storeAsk('s1'))
      host.uisMerge(mergeAsk('m1', LOOSE()))
    } else {
      host.uisMerge(mergeAsk('m1', LOOSE()))
      await host.uisLoad(storeAsk('s1'))
    }
    expect(sent.map((m) => m.type)).toEqual(['uis-merged', 'uis-merged'])
    const { days, dayppl } = host.uisStore().snapshot()
    expect(days.daysum[DAY]).toEqual([{ day: DAY, patients: 9, newPatients: 4 }])
    expect(days.daysum['2026-12-07']).toEqual([{ day: '2026-12-07', patients: 2, newPatients: 0 }])
    expect(dayppl.find((c) => c.span.from === DAY)?.rows).toHaveLength(1)
    // 원본에 없는 것(환자별 수납)은 저장 자료 그대로
    expect(days.paid[DAY].length).toBeGreaterThan(1)
  })

  it('AC-18109.4 다시 읽으면 앞에 읽은 저장 자료를 갈아 끼운다(지워진 날이 남지 않고, 손으로 넣은 것은 그대로)', async () => {
    const door = await pulled(SPAN)
    const { host, sent } = statsHost(door)
    host.uisMerge(mergeAsk('m1', LOOSE()))
    await host.uisLoad(storeAsk('s1'))
    const saved = (await unpackBlob(door.store.get('m-2026-12') as string)) as UisMonthBlob
    saved.parts.covered.paid = [{ from: SPAN.from, to: SPAN.from }]
    saved.parts.paid = saved.parts.paid.filter((r) => r.day === SPAN.from)
    door.store.set('m-2026-12', await packBlob(saved))
    await host.uisLoad(storeAsk('s2'))
    expect(replyOf(sent.at(-1)).coverage.kinds.paid).toEqual([{ from: SPAN.from, to: SPAN.from }])
    expect(host.uisStore().snapshot().days.daysum[DAY][0].patients).toBe(9)
  })

  it('AC-18109.4 고른 기간의 달만 읽고, 기간을 안 주면 목록에 있는 달을 모두 읽는다', async () => {
    const door = await pulled({ from: NOV.from, to: SPAN.to })
    const loads = () => door.asks.filter((a) => a.cmd === 'uis.store.load').map((a) => a.args.name)
    const { host, sent } = statsHost(door)
    await host.uisLoad(storeAsk('s1'))
    expect(loads()).toEqual(['index', 'm-2026-12', 'rsv'])
    door.clear()
    await host.uisLoad(storeAsk('s2', null))
    expect(loads()).toEqual(['index', 'm-2026-11', 'm-2026-12', 'rsv'])
    expect(replyOf(sent[1]).range).toEqual({ from: NOV.from, to: SPAN.to })
  })

  it('AC-18109.3 저장해 둔 못 받은 처방 · 표를 달마다 함께 준다(이름 · 날짜만)', async () => {
    const door = await pulled({ from: NOV.from, to: SPAN.to }, {
      rx: () => ({ skip: ['MT30'] }),
      sheet: (a) => (a.report === 'income' && a.grid === 'upper' && a.from === DAY ? { fail: 'E-AUTO-UIS-READ' } : undefined),
    })
    const { host, sent } = statsHost(door)
    await host.uisLoad(storeAsk('s1', null))
    const MT30 = { code: 'MT30', name: '도수치료 30분' }
    expect(replyOf(sent[0]).gaps).toEqual([
      { month: '2026-11', rx: [MT30], sheets: [] },
      { month: '2026-12', rx: [MT30], sheets: [{ day: DAY, kind: 'paid' }, { day: DAY, kind: 'paysum' }] },
    ])
    // 파일로 넣은 답에는 없다
    host.uisMerge(mergeAsk('m1', LOOSE()))
    expect(replyOf(sent.at(-1)).gaps).toBeUndefined()
  })

  it('AC-18109.4 이 PC에 받은 것이 없으면 빈 답(0으로 채우지 않음)', async () => {
    const { host, sent } = statsHost(fakeDoor({ clinic: clinicOf(SPAN.from, SPAN.to) }))
    await host.uisLoad(storeAsk('s1'))
    expect(replyOf(sent[0])).toMatchObject({ files: [], range: null, view: null })
    expect(host.memory()).toBeNull()
  })
})

describe('AC-18109.4 못 읽을 때', SLOW, () => {
  it('AC-18109.4 덩이가 깨졌으면 E-UIS-STORE만 보내고 앞 자료는 그대로다', async () => {
    const door = await pulled(SPAN)
    const { host, sent } = statsHost(door)
    await host.uisLoad(storeAsk('s1'))
    const before = host.uisStore().snapshot()
    door.store.set('m-2026-12', 'AAAA')
    await host.uisLoad(storeAsk('s2'))
    expect(sent[1]).toEqual({ type: 'failed', streamId: 's2', code: 'E-UIS-STORE' })
    expect(host.uisStore().snapshot()).toEqual(before)
  })

  it('AC-18109.4 목록에 있는 달의 파일이 없어도 E-UIS-STORE', async () => {
    const door = await pulled(SPAN)
    door.store.delete('m-2026-12')
    const { host, sent } = statsHost(door)
    await host.uisLoad(storeAsk('s1'))
    expect(sent).toEqual([{ type: 'failed', streamId: 's1', code: 'E-UIS-STORE' }])
  })

  it('AC-18109.4 포트가 없거나 끊기면 번호로 답한다', async () => {
    const none = statsHost()
    await none.host.uisLoad(storeAsk('s1'))
    expect(none.sent).toEqual([{ type: 'failed', streamId: 's1', code: 'E-BRIDGE-DISCONNECTED' }])
    const cut = statsHost(fakeDoor({ clinic: clinicOf(SPAN.from, SPAN.to), on: () => 'E-BRIDGE-DISCONNECTED' }))
    await cut.host.uisLoad(storeAsk('s1'))
    expect(cut.sent).toEqual([{ type: 'failed', streamId: 's1', code: 'E-BRIDGE-DISCONNECTED' }])
  })

  it('AC-18109.4 화면이 답을 받지 못했으면 앞 상태로 되돌린다', async () => {
    const door = await pulled(SPAN)
    const { host } = statsHost(door)
    host.uisMerge(mergeAsk('m1', LOOSE()))
    host.uisSettle({ type: 'uis-settle', streamId: 'm1', took: true })
    const before = host.uisStore().snapshot()
    await host.uisLoad(storeAsk('s1'))
    expect(host.uisStore().snapshot()).not.toEqual(before)
    host.uisSettle({ type: 'uis-settle', streamId: 's1', took: false })
    expect(host.uisStore().snapshot()).toEqual(before)
  })
})

describe('AC-18109.5 화면으로 가는 답', SLOW, () => {
  it('AC-18109.5 차트번호 · 이름 · 전화 · 생년월일 · 동네가 없다(날마다 저장 계획 포함)', async () => {
    const door = await pulled(SPAN)
    const { host, sent } = statsHost(door)
    await host.uisLoad(storeAsk('s1'))
    // 동네는 지금 합치기 답(view)이 합계로 싣는 것이라 여기서는 원문만 본다
    const text = JSON.stringify(sent)
    for (const secret of SECRETS.filter((s) => s !== '가상동')) expect(text.includes(secret), secret).toBe(false)
    expect(replyOf(sent[0]).save.stats[0].covered).toEqual(SPAN)
    expect(replyOf(sent[0]).save.revenue).toHaveLength(3)
  })

  it('AC-18109.4 requestUisStore: 고른 칸만 보내고 답을 받았다고 알린다. 실패는 번호로 던진다', async () => {
    const door = await pulled(SPAN)
    const got: unknown[] = []
    const worker: WorkerLike = {
      onmessage: null,
      onerror: null,
      onmessageerror: null,
      postMessage(message: unknown) {
        const request = structuredClone(message) as StatsUisStoreRequest | { type: 'uis-settle'; streamId: string; took: boolean }
        got.push(request)
        if (request.type === 'uis-store') void host.uisLoad(request)
        else host.uisSettle(request)
      },
    }
    const host = createStatsHost((message) => worker.onmessage?.call(worker as unknown as Worker, { data: structuredClone(message) } as MessageEvent))
    host.uisPort(door.port)
    const groups = [{ id: 'g1', name: '이름은 안 감', codes: ['PT01'] }] as never
    const reply = await requestUisStore(worker, { span: SPAN, today: TODAY, closeToday: false, groups })
    expect(reply.range).toEqual(SPAN)
    expect(got[0]).toMatchObject({ type: 'uis-store', span: SPAN, today: TODAY, closeToday: false, groups: [{ id: 'g1', codes: ['PT01'] }] })
    expect(JSON.stringify(got[0])).not.toContain('이름은 안 감')
    expect(got[1]).toMatchObject({ type: 'uis-settle', took: true })
    door.store.set('index', 'AAAA')
    await expect(requestUisStore(worker, { span: SPAN, today: TODAY, closeToday: false })).rejects.toMatchObject({ code: 'E-UIS-STORE' })
    expect(got.at(-1)).toMatchObject({ type: 'uis-settle', took: false })
  })
})
