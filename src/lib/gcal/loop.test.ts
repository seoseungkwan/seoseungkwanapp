import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_CAL_SETTINGS, type ApptDraft, type CalAppt } from '@/types/calendar'
import { DEFAULT_GCAL_LOOK, DEFAULT_GCAL_RULES, type GcalLink } from '@/types/gcal'
import { CAL_ID, CAL_NAME, HOSPITAL, load, NOW, TEST_KEY } from '../../../google-code/test/fakeCalendar'
import { GcalCallError, readReply } from './client'
import { createMemoryStore, type GcalCaller, type GcalDeps, type GcalParts } from './deps'
import { activeGcalDeps, gcalIdle, matchNow, requestPull, sendAppt, startGcalLoop, syncNow, TICK_MS, type LockLike, type VisibleDoc } from './loop'
import { getGcalStatus, resetGcalStatus } from './status'

// 맞춤 돌기(spec google-link REQ-8525·REQ-8526, design.md 10-5): 받기 간격·1분 다시 보내기·창이 다시 보임·한 탭만(navigator.locks 'ssk-gcal').
// 시계는 가짜(vi 가짜 타이머), 구글은 진짜 Code.gs를 가짜 캘린더에서, DB는 메모리 저장이다

const NOW_MS = Date.parse(NOW)
const SCRIPT = 'https://script.google.com/macros/s/AKfycbFake0123456789abc/exec'
const PARTS: GcalParts = {
  staff: [{ id: 's-ho', name: '정호연', mark: '호', color: 'lavender' }],
  kinds: DEFAULT_CAL_SETTINGS.kinds,
  people: [{ id: 's-ho', name: '정호연' }],
}

/** 한 PC의 탭들이 함께 쓰는 가짜 navigator.locks(ifAvailable만) */
class FakeLocks implements LockLike {
  held = new Set<string>()
  names: string[] = []
  async request(name: string, options: { ifAvailable: true }, callback: (lock: unknown) => unknown): Promise<unknown> {
    this.names.push(name)
    expect(options).toEqual({ ifAvailable: true })
    if (this.held.has(name)) return callback(null)
    this.held.add(name)
    try {
      return await callback({ name })
    } finally {
      this.held.delete(name)
    }
  }
}

class FakeDoc implements VisibleDoc {
  visibilityState: DocumentVisibilityState = 'visible'
  private fns = new Set<() => void>()
  addEventListener(_type: 'visibilitychange', fn: () => void) {
    this.fns.add(fn)
  }
  removeEventListener(_type: 'visibilitychange', fn: () => void) {
    this.fns.delete(fn)
  }
  show(state: DocumentVisibilityState) {
    this.visibilityState = state
    for (const fn of this.fns) fn()
  }
  get listeners() {
    return this.fns.size
  }
}

function rig(link: Partial<GcalLink> = {}) {
  const app = load()
  app.store.clockMs = NOW_MS
  const now = () => new Date(app.env.nowMs)
  const mem = createMemoryStore({
    now,
    link: {
      scriptUrl: SCRIPT,
      secret: TEST_KEY,
      calendarId: CAL_ID,
      calendarName: CAL_NAME,
      defaultHex: '#4285F4',
      linkedOn: '2026-11-26',
      rules: { ...DEFAULT_GCAL_RULES },
      look: { ...DEFAULT_GCAL_LOOK },
      ...link,
    },
    parts: PARTS,
  })
  const call: GcalCaller = async (l, action, body = {}) => readReply(JSON.stringify(app.post({ ...body, key: l.secret, action })))
  const deps: GcalDeps = { hospitalId: HOSPITAL, call, store: mem.store, now }
  return { app, mem, deps, locks: new FakeLocks(), doc: new FakeDoc() }
}

const pulls = (app: ReturnType<typeof load>) => app.store.calls.filter((c) => c.api === 'Events.list' && c.opts?.updatedMin !== undefined).length

async function tick(ms = TICK_MS) {
  await vi.advanceTimersByTimeAsync(ms)
  await gcalIdle()
}

const stops: (() => void)[] = []
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(NOW_MS)
  resetGcalStatus()
})
afterEach(() => {
  while (stops.length) stops.pop()?.()
  vi.useRealTimers()
})

describe('AC-8525.1 받기 간격 · 한 탭만', () => {
  it("AC-8525.1: 잠금('ssk-gcal')을 쥔 탭은 켜자마자 받고, 받아 오는 간격(2분)마다 받으며, 멈추면 그친다", async () => {
    const { app, deps, locks, doc } = rig()
    const stop = startGcalLoop(deps, { locks, doc })
    stops.push(stop)
    await gcalIdle()
    expect(locks.names[0]).toBe('ssk-gcal')
    expect(pulls(app)).toBe(1)
    await tick()
    expect(pulls(app)).toBe(1)
    await tick()
    expect(pulls(app)).toBe(2)
    stop()
    expect(doc.listeners).toBe(0)
    await tick(5 * TICK_MS)
    expect(pulls(app)).toBe(2)
    expect(locks.held.size).toBe(0) // 잠금을 놓았다
  })

  it('AC-8525.1: 다른 탭이 잠금을 쥐고 있으면 돌지 않고, 그 탭이 닫히면 다음 1분에 이어받는다', async () => {
    const { app, deps, locks, doc } = rig()
    const stopA = startGcalLoop(deps, { locks, doc })
    await gcalIdle()
    const stopB = startGcalLoop(deps, { locks, doc: new FakeDoc() })
    stops.push(stopB)
    await gcalIdle()
    expect(pulls(app)).toBe(1)
    stopA()
    await tick()
    expect(pulls(app)).toBe(2) // B가 잠금을 잡자마자 받는다
  })

  it('AC-8525.1: 창이 다시 보이면 바로 받고, 숨을 때는 받지 않는다. 잠금이 없는 브라우저도 혼자 돈다', async () => {
    const { app, deps, doc } = rig()
    stops.push(startGcalLoop(deps, { locks: null, doc }))
    await gcalIdle()
    expect(pulls(app)).toBe(1)
    doc.show('hidden')
    await gcalIdle()
    expect(pulls(app)).toBe(1)
    doc.show('visible')
    await gcalIdle()
    expect(pulls(app)).toBe(2)
  })

  it('AC-8525.1: 잇지 않은 병원(캘린더 없음)은 구글을 부르지 않는다', async () => {
    const { app, deps, locks, doc } = rig({ calendarId: null, linkedOn: null })
    stops.push(startGcalLoop(deps, { locks, doc }))
    await gcalIdle()
    await tick(3 * TICK_MS)
    expect(app.store.calls).toEqual([])
    expect(getGcalStatus().linked).toBe(false)
  })
})

describe('AC-14302.3 맞춤을 이끌지 않는 탭도 켜고 끈 것을 따른다', () => {
  it('AC-14302.3: 다른 탭이 잠금을 쥐고 있어도 1분마다 상태를 다시 읽는다 — 구글은 부르지 않고 이끌지도 않는다', async () => {
    const { app, mem, deps, locks, doc } = rig({ rules: { ...DEFAULT_GCAL_RULES, send: false } })
    locks.held.add('ssk-gcal') // 같은 PC의 다른 탭
    stops.push(startGcalLoop(deps, { locks, doc }))
    await gcalIdle()
    expect(getGcalStatus()).toMatchObject({ linked: true, send: false })
    mem.db.link.rules = { ...DEFAULT_GCAL_RULES, send: true } // 다른 탭이나 다른 PC에서 켬
    await tick()
    expect(getGcalStatus().send).toBe(true)
    mem.db.link.rules = { ...DEFAULT_GCAL_RULES, send: false }
    await tick()
    expect(getGcalStatus().send).toBe(false)
    expect(app.store.calls).toEqual([])
  })
})

describe('AC-8526.4 못 보낸 것은 1분마다 다시', () => {
  it('AC-8526.4: 받기 간격과 따로 1분마다 못 보낸 것을 보내고, 실패하면 다음 1분에 다시 한다', async () => {
    const { app, mem, deps, locks, doc } = rig()
    stops.push(startGcalLoop(deps, { locks, doc }))
    await gcalIdle()
    const appt = mem.seedAppt({ day: '2026-11-27', start: 600, name: '홍길동', chart: '1234', staffId: 's-ho', staffName: '정호연', staffMark: '호', gEventId: 'ssk00000000000000000000000000000001', gWait: 'new', gFrom: 'web' })

    app.env.lockFree = false // 구글 쓰기 Lock이 막힘
    await tick()
    expect(mem.db.appts[0].gWait).toBe('new')
    expect(getGcalStatus()).toMatchObject({ failCode: 'E-GCAL-REACH', waiting: 1 })
    expect(getGcalStatus().nextTryAt).toBe(new Date(Date.now() + TICK_MS).toISOString())

    app.env.lockFree = true
    await tick()
    expect(app.store.event(appt.gEventId as string)?.status).toBe('confirmed')
    expect(mem.db.appts[0].gWait).toBeNull()
    expect(getGcalStatus()).toMatchObject({ failCode: null, waiting: 0, nextTryAt: null })
  })
})

describe('AC-8525.4 [지금 맞추기]·탭 들어옴', () => {
  it('AC-8525.4: syncNow는 바로 받고 보내 바뀐 수·시각을 주고, 실패면 번호를 준다', async () => {
    const { app, mem, deps, locks, doc } = rig()
    stops.push(startGcalLoop(deps, { locks, doc }))
    await gcalIdle()
    app.store.timed('evnew0001', '2026-11-27T10:00', '2026-11-27T10:30', { summary: '1234 홍길동 도수 30분 (호)' })
    const r = await syncNow()
    expect(r).toEqual({ ok: true, changed: 1, sent: 0, at: expect.any(String) })
    expect(mem.db.appts).toHaveLength(1)

    mem.db.link.secret = 'Wrong_0123456789-abcdefABCDEF-xyz'
    expect(await syncNow()).toEqual({ ok: false, code: 'E-GCAL-KEY' })
    expect(getGcalStatus().failCode).toBe('E-GCAL-KEY')
  })

  it('AC-8525.1: 예약 탭에 들어오면 requestPull로 바로 받는다(이끄는 탭이 아니어도)', async () => {
    const { app, mem, deps, locks, doc } = rig()
    locks.held.add('ssk-gcal') // 다른 탭이 쥐고 있다
    stops.push(startGcalLoop(deps, { locks, doc }))
    await gcalIdle()
    expect(pulls(app)).toBe(0)
    app.store.timed('evnew0001', '2026-11-27T10:00', '2026-11-27T10:30', { summary: '1234 홍길동 도수 30분 (호)' })
    requestPull()
    await gcalIdle()
    expect(pulls(app)).toBe(1)
    expect(mem.db.appts).toHaveLength(1)
  })

  it('AC-8526.1: sendAppt는 돌고 있는 맞춤의 deps로 바로 보내고, 돌지 않으면 보내지 않는다', async () => {
    const { app, mem, deps, locks, doc } = rig()
    const appt = mem.seedAppt({ day: '2026-11-27', start: 600, name: '홍길동', staffId: 's-ho', staffName: '정호연', staffMark: '호', gEventId: 'ssk00000000000000000000000000000001', gWait: 'new', gFrom: 'web' })
    expect(activeGcalDeps()).toBeNull()
    expect(await sendAppt(appt)).toEqual({ ok: false, code: null })
    expect(app.store.calls).toEqual([])
    const stop = startGcalLoop(deps, { locks, doc })
    await gcalIdle()
    expect(activeGcalDeps()).toBe(deps)
    stop()
    expect(activeGcalDeps()).toBeNull()
  })
})

// 구글에서 방금 옮긴 예약을 웹앱에서 고침(spec gcal-pull-first REQ-20801). 10:01 웹앱 → 구글, 10:02 구글에서 옮김, 10:03 웹앱에서 고침(아직 받기 전)
describe('REQ-20801 이미 구글에 있는 예약을 고친 것은 먼저 받고 보낸다', () => {
  const ID = 'ssk00000000000000000000000000000001'
  const SEOK = { day: '2026-11-27', start: 600, name: '홍길동', chart: '1234', staffId: 's-ho', staffName: '정호연', staffMark: '호' } as const
  const T14 = { start: { dateTime: '2026-11-27T14:00:00+09:00' }, end: { dateTime: '2026-11-27T14:30:00+09:00' } }
  type Rig = ReturnType<typeof rig>

  function clock(app: Rig['app'], hms: string) {
    app.env.nowMs = Date.parse(`2026-11-26T${hms}+09:00`)
    app.store.clockMs = app.env.nowMs
  }
  const puts = (app: Rig['app']) => app.store.writes().length
  const row = (mem: Rig['mem']) => mem.db.appts[0]
  const save = async (mem: Rig['mem'], patch: Partial<ApptDraft>) => (await mem.store.updateAppt(row(mem).id, patch)) as CalAppt

  /** 구글에 간 예약 하나와 도는 맞춤. moved면 구글에서 14시로 옮기고 웹앱은 아직 받지 않은 채 10:03이 된다 */
  async function sent(r: Rig, moved = true) {
    const { app, mem, deps, locks, doc } = r
    stops.push(startGcalLoop(deps, { locks, doc }))
    await gcalIdle()
    clock(app, '10:01:00')
    expect(await sendAppt(mem.seedAppt({ ...SEOK, gEventId: ID, gWait: 'new', gFrom: 'web' }))).toEqual({ ok: true, did: 'sent' })
    if (moved) {
      clock(app, '10:02:00')
      app.post({ key: TEST_KEY, action: 'put', calendarId: CAL_ID, id: ID, fields: { start: '2026-11-27T14:00', end: '2026-11-27T14:30', allDay: false } })
    }
    clock(app, '10:03:00')
  }

  it("AC-20801.1: 구글에서 14시로 옮긴 것을 받기 전에 메모만 고쳐 보내도 구글·웹앱 모두 14시 + 새 메모, '변경'이 붙고 덮인 줄은 없다", async () => {
    const r = rig()
    await sent(r)
    expect(await sendAppt(await save(r.mem, { memo: '새 메모', gWait: 'edit' }))).toEqual({ ok: true, did: 'sent' })
    expect(r.app.store.event(ID)).toMatchObject({ ...T14, description: '새 메모', summary: '1234 홍길동 도수 30분 (호) 새 메모', colorId: '8' })
    expect(row(r.mem)).toMatchObject({ start: 840, memo: '새 메모', gMoved: true, origDay: '2026-11-27', origStart: 600, gWait: null, gNote: null })
    // 다음 받기에도 그대로다
    clock(r.app, '10:10:00')
    await syncNow()
    expect(row(r.mem)).toMatchObject({ start: 840, memo: '새 메모', gWait: null, gNote: null })
  })

  it('AC-20801.2: 옮긴 것을 받기 전에 취소해 보내면 웹앱은 14시 자리의 취소, 구글은 14시 그대로 취소 색', async () => {
    const r = rig()
    await sent(r)
    expect(await sendAppt(await save(r.mem, { status: 'cancel', gWait: 'cancel' }))).toEqual({ ok: true, did: 'sent' })
    expect(r.app.store.event(ID)).toMatchObject({ ...T14, colorId: '11' })
    expect(row(r.mem)).toMatchObject({ start: 840, status: 'cancel', gWait: null, gNote: null })
  })

  it('AC-20801.3: 새 예약은 받지 않고 바로 보낸다. 고친 것은 한 번 받고 보낸다', async () => {
    const r = rig()
    await sent(r, false)
    expect(pulls(r.app)).toBe(1) // 켤 때 한 번뿐
    await sendAppt(await save(r.mem, { memo: '새 메모', gWait: 'edit' }))
    expect(pulls(r.app)).toBe(2)
    expect(row(r.mem)).toMatchObject({ start: 600, memo: '새 메모', gMoved: false, gWait: null, gNote: null })
  })

  it('AC-20801.4: 먼저 받기가 실패하면 구글에 쓰지 않고 남겨 두며 번호를 주고, 다음 1분에 받고 보낸다', async () => {
    const r = rig()
    const { call } = r.deps
    let broken = false // 받기(changes)만 안 되고 쓰기(put)는 되는 구글
    r.deps.call = async (l, action, body) => {
      if (broken && action === 'changes') throw new GcalCallError('E-GCAL-REACH')
      return call(l, action, body)
    }
    await sent(r)
    const before = puts(r.app)
    broken = true
    expect(await sendAppt(await save(r.mem, { memo: '새 메모', gWait: 'edit' }))).toEqual({ ok: false, code: 'E-GCAL-REACH' })
    expect(puts(r.app)).toBe(before)
    expect(row(r.mem)).toMatchObject({ gWait: 'edit', start: 600 })
    broken = false
    await tick()
    expect(r.app.store.event(ID)).toMatchObject({ ...T14, description: '새 메모' })
    expect(row(r.mem)).toMatchObject({ start: 840, gWait: null })
  })

  it('AC-20801.5: 남은 고친 것(다른 PC가 못 보냄)은 받아 오는 간격이 안 됐어도 1분 보내기가 먼저 받고 보낸다 — 새 예약뿐이면 받지 않는다', async () => {
    const r = rig({ rules: { ...DEFAULT_GCAL_RULES, pullMin: 5 } })
    await sent(r)
    await tick()
    expect(pulls(r.app)).toBe(1) // 남은 것이 없으면 간격대로
    await save(r.mem, { memo: '새 메모', gWait: 'edit' })
    await tick()
    expect(pulls(r.app)).toBe(2)
    expect(r.app.store.event(ID)).toMatchObject({ ...T14, description: '새 메모' })
    expect(row(r.mem)).toMatchObject({ start: 840, gWait: null })
    r.mem.seedAppt({ ...SEOK, start: 720, gEventId: 'ssk00000000000000000000000000000002', gWait: 'new', gFrom: 'web' })
    await tick()
    expect(pulls(r.app)).toBe(2)
    expect(r.app.store.event('ssk00000000000000000000000000000002')?.status).toBe('confirmed')
  })

  it('AC-20801.6: 바뀐 색 보내기(matchNow)도 먼저 받아 구글에서 옮긴 시간이 웹앱에 들어온다 — 도는 맞춤이 없어도', async () => {
    const r = rig()
    await sent(r)
    await save(r.mem, { gWait: 'color' })
    expect(await matchNow(r.deps)).toMatchObject({ ok: true, changed: 1, sent: 1 })
    expect(row(r.mem)).toMatchObject({ start: 840, gWait: null, gNote: null })
    expect(r.app.store.event(ID)).toMatchObject(T14)
    while (stops.length) stops.pop()?.()
    await save(r.mem, { gWait: 'color' })
    expect(await matchNow(r.deps)).toMatchObject({ ok: true, sent: 1 })
    expect(row(r.mem).gWait).toBeNull()
  })

  it('AC-20801.5: 받지 않기로 고른 회차에 막 저장된 고친 것은 보내지 않고 남겨, 그 저장의 바로 보내기가 받고 보낸다', async () => {
    const r = rig({ rules: { ...DEFAULT_GCAL_RULES, pullMin: 5 } })
    const { listWaitingAppts } = r.mem.store
    let late: CalAppt | null = null
    await sent(r)
    let armed = true
    r.deps.store = {
      ...r.mem.store,
      listWaitingAppts: async (from) => {
        const found = await listWaitingAppts(from)
        if (armed && found.length === 0) {
          armed = false
          late = await save(r.mem, { memo: '새 메모', gWait: 'edit' }) // 고른 바로 뒤 저장
        }
        return found
      },
    }
    await tick()
    expect(r.app.store.event(ID)).toMatchObject(T14) // 옛 시간이 나가지 않았다
    expect(await sendAppt(late as unknown as CalAppt)).toEqual({ ok: true, did: 'sent' })
    expect(r.app.store.event(ID)).toMatchObject({ ...T14, description: '새 메모' })
    expect(row(r.mem)).toMatchObject({ start: 840, gWait: null })
  })

  it("AC-20801.7: '구글에도 적기'가 꺼진 병원은 바로 보내기·1분 보내기가 구글에 쓰지 않고 보낼 것을 비운다", async () => {
    const r = rig()
    await sent(r)
    r.mem.db.link.rules = { ...DEFAULT_GCAL_RULES, send: false }
    const before = puts(r.app)
    expect(await sendAppt(await save(r.mem, { memo: '새 메모', gWait: 'edit' }))).toEqual({ ok: true, did: 'none' })
    expect(row(r.mem).gWait).toBeNull()
    await save(r.mem, { memo: '또', gWait: 'edit' })
    const read = pulls(r.app)
    await tick()
    expect(row(r.mem).gWait).toBeNull()
    expect(pulls(r.app)).toBe(read) // 비우기만 하니 먼저 받지 않는다
    expect(puts(r.app)).toBe(before)
  })

  it('AC-20801.8: 첫 고침을 구글에 쓰는 사이 또 옮겨도 뒤 자리가 웹앱·구글에 남는다', async () => {
    const base = rig()
    let second: CalAppt | null = null
    const call: GcalCaller = async (l, action, body) => {
      const out = await base.deps.call(l, action, body)
      // 구글이 쓴 때(10:03:01)보다 두 번째 저장(10:03:00)이 이르다 — 답을 받기 전에 저장한 모양
      if (action === 'put' && row(base.mem).start === 660 && !second) second = await save(base.mem, { start: 690, gWait: 'move', gMoved: true })
      return out
    }
    const r: Rig = { ...base, deps: { ...base.deps, call } }
    await sent(r, false)
    expect(await sendAppt(await save(r.mem, { start: 660, gWait: 'move', gMoved: true }))).toEqual({ ok: true, did: 'again' })
    expect(await sendAppt(second as unknown as CalAppt)).toEqual({ ok: true, did: 'sent' })
    expect(row(r.mem)).toMatchObject({ start: 690, gWait: null, gNote: null })
    expect(r.app.store.event(ID)).toMatchObject({ start: { dateTime: '2026-11-27T11:30:00+09:00' } })
  })

  it('AC-20801.8: 첫 보내기를 기다리지 않고 잇달아 옮겨도 같은 탭에서는 한 줄로 서서 뒤 자리가 남는다', async () => {
    const r = rig()
    const { call } = r.deps
    let busy = 0
    let most = 0
    r.deps.call = async (l, action, body) => {
      most = Math.max(most, ++busy)
      for (let i = 0; i < 20; i++) await Promise.resolve()
      try {
        return await call(l, action, body)
      } finally {
        busy--
      }
    }
    await sent(r, false)
    const first = sendAppt(await save(r.mem, { start: 660, gWait: 'move', gMoved: true }))
    const second = sendAppt(await save(r.mem, { start: 690, gWait: 'move', gMoved: true }))
    expect((await Promise.all([first, second])).every((o) => o.ok)).toBe(true)
    expect(most).toBe(1) // 구글 부르기가 겹치지 않는다
    expect(row(r.mem)).toMatchObject({ start: 690, gWait: null, gNote: null })
    expect(r.app.store.event(ID)).toMatchObject({ start: { dateTime: '2026-11-27T11:30:00+09:00' } })
  })

  it("AC-20801.11: 구글에서 지운 예약을 받기 전에 고쳐 보내면 맞춤 방법대로 취소·지우기가 되고 구글에 되살리지 않는다", async () => {
    for (const onGoogleDelete of ['cancel', 'delete'] as const) {
      while (stops.length) stops.pop()?.()
      const r = rig({ rules: { ...DEFAULT_GCAL_RULES, onGoogleDelete } })
      await sent(r, false)
      clock(r.app, '10:02:00')
      r.app.post({ key: TEST_KEY, action: 'remove', calendarId: CAL_ID, id: ID })
      clock(r.app, '10:03:00')
      expect(await sendAppt(await save(r.mem, { memo: '새 메모', gWait: 'edit' }))).toEqual({ ok: true, did: 'none' })
      expect(r.app.store.live()).toHaveLength(0)
      if (onGoogleDelete === 'delete') expect(r.mem.db.appts).toHaveLength(0)
      else expect(row(r.mem)).toMatchObject({ status: 'cancel', gGone: true, gWait: null, gNote: '웹앱에서 10:03에 고친 내용을 구글 내용으로 덮었어요' })
    }
  })
})
