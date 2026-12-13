// @vitest-environment jsdom
import { act, cleanup, configure, render, renderHook, screen, waitFor } from '@testing-library/react'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { makeFacts, makeSeries } from '@/lib/consulting/fixtures'
import { ConsultStoreError, type ConsultRead } from '@/lib/storage/consulting'
import type { Clinic, ConsultNotes, ConsultTask } from '@/types/consulting'
import { ConsultingProvider, useAsked, useConsulting, useLong } from './provider'
import type { ConsultingStore } from './store'

configure({ asyncUtilTimeout: 20_000 }) // PC가 바쁘면 첫 그림이 1초를 넘는다

const TODAY = '2026-12-13'
const A: Clinic = { id: 'a', name: '가나정형외과', own: true, region: '부산' }
const B: Clinic = { id: 'b', name: '다라통증의학과', own: false, region: '경남' }
const EMPTY: ConsultNotes = { infos: [], costs: [], visits: [], tasks: [], logs: [], savings: [], files: [], scenarios: [], reports: [] }
const task = (patch: Partial<ConsultTask> = {}): ConsultTask => ({
  id: 't1', clinicId: 'a', visitId: null, kind: 'task', category: 'fresh', title: '신환 경로 적기', detail: null, owner: null, priority: 'high', due: '2026-12-10', status: 'open',
  doneOn: null, metric: null, target: null, startedOn: null, verdict: null, verdictNote: null, shared: false, createdAt: '', updatedAt: '', ...patch,
})
const all = <T,>(ids: readonly string[], make: (id: string) => T): ConsultRead<T> => ({ ok: Object.fromEntries(ids.map((id) => [id, make(id)])), failed: [], code: null, missing: false })
const seriesOf = (id: string, from = addDays(TODAY, -430)) => makeSeries({ id, from, to: addDays(TODAY, -1), day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000 }) })

function makeStore(patch: Partial<ConsultingStore> = {}): ConsultingStore {
  const no = () => Promise.reject(new Error('부르지 않아야 함'))
  return {
    clinics: vi.fn(async () => [A, B]),
    series: vi.fn(async (ids: readonly string[], from: string) => all(ids, (id) => seriesOf(id, from))),
    facts: vi.fn(async (ids: readonly string[]) => all(ids, (id) => makeFacts({ id }))),
    months: vi.fn(async (ids: readonly string[]) => all(ids, () => [])),
    notes: vi.fn(async () => EMPTY),
    board: no, inj: no, report: no, slots: no,
    saveInfo: no, saveCost: no, deleteCost: no, saveVisit: no, deleteVisit: no, saveTask: no, deleteTask: no, addTaskNote: no, saveSaving: no, deleteSaving: no,
    saveScenario: no, deleteScenario: no, saveReport: no, deleteReport: no, uploadFile: no, deleteFile: no, downloadFile: no, openImage: no,
    ...patch,
  } as ConsultingStore
}
const open = (store: ConsultingStore) =>
  renderHook(() => useConsulting(), { wrapper: ({ children }: { children: ReactNode }) => <ConsultingProvider today={TODAY} store={store}>{children}</ConsultingProvider> })

afterEach(cleanup)

describe('컨설팅 자료 기억(provider)', () => {
  it('AC-13209.2: 읽는 동안은 loading이고, 다 읽으면 의원마다 자료와 상태가 있다', async () => {
    const { result } = open(makeStore())
    expect(result.current.status).toBe('loading')
    await waitFor(() => expect(result.current.status).toBe('ready'))
    await waitFor(() => expect(result.current.reading.notes || result.current.reading.months).toBe(false))
    expect(result.current.clinics.map((c) => c.id)).toEqual(['a', 'b'])
    expect(Object.keys(result.current.inputs)).toEqual(['a', 'b'])
    expect(result.current.inputs.a.today).toBe(TODAY)
    expect(result.current.health.a.status).toBe('ok')
  })

  it('AC-13209.2: 한 의원만 실패하면 나머지는 보이고, 다시 불러오기는 그 의원만 부른다', async () => {
    let fail = true
    const series = vi.fn(async (ids: readonly string[], from: string) => {
      const out = all(ids.filter((id) => !(fail && id === 'b')), (id) => seriesOf(id, from))
      return fail && ids.includes('b') ? { ...out, failed: ['b'], code: 'E-CONSULT-READ' as const } : out
    })
    const { result } = open(makeStore({ series }))
    await waitFor(() => expect(result.current.status).toBe('ready'))
    expect(result.current.failed).toEqual(['b'])
    expect(result.current.inputs.b).toBeUndefined()
    expect(result.current.inputs.a).toBeDefined()
    fail = false
    act(() => result.current.retry())
    await waitFor(() => expect(result.current.failed).toEqual([]))
    expect(series.mock.calls.at(-1)?.[0]).toEqual(['b'])
    expect(result.current.inputs.b).toBeDefined()
  })

  it('AC-13209.2: 의원 목록을 못 읽으면 failed, 함수가 DB에 없으면 missing이다', async () => {
    const down = open(makeStore({ clinics: () => Promise.reject(new Error('x')) }))
    await waitFor(() => expect(down.result.current.status).toBe('failed'))
    const none = open(makeStore({ series: async (ids) => ({ ok: {}, failed: [...ids], code: 'E-CONSULT-READ', missing: true }) }))
    await waitFor(() => expect(none.result.current.status).toBe('missing'))
    const broken = open(makeStore({ series: async (ids) => ({ ok: {}, failed: [...ids], code: 'E-CONSULT-READ', missing: false }) }))
    await waitFor(() => expect(broken.result.current.status).toBe('failed'))
  })

  it('AC-13209.2: 기록만 못 읽으면 숫자는 그대로 보이고 기록 실패를 따로 말한다', async () => {
    const { result } = open(makeStore({ notes: () => Promise.reject(new ConsultStoreError('E-CONSULT-READ')) }))
    await waitFor(() => expect(result.current.notesFailed).toBe(true))
    expect(result.current.status).toBe('ready')
    expect(result.current.notes).toEqual(EMPTY)
  })

  it('AC-13209.1: 고른 의원과 기간은 화면을 옮겨도 남고, 자료는 한 번만 읽는다', async () => {
    const store = makeStore()
    function Screen({ name }: { name: string }) {
      const { picked, pick, status } = useConsulting()
      return (
        <button type="button" onClick={() => pick('b')}>
          {name} {status} {picked?.name}
        </button>
      )
    }
    const view = render(<ConsultingProvider today={TODAY} store={store}><Screen name="첫" key="1" /></ConsultingProvider>)
    await screen.findByText(/ready 가나정형외과/)
    act(() => screen.getByRole('button').click())
    view.rerender(<ConsultingProvider today={TODAY} store={store}><Screen name="둘" key="2" /></ConsultingProvider>)
    expect(screen.getByRole('button').textContent).toBe('둘 ready 다라통증의학과')
    expect(store.series).toHaveBeenCalledTimes(1)
    expect(store.clinics).toHaveBeenCalledTimes(1)
  })

  it('AC-13209.1: 긴 기간은 처음 볼 때 한 번만 더 읽고 그 의원 자료를 바꿔 끼운다', async () => {
    const store = makeStore()
    const { result, rerender } = renderHook(() => ({ c: useConsulting(), long: useLong('a') }), {
      wrapper: ({ children }: { children: ReactNode }) => <ConsultingProvider today={TODAY} store={store}>{children}</ConsultingProvider>,
    })
    await waitFor(() => expect(result.current.long).toBe('ready'))
    expect(result.current.c.inputs.a.series.from).toBe(addDays(TODAY, -799))
    expect(result.current.c.inputs.b.series.from).toBe(addDays(TODAY, -430))
    rerender()
    expect(store.series).toHaveBeenCalledTimes(2)
  })

  it('AC-13217.6: 기한이 지났거나 사흘 안인 과제 수를 왼쪽 메뉴에 준다', async () => {
    const tasks = [task(), task({ id: 't2', due: '2026-12-16' }), task({ id: 't3', due: '2026-12-17' }), task({ id: 't4', status: 'done' }), task({ id: 't5', status: 'dropped' }), task({ id: 't6', due: null })]
    const { result } = open(makeStore({ notes: async () => ({ ...EMPTY, tasks }) }))
    await waitFor(() => expect(result.current.badge).toEqual({ '/consulting/work': 2 }))
    await waitFor(() => expect(result.current.health.a?.reasons.join()).toContain('기한이 지난 중요한 과제 1개'))
  })

  it('AC-13217.6: 저장하면 바로 목록에 보이고 서버 기록을 다시 읽는다. 실패하면 목록을 바꾸지 않는다', async () => {
    const server: { notes: ConsultNotes } = { notes: EMPTY }
    const saveTask = vi.fn(async () => {
      server.notes = { ...EMPTY, tasks: [task()], logs: [{ id: 1, clinicId: 'a', taskId: 't1', kind: 'created', before: null, after: '신환 경로 적기', note: null, at: '' }] }
      return task()
    })
    const { result } = open(makeStore({ notes: vi.fn(async () => server.notes), saveTask, deleteTask: () => Promise.reject(new ConsultStoreError('E-CONSULT-DELETE')) }))
    await waitFor(() => expect(result.current.reading.notes).toBe(false))
    await act(async () => {
      await result.current.save.task(task())
    })
    expect(result.current.notes.tasks).toHaveLength(1)
    await waitFor(() => expect(result.current.notes.logs).toHaveLength(1))
    await act(async () => {
      await expect(result.current.save.deleteTask('t1')).rejects.toThrow('E-CONSULT-DELETE')
    })
    expect(result.current.notes.tasks).toHaveLength(1)
  })

  it('AC-13209.1: 한 번 읽은 것은 기억하고, 실패는 기억하지 않는다', async () => {
    const run = vi.fn().mockRejectedValueOnce(new Error('x')).mockResolvedValue(7)
    const store = makeStore()
    const { result } = renderHook(() => ({ one: useAsked('k', run), two: useAsked<number>('k', run) }), {
      wrapper: ({ children }: { children: ReactNode }) => <ConsultingProvider today={TODAY} store={store}>{children}</ConsultingProvider>,
    })
    await waitFor(() => expect(result.current.one.state).toBe('failed'))
    act(() => result.current.one.retry())
    await waitFor(() => expect(result.current.one).toMatchObject({ state: 'ready', value: 7 }))
    expect(run).toHaveBeenCalledTimes(2)
  })
})
