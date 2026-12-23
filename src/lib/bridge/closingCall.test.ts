// ERP 마감 명령 셋(closing.*)과 erp.open을 화면 통로로 부르기와 답 검사(spec erp-tab TASK-2, REQ-11402 · AC-11402.1·AC-11402.2 · AC-11401.6).
// Worker 없이 숫자 명령으로 온다. 자료는 모두 지어낸 값이고 진짜 도우미·비트·ERP에 붙지 않는다
import { describe, expect, it } from 'vitest'
import { readFillJob, type FillJob } from '@/lib/erp/fillJob'
import type { ChromeRuntimeLike, PortLike } from '@/types/bridge'
import { GROUP_KEYS, type AgeBand, type ClosingCodes, type ClosingDay, type ClosingDayArgs, type FoundCodes } from '@/types/closing'
import { isClosingCodes, isClosingDay, isErpOpened, isFoundCodes } from './closingResult'
import { checkResult, PROTOCOL } from './protocol'
import { LATEST_HELPER, MIN_EXTENSION } from './versions'
import { connectScreenBridge } from './workerSink'

// 확장 쪽 가짜 Port(revenueCall.test.ts와 같은 모양)
class FakePort implements PortLike {
  sent: Record<string, unknown>[] = []
  private messageFns: ((m: unknown) => void)[] = []
  onMessage = { addListener: (fn: (m: unknown) => void) => void this.messageFns.push(fn) }
  onDisconnect = { addListener: () => {} }

  postMessage(m: unknown) {
    this.sent.push(m as Record<string, unknown>)
  }
  disconnect() {}
  reply(m: unknown) {
    for (const fn of this.messageFns) fn(m)
  }
}

const HELLO_DATA = { helperVersion: LATEST_HELPER, protocol: PROTOCOL, extensionVersion: MIN_EXTENSION, extensionProtocol: PROTOCOL }
const FAKE_CHART = '900001'
const FAKE_NAME = '가상환자01'
const DATE = '2026-11-09'

const BANDS: AgeBand[] = ['0', '10', '20', '30', '40', '50', '60', '70', '80', '90']
const DAY: ClosingDay = {
  date: DATE,
  patients: { new: 5, first90: 3, return: 40, ptVisit: 12, noExamFee: 2, total: 62 },
  groups: [
    { key: 'carm', patients: 7, total: 510_000, unpaidVisits: 1, new: 2, first90: 1, return: 4 },
    { key: 'pt', patients: 30, total: 0, unpaidVisits: 0, new: 3, first90: 2, return: 25 },
  ],
  ages: BANDS.map((band) => ({ band, new: 1, first90: 0, return: 4 })),
  money: {
    total: 3_210_000,
    insurer: 1_500_100,
    receivableIn: 3_000,
    unpaidNew: 1_000,
    noncovered: 900_000,
    discount: 0,
    disabledFund: 0,
    received: 1_700_000,
    card: 1_500_000,
    cash: 150_000,
    transfer: 50_000,
    refund: 0,
  },
  inpatientVisits: 0,
  reservations: { kinds: [{ kind: '14', total: 9, visited: 7, changed: 1, canceled: 2 }, { kind: '', total: 1, visited: 0, changed: 0, canceled: 1 }], patients: 10 },
  injection: { firstTime: 2, newPatients: 1, newLines: 3 },
  overlap: { visits: 2, carm: 200_000, sono: 90_000, shared: 30_000 },
  warnings: { moneyUnconfirmed: false, splitUnconfirmed: false, unpaidVisits: 1, unknownAge: 0, noHistory: false },
}
const CODES: ClosingCodes = {
  codes: [
    { code: 'CARM1', name: '가짜 씨암', visits: 120 },
    { code: 'PROLO C', name: null, visits: 3 },
  ],
  kinds: [
    { kind: '1', name: '가짜 주사' },
    { kind: 'A1', name: null },
  ],
}
const FOUND: FoundCodes = { codes: [{ code: 'CARM1', name: '가짜 씨암' }, { code: 'CARM2', name: null }] }
const OPENED = { v: 1, opened: true, browser: 'chrome' } as const
const JOB: FillJob = {
  v: 1,
  id: 'fake-job-1',
  hospital: '가짜다라의원',
  source: 'bit',
  madeAt: 1_780_000_000_000,
  cells: [{ j: 1, box: '환자현황', row: '신환' }, { j: 2, field: '가짜칸' }],
  days: [{ date: DATE, zero: false, values: ['5', null] }],
}
const ARGS: ClosingDayArgs = {
  date: DATE,
  groups: [
    { key: 'carm', codes: ['CARM1', 'PROLO C'], amountPrefixes: ['LA'], amountCodes: ['KK090'], exclude: [{ code: 'LA357', with: ['LA248'], all: true }] },
    { key: 'pt', codes: ['MM010'] },
  ],
}

/** 답에서 칸 하나를 뺀다 */
function without(value: object, key: string): Record<string, unknown> {
  const copy: Record<string, unknown> = { ...value }
  delete copy[key]
  return copy
}

async function ready() {
  const ports: FakePort[] = []
  const runtime: ChromeRuntimeLike = {
    connect() {
      const p = new FakePort()
      ports.push(p)
      return p
    },
  }
  let n = 0
  const screen = connectScreenBridge({ runtime, newId: () => `req-${++n}` })
  const seen: unknown[] = []
  screen.onState((s) => seen.push(s))
  screen.onProgress((p) => seen.push(p))
  const port = ports[0]
  const hello = screen.hello()
  port.reply({ v: 1, id: 'req-1', type: 'result', data: HELLO_DATA })
  await expect(hello).resolves.toMatchObject({ state: 'ready' })
  const track = <T>(p: Promise<T>) =>
    p.then(
      (v) => {
        seen.push(v)
        return v
      },
      (e: unknown) => {
        seen.push(e, (e as { code?: unknown }).code, (e as { message?: unknown }).message)
        throw e
      },
    )
  return { screen, port, seen, track }
}

describe('AC-11402.1 화면 통로로 마감 명령 셋과 erp.open 부르기', () => {
  it('AC-11402.1 closing.day는 {date, groups} 봉투 하나를 보내고 검사한 답을 그대로 돌려준다', async () => {
    const t = await ready()
    const p = t.track(t.screen.call('closing.day', ARGS))
    expect(t.port.sent).toHaveLength(2)
    expect(t.port.sent[1]).toEqual({ v: 1, id: 'req-2', cmd: 'closing.day', args: ARGS })
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: DAY })
    await expect(p).resolves.toEqual(DAY)
    expect(t.port.sent).toHaveLength(2)
  })

  it('AC-11402.1 closing.codes {}·closing.findCodes {text}·erp.open {job}도 봉투 하나, 답 하나다', async () => {
    const t = await ready()
    const codes = t.screen.call('closing.codes', {})
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: CODES })
    await expect(codes).resolves.toEqual(CODES)
    const found = t.screen.call('closing.findCodes', { text: 'CARM' })
    t.port.reply({ v: 1, id: 'req-3', type: 'result', data: FOUND })
    await expect(found).resolves.toEqual(FOUND)
    expect(readFillJob(JOB)).toEqual(JOB)
    const opened = t.screen.call('erp.open', { job: JOB })
    t.port.reply({ v: 1, id: 'req-4', type: 'result', data: OPENED })
    await expect(opened).resolves.toEqual(OPENED)
    expect(t.port.sent.slice(1)).toEqual([
      { v: 1, id: 'req-2', cmd: 'closing.codes', args: {} },
      { v: 1, id: 'req-3', cmd: 'closing.findCodes', args: { text: 'CARM' } },
      { v: 1, id: 'req-4', cmd: 'erp.open', args: { job: JOB } },
    ])
  })

  it('AC-11402.1 표에 없는 명령(closing.month·erp.close)은 보내지 않고 거절한다', async () => {
    const t = await ready()
    const call = t.screen.call as unknown as (cmd: string, args: unknown) => Promise<unknown>
    for (const cmd of ['closing.month', 'closing.Day', 'erp.close']) {
      await expect(call(cmd, {}), cmd).rejects.toMatchObject({ code: 'E-BRIDGE-REJECTED' })
    }
    expect(t.port.sent).toHaveLength(1)
  })

  it.each(['E-HELPER-BAD-MESSAGE', 'E-CLOSING-FUTURE-DATE', 'E-BIT-NOT-REGISTERED', 'E-HELPER-UNKNOWN-COMMAND'])(
    'AC-11402.1·AC-11401.2 도우미가 거절한 번호(%s)는 그대로 온다',
    async (code) => {
      const t = await ready()
      const p = t.screen.call('closing.day', ARGS)
      t.port.reply({ v: 1, id: 'req-2', type: 'error', code })
      await expect(p).rejects.toMatchObject({ code })
    },
  )
})

describe('AC-11402.2 도우미 답 모양 검사', () => {
  it('AC-11402.2 맞는 답은 받는다: 모두 있음, null이 되는 칸(ptVisit·firstTime·injection·overlap·금액), 묶음·예약 없음, 확정 못 한 날의 음수 금액', () => {
    expect(checkResult('closing.day', DAY)).toBe(true)
    const bare: ClosingDay = {
      ...DAY,
      patients: { ...DAY.patients, ptVisit: null },
      groups: [],
      reservations: { kinds: [], patients: 0 },
      injection: null,
      overlap: null,
    }
    expect(checkResult('closing.day', bare)).toBe(true)
    expect(checkResult('closing.day', { ...DAY, injection: { firstTime: null, newPatients: 0, newLines: 0 } })).toBe(true)
    const noMoney = Object.fromEntries(Object.keys(DAY.money).map((key) => [key, null]))
    expect(checkResult('closing.day', { ...DAY, money: noMoney })).toBe(true)
    const rough = { ...DAY, money: { ...DAY.money, cash: -5_000 }, warnings: { ...DAY.warnings, moneyUnconfirmed: true } }
    expect(checkResult('closing.day', rough)).toBe(true)
    expect(checkResult('closing.day', { ...DAY, groups: GROUP_KEYS.map((key) => ({ ...DAY.groups[0], key })) })).toBe(true)
  })

  it.each(['date', 'patients', 'groups', 'ages', 'money', 'inpatientVisits', 'reservations', 'injection', 'overlap', 'warnings'])(
    'AC-11402.2 closing.day 답에 %s 칸이 없으면 틀린 답이다',
    (key) => {
      expect(checkResult('closing.day', without(DAY, key))).toBe(false)
    },
  )

  it.each<[string, unknown]>([
    ['날짜가 없는 날', { ...DAY, date: '2026-11-31' }],
    ['날짜 꼴이 다름', { ...DAY, date: '20261109' }],
    ['환자 수가 글자', { ...DAY, patients: { ...DAY.patients, new: '5' } }],
    ['환자 수가 null', { ...DAY, patients: { ...DAY.patients, total: null } }],
    ['환자 수가 소수', { ...DAY, patients: { ...DAY.patients, total: 1.5 } }],
    ['환자 칸 빠짐', { ...DAY, patients: without(DAY.patients, 'noExamFee') }],
    ['ptVisit 빠짐', { ...DAY, patients: without(DAY.patients, 'ptVisit') }],
    ['묶음이 배열이 아님', { ...DAY, groups: {} }],
    ['모르는 묶음 key', { ...DAY, groups: [{ ...DAY.groups[0], key: FAKE_NAME }] }],
    ['묶음 매출이 글자', { ...DAY, groups: [{ ...DAY.groups[0], total: '510000' }] }],
    ['묶음 칸 빠짐', { ...DAY, groups: [without(DAY.groups[0], 'unpaidVisits')] }],
    ['묶음이 20개', { ...DAY, groups: Array.from({ length: 20 }, () => DAY.groups[0]) }],
    ['나이 줄이 9개', { ...DAY, ages: DAY.ages.slice(1) }],
    ['나이 줄 차례가 다름', { ...DAY, ages: [...DAY.ages].reverse() }],
    ['모르는 나이대', { ...DAY, ages: DAY.ages.map((a, i) => (i === 9 ? { ...a, band: '100' } : a)) }],
    ['나이 수가 글자', { ...DAY, ages: DAY.ages.map((a, i) => (i === 0 ? { ...a, new: '1' } : a)) }],
    ['금액 칸 빠짐', { ...DAY, money: without(DAY.money, 'refund') }],
    ['금액이 글자', { ...DAY, money: { ...DAY.money, card: '1500000' } }],
    ['금액이 소수', { ...DAY, money: { ...DAY.money, card: 0.5 } }],
    ['입원 수가 null', { ...DAY, inpatientVisits: null }],
    ['예약 환자 수 빠짐', { ...DAY, reservations: { kinds: [] } }],
    ['예약 번호가 숫자', { ...DAY, reservations: { ...DAY.reservations, kinds: [{ ...DAY.reservations.kinds[0], kind: 14 }] } }],
    ['예약 칸 빠짐', { ...DAY, reservations: { ...DAY.reservations, kinds: [without(DAY.reservations.kinds[0], 'changed')] } }],
    ['주사 칸 빠짐', { ...DAY, injection: without({ ...DAY.injection }, 'newLines') }],
    ['주사 firstTime 빠짐', { ...DAY, injection: without({ ...DAY.injection }, 'firstTime') }],
    ['함께 있는 진료 shared 없음(옛 도우미)', { ...DAY, overlap: without({ ...DAY.overlap }, 'shared') }],
    ['shared가 음수', { ...DAY, overlap: { ...DAY.overlap, shared: -1 } }],
    ['shared가 null', { ...DAY, overlap: { ...DAY.overlap, shared: null } }],
    ['알림이 숫자', { ...DAY, warnings: { ...DAY.warnings, moneyUnconfirmed: 1 } }],
    ['알림 칸 빠짐', { ...DAY, warnings: without(DAY.warnings, 'noHistory') }],
    ['묶음이 아님(배열)', [DAY]],
    ['null', null],
  ])('AC-11402.2 closing.day의 틀린 답(%s)은 받지 않는다', (_name, data) => {
    expect(checkResult('closing.day', data)).toBe(false)
  })

  it.each<[string, unknown]>([
    ['맨 위', { ...DAY, chart: FAKE_CHART }],
    ['환자 수 칸', { ...DAY, patients: { ...DAY.patients, names: [FAKE_NAME] } }],
    ['묶음 줄', { ...DAY, groups: [{ ...DAY.groups[0], charts: [FAKE_CHART] }] }],
    ['나이 줄', { ...DAY, ages: DAY.ages.map((a, i) => (i === 3 ? { ...a, birth: '900101' } : a)) }],
    ['금액', { ...DAY, money: { ...DAY.money, name: FAKE_NAME } }],
    ['예약 줄', { ...DAY, reservations: { ...DAY.reservations, kinds: [{ ...DAY.reservations.kinds[0], name: FAKE_NAME }] } }],
    ['주사', { ...DAY, injection: { ...DAY.injection, chart: FAKE_CHART } }],
    ['함께 있는 진료', { ...DAY, overlap: { ...DAY.overlap, ocm: '2026110900001' } }],
    ['알림', { ...DAY, warnings: { ...DAY.warnings, name: FAKE_NAME } }],
  ])('AC-11402.2·AC-11401.6 정해 둔 칸 밖의 칸이 %s에 섞인 closing.day 답은 받지 않는다(환자를 가리키는 값이 화면에 닿지 않는다)', (_name, data) => {
    expect(checkResult('closing.day', data)).toBe(false)
  })

  it('AC-11402.2 부른 날짜와 다른 날의 답은 틀린 답이다(날짜를 주면 그 날짜의 답만 받는다)', () => {
    expect(isClosingDay(DAY)).toBe(true)
    expect(isClosingDay(DAY, DATE)).toBe(true)
    expect(isClosingDay(DAY, '2026-11-10')).toBe(false)
    expect(isClosingDay(without(DAY, 'money'), DATE)).toBe(false)
  })

  it.each<['closing.codes' | 'closing.findCodes', unknown, boolean]>([
    ['closing.codes', CODES, true],
    ['closing.codes', { codes: [], kinds: [] }, true],
    ['closing.codes', { codes: CODES.codes }, false],
    ['closing.codes', { kinds: CODES.kinds }, false],
    ['closing.codes', { ...CODES, charts: [FAKE_CHART] }, false],
    ['closing.codes', { ...CODES, codes: [{ code: 'CARM1', name: '가짜 씨암' }] }, false],
    ['closing.codes', { ...CODES, codes: [{ code: 'CARM1', name: '가짜 씨암', visits: '3' }] }, false],
    ['closing.codes', { ...CODES, codes: [{ code: 'CARM1', name: '가짜 씨암', visits: -1 }] }, false],
    ['closing.codes', { ...CODES, codes: [{ code: '', name: null, visits: 1 }] }, false],
    ['closing.codes', { ...CODES, codes: [{ code: 'CARM1', name: 7, visits: 1 }] }, false],
    ['closing.codes', { ...CODES, codes: [{ code: 'CARM1', name: null, visits: 1, patient: FAKE_NAME }] }, false],
    ['closing.codes', { ...CODES, codes: Array.from({ length: 2001 }, (_, i) => ({ code: `X${i}`, name: null, visits: 1 })) }, false],
    ['closing.codes', { ...CODES, kinds: [{ kind: 1, name: null }] }, false],
    ['closing.codes', { ...CODES, kinds: [{ kind: '1' }] }, false],
    ['closing.codes', { ...CODES, kinds: [{ kind: '1', name: null, memo: '가짜 메모' }] }, false],
    ['closing.codes', FOUND, false],
    ['closing.findCodes', FOUND, true],
    ['closing.findCodes', { codes: [] }, true],
    ['closing.findCodes', {}, false],
    ['closing.findCodes', { codes: [{ code: 'CARM1' }] }, false],
    ['closing.findCodes', { codes: [{ code: null, name: null }] }, false],
    ['closing.findCodes', { codes: Array.from({ length: 31 }, (_, i) => ({ code: `X${i}`, name: null })) }, false],
    ['closing.findCodes', CODES, false],
  ])('AC-11402.2 %s 답 %j → %s', (cmd, data, ok) => {
    expect(checkResult(cmd, data)).toBe(ok)
    expect((cmd === 'closing.codes' ? isClosingCodes : isFoundCodes)(data)).toBe(ok)
  })

  it('AC-11402.2 erp.open 답은 {v:1, opened:true, browser: chrome | edge} 하나뿐이다', () => {
    for (const browser of ['chrome', 'edge']) expect(checkResult('erp.open', { ...OPENED, browser }), browser).toBe(true)
    for (const bad of [
      { ...OPENED, browser: 'whale' },
      { ...OPENED, opened: false },
      { ...OPENED, v: 2 },
      { v: 1, opened: true },
      { ...OPENED, path: 'C:/fake' },
      {},
      null,
    ]) {
      expect(checkResult('erp.open', bad), JSON.stringify(bad)).toBe(false)
      expect(isErpOpened(bad), JSON.stringify(bad)).toBe(false)
    }
  })

  it('AC-11402.2·AC-11401.6 틀린 답은 화면에 E-BRIDGE-BAD-REPLY로만 온다(섞인 이름·차트번호 글자는 닿지 않는다)', async () => {
    const t = await ready()
    const p = t.track(t.screen.call('closing.day', ARGS))
    t.port.reply({ v: 1, id: 'req-2', type: 'result', data: { ...DAY, patients: { ...DAY.patients, chart: FAKE_CHART, name: FAKE_NAME } } })
    await expect(p).rejects.toMatchObject({ code: 'E-BRIDGE-BAD-REPLY' })
    const q = t.track(t.screen.call('closing.day', ARGS))
    t.port.reply({ v: 1, id: 'req-3', type: 'result', data: without(DAY, 'overlap') })
    await expect(q).rejects.toMatchObject({ code: 'E-BRIDGE-BAD-REPLY' })
    const r = t.track(t.screen.call('erp.open', { job: JOB }))
    t.port.reply({ v: 1, id: 'req-4', type: 'result', data: { ...OPENED, note: FAKE_NAME } })
    await expect(r).rejects.toMatchObject({ code: 'E-BRIDGE-BAD-REPLY' })
    const seen = JSON.stringify(t.seen)
    expect(seen).not.toContain(FAKE_CHART)
    expect(seen).not.toContain(FAKE_NAME)
  })
})
