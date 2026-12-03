// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_HOURS } from '@/types/clinicProfile'
import { REVISIT_DEFAULTS, type ClosedInfo, type RevisitDefaults } from '@/lib/patients/revisit'
import type { FollowupRow, FollowupView, RecallRow, RecallView, RevisitGcalRow, RevisitGcalView, RevisitReply, RevisitRequest, UndecidedRow } from '@/types/patients'
import { RevisitPanel } from './RevisitPanel'
import { useRevisitSettings, type RevisitSettings } from './useRevisitSettings'

// 리비짓 캘린더용 칸(spec revisit-day REQ-8602~8604, 바탕 patients-excel REQ-9604~9607, 시안 docs/mockups/revisit-day ?s=open·pick·off·done·recall).
// F/U 명단·정기 주사 문자 명단이 같이 쓴다. 넣을 날짜는 하루(처음은 내일)이고 표는 리비짓 '엑셀 업로드(날짜 지정)' 양식 7칸이다.
// 가짜 Worker: 시험이 답(excel·marked)을 직접 보낸다. 내려받기는 saveFile 흉내로 본다(saveFile 자체는 saveFile.test.ts).
// 이름·전화·차트번호·날짜는 모두 지어낸 값이다. 오늘 = 2026-12-01(화), 넣을 날짜 = 2026-12-02(수), 12-06은 일요일

const saved = vi.hoisted(() => ({ calls: [] as { bytes: ArrayBuffer; name: string }[] }))
vi.mock('./saveFile', () => ({
  saveFile: (bytes: ArrayBuffer, name: string) => {
    saved.calls.push({ bytes, name })
  },
}))

// AC-9608.1: 진짜 useRevisitSettings가 부르는 Supabase 흉내. 받은 요청을 모두 적어 둔다
const sb = vi.hoisted(() => ({ row: null as Record<string, unknown> | null, calls: [] as unknown[] }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    from: (table: string) => {
      sb.calls.push(['from', table])
      return {
        select: (columns: string) => {
          sb.calls.push(['select', columns])
          return {
            maybeSingle: async () => ({ data: sb.row, error: null }),
          }
        },
        upsert: async (body: unknown, options: unknown) => {
          sb.calls.push(['upsert', body, options])
          return { error: null }
        },
      }
    },
  }),
}))

const TODAY = '2026-12-01'
const DAY = '2026-12-02'
const SUNDAY = '2026-12-06'
const FU_FILE = '리비짓_FU_2026-12-02.xlsx'
const FU_DESC = '원장님이 차트에 쓴 다음 날짜가 고른 날인 분으로 리비짓 엑셀 업로드 양식 7칸을 채웠어요. 칸을 눌러 고치고, 빠진 분은 [줄 더하기]로 넣으세요. 받은 분은 ‘리비짓에 넣음’으로 표시돼 다음에는 빠져요.'
const RC_DESC = '정기 주사 다음 예정일이 고른 날인 분으로 리비짓 엑셀 업로드 양식 7칸을 채웠어요. 칸을 눌러 고치고, 빠진 분은 [줄 더하기]로 넣으세요. 받은 분은 ‘리비짓에 넣음’으로 표시돼 다음에는 빠져요.'
const PROBLEM = '환자명 · 전화번호 · 예약시간(14:30처럼)을 확인해 주세요.'
const MARKS_BLOCKED = '넣음 표시를 불러오지 못해 ‘아직 안 넣은 분만’을 쓸 수 없어요.'
const MARK_FAILED = '‘리비짓에 넣음’ 표시를 저장하지 못했어요. 다음에 또 나올 수 있어요.'
const EXCEL_FAILED = '엑셀 파일을 만들지 못했어요. 다시 눌러 주세요.'
const DEFAULTS_NOTE = '진료항목은 리비짓에 저장된 이름 그대로(여럿이면 쉼표로) · 담당자는 리비짓에 등록된 이름 한 명 · 쉬는 날은 예약 탭의 휴진일을 따라요'
const offText = (label: string) => `쉬는 날이에요 ${label}은 병원 쉬는 날이에요. 리비짓이 그날 카톡을 보내요. 날짜를 확인해 주세요.`
const undecidedText = (label: string) => `다시 오라고 적었지만 날짜가 없는 분이에요. 전화로 ${label}에 오시기로 했으면 [넣기]를 누르세요.`
const steps = (file: string, label: string) => [
  `1. [리비짓 양식으로 받기] → 파일(${file})이 받아져요. 리비짓 양식과 칸 · 서식이 같아 고치지 않고 올리면 돼요.`,
  `2. [리비짓 열기] → 리비짓 캘린더 → 엑셀 업로드에서 날짜를 ${label}로 고르고 그 파일을 올려요.`,
  '3. 주민등록번호 칸에는 리비짓 양식 예시 930710-1이 들어가요(실제 번호가 아니에요).',
]
const RRN = '930710-1'

const fu = (key: string, chart: string, name: string, phone: string, next: string, over: Partial<FollowupRow> = {}): FollowupRow => ({
  key,
  chart,
  name,
  phone,
  lastVisit: '2026-11-24',
  next,
  nextLabel: next,
  plan: '예정',
  visitKind: 'F/U',
  site: '',
  tx: '',
  evidence: `${name} 근거`,
  contacted: false,
  revisit: false,
  ...over,
})

const FU_ROWS: FollowupRow[] = [
  fu('f|1|1042|2026-12-02', '1042', '김하늘', '010-0000-1101', DAY, { visitKind: '주사', evidence: '2주 뒤 주사 예정', revisit: true }),
  fu('f|2|2213|2026-12-02', '2213', '박서준', '010-0000-1102', DAY, { evidence: '1주 후 F/U' }),
  fu('f|3|587|2026-12-02', '587', '이도윤', '010-0000-1103', DAY, { evidence: '12/2 내원' }),
  fu('f|4|3120|2026-12-02', '3120', '최유나', '010-0000-1104', DAY, { visitKind: '주사', evidence: '4주 후 연골주사' }),
  fu('f|5|0076|2026-12-02', '0076', '정민호', '02-000-1105', DAY, { evidence: '다음 주 수요일 재진' }),
  fu('f|6|1880|2026-12-06', '1880', '한소율', '010-0000-1106', SUNDAY, { evidence: '5일 뒤 재진' }),
  fu('f|7|77|2026-12-02', '77', '조건분', '010-0000-1107', DAY, { plan: '조건부' }),
  // 다른 날에 넣은 줄: 고르지도 세지도 않는다
  fu('f|8|88|2026-12-03', '88', '먼분', '010-0000-1108', '2026-12-03', { revisit: true }),
]
const und = (key: string, chart: string, name: string, phone: string, over: Partial<UndecidedRow> = {}): UndecidedRow => ({
  key,
  chart,
  name,
  phone,
  lastVisit: '2026-12-01',
  nextLabel: '',
  evidence: `${name} 말`,
  revisit: false,
  ...over,
})
const UNDECIDED: UndecidedRow[] = [und('f|9|920|', '920', '오지환', '010-0000-1201', { evidence: '좋아지지 않으면 다시 오세요' }), und('f|10|2650|', '2650', '서다인', '010-0000-1202')]
const FU_VIEW: Pick<FollowupView, 'rows' | 'undecided'> = { rows: FU_ROWS, undecided: UNDECIDED }
// 표에 나오는 차례(넣을 날짜 하루, 이름 차례, 아직 안 넣은 분만)
const FU_ORDER = ['박서준', '이도윤', '정민호', '최유나']
const FU_KEYS = ['f|2|2213|2026-12-02', 'f|3|587|2026-12-02', 'f|5|0076|2026-12-02', 'f|4|3120|2026-12-02']

const rc = (key: string, label: string, chart: string, name: string, phone: string, due: string, evidence: string): RecallRow => ({
  key,
  ruleId: key.split('|')[1]!,
  label,
  months: 6,
  chart,
  name,
  phone,
  last: '2026-06-10',
  due,
  status: '곧',
  evidence,
  contacted: false,
  revisit: false,
})
const RC_VIEW: Pick<RecallView, 'rows'> = {
  rows: [
    rc('r|vitd|3305|2026-12-02', '비타민D 주사', '3305', '배수아', '010-0000-3302', DAY, '비타민D 근육주사'),
    rc('r|cart|412|2026-12-02', '연골주사', '412', '문지호', '010-0000-3301', DAY, '아라간 3회째'),
    rc('r|cart|58|2026-12-13', '연골주사', '58', '임채원', '010-0000-3303', '2026-12-13', '연골주사 1회'),
  ],
}

// 구글 예약 명단 줄(Worker가 준 gcal-view 모양, spec revisit-gcal). 시간 차례로 온다. 윤채원은 이미 넣은 분, 강민재는 신환(차트번호·번호 없음), 임태오는 집 전화
const gc = (key: string, chart: string, name: string, phone: string, time: string, items: string, note: string, over: Partial<RevisitGcalRow> = {}): RevisitGcalRow => ({
  key,
  name,
  chart,
  phone,
  time,
  items,
  note,
  fu: false,
  revisit: false,
  ...over,
})
const GC_ROWS: RevisitGcalRow[] = [
  gc('g|20261202|1042', '1042', '김하늘', '010-0000-1101', '10:00', '도수, 충격파', '10:00 도수 50분 (김) · 10:30 충격파 20분 (박)', { fu: true }),
  gc('g|20261202|2213', '2213', '박서준', '010-0000-1102', '11:00', '충격파', '11:00 충격파 20분'),
  gc('g|20261202|2541', '2541', '윤채원', '010-0000-2541', '14:30', '도수', '14:30 도수 30분 (이)', { revisit: true }),
  gc('g|20261202|#appt-9', '', '강민재', '', '15:00', '도수', '15:00 도수 30분 (김)'),
  gc('g|20261202|3388', '3388', '임태오', '02-000-3388', '17:30', '도수', '17:30 도수 50분 (박)'),
]
const GC_VIEW: RevisitGcalView = { day: DAY, rows: GC_ROWS, cancelled: 1, marksLoaded: true }
const GC_ORDER = ['김하늘', '박서준', '강민재', '임태오']
const GC_FILE = '리비짓_예약_2026-12-02.xlsx'
const GC_DESC =
  '예약 탭(구글 캘린더)의 고른 날 예약으로 리비짓 엑셀 업로드 양식 7칸을 채웠어요. 한 분이 여러 개 예약했으면 한 줄로 합쳤어요(가장 이른 시간, 진료항목은 쉼표로). 전화번호는 차트번호로 비트에서 찾았어요. 칸을 눌러 고치고, 빠진 분은 [줄 더하기]로 넣으세요. 받은 분은 ‘리비짓에 넣음’으로 표시돼 다음에는 빠져요.'
const GC_LOADING = '예약을 불러오는 중이에요'
const GC_FAILED = '예약을 불러오지 못했어요. 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.'
const GC_NOTE_TAIL = ' · 구글 예약의 진료항목은 예약 탭 종류 이름이에요'
const FU_LEGEND = ' 같은 날 F/U 명단에도 있는 분 — 한쪽에서 빼면 카톡이 한 번만 가요'

type PanelProps = Parameters<typeof RevisitPanel>[0]
type GcalState = 'loading' | 'ready' | 'failed'
type Options = {
  tool?: 'followup' | 'recall' | 'gcal'
  view?: Pick<FollowupView, 'rows' | 'undecided'> | Pick<RecallView, 'rows'> | RevisitGcalView | null
  gcalState?: GcalState
  today?: string
  marksLoaded?: boolean
  marksCode?: string
  defaults?: RevisitDefaults
  saveDefaults?: RevisitSettings['saveDefaults']
  closed?: ClosedInfo
}

beforeEach(() => {
  saved.calls = []
  sb.row = null
  sb.calls = []
})
afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

function setup(options: Options = {}) {
  const listeners = new Set<(message: RevisitReply) => void>()
  const posted: RevisitRequest[] = []
  const send = (message: RevisitReply) =>
    act(() => {
      for (const listener of [...listeners]) listener(message)
    })
  const reload = vi.fn()
  const onClose = vi.fn()
  const onRetry = vi.fn()
  const onDayChange = vi.fn()
  const saveDefaults = options.saveDefaults ?? vi.fn(async () => 'ok' as const)
  const tool = options.tool ?? 'followup'
  const state: { tool: 'followup' | 'recall' | 'gcal'; view: Options['view']; gcalState: GcalState; defaults: RevisitDefaults; open: boolean; closed: ClosedInfo } = {
    tool,
    view: options.view !== undefined ? options.view : tool === 'recall' ? RC_VIEW : tool === 'gcal' ? GC_VIEW : FU_VIEW,
    gcalState: options.gcalState ?? 'ready',
    defaults: options.defaults ?? { ...REVISIT_DEFAULTS },
    open: true,
    closed: options.closed ?? null,
  }
  const element = () => {
    const common = {
      today: options.today ?? TODAY,
      marksLoaded: options.marksLoaded ?? true,
      marksCode: options.marksCode,
      settings: { defaults: state.defaults, saveDefaults },
      closed: state.closed,
      open: state.open,
      post: (message: RevisitRequest) => void posted.push(message),
      listen: (listener: (message: RevisitReply) => void) => {
        listeners.add(listener)
        return () => void listeners.delete(listener)
      },
      reload,
      onDayChange,
    }
    if (state.tool === 'gcal') return <RevisitPanel tool="gcal" view={state.view as RevisitGcalView | null} state={state.gcalState} onRetry={onRetry} {...common} />
    return state.tool === 'recall' ? (
      <RevisitPanel tool="recall" view={state.view as Pick<RecallView, 'rows'>} onClose={onClose} {...common} />
    ) : (
      <RevisitPanel tool="followup" view={state.view as Pick<FollowupView, 'rows' | 'undecided'>} onClose={onClose} {...common} />
    )
  }
  const view = render(element())
  const redraw = (patch: Partial<typeof state>) => {
    Object.assign(state, patch)
    view.rerender(element())
  }
  return { ...view, posted, send, reload, onClose, onRetry, onDayChange, saveDefaults, redraw, user: userEvent.setup() }
}
type Setup = ReturnType<typeof setup>

const panel = () => within(screen.getByRole('region', { name: '리비짓 캘린더용 엑셀' }))
const box = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement
const value = (name: string) => box(name).value
/** 표의 환자명 칸 값들(위에서 아래로) */
const names = () =>
  screen
    .queryAllByRole('textbox')
    .filter((input) => / 환자명$/.test(input.getAttribute('aria-label') ?? ''))
    .map((input) => (input as HTMLInputElement).value)
const download = () => screen.getByRole('button', { name: '리비짓 양식으로 받기' })
const unsentBox = () => screen.getByRole('checkbox', { name: '아직 안 넣은 분만' }) as HTMLInputElement
const edit = (name: string, text: string) => fireEvent.change(box(name), { target: { value: text } })
const bytes = () => new Uint8Array([80, 75, 3, 4]).buffer
const dayButton = () => screen.getByRole('button', { name: '바꾸기' })
const dayInput = () => screen.getByLabelText('넣을 날짜') as HTMLInputElement
/** [바꾸기]를 펴고(접혀 있으면) 넣을 날짜 칸을 고친다 */
async function changeDay(t: Setup, day: string) {
  if (dayButton().getAttribute('aria-expanded') !== 'true') await t.user.click(dayButton())
  fireEvent.change(dayInput(), { target: { value: day } })
}
/** 날짜 미정 목록에서 그 분의 [넣기] */
const insert = (t: Setup, name: string) => t.user.click(within(panel().getByText(name).closest('tr')!).getByRole('button', { name: '넣기' }))
const offBold = () => panel().queryByText('쉬는 날이에요')
/** `넣을 날짜 {날짜}` 줄(날짜 칸 이름표 label도 같은 글이라 span으로 찾는다) */
const dateLine = () => panel().getByText(/^넣을 날짜/, { selector: 'span' })
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
/** a와 b를 둘 다 담는 가장 가까운 요소(줄 묶음) */
const shared = (a: Element, b: Element) => {
  let node: Element | null = a
  while (node && !node.contains(b)) node = node.parentElement
  return node!
}

describe('RevisitPanel 열기·넣을 날짜 (AC-8602.1·AC-8603.3·AC-9604.1)', () => {
  it('AC-8602.1·AC-8603.3: F/U 칸은 제목·설명·`넣을 날짜 {내일}`(날짜 굵게)·[바꾸기](접힘)·`아직 안 넣은 분만`(켜짐)이다', () => {
    setup()
    const p = panel()
    expect(p.getByRole('heading', { level: 3, name: '리비짓 캘린더용 엑셀' })).toBeTruthy()
    expect(p.getByText(FU_DESC)).toBeTruthy()
    const line = dateLine()
    expect(line.textContent).toBe('넣을 날짜 12월 2일 (수)')
    expect(within(line).getByText('12월 2일 (수)').tagName).toBe('B')
    expect(dayButton().getAttribute('aria-expanded')).toBe('false')
    expect(screen.queryByLabelText('넣을 날짜')).toBeNull()
    expect(unsentBox().checked).toBe(true)
    expect(p.getByRole('button', { name: '닫기' })).toBeTruthy()
  })

  it('AC-8602.1: 넣을 날짜는 오늘 다음 날 하루다(연말이면 다음 해 1월 1일)', () => {
    setup({ today: '2026-12-31', view: { rows: [], undecided: [] } })
    expect(dateLine().textContent).toBe('넣을 날짜 1월 1일 (금)')
  })

  it('AC-8603.3: 정기 주사 칸의 설명은 `정기 주사 다음 예정일이 고른 날인 분으로 …`이다', () => {
    setup({ tool: 'recall' })
    expect(panel().getByText(RC_DESC)).toBeTruthy()
  })

  it('AC-9604.1: [닫기]는 onClose를 부른다', async () => {
    const t = setup()
    await t.user.click(screen.getByRole('button', { name: '닫기' }))
    expect(t.onClose).toHaveBeenCalledTimes(1)
  })

  it('AC-9604.1: 접어도(open 거짓) 칸은 숨기만 하고 고친 값은 남는다', () => {
    const t = setup()
    edit('이도윤 진료항목', '도수치료')
    t.redraw({ open: false })
    expect(t.container.querySelector('section')!.hidden).toBe(true)
    expect(screen.queryByRole('region', { name: '리비짓 캘린더용 엑셀' })).toBeNull()
    t.redraw({ open: true })
    expect(value('이도윤 진료항목')).toBe('도수치료')
  })

  it('AC-8602.1: [바꾸기]를 누르면(aria-expanded) 날짜 칸 하나(`넣을 날짜`)가 나오고 고친 날로 줄을 다시 만든다. 도구 고르기는 건드리지 않는다', async () => {
    const t = setup()
    await t.user.click(dayButton())
    expect(dayButton().getAttribute('aria-expanded')).toBe('true')
    expect([dayInput().type, dayInput().value]).toEqual(['date', DAY])
    expect(panel().getAllByLabelText(/날짜$/).filter((el) => el.tagName === 'INPUT')).toHaveLength(1)
    fireEvent.change(dayInput(), { target: { value: SUNDAY } })
    expect(names()).toEqual(['한소율'])
    expect(dateLine().textContent).toBe('넣을 날짜 12월 6일 (일)')
    expect(t.posted).toEqual([])
  })

  it('AC-8602.1: 날짜가 아닌 값(지운 칸)이면 넣을 날짜를 바꾸지 않는다', async () => {
    const t = setup()
    edit('이도윤 진료항목', '도수')
    await changeDay(t, '')
    expect(names()).toEqual(FU_ORDER)
    expect(value('이도윤 진료항목')).toBe('도수')
    expect(dateLine().textContent).toBe('넣을 날짜 12월 2일 (수)')
  })
})

describe('RevisitPanel 날짜를 바꾸면 고침을 지움 (AC-8602.3)', () => {
  it('AC-8602.3: 넣을 날짜를 바꾸면 고친 값·뺀 줄·더한 줄·날짜 미정에서 넣은 줄을 모두 지운다(다른 날 파일에 섞이지 않게)', async () => {
    const t = setup()
    edit('이도윤 진료항목', '도수')
    await t.user.click(screen.getByRole('button', { name: '정민호 줄 빼기' }))
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    await insert(t, '오지환')
    expect(names()).toEqual(['박서준', '이도윤', '최유나', '', '오지환'])
    expect(panel().getByText('날짜 미정 1명')).toBeTruthy()

    await changeDay(t, SUNDAY)
    expect(names()).toEqual(['한소율'])
    expect(panel().getByText('날짜 미정 2명')).toBeTruthy()

    fireEvent.change(dayInput(), { target: { value: DAY } })
    expect(names()).toEqual(FU_ORDER)
    expect(value('이도윤 진료항목')).toBe('진료')
    expect(box('이도윤 진료항목').className).not.toMatch(/\bbg-accent-soft\b/)
  })

  it('AC-8602.3: 넣을 날짜를 바꿔도 방금 받은 파일([방금 받은 파일 다시 받기]·[넣음 표시 지우기])은 그대로다', async () => {
    const t = setup()
    await t.user.click(download())
    const file = bytes()
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: file, fileName: FU_FILE, count: 4 })
    for (const key of FU_KEYS) await t.send({ type: 'marked', key: `v|${key}`, ok: true, counts: null })
    // 12-03에는 넣은 줄(먼분)뿐이라 고를 줄이 없다
    await changeDay(t, '2026-12-03')
    expect(names()).toEqual([])
    await t.user.click(screen.getByRole('button', { name: '방금 받은 파일 다시 받기' }))
    expect(saved.calls).toEqual([
      { bytes: file, name: FU_FILE },
      { bytes: file, name: FU_FILE },
    ])
    await t.user.click(screen.getByRole('button', { name: '넣음 표시 지우기' }))
    expect(t.posted.at(-1)).toEqual({ type: 'revisit-mark', keys: FU_KEYS.map((key) => `v|${key}`), on: false, today: TODAY })
  })
})

describe('RevisitPanel 쉬는 날 (AC-8602.4)', () => {
  it('AC-8602.4: 넣을 날짜가 일요일이면(병원 정보 없음 → 일요일만) 날짜 줄 아래 노란 줄 하나이고, 쉬는 날이 아니면 없다', async () => {
    const t = setup()
    expect(offBold()).toBeNull()
    await changeDay(t, SUNDAY)
    const bold = offBold()!
    expect(bold.tagName).toBe('B')
    expect(bold.className).toMatch(/\btext-warning\b/)
    const line = bold.parentElement!
    expect(line.textContent).toBe(offText('12월 6일 (일)'))
    expect(line.className).toMatch(/\bbg-warning-soft\b/)
    expect(line.className).toMatch(/\brounded-control\b/)
    expect(before(dateLine(), line)).toBe(true)
    expect(before(line, panel().getAllByRole('table')[0]!)).toBe(true)
    expect(panel().getAllByText('쉬는 날이에요')).toHaveLength(1)
  })

  it('AC-8602.4: 줄마다의 노란 칸·[다음 진료일로]는 없다', async () => {
    const t = setup()
    await changeDay(t, SUNDAY)
    expect(panel().queryByRole('button', { name: '다음 진료일로' })).toBeNull()
    expect(panel().getAllByRole('table')[0]!.innerHTML).not.toMatch(/warning/)
    expect(panel().queryByText(/일요일 · 쉬는 날/)).toBeNull()
  })

  it('AC-8602.4: 병원 정보의 휴진일이면 평일도 노란 줄이고, 휴진일이 아닌 평일은 없다', () => {
    setup({ closed: { hours: [...DEFAULT_HOURS], closedDates: [DAY] } })
    expect(offBold()!.parentElement!.textContent).toBe(offText('12월 2일 (수)'))
    cleanup()
    setup({ closed: { hours: [...DEFAULT_HOURS], closedDates: ['2026-12-03'] } })
    expect(offBold()).toBeNull()
  })

  it('AC-8602.4: 병원 정보의 휴진 요일(진료시간 없음)도 쉬는 날이다', () => {
    const hours = [...DEFAULT_HOURS]
    hours[2] = null // 수요일
    setup({ closed: { hours, closedDates: [] } })
    expect(offBold()!.parentElement!.textContent).toBe(offText('12월 2일 (수)'))
  })

  it('AC-8602.4: 고를 줄이 없어도 쉬는 날이면 노란 줄이다', () => {
    setup({ view: { rows: [], undecided: [] }, closed: { hours: [...DEFAULT_HOURS], closedDates: [DAY] } })
    expect(panel().getByText('새로 넣을 분이 없어요.')).toBeTruthy()
    expect(offBold()).toBeTruthy()
  })
})

describe('RevisitPanel 줄 고르기·채우기 (AC-8603.1·AC-8603.2·AC-9604.4)', () => {
  it('AC-9604.4: F/U는 예정이고 다음 날짜가 넣을 날짜인 줄을 이름 차례로, 넣음 표시가 있는 줄은 빼고 `이미 넣은 N명은 뺐어요`다(다른 날 줄은 세지 않는다)', () => {
    setup()
    expect(names()).toEqual(FU_ORDER)
    expect(panel().getByText('이미 넣은 1명은 뺐어요')).toBeTruthy()
  })

  it('AC-9604.4: `아직 안 넣은 분만`을 끄면 넣은 줄도 나오고 뺀 수 글이 없다', async () => {
    const t = setup()
    await t.user.click(unsentBox())
    expect(unsentBox().checked).toBe(false)
    expect(names()).toEqual(['김하늘', ...FU_ORDER])
    expect(panel().queryByText(/이미 넣은/)).toBeNull()
  })

  it('AC-8603.2: 정기 주사는 다음 예정일이 넣을 날짜인 줄이고 진료항목은 주사 종류 이름이다', () => {
    setup({ tool: 'recall' })
    expect(names()).toEqual(['문지호', '배수아'])
    expect(value('배수아 진료항목')).toBe('비타민D 주사')
    expect(value('배수아 전화번호')).toBe('01000003302')
    expect(value('배수아 차트번호')).toBe('3305')
  })

  it('AC-8603.2: 정기 주사 처음 넣는 값이 있으면 진료항목은 그 값이다', () => {
    setup({ tool: 'recall', defaults: { ...REVISIT_DEFAULTS, itemRecall: '정기 주사' } })
    expect(value('배수아 진료항목')).toBe('정기 주사')
  })

  it('AC-8603.2·AC-9006.1: F/U 7칸은 환자명·숫자만 전화·주민등록번호 930710-1·차트번호·처음 넣는 예약시간·구분별 진료항목·처음 넣는 담당자다', () => {
    setup({ defaults: { ...REVISIT_DEFAULTS, time: '09:30', staff: '김원장' } })
    const cellsOf = (name: string) => ['환자명', '전화번호', '주민등록번호', '차트번호', '예약시간', '진료항목', '담당자'].map((c) => value(`${name} ${c}`))
    expect(cellsOf('이도윤')).toEqual(['이도윤', '01000001103', RRN, '587', '09:30', '진료', '김원장'])
    expect(cellsOf('최유나')).toEqual(['최유나', '01000001104', RRN, '3120', '09:30', '주사', '김원장'])
    expect(value('정민호 차트번호')).toBe('0076')
  })

  it('AC-8603.1: 표 칸은 7칸 · 원장님이 쓴 말 (파일에 안 들어감) · 빼기이고 진료상태·예약일자·메모 칸은 없다', () => {
    setup()
    const table = within(panel().getAllByRole('table')[0]!)
    expect(table.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      '환자명',
      '전화번호',
      '주민등록번호',
      '차트번호',
      '예약시간',
      '진료항목',
      '담당자',
      '원장님이 쓴 말 (파일에 안 들어감)',
      '빼기',
    ])
    expect(screen.queryByRole('textbox', { name: '이도윤 메모' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: '이도윤 예약일자' })).toBeNull()
    expect(screen.queryByRole('textbox', { name: '이도윤 진료상태' })).toBeNull()
    expect(['주민등록번호', '차트번호', '예약시간', '담당자'].map((c) => box(`이도윤 ${c}`).placeholder)).toEqual(['', '', '시간 미정', '비움'])
    const note = panel().getByText('12/2 내원')
    expect(note.closest('tr')!.contains(box('이도윤 환자명'))).toBe(true)
  })

  it('AC-8603.1: 정기 주사 표 마지막 글 칸은 `근거 문구 (파일에 안 들어감)`이다', () => {
    setup({ tool: 'recall' })
    expect(panel().getByRole('columnheader', { name: '근거 문구 (파일에 안 들어감)' })).toBeTruthy()
    expect(panel().getByText('아라간 3회째')).toBeTruthy()
  })
})

describe('RevisitPanel 칸 고치기·줄 더하기·빼기 (AC-9605.1·AC-9605.2·AC-8603.2)', () => {
  it('AC-9605.1: 고친 칸은 파란 칸이고 처음 값으로 되돌리면 보통이다', () => {
    setup()
    edit('이도윤 진료항목', '도수치료')
    expect(value('이도윤 진료항목')).toBe('도수치료')
    expect(box('이도윤 진료항목').className).toMatch(/\bbg-accent-soft\b/)
    expect(box('박서준 진료항목').className).not.toMatch(/\bbg-accent-soft\b/)
    edit('이도윤 진료항목', '진료')
    expect(box('이도윤 진료항목').className).not.toMatch(/\bbg-accent-soft\b/)
  })

  it('AC-8603.2·AC-9006.1: [줄 더하기]는 맨 아래에 예약시간·담당자만 처음 넣는 값이고 주민등록번호 930710-1인 새 줄을 만든다', async () => {
    const t = setup({ defaults: { ...REVISIT_DEFAULTS, time: '09:00', staff: '김원장' } })
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    expect(names()).toEqual([...FU_ORDER, ''])
    const cells = ['환자명', '전화번호', '주민등록번호', '차트번호', '예약시간', '진료항목', '담당자'].map((c) => value(`새 줄 ${c}`))
    expect(cells).toEqual(['', '', RRN, '', '09:00', '', '김원장'])
  })

  it('AC-9605.2: ×(`{환자명} 줄 빼기`)는 그 줄을 표에서 뺀다', async () => {
    const t = setup()
    await t.user.click(screen.getByRole('button', { name: '이도윤 줄 빼기' }))
    expect(names()).toEqual(['박서준', '정민호', '최유나'])
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    await t.user.click(screen.getByRole('button', { name: '새 줄 줄 빼기' }))
    expect(names()).toEqual(['박서준', '정민호', '최유나'])
  })
})

describe('RevisitPanel 휴대폰 아님·알림 줄 (AC-9605.4·AC-9605.5·AC-8602.4)', () => {
  it('AC-9605.4: 휴대폰이 아닌 번호는 빨간 칸·`휴대폰 아님`이고 고치면 다시 본다', () => {
    setup()
    const cell = () => box('정민호 전화번호').closest('td')!
    expect(value('정민호 전화번호')).toBe('020001105')
    expect(within(cell()).getByText('휴대폰 아님')).toBeTruthy()
    edit('정민호 전화번호', '010-1234-5678')
    expect(within(cell()).queryByText('휴대폰 아님')).toBeNull()
    edit('이도윤 전화번호', '')
    expect(within(box('이도윤 전화번호').closest('td')!).getByText('휴대폰 아님')).toBeTruthy()
    expect(within(box('이도윤 전화번호').closest('td')!).queryByText('번호 못 찾음')).toBeNull()
  })

  it('AC-9605.5·AC-8602.4: 표 위 알림 줄은 휴대폰이 아닌 번호 N명 · 직접 고친 칸 설명뿐이다(쉬는 날 줄 수 없음)', () => {
    setup()
    const line = panel().getByText('직접 고친 칸').closest('p, div')!
    expect(line.textContent).toBe('휴대폰이 아닌 번호 1명 — 카톡이 못 가요직접 고친 칸')
    const table = panel().getAllByRole('table')[0]!
    expect(before(line, table)).toBe(true)
  })

  it('AC-9605.5: 휴대폰이 아닌 번호가 없으면 알림 줄이 없다(일요일이어도)', async () => {
    const t = setup()
    edit('정민호 전화번호', '01012345678')
    expect(panel().queryByText(/휴대폰이 아닌 번호/)).toBeNull()
    expect(panel().queryByText('직접 고친 칸')).toBeNull()
    await changeDay(t, SUNDAY)
    expect(panel().queryByText('직접 고친 칸')).toBeNull()
  })
})

describe('RevisitPanel 칸 문제 (AC-8603.4)', () => {
  it('AC-8603.4·AC-9201.2: 환자명이 비면 빨간 칸이고 [리비짓 양식으로 받기]가 막히며 표 위에 확인 글이다. 눌러도 보내지 않는다', async () => {
    const t = setup()
    expect(download().getAttribute('aria-disabled')).toBeNull()
    expect(panel().queryByText(PROBLEM)).toBeNull()
    edit('이도윤 환자명', '')
    const nameBox = screen.getAllByRole('textbox', { name: '새 줄 환자명' })[0]!
    expect(nameBox.getAttribute('aria-invalid')).toBe('true')
    expect(download().getAttribute('aria-disabled')).toBe('true')
    const problem = panel().getByText(PROBLEM)
    expect(before(problem, panel().getAllByRole('table')[0]!)).toBe(true)
    await t.user.click(download())
    expect(t.posted).toEqual([])
  })

  it.each(['9:00', '24:00', '14시', '1430'])('AC-8603.4: 예약시간이 HH:MM이 아니면(%s) 빨간 칸이고 막히며, 고치거나 비우면 풀린다', (bad) => {
    setup()
    edit('정민호 예약시간', bad)
    expect(box('정민호 예약시간').getAttribute('aria-invalid')).toBe('true')
    expect(download().getAttribute('aria-disabled')).toBe('true')
    expect(panel().getByText(PROBLEM)).toBeTruthy()
    edit('정민호 예약시간', '09:00')
    expect(download().getAttribute('aria-disabled')).toBeNull()
    expect(panel().queryByText(PROBLEM)).toBeNull()
    edit('정민호 예약시간', '')
    expect(download().getAttribute('aria-disabled')).toBeNull()
  })
})

describe('RevisitPanel 날짜 미정 (AC-8603.6)', () => {
  it('AC-8603.6: F/U 칸의 날짜 미정 목록은 넣을 날짜를 넣은 설명·날짜 칸 없는 표이고, [넣기]하면 진료항목 F/U 값으로 큰 표 끝에 들어가며 목록에서 빠진다', async () => {
    const t = setup()
    expect(panel().getByText('날짜 미정 2명')).toBeTruthy()
    expect(panel().getByText(undecidedText('12월 2일 (수)'))).toBeTruthy()
    expect(screen.queryByLabelText('오지환 날짜')).toBeNull()
    await insert(t, '오지환')
    expect(names()).toEqual([...FU_ORDER, '오지환'])
    expect(value('오지환 진료항목')).toBe('진료')
    expect(value('오지환 전화번호')).toBe('01000001201')
    expect(value('오지환 차트번호')).toBe('920')
    expect(value('오지환 주민등록번호')).toBe(RRN)
    expect(panel().getByText('날짜 미정 1명')).toBeTruthy()
    expect(panel().queryByRole('button', { name: '넣기' })).not.toBeNull()
  })

  it('AC-8603.6: 넣을 날짜를 바꾸면 설명의 날짜도 바뀐다', async () => {
    const t = setup()
    await changeDay(t, SUNDAY)
    expect(panel().getByText(undecidedText('12월 6일 (일)'))).toBeTruthy()
  })

  it('AC-8603.6: 넣은 줄을 ×로 빼면 목록으로 돌아온다', async () => {
    const t = setup()
    await insert(t, '서다인')
    await t.user.click(screen.getByRole('button', { name: '서다인 줄 빼기' }))
    expect(names()).toEqual(FU_ORDER)
    expect(panel().getByText('날짜 미정 2명')).toBeTruthy()
  })

  it('AC-8603.6: `아직 안 넣은 분만`이 켜져 있으면 넣음 표시가 있는 사람은 목록에 없고 뺀 수에 센다', async () => {
    const t = setup({ view: { rows: FU_ROWS, undecided: [...UNDECIDED, und('f|11|11|', '11', '넣은분', '010-0000-1203', { revisit: true })] } })
    expect(panel().getByText('날짜 미정 2명')).toBeTruthy()
    expect(panel().queryByText('넣은분')).toBeNull()
    expect(panel().getByText('이미 넣은 2명은 뺐어요')).toBeTruthy()
    await t.user.click(unsentBox())
    expect(panel().getByText('날짜 미정 3명')).toBeTruthy()
  })

  it('AC-8603.6: 정기 주사 칸에는 날짜 미정 칸이 없다', () => {
    setup({ tool: 'recall' })
    expect(panel().queryByText(/날짜 미정/)).toBeNull()
  })
})

describe('RevisitPanel 표 위 줄·받기·표시 (AC-8603.5·AC-8603.7·AC-9604.7·AC-9606.3·AC-9606.5·AC-9606.6·AC-9606.7)', () => {
  it('AC-8603.5: 표 위 줄은 `N줄 · 예약시간이 빈 칸은 …` · [리비짓 양식으로 받기] · [리비짓 열기]와 차례 글 셋이다(파일 이름·날짜 굵게)', () => {
    setup()
    const p = panel()
    expect(p.getByText('4줄').parentElement!.textContent).toBe('4줄 · 예약시간이 빈 칸은 리비짓에 ‘시간 미정’으로 들어가요')
    expect(p.getByText('4줄').tagName).toBe('B')
    expect(download()).toBeTruthy()
    expect(p.getByText('리비짓 열기')).toBeTruthy()
    const items = p.getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual(steps(FU_FILE, '12월 2일 (수)'))
    expect(within(items[1]!).getByText('12월 2일 (수)').tagName).toBe('B')
  })

  it('AC-8603.5: 정기 주사 파일 이름은 리비짓_정기주사_{넣을 날짜}.xlsx이다', () => {
    setup({ tool: 'recall' })
    expect(panel().getAllByRole('listitem')[0]!.textContent).toBe(steps('리비짓_정기주사_2026-12-02.xlsx', '')[0])
    expect(panel().getByText('2줄')).toBeTruthy()
  })

  it('AC-8603.5: 넣을 날짜를 바꾸면 파일 이름과 리비짓에서 고를 날짜도 그 날이다', async () => {
    const t = setup()
    await changeDay(t, SUNDAY)
    expect(panel().getAllByRole('listitem').map((li) => li.textContent)).toEqual(steps('리비짓_FU_2026-12-06.xlsx', '12월 6일 (일)'))
  })

  it('AC-8603.7: 받기는 {type:revisit-excel, ask, tool, day, rows: 줄마다 7칸 글}을 Worker에 보내고, 답을 받으면 내려받은 뒤 명단에서 온 줄만 v| 표시를 보낸다', async () => {
    const t = setup()
    edit('이도윤 진료항목', '도수')
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    edit('새 줄 환자명', '추가분')
    edit('추가분 전화번호', '01055550001')
    edit('추가분 예약시간', '10:30')
    await t.user.click(download())
    expect(t.posted).toEqual([
      {
        type: 'revisit-excel',
        ask: 1,
        tool: 'followup',
        day: DAY,
        rows: [
          ['박서준', '01000001102', RRN, '2213', '', '진료', ''],
          ['이도윤', '01000001103', RRN, '587', '', '도수', ''],
          ['정민호', '020001105', RRN, '0076', '', '진료', ''],
          ['최유나', '01000001104', RRN, '3120', '', '주사', ''],
          ['추가분', '01055550001', RRN, '', '10:30', '', ''],
        ],
      },
    ])
    // 답을 기다리는 동안 다시 누를 수 없다
    expect(download().getAttribute('aria-disabled')).toBe('true')
    await t.user.click(download())
    expect(t.posted).toHaveLength(1)

    const file = bytes()
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: file, fileName: FU_FILE, count: 5 })
    expect(saved.calls).toEqual([{ bytes: file, name: FU_FILE }])
    expect(t.posted[1]).toEqual({ type: 'revisit-mark', keys: FU_KEYS.map((key) => `v|${key}`), on: true, today: TODAY })
    // 받은 뒤 고친 값·더한 줄은 지운다(표는 처음 채운 값으로)
    expect(value('이도윤 진료항목')).toBe('진료')
    expect(names()).toEqual(FU_ORDER)
  })

  it('AC-8603.7: 넣을 날짜를 바꾸면 보내는 day도 그 날이다(정기 주사 tool recall)', async () => {
    const t = setup({ tool: 'recall' })
    await changeDay(t, '2026-12-13')
    await t.user.click(download())
    expect(t.posted).toEqual([{ type: 'revisit-excel', ask: 1, tool: 'recall', day: '2026-12-13', rows: [['임채원', '01000003303', RRN, '58', '', '연골주사', '']] }])
  })

  it('AC-8603.7: 날짜 미정에서 넣은 줄도 표시한다(v|f|…| 열쇠)', async () => {
    const t = setup()
    await insert(t, '오지환')
    await t.user.click(download())
    expect((t.posted[0] as Extract<RevisitRequest, { type: 'revisit-excel' }>).rows.at(-1)).toEqual(['오지환', '01000001201', RRN, '920', '', '진료', ''])
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 5 })
    expect(t.posted[1]).toMatchObject({ type: 'revisit-mark', keys: [...FU_KEYS.map((key) => `v|${key}`), 'v|f|9|920|'], on: true })
  })

  it('AC-9606.3: 다른 도구·다른 요청 번호의 답은 받지 않는다', async () => {
    const t = setup()
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'followup', ok: true, bytes: bytes(), fileName: 'F-U명단_x.xlsx', count: 3 })
    await t.send({ type: 'excel', ask: 7, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 3 })
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-recall', ok: true, bytes: bytes(), fileName: 'x.xlsx', count: 3 })
    await t.send({ type: 'marked', key: 'f|3|587|2026-12-02', ok: false, code: 'E-STORE-FAILED', counts: null })
    expect(saved.calls).toEqual([])
    expect(t.posted).toHaveLength(1)
    expect(panel().queryByText(MARK_FAILED)).toBeNull()
  })

  it('AC-9606.5·AC-9604.8·AC-9606.6: 표시가 되어 줄이 빠지면 빈 상자에 방금 받은 N명 글과 [방금 받은 파일 다시 받기] · [넣음 표시 지우기]다', async () => {
    const t = setup()
    await t.user.click(download())
    const file = bytes()
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: file, fileName: FU_FILE, count: 4 })
    for (const key of FU_KEYS) await t.send({ type: 'marked', key: `v|${key}`, ok: true, counts: null })
    // Worker가 다시 보낸 보기 모양: 넣은 줄의 revisit이 참이다
    const marked = { rows: FU_ROWS.map((row) => (FU_KEYS.includes(row.key) ? { ...row, revisit: true } : row)), undecided: UNDECIDED }
    t.redraw({ view: marked })
    expect(names()).toEqual([])
    expect(panel().getByText(/^새로 넣을 분이 없어요\./).textContent).toBe('새로 넣을 분이 없어요. 방금 받은 4명은 ‘리비짓에 넣음’으로 표시했어요.')
    expect(panel().queryByRole('button', { name: '리비짓 양식으로 받기' })).toBeNull()
    expect(panel().getByText('이미 넣은 5명은 뺐어요')).toBeTruthy()
    // 날짜 미정 칸은 사람이 있으면 그대로다
    expect(panel().getByText('날짜 미정 2명')).toBeTruthy()

    await t.user.click(screen.getByRole('button', { name: '방금 받은 파일 다시 받기' }))
    expect(saved.calls).toEqual([
      { bytes: file, name: FU_FILE },
      { bytes: file, name: FU_FILE },
    ])
    expect(t.posted).toHaveLength(2)

    await t.user.click(screen.getByRole('button', { name: '넣음 표시 지우기' }))
    expect(t.posted[2]).toEqual({ type: 'revisit-mark', keys: FU_KEYS.map((key) => `v|${key}`), on: false, today: TODAY })
    for (const key of FU_KEYS) await t.send({ type: 'marked', key: `v|${key}`, ok: true, counts: null })
    t.redraw({ view: FU_VIEW })
    expect(names()).toEqual(FU_ORDER)
    expect(panel().queryByText(/방금 받은/)).toBeNull()
  })

  it('AC-9606.5: `아직 안 넣은 분만`을 끈 채 받으면 표는 남고 처음 채운 값으로 돌아간다', async () => {
    const t = setup()
    await t.user.click(unsentBox())
    edit('이도윤 진료항목', '도수')
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 5 })
    expect(value('이도윤 진료항목')).toBe('진료')
    expect(names()).toEqual(['김하늘', ...FU_ORDER])
    expect(panel().queryByText(/새로 넣을 분이 없어요/)).toBeNull()
  })

  it('AC-9606.7: 표시 저장이 실패하면 표 위에 다음에 또 나올 수 있다는 줄과 오류 번호다(파일은 받았다)', async () => {
    const t = setup()
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 4 })
    await t.send({ type: 'marked', key: `v|${FU_KEYS[0]}`, ok: true, counts: null })
    for (const key of FU_KEYS.slice(1)) await t.send({ type: 'marked', key: `v|${key}`, ok: false, code: 'E-STORE-FAILED', counts: null })
    expect(saved.calls).toHaveLength(1)
    const line = panel().getByText(MARK_FAILED).closest('p')!
    expect(line.textContent).toContain('오류 번호 E-STORE-FAILED')
  })

  it('AC-9606.7: Worker가 파일을 못 만들면 내려받지도 표시하지도 않고 오류 줄이다. 고친 값은 남는다', async () => {
    const t = setup()
    edit('이도윤 진료항목', '도수')
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: false, code: 'E-PATIENTS-EXCEL' })
    expect(saved.calls).toEqual([])
    expect(t.posted).toHaveLength(1)
    expect(panel().getByText(EXCEL_FAILED).closest('p')!.textContent).toContain('오류 번호 E-PATIENTS-EXCEL')
    expect(value('이도윤 진료항목')).toBe('도수')
    // 다시 누를 수 있다
    expect(download().getAttribute('aria-disabled')).toBeNull()
    await t.user.click(download())
    expect(t.posted[1]).toMatchObject({ type: 'revisit-excel', ask: 2, day: DAY })
  })

  it('AC-9604.8: 고를 줄이 없으면 표·표 아래 대신 빈 상자 `새로 넣을 분이 없어요.`이고, F/U 날짜 미정은 그대로 그린다', () => {
    setup({ view: { rows: [], undecided: UNDECIDED } })
    expect(panel().getByText('새로 넣을 분이 없어요.')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '리비짓 양식으로 받기' })).toBeNull()
    expect(screen.queryByText(/예약시간이 빈 칸은/)).toBeNull()
    expect(names()).toEqual([])
    expect(panel().getByText('날짜 미정 2명')).toBeTruthy()
  })
})

describe('RevisitPanel 받기 단추 자리 (AC-9201.1·AC-9201.2·AC-9201.3·AC-9201.4)', () => {
  it('AC-9201.1: 두 단추는 넣을 날짜 줄 묶음 끝에 있고, 그 뒤 N줄 글 → 차례 글 셋 → 휴대폰 아닌 번호 줄 → 표 → 날짜 미정 차례다. 받기 단추는 하나뿐이다', () => {
    setup()
    const p = panel()
    const date = dateLine()
    const get = download()
    const open = p.getByText('리비짓 열기')
    const hidden = p.getByText('이미 넣은 1명은 뺐어요')
    const row = shared(date, get)
    const count = p.getByText('4줄').closest('p')!
    for (const node of [dayButton(), unsentBox(), hidden, open]) expect(row.contains(node)).toBe(true)
    expect(row.contains(count)).toBe(false)
    const inRow = [date, dayButton(), unsentBox(), hidden, get, open]
    for (let i = 1; i < inRow.length; i++) expect(before(inRow[i - 1]!, inRow[i]!)).toBe(true)
    const items = p.getAllByRole('listitem')
    expect(items).toHaveLength(3)
    const legend = p.getByText('직접 고친 칸').closest('p')!
    const table = p.getAllByRole('table')[0]!
    const undecided = p.getByText('날짜 미정 2명')
    const chain = [row, count, items[0]!, items[2]!, legend, table, undecided]
    for (let i = 1; i < chain.length; i++) expect(before(chain[i - 1]!, chain[i]!)).toBe(true)
    expect(screen.getAllByRole('button', { name: '리비짓 양식으로 받기' })).toHaveLength(1)
    expect(before(undecided, count)).toBe(false)
  })

  it('AC-9201.2: 받기 실패 줄은 N줄 글 뒤 · 차례 글 앞이고 표보다 앞이다', async () => {
    const t = setup()
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: false, code: 'E-PATIENTS-EXCEL' })
    const p = panel()
    const failed = p.getByText(EXCEL_FAILED).closest('p')!
    const count = p.getByText('4줄').closest('p')!
    const table = p.getAllByRole('table')[0]!
    expect(before(count, failed)).toBe(true)
    expect(before(failed, p.getAllByRole('listitem')[0]!)).toBe(true)
    expect(before(failed, table)).toBe(true)
  })

  it('AC-9201.2: 표시 저장 실패 줄과 확인 글도 N줄 글 뒤 · 차례 글 앞 · 표 앞이다', async () => {
    const t = setup()
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 4 })
    await t.send({ type: 'marked', key: `v|${FU_KEYS[0]}`, ok: true, counts: null })
    for (const key of FU_KEYS.slice(1)) await t.send({ type: 'marked', key: `v|${key}`, ok: false, code: 'E-STORE-FAILED', counts: null })
    const p = panel()
    const failed = p.getByText(MARK_FAILED).closest('p')!
    const count = p.getByText(/^\d+줄$/).closest('p')!
    expect(before(count, failed)).toBe(true)
    expect(before(failed, p.getAllByRole('listitem')[0]!)).toBe(true)
    expect(before(failed, p.getAllByRole('table')[0]!)).toBe(true)
    edit(`${names()[0]} 환자명`, '')
    const problem = p.getByText(PROBLEM)
    expect(before(count, problem)).toBe(true)
    expect(before(problem, p.getAllByRole('listitem')[0]!)).toBe(true)
  })

  it('AC-9201.3: 쉬는 날 줄과 넣음 표시 못 불러옴 줄은 넣을 날짜 줄 묶음 바로 뒤, N줄 글 앞이다', async () => {
    const t = setup({ marksLoaded: false })
    await changeDay(t, SUNDAY)
    const p = panel()
    const row = shared(dateLine(), download())
    const off = p.getByText('쉬는 날이에요').closest('p')!
    const blocked = p.getByText(MARKS_BLOCKED).closest('p')!
    const count = p.getByText(/^\d+줄$/).closest('p')!
    expect(row.contains(off) || row.contains(blocked)).toBe(false)
    expect(before(row, off)).toBe(true)
    expect(before(off, blocked)).toBe(true)
    expect(before(blocked, count)).toBe(true)
  })

  it('AC-9201.4: 고른 줄이 없으면 두 단추가 칸 어디에도 없고, 빈 상자 → 날짜 미정 → 받기 실패 줄 차례 그대로다', async () => {
    const t = setup()
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: false, code: 'E-PATIENTS-EXCEL' })
    t.redraw({ view: { rows: [], undecided: UNDECIDED } })
    const p = panel()
    expect(screen.queryByRole('button', { name: '리비짓 양식으로 받기' })).toBeNull()
    expect(p.queryByText('리비짓 열기')).toBeNull()
    const empty = p.getByText('새로 넣을 분이 없어요.')
    const undecided = p.getByText('날짜 미정 2명')
    const failed = p.getByText(EXCEL_FAILED).closest('p')!
    expect(before(empty, undecided)).toBe(true)
    expect(before(undecided, failed)).toBe(true)
  })
})

describe('RevisitPanel 넣음 표시를 못 불러옴 (AC-9604.9)', () => {
  it('AC-9604.9: `아직 안 넣은 분만`은 꺼진 채 막히고 그 아래 글 + 오류 번호 + [다시 불러오기]다', async () => {
    const t = setup({ marksLoaded: false, marksCode: 'E-STORE-BROKEN' })
    expect(unsentBox().checked).toBe(false)
    expect(unsentBox().getAttribute('aria-disabled')).toBe('true')
    await t.user.click(unsentBox())
    expect(unsentBox().checked).toBe(false)
    expect(names()).toEqual(['김하늘', ...FU_ORDER])
    const line = panel().getByText(MARKS_BLOCKED).closest('p')!
    expect(line.textContent).toContain('오류 번호 E-STORE-BROKEN')
    await t.user.click(within(line).getByRole('button', { name: '다시 불러오기' }))
    expect(t.reload).toHaveBeenCalledTimes(1)
  })

  it('AC-9604.9: 번호가 없으면 E-STORE-FAILED다', () => {
    setup({ marksLoaded: false })
    expect(panel().getByText(MARKS_BLOCKED).closest('p')!.textContent).toContain('오류 번호 E-STORE-FAILED')
  })

  it('AC-9604.9: 파일은 받을 수 있고 넣음 표시는 하지 않는다', async () => {
    const t = setup({ marksLoaded: false })
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 5 })
    expect(saved.calls).toHaveLength(1)
    expect(t.posted.map((m) => m.type)).toEqual(['revisit-excel'])
  })
})

const SIX_LABELS = ['진료항목 — F/U 구분이 주사', '진료항목 — F/U 구분이 F/U', '진료항목 — 정기 주사', '예약시간', '담당자', '리비짓 주소 ([리비짓 열기])']
const SIX_KEYS = ['itemFollowup', 'itemInjection', 'itemRecall', 'staff', 'time', 'url']

describe('RevisitPanel 처음 넣는 값 (AC-8604.1·AC-8604.2·AC-8604.3·AC-9607.3·AC-9607.4)', () => {
  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement

  it('AC-8604.1: 접힌 `처음 넣는 값 (이 병원 모든 PC가 같이 써요)` 안에 여섯 칸·[저장]·[저장] 옆 안내 글이 있다. 진료상태·메모 칸은 없다', () => {
    setup()
    const summary = panel().getByText('처음 넣는 값 (이 병원 모든 PC가 같이 써요)')
    expect(summary.tagName).toBe('SUMMARY')
    const detailsEl = summary.closest('details') as HTMLDetailsElement
    expect(detailsEl.open).toBe(false)
    const details = within(detailsEl)
    expect(SIX_LABELS.map((label) => field(label).value)).toEqual(['주사', '진료', '', '', '', ''])
    expect(details.getAllByRole('textbox')).toHaveLength(6)
    expect(details.getAllByRole('textbox').map((input) => input.closest('label')!.firstElementChild!.textContent)).toEqual(SIX_LABELS)
    expect(['진료항목 — 정기 주사', '예약시간', '담당자'].map((label) => field(label).placeholder)).toEqual(['주사 종류 이름', '시간 미정', '비움'])
    expect(details.queryByLabelText('진료상태')).toBeNull()
    expect(details.queryByLabelText('메모')).toBeNull()
    const note = details.getByText(DEFAULTS_NOTE)
    expect(note.parentElement!.contains(details.getByRole('button', { name: '저장' }))).toBe(true)
  })

  it('AC-8604.1: 정기 주사 칸도 같은 여섯 칸이다', () => {
    setup({ tool: 'recall' })
    for (const label of SIX_LABELS) expect(field(label), label).toBeTruthy()
    expect(screen.queryByLabelText('진료상태')).toBeNull()
  })

  it('AC-8604.2·AC-9607.3: 맞는 값이면 여섯 칸만 저장하고 `저장했어요`다', async () => {
    const t = setup()
    fireEvent.change(field('담당자'), { target: { value: '김원장' } })
    fireEvent.change(field('리비짓 주소 ([리비짓 열기])'), { target: { value: 're-visit.kr/abc/hospital/calendar' } })
    await t.user.click(screen.getByRole('button', { name: '저장' }))
    expect(t.saveDefaults).toHaveBeenCalledWith({ ...REVISIT_DEFAULTS, staff: '김원장', url: 're-visit.kr/abc/hospital/calendar' })
    const sent = vi.mocked(t.saveDefaults).mock.calls[0]![0]
    expect(Object.keys(sent).sort()).toEqual(SIX_KEYS)
    expect(await panel().findByText('저장했어요')).toBeTruthy()
  })

  it('AC-8604.3: 진료상태 까닭은 없다 — 진료항목을 비워도 저장한다', async () => {
    const t = setup()
    fireEvent.change(field('진료항목 — F/U 구분이 F/U'), { target: { value: '' } })
    await t.user.click(screen.getByRole('button', { name: '저장' }))
    expect(t.saveDefaults).toHaveBeenCalledWith({ ...REVISIT_DEFAULTS, itemFollowup: '' })
  })

  it.each([
    ['담당자', '가'.repeat(31), '진료항목·담당자는 30자까지예요.'],
    ['진료항목 — F/U 구분이 주사', '가'.repeat(31), '진료항목·담당자는 30자까지예요.'],
    ['진료항목 — 정기 주사', '가'.repeat(31), '진료항목·담당자는 30자까지예요.'],
    ['예약시간', '9시', '예약시간은 14:30처럼 적거나 비워 두세요.'],
    ['리비짓 주소 ([리비짓 열기])', 'https://evil.example.com/x', '리비짓 주소는 re-visit.kr 주소만 넣을 수 있어요.'],
    ['담당자', '010-1234-5678', '전화번호·주민번호·메일 모양은 처음 넣는 값에 넣을 수 없어요.'],
  ])('AC-8604.3: %s = %s 이면 저장하지 않고 까닭 한 줄이다', async (label, text, reason) => {
    const t = setup()
    fireEvent.change(field(label), { target: { value: text } })
    await t.user.click(screen.getByRole('button', { name: '저장' }))
    expect(t.saveDefaults).not.toHaveBeenCalled()
    expect(panel().getByText(reason)).toBeTruthy()
    expect(panel().queryByText('저장했어요')).toBeNull()
  })

  it('AC-9607.3: 저장 실패면 E-PATIENTS-SETTINGS-SAVE 오류 줄이고 고친 값은 칸에 남는다', async () => {
    const t = setup({ saveDefaults: vi.fn(async () => 'E-PATIENTS-SETTINGS-SAVE' as const) })
    fireEvent.change(field('담당자'), { target: { value: '김원장' } })
    await t.user.click(screen.getByRole('button', { name: '저장' }))
    const line = (await panel().findByText(/리비짓 설정을 저장하지 못했어요/)).closest('p')!
    expect(line.textContent).toContain('오류 번호 E-PATIENTS-SETTINGS-SAVE')
    expect(field('담당자').value).toBe('김원장')
    expect(panel().queryByText('저장했어요')).toBeNull()
  })

  it('AC-9607.4: 처음 넣는 값이 바뀌면 직접 고치지 않은 칸만 새 값을 따르고 고친 칸은 그대로다', () => {
    const t = setup()
    edit('이도윤 진료항목', '도수')
    t.redraw({ defaults: { ...REVISIT_DEFAULTS, itemFollowup: '재진', time: '10:00', staff: '김원장' } })
    expect(value('이도윤 예약시간')).toBe('10:00')
    expect(value('이도윤 담당자')).toBe('김원장')
    expect(value('이도윤 진료항목')).toBe('도수')
    expect(value('박서준 진료항목')).toBe('재진')
    expect(box('이도윤 진료항목').className).toMatch(/\bbg-accent-soft\b/)
    expect(box('박서준 진료항목').className).not.toMatch(/\bbg-accent-soft\b/)
  })

  it('AC-9607.4: 저장해 바뀐 값이 칸에 다시 채워진다(https를 붙인 주소)', () => {
    const t = setup()
    t.redraw({ defaults: { ...REVISIT_DEFAULTS, url: 'https://re-visit.kr/abc/hospital/calendar' } })
    expect(field('리비짓 주소 ([리비짓 열기])').value).toBe('https://re-visit.kr/abc/hospital/calendar')
  })
})

describe('RevisitPanel [리비짓 열기] (AC-9607.5)', () => {
  it('AC-9607.5: 저장한 주소가 있으면 새 창 링크이고 주소는 저장한 값 그대로다', () => {
    setup({ defaults: { ...REVISIT_DEFAULTS, url: 'https://re-visit.kr/abc/hospital/calendar' } })
    const link = panel().getByRole('link', { name: '리비짓 열기' })
    expect(link.getAttribute('href')).toBe('https://re-visit.kr/abc/hospital/calendar')
    expect(link.getAttribute('target')).toBe('_blank')
    expect(link.getAttribute('rel')).toBe('noopener noreferrer')
  })

  it('AC-9607.5: 주소가 비어 있으면 aria-disabled이고 링크가 아니다', () => {
    setup()
    expect(panel().queryByRole('link', { name: '리비짓 열기' })).toBeNull()
    const open = panel().getByText('리비짓 열기').closest('[aria-disabled]')!
    expect(open.getAttribute('aria-disabled')).toBe('true')
    expect(open.getAttribute('href')).toBeNull()
  })

  it('AC-9607.5: 처음 넣는 값의 주소 칸만 고치고 저장하지 않으면 링크는 그대로 저장한 값이다', () => {
    setup({ defaults: { ...REVISIT_DEFAULTS, url: 'https://re-visit.kr/abc' } })
    fireEvent.change(screen.getByLabelText('리비짓 주소 ([리비짓 열기])'), { target: { value: 're-visit.kr/other' } })
    expect(panel().getByRole('link', { name: '리비짓 열기' }).getAttribute('href')).toBe('https://re-visit.kr/abc')
  })
})

// ── 울타리(AC-9608.1·AC-9605.2·AC-8604.2): 진짜 useRevisitSettings + Supabase 흉내로 처음부터 끝까지 해 보고 나간 것을 본다 ──
function WithSettings(props: Omit<Extract<PanelProps, { tool: 'followup' }>, 'settings'>) {
  const settings = useRevisitSettings()
  if (settings.state !== 'ready') return null
  return <RevisitPanel {...props} settings={settings} />
}

describe('RevisitPanel 울타리 (AC-9608.1·AC-9605.2·AC-8604.2)', () => {
  it('AC-9608.1·AC-9605.2·AC-8604.2: 고치기·더하기·날짜 바꾸기·받기·표시·처음 넣는 값 저장을 다 해도 서버·브라우저 저장소로 환자 값이 가지 않고, 저장은 여섯 칸 + v뿐이다', async () => {
    // 옛 칸(status·memo)이 남은 저장 값: 읽을 때 버리고 저장할 때 보내지 않는다
    sb.row = { enabled: true, defaults: { v: 1, status: '예약 확정', memo: '옛 메모' } }
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const fetchSpy = vi.fn()
    vi.stubGlobal('fetch', fetchSpy)
    const listeners = new Set<(message: RevisitReply) => void>()
    const posted: RevisitRequest[] = []
    render(
      <WithSettings
        tool="followup"
        view={FU_VIEW}
        today={TODAY}
        marksLoaded
        closed={null}
        post={(message) => void posted.push(message)}
        listen={(listener) => {
          listeners.add(listener)
          return () => void listeners.delete(listener)
        }}
        reload={() => {}}
        onClose={() => {}}
      />,
    )
    const user = userEvent.setup()
    await screen.findByRole('region', { name: '리비짓 캘린더용 엑셀' })
    await user.click(dayButton())
    fireEvent.change(dayInput(), { target: { value: SUNDAY } })
    fireEvent.change(dayInput(), { target: { value: DAY } })
    edit('이도윤 진료항목', '전화 먼저')
    await user.click(screen.getByRole('button', { name: '줄 더하기' }))
    edit('새 줄 환자명', '추가분')
    edit('추가분 전화번호', '01055550001')
    edit('추가분 예약시간', '10:30')
    await user.click(screen.getByRole('button', { name: '최유나 줄 빼기' }))
    fireEvent.change(screen.getByLabelText('담당자'), { target: { value: '김원장' } })
    await user.click(screen.getByRole('button', { name: '저장' }))
    await screen.findByText('저장했어요')
    await user.click(download())
    await act(() => {
      for (const listener of [...listeners]) listener({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 4 })
    })

    const upserts = sb.calls.filter((call) => (call as unknown[])[0] === 'upsert')
    expect(upserts).toEqual([['upsert', { defaults: { v: 1, ...REVISIT_DEFAULTS, staff: '김원장' } }, { onConflict: 'hospital_id' }]])
    const sent = JSON.stringify(sb.calls)
    for (const secret of ['이도윤', '박서준', '정민호', '최유나', '한소율', '추가분', '오지환', '010', '0000', '1103', '5555', '587', '0076', '3120', '전화 먼저', 'status', 'memo', '옛 메모']) {
      expect(sent, secret).not.toContain(secret)
    }
    expect(setItem).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    // 도우미로 가는 것은 Worker를 거치는 두 메시지뿐이다(고친 값 저장 같은 다른 메시지가 없다)
    expect(posted.map((m) => m.type)).toEqual(['revisit-excel', 'revisit-mark'])
    expect(posted[0]).toMatchObject({ day: DAY })
  })
})

// ── 구글 예약 명단 칸(spec revisit-gcal REQ-9005, 시안 docs/mockups/revisit-gcal ?s=gcal·gbad·gdone) ──
// 가짜 도구: 시험이 gcal-view 모양(view)·상태(state)를 직접 넘긴다. 이름·전화·차트번호·예약은 모두 지어낸 값이다
const COLUMNS = ['환자명', '전화번호', '주민등록번호', '차트번호', '예약시간', '진료항목', '담당자']
const cellsIn = (name: string) => COLUMNS.map((c) => value(`${name} ${c}`))
const phoneCell = (name: string) => box(`${name} 전화번호`).closest('td')!
const legend = () => panel().queryByText('직접 고친 칸')?.closest('p') ?? null
const GC_KEYS = ['v|g|20261202|1042', 'v|g|20261202|2213', 'v|g|20261202|#appt-9', 'v|g|20261202|3388']

describe('RevisitPanel 구글 예약 칸 머리·넣을 날짜 (AC-9005.1·AC-9005.2)', () => {
  it('AC-9005.1: 구글 예약 칸은 늘 펼쳐져 있고 [닫기]가 없으며 설명은 구글 예약 글이다', () => {
    const t = setup({ tool: 'gcal' })
    const p = panel()
    expect(p.getByRole('heading', { level: 3, name: '리비짓 캘린더용 엑셀' })).toBeTruthy()
    expect(p.getByText(GC_DESC)).toBeTruthy()
    expect(p.queryByRole('button', { name: '닫기' })).toBeNull()
    expect(t.container.querySelector('section')!.hidden).toBe(false)
  })

  it('AC-9005.2: 넣을 날짜 줄은 F/U 칸과 같고 `이미 넣은 N명은 뺐어요` 뒤에 `취소한 예약 N건은 뺐어요`, 그 뒤 오른쪽 끝 받기 단추 둘이다', () => {
    setup({ tool: 'gcal' })
    const p = panel()
    expect(dateLine().textContent).toBe('넣을 날짜 12월 2일 (수)')
    expect(dayButton().getAttribute('aria-expanded')).toBe('false')
    expect(unsentBox().checked).toBe(true)
    const hidden = p.getByText('이미 넣은 1명은 뺐어요')
    const cancelled = p.getByText('취소한 예약 1건은 뺐어요')
    const open = p.getByText('리비짓 열기')
    const row = shared(dateLine(), download())
    const inRow = [dateLine(), dayButton(), unsentBox(), hidden, cancelled, download(), open]
    for (const node of inRow) expect(row.contains(node)).toBe(true)
    for (let i = 1; i < inRow.length; i++) expect(before(inRow[i - 1]!, inRow[i]!)).toBe(true)
    expect(row.contains(p.getByText('4줄'))).toBe(false)
    expect(names()).toEqual(GC_ORDER)
  })

  it('AC-9005.2: 뺀 사람이 없으면 취소 수 글은 체크 상자 바로 뒤이고, 취소한 예약이 없으면 그 글이 없다', () => {
    const t = setup({ tool: 'gcal', view: { ...GC_VIEW, rows: GC_ROWS.filter((r) => !r.revisit), cancelled: 2 } })
    const p = panel()
    expect(p.queryByText(/이미 넣은/)).toBeNull()
    const cancelled = p.getByText('취소한 예약 2건은 뺐어요')
    expect(cancelled.previousElementSibling!.contains(unsentBox())).toBe(true)
    expect(before(cancelled, download())).toBe(true)
    t.redraw({ view: { ...GC_VIEW, cancelled: 0 } })
    expect(p.queryByText(/취소한 예약/)).toBeNull()
  })

  it('AC-9005.2: `아직 안 넣은 분만`을 끄면 넣은 분도 받은 차례대로 나오고 뺀 수 글이 없다(취소 수는 그대로)', async () => {
    const t = setup({ tool: 'gcal' })
    await t.user.click(unsentBox())
    expect(names()).toEqual(['김하늘', '박서준', '윤채원', '강민재', '임태오'])
    expect(panel().queryByText(/이미 넣은/)).toBeNull()
    expect(panel().getByText('취소한 예약 1건은 뺐어요')).toBeTruthy()
  })

  it('AC-9005.2·AC-9002.5: 넣을 날짜를 바꾸면(날짜일 때만) 그 날짜를 도구에 알리고, 그날 줄이 올 때까지 읽는 중이다. 고친 값은 지운다', async () => {
    const t = setup({ tool: 'gcal' })
    edit('김하늘 진료항목', '도수')
    await changeDay(t, '2026-12-03')
    expect(t.onDayChange.mock.calls).toEqual([['2026-12-03']])
    expect(panel().getByRole('status').textContent).toBe(GC_LOADING)
    expect(names()).toEqual([])
    fireEvent.change(dayInput(), { target: { value: '' } })
    expect(t.onDayChange).toHaveBeenCalledTimes(1)
    t.redraw({ view: { ...GC_VIEW, day: '2026-12-03', rows: [gc('g|20261203|1042', '1042', '김하늘', '010-0000-1101', '09:00', '도수', '09:00 도수 50분')], cancelled: 0 } })
    expect(names()).toEqual(['김하늘'])
    expect(value('김하늘 진료항목')).toBe('도수')
    expect(box('김하늘 진료항목').className).not.toMatch(/\bbg-accent-soft\b/)
    expect(panel().queryByRole('status')).toBeNull()
  })
})

describe('RevisitPanel 구글 예약 7칸·번호 못 찾음·F/U에도 있음 (AC-9005.3·AC-9005.4·AC-9005.5)', () => {
  it('AC-9005.3: 7칸은 환자명·숫자만 전화·930710-1·차트번호·가장 이른 시간·예약 종류 이름·처음 넣는 담당자다(처음 넣는 예약시간·진료항목은 쓰지 않음). 처음 값이라 파란 칸이 아니다', () => {
    setup({ tool: 'gcal', defaults: { ...REVISIT_DEFAULTS, time: '09:30', itemFollowup: '일반 진료', itemInjection: '주사 치료', staff: '김원장' } })
    expect(cellsIn('김하늘')).toEqual(['김하늘', '01000001101', RRN, '1042', '10:00', '도수, 충격파', '김원장'])
    expect(cellsIn('강민재')).toEqual(['강민재', '', RRN, '', '15:00', '도수', '김원장'])
    expect(cellsIn('임태오')).toEqual(['임태오', '020003388', RRN, '3388', '17:30', '도수', '김원장'])
    for (const c of COLUMNS) expect(box(`김하늘 ${c}`).className, c).not.toMatch(/\bbg-accent-soft\b/)
  })

  it('AC-9005.3: 표는 7칸 · `구글 예약 (파일에 안 들어감)`(고칠 수 없음) · 빼기이고 차트번호 자리 글은 `신환`이다', () => {
    setup({ tool: 'gcal' })
    const table = within(panel().getAllByRole('table')[0]!)
    expect(table.getAllByRole('columnheader').map((th) => th.textContent)).toEqual([...COLUMNS, '구글 예약 (파일에 안 들어감)', '빼기'])
    const note = panel().getByText('10:00 도수 50분 (김) · 10:30 충격파 20분 (박)')
    expect(note.tagName).toBe('TD')
    expect(note.closest('tr')!.contains(box('김하늘 환자명'))).toBe(true)
    expect(within(note).queryByRole('textbox')).toBeNull()
    expect(box('강민재 차트번호').placeholder).toBe('신환')
    expect(['주민등록번호', '예약시간', '담당자'].map((c) => box(`강민재 ${c}`).placeholder)).toEqual(['', '시간 미정', '비움'])
  })

  it('AC-9005.3: [줄 더하기] 줄은 예약시간·담당자 = 처음 넣는 값, 주민등록번호 930710-1, 차트번호 자리 글 `신환`이다', async () => {
    const t = setup({ tool: 'gcal', defaults: { ...REVISIT_DEFAULTS, time: '09:30', staff: '김원장' } })
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    expect(names()).toEqual([...GC_ORDER, ''])
    expect(cellsIn('새 줄')).toEqual(['', '', RRN, '', '09:30', '', '김원장'])
    expect(box('새 줄 차트번호').placeholder).toBe('신환')
  })

  it('AC-9005.4: Worker가 번호를 못 찾은 줄은 빨간 칸 `번호 못 찾음`(줄표·빈칸만 있어도)이고, 번호를 넣으면 휴대폰 검사만 남는다', () => {
    setup({ tool: 'gcal' })
    expect(box('강민재 전화번호').getAttribute('aria-invalid')).toBe('true')
    expect(phoneCell('강민재').className).toMatch(/\bbg-negative-soft\b/)
    expect(within(phoneCell('강민재')).getByText('번호 못 찾음')).toBeTruthy()
    expect(within(phoneCell('강민재')).queryByText('휴대폰 아님')).toBeNull()
    edit('강민재 전화번호', ' - ')
    expect(within(phoneCell('강민재')).getByText('번호 못 찾음')).toBeTruthy()
    edit('강민재 전화번호', '02-123-4567')
    expect(within(phoneCell('강민재')).queryByText('번호 못 찾음')).toBeNull()
    expect(within(phoneCell('강민재')).getByText('휴대폰 아님')).toBeTruthy()
    edit('강민재 전화번호', '010-1234-5678')
    expect(within(phoneCell('강민재')).queryByText('휴대폰 아님')).toBeNull()
    expect(box('강민재 전화번호').getAttribute('aria-invalid')).toBeNull()
  })

  it('AC-9005.4: 번호를 찾은 줄·[줄 더하기] 줄의 빈 전화는 `번호 못 찾음`이 아니라 `휴대폰 아님`이다', async () => {
    const t = setup({ tool: 'gcal' })
    edit('박서준 전화번호', '')
    expect(within(phoneCell('박서준')).getByText('휴대폰 아님')).toBeTruthy()
    expect(within(phoneCell('박서준')).queryByText('번호 못 찾음')).toBeNull()
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    expect(within(phoneCell('새 줄')).getByText('휴대폰 아님')).toBeTruthy()
    expect(within(phoneCell('새 줄')).queryByText('번호 못 찾음')).toBeNull()
  })

  it('AC-9005.5: fu가 참인 줄은 환자명 칸 입력 아래 노란 칩 `F/U에도 있음`이고 이름을 고쳐도 남는다', () => {
    setup({ tool: 'gcal' })
    const chipIn = (name: string) => within(box(`${name} 환자명`).closest('td')!).queryByText('F/U에도 있음')
    expect(chipIn('김하늘')!.className).toMatch(/\bbg-warning-soft\b/)
    expect(chipIn('박서준')).toBeNull()
    edit('김하늘 환자명', '김하늘님')
    expect(chipIn('김하늘님')).toBeTruthy()
    expect(within(panel().getAllByRole('table')[0]!).getAllByText('F/U에도 있음')).toHaveLength(1)
  })
})

describe('RevisitPanel 구글 예약 알림 줄·처음 넣는 값 안내 (AC-9005.6·AC-9005.7)', () => {
  it('AC-9005.6: 알림 줄은 휴대폰이 아닌 번호 · 번호 못 찾은 분 · F/U에도 있음 설명 · 직접 고친 칸 차례이고 차례 글 뒤 · 표 앞이다', () => {
    setup({ tool: 'gcal' })
    const line = legend()!
    expect(line.textContent).toBe(`휴대폰이 아닌 번호 1명 — 카톡이 못 가요비트에서 번호를 못 찾은 분 1명 — 번호를 넣거나 빼 주세요F/U에도 있음${FU_LEGEND}직접 고친 칸`)
    expect(within(line).getByText('F/U에도 있음').className).toMatch(/\bbg-warning-soft\b/)
    const items = panel().getAllByRole('listitem')
    expect(before(items[2]!, line)).toBe(true)
    expect(before(line, panel().getAllByRole('table')[0]!)).toBe(true)
  })

  it('AC-9005.6: 번호를 넣으면 못 찾은 분 수가 줄고, 휴대폰 아닌 번호를 넣으면 휴대폰 아님 수로 센다', () => {
    setup({ tool: 'gcal' })
    edit('강민재 전화번호', '02-123-4567')
    expect(legend()!.textContent).toBe(`휴대폰이 아닌 번호 2명 — 카톡이 못 가요F/U에도 있음${FU_LEGEND}직접 고친 칸`)
  })

  it('AC-9005.6: F/U에도 있음 줄만 있으면 그 설명과 직접 고친 칸뿐이고, 셋 다 없으면 알림 줄이 없다', () => {
    const t = setup({ tool: 'gcal', view: { ...GC_VIEW, rows: [GC_ROWS[0]!] } })
    expect(legend()!.textContent).toBe(`F/U에도 있음${FU_LEGEND}직접 고친 칸`)
    t.redraw({ view: { ...GC_VIEW, rows: [GC_ROWS[1]!] } })
    expect(legend()).toBeNull()
    expect(panel().queryByText(/휴대폰이 아닌 번호|비트에서 번호를|같은 날 F\/U 명단/)).toBeNull()
  })

  it('AC-9005.7: 구글 예약 칸의 처음 넣는 값은 여섯 칸·[저장]이 같고 안내 글 끝에 구글 예약 진료항목 글이 붙는다', () => {
    setup({ tool: 'gcal' })
    const detailsEl = panel().getByText('처음 넣는 값 (이 병원 모든 PC가 같이 써요)').closest('details')!
    const details = within(detailsEl)
    expect(details.getAllByRole('textbox').map((input) => input.closest('label')!.firstElementChild!.textContent)).toEqual(SIX_LABELS)
    const note = details.getByText(DEFAULTS_NOTE + GC_NOTE_TAIL)
    expect(note.parentElement!.contains(details.getByRole('button', { name: '저장' }))).toBe(true)
  })

  it.each(['followup', 'recall'] as const)('AC-9005.7: %s 칸의 처음 넣는 값 안내 글에는 구글 예약 글이 없다', (tool) => {
    setup({ tool })
    expect(panel().getByText(DEFAULTS_NOTE)).toBeTruthy()
    expect(panel().queryByText(/구글 예약의 진료항목/)).toBeNull()
  })
})

describe('RevisitPanel 구글 예약 받기·표시 (AC-9005.8)', () => {
  it('AC-9005.8: 차례 글 1의 파일 이름은 리비짓_예약_{넣을 날짜}.xlsx이다', () => {
    setup({ tool: 'gcal' })
    expect(panel().getAllByRole('listitem').map((li) => li.textContent)).toEqual(steps(GC_FILE, '12월 2일 (수)'))
  })

  it('AC-9005.8: 받기는 revisit-excel(tool gcal, day, 7칸)을 보내고, 답(revisit-gcal)을 내려받은 뒤 Worker가 준 줄만 v|g| 표시한다. 받은 뒤 상자·다시 받기·표시 지우기는 F/U와 같다', async () => {
    const t = setup({ tool: 'gcal', defaults: { ...REVISIT_DEFAULTS, staff: '김원장' } })
    // 번호 못 찾은 줄이 있으면 막힌다
    expect(download().getAttribute('aria-disabled')).toBe('true')
    await t.user.click(download())
    expect(t.posted).toEqual([])
    edit('강민재 전화번호', '010-2222-0009')
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    edit('새 줄 환자명', '추가분')
    edit('추가분 전화번호', '01055550001')
    edit('추가분 예약시간', '16:00')
    await t.user.click(download())
    expect(t.posted).toEqual([
      {
        type: 'revisit-excel',
        ask: 1,
        tool: 'gcal',
        day: DAY,
        rows: [
          ['김하늘', '01000001101', RRN, '1042', '10:00', '도수, 충격파', '김원장'],
          ['박서준', '01000001102', RRN, '2213', '11:00', '충격파', '김원장'],
          ['강민재', '010-2222-0009', RRN, '', '15:00', '도수', '김원장'],
          ['임태오', '020003388', RRN, '3388', '17:30', '도수', '김원장'],
          ['추가분', '01055550001', RRN, '', '16:00', '', '김원장'],
        ],
      },
    ])
    // 다른 도구의 답은 받지 않는다
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 5 })
    expect(saved.calls).toEqual([])
    const file = bytes()
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-gcal', ok: true, bytes: file, fileName: GC_FILE, count: 5 })
    expect(saved.calls).toEqual([{ bytes: file, name: GC_FILE }])
    expect(t.posted[1]).toEqual({ type: 'revisit-mark', keys: GC_KEYS, on: true, today: TODAY })
    for (const key of GC_KEYS) await t.send({ type: 'marked', key, ok: true, counts: null })
    // Worker가 다시 보낸 gcal-view: 넣은 줄의 revisit이 참이다
    t.redraw({ view: { ...GC_VIEW, rows: GC_ROWS.map((r) => ({ ...r, revisit: true })) } })
    expect(names()).toEqual([])
    expect(panel().getByText(/^새로 넣을 분이 없어요\./).textContent).toBe('새로 넣을 분이 없어요. 방금 받은 5명은 ‘리비짓에 넣음’으로 표시했어요.')
    expect(panel().getByText('이미 넣은 5명은 뺐어요')).toBeTruthy()
    await t.user.click(screen.getByRole('button', { name: '방금 받은 파일 다시 받기' }))
    expect(saved.calls).toEqual([
      { bytes: file, name: GC_FILE },
      { bytes: file, name: GC_FILE },
    ])
    await t.user.click(screen.getByRole('button', { name: '넣음 표시 지우기' }))
    expect(t.posted.at(-1)).toEqual({ type: 'revisit-mark', keys: GC_KEYS, on: false, today: TODAY })
  })
})

describe('RevisitPanel 구글 예약 읽는 중·실패 (AC-9005.9)', () => {
  it.each<[string, GcalState, RevisitGcalView | null]>([
    ['받기·읽기·Worker 답 기다림', 'loading', GC_VIEW],
    ['아직 줄이 없음', 'ready', null],
    ['받은 줄의 날짜가 넣을 날짜와 다름', 'ready', { ...GC_VIEW, day: '2026-12-03' }],
  ])('AC-9005.9: 읽는 중(%s)이면 넣을 날짜 줄 아래 몸통은 `예약을 불러오는 중이에요` 한 줄이고 받기 단추·N줄·표·빈 상자가 없다', (_, gcalState, view) => {
    setup({ tool: 'gcal', gcalState, view })
    const p = panel()
    const status = p.getByRole('status')
    expect(status.textContent).toBe(GC_LOADING)
    expect(before(dateLine(), status)).toBe(true)
    expect(p.queryByRole('button', { name: '리비짓 양식으로 받기' })).toBeNull()
    expect(p.queryByText('리비짓 열기')).toBeNull()
    expect(p.queryByText(/^\d+줄$/)).toBeNull()
    expect(p.queryByRole('table')).toBeNull()
    expect(p.queryByText(/새로 넣을 분이 없어요/)).toBeNull()
    expect(p.queryByRole('button', { name: '줄 더하기' })).toBeNull()
    expect(p.queryByText(/취소한 예약|이미 넣은/)).toBeNull()
    expect(dateLine().textContent).toBe('넣을 날짜 12월 2일 (수)')
    expect(p.getByText('처음 넣는 값 (이 병원 모든 PC가 같이 써요)')).toBeTruthy()
  })

  it('AC-9005.9: 실패면 몸통은 role=alert 상자(글 + [다시 불러오기])이고 누르면 도구의 onRetry다. 넣을 날짜 줄·처음 넣는 값은 그대로다', async () => {
    const t = setup({ tool: 'gcal', gcalState: 'failed' })
    const p = panel()
    const alert = p.getByRole('alert')
    expect(within(alert).getByText(GC_FAILED)).toBeTruthy()
    expect(before(dateLine(), alert)).toBe(true)
    expect(p.queryByRole('status')).toBeNull()
    expect(p.queryByRole('button', { name: '리비짓 양식으로 받기' })).toBeNull()
    expect(p.queryByRole('table')).toBeNull()
    expect(p.queryByText(/새로 넣을 분이 없어요/)).toBeNull()
    expect(p.getByText('처음 넣는 값 (이 병원 모든 PC가 같이 써요)')).toBeTruthy()
    await t.user.click(within(alert).getByRole('button', { name: '다시 불러오기' }))
    expect(t.onRetry).toHaveBeenCalledTimes(1)
  })

  it('AC-9005.9: 그날 줄이 없으면(다 읽음) 지금 빈 상자 `새로 넣을 분이 없어요.`와 [줄 더하기]이고 취소 수는 그대로다', () => {
    setup({ tool: 'gcal', view: { ...GC_VIEW, rows: [] } })
    expect(panel().getByText('새로 넣을 분이 없어요.')).toBeTruthy()
    expect(panel().getByRole('button', { name: '줄 더하기' })).toBeTruthy()
    expect(panel().getByText('취소한 예약 1건은 뺐어요')).toBeTruthy()
    expect(panel().queryByRole('status')).toBeNull()
  })
})

describe('RevisitPanel 세 칸 공통 — 주민등록번호·차례 글·전화번호 막기 (AC-9006.1·AC-9006.2·AC-9006.3·AC-9006.4)', () => {
  it.each(['followup', 'recall', 'gcal'] as const)('AC-9006.1: %s 칸의 모든 줄(명단·날짜 미정·줄 더하기) 주민등록번호는 930710-1이고 자리 글이 없으며 파란 칸이 아니다. 고칠 수 있다', async (tool) => {
    const t = setup({ tool })
    if (tool === 'followup') await insert(t, '오지환')
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    const rrn = () => screen.queryAllByRole('textbox').filter((input) => / 주민등록번호$/.test(input.getAttribute('aria-label') ?? '')) as HTMLInputElement[]
    expect(rrn().length).toBe(names().length)
    for (const input of rrn()) {
      expect(input.value).toBe(RRN)
      expect(input.placeholder).toBe('')
      expect(input.className).not.toMatch(/\bbg-accent-soft\b/)
    }
    const first = rrn()[0]!.getAttribute('aria-label')!
    edit(first, '900101-2')
    expect(value(first)).toBe('900101-2')
    expect(box(first).className).toMatch(/\bbg-accent-soft\b/)
  })

  it.each([
    ['followup', FU_FILE],
    ['recall', '리비짓_정기주사_2026-12-02.xlsx'],
    ['gcal', GC_FILE],
  ] as const)('AC-9006.2: %s 칸 차례 글 3은 주민등록번호 930710-1 글이다', (tool, file) => {
    setup({ tool })
    const items = panel().getAllByRole('listitem')
    expect(items.map((li) => li.textContent)).toEqual(steps(file, '12월 2일 (수)'))
    expect(items[2]!.textContent).toBe('3. 주민등록번호 칸에는 리비짓 양식 예시 930710-1이 들어가요(실제 번호가 아니에요).')
  })

  it.each([
    ['followup', '박서준'],
    ['recall', '배수아'],
    ['gcal', '박서준'],
  ] as const)('AC-9006.3: %s 칸에서 전화번호가 비었거나 줄표·빈칸뿐이면 빨간 칸이고 받기가 막히며 확인 글이다. 휴대폰이 아닌 번호는 막지 않는다', async (tool, who) => {
    const t = setup({ tool })
    if (tool === 'gcal') edit('강민재 전화번호', '01022220009')
    expect(download().getAttribute('aria-disabled')).toBeNull()
    expect(panel().queryByText(PROBLEM)).toBeNull()
    for (const blank of ['', ' - ', '--']) {
      edit(`${who} 전화번호`, blank)
      expect(box(`${who} 전화번호`).getAttribute('aria-invalid'), blank).toBe('true')
      expect(phoneCell(who).className).toMatch(/\bbg-negative-soft\b/)
      expect(download().getAttribute('aria-disabled')).toBe('true')
      expect(panel().getByText(PROBLEM)).toBeTruthy()
    }
    await t.user.click(download())
    expect(t.posted).toEqual([])
    edit(`${who} 전화번호`, '02-000-1234')
    expect(download().getAttribute('aria-disabled')).toBeNull()
    expect(panel().queryByText(PROBLEM)).toBeNull()
  })

  it('AC-9006.3: [줄 더하기] 줄도 전화번호가 비면 받기를 막고, 번호를 넣으면 풀린다', async () => {
    const t = setup()
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    edit('새 줄 환자명', '추가분')
    expect(box('추가분 전화번호').getAttribute('aria-invalid')).toBe('true')
    expect(download().getAttribute('aria-disabled')).toBe('true')
    edit('추가분 전화번호', '01055550001')
    expect(download().getAttribute('aria-disabled')).toBeNull()
  })

  it.each([
    ['followup', FU_DESC, '원장님이 쓴 말 (파일에 안 들어감)', '박서준', 1],
    ['recall', RC_DESC, '근거 문구 (파일에 안 들어감)', '배수아', 0],
  ] as const)('AC-9006.4: %s 칸은 [닫기]·설명·글 칸 머리·차트번호 자리 글 없음·안내 글·빈 전화도 휴대폰 아님으로 세는 알림 줄이 그대로다', (tool, desc, head, who, bad) => {
    setup({ tool })
    const p = panel()
    expect(p.getByRole('button', { name: '닫기' })).toBeTruthy()
    expect(p.getByText(desc)).toBeTruthy()
    expect(p.getByRole('columnheader', { name: head })).toBeTruthy()
    expect(box(`${who} 차트번호`).placeholder).toBe('')
    expect(p.getByText(DEFAULTS_NOTE)).toBeTruthy()
    expect(p.queryByText(/취소한 예약|번호 못 찾음|F\/U에도 있음|비트에서 번호를/)).toBeNull()
    edit(`${who} 전화번호`, '')
    expect(within(phoneCell(who)).getByText('휴대폰 아님')).toBeTruthy()
    expect(legend()!.textContent).toBe(`휴대폰이 아닌 번호 ${bad + 1}명 — 카톡이 못 가요직접 고친 칸`)
  })
})
