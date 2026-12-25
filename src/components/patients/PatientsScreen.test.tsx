// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useClinicProfile, type ClinicProfileView } from '@/components/clinic/useClinicProfile'
import { ViewingProvider } from '@/components/shell/viewing'
import { BridgeError } from '@/lib/bridge/protocol'
import type { ScreenBridge } from '@/lib/bridge/workerSink'
import { LIST_HELPER, PATIENT_HELPER } from '@/lib/bridge/versions'
import { errorInfo } from '@/lib/errors'
import { syncNow } from '@/lib/gcal/loop'
import { resetGcalStatus, setGcalStatus } from '@/lib/gcal/status'
import { DEFAULT_TEMPLATES as KAKAO_TEMPLATES } from '@/lib/kakao/template'
import { readReservations } from '@/lib/patients/reservations'
import { listAppts } from '@/lib/storage/calendar'
import { defaultProfile } from '@/lib/storage/clinicProfile'
import { INJECTION_DEFAULTS, injectionsPayload } from '@/lib/patients/injections'
import { addOne, listDayPeople, loadKakao, type KakaoData } from '@/lib/storage/kakao'
import type { CalAppt } from '@/types/calendar'
import type { ContactCount, FollowupRow, FollowupView, PatientsWorkerMessage, RecallRow, RecallView, ReservationFilters, RevisitGcalView, ViewReasons } from '@/types/patients'
import { reservationsHead, reservationsListView } from '@/workers/patients/jobs'
import { PatientsScreen } from './PatientsScreen'
import type { PatientsTool } from './tools'
import type { PatientsBridge, PatientsWorkerHandle } from './usePatientsWorker'
import { useRevisitSettings } from './useRevisitSettings'

// 비트 PC 환자 탭 틀(AC-610, 목업 loadingView·errorView). 불러오는 중·오류·도구 자리를 그리고, 도구 자리에 FollowupTool(AC-611)·RecallTool(AC-612)이 들어간다. 문자 문구 도구는 연결 상태와 상관없이 살아 있어야 해서 이 화면 밖(PatientsEntry)에 있다(AC-613.5)
const sb = vi.hoisted(() => ({
  reads: 0,
  upserts: [] as { table: string; body: unknown; options: unknown }[],
  saveFails: false,
  // 있으면 이것이 끝날 때까지 건수 올리기의 답을 잡아 둔다
  hold: null as Promise<void> | null,
  // 리비짓 설정 한 줄 읽기(revisit_settings, spec patients-excel). 처음은 줄 없음
  revisit: { data: null, error: null } as { data: Record<string, unknown> | null; error: unknown },
  revisitReads: 0,
  revisitGate: null as Promise<void> | null,
  // 정기 주사 설정 한 줄 읽기(injection_settings, spec plan-count). 처음은 줄 없음(기본값)
  injections: { data: null, error: null } as { data: Record<string, unknown> | null; error: unknown },
  injectionReads: 0,
  tables: [] as string[],
}))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => ({
      select: () => {
        sb.tables.push(table)
        return {
          order: () => ({
            order: async () => {
              sb.reads += 1
              return { data: [], error: null }
            },
          }),
          maybeSingle: async () => {
            if (table === 'injection_settings') {
              sb.injectionReads += 1
              return sb.injections
            }
            if (table !== 'revisit_settings') return { data: null, error: null }
            sb.revisitReads += 1
            if (sb.revisitGate) await sb.revisitGate
            return sb.revisit
          },
        }
      },
      upsert: async (body: unknown, options: unknown) => {
        sb.upserts.push({ table, body, options })
        await sb.hold
        return { data: null, error: sb.saveFails ? { message: 'permission denied (secret detail)' } : null }
      },
    }),
  }),
}))

// [엑셀로 받기]·[리비짓 양식으로 받기]의 내려받기(spec patients-excel). saveFile 자체는 saveFile.test.ts
const saved = vi.hoisted(() => ({ calls: [] as { bytes: ArrayBuffer; name: string }[] }))
vi.mock('./saveFile', () => ({
  saveFile: (bytes: ArrayBuffer, name: string) => {
    saved.calls.push({ bytes, name })
  },
}))

// 구글 예약 명단(spec revisit-gcal)의 맞춤 한 번(syncNow)과 그날 예약 줄 읽기(listAppts)는 흉내다. 맞춤 상태(lib/gcal/status)는 메모리 저장이라 진짜를 쓴다
vi.mock('@/lib/gcal/loop', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/gcal/loop')>()), syncNow: vi.fn() }))
vi.mock('@/lib/storage/calendar', async (importOriginal) => ({ ...(await importOriginal<typeof import('@/lib/storage/calendar')>()), listAppts: vi.fn() }))

// 카톡알림(spec kakao-alimtalk REQ-11317) 설정 · 문구 읽기와 저장. 처음은 안 켠 의원이다
vi.mock('@/lib/storage/kakao', () => ({ addOne: vi.fn(), listDayPeople: vi.fn(), loadKakao: vi.fn() }))

// 병원 정보(AC-6605.1). 시험마다 정한다. 처음은 불러오는 중(문구 글을 그대로 둔다). 병원 이름·번호는 지어낸 것이다
vi.mock('@/components/clinic/useClinicProfile', () => ({ useClinicProfile: vi.fn() }))
const CLINIC_NAME = '튼튼정형외과'
const CLINIC_HOURS = '평일 09:00~18:00(점심 13:00~14:00), 토 09:00~13:00, 일·공휴일 휴진'
function clinicView(state: ClinicProfileView['state']): ClinicProfileView {
  const ready = state === 'ready'
  return {
    state,
    profile: { ...defaultProfile(), displayName: ready ? CLINIC_NAME : null, phone: ready ? '021234567' : null },
    saved: ready,
    signupName: CLINIC_NAME,
    signupPhone: null,
    name: CLINIC_NAME,
    logoDataUrl: null,
    reload: () => {},
  }
}
/** [문구 복사]가 클립보드에 쓴 글을 모은다 */
function clipboard() {
  const writeText = vi.fn<(text: string) => Promise<void>>(async () => {})
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  return writeText
}
/** 병원 정보가 들어간 복사 글인가 */
function expectClinicFilled(text: string | undefined, hours = true) {
  expect(text).toBeDefined()
  expect(text).not.toContain('설정 필요')
  expect(text?.startsWith(`${CLINIC_NAME}\n`)).toBe(true)
  expect(text).toContain('문의: 02-123-4567')
  if (hours) expect(text).toContain(`진료시간: ${CLINIC_HOURS}`)
}

beforeEach(() => {
  sb.reads = 0
  sb.upserts = []
  sb.saveFails = false
  sb.hold = null
  sb.revisit = { data: null, error: null }
  sb.revisitReads = 0
  sb.revisitGate = null
  sb.injections = { data: null, error: null }
  sb.injectionReads = 0
  sb.tables = []
  saved.calls = []
  vi.mocked(useClinicProfile).mockReset()
  vi.mocked(useClinicProfile).mockReturnValue(clinicView('loading'))
  vi.mocked(syncNow).mockReset()
  vi.mocked(listAppts).mockReset()
  vi.mocked(listAppts).mockResolvedValue([])
  vi.mocked(loadKakao).mockReset().mockResolvedValue(null)
  vi.mocked(listDayPeople).mockReset().mockResolvedValue({ appts: [], made: [] })
  vi.mocked(addOne).mockReset().mockResolvedValue({ made: 1, appt: 0, again: 0 })
})
afterEach(cleanup)

/** 리비짓 설정은 입구(PatientsEntry)가 한 번 읽어 넘긴다. 시험도 같은 훅으로 한 번 읽어 넘긴다(spec revisit-gcal AC-9001.2) */
function Screen(props: Omit<ComponentProps<typeof PatientsScreen>, 'revisitSettings' | 'gate'>) {
  const revisitSettings = useRevisitSettings()
  return <PatientsScreen {...props} gate="ready" revisitSettings={revisitSettings} />
}

const R1 = { from: '2026-07-06', to: '2026-08-05' }
const R2 = { from: '2026-08-06', to: '2026-09-05' }
const M1 = { from: '2026-10-01', to: '2026-10-31' }
const FOLLOWUP_VIEW = { read: R1, base: '2026-11-02', rows: [], undecided: [], phoneLoaded: true, marksLoaded: true }
const RECALL_VIEW = { rows: [], coverage: { records: 0, from: null, short: [], trimmed: 0 } }
const FU_LOADING = '비트에서 F/U 명단을 읽는 중이에요'
const RC_LOADING = '정기 주사 기록을 읽는 중이에요'

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

function setup(tool: PatientsTool, options: { helperVersion?: string; viewing?: { hospitalId: string; name: string }; share?: boolean } = {}) {
  const streams: { cmd: string; args: Record<string, unknown>; ok(id: string): void; fail(code: string): void }[] = []
  const stream = vi.fn(
    (cmd: string, args: Record<string, unknown>) =>
      new Promise((resolve, reject) => {
        streams.push({ cmd, args, ok: (id) => resolve({ id, count: 1 }), fail: (code) => reject(new BridgeError(code)) })
      }),
  )
  const posted: ({ type: string } & Record<string, unknown>)[] = []
  // 듣는 함수는 종류(message·error·messageerror)마다 따로다
  const listeners = new Map<string, Set<(event: Event) => void>>()
  const of = (type: string) => {
    let set = listeners.get(type)
    if (!set) listeners.set(type, (set = new Set()))
    return set
  }
  const worker: PatientsWorkerHandle = {
    postMessage: (message) => void posted.push(message as { type: string } & Record<string, unknown>),
    addEventListener: (type, listener) => void of(type).add(listener),
    removeEventListener: (type, listener) => void of(type).delete(listener),
  }
  const call = vi.fn(() => new Promise(() => {}))
  const bridge = { stream: stream as unknown as PatientsBridge['stream'], call: call as unknown as ScreenBridge['call'] }
  const onTool = vi.fn<(tool: PatientsTool) => void>()
  const screenOf = (now: PatientsTool) => (
    <ViewingProvider viewing={options.viewing ?? null}>
      <Screen tool={now} bridge={bridge} worker={worker} helperVersion={options.helperVersion} share={options.share} onTool={onTool} />
    </ViewingProvider>
  )
  const view = render(screenOf(tool))
  const fire = async (event: Event) => {
    act(() => {
      for (const listener of [...of(event.type)]) listener(event)
    })
    await flush()
    return event
  }
  const reply = (message: PatientsWorkerMessage) => fire(new MessageEvent('message', { data: message })).then(() => {})
  const emitError = () => fire(new Event('error', { cancelable: true }))
  const emitMessageError = () => fire(new MessageEvent('messageerror'))
  const answer = async (id: string) => {
    streams[streams.length - 1]!.ok(id)
    await flush()
  }
  const toViews = async (message: Omit<Extract<PatientsWorkerMessage, { type: 'views' }>, 'type'>) => {
    await answer('store-1')
    await reply({ type: 'stored', ok: true, recall: [] })
    await reply({ type: 'plan', followup: [], recall: [] })
    await reply({ type: 'views', ...message })
  }
  const show = (next: PatientsTool) => view.rerender(screenOf(next))
  const slot = (name: PatientsTool) => view.container.querySelector<HTMLElement>(`[data-tool-slot="${name}"]`)
  const storeLoads = () => stream.mock.calls.filter(([cmd]) => cmd === 'store.load').length
  return { ...view, onTool, stream, streams, posted, reply, emitError, emitMessageError, answer, toViews, show, slot, storeLoads }
}

describe('PatientsScreen: 컴퓨터끼리 연락 표시 맞추기 (account-share)', () => {
  const NOT_SHARED = '다른 컴퓨터와 연락 표시를 맞추지 못했어요. 이 컴퓨터에서 한 표시는 그대로 있어요.'
  it('AC-20901.7: 맞추지 못해도(가짜 서버에는 표가 없다) 명단은 그대로 보이고 안내 한 줄만 더 보인다. 맞추지 않는 화면에는 없다', async () => {
    vi.mocked(useClinicProfile).mockReturnValue(clinicView('ready'))
    const t = setup('followup', { share: true })
    expect(screen.queryByText(NOT_SHARED)).toBeNull()
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: null, counts: null, codes: { recall: 'E-STORE-FAILED' } })
    expect(screen.getByText(NOT_SHARED).closest('p')?.getAttribute('role')).toBe('status')
    expect(t.slot('followup')?.hidden).toBe(false)
    t.show('messages')
    expect(screen.queryByText(NOT_SHARED)).toBeNull()
    cleanup()
    const off = setup('followup')
    await off.toViews({ followup: FOLLOWUP_VIEW, recall: null, counts: null, codes: { recall: 'E-STORE-FAILED' } })
    expect(screen.queryByText(NOT_SHARED)).toBeNull()
    expect(off.posted.filter(({ type }) => type.startsWith('share-'))).toEqual([])
  })

  it('AC-20901.7: 도우미 저장을 읽지 못했으면 맞추기를 시작하지 않는다. 다시 불러와 읽히면 맞춘다', async () => {
    vi.mocked(useClinicProfile).mockReturnValue(clinicView('ready'))
    const t = setup('followup', { share: true })
    await t.answer('store-1')
    await t.reply({ type: 'stored', ok: false, code: 'E-STORE-BROKEN', recall: [] })
    await t.reply({ type: 'plan', followup: [], recall: [] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: null, counts: null, codes: { recall: 'E-STORE-BROKEN', store: 'E-STORE-BROKEN' } })
    expect(t.slot('followup')?.hidden).toBe(false)
    expect(screen.queryByText(NOT_SHARED)).toBeNull()
    await t.reply({ type: 'stored', ok: true, recall: [] })
    expect(await screen.findByText(NOT_SHARED)).toBeTruthy()
  })

  it('AC-20902.3: 병원 정보를 읽는 동안에는 맞추기를 시작하지 않는다(의사랑 병원도 잠깐 이 화면이다)', async () => {
    const t = setup('followup', { share: true })
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: null, counts: null, codes: { recall: 'E-STORE-FAILED' } })
    await flush()
    expect(screen.queryByText(NOT_SHARED)).toBeNull()
    vi.mocked(useClinicProfile).mockReturnValue(clinicView('ready'))
    t.show('followup')
    expect(await screen.findByText(NOT_SHARED)).toBeTruthy()
  })
})

describe('PatientsScreen: 불러오는 중', () => {
  it('AC-610.2: F/U 도구 — 도구 머리(목업 글자)와 읽는 중 글, plan 전에는 숫자가 없다', () => {
    const t = setup('followup')
    expect(screen.getByRole('heading', { level: 2, name: 'F/U 명단' })).toBeTruthy()
    expect(screen.getByText('다시 오시기로 한 날이 다가온 분이에요. 오시기 전날 문자로 알려 드려요.')).toBeTruthy()
    const status = screen.getByRole('status')
    expect(status.textContent).toContain(FU_LOADING)
    expect(status.textContent).not.toMatch(/\d+\/\d+/)
    expect(t.slot('followup')).toBeNull()
  })

  it('AC-2402.1: F/U 읽는 중 안내는 최근 30일을 말한다(120일·네 번 글자는 없다)', () => {
    setup('followup')
    const status = screen.getByRole('status')
    expect(status.textContent).toContain('최근 30일을 읽어요. 다 읽을 때까지 이 창을 열어 두세요.')
    expect(status.textContent).not.toContain('120일')
    expect(status.textContent).not.toContain('네 번')
  })

  it('AC-610.2: F/U 진행은 몇 번째를 읽는지 "n/전체"로 올라간다', async () => {
    const t = setup('followup')
    await t.answer('store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await t.reply({ type: 'plan', followup: [R1, R2], recall: [] })
    expect(screen.getByRole('status').textContent).toContain('1/2')
    await t.answer('f1')
    await t.reply({ type: 'piece', id: 'f1', ok: true })
    expect(screen.getByRole('status').textContent).toContain('2/2')
    await t.answer('f2')
    await t.reply({ type: 'piece', id: 'f2', ok: true })
    // 다 읽고 보기 모양을 기다리는 동안 전체를 넘지 않는다
    expect(screen.getByRole('status').textContent).toContain('2/2')
  })

  it('AC-610.2: 정기 주사 도구 — 도구 머리와 달 진행 "n/전체 달". 첫 읽기인지 모르므로 "처음"·"7개월" 글이 없다', async () => {
    const t = setup('recall')
    expect(screen.getByRole('heading', { level: 2, name: '정기 주사 문자 명단' })).toBeTruthy()
    await flush()
    expect(screen.getByText('연골주사 · 비타민D 주사처럼 때마다 맞는 주사의 다음 날짜가 다가온 분이에요.')).toBeTruthy()
    await t.answer('store-1')
    await t.reply({ type: 'stored', ok: true, recall: [M1] })
    await t.reply({ type: 'plan', followup: [R1], recall: [M1] })
    const status = screen.getByRole('status')
    expect(status.textContent).toContain(RC_LOADING)
    expect(status.textContent).toContain('1/1 달')
    expect(status.textContent).toContain('다 읽을 때까지 이 창을 열어 두세요.')
    expect(status.textContent).not.toMatch(/처음|7개월/)
  })

  it('AC-610.2: 문자 문구 도구는 명단을 읽는 동안에도 불러오는 중이 아니다. 도구 자리는 PatientsEntry가 둔다(그쪽 AC-613.5 시험)', () => {
    const t = setup('messages')
    expect(screen.queryByRole('status')).toBeNull()
    expect(t.slot('messages')).toBeNull()
    // 탭에 들어왔으니 명단은 뒤에서 읽어 둔다
    expect(t.storeLoads()).toBe(1)
  })
})

describe('PatientsScreen: 오류는 그 도구에만 (AC-604.3)', () => {
  it('AC-610.2: F/U가 실패하면 F/U 도구는 errors.ts 글·번호 + [다시 불러오기], 정기 주사 도구는 자기 자리', async () => {
    const t = setup('followup')
    await t.toViews({ followup: null, recall: RECALL_VIEW, counts: null, codes: { followup: 'E-BIT-READ-FAILED' } })
    const alert = screen.getByRole('alert')
    const info = errorInfo('E-BIT-READ-FAILED')
    expect(alert.textContent).toContain(info.what)
    expect(alert.textContent).toContain(info.fix)
    expect(alert.textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(screen.getByText('다른 도구는 그대로 쓸 수 있어요.')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: 'F/U 명단' })).toBeTruthy()

    t.show('recall')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull()
    expect(t.slot('recall')).not.toBeNull()

    t.show('messages')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(t.slot('messages')).toBeNull()
  })

  it('AC-610.2: 반대도 같다 — 정기 주사만 실패하면 F/U 도구는 자기 자리', async () => {
    const t = setup('recall')
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: null, counts: null, codes: { recall: 'E-BIT-READ-FAILED' } })
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    t.show('followup')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(t.slot('followup')).not.toBeNull()
  })

  it('AC-604.8: store.load가 실패하면 정기 주사 도구만 오류이고 F/U는 자기 자리다', async () => {
    const t = setup('recall')
    await t.toViews({ followup: { ...FOLLOWUP_VIEW, marksLoaded: false }, recall: null, counts: null, codes: { recall: 'E-STORE-BROKEN' } })
    const info = errorInfo('E-STORE-BROKEN')
    expect(screen.getByRole('alert').textContent).toContain(info.what)
    expect(screen.getByRole('alert').textContent).toContain(info.fix)
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-STORE-BROKEN')
    t.show('followup')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(t.slot('followup')).not.toBeNull()
  })

  it('AC-610.2: errors.ts에 없는 번호(도우미가 새로 준 번호)는 번호만 보이고 멈추지 않는다', async () => {
    const t = setup('followup')
    await t.toViews({ followup: null, recall: RECALL_VIEW, counts: null, codes: { followup: 'E-HELPER-NEW-CODE' } })
    expect(screen.getByRole('alert').textContent).toBe('오류 번호 E-HELPER-NEW-CODE')
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(t.slot('followup')).toBeNull()
  })

  it('AC-2102.1: E-PATIENTS-SOURCE의 이유 낱말이 오면 도구마다 자기 이유를 번호 줄에 붙인다', async () => {
    const t = setup('followup')
    await t.toViews({
      followup: null,
      recall: null,
      counts: null,
      codes: { followup: 'E-PATIENTS-SOURCE', recall: 'E-PATIENTS-SOURCE' },
      reasons: { followup: 'row-unreadable', recall: 'visit-conflict' },
    })
    const info = errorInfo('E-PATIENTS-SOURCE')
    expect(screen.getByRole('alert').textContent).toContain(info.what)
    expect(screen.getByText('오류 번호 E-PATIENTS-SOURCE (row-unreadable)')).toBeTruthy()
    expect(screen.queryByText(/visit-conflict/)).toBeNull()

    t.show('recall')
    expect(screen.getByText('오류 번호 E-PATIENTS-SOURCE (visit-conflict)')).toBeTruthy()
    expect(screen.queryByText(/row-unreadable/)).toBeNull()
  })

  it('AC-2102.2: 이유 칸에 정해 둔 낱말이 아닌 글이 오면 번호만 보이고 그 글은 화면 어디에도 없다', async () => {
    const t = setup('followup')
    await t.toViews({
      followup: null,
      recall: RECALL_VIEW,
      counts: null,
      codes: { followup: 'E-PATIENTS-SOURCE' },
      reasons: { followup: '가상환자01 010-0000-0101' } as unknown as ViewReasons,
    })
    const lines = [...screen.getByRole('alert').querySelectorAll('p')].map((p) => p.textContent)
    expect(lines[2]).toBe('오류 번호 E-PATIENTS-SOURCE')
    expect(document.body.textContent).not.toContain('가상환자01')
    expect(document.body.textContent).not.toContain('010-0000-0101')
  })

  it('AC-610.2: 저장 실패 번호(codes.store)만 왔으면 도구 오류가 아니다', async () => {
    const t = setup('recall')
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: { store: 'E-STORE-FAILED' } })
    expect(screen.queryByRole('alert')).toBeNull()
    expect(t.slot('recall')).not.toBeNull()
  })
})

describe('PatientsScreen: [다시 불러오기]·도구 바꾸기', () => {
  it('AC-604.8: [다시 불러오기]는 Worker에 reload를 먼저 보내고 다시 store.load를 부르며, 도구는 불러오는 중으로 돌아간다', async () => {
    const user = userEvent.setup()
    const t = setup('followup')
    await t.toViews({ followup: null, recall: RECALL_VIEW, counts: null, codes: { followup: 'E-BIT-READ-FAILED' } })
    t.posted.length = 0
    expect(t.storeLoads()).toBe(1)

    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(t.posted[0]).toEqual({ type: 'reload' })
    expect(t.storeLoads()).toBe(2)
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('status').textContent).toContain(FU_LOADING)
  })

  it('AC-604.8: 도구를 바꿔도·다시 그려도 store.load는 한 번이다. 오류가 있어도 저절로 다시 읽지 않는다', async () => {
    const t = setup('followup')
    t.show('recall')
    t.show('messages')
    t.show('followup')
    expect(t.storeLoads()).toBe(1)
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: null, counts: null, codes: { recall: 'E-STORE-BROKEN' } })
    t.show('recall')
    t.show('followup')
    t.show('recall')
    await flush()
    expect(t.storeLoads()).toBe(1)
    // 번호는 누를 때까지 그대로 남는다
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-STORE-BROKEN')
  })

})

describe('PatientsScreen: Worker 오류 (AC-610.6)', () => {
  const FAILED = errorInfo('E-ANALYZE-FAILED')
  const expectCard = () => {
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(FAILED.what)
    expect(alert.textContent).toContain('오류 번호 E-ANALYZE-FAILED')
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(screen.queryByRole('status')).toBeNull()
  }

  it('AC-610.6: 읽는 중에 error가 나면 F/U·정기 주사 두 도구 모두 E-ANALYZE-FAILED 카드와 [다시 불러오기]이고 읽는 중 글이 없다', async () => {
    const t = setup('followup')
    await t.answer('store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await t.reply({ type: 'plan', followup: [R1], recall: [M1] })
    expect(screen.getByRole('status').textContent).toContain(FU_LOADING)

    const event = await t.emitError()
    expectCard()
    expect(event.defaultPrevented).toBe(true)
    t.show('recall')
    expectCard()
    expect(screen.getByRole('heading', { level: 2, name: '정기 주사 문자 명단' })).toBeTruthy()
    t.show('messages')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(sb.upserts).toEqual([])
  })

  it('AC-610.6: 다 읽은 뒤에 error가 나도 명단 대신 두 도구 모두 카드이고 건수를 올리지 않는다', async () => {
    const t = setup('recall')
    // 건수 올리기가 끝나지 않게 잡아 두고, 오류 뒤에 새로 올리지 않는지 본다
    sb.hold = new Promise(() => {})
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: { followup_left: 1, injection_left: 2 }, codes: {} })
    expect(t.slot('recall')).not.toBeNull()
    const uploads = sb.upserts.length

    await t.emitError()
    expectCard()
    expect(t.slot('recall')).toBeNull()
    t.show('followup')
    expectCard()
    expect(t.slot('followup')).toBeNull()
    await flush()
    expect(sb.upserts).toHaveLength(uploads)
  })

  it('AC-610.6: messageerror도 같다', async () => {
    const t = setup('followup')
    await t.emitMessageError()
    expectCard()
    t.show('recall')
    expectCard()
  })

  it('AC-610.6: 오류를 낸 Worker로는 다시 읽지 않는다 — 카드의 [다시 불러오기]가 그 Worker에 reload·store.load를 보내지 않는다(새 Worker는 PatientsEntry 시험)', async () => {
    const user = userEvent.setup()
    const t = setup('followup')
    await t.emitError()
    t.posted.length = 0
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await flush()
    expect(t.posted).toEqual([])
    expect(t.storeLoads()).toBe(1)
    expectCard()
  })
})

describe('PatientsScreen: F/U 도구 자리 (AC-611)', () => {
  const NEXT = '2026-08-06'
  const KEY = `f|1|100|${NEXT}`
  const ROW: FollowupRow = {
    key: KEY,
    chart: '100',
    name: '시험가',
    phone: '010-0000-0001',
    lastVisit: '2026-07-20',
    next: NEXT,
    nextLabel: '8/6',
    plan: '예정',
    visitKind: 'F/U',
    site: '',
    tx: '',
    evidence: '2주 뒤 재진',
    contacted: false,
  }
  const VIEW: FollowupView = { ...FOLLOWUP_VIEW, base: R1.to, rows: [ROW] }
  const BOX = '시험가 연락함'
  const NO_COPY = { list: '', listWithDate: '' }

  const filters = (t: ReturnType<typeof setup>) => t.posted.filter((m) => m.type === 'filter' && m.tool === 'followup')
  const mainBox = () => within(screen.getAllByRole('table')[0]!).getByRole('checkbox', { name: BOX }) as HTMLInputElement
  const toRows = async (t: ReturnType<typeof setup>, view: FollowupView = VIEW) => {
    await t.toViews({ followup: view, recall: RECALL_VIEW, counts: null, codes: {} })
    await t.reply({ type: 'filtered', tool: 'followup', rows: view.rows, undecided: [], copy: NO_COPY })
  }

  it('AC-611.2: 불러오는 중에는 도구가 없고 읽는 중 글뿐이다(지어낸 줄 없음)', () => {
    const t = setup('followup')
    expect(screen.getByRole('status').textContent).toContain(FU_LOADING)
    expect(screen.queryByRole('table')).toBeNull()
    expect(filters(t)).toEqual([])
  })

  it('AC-611.2: 실패면 오류 카드 + [다시 불러오기]뿐이고 도구는 없다', async () => {
    const t = setup('followup')
    await t.toViews({ followup: null, recall: RECALL_VIEW, counts: null, codes: { followup: 'E-BIT-READ-FAILED' } })
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(filters(t)).toEqual([])
    expect(t.slot('followup')).toBeNull()
  })

  it('AC-611.1: 다 읽으면 자리에 도구가 들어가 처음 고르기를 Worker에 보내고, 답한 줄을 그린다. 도구 머리는 그대로다', async () => {
    const t = setup('followup')
    await t.toViews({ followup: VIEW, recall: RECALL_VIEW, counts: null, codes: {} })
    expect(filters(t)).toEqual([{ type: 'filter', tool: 'followup', filters: { kind: '', from: NEXT, to: NEXT, includeCond: false, includePast: false } }])
    expect(screen.getByRole('heading', { level: 2, name: 'F/U 명단' })).toBeTruthy()
    expect(screen.getByText('다시 오시기로 한 날이 다가온 분이에요. 오시기 전날 문자로 알려 드려요.')).toBeTruthy()
    await t.reply({ type: 'filtered', tool: 'followup', rows: [ROW], undecided: [], copy: NO_COPY })
    expect(mainBox().checked).toBe(false)
    expect(t.slot('followup')?.textContent).toContain('1명 · 아직 연락 안 한 분 1명')
  })

  it('AC-611.3: 눌러서 marked·views가 오면 Worker에 다시 물어 줄을 바꾼다(실제 훅 경로). 그래도 store.load는 한 번이다', async () => {
    const user = userEvent.setup()
    const t = setup('followup')
    await toRows(t)
    await user.click(mainBox())
    expect(t.posted.at(-1)).toEqual({ type: 'mark', key: KEY, on: true, today: R1.to })
    expect(mainBox().getAttribute('aria-busy')).toBe('true')

    await t.reply({ type: 'marked', key: KEY, ok: true, counts: { followup_left: 0, injection_left: 0 } })
    expect(mainBox().checked).toBe(true)
    const sent = filters(t).length
    const marked: FollowupView = { ...VIEW, rows: [{ ...ROW, contacted: true }] }
    await t.reply({ type: 'views', followup: marked, recall: RECALL_VIEW, counts: { followup_left: 0, injection_left: 0 }, codes: {} })
    expect(filters(t)).toHaveLength(sent + 1)
    await t.reply({ type: 'filtered', tool: 'followup', rows: marked.rows, undecided: [], copy: NO_COPY })
    expect(mainBox().checked).toBe(true)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-604.8: store.load가 실패하면 F/U는 연락 표시 없이 보이고 [연락함]이 막힌다. views.codes.recall의 번호를 보인다', async () => {
    const user = userEvent.setup()
    const t = setup('followup')
    const view: FollowupView = { ...VIEW, marksLoaded: false }
    await t.toViews({ followup: view, recall: null, counts: null, codes: { recall: 'E-STORE-BROKEN' } })
    await t.reply({ type: 'filtered', tool: 'followup', rows: view.rows, undecided: [], copy: NO_COPY })
    expect(mainBox().disabled).toBe(true)
    expect(screen.getByText('오류 번호 E-STORE-BROKEN')).toBeTruthy()
    await user.click(mainBox())
    expect(t.posted.filter((m) => m.type === 'mark')).toEqual([])
    expect(t.storeLoads()).toBe(1)

    // 누를 때만 다시 읽는다
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(t.storeLoads()).toBe(2)
    expect(screen.getByRole('status').textContent).toContain(FU_LOADING)
  })

  it('AC-611.1: 다른 도구로 갔다 돌아와도 고른 기간이 남고 그 사이 온 답을 놓치지 않는다. store.load는 한 번이다', async () => {
    const user = userEvent.setup()
    const t = setup('followup')
    await toRows(t)
    await user.click(screen.getByRole('button', { name: '이번 주' }))
    await t.reply({ type: 'filtered', tool: 'followup', rows: [ROW], undecided: [], copy: NO_COPY })
    await user.click(mainBox())

    t.show('recall')
    expect(screen.queryByRole('table')).toBeNull()
    expect(t.slot('recall')).not.toBeNull()
    await t.reply({ type: 'marked', key: KEY, ok: false, code: 'E-STORE-FAILED', counts: null })
    t.show('messages')
    expect(screen.queryByRole('table')).toBeNull()
    t.show('followup')
    expect(screen.getByRole('button', { name: '이번 주' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByText('오류 번호 E-STORE-FAILED').length).toBeGreaterThan(0)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-611.4: 문구는 F/U를 열 때 읽는다. 다른 도구에 있는 동안에는 읽지 않고, 돌아오면 다시 읽는다', async () => {
    const t = setup('recall')
    await t.toViews({ followup: VIEW, recall: null, counts: null, codes: { recall: 'E-BIT-READ-FAILED' } })
    await flush()
    expect(sb.reads).toBe(0)
    t.show('followup')
    await flush()
    expect(sb.reads).toBe(1)
    t.show('messages')
    await flush()
    t.show('followup')
    await flush()
    expect(sb.reads).toBe(2)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-611.1: 정기 주사 filtered 답은 이 도구와 상관없다', async () => {
    const t = setup('followup')
    await toRows(t)
    await t.reply({ type: 'filtered', tool: 'recall', rows: [], copy: { list: '', phones: '', missingPhones: 0 } })
    expect(mainBox()).toBeTruthy()
  })

  it('AC-604.8: [다시 불러오기] 뒤 다시 다 읽으면 도구를 새로 만들어 처음 고르기(내일)로 묻는다', async () => {
    const user = userEvent.setup()
    const t = setup('followup')
    const view: FollowupView = { ...VIEW, marksLoaded: false }
    await t.toViews({ followup: view, recall: null, counts: null, codes: { recall: 'E-STORE-BROKEN' } })
    await t.reply({ type: 'filtered', tool: 'followup', rows: view.rows, undecided: [], copy: NO_COPY })
    await user.click(screen.getByRole('button', { name: '이번 주' }))
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    t.posted.length = 0
    await t.toViews({ followup: VIEW, recall: RECALL_VIEW, counts: null, codes: {} })
    expect(filters(t)).toEqual([{ type: 'filter', tool: 'followup', filters: { kind: '', from: NEXT, to: NEXT, includeCond: false, includePast: false } }])
    expect(t.storeLoads()).toBe(2)
  })
})

describe('PatientsScreen: 정기 주사 도구 자리 (AC-612)', () => {
  const READ_DAY = R1.to // F/U 보기 모양의 읽은 날
  const IN_30 = '2026-09-04'
  const KEY = 'r|cartilage|100|2026-08-20'
  const ROW: RecallRow = {
    key: KEY,
    ruleId: 'cartilage',
    label: '연골주사',
    months: 6,
    chart: '100',
    name: '시험가',
    phone: '010-0000-0001',
    last: '2026-02-20',
    due: '2026-08-20',
    status: '15일 남음',
    evidence: '연골주사 3차 맞음',
    contacted: false,
  }
  const VIEW: RecallView = { rows: [ROW], coverage: { records: 3, from: '2026-02-01', short: [], trimmed: 0 } }
  const BOX = '시험가 고르기'
  const COPY = { list: '시험가', phones: '01000000001', missingPhones: 0 }
  const FIRST = { from: READ_DAY, to: IN_30, overdue: true }

  const filters = (t: ReturnType<typeof setup>) => t.posted.filter((m) => m.type === 'filter' && m.tool === 'recall')
  const mainBox = () => within(screen.getByRole('table')).getByRole('checkbox', { name: BOX }) as HTMLInputElement
  const sentChip = () => within(screen.getByRole('table')).queryByText(/^\d+월 \d+일 보냄$/)
  const toRows = async (t: ReturnType<typeof setup>, view: RecallView = VIEW) => {
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: view, counts: null, codes: {} })
    await t.reply({ type: 'filtered', tool: 'recall', rows: view.rows, copy: COPY })
  }

  it('AC-612.4: 불러오는 중에는 도구가 없고 읽는 중 글뿐이다(지어낸 줄 없음)', () => {
    const t = setup('recall')
    expect(screen.getByRole('status').textContent).toContain(RC_LOADING)
    expect(screen.queryByRole('table')).toBeNull()
    expect(filters(t)).toEqual([])
    expect(t.slot('recall')).toBeNull()
  })

  it('AC-612.2: 처음 읽기는 달 진행 "n/전체 달"로 올라간다', async () => {
    const t = setup('recall')
    const M2 = { from: '2026-11-01', to: '2026-11-30' }
    await t.answer('store-1')
    await t.reply({ type: 'stored', ok: true, recall: [M1, M2] })
    await t.reply({ type: 'plan', followup: [], recall: [M1, M2] })
    expect(screen.getByRole('status').textContent).toContain('1/2 달')
    await t.answer('r1')
    await t.reply({ type: 'piece', id: 'r1', ok: true })
    expect(screen.getByRole('status').textContent).toContain('2/2 달')
    await t.answer('r2')
    await t.reply({ type: 'piece', id: 'r2', ok: true })
    expect(screen.getByRole('status').textContent).toContain('2/2 달')
  })

  it('AC-612.4: 실패면 오류 카드 + [다시 불러오기]뿐이고 도구는 없다', async () => {
    const t = setup('recall')
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: null, counts: null, codes: { recall: 'E-BIT-READ-FAILED' } })
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(filters(t)).toEqual([])
    expect(t.slot('recall')).toBeNull()
  })

  it('AC-612.1: 다 읽으면 자리에 도구가 들어가 처음 고르기(읽은 날 ~ 30일 뒤, 지난 예정 켬)를 Worker에 보내고, 답한 줄을 그린다. 도구 머리는 그대로다', async () => {
    const t = setup('recall')
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: VIEW, counts: { followup_left: 1, injection_left: 2 }, codes: {} })
    expect(filters(t)).toEqual([{ type: 'filter', tool: 'recall', filters: FIRST }])
    expect(screen.getByRole('heading', { level: 2, name: '정기 주사 문자 명단' })).toBeTruthy()
    expect(screen.getByText('연골주사 · 비타민D 주사처럼 때마다 맞는 주사의 다음 날짜가 다가온 분이에요.')).toBeTruthy()
    // 답이 오기 전에는 지어낸 줄이 없다
    expect(screen.queryByRole('table')).toBeNull()

    await t.reply({ type: 'filtered', tool: 'recall', rows: [ROW], copy: COPY })
    expect(mainBox().checked).toBe(false)
    expect(t.container.textContent).toContain('1명 · 아직 안 보낸 분 1명')
    expect(t.slot('recall')?.textContent).toContain('이 PC에 쌓인 정기 주사 기록 3건')
  })

  it('AC-612.1: F/U가 실패해 읽은 날을 모르면 오늘(한국 날짜)부터다', async () => {
    vi.useFakeTimers({ toFake: ['Date'], now: new Date('2026-03-10T03:00:00+09:00') })
    try {
      const t = setup('recall')
      await t.toViews({ followup: null, recall: VIEW, counts: null, codes: { followup: 'E-BIT-READ-FAILED' } })
      expect(filters(t)).toEqual([{ type: 'filter', tool: 'recall', filters: { from: '2026-03-10', to: '2026-04-09', overdue: true } }])
    } finally {
      vi.useRealTimers()
    }
  })

  it('AC-612.3: 눌러서 marked·views가 오면 Worker에 다시 물어 줄을 바꾼다(실제 훅 경로). 그래도 store.load는 한 번이다', async () => {
    const user = userEvent.setup()
    const t = setup('recall')
    await toRows(t)
    await user.click(mainBox())
    await user.click(screen.getByRole('button', { name: '완료' }))
    expect(t.posted.at(-1)).toEqual({ type: 'recall-mark', keys: [KEY], on: true, today: expect.stringMatching(/^\d{4}-\d{2}-\d{2}$/) })

    await t.reply({ type: 'marked', key: KEY, ok: true, counts: { followup_left: 0, injection_left: 0 } })
    expect(sentChip()).toBeTruthy()
    const sent = filters(t).length
    const marked: RecallView = { ...VIEW, rows: [{ ...ROW, contacted: true, contactedOn: '2026-08-05' }] }
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: marked, counts: { followup_left: 0, injection_left: 0 }, codes: {} })
    expect(filters(t)).toHaveLength(sent + 1)
    await t.reply({ type: 'filtered', tool: 'recall', rows: marked.rows, copy: COPY })
    expect(sentChip()!.textContent).toBe('8월 5일 보냄')
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-612.4: 기록 저장 실패(codes.store)면 명단은 보이고 오류 줄이 나온다. 저절로 다시 읽지 않고, 누를 때만 다시 읽는다', async () => {
    const user = userEvent.setup()
    const t = setup('recall')
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: VIEW, counts: null, codes: { store: 'E-STORE-FAILED' } })
    await t.reply({ type: 'filtered', tool: 'recall', rows: [ROW], copy: COPY })
    expect(mainBox()).toBeTruthy()
    expect(screen.getByText('기록을 이 PC에 저장하지 못했어요. 명단은 그대로 볼 수 있어요.')).toBeTruthy()
    expect(screen.getByText('오류 번호 E-STORE-FAILED')).toBeTruthy()
    await flush()
    expect(t.storeLoads()).toBe(1)

    t.posted.length = 0
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(t.posted[0]).toEqual({ type: 'reload' })
    expect(t.storeLoads()).toBe(2)
    expect(screen.getByRole('status').textContent).toContain(RC_LOADING)
  })

  it('AC-612.1: 다른 도구로 갔다 돌아와도 고른 날짜가 남고 그 사이 온 답을 놓치지 않는다. store.load는 한 번이다', async () => {
    const user = userEvent.setup()
    const t = setup('recall')
    await toRows(t)
    fireEvent.change(screen.getByLabelText('끝 날짜'), { target: { value: '2026-10-31' } })
    await t.reply({ type: 'filtered', tool: 'recall', rows: [ROW], copy: COPY })
    await user.click(mainBox())
    await user.click(screen.getByRole('button', { name: '완료' }))

    t.show('followup')
    expect(t.slot('recall')?.hidden).toBe(true)
    await t.reply({ type: 'marked', key: KEY, ok: false, code: 'E-STORE-FAILED', counts: null })
    t.show('messages')
    expect(screen.queryByRole('table')).toBeNull()
    t.show('recall')
    expect(t.slot('recall')?.hidden).toBe(false)
    expect((screen.getByLabelText('끝 날짜') as HTMLInputElement).value).toBe('2026-10-31')
    expect(screen.getAllByText('오류 번호 E-STORE-FAILED').length).toBeGreaterThan(0)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-612.3: 문구는 정기 주사를 열 때 읽는다. 다른 도구에 있는 동안에는 읽지 않고, 돌아오면 다시 읽는다', async () => {
    const t = setup('messages')
    await t.toViews({ followup: null, recall: VIEW, counts: null, codes: { followup: 'E-BIT-READ-FAILED' } })
    await flush()
    expect(sb.reads).toBe(0)
    t.show('recall')
    await flush()
    expect(sb.reads).toBe(1)
    t.show('messages')
    await flush()
    t.show('recall')
    await flush()
    expect(sb.reads).toBe(2)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-612.1: F/U filtered 답은 이 도구와 상관없다', async () => {
    const t = setup('recall')
    await toRows(t)
    await t.reply({ type: 'filtered', tool: 'followup', rows: [], undecided: [], copy: { list: '', listWithDate: '' } })
    expect(mainBox()).toBeTruthy()
  })

  it('AC-612.1: 두 도구는 함께 살아 있어도 지금 도구만 보인다', async () => {
    const t = setup('recall')
    await toRows(t)
    expect(t.slot('recall')?.hidden).toBe(false)
    expect(t.slot('followup')?.hidden).toBe(true)
    t.show('followup')
    expect(t.slot('recall')?.hidden).toBe(true)
    expect(t.slot('followup')?.hidden).toBe(false)
    expect(screen.queryByRole('checkbox', { name: BOX })).toBeNull()
  })

  it('AC-604.8: [다시 불러오기] 뒤 다시 다 읽으면 도구를 새로 만들어 처음 고르기로 묻는다', async () => {
    const user = userEvent.setup()
    const t = setup('recall')
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: VIEW, counts: null, codes: { store: 'E-STORE-FAILED' } })
    await t.reply({ type: 'filtered', tool: 'recall', rows: [ROW], copy: COPY })
    fireEvent.change(screen.getByLabelText('끝 날짜'), { target: { value: '2026-10-31' } })
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    t.posted.length = 0
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: VIEW, counts: null, codes: {} })
    expect(filters(t)).toEqual([{ type: 'filter', tool: 'recall', filters: FIRST }])
    expect(t.storeLoads()).toBe(2)
  })
})

describe('PatientsScreen: 병원 정보를 도구에 넘긴다 (AC-6605.1)', () => {
  const copyIn = async (t: ReturnType<typeof setup>, tool: PatientsTool) => {
    fireEvent.click(within(t.slot(tool)!).getByRole('button', { name: '문구 복사' }))
    await flush()
  }

  it('AC-6605.1: 화면이 읽은 병원 정보로 F/U·정기 주사 [문구 복사] 글에 병원 이름·전화·진료시간을 넣는다(로고는 받지 않는다)', async () => {
    vi.mocked(useClinicProfile).mockReturnValue(clinicView('ready'))
    const writeText = clipboard()
    const t = setup('followup')
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} })
    await copyIn(t, 'followup')
    t.show('recall')
    await flush()
    await copyIn(t, 'recall')
    expect(writeText).toHaveBeenCalledTimes(2)
    expectClinicFilled(writeText.mock.calls[0]?.[0])
    expectClinicFilled(writeText.mock.calls[1]?.[0])
    expect(vi.mocked(useClinicProfile)).toHaveBeenCalled()
    for (const args of vi.mocked(useClinicProfile).mock.calls) expect(args).toEqual([])
  })

  it.each(['loading', 'failed'] as const)('AC-6605.1: 병원 정보가 %s이면 복사 글은 그대로다', async (state) => {
    vi.mocked(useClinicProfile).mockReturnValue(clinicView(state))
    const writeText = clipboard()
    const t = setup('followup')
    await t.toViews({ followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} })
    await copyIn(t, 'followup')
    expect(writeText.mock.lastCall?.[0]).toContain('[병원명 설정 필요]')
    expect(writeText.mock.lastCall?.[0]).toContain('문의: 전화번호 설정 필요')
  })
})

describe('PatientsScreen: 문자 문구 도구 (AC-613.5)', () => {
  it('AC-613.5: 이 화면은 문자 문구 도구를 그리지 않고 문구도 읽지 않는다(연결이 바뀌어도 도구가 다시 만들어지지 않게 PatientsEntry가 둔다)', async () => {
    const t = setup('messages')
    await flush()
    expect(screen.queryByRole('heading', { name: '문자 문구' })).toBeNull()
    expect(sb.reads).toBe(0)
    expect(t.storeLoads()).toBe(1)
  })
})

describe('PatientsScreen: 남은 건수 올리기 (AC-614)', () => {
  // 가짜 값이다. 올리는 몸통과 실패 줄에 나오면 안 된다
  const NAME = '가짜환자'
  const PHONE = '010-9999-8888'
  const CHART = '900123'
  const NEXT = '2026-08-06'
  const FU_ROW: FollowupRow = {
    key: `f|1|${CHART}|${NEXT}`,
    chart: CHART,
    name: NAME,
    phone: PHONE,
    lastVisit: '2026-07-20',
    next: NEXT,
    nextLabel: '8/6',
    plan: '예정',
    visitKind: 'F/U',
    site: '',
    tx: '',
    evidence: '2주 뒤 재진',
    contacted: false,
  }
  const RC_ROW: RecallRow = {
    key: `r|cartilage|${CHART}|2026-08-20`,
    ruleId: 'cartilage',
    label: '연골주사',
    months: 6,
    chart: CHART,
    name: NAME,
    phone: PHONE,
    last: '2026-02-20',
    due: '2026-08-20',
    status: '15일 남음',
    evidence: '연골주사 3차 맞음',
    contacted: false,
  }
  const FU: FollowupView = { ...FOLLOWUP_VIEW, base: R1.to, rows: [FU_ROW] }
  const RC: RecallView = { rows: [RC_ROW], coverage: { records: 3, from: '2026-02-01', short: [], trimmed: 0 } }
  const A: ContactCount = { followup_left: 1, injection_left: 2 }
  const B: ContactCount = { followup_left: 0, injection_left: 2 }
  const C: ContactCount = { followup_left: 0, injection_left: 1 }
  const KEY = FU_ROW.key
  const FAILED_TEXT = '휴대폰에서 볼 남은 건수를 올리지 못했어요. 명단은 그대로 쓸 수 있어요.'
  const RETRY = '다시 올리기'

  const bodies = () => sb.upserts.map((upsert) => upsert.body)
  const both = (t: ReturnType<typeof setup>, counts: ContactCount | null) => t.toViews({ followup: FU, recall: RC, counts, codes: {} })
  const reloads = (t: ReturnType<typeof setup>) => t.posted.filter((m) => m.type === 'reload')
  const retryButton = () => screen.queryByRole('button', { name: RETRY })
  // 불러오기를 다시 시작한다(읽기는 usePatientsWorker 한 곳)
  const reload = async (t: ReturnType<typeof setup>) => {
    await t.reply({ type: 'views', followup: null, recall: RC, counts: null, codes: { followup: 'E-BIT-READ-FAILED' } })
    await userEvent.setup().click(screen.getByRole('button', { name: '다시 불러오기' }))
  }
  // 응답을 잡아 둔다. 돌려주는 함수를 부르면 답이 온다
  const holdReplies = () => {
    let release = () => {}
    sb.hold = new Promise((resolve) => {
      release = resolve
    })
    return async () => {
      release()
      sb.hold = null
      await flush()
      await flush()
    }
  }

  it('AC-614.1: 다 읽기 전에는 올리지 않는다', async () => {
    const t = setup('followup')
    await t.answer('store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await flush()
    expect(sb.upserts).toEqual([])
  })

  it.each([
    ['F/U만 있고 정기 주사 실패', { followup: FU, recall: null, codes: { recall: 'E-BIT-READ-FAILED' } }],
    ['정기 주사만 있고 F/U 실패', { followup: null, recall: RC, codes: { followup: 'E-BIT-READ-FAILED' } }],
    ['연락 표시를 못 불러옴', { followup: { ...FU, marksLoaded: false }, recall: null, codes: { recall: 'E-STORE-BROKEN' } }],
  ])('AC-614.1: %s이면 Worker 건수가 null이라 올리지 않는다', async (_name, message) => {
    const t = setup('followup')
    await t.toViews({ ...message, counts: null })
    await flush()
    expect(sb.upserts).toEqual([])
  })

  it('AC-614.1: 두 명단이 다 있어도 Worker 건수가 null이면 올리지 않는다', async () => {
    const t = setup('followup')
    await both(t, null)
    await flush()
    expect(sb.upserts).toEqual([])
  })

  it.each([
    ['F/U만', { followup: FU, recall: null, codes: { recall: 'E-BIT-READ-FAILED' } }],
    ['정기 주사만', { followup: null, recall: RC, codes: { followup: 'E-BIT-READ-FAILED' } }],
  ])('AC-614.1: 보기 모양이 %s 있으면 건수가 와도 올리지 않는다(한쪽을 0으로 덮지 않는다)', async (_name, message) => {
    const t = setup('followup')
    await t.toViews({ ...message, counts: A })
    await flush()
    expect(sb.upserts).toEqual([])
  })

  it('AC-614.1: 둘 다 오면 그 건수를 한 번 올린다. store.load·reload를 더 부르지 않는다', async () => {
    const t = setup('followup')
    await both(t, A)
    await flush()
    expect(sb.upserts).toEqual([{ table: 'contact_counts', body: A, options: { onConflict: 'hospital_id' } }])
    expect(t.storeLoads()).toBe(1)
    expect(reloads(t)).toEqual([])
  })

  it('AC-614.1: 기록 저장만 실패(codes.store)면 두 명단과 연락 표시가 있으니 올린다', async () => {
    const t = setup('followup')
    await t.toViews({ followup: FU, recall: RC, counts: A, codes: { store: 'E-STORE-FAILED' } })
    await flush()
    expect(bodies()).toEqual([A])
  })

  it('AC-614.1: [다시 불러오기] 동안은 보내지 않고, 같은 값으로 돌아오면 다시 보내지 않는다', async () => {
    const t = setup('followup')
    await both(t, A)
    await reload(t)
    await flush()
    expect(sb.upserts).toHaveLength(1)
    await both(t, { ...A })
    await flush()
    expect(sb.upserts).toHaveLength(1)
  })

  it('AC-614.1: 다시 읽기가 실패해 건수가 null이면 보내지 않고, 다음에 값이 바뀌면 그 값만 보낸다', async () => {
    const t = setup('followup')
    await both(t, A)
    await reload(t)
    await t.toViews({ followup: FU, recall: null, counts: null, codes: { recall: 'E-BIT-READ-FAILED' } })
    await flush()
    expect(sb.upserts).toHaveLength(1)
    await reload(t)
    await both(t, B)
    expect(bodies()).toEqual([A, B])
  })

  it('AC-614.2: 연락 표시로 건수가 바뀌면 marked로 다시 올리고, 같은 값의 views가 뒤따라도 더 보내지 않는다', async () => {
    const t = setup('followup')
    await both(t, A)
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: B })
    expect(bodies()).toEqual([A, B])
    await t.reply({ type: 'views', followup: FU, recall: RC, counts: { ...B }, codes: {} })
    await flush()
    expect(bodies()).toEqual([A, B])
  })

  it('AC-614.2: 건수가 그대로인 marked는 보내지 않는다', async () => {
    const t = setup('followup')
    await both(t, A)
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: { ...A } })
    await flush()
    expect(sb.upserts).toHaveLength(1)
  })

  it('AC-614.2: marked가 건수 null을 줘도 보내지 않고 올린 기록을 잃지 않는다', async () => {
    const t = setup('followup')
    await both(t, A)
    await t.reply({ type: 'marked', key: KEY, ok: false, code: 'E-STORE-FAILED', counts: null })
    await flush()
    expect(sb.upserts).toHaveLength(1)
    await t.reply({ type: 'marked', key: KEY, ok: false, code: 'E-STORE-FAILED', counts: { ...A } })
    await flush()
    expect(sb.upserts).toHaveLength(1)
  })

  it('AC-614.2: 다시 읽은 새 views가 옛 marked 값을 이긴다. 읽는 동안 늦게 온 marked는 보내지 않는다', async () => {
    const t = setup('followup')
    await both(t, A)
    await reload(t)
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: B })
    await flush()
    expect(bodies()).toEqual([A])
    await both(t, C)
    await flush()
    expect(bodies()).toEqual([A, C])
  })

  it('AC-614.2: 읽는 동안 늦게 온 marked 값은 새 views 건수가 null이면 사라진다', async () => {
    const t = setup('followup')
    await both(t, A)
    await reload(t)
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: B })
    await t.toViews({ followup: FU, recall: RC, counts: null, codes: {} })
    await flush()
    expect(bodies()).toEqual([A])
  })

  it('AC-614.2: 읽는 동안 온 옛 흐름의 views 건수는 보내지 않는다', async () => {
    const t = setup('followup')
    await both(t, A)
    await reload(t)
    await t.reply({ type: 'views', followup: FU, recall: RC, counts: B, codes: {} })
    await flush()
    expect(bodies()).toEqual([A])
  })

  it('AC-614.2: 다 읽은 뒤에 온 marked는 그 뒤의 값으로 올린다(다시 읽은 값을 지우지 않는다)', async () => {
    const t = setup('followup')
    await both(t, A)
    await reload(t)
    await both(t, C)
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: B })
    expect(bodies()).toEqual([A, C, B])
  })

  it('AC-614.2: 요청이 나가 있는 사이 연락 표시가 바뀌면 답 뒤에 마지막 값만 보낸다', async () => {
    const t = setup('followup')
    const answer = holdReplies()
    await both(t, A)
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: B })
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: C })
    expect(bodies()).toEqual([A])
    await answer()
    expect(bodies()).toEqual([A, C])
    expect(retryButton()).toBeNull()
  })

  it('AC-614.3: 몸통은 정확히 정수 두 칸이고 이름·전화·차트번호·날짜 글자가 없다', async () => {
    const t = setup('followup')
    await both(t, A)
    await t.reply({ type: 'filtered', tool: 'followup', rows: [FU_ROW], undecided: [], copy: { list: `${NAME}\t${PHONE}`, listWithDate: `${NAME}\t${PHONE}\t${NEXT}` } })
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: B })
    expect(sb.upserts).toHaveLength(2)
    for (const { body } of sb.upserts) {
      expect(Object.keys(body as object).sort()).toEqual(['followup_left', 'injection_left'])
      for (const value of Object.values(body as object)) expect(Number.isInteger(value)).toBe(true)
      const text = JSON.stringify(body)
      for (const secret of [NAME, PHONE, CHART, NEXT, '2026']) expect(text).not.toContain(secret)
    }
  })

  it('AC-614.3: Worker 건수에 다른 칸이 끼어 있으면 보내지 않고, 실패 줄에도 그 값이 없다', async () => {
    const t = setup('followup')
    await both(t, { ...A, name: NAME, phone: PHONE } as ContactCount)
    await flush()
    expect(sb.upserts).toEqual([])
    expect(screen.getByRole('alert').textContent).toBe(`${FAILED_TEXT}오류 번호 E-PATIENTS-COUNTS-SAVE${RETRY}`)
  })

  it('AC-614.4: 실패해도 명단은 그대로고, 도구 자리 위에 목업의 작은 줄과 [다시 올리기]가 나온다. 환자 값은 없고 다시 읽지 않는다', async () => {
    sb.saveFails = true
    const t = setup('followup')
    await both(t, A)
    await t.reply({ type: 'filtered', tool: 'followup', rows: [FU_ROW], undecided: [], copy: { list: '', listWithDate: '' } })
    const line = screen.getByRole('alert')
    expect(line.textContent).toBe(`${FAILED_TEXT}오류 번호 E-PATIENTS-COUNTS-SAVE${RETRY}`)
    for (const secret of [NAME, PHONE, CHART, 'secret detail']) expect(line.textContent).not.toContain(secret)
    // 명단은 그대로
    expect(within(screen.getAllByRole('table')[0]!).getByRole('checkbox', { name: `${NAME} 연락함` })).toBeTruthy()
    // 줄은 도구 몸통 위에 있다(목업 page: 도구 줄 → 줄 → 몸통)
    expect(line.compareDocumentPosition(t.slot('followup')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(t.slot('followup')!.contains(line)).toBe(false)
    expect(t.storeLoads()).toBe(1)
    expect(reloads(t)).toEqual([])
  })

  it('AC-11301.5: 카톡알림 도구에서는 건수 올리기 실패 줄도 보이지 않고, 명단으로 돌아오면 그대로 있다', async () => {
    sb.saveFails = true
    const t = setup('followup')
    await both(t, A)
    t.show('kakao')
    expect(screen.queryByRole('alert')).toBeNull()
    t.show('recall')
    expect(screen.getByRole('alert').textContent).toContain('E-PATIENTS-COUNTS-SAVE')
    expect(sb.upserts).toHaveLength(1)
  })

  it('AC-614.4: [다시 올리기]는 지금 값을 다시 보내고, 저장되면 줄이 없어진다. store.load·reload를 부르지 않는다', async () => {
    const user = userEvent.setup()
    sb.saveFails = true
    const t = setup('followup')
    await both(t, A)
    sb.saveFails = false
    await user.click(retryButton()!)
    await flush()
    expect(bodies()).toEqual([A, A])
    expect(screen.queryByRole('alert')).toBeNull()
    expect(t.storeLoads()).toBe(1)
    expect(reloads(t)).toEqual([])
  })

  it('AC-614.4: [다시 올리기]를 두 번 눌러도 한 번 보낸다', async () => {
    const user = userEvent.setup()
    sb.saveFails = true
    const t = setup('followup')
    await both(t, A)
    sb.saveFails = false
    const answer = holdReplies()
    await user.dblClick(retryButton()!)
    await flush()
    expect(sb.upserts).toHaveLength(2)
    await answer()
    expect(sb.upserts).toHaveLength(2)
    expect(retryButton()).toBeNull()
  })

  it('AC-614.4: 저절로 다시 보내지 않는다. 다시 그려도·도구를 바꿔도·같은 값이 다시 와도 그대로다', async () => {
    sb.saveFails = true
    const t = setup('followup')
    await both(t, A)
    t.show('recall')
    t.show('messages')
    t.show('followup')
    await t.reply({ type: 'views', followup: FU, recall: RC, counts: { ...A }, codes: {} })
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: { ...A } })
    await flush()
    expect(sb.upserts).toHaveLength(1)
    expect(retryButton()).not.toBeNull()
  })

  it('AC-614.4: 줄은 세 도구 모두에서 보인다(목업: 문자 문구 포함)', async () => {
    sb.saveFails = true
    const t = setup('followup')
    await both(t, A)
    for (const tool of ['recall', 'messages', 'followup'] as const) {
      t.show(tool)
      expect(screen.getByRole('alert').textContent).toContain(FAILED_TEXT)
    }
  })

  it('AC-614.4: 바뀐 값이 저장되면 줄이 없어진다. 저장되기 전에는 남는다', async () => {
    sb.saveFails = true
    const t = setup('followup')
    await both(t, A)
    sb.saveFails = false
    const answer = holdReplies()
    await t.reply({ type: 'marked', key: KEY, ok: true, counts: B })
    expect(bodies()).toEqual([A, B])
    expect(retryButton()).not.toBeNull()
    await answer()
    expect(retryButton()).toBeNull()
  })

  it('AC-614.4: 불러오는 동안에는 줄이 없고, 같은 값으로 돌아오면 보내지 않은 채 줄이 다시 나온다. 누르면 그때 보낸다', async () => {
    const user = userEvent.setup()
    sb.saveFails = true
    const t = setup('followup')
    await both(t, A)
    await reload(t)
    expect(retryButton()).toBeNull()
    await t.answer('store-2')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await t.reply({ type: 'plan', followup: [], recall: [] })
    expect(retryButton()).toBeNull()
    await t.reply({ type: 'views', followup: FU, recall: RC, counts: { ...A }, codes: {} })
    expect(sb.upserts).toHaveLength(1)
    sb.saveFails = false
    await user.click(retryButton()!)
    await flush()
    expect(bodies()).toEqual([A, A])
    expect(retryButton()).toBeNull()
  })

  it('AC-614.4: 다시 읽기가 실패해 보낼 값이 없으면 누를 수 없는 줄을 보이지 않는다', async () => {
    sb.saveFails = true
    const t = setup('followup')
    await both(t, A)
    await reload(t)
    await t.toViews({ followup: FU, recall: null, counts: null, codes: { recall: 'E-BIT-READ-FAILED' } })
    expect(retryButton()).toBeNull()
    expect(sb.upserts).toHaveLength(1)
  })
})

describe('PatientsScreen: 비트 명단 두 도구 (AC-2802)', () => {
  // 오늘은 2026-11-06(금) 한국 오후 6:20(시안과 같은 날)
  const NOW = Date.UTC(2026, 10, 6, 9, 20)
  const TODAY = '2026-11-06'
  const RSV_LOADING = '비트에서 예약 명단을 읽는 중이에요'
  const LAPSED_LOADING = '비트에서 오래 안 오신 분을 찾는 중이에요'
  const KEEP_OPEN = '다 읽을 때까지 이 창을 열어 두세요.'
  const RSV_DESC = '비트 예약 대기에 올라간 분이에요. 오시기 전날 문자로 알려 드려요.'
  const LAPSED_DESC = '두 번 이상 오셨는데 한동안 안 오신 분이에요. 전화나 문자로 안부를 여쭤 보세요.'
  const DATA = readReservations({ v: 1, kind: 'reservation', from: '2026-10-07', to: '2026-11-20', today: TODAY, rows: [['C-1', '김가상', '010-0000-1200', '202611070900', 'WR', null, 0, null]] })

  const targets = (t: ReturnType<typeof setup>, kind: string) => t.streams.filter((s) => s.cmd === 'contact.targets' && s.args.kind === kind)
  const lists = (t: ReturnType<typeof setup>) => t.posted.filter((m) => m.type === 'list')
  const rsvFilters = (t: ReturnType<typeof setup>) => t.posted.flatMap((m) => (m.type === 'filter' && m.tool === 'reservations' ? [m.filters as ReservationFilters] : []))
  const statusLines = () => [...screen.getByRole('status').querySelectorAll('p')].map((p) => p.textContent)
  const listView = (t: ReturnType<typeof setup>, readAt = NOW) =>
    t.reply({ type: 'list-view', tool: 'reservations', ok: true, readAt, total: DATA.rows.length, ...reservationsHead(DATA, TODAY) })
  const filtered = (t: ReturnType<typeof setup>, marks: Record<string, string> | null = {}) =>
    t.reply({ type: 'filtered', tool: 'reservations', ...reservationsListView(DATA, TODAY, rsvFilters(t).at(-1)!, marks) })
  const toTool = async (t: ReturnType<typeof setup>) => {
    targets(t, 'reservation').at(-1)!.ok('s1')
    await flush()
    await listView(t)
    await filtered(t)
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  it('AC-2802.2·AC-2802.3: 들어올 때는 새 도구를 읽지 않는다. 예약 문자 명단을 처음 열면 F/U 읽기를 기다리지 않고 그 도구만 읽고, 머리 아래 읽는 중 글이다', () => {
    const t = setup('followup', { helperVersion: LIST_HELPER })
    expect(t.stream.mock.calls.map(([cmd]) => cmd)).toEqual(['store.load'])
    t.show('reservations')
    expect(targets(t, 'reservation').map((s) => s.args)).toEqual([{ kind: 'reservation', from: '2026-10-07', to: '2026-11-20' }])
    expect(targets(t, 'lapsed')).toEqual([])
    expect(screen.getByRole('heading', { level: 2, name: '예약 문자 명단' })).toBeTruthy()
    expect(screen.getByText(RSV_DESC)).toBeTruthy()
    expect(statusLines()).toEqual([RSV_LOADING, KEEP_OPEN])
    expect(screen.queryByText(FU_LOADING)).toBeNull()
  })

  it('AC-6605.1: 예약 문자 명단 [문구 복사] 글에도 화면이 읽은 병원 이름·전화를 넣는다', async () => {
    vi.mocked(useClinicProfile).mockReturnValue(clinicView('ready'))
    const writeText = clipboard()
    const t = setup('reservations', { helperVersion: LIST_HELPER })
    await toTool(t)
    await flush()
    fireEvent.click(within(t.slot('reservations')!).getByRole('button', { name: '문구 복사' }))
    await flush()
    expect(writeText).toHaveBeenCalledTimes(1)
    // 기본 예약 안내 문구에는 진료시간 자리가 없다
    expectClinicFilled(writeText.mock.lastCall?.[0], false)
  })

  it('AC-2802.3: 장기 미방문 명단 — 24달 전 다음 날 ~ 1달 전을 읽고, 읽는 중 글이다', () => {
    const t = setup('lapsed', { helperVersion: LIST_HELPER })
    expect(targets(t, 'lapsed').map((s) => s.args)).toEqual([{ kind: 'lapsed', from: '2024-11-07', to: '2026-10-06' }])
    expect(screen.getByRole('heading', { level: 2, name: '장기 미방문 명단' })).toBeTruthy()
    expect(screen.getByText(LAPSED_DESC)).toBeTruthy()
    expect(statusLines()).toEqual([LAPSED_LOADING, KEEP_OPEN])
  })

  it('AC-2802.2: 다른 도구로 갔다 와도 다시 읽지 않는다. F/U 도구는 자기 읽는 중 글이다', async () => {
    const t = setup('reservations', { helperVersion: LIST_HELPER })
    t.show('followup')
    expect(screen.getByRole('status').textContent).toContain(FU_LOADING)
    t.show('reservations')
    await toTool(t)
    t.show('lapsed')
    t.show('reservations')
    expect(targets(t, 'reservation')).toHaveLength(1)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-2802.4: 다 읽으면 도구가 들어가 처음 고른 날을 묻고, 머리 오른쪽에 N명 · …에 읽음 + [다시 불러오기]. 누르면 그 도구만 다시 읽고 고른 날짜는 그대로다', async () => {
    const user = userEvent.setup()
    const t = setup('reservations', { helperVersion: LIST_HELPER })
    targets(t, 'reservation')[0]!.ok('s1')
    await flush()
    expect(lists(t)).toEqual([{ type: 'list', tool: 'reservations', today: TODAY, id: 's1' }])
    expect(t.slot('reservations')).toBeNull()
    await listView(t)
    expect(rsvFilters(t)).toEqual([{ day: '2026-11-07', withDate: true, unsentOnly: true, missedDays: 7, notYetOnly: true }])
    await filtered(t)
    const slot = within(t.slot('reservations')!)
    expect(t.slot('reservations')!.textContent).toContain('1명 · 아직 안 보낸 분 1명 · 11월 6일 오후 6:20에 읽음')

    await user.click(slot.getByRole('button', { name: '모레 · 0명' }))
    await filtered(t)
    t.posted.length = 0
    await user.click(slot.getByRole('button', { name: '다시 불러오기' }))
    expect(statusLines()).toEqual([RSV_LOADING, KEEP_OPEN])
    expect(targets(t, 'reservation')).toHaveLength(2)
    // F/U 읽기는 건드리지 않는다
    expect(t.posted).toEqual([])
    expect(t.storeLoads()).toBe(1)

    targets(t, 'reservation')[1]!.ok('s2')
    await flush()
    expect(lists(t)).toEqual([{ type: 'list', tool: 'reservations', today: TODAY, id: 's2' }])
    await listView(t, NOW + 60_000)
    expect(rsvFilters(t).at(-1)).toMatchObject({ day: '2026-11-08' })
    await filtered(t)
    expect(slot.getByRole('button', { name: '모레 · 0명' }).getAttribute('aria-pressed')).toBe('true')
    expect(t.slot('reservations')!.textContent).toContain('11월 6일 오후 6:21에 읽음')
  })

  it.each<[PatientsTool, string]>([
    ['reservations', '예약 문자 명단'],
    ['lapsed', '장기 미방문 명단'],
  ])('AC-2802.5: 도우미 버전이 낮으면 %s는 읽지 않고 업데이트 안내 + [비트 PC 연결]이다', (tool, title) => {
    const t = setup(tool, { helperVersion: '0.0.1' })
    expect(screen.getByRole('heading', { level: 2, name: title })).toBeTruthy()
    expect(screen.getByText('도우미를 업데이트하면 보여요')).toBeTruthy()
    expect(screen.getByText('새 도우미가 비트 예약과 오래 안 오신 분을 읽어 와요. 비트 PC 연결 화면에서 업데이트할 수 있어요.')).toBeTruthy()
    expect(screen.getByRole('link', { name: '비트 PC 연결' }).getAttribute('href')).toBe('/claim/setup')
    expect(screen.queryByRole('status')).toBeNull()
    expect(t.stream.mock.calls.map(([cmd]) => cmd)).toEqual(['store.load'])
  })

  it('AC-2802.6: 읽기가 실패하면 F/U 오류처럼 오류 카드(errors.ts 글·번호) + [다시 불러오기]이고 다른 도구는 그대로 쓸 수 있다', async () => {
    const user = userEvent.setup()
    const t = setup('reservations', { helperVersion: LIST_HELPER })
    await t.reply({ type: 'list-view', tool: 'reservations', ok: false, code: 'E-BIT-READ-FAILED' })
    const info = errorInfo('E-BIT-READ-FAILED')
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(info.what)
    expect(alert.textContent).toContain(info.fix)
    expect(alert.textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    expect(screen.getByText('다른 도구는 그대로 쓸 수 있어요.')).toBeTruthy()
    expect(screen.getByRole('heading', { level: 2, name: '예약 문자 명단' })).toBeTruthy()

    t.show('followup')
    expect(screen.queryByRole('alert')).toBeNull()
    expect(screen.getByRole('status').textContent).toContain(FU_LOADING)
    t.show('reservations')
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(targets(t, 'reservation')).toHaveLength(2)
    expect(screen.getByRole('status').textContent).toContain(RSV_LOADING)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-2802.6: errors.ts에 없는 번호는 번호만 보인다', async () => {
    const t = setup('lapsed', { helperVersion: LIST_HELPER })
    await t.reply({ type: 'list-view', tool: 'lapsed', ok: false, code: 'E-HELPER-NEW-CODE' })
    expect(screen.getByRole('alert').textContent).toBe('오류 번호 E-HELPER-NEW-CODE')
  })

  it('AC-2802.6: Worker가 error를 내면 연 새 도구도 E-ANALYZE-FAILED 카드다', async () => {
    const t = setup('reservations', { helperVersion: LIST_HELPER })
    await t.emitError()
    expect(screen.getByRole('alert').textContent).toContain('오류 번호 E-ANALYZE-FAILED')
    expect(screen.queryByText(RSV_LOADING)).toBeNull()
  })

  it('AC-2803.8: store.load가 실패하면(stored 번호) 예약 도구의 보냄이 막히고 그 번호의 안내 줄이다', async () => {
    const t = setup('reservations', { helperVersion: LIST_HELPER })
    t.streams.find((s) => s.cmd === 'store.load')!.ok('store-1')
    await flush()
    await t.reply({ type: 'stored', ok: false, code: 'E-STORE-BROKEN', recall: [] })
    targets(t, 'reservation')[0]!.ok('s1')
    await flush()
    await listView(t)
    await filtered(t, null)
    const slot = within(t.slot('reservations')!)
    expect((slot.getAllByRole('checkbox', { name: '김가상 보냄' })[0] as HTMLInputElement).disabled).toBe(true)
    expect(slot.getByText('오류 번호 E-STORE-BROKEN')).toBeTruthy()
    expect(slot.getByText(/^보냄 표시를 불러오지 못해 \[보냄\]을 쓸 수 없어요\./)).toBeTruthy()
  })

  it('AC-2802.7: 새 도구 화면에 차트번호 글자가 없다', async () => {
    const t = setup('reservations', { helperVersion: LIST_HELPER })
    await toTool(t)
    expect(t.container.innerHTML).not.toMatch(/C-1\b/)
  })
})

describe('PatientsScreen: 리비짓 설정·휴진 정보·엑셀 (spec patients-excel TASK-7)', () => {
  // 읽은 날 = R1.to = 2026-08-05(수). 리비짓 칸의 넣을 날짜는 내일 08-06(목) 하루다. 이름·전화·차트번호는 지어낸 값이다
  const NEXT = '2026-08-06'
  const OFF = '쉬는 날이에요 8월 6일 (목)은 병원 쉬는 날이에요. 리비짓이 그날 카톡을 보내요. 날짜를 확인해 주세요.'
  const FU_ROW: FollowupRow = {
    key: `f|1|C-7788|${NEXT}`,
    chart: 'C-7788',
    name: '가나다',
    phone: '010-0000-7788',
    lastVisit: '2026-07-20',
    next: NEXT,
    nextLabel: '8/6',
    plan: '예정',
    visitKind: 'F/U',
    site: '',
    tx: '',
    evidence: '내일 재진',
    contacted: false,
  }
  const RC_ROW: RecallRow = {
    key: 'r|cartilage|C-8899|2026-08-12',
    ruleId: 'cartilage',
    label: '연골주사',
    months: 6,
    chart: 'C-8899',
    name: '라마바',
    phone: '010-0000-8899',
    last: '2026-02-12',
    due: '2026-08-12',
    status: '7일 남음',
    evidence: '연골주사 2차',
    contacted: false,
  }
  const FU: FollowupView = { ...FOLLOWUP_VIEW, rows: [FU_ROW] }
  const RC: RecallView = { rows: [RC_ROW], coverage: { records: 1, from: '2026-02-01', short: [], trimmed: 0 } }
  const ON = { data: { enabled: true, defaults: { v: 1 } }, error: null }

  const inSlot = (t: ReturnType<typeof setup>, tool: PatientsTool) => within(t.slot(tool)!)
  const revisitIn = (t: ReturnType<typeof setup>, tool: PatientsTool) => inSlot(t, tool).queryByRole('button', { name: '리비짓 캘린더용 엑셀' })
  const toBoth = async (t: ReturnType<typeof setup>, counts: ContactCount | null = null) => {
    await t.toViews({ followup: FU, recall: RC, counts, codes: {} })
    await t.reply({ type: 'filtered', tool: 'followup', rows: FU.rows, undecided: [], copy: { list: '가나다', listWithDate: '가나다' } })
    await t.reply({ type: 'filtered', tool: 'recall', rows: RC.rows, copy: { list: '라마바', phones: '01000008899', missingPhones: 0 } })
  }

  it('AC-9603.1 리비짓 설정 줄이 없으면 F/U·정기 주사 모두 [엑셀로 받기]만 있고 [리비짓 캘린더용 엑셀]·칸이 없다', async () => {
    const t = setup('followup')
    await toBoth(t)
    expect(inSlot(t, 'followup').getByRole('button', { name: '엑셀로 받기' })).toBeTruthy()
    expect(revisitIn(t, 'followup')).toBeNull()
    t.show('recall')
    expect(inSlot(t, 'recall').getByRole('button', { name: '엑셀로 받기' })).toBeTruthy()
    expect(revisitIn(t, 'recall')).toBeNull()
    expect(t.container.textContent).not.toContain('리비짓 캘린더용 엑셀')
  })

  it('AC-9603.2 리비짓 사용이 켜진 의원이면 두 도구 모두 [엑셀로 받기] 뒤에 [리비짓 캘린더용 엑셀]이다. 설정은 환자 탭에 들어올 때 한 번 읽는다', async () => {
    sb.revisit = ON
    const t = setup('followup')
    await toBoth(t)
    expect(revisitIn(t, 'followup')!.previousElementSibling).toBe(inSlot(t, 'followup').getByRole('button', { name: '엑셀로 받기' }))
    t.show('recall')
    expect(revisitIn(t, 'recall')!.getAttribute('aria-expanded')).toBe('false')
    t.show('reservations')
    t.show('followup')
    await flush()
    expect(sb.revisitReads).toBe(1)
    expect(sb.tables.filter((table) => table === 'revisit_settings')).toHaveLength(1)
  })

  it('AC-9603.2 설정을 읽는 중이면 단추가 없다', async () => {
    sb.revisit = ON
    sb.revisitGate = new Promise(() => {})
    const t = setup('followup')
    await toBoth(t)
    expect(revisitIn(t, 'followup')).toBeNull()
    expect(inSlot(t, 'followup').getByRole('button', { name: '엑셀로 받기' })).toBeTruthy()
  })

  it('AC-9603.2 설정을 못 읽으면 단추가 없고 오류 줄도 없다([엑셀로 받기]는 그대로)', async () => {
    sb.revisit = { data: null, error: { message: 'permission denied (secret detail)' } }
    const t = setup('followup')
    await toBoth(t)
    expect(revisitIn(t, 'followup')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(t.container.textContent).not.toContain('secret detail')
    expect(inSlot(t, 'followup').getByRole('button', { name: '엑셀로 받기' })).toBeTruthy()
  })

  it.each([
    ['ready·saved', 'ready' as const, true, true],
    ['loading', 'loading' as const, true, false],
    ['ready지만 줄 없음', 'ready' as const, false, false],
  ])('AC-8602.4·AC-9605.3 휴진 정보는 병원 정보가 ready·saved일 때만 칸에 넘긴다: %s (state %s · saved %s → 넣을 날짜 노란 줄 %s)', async (_, state, saved_, warns) => {
    const base = clinicView(state)
    vi.mocked(useClinicProfile).mockReturnValue({ ...base, saved: saved_, profile: { ...base.profile, closedDates: [NEXT] } })
    sb.revisit = ON
    const user = userEvent.setup()
    const t = setup('followup')
    await toBoth(t)
    await user.click(revisitIn(t, 'followup')!)
    const region = within(screen.getByRole('region', { name: '리비짓 캘린더용 엑셀' }))
    if (warns) expect(region.getByText('쉬는 날이에요').parentElement!.textContent).toBe(OFF)
    else expect(region.queryByText('쉬는 날이에요')).toBeNull()
  })

  it('AC-9601.3 [엑셀로 받기]는 Worker에 excel을 보내고, Worker 답(usePatientsWorker가 넘김)으로 내려받고 알림 줄에 `엑셀로 받았어요 · N명`이다', async () => {
    const user = userEvent.setup()
    const t = setup('followup')
    await toBoth(t)
    await user.click(inSlot(t, 'followup').getByRole('button', { name: '엑셀로 받기' }))
    const sent = t.posted.filter((m) => m.type === 'excel')
    expect(sent).toHaveLength(1)
    expect(sent[0]).toMatchObject({ type: 'excel', tool: 'followup', filters: { kind: '', from: '2026-08-06', to: '2026-08-06', includeCond: false, includePast: false } })
    const bytes = new Uint8Array([4]).buffer
    await t.reply({ type: 'excel', ask: sent[0]!.ask as number, tool: 'followup', ok: true, bytes, fileName: 'F-U명단_2026-08-06_2026-08-06.xlsx', count: 1 })
    expect(saved.calls).toEqual([{ bytes, name: 'F-U명단_2026-08-06_2026-08-06.xlsx' }])
    expect(inSlot(t, 'followup').getByRole('status').textContent).toBe('엑셀로 받았어요 · 1명')
  })

  it('AC-9608.1·AC-8603.7·AC-9006.1 엑셀로 받기·리비짓 칸 고치기·받기·표시 동안 서버로 가는 것에 이름·전화·차트번호·넣을 날짜가 없고 브라우저 저장소에 아무것도 두지 않는다', async () => {
    sb.revisit = ON
    const user = userEvent.setup()
    const t = setup('followup')
    await toBoth(t, { followup_left: 1, injection_left: 1 })
    await flush()
    await user.click(inSlot(t, 'followup').getByRole('button', { name: '엑셀로 받기' }))
    const ask = t.posted.filter((m) => m.type === 'excel')[0]!.ask as number
    await t.reply({ type: 'excel', ask, tool: 'followup', ok: true, bytes: new ArrayBuffer(1), fileName: 'F-U명단_2026-08-06_2026-08-06.xlsx', count: 1 })

    await user.click(revisitIn(t, 'followup')!)
    const region = within(screen.getByRole('region', { name: '리비짓 캘린더용 엑셀' }))
    await user.type(region.getByRole('textbox', { name: '가나다 담당자' }), '고친말')
    await user.click(region.getByRole('button', { name: '리비짓 양식으로 받기' }))
    const asked = t.posted.filter((m) => m.type === 'revisit-excel')
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ tool: 'followup', day: NEXT, rows: [['가나다', '01000007788', '930710-1', 'C-7788', '', '진료', '고친말']] })
    await t.reply({ type: 'excel', ask: asked[0]!.ask as number, tool: 'revisit-followup', ok: true, bytes: new ArrayBuffer(2), fileName: '리비짓_FU_2026-08-06.xlsx', count: 1 })
    const mark = t.posted.filter((m) => m.type === 'revisit-mark')
    expect(mark).toEqual([{ type: 'revisit-mark', keys: [`v|${FU_ROW.key}`], on: true, today: R1.to }])
    await t.reply({ type: 'marked', key: `v|${FU_ROW.key}`, ok: true, counts: { followup_left: 1, injection_left: 1 } })
    await flush()

    const sent = JSON.stringify(sb.upserts)
    for (const value of [FU_ROW.name, FU_ROW.phone, '01000007788', FU_ROW.chart, NEXT, RC_ROW.name, RC_ROW.chart, '고친말']) expect(sent).not.toContain(value)
    expect(sb.upserts.length).toBeGreaterThan(0)
    expect(sb.upserts.every((upsert) => upsert.table === 'contact_counts')).toBe(true)
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })
})

describe('PatientsScreen: 구글 예약 명단 (spec revisit-gcal TASK-5)', () => {
  // 읽은 날 = R1.to = 2026-08-05(수). 넣을 날짜는 내일 08-06(목). 이름·차트번호·예약은 지어낸 값이다
  const DAY = '2026-08-06'
  const DAY2 = '2026-08-07'
  const AT = '2026-08-05T05:05:00Z' // 한국 8월 5일 14:05
  const ON = { data: { enabled: true, defaults: { v: 1 } }, error: null }
  const GCAL_TITLE = '구글 예약 명단'
  const GCAL_DESC = '예약 탭(구글 캘린더)에 있는 예약이에요. 리비짓에 넣으면 리비짓이 예약 카톡을 보내요.'
  const SEARCHING = '오래 안 오신 분의 번호를 비트에서 더 찾고 있어요(몇 분 걸릴 수 있어요). 찾으면 빨간 칸이 저절로 채워져요.'

  function appt(over: Partial<CalAppt> = {}): CalAppt {
    return {
      id: 'ap-1',
      day: DAY,
      start: 600,
      len: 50,
      name: '가상하나',
      chart: '5001',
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
      gUpdated: '2026-08-01T00:00:00Z',
      gTitle: '가상하나 도수 김',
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
      createdAt: '2026-08-01T00:00:00Z',
      ...over,
    }
  }
  const SLIM = { id: 'ap-1', start: 600, len: 50, name: '가상하나', chart: '5001', kindName: '도수', staffMark: '김', cancelled: false }
  const gview = (day: string, name = '가상하나'): RevisitGcalView => ({
    day,
    rows: [{ key: `g|${day.replace(/-/g, '')}|5001`, name, chart: '5001', phone: '010-0000-5001', time: '10:00', items: '도수', note: '10:00 도수 50분 (김)', fu: false, revisit: false }],
    cancelled: 0,
    marksLoaded: true,
  })

  const gcalLists = (t: ReturnType<typeof setup>) => t.posted.filter((m) => m.type === 'gcal-list')
  const lapsedReads = (t: ReturnType<typeof setup>) => t.streams.filter((s) => s.cmd === 'contact.targets' && s.args.kind === 'lapsed')
  const inGcal = (t: ReturnType<typeof setup>) => within(t.slot('gcal')!)
  const toViews = (t: ReturnType<typeof setup>) => t.toViews({ followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} })
  const names = (t: ReturnType<typeof setup>) =>
    inGcal(t)
      .queryAllByRole('textbox')
      .filter((input) => / 환자명$/.test(input.getAttribute('aria-label') ?? ''))
      .map((input) => (input as HTMLInputElement).value)
  /** 마지막 gcal-list에 Worker가 답한다 */
  const answerGcal = (t: ReturnType<typeof setup>, view: RevisitGcalView) => t.reply({ type: 'gcal-view', ask: gcalLists(t).at(-1)!.ask as number, ok: true, view })

  beforeEach(() => {
    sb.revisit = ON
    setGcalStatus({ linked: true, lastOkAt: null })
    vi.mocked(syncNow).mockResolvedValue({ ok: true, changed: 0, sent: 0, at: AT })
    vi.mocked(listAppts).mockResolvedValue([appt(), appt({ id: 'ap-0', name: '', chart: null, status: 'cancel', start: 540 })])
  })
  afterEach(() => {
    resetGcalStatus()
  })

  it('AC-9001.5: 처음 열기 전에는 구글에서 받지도 예약 줄을 읽지도 gcal-list를 보내지도 장기 미방문을 읽지도 않는다', async () => {
    const t = setup('followup', { helperVersion: LIST_HELPER })
    await toViews(t)
    t.show('recall')
    t.show('reservations')
    await flush()
    expect(syncNow).not.toHaveBeenCalled()
    expect(listAppts).not.toHaveBeenCalled()
    expect(gcalLists(t)).toEqual([])
    expect(lapsedReads(t)).toEqual([])
    expect(t.slot('gcal')).toBeNull()
  })

  it('AC-9001.4·AC-9001.3: F/U 명단을 읽는 중이면 구글 예약 명단 머리(제목·설명) 아래 F/U 읽는 중 줄(진행 n/m)이고, 받기·읽기는 아직 없다', async () => {
    const t = setup('gcal')
    await flush()
    expect(screen.getByRole('heading', { level: 2, name: GCAL_TITLE })).toBeTruthy()
    expect(screen.getByText(GCAL_DESC)).toBeTruthy()
    expect(screen.queryByRole('heading', { level: 2, name: 'F/U 명단' })).toBeNull()
    const status = screen.getByRole('status')
    expect(status.textContent).toContain(FU_LOADING)
    expect(status.textContent).toContain('최근 30일을 읽어요. 다 읽을 때까지 이 창을 열어 두세요.')
    await t.answer('store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await t.reply({ type: 'plan', followup: [R1, R2], recall: [] })
    expect(screen.getByRole('status').textContent).toContain('1/2')
    expect(t.slot('gcal')).toBeNull()
    expect(syncNow).not.toHaveBeenCalled()
    expect(listAppts).not.toHaveBeenCalled()
  })

  it('AC-9001.4: F/U 읽기가 오류 번호로 끝나면 구글 예약 명단 머리 아래 같은 번호의 오류 카드 + [다시 불러오기]다', async () => {
    const user = userEvent.setup()
    const t = setup('gcal')
    await t.toViews({ followup: null, recall: RECALL_VIEW, counts: null, codes: { followup: 'E-BIT-READ-FAILED' } })
    expect(screen.getByRole('heading', { level: 2, name: GCAL_TITLE })).toBeTruthy()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(errorInfo('E-BIT-READ-FAILED').what)
    expect(alert.textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    expect(t.slot('gcal')).toBeNull()
    expect(syncNow).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    expect(t.posted.some((m) => m.type === 'reload')).toBe(true)
  })

  it('AC-9001.5·AC-9002.1·AC-9002.7·AC-9004.5·AC-9005.10: 처음 열면 받기 한 번 뒤 넣을 날짜 하루를 읽고, 장기 미방문 읽기를 함께 시작하되 기다리지 않고 8칸 예약 줄로 Worker에 묻는다. 장기 미방문이 끝날 때까지 번호 찾는 중 줄이 있다', async () => {
    const t = setup('followup', { helperVersion: LIST_HELPER })
    await toViews(t)
    t.show('gcal')
    await flush()
    expect(syncNow).toHaveBeenCalledTimes(1)
    expect(vi.mocked(listAppts).mock.calls.map(([, from, to]) => [from, to])).toEqual([[DAY, DAY]])
    expect(lapsedReads(t)).toHaveLength(1)
    expect(t.slot('gcal')!.hidden).toBe(false)
    expect(inGcal(t).getByRole('heading', { level: 2, name: GCAL_TITLE })).toBeTruthy()
    expect(inGcal(t).getByText('8월 5일 (수) 14:05에 구글에서 받았어요')).toBeTruthy()
    // 장기 미방문을 기다리지 않고 바로 묻는다
    expect(gcalLists(t)).toEqual([{ type: 'gcal-list', ask: expect.any(Number), day: DAY, appts: [SLIM, { ...SLIM, id: 'ap-0', name: '', chart: null, start: 540, cancelled: true }] }])
    expect(JSON.stringify(gcalLists(t))).not.toMatch(/지어낸 메모|김치료|sskabcdef01|가상하나 도수 김/)
    await answerGcal(t, gview(DAY))
    expect(names(t)).toEqual(['가상하나'])
    expect(inGcal(t).getByText(SEARCHING).getAttribute('role')).toBe('status')
    lapsedReads(t)[0]!.ok('l1')
    await flush()
    await t.reply({ type: 'list-view', tool: 'lapsed', ok: true, readAt: Date.now(), total: 3 })
    expect(inGcal(t).queryByText(SEARCHING)).toBeNull()
    expect(gcalLists(t)).toHaveLength(1)
    // 장기 미방문 자리는 숨긴 채 생긴다
    expect(t.slot('lapsed')?.hidden ?? true).toBe(true)
  })

  it('AC-9004.5·AC-9005.10: 도우미가 낮으면(장기 미방문을 못 읽음) 바로 묻고 번호 찾는 중 줄이 없다', async () => {
    const t = setup('followup')
    await toViews(t)
    t.show('gcal')
    await flush()
    expect(lapsedReads(t)).toEqual([])
    expect(gcalLists(t)).toHaveLength(1)
    await answerGcal(t, gview(DAY))
    expect(names(t)).toEqual(['가상하나'])
    expect(inGcal(t).queryByText(SEARCHING)).toBeNull()
  })

  it('AC-9001.5: 다른 도구로 갔다 오면 넣을 날짜·고친 값이 그대로이고(숨기기만) 다시 받지도 읽지도 않는다', async () => {
    const user = userEvent.setup()
    const t = setup('followup')
    await toViews(t)
    t.show('gcal')
    await flush()
    await answerGcal(t, gview(DAY))
    // 넣을 날짜를 바꾸면 구글은 다시 부르지 않고 그날만 읽는다
    vi.mocked(listAppts).mockResolvedValue([appt({ day: DAY2 })])
    await user.click(inGcal(t).getByRole('button', { name: '바꾸기' }))
    fireEvent.change(inGcal(t).getByLabelText('넣을 날짜'), { target: { value: DAY2 } })
    await flush()
    expect(vi.mocked(listAppts).mock.calls.map(([, from]) => from)).toEqual([DAY, DAY2])
    expect(syncNow).toHaveBeenCalledTimes(1)
    expect(gcalLists(t).at(-1)).toMatchObject({ day: DAY2 })
    await answerGcal(t, gview(DAY2))
    fireEvent.change(inGcal(t).getByRole('textbox', { name: '가상하나 담당자' }), { target: { value: '고친말' } })
    await user.click(inGcal(t).getByRole('button', { name: '줄 더하기' }))

    t.show('followup')
    await flush()
    expect(t.slot('gcal')!.hidden).toBe(true)
    expect(t.slot('followup')!.hidden).toBe(false)
    t.show('messages')
    t.show('gcal')
    await flush()
    expect(t.slot('gcal')!.hidden).toBe(false)
    expect((inGcal(t).getByRole('textbox', { name: '가상하나 담당자' }) as HTMLInputElement).value).toBe('고친말')
    expect(inGcal(t).getByText(/^넣을 날짜/, { selector: 'span' }).textContent).toContain('8월 7일 (금)')
    expect(names(t)).toEqual(['가상하나', ''])
    expect(syncNow).toHaveBeenCalledTimes(1)
    expect(listAppts).toHaveBeenCalledTimes(2)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-9007.7: 열기·받기·고치기·받기·표시 동안 Supabase에는 쓰기가 없고(읽기는 리비짓 설정 · 정기 주사 설정뿐) 브라우저 저장소에 아무것도 두지 않는다', async () => {
    const user = userEvent.setup()
    const t = setup('followup')
    await toViews(t)
    t.show('gcal')
    await flush()
    await answerGcal(t, gview(DAY))
    fireEvent.change(inGcal(t).getByRole('textbox', { name: '가상하나 담당자' }), { target: { value: '고친말' } })
    await user.click(inGcal(t).getByRole('button', { name: '리비짓 양식으로 받기' }))
    const asked = t.posted.filter((m) => m.type === 'revisit-excel')
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ tool: 'gcal', day: DAY, rows: [['가상하나', '01000005001', '930710-1', '5001', '10:00', '도수', '고친말']] })
    const bytes = new ArrayBuffer(3)
    await t.reply({ type: 'excel', ask: asked[0]!.ask as number, tool: 'revisit-gcal', ok: true, bytes, fileName: `리비짓_예약_${DAY}.xlsx`, count: 1 })
    expect(saved.calls).toEqual([{ bytes, name: `리비짓_예약_${DAY}.xlsx` }])
    const key = `v|g|${DAY.replace(/-/g, '')}|5001`
    expect(t.posted.filter((m) => m.type === 'revisit-mark')).toEqual([{ type: 'revisit-mark', keys: [key], on: true, today: R1.to }])
    await t.reply({ type: 'marked', key, ok: true, counts: null })
    // Worker가 표시 뒤 같은 ask로 다시 보낸 줄('리비짓에 넣음')
    await answerGcal(t, { ...gview(DAY), rows: gview(DAY).rows.map((row) => ({ ...row, revisit: true })) })
    await flush()

    expect(sb.upserts).toEqual([])
    expect(new Set(sb.tables.filter((table) => table !== 'message_templates'))).toEqual(new Set(['revisit_settings', 'injection_settings']))
    expect(window.localStorage.length).toBe(0)
    expect(window.sessionStorage.length).toBe(0)
  })
})

describe('PatientsScreen: [카톡 보내기] (spec kakao-alimtalk REQ-11317·11318)', () => {
  const NOW = new Date('2026-12-14T14:20:00+09:00')
  const DAY = '2026-12-15'
  const KAKAO: KakaoData = {
    settings: {
      enabled: true,
      mode: 'rec',
      preAt: '20:00',
      dayAt: '08:00',
      confirmDefault: true,
      dayLimit: 300,
      kindMap: {},
      pcTag: null,
      seenAt: null,
      pausedDay: null,
      resumedDay: null,
      liveDay: null,
      channelId: null,
      channelName: null,
    },
    templates: [...KAKAO_TEMPLATES],
  }
  const FU: FollowupView = {
    ...FOLLOWUP_VIEW,
    read: { from: '2026-11-15', to: '2026-12-14' },
    rows: [
      {
        key: `f|2204|가상나|${DAY}`,
        chart: '2204',
        name: '가상나',
        phone: '010-0000-1104',
        lastVisit: '2026-12-08',
        next: DAY,
        nextLabel: DAY,
        plan: '예정',
        visitKind: '주사',
        site: '',
        tx: '',
        evidence: '화요일 3차 주사',
        contacted: false,
      },
    ],
  }
  const NO_RESERVATIONS = readReservations({ v: 1, kind: 'reservation', from: '2026-11-14', to: '2026-12-28', today: '2026-12-14', rows: [] })
  const RESERVED = { type: 'list-view', tool: 'reservations', ok: true, readAt: NOW.getTime(), total: 0, ...reservationsHead(NO_RESERVATIONS, '2026-12-14') } as const
  const LAPSED = { type: 'list-view', tool: 'lapsed', ok: true, readAt: NOW.getTime(), total: 0 } as const

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(NOW)
    vi.mocked(useClinicProfile).mockReturnValue(clinicView('ready'))
  })
  afterEach(() => {
    vi.useRealTimers()
  })

  /** 네 명단을 모두 연 화면: F/U · 정기 주사 · 예약 문자 · 장기 미방문 */
  async function all(t: ReturnType<typeof setup>) {
    await t.toViews({ followup: FU, recall: RECALL_VIEW, counts: null, codes: {} })
    await t.reply({ type: 'filtered', tool: 'followup', rows: FU.rows, undecided: [], copy: { list: '가상나', listWithDate: '가상나' } })
    for (const done of [RESERVED, LAPSED]) {
      t.show(done.tool)
      await flush()
      t.streams.at(-1)!.ok(`${done.tool}-1`)
      await flush()
      await t.reply(done)
    }
    t.show('followup')
    await flush()
  }
  const kakaoIn = (t: ReturnType<typeof setup>, tool: PatientsTool) => within(t.slot(tool)!).queryByRole('button', { name: '카톡 보내기', hidden: true })

  it('AC-11317.1·AC-15004.1 시험 방식이면 F/U · 정기 주사에만 [카톡 보내기]가 있고 예약 문자 · 구글 예약 · 장기 미방문에는 없다. 설정은 한 번만 읽고 도우미에는 묻지 않는다', async () => {
    sb.revisit = { data: { enabled: true, defaults: { v: 1 } }, error: null }
    vi.mocked(loadKakao).mockResolvedValue(KAKAO)
    const t = setup('followup', { helperVersion: LIST_HELPER })
    await all(t)
    const shot: RecallRow = { key: 'r|cartilage|2204|2026-12-16', ruleId: 'cartilage', label: '연골주사', months: 6, chart: '2204', name: '가상나', phone: '010-0000-1104', last: '2026-06-16', due: '2026-12-16', status: '2일 남음', evidence: '', contacted: false }
    expect(kakaoIn(t, 'recall')).toBeNull() // 정기 주사는 고를 줄이 있을 때만이다(AC-11321.2)
    await t.reply({ type: 'filtered', tool: 'recall', rows: [shot], copy: { list: '', phones: '', missingPhones: 0 } })
    t.show('gcal')
    await flush()
    for (const tool of ['followup', 'recall'] as const) expect(kakaoIn(t, tool), tool).not.toBeNull()
    for (const tool of ['reservations', 'gcal', 'lapsed'] as const) expect(kakaoIn(t, tool), tool).toBeNull()
    expect(loadKakao).toHaveBeenCalledTimes(1)
    expect(t.streams.filter(({ args }) => args.kind === 'kakao')).toEqual([])
  })

  it('AC-15004.1 환자에게 보내기를 켠 의원은 장기 미방문만 빼고 네 명단에 있고, 들어올 때 도우미에 열쇠 상태를 한 번 묻는다', async () => {
    sb.revisit = { data: { enabled: true, defaults: { v: 1 } }, error: null }
    vi.mocked(loadKakao).mockResolvedValue({ ...KAKAO, settings: { ...KAKAO.settings, mode: 'live', pcTag: 'a'.repeat(16) } })
    const t = setup('followup', { helperVersion: PATIENT_HELPER })
    const asked = () => t.streams.filter(({ args }) => args.kind === 'kakao').map(({ args }) => args.ask)
    await flush()
    await flush()
    expect(asked()).toEqual([{ do: 'status' }])
    const at = t.streams.findIndex(({ args }) => args.kind === 'kakao')
    const [own] = t.streams.splice(at, 1)
    own!.ok('kakao-1')
    await flush()
    const question = t.posted.find((one) => one.type === 'kakao')!
    await t.reply({ type: 'kakao', ticket: question.ticket as number, ok: true, reply: { do: 'status', linked: false, pcTag: null, sender: null, test: null, sentToday: 0 } })
    await all(t)
    t.show('gcal')
    await flush()
    for (const tool of ['followup', 'recall', 'reservations', 'gcal'] as const) expect(kakaoIn(t, tool), tool).not.toBeNull()
    expect(kakaoIn(t, 'lapsed')).toBeNull()
  })

  it('AC-11301.5 도구가 카톡알림이면 명단 자리를 모두 숨기기만 한다(다시 읽지 않음). 떠나면 카톡 설정 · 문구만 다시 읽어 미리 보기가 고친 글이다', async () => {
    vi.mocked(loadKakao).mockResolvedValue(KAKAO)
    const t = setup('followup', { helperVersion: LIST_HELPER })
    await all(t)
    const reads = t.stream.mock.calls.length
    const slots = [...t.container.querySelectorAll<HTMLElement>('[data-tool-slot]')]
    expect(slots.map((one) => one.dataset.toolSlot)).toEqual(['followup', 'recall', 'reservations', 'lapsed'])

    t.show('kakao')
    await flush()
    expect([...t.container.querySelectorAll<HTMLElement>('[data-tool-slot]')]).toEqual(slots)
    for (const one of slots) expect(one.hidden, one.dataset.toolSlot).toBe(true)
    expect(screen.queryByRole('heading')).toBeNull()
    expect(screen.queryByRole('status')).toBeNull()
    expect(loadKakao).toHaveBeenCalledTimes(1)

    vi.mocked(loadKakao).mockResolvedValue({ ...KAKAO, templates: KAKAO.templates.map((one) => ({ ...one, body: '지어낸 고친 글' })) })
    t.show('followup')
    await flush()
    expect(loadKakao).toHaveBeenCalledTimes(2)
    expect(t.slot('followup')).toBe(slots[0])
    expect(slots[0]!.hidden).toBe(false)
    expect(t.stream.mock.calls).toHaveLength(reads)
    fireEvent.click(kakaoIn(t, 'followup')!)
    await flush()
    expect(t.slot('followup')!.textContent).toContain('지어낸 고친 글')
  })

  it('AC-11301.5 명단을 읽는 동안 카톡알림이면 읽는 중 글도 없고 읽기는 이어진다', async () => {
    const t = setup('kakao')
    expect(t.container.textContent).toBe('')
    await t.toViews({ followup: FU, recall: RECALL_VIEW, counts: null, codes: {} })
    expect(t.slot('followup')!.hidden).toBe(true)
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-11317.1 미리 보기에는 병원 정보의 이름 · 전화가 들어간다', async () => {
    const user = userEvent.setup()
    vi.mocked(loadKakao).mockResolvedValue(KAKAO)
    const t = setup('followup')
    await t.toViews({ followup: FU, recall: RECALL_VIEW, counts: null, codes: {} })
    await user.click(kakaoIn(t, 'followup')!)
    await flush()
    const text = within(t.slot('followup')!).getByRole('region', { name: '카톡 보내기' }).textContent
    expect(text).toContain('가상나님께 갈 카톡')
    expect(text).toContain(`${CLINIC_NAME}입니다.`)
    expect(text).toContain('시간을 정하시려면 02-123-4567로 전화 주세요.')
  })

  it('AC-11317.1 안 켠 의원 · 꺼짐 · 읽는 중 · 읽기 실패면 네 명단 화면이 글자까지 같고 [카톡 보내기]가 없다', async () => {
    const texts: string[] = []
    const cases: (() => Promise<KakaoData | null>)[] = [
      async () => null,
      async () => ({ ...KAKAO, settings: { ...KAKAO.settings, enabled: false } }),
      () => new Promise(() => {}),
      async () => {
        throw new Error('secret detail')
      },
    ]
    for (const load of cases) {
      vi.mocked(loadKakao).mockImplementation(load)
      const t = setup('followup', { helperVersion: LIST_HELPER })
      await all(t)
      texts.push(t.container.textContent!)
      expect(screen.queryByRole('alert')).toBeNull()
      cleanup()
    }
    expect(new Set(texts).size).toBe(1)
    expect(texts[0]).toContain('엑셀로 받기')
    expect(texts[0]).not.toMatch(/카톡|secret/)
  })

  it('AC-11317.1 다른 의원을 보는 중이면 켠 의원이어도 읽지 않고 단추도 없다', async () => {
    vi.mocked(loadKakao).mockResolvedValue(KAKAO)
    const t = setup('followup', { viewing: { hospitalId: 'h2', name: '다라의원' } })
    await t.toViews({ followup: FU, recall: RECALL_VIEW, counts: null, codes: {} })
    expect(loadKakao).not.toHaveBeenCalled()
    expect(kakaoIn(t, 'followup')).toBeNull()
  })
})

describe('PatientsScreen: 31일 넘게 전에 잡은 예정 (spec plan-count AC-14905.3)', () => {
  const PAST = { from: '2026-06-05', to: '2026-07-05' }
  const READING = '31일 넘게 전에 잡은 예정을 더 읽고 있어요.'
  const FAILED = '31일 넘게 전에 잡은 예정을 못 읽었어요. 명단에서 몇 분이 빠질 수 있어요.'
  async function shown(tool: PatientsTool) {
    const t = setup(tool)
    await t.answer('store-1')
    await t.reply({ type: 'stored', ok: true, recall: [] })
    await t.reply({ type: 'plan', followup: [], recall: [], past: [PAST] })
    await t.reply({ type: 'views', followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} })
    return t
  }

  it('AC-14905.3: 뒤에서 읽는 동안 명단과 그 글이 함께 보이고, 다 읽으면 글이 사라진다', async () => {
    const t = await shown('followup')
    expect(t.slot('followup')?.textContent).toContain(READING)
    expect(screen.getByRole('button', { name: '명단 복사' })).toBeTruthy()
    await t.answer('p1')
    await t.reply({ type: 'past', id: 'p1', ...PAST, ok: true })
    expect(t.slot('followup')?.textContent).not.toContain('31일 넘게')
  })

  it('AC-14905.3: 못 읽으면 명단은 그대로이고 빠질 수 있다는 글 · 번호 · [다시 읽기]다. 누르면 그 조각만 다시 읽는다', async () => {
    const t = await shown('followup')
    t.streams.at(-1)!.fail('E-BIT-READ-FAILED')
    await flush()
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain(FAILED)
    expect(alert.textContent).toContain('오류 번호 E-BIT-READ-FAILED')
    expect(screen.getByRole('button', { name: '명단 복사' })).toBeTruthy()
    const before = t.streams.length
    fireEvent.click(within(alert).getByRole('button', { name: '다시 읽기' }))
    await flush()
    expect(t.streams.slice(before).map(({ cmd, args }) => [cmd, args])).toEqual([['contact.targets', { kind: 'followup', ...PAST }]])
    expect(t.storeLoads()).toBe(1)
    expect(t.slot('followup')?.textContent).toContain(READING)
  })
})

describe('PatientsScreen: 예정 인원 (spec plan-count REQ-14907)', () => {
  // F/U 보기 모양의 읽은 날(오늘)은 2026-08-05 수요일이다
  const DAYS = [{ day: '2026-08-06', visit: 3, inject: 2, therapy: 1, due: 1, came: 0, missed: 0 }]
  const expects = (t: ReturnType<typeof setup>) => t.posted.filter((m) => m.type === 'expect') as unknown as { ask: number; months: string[] }[]
  const DONE = { followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} }

  it('AC-14907.1: F/U를 읽는 동안은 예정 인원 머리와 F/U 읽는 중 글이고, 다 읽으면 도구가 나온다', async () => {
    const t = setup('plan')
    expect(screen.getByRole('heading', { level: 2, name: '예정 인원' })).toBeTruthy()
    expect(screen.getByRole('status').textContent).toContain(FU_LOADING)
    await t.toViews(DONE)
    expect(screen.getAllByRole('heading', { level: 2, name: '예정 인원' })).toHaveLength(1)
    expect(t.slot('plan')?.textContent).toContain('오실 분')
    expect(expects(t)[0]?.months).toEqual(['2026-08'])
  })

  it('AC-14907.1: F/U를 못 읽으면 예정 인원 머리에 그 오류와 [다시 불러오기]다', async () => {
    const t = setup('plan')
    await t.toViews({ followup: null, recall: RECALL_VIEW, counts: null, codes: { followup: 'E-BIT-READ-FAILED' } })
    expect(screen.getByRole('heading', { level: 2, name: '예정 인원' })).toBeTruthy()
    expect(screen.getByText('오류 번호 E-BIT-READ-FAILED')).toBeTruthy()
    expect(screen.getByRole('button', { name: '다시 불러오기' })).toBeTruthy()
  })

  it('AC-14907.1: 열지 않으면 세지도 더 읽지도 않는다. 한 번 열면 다른 도구로 가도 고른 것이 남는다', async () => {
    const t = setup('followup')
    await t.toViews(DONE)
    expect(expects(t)).toEqual([])
    expect(t.slot('plan')).toBeNull()
    t.show('plan')
    await flush()
    expect(expects(t)).toHaveLength(1)
    fireEvent.click(screen.getByRole('button', { name: '한 달' }))
    t.show('followup')
    expect(t.slot('plan')?.hidden).toBe(true)
    t.show('plan')
    expect(screen.getByRole('button', { name: '한 달' }).getAttribute('aria-pressed')).toBe('true')
  })

  it('AC-14907.6: [오실 분 명단 보기]를 누르면 F/U 명단으로 가고, 그 기간의 확실한 예정 전체로 맞춘다. 같은 기간을 다시 눌러도 맞춘다', async () => {
    const t = setup('followup')
    await t.toViews(DONE)
    // 앞서 고르던 것
    fireEvent.click(screen.getByRole('button', { name: '주사' }))
    fireEvent.click(screen.getByRole('checkbox', { name: '조건부 포함' }))
    t.show('plan')
    await flush()
    await t.reply({ type: 'expected', ask: expects(t).at(-1)!.ask, ok: true, today: R1.to, months: [{ month: '2026-08', days: DAYS }], need: [] })
    const seen = () => t.posted.filter((m) => m.type === 'filter' && m.tool === 'followup').at(-1)?.filters
    const ASKED = { kind: '', from: '2026-08-06', to: '2026-08-06', includeCond: false, includePast: false }

    fireEvent.click(screen.getByRole('button', { name: '달력 · 견주기' }))
    fireEvent.click(screen.getByRole('button', { name: /명단 보기/ }))
    expect(t.onTool.mock.calls).toEqual([['followup']])
    expect(seen()).toEqual(ASKED)

    t.show('followup')
    fireEvent.click(screen.getByRole('button', { name: '이번 주' }))
    expect(seen()).not.toEqual(ASKED)
    t.show('plan')
    fireEvent.click(screen.getByRole('button', { name: /명단 보기/ }))
    expect(seen()).toEqual(ASKED)
  })

  it('AC-15703.1 AC-15703.3: 원장님이 두 분이면 두 도구에 단추가 있고 고른 원장님이 이어진다. 명단이 새로 와도 남는다', async () => {
    const t = setup('plan')
    const doctors = [{ code: 'D1', name: '가○상' }, { code: 'D2', name: '나○상' }]
    await t.toViews({ ...DONE, followup: { ...FOLLOWUP_VIEW, doctors: doctors.slice(0, 1) } })
    expect(screen.queryByRole('group', { name: '원장님' })).toBeNull()
    // 지난 기록을 읽으며 알게 된 원장님
    const by = { D2: { visit: 1, inject: 2, therapy: 0, came: 0, missed: 0 }, D1: { visit: 2, inject: 0, therapy: 1, came: 0, missed: 0 } }
    await t.reply({ type: 'expected', ask: expects(t).at(-1)!.ask, ok: true, today: R1.to, months: [{ month: '2026-08', days: [{ ...DAYS[0]!, by }] }], need: [], doctors })
    const picked = (tool: 'plan' | 'followup') =>
      within(within(t.slot(tool)!).getByRole('group', { name: '원장님', hidden: true })).getAllByRole('button', { hidden: true }).find((button) => button.getAttribute('aria-pressed') === 'true')!.textContent
    expect(picked('plan')).toBe('전체')
    fireEvent.click(within(t.slot('plan')!).getByRole('button', { name: '나○상 원장님' }))
    expect([picked('plan'), picked('followup')]).toEqual(['나○상 원장님', '나○상 원장님'])
    expect(t.posted.filter((m) => m.type === 'filter' && m.tool === 'followup').at(-1)).toMatchObject({ filters: { doctor: 'D2' } })
    await t.reply({ type: 'views', ...DONE, followup: { ...FOLLOWUP_VIEW, doctors: [doctors[0]!, { code: 'D3', name: '다○상' }] } })
    expect([picked('plan'), picked('followup')]).toEqual(['나○상 원장님', '나○상 원장님'])
  })

  it('AC-14907.5: 정기 주사 기록을 못 읽었으면 다시 맞을 분을 0명이 아니라 –로 보인다', async () => {
    const t = setup('plan')
    await t.toViews({ ...DONE, recall: null, codes: { recall: 'E-BIT-READ-FAILED' } })
    await t.reply({ type: 'expected', ask: expects(t).at(-1)!.ask, ok: true, today: R1.to, months: [{ month: '2026-08', days: DAYS }], need: [] })
    expect(t.slot('plan')?.textContent).toContain('다시 맞을 때가 된 분은 따로 –명이에요.')
  })
})

describe('PatientsScreen: 병원이 정한 정기 주사 (spec plan-count REQ-14903 · 14908 · 14909)', () => {
  const HYAL = { ...INJECTION_DEFAULTS[0]!, label: '콘쥬란', codes: [{ code: 'B77', name: '' }] }
  const DONE = { followup: FOLLOWUP_VIEW, recall: RECALL_VIEW, counts: null, codes: {} }
  const opener = () => screen.getByRole('button', { name: '정기 주사 정하기' })
  const plans = (t: ReturnType<typeof setup>) => t.posted.filter((m) => m.type === 'plan')

  it('AC-14909.1: 명단 설명과 예정 인원 글이 켠 주사의 이름을 쓴다', async () => {
    sb.injections = { data: { items: injectionsPayload([HYAL, { ...INJECTION_DEFAULTS[1]!, enabled: false }]) }, error: null }
    const t = setup('recall')
    await flush()
    expect(screen.getByText('콘쥬란 주사처럼 때마다 맞는 주사의 다음 날짜가 다가온 분이에요.')).toBeTruthy()
    await t.toViews(DONE)
    t.show('plan')
    await flush()
    expect(t.slot('plan')?.textContent).toContain('콘쥬란을 다시 맞을 때가 된 분은')
    expect(t.container.textContent).not.toContain('비타민D')
    expect(sb.injectionReads).toBe(1)
  })

  it('AC-14908.1 · AC-14904.1: [정기 주사 정하기]를 누르면 칸이 열리고, 저장하면 새 값으로 명단을 한 번만 다시 읽는다. 다시 읽는 동안에도 칸은 열려 있다', async () => {
    const t = setup('recall')
    await t.toViews(DONE)
    expect(opener().getAttribute('aria-expanded')).toBe('false')
    fireEvent.click(opener())
    expect(opener().getAttribute('aria-expanded')).toBe('true')
    fireEvent.change(screen.getAllByRole('textbox', { name: '주사 이름' })[0]!, { target: { value: '콘쥬란' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await flush()
    expect(sb.upserts.map(({ table }) => table)).toEqual(['injection_settings'])
    expect(t.storeLoads()).toBe(2)
    expect(screen.getByText(RC_LOADING)).toBeTruthy()
    expect(screen.getByText('저장했어요')).toBeTruthy()

    await t.toViews(DONE)
    expect(t.storeLoads()).toBe(2)
    expect(plans(t).at(-1)?.injections).toEqual({ ok: true, items: [{ ...INJECTION_DEFAULTS[0], label: '콘쥬란' }, INJECTION_DEFAULTS[1]] })
    expect(screen.getByText('저장했어요')).toBeTruthy()
    fireEvent.click(opener())
    expect(opener().getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(opener())
  })

  it('AC-14908.1: 고치던 것이 있으면 단추로 닫을 때도 묻고, 다른 도구로 갔다 와도 고치던 것이 남는다', async () => {
    const t = setup('recall')
    await t.toViews(DONE)
    fireEvent.click(opener())
    fireEvent.change(screen.getAllByRole('textbox', { name: '주사 이름' })[0]!, { target: { value: '콘쥬란' } })
    t.show('followup')
    t.show('recall')
    expect((screen.getAllByRole('textbox', { name: '주사 이름' })[0] as HTMLInputElement).value).toBe('콘쥬란')
    fireEvent.click(opener())
    expect(screen.getByRole('dialog').textContent).toContain('저장하지 않은 바뀜을 버릴까요?')
    expect(t.storeLoads()).toBe(1)
  })

  it('AC-14903.4: 설정을 못 읽으면 정기 주사 명단만 멈추고 이 설정의 글로 알린다(리비짓 설정 글이 아니다). 다시 읽히면 명단을 다시 읽는다', async () => {
    sb.injections = { data: null, error: { message: 'permission denied (secret detail)' } }
    const t = setup('recall')
    const CODE = 'E-PATIENTS-SETTINGS-READ'
    await t.toViews({ ...DONE, recall: null, codes: { recall: CODE } })
    expect(plans(t).at(-1)?.injections).toEqual({ ok: false, code: CODE })
    const alert = screen.getByRole('alert')
    expect(alert.textContent).toContain('정기 주사 설정을 불러오지 못했어요')
    expect(alert.textContent).toContain(`오류 번호 ${CODE}`)
    expect(t.container.textContent).not.toMatch(/리비짓|secret/)

    sb.injections = { data: null, error: null }
    fireEvent.click(within(alert).getByRole('button', { name: '다시 불러오기' }))
    await flush()
    expect(t.storeLoads()).toBe(2)
  })
})
