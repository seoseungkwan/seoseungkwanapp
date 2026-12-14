// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_TEMPLATES as KAKAO_TEMPLATES } from '@/lib/kakao/template'
import { DEFAULT_TEMPLATES } from '@/lib/patientMessages/defaults'
import { fillClinic, fillTemplate, NO_CLINIC_INFO, type ClinicInfo } from '@/lib/patientMessages/fill'
import { REVISIT_DEFAULTS, type ClosedInfo } from '@/lib/patients/revisit'
import { addLate } from '@/lib/storage/kakao'
import type { RecallCoverage, RecallFilters, RecallRow, RecallView } from '@/types/patients'
import { filterRecall } from '@/workers/patients/jobs'
import type { KakaoSetup } from './KakaoPanel'
import { RecallTool } from './RecallTool'
import type { ToolReply, ToolRequest } from './usePatientsWorker'
import type { RevisitSettings } from './useRevisitSettings'

// 정기 주사 문자 명단 도구(AC-612.1~612.4, 목업 rcTool · spec kakao-alimtalk REQ-11321, 시안 ?s=pick|pickon|picksend|pickdone).
// 가짜 Worker: filter는 진짜 filterRecall로 답하고(화면은 거르지 않는다), 표시(recall-mark) 답은 시험이 정한다.
// 이름·전화는 모두 지어낸 것이다

const sb = vi.hoisted(() => ({ result: { data: [] as unknown[] | null, error: null as unknown }, reads: 0, gate: null as Promise<void> | null }))
vi.mock('@/lib/supabase/browser', () => ({
  supabaseBrowser: () => ({
    from: () => ({
      select: () => ({
        order: () => ({
          order: async () => {
            sb.reads += 1
            if (sb.gate) await sb.gate
            return sb.result
          },
        }),
      }),
    }),
  }),
}))

// [엑셀로 받기]·[리비짓 양식으로 받기]의 내려받기(spec patients-excel AC-9601.3). saveFile 자체는 saveFile.test.ts
const saved = vi.hoisted(() => ({ calls: [] as { bytes: ArrayBuffer; name: string }[] }))
vi.mock('./saveFile', () => ({
  saveFile: (bytes: ArrayBuffer, name: string) => {
    saved.calls.push({ bytes, name })
  },
}))

// [카톡 보내기](spec kakao-alimtalk REQ-11321)의 저장 층. 요청 글자 전체는 RecallKakao.test.tsx가 본다
vi.mock('@/lib/storage/kakao', () => ({ addLate: vi.fn(), addOne: vi.fn(), listDayPeople: vi.fn(), loadKakao: vi.fn() }))

// 환자 줄 부품을 비워 도구 몸통에 환자 값이 남지 않는지 본다
const stub = vi.hoisted(() => ({ rows: false, pickAll: null as ((on: boolean) => void) | null }))
vi.mock('./rows/RecallRows', async (importOriginal) => {
  const real = await importOriginal<typeof import('./rows/RecallRows')>()
  const { createElement } = await import('react')
  return {
    ...real,
    RecallRows: (props: Parameters<typeof real.RecallRows>[0]) => {
      stub.pickAll = props.onPickAll
      return stub.rows ? null : createElement(real.RecallRows, props)
    },
  }
})

const TODAY = '2026-11-04' // 수요일
const TOMORROW = '2026-11-05'
const TOMORROW_LABEL = '11월 5일 (목)'
const IN_30 = '2026-12-04'
const EMPTY = '이 기간에 주사 날짜가 다가온 분이 없어요. 기간을 넓혀 보세요.'
const HELP = '처음에는 오늘부터 30일 뒤까지예요 · 지난 예정: 주사 날짜가 지났는데 아직 안 오신 분'
const STORE_FAILED = '기록을 이 PC에 저장하지 못했어요. 명단은 그대로 볼 수 있어요.'
const COPY_FAILED = '복사하지 못했어요. 다시 눌러 주세요. 계속되면 크롬에서 이 사이트의 클립보드 쓰기를 허용해 주세요.'
const TPL_FAILED = '문자 문구를 불러오지 못해 [문구 복사]를 쓸 수 없어요.'
const NO_NUMBERS = '복사할 번호가 없어요. 모두 번호 없는 분이에요.'
const TPL_INJECTION = { id: 'a', kind: 'injection', name: '주사 알림', body: '주사 글\n<<DATE>>', sort_order: 1 }
const TPL_INJECTION_2 = { id: 'c', kind: 'injection', name: '주사 알림 둘', body: '둘째 글\n<<DATE>>', sort_order: 2 }
const TPL_FOLLOWUP = { id: 'b', kind: 'followup', name: '진료 알림', body: '진료 글\n<<DATE>>', sort_order: 0 }

const row = (name: string, due: string, status: string, over: Partial<RecallRow> = {}): RecallRow => ({
  key: `r|cartilage|c-${name}|${due}`,
  ruleId: 'cartilage',
  label: '연골주사',
  months: 6,
  chart: `c-${name}`,
  name,
  phone: `010-0000-${name}`,
  last: '2026-05-20',
  due,
  status,
  evidence: `근거-${name}`,
  contacted: false,
  ...over,
})

const ROWS = [
  row('지난분', '2026-10-30', '지남 5일', { phone: '010-1111-0001' }),
  row('오늘분', TODAY, '오늘', { phone: '010-1111-0002' }),
  row('이달분', '2026-11-20', '16일 남음', { phone: '010-1111-0003' }),
  row('번호없는분', '2026-11-25', '21일 남음', { phone: '' }),
  row('먼분', '2027-01-10', '67일 남음', { phone: '010-1111-0005' }),
]
const COVERAGE: RecallCoverage = { records: 1234, from: '2026-04-01', short: [], trimmed: 0 }
const VIEW: RecallView = { rows: ROWS, coverage: COVERAGE }
const SHOWN = ['지난분', '오늘분', '이달분', '번호없는분']

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

type Revisit = { settings: RevisitSettings; closed: ClosedInfo }
type SetupOptions = { view?: RecallView; storeCode?: string; active?: boolean; manualFilter?: boolean; clinic?: ClinicInfo; revisit?: Revisit; kakao?: KakaoSetup }

function setup(options: SetupOptions = {}) {
  let view = options.view ?? VIEW
  let storeCode = options.storeCode
  const listeners = new Set<(message: ToolReply) => void>()
  const posted: ToolRequest[] = []
  const reply = (message: ToolReply) => {
    for (const listener of [...listeners]) listener(message)
  }
  const send = (message: ToolReply) => act(() => reply(message))
  const post = (message: ToolRequest) => {
    posted.push(message)
    if (!options.manualFilter && message.type === 'filter' && message.tool === 'recall') {
      reply({ type: 'filtered', tool: 'recall', ...filterRecall(view, message.filters, TODAY) })
    }
  }
  const listen = (listener: (message: ToolReply) => void) => {
    listeners.add(listener)
    return () => void listeners.delete(listener)
  }
  const reload = vi.fn()
  const element = (active: boolean) => (
    <RecallTool
      view={view}
      storeCode={storeCode}
      today={TODAY}
      clinic={options.clinic ?? NO_CLINIC_INFO}
      active={active}
      post={post}
      listen={listen}
      reload={reload}
      head={(summary) => <div data-testid="head">{summary}</div>}
      revisit={options.revisit}
      kakao={options.kakao}
    />
  )
  const utils = render(element(options.active ?? true))
  const filters = () => posted.flatMap((m) => (m.type === 'filter' && m.tool === 'recall' ? [m.filters as RecallFilters] : []))
  const marks = () => posted.flatMap((m) => (m.type === 'recall-mark' || m.type === 'mark' ? [m] : []))
  return {
    ...utils,
    posted,
    send,
    reload,
    filters,
    marks,
    lastFilter: () => filters().at(-1),
    /** views가 새로 온 것처럼 다시 그린다 */
    setView(next: RecallView, code?: string) {
      view = next
      storeCode = code
      utils.rerender(element(true))
    },
    setActive: (active: boolean) => utils.rerender(element(active)),
  }
}

function setupUser(writeText = vi.fn<(text: string) => Promise<void>>(async () => {})) {
  const user = userEvent.setup()
  Object.defineProperty(navigator, 'clipboard', { value: { writeText }, configurable: true })
  return { user, writeText }
}

const button = (name: string) => screen.getByRole('button', { name })
const mainTable = () => within(screen.getByRole('table'))
const box = (name: string) => mainTable().getByRole('checkbox', { name: `${name} 고르기` }) as HTMLInputElement
const allBox = () => mainTable().getByRole('checkbox', { name: '아직 안 보낸 분 모두 고르기' }) as HTMLInputElement
const shownNames = () =>
  mainTable()
    .getAllByRole('row')
    .slice(1)
    .map((tr) => tr.querySelectorAll('td')[2]?.textContent)
const status = () => screen.getByRole('status').textContent
const before = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const from = () => screen.getByLabelText('시작 날짜') as HTMLInputElement
const to = () => screen.getByLabelText('끝 날짜') as HTMLInputElement
const pastBox = () => screen.getByRole('checkbox', { name: '지난 예정 포함' }) as HTMLInputElement
const notInBox = (text: string) => expect(screen.queryByText(text, { exact: false })).toBeNull()

beforeEach(() => {
  sb.result = { data: [TPL_FOLLOWUP, TPL_INJECTION, TPL_INJECTION_2], error: null }
  sb.reads = 0
  sb.gate = null
  stub.rows = false
  saved.calls = []
})

afterEach(cleanup)

describe('AC-612.1 고르기', () => {
  it('AC-612.1 처음 값: 오늘 ~ 30일 뒤 · 지난 예정 포함 켬을 Worker에 보낸다', () => {
    const t = setup()
    expect(t.filters()).toEqual([{ from: TODAY, to: IN_30, overdue: true }])
    expect(from().value).toBe(TODAY)
    expect(to().value).toBe(IN_30)
    expect(pastBox().checked).toBe(true)
  })

  it('AC-612.1 목업 글자: 칸 이름·안내 줄·표 머리', () => {
    setup()
    expect(screen.getByText('다음 예정일', { selector: 'span' })).toBeTruthy()
    expect(screen.getByText(HELP)).toBeTruthy()
    expect(mainTable().getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['', '종류', '이름', '전화', '마지막 주사', '다음 예정일', '상태', '근거 문구', '보냄'])
  })

  it('AC-612.1 Worker가 거른 줄만 그린다: 30일 안 + 지난 줄이고, 먼 줄은 없다', () => {
    setup()
    expect(shownNames()).toEqual(SHOWN)
  })

  it('AC-612.1 화면은 거르지 않는다: Worker 답이 기간 밖이어도 그대로 그린다', () => {
    const t = setup({ manualFilter: true })
    t.send({ type: 'filtered', tool: 'recall', rows: [ROWS[4]!], copy: { list: '', phones: '', missingPhones: 0 } })
    expect(shownNames()).toEqual(['먼분'])
  })

  it('AC-612.1 F/U 답은 이 도구와 상관없다', () => {
    const t = setup()
    t.send({ type: 'filtered', tool: 'followup', rows: [], undecided: [], copy: { list: '', listWithDate: '' } })
    expect(shownNames()).toEqual(SHOWN)
  })

  it('AC-612.1 날짜를 고치면 그 기간을 다시 보낸다. 다시 읽지 않고 filter만 나간다', () => {
    const t = setup()
    fireEvent.change(to(), { target: { value: '2027-01-31' } })
    expect(t.lastFilter()).toEqual({ from: TODAY, to: '2027-01-31', overdue: true })
    expect(shownNames()).toEqual([...SHOWN, '먼분'])
    fireEvent.change(from(), { target: { value: '2026-11-10' } })
    expect(t.lastFilter()).toEqual({ from: '2026-11-10', to: '2027-01-31', overdue: true })
    expect(t.posted.every((m) => m.type === 'filter')).toBe(true)
    expect(t.reload).not.toHaveBeenCalled()
  })

  it('AC-612.1 끝이 시작보다 앞이면 시작 하루다', () => {
    const t = setup()
    fireEvent.change(from(), { target: { value: '2026-11-20' } })
    fireEvent.change(to(), { target: { value: '2026-11-10' } })
    expect(t.lastFilter()).toEqual({ from: '2026-11-20', to: '2026-11-20', overdue: true })
  })

  it('AC-612.1 지난 예정 포함을 끄면 Worker에 그대로 보내고 지난 줄이 사라진다. 켜면 돌아온다', async () => {
    const { user } = setupUser()
    const t = setup()
    await user.click(pastBox())
    expect(t.lastFilter()).toEqual({ from: TODAY, to: IN_30, overdue: false })
    expect(shownNames()).toEqual(['오늘분', '이달분', '번호없는분'])
    await user.click(pastBox())
    expect(t.lastFilter()).toEqual({ from: TODAY, to: IN_30, overdue: true })
    expect(shownNames()).toEqual(SHOWN)
  })

  it('AC-612.1 머리 요약: 줄 수와 아직 안 보낸 수. 답이 오기 전에는 없다', () => {
    const contacted = [ROWS[0]!, { ...ROWS[1]!, contacted: true }, ROWS[2]!, ROWS[3]!, ROWS[4]!]
    setup({ view: { ...VIEW, rows: contacted } })
    expect(screen.getByTestId('head').textContent).toBe('4명 · 아직 안 보낸 분 3명')
    cleanup()
    setup({ manualFilter: true })
    expect(screen.getByTestId('head').textContent).toBe('')
  })

  // 크롬 날짜 칸은 연도 첫 자리를 치는 순간 0002-11-02 같은 값을 낸다. 이런 값은 Worker·문구로 가지 않는다
  for (const bad of ['0002-11-02', '0020-11-02', '']) {
    for (const [name, field, kept] of [
      ['시작', from, TODAY],
      ['끝', to, IN_30],
    ] as const) {
      it(`AC-612.1 ${name} 날짜에 잘못된 값("${bad}")을 쳐도 던지지 않고 마지막으로 맞았던 날짜를 유지한다`, async () => {
        const { user, writeText } = setupUser()
        const t = setup()
        await flush()
        const sent = t.filters().length

        fireEvent.change(field(), { target: { value: bad } })
        // 고치는 중인 글자는 되돌리지 않는다(되돌리면 연도를 칠 수 없다)
        expect(field().value).toBe(bad)
        // 잘못된 날짜는 Worker로 가지 않는다
        expect(t.filters()).toHaveLength(sent)
        expect(shownNames()).toEqual(SHOWN)

        // 문구 날짜는 고른 기간과 상관없다
        await user.click(button('문구 복사'))
        expect(writeText).toHaveBeenCalledExactlyOnceWith(fillTemplate(TPL_INJECTION.body, '2026-11-05'))

        // 칸을 떠나면 쓰고 있는 날짜로 돌아온다
        fireEvent.blur(field())
        expect(field().value).toBe(kept)
        expect(t.filters()).toHaveLength(sent)

        // 맞는 값을 치면 다시 Worker로 간다
        fireEvent.change(field(), { target: { value: '2026-11-15' } })
        expect(t.filters()).toHaveLength(sent + 1)
      })
    }
  }

  it('AC-612.1 다시 그려도 저절로 다시 불러오지 않는다', async () => {
    const t = setup()
    await flush()
    t.setActive(false)
    t.setActive(true)
    await flush()
    expect(t.reload).not.toHaveBeenCalled()
  })

  it('AC-612.1 표시가 바뀌어 새 보기 모양이 오면 Worker에 다시 묻는다', () => {
    const t = setup()
    const sent = t.filters().length
    t.setView({ ...VIEW, rows: VIEW.rows.map((r) => ({ ...r })) })
    expect(t.filters()).toHaveLength(sent + 1)
    expect(t.lastFilter()).toEqual({ from: TODAY, to: IN_30, overdue: true })
  })
})

describe('AC-612.2 쌓인 기록 안내', () => {
  const coverage = (over: Partial<RecallCoverage>) => ({ view: { ...VIEW, coverage: { ...COVERAGE, ...over } } })

  it('AC-612.2 기록 건수·시작 날짜를 목업 글자로 보인다', () => {
    setup()
    expect(screen.getByText('1,234건').closest('p')!.textContent).toBe('이 PC에 쌓인 정기 주사 기록 1,234건 · 2026년 4월 1일 (수)부터')
  })

  it('AC-612.2 기록이 간격보다 짧은 규칙마다 이름·간격과 "그보다 오래전에 맞은 분은 아직 명단에 없어요"를 보인다', () => {
    setup(
      coverage({
        short: [
          { label: '연골주사', months: 6 },
          { label: '비타민D', months: 3 },
        ],
      }),
    )
    expect(screen.getByText('연골주사는 6개월마다 맞는데, 쌓인 기록이 아직 그만큼 길지 않아요. 그보다 오래전에 맞은 분은 아직 명단에 없어요.')).toBeTruthy()
    expect(screen.getByText('비타민D는 3개월마다 맞는데, 쌓인 기록이 아직 그만큼 길지 않아요. 그보다 오래전에 맞은 분은 아직 명단에 없어요.')).toBeTruthy()
  })

  it('AC-612.2 짧은 규칙이 없으면 그 글이 없다', () => {
    setup()
    notInBox('아직 명단에 없어요')
  })

  it('AC-612.2 coverage.trimmed가 0보다 크면 "기록이 많아 오래된 N건을 뺐어요" 한 줄을 보인다', () => {
    setup(coverage({ trimmed: 1500 }))
    expect(screen.getByText('기록이 많아 오래된 1,500건을 뺐어요.')).toBeTruthy()
  })

  it('AC-612.2 coverage.trimmed가 0이면 그 글이 없다', () => {
    setup()
    notInBox('오래된')
  })

  it('AC-612.2 기록이 0건이어도 읽은 시작 날짜가 있으면 안내를 보인다(빈 명단의 까닭이다)', () => {
    setup({ view: { rows: [], coverage: { records: 0, from: '2026-03-01', short: [{ label: '연골주사', months: 6 }], trimmed: 0 } } })
    expect(screen.getByText('0건').closest('p')!.textContent).toBe('이 PC에 쌓인 정기 주사 기록 0건 · 2026년 3월 1일 (일)부터')
    expect(screen.getByText('연골주사는 6개월마다 맞는데, 쌓인 기록이 아직 그만큼 길지 않아요. 그보다 오래전에 맞은 분은 아직 명단에 없어요.')).toBeTruthy()
  })

  it('AC-612.2 읽은 기록이 아예 없으면(시작 날짜 없음) 안내가 없다. "null부터" 같은 글이 없다', () => {
    const { container } = setup({ view: { rows: [], coverage: { records: 0, from: null, short: [], trimmed: 0 } } })
    notInBox('쌓인 정기 주사 기록')
    expect(container.textContent).not.toContain('null')
  })

  it('AC-612.2 오래된 기록을 다 빼서 시작 날짜가 없어져도 뺀 건수는 보이고 날짜 글자는 없다', () => {
    const { container } = setup({ view: { rows: [], coverage: { records: 0, from: null, short: [], trimmed: 7 } } })
    expect(screen.getByText('0건').closest('p')!.textContent).toBe('이 PC에 쌓인 정기 주사 기록 0건')
    expect(screen.getByText('기록이 많아 오래된 7건을 뺐어요.')).toBeTruthy()
    expect(container.textContent).not.toContain('null')
  })
})

describe('AC-612.3 복사', () => {
  it('AC-612.3 [명단 복사]는 Worker가 준 글(recallCopyLines)을 그대로 넣고 번호 없는 분 수를 함께 알린다', async () => {
    const { user, writeText } = setupUser()
    setup()
    await user.click(button('명단 복사'))
    expect(writeText).toHaveBeenCalledExactlyOnceWith(filterRecall(VIEW, { from: TODAY, to: IN_30, overdue: true }, TODAY).copy.list)
    expect(writeText.mock.calls[0]![0]).toContain('번호없는분')
    expect(status()).toBe('복사했어요 · 4명 (번호 없는 분 1명)')
  })

  it('AC-612.3 번호 없는 분이 없으면 [명단 복사] 글에 그 말이 없다', async () => {
    const { user } = setupUser()
    setup({ view: { ...VIEW, rows: ROWS.slice(0, 3) } })
    await user.click(button('명단 복사'))
    expect(status()).toBe('복사했어요 · 3명')
  })

  it('AC-612.3 [번호 복사]는 Worker가 준 번호(recallPhones)를 그대로 넣고 번호 없는 분 수를 함께 알린다', async () => {
    const { user, writeText } = setupUser()
    setup()
    await user.click(button('번호 복사'))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('01011110001\n01011110002\n01011110003')
    expect(status()).toBe('번호 3개를 복사했어요 · 번호 없는 분 1명은 빠졌어요')
  })

  it('AC-612.3 번호 없는 분이 없으면 [번호 복사] 글에 그 말이 없다. 같은 번호는 한 번이다', async () => {
    const { user, writeText } = setupUser()
    setup({ view: { ...VIEW, rows: [ROWS[1]!, row('같은번호', '2026-11-06', '2일 남음', { phone: '010-1111-0002' })] } })
    await user.click(button('번호 복사'))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('01011110002')
    expect(status()).toBe('번호 1개를 복사했어요')
  })

  it('AC-612.3 모두 번호가 없으면 [번호 복사]는 빈 글로 클립보드를 덮어쓰지 않고 알린다. 고른 것이 바뀌면 그 글을 지운다', async () => {
    const { user, writeText } = setupUser()
    setup({ view: { ...VIEW, rows: [ROWS[3]!] } })
    await user.click(button('번호 복사'))
    expect(writeText).not.toHaveBeenCalled()
    expect(status()).toBe(NO_NUMBERS)

    fireEvent.change(to(), { target: { value: '2026-12-31' } })
    expect(status()).toBe('')
  })

  it('AC-612.3 "복사했어요"는 지난 누름의 결과라 고르기를 바꿔도 남는다', async () => {
    const { user } = setupUser()
    setup()
    await user.click(button('명단 복사'))
    fireEvent.change(to(), { target: { value: '2026-12-31' } })
    expect(status()).toBe('복사했어요 · 4명 (번호 없는 분 1명)')
  })

  it('AC-612.3 지난 예정 포함을 끄면 복사 글에서도 지난 줄이 빠진다', async () => {
    const { user, writeText } = setupUser()
    setup()
    await user.click(pastBox())
    await user.click(button('번호 복사'))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('01011110002\n01011110003')
    expect(status()).toBe('번호 2개를 복사했어요 · 번호 없는 분 1명은 빠졌어요')
  })

  it('AC-612.3 고르기를 바꾼 뒤 답이 오기 전에는 옛 기간의 글을 복사하지 못한다', async () => {
    const { user, writeText } = setupUser()
    const t = setup({ manualFilter: true })
    const answer = filterRecall(VIEW, { from: TODAY, to: IN_30, overdue: true }, TODAY)
    t.send({ type: 'filtered', tool: 'recall', ...answer })
    fireEvent.change(to(), { target: { value: '2026-12-31' } })
    expect(button('명단 복사').getAttribute('aria-disabled')).toBe('true')
    expect(button('번호 복사').getAttribute('aria-disabled')).toBe('true')
    await user.click(button('명단 복사'))
    expect(writeText).not.toHaveBeenCalled()

    t.send({ type: 'filtered', tool: 'recall', ...answer })
    expect(button('명단 복사').getAttribute('aria-disabled')).toBeNull()
    await user.click(button('명단 복사'))
    expect(writeText).toHaveBeenCalledTimes(1)
  })

  it('AC-612.3 답을 여럿 기다리면 마지막 답까지 막는다', () => {
    const t = setup({ manualFilter: true })
    const answer = filterRecall(VIEW, { from: TODAY, to: IN_30, overdue: true }, TODAY)
    fireEvent.change(to(), { target: { value: '2026-12-31' } })
    t.send({ type: 'filtered', tool: 'recall', ...answer })
    expect(button('명단 복사').getAttribute('aria-disabled')).toBe('true')
    t.send({ type: 'filtered', tool: 'recall', ...answer })
    expect(button('명단 복사').getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-612.4 줄이 없으면 [명단 복사]·[번호 복사]는 눌러도 복사하지 않는다', async () => {
    const { user, writeText } = setupUser()
    setup({ view: { ...VIEW, rows: [] } })
    expect(button('명단 복사').getAttribute('aria-disabled')).toBe('true')
    expect(button('번호 복사').getAttribute('aria-disabled')).toBe('true')
    await user.click(button('명단 복사'))
    await user.click(button('번호 복사'))
    expect(writeText).not.toHaveBeenCalled()
    expect(status()).toBe('')
  })

  it('AC-612.3 복사가 막히면 결과 줄에 안내를 보인다', async () => {
    const { user } = setupUser(vi.fn(async () => Promise.reject(new Error('blocked'))))
    setup()
    await user.click(button('명단 복사'))
    expect(status()).toBe(COPY_FAILED)
  })

  it('AC-612.3 다른 도구로 가면 복사 결과 줄을 지운다(목업 setTool)', async () => {
    const { user } = setupUser()
    const t = setup()
    await user.click(button('명단 복사'))
    t.setActive(false)
    t.setActive(true)
    expect(status()).toBe('')
    await flush()
  })
})

describe('AC-612.3 [문구 복사]', () => {
  it('AC-6605.1 병원 정보를 받으면 복사 글의 병원 이름·전화·진료시간 자리에 넣는다', async () => {
    // 병원 이름·번호는 지어낸 것이다
    const clinic: ClinicInfo = { name: '튼튼정형외과', phone: '010-1234-5678', hoursText: '평일 09:00~18:00, 일·공휴일 휴진' }
    sb.result = { data: [], error: null }
    const { user, writeText } = setupUser()
    setup({ clinic })
    await flush()
    await user.click(button('문구 복사'))
    const body = DEFAULT_TEMPLATES.find((tpl) => tpl.kind === 'injection')!.body
    const copied = writeText.mock.lastCall?.[0] ?? ''
    expect(copied).not.toContain('설정 필요')
    expect(copied.startsWith('튼튼정형외과\n')).toBe(true)
    expect(copied).toContain('튼튼정형외과입니다.')
    expect(copied).toContain('문의: 010-1234-5678')
    expect(copied).toContain('진료시간: 평일 09:00~18:00, 일·공휴일 휴진')
    expect(copied).toContain('* 11월 5일 목요일 *')
    expect(writeText).toHaveBeenCalledExactlyOnceWith(fillClinic(fillTemplate(body, '2026-11-05'), clinic))
  })

  it('AC-6605.1 빈 병원 정보면 복사 글은 그대로다', async () => {
    sb.result = { data: [], error: null }
    const { user, writeText } = setupUser()
    setup({ clinic: NO_CLINIC_INFO })
    await flush()
    await user.click(button('문구 복사'))
    const body = DEFAULT_TEMPLATES.find((tpl) => tpl.kind === 'injection')!.body
    expect(writeText).toHaveBeenCalledExactlyOnceWith(fillTemplate(body, '2026-11-05'))
  })

  it('AC-612.3 주사 안내 첫 문구를 내일 날짜로 채워 넣고, 이름·날짜를 알린다', async () => {
    const { user, writeText } = setupUser()
    setup()
    await flush()
    await user.click(button('문구 복사'))
    expect(writeText).toHaveBeenCalledExactlyOnceWith('주사 글\n* 11월 5일 목요일 *')
    expect(status()).toBe(`복사했어요 · 주사 알림 · ${TOMORROW_LABEL}`)
  })

  it('AC-612.3 단추 옆에 "주사 안내 · 문구 날짜 내일"을 보인다. 고른 기간이 바뀌어도 내일이다', async () => {
    setup()
    await flush()
    expect(screen.getByText(`주사 안내 · 문구 날짜 ${TOMORROW_LABEL}`)).toBeTruthy()
    fireEvent.change(from(), { target: { value: '2026-11-20' } })
    expect(screen.getByText(`주사 안내 · 문구 날짜 ${TOMORROW_LABEL}`)).toBeTruthy()
  })

  it('AC-612.3 저장한 문구가 없으면 기본 주사 안내 문구를 쓴다', async () => {
    sb.result = { data: [], error: null }
    const { user, writeText } = setupUser()
    setup()
    await flush()
    await user.click(button('문구 복사'))
    const body = DEFAULT_TEMPLATES.find((tpl) => tpl.kind === 'injection')!.body
    expect(writeText).toHaveBeenCalledExactlyOnceWith(fillTemplate(body, '2026-11-05'))
    expect(status()).toBe(`복사했어요 · 주사 안내 · ${TOMORROW_LABEL}`)
  })

  it('AC-612.3 저장한 문구에 주사 안내가 없으면 눌리지 않는다(목업 aria-disabled). 진료 문구를 대신 쓰지 않는다', async () => {
    sb.result = { data: [TPL_FOLLOWUP], error: null }
    const { user, writeText } = setupUser()
    setup()
    await flush()
    expect(button('문구 복사').getAttribute('aria-disabled')).toBe('true')
    await user.click(button('문구 복사'))
    expect(writeText).not.toHaveBeenCalled()
  })

  it('AC-612.3 문구를 읽는 동안에는 눌리지 않는다', async () => {
    let open = () => {}
    sb.gate = new Promise((resolve) => {
      open = resolve
    })
    const { user, writeText } = setupUser()
    setup()
    expect(button('문구 복사').getAttribute('aria-disabled')).toBe('true')
    await user.click(button('문구 복사'))
    expect(writeText).not.toHaveBeenCalled()
    open()
    await flush()
    expect(button('문구 복사').getAttribute('aria-disabled')).toBeNull()
  })

  it('AC-612.3 문구 읽기가 실패하면 단추 대신 오류 줄과 [다시 불러오기]. 그 단추는 문구만 다시 읽고 명단을 다시 읽지 않는다', async () => {
    sb.result = { data: null, error: { message: 'x' } }
    const { user } = setupUser()
    const t = setup()
    await flush()
    expect(screen.getByText(TPL_FAILED)).toBeTruthy()
    expect(screen.getByText('오류 번호 E-PATIENTS-TEMPLATES-READ')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '문구 복사' })).toBeNull()
    // 명단 복사는 그대로 쓴다
    expect(button('명단 복사').getAttribute('aria-disabled')).toBeNull()

    sb.result = { data: [TPL_INJECTION], error: null }
    await user.click(button('다시 불러오기'))
    await flush()
    expect(sb.reads).toBe(2)
    expect(t.reload).not.toHaveBeenCalled()
    expect(button('문구 복사')).toBeTruthy()
  })

  it('AC-612.3 문구는 이 도구가 보일 때만 읽고, 다시 열 때마다 다시 읽는다(문자 문구 도구에서 고친 글)', async () => {
    const t = setup({ active: false })
    await flush()
    expect(sb.reads).toBe(0)
    t.setActive(true)
    await flush()
    expect(sb.reads).toBe(1)
    t.setActive(false)
    await flush()
    expect(sb.reads).toBe(1)
    t.setActive(true)
    await flush()
    expect(sb.reads).toBe(2)
  })
})

describe('AC-11321.1 · AC-11321.2 고르기와 띠 (spec kakao-alimtalk)', () => {
  const GUIDE = '아래 명단에서 보낼 분을 고르세요'

  it('AC-11321.2 안 골랐으면 안내와 흐린 [완료]뿐이고 눌러도 아무 일이 없다. 카톡알림을 안 켠 의원은 [카톡 보내기]가 없다', async () => {
    const { user } = setupUser()
    const t = setup()
    const bar = screen.getByText(GUIDE).parentElement!
    expect(within(bar).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-disabled')])).toEqual([['완료', 'true']])
    expect(before(button('문구 복사'), bar) && before(bar, screen.getByRole('table'))).toBe(true)
    await user.click(button('완료'))
    expect(t.marks()).toEqual([])
  })

  it('AC-11321.1 · AC-11321.2 체크는 고르기일 뿐 저장하지 않는다. `N명 골랐어요`와 [고른 것 지우기]가 생긴다', async () => {
    const { user } = setupUser()
    const t = setup()
    await user.click(box('지난분'))
    await user.click(box('이달분'))
    const bar = screen.getByText('2명').parentElement!.parentElement!
    expect(bar.textContent).toBe('2명 골랐어요고른 것 지우기완료')
    expect(screen.queryByText(GUIDE)).toBeNull()
    expect(button('완료').getAttribute('aria-disabled')).toBeNull()
    expect([box('지난분').checked, box('오늘분').checked, box('이달분').checked]).toEqual([true, false, true])
    expect(t.posted.filter((m) => m.type !== 'filter')).toEqual([])
    await user.click(button('고른 것 지우기'))
    expect(screen.getByText(GUIDE)).toBeTruthy()
    expect(box('지난분').checked).toBe(false)
  })

  it('AC-11321.1 머리 체크는 아직 안 보낸 줄만 모두 고르고, 다시 누르면 푼다', async () => {
    const { user } = setupUser()
    setup({ view: { ...VIEW, rows: [...ROWS.slice(0, 2), { ...ROWS[2]!, contacted: true, contactedOn: '2026-11-01' }] } })
    await user.click(allBox())
    expect([box('지난분').checked, box('오늘분').checked, box('이달분').checked]).toEqual([true, true, false])
    expect(screen.getByText('2명')).toBeTruthy()
    await user.click(allBox())
    expect(screen.getByText(GUIDE)).toBeTruthy()
  })

  it('AC-11321.2 고른 뒤 기간을 바꿔 안 보이게 된 분은 세지도 표시하지도 않는다(보이는 분만). 되돌리면 다시 골라져 있다', async () => {
    const { user } = setupUser()
    const t = setup()
    await user.click(box('지난분'))
    await user.click(box('오늘분'))
    await user.click(pastBox())
    expect(screen.getByText('1명')).toBeTruthy()
    await user.click(button('완료'))
    expect(t.marks()).toMatchObject([{ keys: [ROWS[1]!.key] }])
    await user.click(pastBox())
    expect(box('지난분').checked).toBe(true)
  })
})

describe('AC-11321.3 [완료] · [되돌리기] (spec kakao-alimtalk)', () => {
  const [PAST, NOW] = [ROWS[0]!.key, ROWS[1]!.key]
  const FAILED = '보냄을 저장하지 못했어요. 다시 눌러 주세요.'
  const doneText = () => screen.queryByText(/명을 보냄으로 표시했어요$/)?.textContent ?? null
  beforeEach(() => {
    // 명단을 읽은 날(11월 4일) 다음 날에 누른다
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(`${TOMORROW}T09:00:00+09:00`))
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  async function pickTwo(options: SetupOptions = {}) {
    const { user } = setupUser()
    const t = setup(options)
    await user.click(box('지난분'))
    await user.click(box('오늘분'))
    return { t, user }
  }

  it('AC-11321.3 [완료]는 고른 줄을 저장 한 번에 누른 날(한국 날짜)로 보내고, 답이 다 오면 `11월 5일 보냄` · 고르기 풀림 · 안내다', async () => {
    const { t, user } = await pickTwo()
    await user.click(button('완료'))
    await user.click(button('완료'))
    expect(t.marks()).toEqual([{ type: 'recall-mark', keys: [PAST, NOW], on: true, today: TOMORROW }])
    expect(button('완료').getAttribute('aria-busy')).toBe('true')
    t.send({ type: 'marked', key: PAST, ok: true, counts: null })
    expect(mainTable().queryByText('11월 5일 보냄')).toBeNull()
    t.send({ type: 'marked', key: NOW, ok: true, counts: null })
    expect(mainTable().getAllByText('11월 5일 보냄')).toHaveLength(2)
    expect([box('지난분').checked, box('오늘분').checked]).toEqual([false, false])
    expect(doneText()).toBe('2명을 보냄으로 표시했어요')
    expect(screen.getByTestId('head').textContent).toBe('4명 · 아직 안 보낸 분 2명')
    // 다시 고르면 안내는 지운다
    await user.click(box('이달분'))
    expect(doneText()).toBeNull()
  })

  it('AC-11321.3 저장이 실패하면 고르기를 둔 채 글과 오류 번호다. 다시 누르면 지워지고, 된 줄만 고르기가 풀린다', async () => {
    const { t, user } = await pickTwo()
    await user.click(button('완료'))
    t.send({ type: 'marked', key: PAST, ok: false, code: 'E-STORE-FAILED', counts: null })
    t.send({ type: 'marked', key: NOW, ok: false, counts: null })
    expect(screen.getByText(FAILED)).toBeTruthy()
    expect(screen.getByText('오류 번호 E-STORE-FAILED')).toBeTruthy()
    expect([box('지난분').checked, box('오늘분').checked]).toEqual([true, true])
    await user.click(button('완료'))
    expect(screen.queryByText(FAILED)).toBeNull()
    t.send({ type: 'marked', key: PAST, ok: true, counts: null })
    t.send({ type: 'marked', key: NOW, ok: false, code: 'E-BRIDGE-REJECTED', counts: null })
    expect([box('지난분').checked, box('오늘분').checked]).toEqual([false, true])
    expect(screen.getByText('오류 번호 E-BRIDGE-REJECTED')).toBeTruthy()
  })

  it('AC-11321.3 1,000명이 넘으면 1,000명씩 나눠 보내고 답을 다 받은 뒤 한 번에 알린다', async () => {
    const { user } = setupUser()
    const rows = Array.from({ length: 1001 }, (_, i) => row(`분${i}`, TODAY, '오늘'))
    stub.rows = true // 표 1,001줄은 그리지 않고 머리 체크가 부르는 길만 쓴다
    const t = setup({ view: { ...VIEW, rows } })
    act(() => stub.pickAll!(true))
    await user.click(button('완료'))
    expect(t.marks().map((m) => (m.type === 'recall-mark' ? m.keys.length : 0))).toEqual([1000, 1])
    for (const { key } of rows.slice(0, 1000)) t.send({ type: 'marked', key, ok: true, counts: null })
    expect(doneText()).toBeNull()
    t.send({ type: 'marked', key: rows[1000]!.key, ok: true, counts: null })
    expect(doneText()).toBe('1001명을 보냄으로 표시했어요')
  })

  it('AC-11321.3 [되돌리기]는 그 줄의 표시만 지운다. 답을 기다리는 동안 다시 보내지 않고, 실패하면 그 줄에 오류 번호다', async () => {
    const { user } = setupUser()
    const sentRow = { ...ROWS[0]!, contacted: true, contactedOn: '2026-11-01' }
    const t = setup({ view: { ...VIEW, rows: [sentRow, ROWS[1]!] } })
    const undo = () => button('지난분 보냄 되돌리기')
    await user.click(undo())
    expect(t.marks()).toEqual([{ type: 'recall-mark', keys: [PAST], on: false, today: TOMORROW }])
    expect(mainTable().getByText('저장 중')).toBeTruthy()
    t.send({ type: 'marked', key: PAST, ok: false, code: 'E-STORE-FAILED', counts: null })
    expect(mainTable().getByText(FAILED)).toBeTruthy()
    expect(mainTable().getByText('11월 1일 보냄')).toBeTruthy()
    await user.click(undo())
    expect(mainTable().queryByText(FAILED)).toBeNull()
    t.send({ type: 'marked', key: PAST, ok: true, counts: null })
    expect(mainTable().queryByText('11월 1일 보냄')).toBeNull()
    expect(screen.getByTestId('head').textContent).toBe('2명 · 아직 안 보낸 분 2명')
  })

  it('AC-11321.3 이 도구가 보내지 않은 줄(F/U · 리비짓)의 답은 상관없다', () => {
    const t = setup()
    t.send({ type: 'marked', key: 'f|1|2|2026-11-05', ok: false, code: 'E-STORE-FAILED', counts: null })
    t.send({ type: 'marked', key: `v|${PAST}`, ok: true, counts: null })
    expect(screen.queryByText('오류 번호 E-STORE-FAILED')).toBeNull()
    expect(doneText()).toBeNull()
  })

  it('AC-11321.3 표시는 브라우저 저장소에 두지 않는다', async () => {
    const setItem = vi.spyOn(Storage.prototype, 'setItem')
    const { t, user } = await pickTwo()
    await user.click(button('완료'))
    for (const key of [PAST, NOW]) t.send({ type: 'marked', key, ok: true, counts: null })
    expect(setItem).not.toHaveBeenCalled()
    setItem.mockRestore()
  })
})

describe('AC-612.4 빈 상태·저장 실패', () => {
  it('AC-612.4 대상이 없으면 표에 빈 상태 글을 보이고 고르기 띠는 없다', () => {
    setup({ view: { ...VIEW, rows: [] } })
    expect(screen.getAllByText(EMPTY)).toHaveLength(1)
    expect(screen.queryByRole('button', { name: '완료' })).toBeNull()
    expect(screen.getByTestId('head').textContent).toBe('0명 · 아직 안 보낸 분 0명')
  })

  it('AC-612.4 Worker 답이 오기 전에는 지어낸 줄도 빈 상태 글도 없다', () => {
    setup({ manualFilter: true })
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByText(EMPTY)).toBeNull()
  })

  it('AC-612.4 기록 저장 실패 번호가 오면 명단은 보이고 오류 줄 + [다시 불러오기]. 누를 때만 다시 불러온다', async () => {
    const { user } = setupUser()
    const t = setup({ storeCode: 'E-STORE-FAILED' })
    expect(shownNames()).toEqual(SHOWN)
    expect(screen.getByText(STORE_FAILED)).toBeTruthy()
    expect(screen.getByText('오류 번호 E-STORE-FAILED')).toBeTruthy()
    await flush()
    expect(t.reload).not.toHaveBeenCalled()

    await user.click(button('다시 불러오기'))
    expect(t.reload).toHaveBeenCalledTimes(1)
  })

  it('AC-612.4 도우미가 준 번호를 그대로 보인다. 다음 저장이 되어 번호가 없어지면 줄도 없어진다', () => {
    const t = setup({ storeCode: 'E-HELPER-NEW-CODE' })
    expect(screen.getByText('오류 번호 E-HELPER-NEW-CODE')).toBeTruthy()
    t.setView(VIEW)
    expect(screen.queryByText(STORE_FAILED)).toBeNull()
    expect(screen.queryByRole('button', { name: '다시 불러오기' })).toBeNull()
  })

  it('AC-612.4 저장 실패가 없으면 오류 줄이 없다', () => {
    setup()
    expect(screen.queryByText(STORE_FAILED)).toBeNull()
  })
})

describe('AC-612.1 환자 값은 환자 줄 부품에서만', () => {
  it('AC-612.1 환자 줄 부품을 비우면 도구 어디에도 이름·전화·차트번호·근거 문구가 없다(글자·속성·복사 결과 모두)', async () => {
    stub.rows = true
    const { user } = setupUser()
    const { container } = setup({ storeCode: 'E-STORE-FAILED' })
    await flush()
    await user.click(pastBox())
    await user.click(button('명단 복사'))
    expect(status()).toContain('복사했어요')
    await user.click(button('번호 복사'))
    expect(status()).toContain('복사했어요')
    await user.click(button('문구 복사'))
    expect(status()).toContain('복사했어요')
    const html = container.innerHTML
    for (const value of ROWS.flatMap((r) => [r.name, r.phone, r.chart, r.evidence, r.key]).filter(Boolean)) {
      expect(html).not.toContain(value)
    }
    expect(html).not.toContain('01011110')
  })
})

// ── spec patients-excel TASK-7: [엑셀로 받기] · [리비짓 캘린더용 엑셀] ─────────────
const revisitSettings = (over: Partial<RevisitSettings> = {}): RevisitSettings => ({
  state: 'ready',
  enabled: true,
  defaults: REVISIT_DEFAULTS,
  saveDefaults: vi.fn(async () => 'ok' as const),
  ...over,
})
const REVISIT_ON: Revisit = { settings: revisitSettings(), closed: null }
const excelButton = () => button('엑셀로 받기')
const revisitButton = () => screen.queryByRole('button', { name: '리비짓 캘린더용 엑셀' })
const panel = () => screen.queryByRole('region', { name: '리비짓 캘린더용 엑셀' })
const excels = (posted: ToolRequest[]) => posted.flatMap((m) => (m.type === 'excel' ? [m] : []))

describe('AC-9601 [엑셀로 받기] (spec patients-excel)', () => {
  it('AC-9601.1 [명단 복사]·[번호 복사] 묶음 다음 새 묶음에 [엑셀로 받기]가 있고, 그다음 묶음이 [문구 복사]다', () => {
    setup()
    const copyGroup = button('명단 복사').parentElement!
    expect(button('번호 복사').parentElement).toBe(copyGroup)
    const excelGroup = excelButton().parentElement!
    expect(copyGroup.nextElementSibling).toBe(excelGroup)
    expect(excelGroup.nextElementSibling!.contains(button('문구 복사'))).toBe(true)
    expect(within(excelGroup).getAllByRole('button').map((b) => b.textContent)).toEqual(['엑셀로 받기'])
  })

  it('AC-9601.2 줄이 없거나 고르기 답을 기다리는 동안 aria-disabled이고 눌러도 보내지 않는다', async () => {
    const { user } = setupUser()
    const t = setup({ manualFilter: true })
    expect(excelButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(excelButton())
    expect(excels(t.posted)).toEqual([])
    t.send({ type: 'filtered', tool: 'recall', ...filterRecall(VIEW, t.lastFilter()!, TODAY) })
    expect(excelButton().getAttribute('aria-disabled')).toBeNull()
    cleanup()
    setup({ view: { rows: [], coverage: COVERAGE } })
    expect(excelButton().getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-9601.3 누르면 지금 고르기를 실은 excel을 보내고, 답을 받으면 내려받고 알림 줄에 `엑셀로 받았어요 · N명`이다', async () => {
    const { user } = setupUser()
    const t = setup()
    await user.click(pastBox())
    await user.click(excelButton())
    const [sent] = excels(t.posted)
    expect(sent).toEqual({ type: 'excel', ask: sent!.ask, tool: 'recall', filters: t.lastFilter() })
    expect(sent!.filters).toEqual({ from: TODAY, to: IN_30, overdue: false })
    const bytes = new Uint8Array([3]).buffer
    t.send({ type: 'excel', ask: sent!.ask, tool: 'recall', ok: true, bytes, fileName: '정기주사명단_2026-11-04_2026-12-04.xlsx', count: 3 })
    expect(saved.calls).toEqual([{ bytes, name: '정기주사명단_2026-11-04_2026-12-04.xlsx' }])
    expect(status()).toBe('엑셀로 받았어요 · 3명')
  })

  it('AC-9601.4 못 만들면 내려받지 않고 알림 줄에 오류 번호이고 [번호 복사]는 그대로 쓴다', async () => {
    const { user } = setupUser()
    const t = setup()
    await user.click(excelButton())
    t.send({ type: 'excel', ask: excels(t.posted)[0]!.ask, tool: 'recall', ok: false, code: 'E-PATIENTS-EXCEL' })
    expect(saved.calls).toEqual([])
    expect(status()).toBe('엑셀 파일을 만들지 못했어요. 다시 눌러 주세요. 오류 번호 E-PATIENTS-EXCEL')
    await user.click(button('번호 복사'))
    expect(status()).toContain('번호 3개를 복사했어요')
  })
})

describe('AC-9603 리비짓 사용 · AC-9604.1 펼침 (spec patients-excel)', () => {
  it('AC-9603.1 리비짓 설정이 없거나 꺼짐·읽는 중·못 읽음이면 [리비짓 캘린더용 엑셀]·칸이 없고 [엑셀로 받기]는 있다', () => {
    const cases: (Revisit | undefined)[] = [
      undefined,
      { settings: revisitSettings({ enabled: false }), closed: null },
      { settings: revisitSettings({ state: 'loading', enabled: false }), closed: null },
      { settings: revisitSettings({ state: 'failed', enabled: false }), closed: null },
    ]
    for (const revisit of cases) {
      const t = setup({ revisit })
      expect(revisitButton()).toBeNull()
      expect(t.container.textContent).not.toContain('리비짓')
      expect(excelButton()).toBeTruthy()
      cleanup()
    }
  })

  it('AC-9603.2 켜져 있으면 [엑셀로 받기] 바로 뒤에 [리비짓 캘린더용 엑셀](aria-expanded 거짓)이고, 누르면 단추 줄 아래·표 위에 정기 주사 칸이 펼쳐진다', async () => {
    const { user } = setupUser()
    setup({ revisit: REVISIT_ON, storeCode: 'E-STORE-FAILED' })
    expect(revisitButton()!.previousElementSibling).toBe(excelButton())
    expect(revisitButton()!.getAttribute('aria-expanded')).toBe('false')
    expect(panel()).toBeNull()
    const table = screen.getByRole('table')
    await user.click(revisitButton()!)
    expect(revisitButton()!.getAttribute('aria-expanded')).toBe('true')
    const region = panel()!
    expect(
      within(region).getByText('정기 주사 다음 예정일이 고른 날인 분으로 리비짓 엑셀 업로드 양식 7칸을 채웠어요. 칸을 눌러 고치고, 빠진 분은 [줄 더하기]로 넣으세요. 받은 분은 ‘리비짓에 넣음’으로 표시돼 다음에는 빠져요.'),
    ).toBeTruthy()
    expect(before(screen.getByRole('status'), region)).toBe(true)
    expect(before(region, table)).toBe(true)
    // 정기 주사 보기 모양은 저장을 불러와야만 있다(marksLoaded 참): 기록 저장 실패 번호가 있어도 '아직 안 넣은 분만'을 막지 않는다
    expect(within(region).queryByText(/넣음 표시를 불러오지 못해/)).toBeNull()
    await user.click(within(region).getByRole('button', { name: '닫기' }))
    expect(panel()).toBeNull()
    expect(revisitButton()!.getAttribute('aria-expanded')).toBe('false')
  })

  it('AC-8602.1·AC-8603.7·AC-9006.1·AC-9006.3 칸은 보기 모양 전체에서 다음 예정일이 넣을 날짜(내일)인 줄을 고르고, 번호 없는 줄은 받기를 막으며, 번호를 넣으면 [리비짓 양식으로 받기]가 도구 길로 revisit-excel(tool recall, day, 7칸, 주민등록번호 930710-1)·revisit-mark를 보낸다', async () => {
    const { user } = setupUser()
    // 넣을 날짜(내일 11-05)가 다음 예정일인 두 분을 더한 보기 모양. 다른 날 줄(오늘·이달·먼 날)은 고르지 않는다
    const tomorrowRows = [row('내일분', TOMORROW, '1일 남음', { phone: '010-1111-0006' }), row('내일번호없음', TOMORROW, '1일 남음', { phone: '' })]
    const t = setup({ revisit: REVISIT_ON, view: { rows: [...ROWS, ...tomorrowRows], coverage: COVERAGE } })
    await user.click(revisitButton()!)
    const region = within(panel()!)
    expect(region.getByText(/^넣을 날짜/).textContent).toBe(`넣을 날짜 ${TOMORROW_LABEL}`)
    expect(region.getByText('2줄')).toBeTruthy()
    expect(region.getByRole('textbox', { name: '내일분 환자명' })).toBeTruthy()
    expect(region.getByRole('textbox', { name: '내일번호없음 환자명' })).toBeTruthy()
    expect(region.queryByRole('textbox', { name: '이달분 환자명' })).toBeNull()
    // 전화번호가 빈 줄은 받기를 막는다(리비짓 필수 칸, AC-9006.3)
    const getButton = region.getByRole('button', { name: '리비짓 양식으로 받기' })
    expect(getButton.getAttribute('aria-disabled')).toBe('true')
    expect(region.getByText('환자명 · 전화번호 · 예약시간(14:30처럼)을 확인해 주세요.')).toBeTruthy()
    await user.click(getButton)
    expect(t.posted.filter((m) => m.type === 'revisit-excel')).toEqual([])
    await user.type(region.getByRole('textbox', { name: '내일번호없음 전화번호' }), '01022220007')
    expect(getButton.getAttribute('aria-disabled')).toBeNull()
    await user.click(getButton)
    const asked = t.posted.flatMap((m) => (m.type === 'revisit-excel' ? [m] : []))
    expect(asked).toHaveLength(1)
    expect(asked[0]).toMatchObject({ tool: 'recall', day: TOMORROW })
    expect(asked[0]!.rows).toEqual([
      ['내일번호없음', '01022220007', '930710-1', 'c-내일번호없음', '', '연골주사', ''],
      ['내일분', '01011110006', '930710-1', 'c-내일분', '', '연골주사', ''],
    ])
    const bytes = new Uint8Array([5]).buffer
    t.send({ type: 'excel', ask: asked[0]!.ask, tool: 'revisit-recall', ok: true, bytes, fileName: '리비짓_정기주사_2026-11-05.xlsx', count: 2 })
    expect(saved.calls).toEqual([{ bytes, name: '리비짓_정기주사_2026-11-05.xlsx' }])
    const marks = t.posted.flatMap((m) => (m.type === 'revisit-mark' ? [m] : []))
    expect(marks).toHaveLength(1)
    expect([...marks[0]!.keys].sort()).toEqual(tomorrowRows.map((r) => `v|${r.key}`).sort())
  })

  it('AC-9606.5 Worker가 준 줄의 revisit이 참이면 표 이름 옆에 `리비짓에 넣음` 칩이다', () => {
    setup({ view: { rows: [row('오늘분', TODAY, '오늘', { revisit: true }), row('이달분', '2026-11-20', '16일 남음')], coverage: COVERAGE } })
    expect(within(box('오늘분').closest('tr')!).getByText('리비짓에 넣음')).toBeTruthy()
    expect(within(box('이달분').closest('tr')!).queryByText('리비짓에 넣음')).toBeNull()
  })
})

// ── spec kakao-alimtalk TASK-14: [카톡 보내기] ─────────────
const KAKAO: KakaoSetup = {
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
  clinic: { name: '가나정형외과의원', tel: '0510000000' },
}
const kakaoButton = () => screen.queryByRole('button', { name: '카톡 보내기' })
const kakaoPanel = () => screen.queryByRole('region', { name: '카톡 보내기' })

describe('AC-11321.4 [카톡 보내기] (spec kakao-alimtalk)', () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] })
    vi.setSystemTime(new Date(`${TODAY}T14:20:00+09:00`))
    vi.mocked(addLate).mockReset().mockResolvedValue({ made: 2, appt: 0, again: 0 })
  })
  afterEach(() => {
    vi.useRealTimers()
  })
  const VIEW_2: RecallView = { ...VIEW, rows: [{ ...ROWS[0]!, chart: '1' }, { ...ROWS[1]!, chart: '2' }, { ...ROWS[2]!, chart: '3' }] }

  it('AC-11321.2 켠 의원은 [완료] 앞에 있고, 안 골랐으면 흐리고 눌리지 않는다', async () => {
    const { user } = setupUser()
    setup({ revisit: REVISIT_ON, kakao: KAKAO, view: VIEW_2 })
    expect(kakaoButton()!.nextElementSibling).toBe(button('완료'))
    expect([kakaoButton()!.getAttribute('aria-disabled'), kakaoButton()!.getAttribute('aria-expanded')]).toEqual(['true', 'false'])
    await user.click(kakaoButton()!)
    await user.click(box('지난분'))
    expect(kakaoPanel()).toBeNull()
  })

  it('AC-11321.4 고르고 누르면 띠 아래 · 표 위에 칸이 펼쳐지고, 고른 분이 바뀌면 따라가며 모두 풀면 닫힌다', async () => {
    const { user } = setupUser()
    setup({ kakao: KAKAO, view: VIEW_2 })
    await user.click(box('지난분'))
    await user.click(kakaoButton()!)
    expect(kakaoButton()!.getAttribute('aria-expanded')).toBe('true')
    expect(before(kakaoButton()!, kakaoPanel()!) && before(kakaoPanel()!, screen.getByRole('table'))).toBe(true)
    expect(within(kakaoPanel()!).getByRole('button', { name: '1명 지금 보내기' })).toBeTruthy()
    await user.click(box('이달분'))
    expect(kakaoPanel()!.textContent).toContain('예정일이 지난 분 1명 · 앞으로 오실 분 1명')
    await user.click(button('고른 것 지우기'))
    expect(kakaoPanel()).toBeNull()
  })

  it('AC-11321.5 보내도 `보냄` 표시는 저절로 적지 않고 고르기는 그대로다. [완료]를 누르면 칸이 닫힌다', async () => {
    const { user } = setupUser()
    const t = setup({ kakao: KAKAO, view: VIEW_2 })
    await user.click(box('지난분'))
    await user.click(box('오늘분'))
    await user.click(kakaoButton()!)
    await user.click(within(kakaoPanel()!).getByRole('button', { name: '2명 지금 보내기' }))
    await flush()
    expect(vi.mocked(addLate).mock.calls).toEqual([
      [
        { when: 'now' },
        [
          { chart: '1', day: '2026-10-30', template: 'late' },
          { chart: '2', day: TODAY, template: 'inj' },
        ],
      ],
    ])
    expect(t.marks()).toEqual([])
    expect([box('지난분').checked, box('오늘분').checked]).toEqual([true, true])
    await user.click(button('완료'))
    for (const key of [ROWS[0]!.key, ROWS[1]!.key]) t.send({ type: 'marked', key, ok: true, counts: null })
    expect(kakaoPanel()).toBeNull()
    expect(kakaoButton()!.getAttribute('aria-expanded')).toBe('false')
  })
})
