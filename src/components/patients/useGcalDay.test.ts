// @vitest-environment jsdom
import { act, cleanup, renderHook } from '@testing-library/react'
import { StrictMode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { syncNow } from '@/lib/gcal/loop'
import { resetGcalStatus, setGcalStatus, type SyncNowResult } from '@/lib/gcal/status'
import { listAllDay, listAppts } from '@/lib/storage/calendar'
import type { CalAppt } from '@/types/calendar'
import { pulledText, useGcalDay } from './useGcalDay'

// 구글 받기 훅(spec revisit-gcal REQ-9002, design.md 3-1). 맞춤 엔진(syncNow)·예약 줄 읽기(listAppts)·Supabase는 흉내다.
// 맞춤 상태(lib/gcal/status)는 메모리 저장 하나라 진짜 것을 쓰고 setGcalStatus로 이은 병원·마지막 성공 시각을 바꾼다.
// 예약 줄의 이름·차트번호·메모·구글 제목은 모두 지어낸 값이다

const sb = vi.hoisted(() => ({ client: { fake: 'supabase' } }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => sb.client }))
vi.mock('@/lib/gcal/loop', () => ({ syncNow: vi.fn() }))
vi.mock('@/lib/storage/calendar', () => ({ listAppts: vi.fn(), listAllDay: vi.fn() }))

type Deferred<T> = { promise: Promise<T>; resolve(value: T): void; reject(error: unknown): void }
function deferred<T>(): Deferred<T> {
  let resolve!: (value: T) => void
  let reject!: (error: unknown) => void
  const promise = new Promise<T>((ok, fail) => {
    resolve = ok
    reject = fail
  })
  return { promise, resolve, reject }
}

const D1 = '2026-12-03'
const D2 = '2026-12-04'
const D3 = '2026-12-05'
const AT = '2026-12-02T05:05:00Z'
const LAST_OK = '2026-12-01T23:30:00Z'

let syncs: Deferred<SyncNowResult>[] = []
let reads: { from: string; to: string; client: unknown; d: Deferred<CalAppt[]> }[] = []
const syncMock = vi.mocked(syncNow)
const listMock = vi.mocked(listAppts)

function appt(over: Partial<CalAppt> = {}): CalAppt {
  return {
    id: 'ap-1',
    day: D1,
    start: 600,
    len: 50,
    name: '가상환자',
    chart: '1001',
    staffId: 'st-1',
    staffName: '김치료',
    staffMark: '김',
    kindId: 'dosu',
    kindName: '도수',
    memo: '지어낸 메모',
    status: 'auto',
    auto: null,
    origDay: null,
    origStart: null,
    gEventId: 'sskabcdef01',
    gUpdated: '2026-12-01T00:00:00Z',
    gTitle: '가상환자 도수 김',
    gColor: null,
    colorFrom: 'app',
    gKeepTitle: false,
    gMoved: false,
    gGone: false,
    gWait: null,
    gWaitAt: null,
    gNote: null,
    gFrom: 'pull',
    gHow: null,
    createdAt: '2026-12-01T00:00:00Z',
    ...over,
  }
}

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

const resolveSync = async (i: number, result: SyncNowResult) => {
  syncs[i]!.resolve(result)
  await flush()
}
const resolveRead = async (i: number, rows: CalAppt[]) => {
  reads[i]!.d.resolve(rows)
  await flush()
}
const failRead = async (i: number) => {
  reads[i]!.d.reject(new Error('calendar storage failed: 서버 오류 글'))
  await flush()
}

function mount(day = D1, wrapper?: typeof StrictMode) {
  return renderHook(({ d }) => useGcalDay(d), { initialProps: { d: day }, ...(wrapper ? { wrapper } : {}) })
}

beforeEach(() => {
  resetGcalStatus()
  syncs = []
  reads = []
  syncMock.mockReset()
  listMock.mockReset()
  vi.mocked(listAllDay).mockReset()
  syncMock.mockImplementation(() => {
    const d = deferred<SyncNowResult>()
    syncs.push(d)
    return d.promise
  })
  listMock.mockImplementation((client, from, to) => {
    const d = deferred<CalAppt[]>()
    reads.push({ client, from, to, d })
    return d.promise
  })
})
afterEach(() => {
  cleanup()
  resetGcalStatus()
})

describe('useGcalDay: 이은 병원 처음 열기 (AC-9002.1·AC-9002.2)', () => {
  it('AC-9002.1: 처음 열면 맞춤(syncNow) 한 번이 끝난 뒤에 그날 예약 줄을 읽는다(listAppts(client, D, D))', async () => {
    setGcalStatus({ linked: true })
    const { result } = mount()
    await flush()
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(listMock).not.toHaveBeenCalled()
    expect(result.current.phase).toBe('loading')
    expect(result.current.pulling).toBe(true)

    await resolveSync(0, { ok: true, changed: 2, sent: 1, at: AT })
    expect(reads).toHaveLength(1)
    expect(reads[0]).toMatchObject({ client: sb.client, from: D1, to: D1 })
    expect(result.current.phase).toBe('loading')
    expect(result.current.pulling).toBe(true)

    await resolveRead(0, [appt()])
    expect(result.current.phase).toBe('ready')
    expect(result.current.day).toBe(D1)
    expect(result.current.pulling).toBe(false)
    expect(result.current.linked).toBe(true)
    expect(result.current.appts).toHaveLength(1)
    expect(syncMock).toHaveBeenCalledTimes(1)
  })

  it('AC-9002.2: 받기가 되면 pulledAt은 맞춤이 준 받은 때(at)이고 pullCode는 null이다', async () => {
    setGcalStatus({ linked: true, lastOkAt: LAST_OK })
    const { result } = mount()
    await flush()
    await resolveSync(0, { ok: true, changed: 0, sent: 0, at: AT })
    await resolveRead(0, [])
    expect(result.current.pulledAt).toBe(AT)
    expect(result.current.pullCode).toBeNull()
    expect(result.current.appts).toEqual([])
  })

  it('AC-9002.1: StrictMode에서 effect가 두 번 돌아도 맞춤은 한 번이고 읽은 줄을 쓴다', async () => {
    setGcalStatus({ linked: true })
    const { result } = mount(D1, StrictMode)
    await flush()
    expect(syncMock).toHaveBeenCalledTimes(1)
    await resolveSync(0, { ok: true, changed: 0, sent: 0, at: AT })
    expect(reads).toHaveLength(1)
    await resolveRead(0, [appt()])
    expect(result.current.phase).toBe('ready')
    expect(result.current.pulledAt).toBe(AT)
  })
})

describe('useGcalDay: 받기 실패 (AC-9002.3)', () => {
  it('AC-9002.3: 받기가 번호로 실패하면 그 번호와 맞춤 상태의 마지막 성공 시각이고, 그래도 예약 탭 줄을 읽는다', async () => {
    setGcalStatus({ linked: true, lastOkAt: LAST_OK })
    const { result } = mount()
    await flush()
    await resolveSync(0, { ok: false, code: 'E-GCAL-KEY' })
    expect(result.current.pullCode).toBe('E-GCAL-KEY')
    expect(result.current.pulledAt).toBe(LAST_OK)
    expect(reads).toHaveLength(1)
    await resolveRead(0, [appt()])
    expect(result.current.phase).toBe('ready')
    expect(result.current.appts).toHaveLength(1)
  })

  it('AC-9002.3: 번호를 모르면(code null — 맞춤이 아직 안 돎) E-GCAL-REACH이고, 마지막 성공 시각이 없으면 pulledAt은 null이다', async () => {
    setGcalStatus({ linked: true })
    const { result } = mount()
    await flush()
    await resolveSync(0, { ok: false, code: null })
    await resolveRead(0, [])
    expect(result.current.pullCode).toBe('E-GCAL-REACH')
    expect(result.current.pulledAt).toBeNull()
    expect(result.current.phase).toBe('ready')
  })

  it('AC-9002.3: 맞춤이 던져도 E-GCAL-REACH로 보고 읽는다', async () => {
    setGcalStatus({ linked: true, lastOkAt: LAST_OK })
    const { result } = mount()
    await flush()
    syncs[0]!.reject(new Error('boom'))
    await flush()
    expect(result.current.pullCode).toBe('E-GCAL-REACH')
    expect(result.current.pulledAt).toBe(LAST_OK)
    expect(reads).toHaveLength(1)
  })

  it('AC-9002.3: 받는 동안 앞 글(받은 때·번호)은 그대로이고, 다음 받기가 되면 번호가 없어진다', async () => {
    setGcalStatus({ linked: true, lastOkAt: LAST_OK })
    const { result } = mount()
    await flush()
    await resolveSync(0, { ok: false, code: 'E-GCAL-LIMIT' })
    await resolveRead(0, [])

    act(() => result.current.retry())
    await flush()
    expect(syncMock).toHaveBeenCalledTimes(2)
    expect(result.current.pulling).toBe(true)
    expect(result.current.pullCode).toBe('E-GCAL-LIMIT')
    expect(result.current.pulledAt).toBe(LAST_OK)

    await resolveSync(1, { ok: true, changed: 0, sent: 0, at: AT })
    expect(result.current.pullCode).toBeNull()
    expect(result.current.pulledAt).toBe(AT)
    await resolveRead(1, [])
    expect(result.current.pulling).toBe(false)
  })
})

describe('useGcalDay: 잇지 않은 병원 (AC-9002.4)', () => {
  it('AC-9002.4: 맞춤이 이어짐이 아니면 syncNow를 부르지 않고 예약 줄만 읽는다. linked 거짓 · 번호 없음', async () => {
    const { result } = mount()
    expect(result.current.phase).toBe('loading')
    await flush()
    expect(syncMock).not.toHaveBeenCalled()
    expect(reads).toHaveLength(1)
    expect(reads[0]).toMatchObject({ from: D1, to: D1 })
    await resolveRead(0, [appt()])
    expect(result.current.phase).toBe('ready')
    expect(result.current.linked).toBe(false)
    expect(result.current.pullCode).toBeNull()
    expect(result.current.pulledAt).toBeNull()
    expect(result.current.pulling).toBe(false)
  })

  it('AC-9002.4: [다시 받기](retry)는 다시 읽기만 한다(구글을 부르지 않음). 읽는 동안 pulling', async () => {
    const { result } = mount()
    await flush()
    await resolveRead(0, [])
    act(() => result.current.retry())
    await flush()
    expect(syncMock).not.toHaveBeenCalled()
    expect(reads).toHaveLength(2)
    expect(result.current.pulling).toBe(true)
    expect(result.current.phase).toBe('loading')
    await resolveRead(1, [appt()])
    expect(result.current.pulling).toBe(false)
    expect(result.current.phase).toBe('ready')
    expect(result.current.appts).toHaveLength(1)
  })

  it('AC-9002.4: 연 뒤에 맞춤이 이어짐이 되면 한 번 받고 다시 읽는다. 두 번째로 이어짐이 되어도 다시 받지 않는다', async () => {
    const { result } = mount()
    await flush()
    await resolveRead(0, [])
    expect(syncMock).not.toHaveBeenCalled()

    act(() => void setGcalStatus({ linked: true, lastOkAt: LAST_OK }))
    await flush()
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(result.current.linked).toBe(true)
    expect(result.current.pulling).toBe(true)
    await resolveSync(0, { ok: true, changed: 1, sent: 0, at: AT })
    expect(reads).toHaveLength(2)
    expect(reads[1]).toMatchObject({ from: D1, to: D1 })
    await resolveRead(1, [appt()])
    expect(result.current.pulledAt).toBe(AT)
    expect(result.current.appts).toHaveLength(1)

    act(() => void setGcalStatus({ linked: false }))
    await flush()
    act(() => void setGcalStatus({ linked: true }))
    await flush()
    act(() => void setGcalStatus({ lastOkAt: AT }))
    await flush()
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(reads).toHaveLength(2)
  })

  it('AC-9002.4: 처음부터 이은 병원은 맞춤 상태가 바뀌어도(마지막 성공 시각 등) 다시 받지 않는다', async () => {
    setGcalStatus({ linked: true })
    mount()
    await flush()
    await resolveSync(0, { ok: true, changed: 0, sent: 0, at: AT })
    await resolveRead(0, [])
    act(() => void setGcalStatus({ lastOkAt: AT, running: true }))
    await flush()
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(reads).toHaveLength(1)
  })
})

describe('useGcalDay: 넣을 날짜 바꾸기 (AC-9002.5)', () => {
  it('AC-9002.5: 날짜를 바꾸면 구글을 부르지 않고 그날 줄만 다시 읽는다(읽는 동안 loading, 받은 때·번호 그대로)', async () => {
    setGcalStatus({ linked: true })
    const { result, rerender } = mount()
    await flush()
    await resolveSync(0, { ok: false, code: 'E-GCAL-GONE' })
    await resolveRead(0, [appt()])

    rerender({ d: D2 })
    // 바꾼 직후에는 읽은 줄의 날짜(day)가 넣을 날짜와 다르다
    expect(result.current.day).not.toBe(D2)
    await flush()
    expect(result.current.phase).toBe('loading')
    expect(result.current.pulling).toBe(false)
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(reads).toHaveLength(2)
    expect(reads[1]).toMatchObject({ from: D2, to: D2 })
    await resolveRead(1, [appt({ id: 'ap-2', day: D2 })])
    expect(result.current.phase).toBe('ready')
    expect(result.current.day).toBe(D2)
    expect(result.current.appts?.[0]?.id).toBe('ap-2')
    expect(result.current.pullCode).toBe('E-GCAL-GONE')
  })

  it('AC-9002.5: 날짜를 두 번 바꾸면 앞 날짜의 늦은 답은 쓰지 않는다(먼저 와도 · 나중에 와도)', async () => {
    const { result, rerender } = mount()
    await flush()
    await resolveRead(0, [appt({ id: 'd1' })])
    rerender({ d: D2 })
    await flush()
    rerender({ d: D3 })
    await flush()
    expect(reads.map((r) => r.from)).toEqual([D1, D2, D3])

    await resolveRead(1, [appt({ id: 'd2' })])
    expect(result.current.phase).toBe('loading')
    await resolveRead(2, [appt({ id: 'd3' })])
    expect(result.current.phase).toBe('ready')
    expect(result.current.day).toBe(D3)
    expect(result.current.appts?.map((a) => a.id)).toEqual(['d3'])

    // 다시 바꾼 뒤 앞 날짜 답이 늦게 와도 그대로
    rerender({ d: D1 })
    await flush()
    await resolveRead(3, [appt({ id: 'd1-again' })])
    rerender({ d: D2 })
    await flush()
    rerender({ d: D3 })
    await flush()
    await resolveRead(5, [appt({ id: 'd3-new' })])
    await resolveRead(4, [appt({ id: 'd2-late' })])
    expect(result.current.day).toBe(D3)
    expect(result.current.appts?.map((a) => a.id)).toEqual(['d3-new'])
  })

  it('AC-9002.5: 받는 중에 날짜를 바꾸면 구글을 다시 부르지 않고, 받기가 끝난 뒤 바뀐 날만 읽는다', async () => {
    setGcalStatus({ linked: true })
    const { result, rerender } = mount()
    await flush()
    rerender({ d: D2 })
    await flush()
    expect(syncMock).toHaveBeenCalledTimes(1)
    expect(reads).toHaveLength(0)
    await resolveSync(0, { ok: true, changed: 0, sent: 0, at: AT })
    expect(reads.map((r) => r.from)).toEqual([D2])
    expect(result.current.pulledAt).toBe(AT)
    await resolveRead(0, [appt({ id: 'd2' })])
    expect(result.current.phase).toBe('ready')
    expect(result.current.day).toBe(D2)
    expect(result.current.pulling).toBe(false)
  })

  it('AC-9002.1·AC-9002.5: retry가 겹치면 앞 받기의 늦은 답(받은 때·번호·줄)은 쓰지 않는다', async () => {
    setGcalStatus({ linked: true, lastOkAt: LAST_OK })
    const { result } = mount()
    await flush()
    act(() => result.current.retry())
    await flush()
    expect(syncMock).toHaveBeenCalledTimes(2)

    await resolveSync(1, { ok: true, changed: 0, sent: 0, at: AT })
    expect(reads).toHaveLength(1)
    await resolveRead(0, [appt({ id: 'new' })])
    expect(result.current.phase).toBe('ready')

    // 앞 받기가 늦게 실패로 끝나도 번호·받은 때·줄이 바뀌지 않고 다시 읽지도 않는다
    await resolveSync(0, { ok: false, code: 'E-GCAL-REACH' })
    expect(result.current.pullCode).toBeNull()
    expect(result.current.pulledAt).toBe(AT)
    expect(reads).toHaveLength(1)
    expect(result.current.appts?.map((a) => a.id)).toEqual(['new'])
    expect(result.current.pulling).toBe(false)
  })

  it('AC-9002.1: 날짜를 바꿔 읽는 중에 retry하면 앞 읽기 답은 버리고 받은 뒤 읽은 줄을 쓴다', async () => {
    setGcalStatus({ linked: true })
    const { result, rerender } = mount()
    await flush()
    await resolveSync(0, { ok: true, changed: 0, sent: 0, at: AT })
    await resolveRead(0, [])
    rerender({ d: D2 })
    await flush()
    act(() => result.current.retry())
    await flush()
    await resolveRead(1, [appt({ id: 'before-pull' })])
    expect(result.current.phase).toBe('loading')
    await resolveSync(1, { ok: true, changed: 1, sent: 0, at: '2026-12-02T06:00:00Z' })
    expect(reads[2]).toMatchObject({ from: D2, to: D2 })
    await resolveRead(2, [appt({ id: 'after-pull' })])
    expect(result.current.appts?.map((a) => a.id)).toEqual(['after-pull'])
    expect(result.current.pulledAt).toBe('2026-12-02T06:00:00Z')
  })
})

describe('useGcalDay: 읽기 실패 (AC-9002.6)', () => {
  it('AC-9002.6: 예약 줄 읽기가 던지면 failed이고 줄이 없다. 서버 오류 글은 상태 어디에도 없다', async () => {
    setGcalStatus({ linked: true })
    const { result } = mount()
    await flush()
    await resolveSync(0, { ok: true, changed: 0, sent: 0, at: AT })
    await failRead(0)
    expect(result.current.phase).toBe('failed')
    expect(result.current.appts).toBeNull()
    expect(result.current.pulling).toBe(false)
    expect(JSON.stringify(result.current)).not.toMatch(/서버 오류|failed:|storage/)
  })

  it('AC-9002.6: 실패 뒤 retry([다시 불러오기])는 다시 받고 읽는다', async () => {
    setGcalStatus({ linked: true })
    const { result } = mount()
    await flush()
    await resolveSync(0, { ok: true, changed: 0, sent: 0, at: AT })
    await failRead(0)
    act(() => result.current.retry())
    await flush()
    expect(result.current.phase).toBe('loading')
    expect(syncMock).toHaveBeenCalledTimes(2)
    await resolveSync(1, { ok: true, changed: 0, sent: 0, at: AT })
    await resolveRead(1, [appt()])
    expect(result.current.phase).toBe('ready')
  })

  it('AC-9002.6: 날짜를 바꿔 읽기가 실패해도 failed이고 day는 그 날짜다', async () => {
    const { result, rerender } = mount()
    await flush()
    await resolveRead(0, [])
    rerender({ d: D2 })
    await flush()
    await failRead(1)
    expect(result.current.phase).toBe('failed')
    expect(result.current.day).toBe(D2)
  })

  it('AC-9002.6: 화면을 떠난 뒤 끝난 받기는 예약 줄을 읽지 않는다', async () => {
    setGcalStatus({ linked: true })
    const { unmount } = mount()
    await flush()
    unmount()
    await resolveSync(0, { ok: true, changed: 0, sent: 0, at: AT })
    expect(listMock).not.toHaveBeenCalled()
  })
})

describe('useGcalDay: Worker로 넘길 8칸만 (AC-9002.7)', () => {
  it('AC-9002.7: 줄마다 {id,start,len,name,chart,kindName,staffMark,cancelled}만 — 메모·구글 제목·시행자 이름·도착·구글 칸 없음', async () => {
    const { result } = mount()
    await flush()
    await resolveRead(0, [
      appt({ id: 'a', start: 5, len: 30, name: '가상하나', chart: '0012', staffMark: '박', kindName: '충격파', status: 'came', auto: 'came' }),
      appt({ id: 'b', start: 900, len: 60, name: '가상둘', chart: null, staffId: null, staffName: null, staffMark: null, kindName: '진료', status: 'cancel' }),
      appt({ id: 'c', status: 'noshow', auto: 'noshow' }),
      appt({ id: 'd', status: 'auto' }),
    ])
    expect(result.current.appts).toEqual([
      { id: 'a', start: 5, len: 30, name: '가상하나', chart: '0012', kindName: '충격파', staffMark: '박', cancelled: false },
      { id: 'b', start: 900, len: 60, name: '가상둘', chart: null, kindName: '진료', staffMark: null, cancelled: true },
      { id: 'c', start: 600, len: 50, name: '가상환자', chart: '1001', kindName: '도수', staffMark: '김', cancelled: false },
      { id: 'd', start: 600, len: 50, name: '가상환자', chart: '1001', kindName: '도수', staffMark: '김', cancelled: false },
    ])
    for (const row of result.current.appts ?? []) {
      expect(Object.keys(row).sort()).toEqual(['cancelled', 'chart', 'id', 'kindName', 'len', 'name', 'staffMark', 'start'])
    }
    const text = JSON.stringify(result.current)
    expect(text).not.toContain('지어낸 메모')
    expect(text).not.toContain('가상환자 도수 김')
    expect(text).not.toContain('김치료')
    expect(text).not.toContain('sskabcdef01')
  })

  it('AC-9002.7: 하루 종일 줄(종일 메모·off)은 읽지 않는다 — listAllDay를 부르지 않는다', async () => {
    setGcalStatus({ linked: true })
    const { result, rerender } = mount()
    await flush()
    await resolveSync(0, { ok: true, changed: 0, sent: 0, at: AT })
    await resolveRead(0, [])
    rerender({ d: D2 })
    await flush()
    act(() => result.current.retry())
    await flush()
    expect(listAllDay).not.toHaveBeenCalled()
  })
})

describe('pulledText: 받은 때 글 (AC-9002.2)', () => {
  it('AC-9002.2: 한국 시각 24시간 — 2026-12-02T05:05:00Z → 12월 2일 (수) 14:05에 구글에서 받았어요', () => {
    expect(pulledText('2026-12-02T05:05:00Z')).toBe('12월 2일 (수) 14:05에 구글에서 받았어요')
  })

  it('AC-9002.2: 자정은 00:이고 날짜는 한국 날짜다', () => {
    expect(pulledText('2026-12-02T15:00:00Z')).toBe('12월 3일 (목) 00:00에 구글에서 받았어요')
    expect(pulledText('2026-12-02T15:09:00Z')).toBe('12월 3일 (목) 00:09에 구글에서 받았어요')
  })

  it('AC-9002.2: DB 시각 글(빈칸·마이크로초·+00)도 같다', () => {
    expect(pulledText('2026-12-02 05:05:00.123456+00')).toBe('12월 2일 (수) 14:05에 구글에서 받았어요')
  })

  it('AC-9002.2: PC 시간대와 상관없다(오후 시각도 24시간)', () => {
    expect(pulledText('2026-12-02T10:30:00Z')).toBe('12월 2일 (수) 19:30에 구글에서 받았어요')
  })
})
