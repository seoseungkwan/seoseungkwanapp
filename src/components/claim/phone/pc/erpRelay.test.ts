import { describe, expect, it, vi } from 'vitest'
import { HOSPITAL } from '@/components/erp/phone/phone.test.data'
import { BridgeError } from '@/lib/bridge/protocol'
import { bitAll, sampleDay, zeroDay } from '@/lib/erp/erp.test.data'
import { toGroups } from '@/lib/erp/settings'
import { sha256Hex } from '@/lib/phoneMemo/crypto'
import { readPcSay } from '@/lib/phoneMemo/messages'
import { ErpStorageError } from '@/lib/storage/erpSettings'
import type { ErpEnd, ErpRun } from '@/types/phoneMemo'
import type { PhoneSealWhat } from '@/types/precheck'
import { createErpRelay, type ErpCmd, type ErpPlace } from './erpRelay'

// 폰이 시킨 ERP 마감일지(specs/phone-erp design.md 6절): PC 청구 탭이 숫자를 세어 보내고, 폰 승인을 도우미에 넘기고, 진행 · 끝을 돌려준다.
// 도우미 · 시계 · 서버는 가짜이고 숫자는 지어낸 값이다

const A = 'link-a'
const B = 'link-b'
const DAY = '2026-12-23'
const NOW = Date.parse('2026-12-23T20:10:00+09:00')
const run = (change: Partial<ErpRun> = {}): ErpRun => ({ from: DAY, to: DAY, days: 1, i: 1, of: 1, day: DAY, step: 'fill', ...change })
const end = (change: Partial<ErpEnd> = {}): ErpEnd => ({ at: NOW, from: DAY, to: DAY, days: 1, blank: 3, report: { s: 'done', days: 1, cells: 111, skipped: 0, failed: 0, missed: 0, why: 'none' }, ...change })
const fail = (code: string) => new BridgeError(code)
const flush = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0))
}

type State = { state: 'none' } | { state: 'run'; run: ErpRun & { id: string } } | { state: 'end'; end: ErpEnd & { id: string } }
const running = (change: Partial<ErpRun> = {}): State => ({ state: 'run', run: { id: 'job-1', ...run(change) } })
const ended = (change: Partial<ErpEnd> = {}): State => ({ state: 'end', end: { id: 'job-1', ...end(change) } })

function setup(options: { ready?: boolean; place?: ErpPlace } = {}) {
  let time = NOW
  let tick: (() => void) | null = null
  const ticks = { start: vi.fn((_ms: number, fn: () => void) => void (tick = fn)), stop: vi.fn(() => void (tick = null)) }
  const pc = {
    memoBusy: false,
    fillState: { state: 'none' } as State | Error | Promise<State>,
    fill: null as Error | null,
    day: (date: string): unknown => (date === '2026-12-20' ? zeroDay(date) : sampleDay(date)),
    check: { registered: true, institutionCode: '73518246', steps: [] } as unknown,
    read: vi.fn(async (): Promise<ErpPlace> => options.place ?? { hospital: HOSPITAL, settings: bitAll() }),
  }
  const calls: { cmd: string; args: Record<string, unknown> }[] = []
  const call = vi.fn(async (cmd: string, args: Record<string, unknown>): Promise<unknown> => {
    calls.push({ cmd, args })
    switch (cmd) {
      case 'bit.check':
        return pc.check
      case 'closing.day': {
        const day = pc.day(args.date as string)
        if (day instanceof Error) throw day
        return day
      }
      case 'erp.fill':
        if (pc.fill) throw pc.fill
        return { v: 1, started: true, browser: 'chrome' }
      case 'erp.fillState': {
        const answer = await pc.fillState
        if (answer instanceof Error) throw answer
        return { v: 1, ...answer }
      }
      case 'erp.fillStop':
        return { v: 1, ok: true }
      default:
        throw new Error(`모르는 명령 ${cmd}`)
    }
  })
  const said: { link: string; what: PhoneSealWhat; about: string }[] = []
  const onRun = vi.fn()
  const relay = createErpRelay({
    call: call as never,
    ticks,
    read: pc.read,
    ready: () => options.ready ?? true,
    memoBusy: () => pc.memoBusy,
    say: async (link, what, about) => void said.push({ link, what, about }),
    onRun,
    now: () => time,
  })
  const send = async (cmd: ErpCmd, link = A) => {
    relay.handle(link, cmd)
    await flush()
  }
  const last = () => said.at(-1)!
  const count = (cmd: string) => calls.filter((c) => c.cmd === cmd).length
  /** 숫자를 불러 마지막 쪽지 글과 해시를 준다 */
  const nums = async (from = DAY, to = DAY, link = A) => {
    await send({ k: 'erpNums', from, to }, link)
    const { what } = last()
    if (what.k !== 'erpNums') throw new Error(`숫자가 아니다: ${JSON.stringify(what)}`)
    return { job: what.job, h: await sha256Hex(what.job) }
  }
  const fill = (h: string, link = A) => send({ k: 'erpFill', h, at: '2026-12-23T11:10:00.000Z', nonce: 'n', sig: 's' }, link)
  return {
    relay, pc, calls, said, onRun, ticks, send, last, count, nums, fill,
    fire: async (later = 3000) => {
      time += later
      tick?.()
      await flush()
    },
    pass: (ms: number) => void (time += ms),
  }
}

describe('상태(erp)', () => {
  it('AC-19405.2 기관기호 · 병원 이름과 도우미가 지닌 끝 결과(id는 뺌)를 준다', async () => {
    const t = setup()
    t.pc.fillState = ended()
    await t.send({ k: 'erp' })
    expect(t.last()).toEqual({ link: A, about: 'erp', what: { k: 'erpState', institution: '73518246', hospital: HOSPITAL, code: null, run: null, end: end() } })
    expect(readPcSay(t.last().what)).not.toBeNull()
    expect(t.ticks.start).not.toHaveBeenCalled()
  })

  it('AC-19402.5 코드 설정을 저장한 적이 없으면 상태에 그 번호를 싣고, 숫자는 세지 않고 그 번호로 답한다', async () => {
    const t = setup({ place: { hospital: HOSPITAL, settings: null } })
    await t.send({ k: 'erp' })
    expect(t.last().what).toMatchObject({ k: 'erpState', code: 'E-PHONE-ERP-SETUP' })
    await t.send({ k: 'erpNums', from: DAY, to: DAY })
    expect(t.last().what).toEqual({ k: 'error', code: 'E-PHONE-ERP-SETUP', about: 'erpNums' })
    expect(t.count('closing.day')).toBe(0)
  })

  it('AC-19406.1 도우미가 0.33.0보다 낮으면 새 명령을 하나도 부르지 않고 E-PHONE-ERP-HELPER로 답한다', async () => {
    const t = setup({ ready: false })
    t.relay.resume()
    await t.send({ k: 'erp' })
    expect(t.last().what).toEqual({ k: 'erpState', institution: '', hospital: '', code: 'E-PHONE-ERP-HELPER', run: null, end: null })
    expect(readPcSay(t.last().what)).not.toBeNull()
    for (const cmd of [{ k: 'erpNums', from: DAY, to: DAY }, { k: 'erpFill', h: 'h', at: 'a', nonce: 'n', sig: 's' }, { k: 'erpStop' }] as ErpCmd[]) {
      await t.send(cmd)
      expect(t.last().what).toEqual({ k: 'error', code: 'E-PHONE-ERP-HELPER', about: cmd.k })
    }
    expect(t.calls).toEqual([])
  })

  it('AC-19405.2 이 PC에 등록한 의원이 없거나 설정을 못 읽으면 그 번호로 답한다', async () => {
    const t = setup()
    t.pc.check = { registered: false, steps: [] }
    await t.send({ k: 'erp' })
    expect(t.last().what).toMatchObject({ k: 'erpState', institution: '', code: 'E-BIT-NOT-REGISTERED' })
    t.pc.read.mockRejectedValueOnce(new ErpStorageError('E-ERP-SETTINGS-READ'))
    await t.send({ k: 'erp' })
    expect(t.last().what).toEqual({ k: 'error', code: 'E-ERP-SETTINGS-READ', about: 'erp' })
  })
})

describe('숫자(erpNums)', () => {
  it('AC-19402.4 고른 날마다 저장된 설정으로 closing.day를 차례로 부르고, ERP 마감 탭과 같은 쪽지 글 · 까닭 · 확인할 것을 보낸다', async () => {
    const t = setup()
    await t.send({ k: 'erpNums', from: '2026-12-19', to: '2026-12-21' })
    const days = t.calls.filter(({ cmd }) => cmd === 'closing.day')
    expect(days.map(({ args }) => args)).toEqual(['2026-12-19', '2026-12-20', '2026-12-21'].map((date) => ({ date, groups: toGroups(bitAll()) })))
    const { what, link, about } = t.last()
    expect([link, about]).toEqual([A, 'erpNums'])
    expect(readPcSay(what)).toEqual(what)
    if (what.k !== 'erpNums') throw new Error()
    const job = JSON.parse(what.job)
    expect(job).toMatchObject({ v: 1, source: 'bit', hospital: HOSPITAL, madeAt: NOW })
    expect(job.days.map(({ date, zero }: { date: string; zero: boolean }) => [date, zero])).toEqual([['2026-12-19', false], ['2026-12-20', true], ['2026-12-21', false]])
  })

  it('AC-19402.4 한 날이라도 못 세거나 답 모양이 다르면 거기서 멈추고 숫자 대신 그 번호를 보낸다', async () => {
    const t = setup()
    t.pc.day = (date) => (date === '2026-12-20' ? fail('E-BIT-DB-FAILED') : sampleDay(date))
    await t.send({ k: 'erpNums', from: '2026-12-19', to: '2026-12-21' })
    expect(t.said.map(({ what }) => what)).toEqual([{ k: 'error', code: 'E-BIT-DB-FAILED', about: 'erpNums' }])
    expect(t.count('closing.day')).toBe(2)
    t.pc.day = (date) => ({ ...sampleDay(date), 이름: '가상' })
    await t.send({ k: 'erpNums', from: DAY, to: DAY })
    expect(t.last().what).toEqual({ k: 'error', code: 'E-BRIDGE-BAD-REPLY', about: 'erpNums' })
  })

  it('AC-19403.6 청구메모를 비트에 넣는 중이면 세지 않고 E-PHONE-BUSY', async () => {
    const t = setup()
    t.pc.memoBusy = true
    for (const cmd of [{ k: 'erpNums', from: DAY, to: DAY }, { k: 'erp' }] as ErpCmd[]) {
      await t.send(cmd)
      expect(t.last().what).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: cmd.k })
    }
    expect(t.calls).toEqual([])
  })
})

describe('채우기(erpFill)', () => {
  it('AC-19403.3 그 짝에 보낸 쪽지와 해시가 같은 글만 서명과 함께 도우미에 넘기고, 진행을 그 폰에 보낸다', async () => {
    const t = setup()
    const { job, h } = await t.nums()
    await t.fill(h)
    expect(t.calls.at(-1)).toEqual({ cmd: 'erp.fill', args: { job, link: A, at: '2026-12-23T11:10:00.000Z', nonce: 'n', sig: 's' } })
    expect(t.last()).toEqual({ link: A, about: 'erpFill', what: { k: 'erpRun', run: { from: DAY, to: DAY, days: 1, i: 0, of: 0, day: null, step: 'open' } } })
    expect(readPcSay(t.last().what)).not.toBeNull()
    expect(t.relay.busy()).toBe(true)
    expect(t.onRun).toHaveBeenLastCalledWith({ from: DAY, to: DAY })
    expect(t.ticks.start).toHaveBeenCalledWith(3000, expect.any(Function))
  })

  it('AC-19403.3 모르는 해시 · 다른 짝에 보낸 쪽지 · 30분이 지난 쪽지 · 넷 앞의 쪽지는 E-PHONE-ERP-CHANGED이고 도우미를 부르지 않는다', async () => {
    const t = setup()
    const { h } = await t.nums()
    await t.fill('0'.repeat(64))
    await t.fill(h, B)
    t.pass(30 * 60_000 + 1)
    await t.fill(h)
    const old = await t.nums('2026-12-21', '2026-12-21')
    for (const day of ['2026-12-18', '2026-12-19', '2026-12-22']) await t.nums(day, day)
    await t.fill(old.h)
    const errors = t.said.filter(({ about }) => about === 'erpFill')
    expect(errors.map(({ what }) => what)).toEqual(Array(4).fill({ k: 'error', code: 'E-PHONE-ERP-CHANGED', about: 'erpFill' }))
    expect(t.count('erp.fill')).toBe(0)
    expect(t.relay.busy()).toBe(false)
  })

  it('AC-19403.6 숫자를 본 뒤 청구메모 입력이 시작됐으면 E-PHONE-BUSY이고 창을 열지 않는다', async () => {
    const t = setup()
    const { h } = await t.nums()
    t.pc.memoBusy = true
    await t.fill(h)
    expect(t.last().what).toEqual({ k: 'error', code: 'E-PHONE-BUSY', about: 'erpFill' })
    expect(t.count('erp.fill')).toBe(0)
  })

  it.each([
    ['E-ERP-BUSY', 'E-PHONE-ERP-BUSY'],
    ['E-ERP-OPEN', 'E-PHONE-ERP-OPEN'],
    ['E-ERP-NO-BROWSER', 'E-PHONE-ERP-OPEN'],
    ['E-ERP-WINDOW', 'E-PHONE-ERP-OPEN'],
    ['E-ERP-JOB', 'E-PHONE-ERP-CHANGED'],
    ['E-PHONE-SIGN', 'E-PHONE-ERP-SIGN'],
    ['E-PHONE-NOT-PAIRED', 'E-PHONE-NOT-PAIRED'],
  ])('AC-19403.4 도우미가 %s로 거절하면 폰에 %s를 보내고 채우는 중으로 보지 않는다', async (code, shown) => {
    const t = setup()
    const { h } = await t.nums()
    t.pc.fill = fail(code)
    await t.fill(h)
    expect(t.last().what).toEqual({ k: 'error', code: shown, about: 'erpFill' })
    expect(t.count('erp.fillState')).toBe(0)
    expect(t.relay.busy()).toBe(false)
    expect(t.onRun).toHaveBeenLastCalledWith(null)
  })

  it('AC-19405.5 답을 못 받고 끊겼으면 도우미에 물어본다: 채우는 중이면 이어 보고, 아니면 그 번호, 그마저 모르면 결과 모름', async () => {
    const t = setup()
    const { h } = await t.nums()
    t.pc.fill = fail('E-BRIDGE-DISCONNECTED')
    t.pc.fillState = running()
    await t.fill(h)
    expect(t.last().what).toEqual({ k: 'erpRun', run: run() })
    expect(t.relay.busy()).toBe(true)

    const none = setup()
    none.pc.fill = fail('E-BRIDGE-REJECTED')
    await none.fill((await none.nums()).h)
    expect(none.last().what).toEqual({ k: 'error', code: 'E-BRIDGE-REJECTED', about: 'erpFill' })
    expect(none.relay.busy()).toBe(false)

    const dark = setup()
    dark.pc.fill = fail('E-BRIDGE-REJECTED')
    dark.pc.fillState = fail('E-BRIDGE-REJECTED')
    await dark.fill((await dark.nums()).h)
    expect(dark.last().what).toEqual({ k: 'erpEnd', end: { at: NOW, from: DAY, to: DAY, days: 1, blank: 0, report: null } })
    expect(dark.relay.busy()).toBe(false)
  })
})

describe('진행 · 끝', () => {
  const started = async () => {
    const t = setup()
    await t.fill((await t.nums()).h)
    t.said.length = 0
    return t
  }

  it('AC-19405.1 3초마다 물어 걸음이 바뀔 때만 보내고, 끝나면 결과를 보내고 그만 묻는다', async () => {
    const t = await started()
    t.pc.fillState = running({ step: 'scan' })
    await t.fire()
    await t.fire()
    t.pc.fillState = running({ step: 'save' })
    await t.fire()
    t.pc.fillState = ended()
    await t.fire()
    expect(t.said.map(({ what }) => what)).toEqual([{ k: 'erpRun', run: run({ step: 'scan' }) }, { k: 'erpRun', run: run({ step: 'save' }) }, { k: 'erpEnd', end: end() }])
    expect(t.relay.busy()).toBe(false)
    expect(t.onRun).toHaveBeenLastCalledWith(null)
    expect(t.ticks.stop).toHaveBeenCalled()
  })

  it('AC-19405.2 도는 동안 상태를 물은 다른 기기도 진행 · 끝을 받는다', async () => {
    const t = await started()
    t.pc.fillState = running()
    await t.send({ k: 'erp' }, B)
    expect(t.last()).toMatchObject({ link: B, what: { k: 'erpState', run: run(), end: null } })
    t.said.length = 0
    t.pc.fillState = ended()
    await t.fire()
    expect(t.said.map(({ link, what }) => [link, what.k])).toEqual([[A, 'erpEnd'], [B, 'erpEnd']])
  })

  it('AC-19405.2 PC 청구 탭을 새로 고친 뒤에도 폰이 물으면 도는 것을 이어 본다. 열 때(resume)는 묻는 기기가 없어도 채우는 중으로 안다', async () => {
    const t = setup()
    t.pc.fillState = running()
    t.relay.resume()
    await flush()
    expect(t.relay.busy()).toBe(true)
    expect(t.onRun).toHaveBeenLastCalledWith({ from: DAY, to: DAY })
    expect(t.said).toEqual([])
    await t.send({ k: 'erp' })
    t.pc.fillState = ended()
    await t.fire()
    expect(t.last()).toEqual({ link: A, about: 'erpFill', what: { k: 'erpEnd', end: end() } })
  })

  it('AC-19405.5 ERP 창이 사라지면(none) 결과 모름이고, 뒤에 상태를 물어도 그 결과를 준다', async () => {
    const t = await started()
    t.pc.fillState = { state: 'none' }
    await t.fire()
    const lost = { at: NOW + 3000, from: DAY, to: DAY, days: 1, blank: 0, report: null }
    expect(t.last().what).toEqual({ k: 'erpEnd', end: lost })
    await t.send({ k: 'erp' })
    expect(t.last().what).toMatchObject({ k: 'erpState', run: null, end: lost })
  })

  it('AC-19405.5 1분 동안 답을 못 받으면 결과 모름이다. 도우미가 청구메모를 넣느라 못 답하는 동안은 세지 않는다', async () => {
    const t = await started()
    t.pc.fillState = new Promise(() => undefined)
    await t.fire(30_000)
    t.pc.memoBusy = true
    await t.fire(120_000)
    t.pc.memoBusy = false
    await t.fire(59_000)
    expect(t.said).toEqual([])
    await t.fire(2_000)
    expect(t.last().what).toMatchObject({ k: 'erpEnd', end: { report: null } })
    expect(t.relay.busy()).toBe(false)
  })

  it('AC-19404.3 멈추기는 하던 숫자 세기를 기다리지 않고 바로 도우미에 간다. 이 탭이 모르는 채우기면 상태를 돌려준다', async () => {
    const t = await started()
    t.pc.fillState = running()
    t.pc.read.mockReturnValueOnce(new Promise(() => undefined))
    await t.send({ k: 'erpNums', from: DAY, to: DAY }, B)
    await t.send({ k: 'erpStop' })
    expect(t.count('erp.fillStop')).toBe(1)
    expect(t.said).toEqual([])

    const fresh = setup()
    fresh.pc.fillState = ended()
    await fresh.send({ k: 'erpStop' })
    expect(fresh.count('erp.fillStop')).toBe(1)
    expect(fresh.last().what).toMatchObject({ k: 'erpState', run: null, end: end() })
  })

  it('AC-19403.3 끊긴 기기의 쪽지는 버리고, 탭을 떠나면 더 묻지 않는다', async () => {
    const t = setup()
    const { h } = await t.nums()
    t.relay.forget(A)
    await t.fill(h)
    expect(t.last().what).toMatchObject({ k: 'error', code: 'E-PHONE-ERP-CHANGED' })
    const on = await started()
    on.relay.dispose()
    const before = on.count('erp.fillState')
    await on.fire()
    expect(on.count('erp.fillState')).toBe(before)
    expect(on.relay.busy()).toBe(false)
  })
})
