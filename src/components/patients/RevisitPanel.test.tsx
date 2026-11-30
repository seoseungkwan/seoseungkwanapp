// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_HOURS } from '@/types/clinicProfile'
import { REVISIT_DEFAULTS, type ClosedInfo, type RevisitDefaults } from '@/lib/patients/revisit'
import type { FollowupRow, FollowupView, RecallRow, RecallView, RevisitReply, RevisitRequest, UndecidedRow } from '@/types/patients'
import { RevisitPanel } from './RevisitPanel'
import { useRevisitSettings, type RevisitSettings } from './useRevisitSettings'

// 리비짓 캘린더용 칸(spec patients-excel REQ-9604~9607, 시안 ?s=revisit·?s=done·?s=recall). F/U 명단·정기 주사 문자 명단이 같이 쓴다.
// 가짜 Worker: 시험이 답(excel·marked)을 직접 보낸다. 내려받기는 saveFile 흉내로 본다(saveFile 자체는 saveFile.test.ts).
// 이름·전화·차트번호·날짜는 모두 지어낸 값이다. 오늘 = 2026-12-01(화)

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
const FU_FILE = '리비짓캘린더_FU_2026-12-01.xlsx'
const FU_DESC = '원장님이 차트에 쓴 다음 날짜로 리비짓 캘린더 양식 10칸을 채웠어요. 칸을 눌러 고치고, 빠진 분은 [줄 더하기]로 넣으세요. 받은 분은 ‘리비짓에 넣음’으로 표시돼 다음에는 빠져요.'
const RC_DESC = '정기 주사 다음 예정일로 리비짓 캘린더 양식 10칸을 채웠어요. 칸을 눌러 고치고, 빠진 분은 [줄 더하기]로 넣으세요. 받은 분은 ‘리비짓에 넣음’으로 표시돼 다음에는 빠져요.'
const PROBLEM = '이름 · 예약일자(2026-12-02처럼) · 예약시간(14:30처럼)을 확인해 주세요.'
const MARKS_BLOCKED = '넣음 표시를 불러오지 못해 ‘아직 안 넣은 분만’을 쓸 수 없어요.'
const MARK_FAILED = '‘리비짓에 넣음’ 표시를 저장하지 못했어요. 다음에 또 나올 수 있어요.'
const EXCEL_FAILED = '엑셀 파일을 만들지 못했어요. 다시 눌러 주세요.'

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
  fu('f|1|1042|2026-12-02', '1042', '김하늘', '010-0000-1101', '2026-12-02', { visitKind: '주사', evidence: '2주 뒤 주사 예정', revisit: true }),
  fu('f|2|2213|2026-12-02', '2213', '박서준', '010-0000-1102', '2026-12-02', { evidence: '1주 후 F/U', revisit: true }),
  fu('f|3|587|2026-12-03', '587', '이도윤', '010-0000-1103', '2026-12-03', { evidence: '12/3 내원' }),
  fu('f|4|3120|2026-12-29', '3120', '최유나', '010-0000-1104', '2026-12-29', { visitKind: '주사', evidence: '4주 후 연골주사' }),
  fu('f|5|0076|2026-12-08', '0076', '정민호', '02-000-1105', '2026-12-08', { evidence: '다음 주 화요일 재진' }),
  fu('f|6|1880|2026-12-06', '1880', '한소율', '010-0000-1106', '2026-12-06', { evidence: '5일 뒤 재진' }),
  fu('f|7|77|2026-12-04', '77', '조건분', '010-0000-1107', '2026-12-04', { plan: '조건부' }),
  fu('f|8|88|2027-01-05', '88', '먼분', '010-0000-1108', '2027-01-05'),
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
// 표에 나오는 차례(예약일자 → 이름, 아직 안 넣은 분만)
const FU_ORDER = ['이도윤', '한소율', '정민호', '최유나']
const FU_KEYS = ['f|3|587|2026-12-03', 'f|6|1880|2026-12-06', 'f|5|0076|2026-12-08', 'f|4|3120|2026-12-29']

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
    rc('r|cart|412|2026-12-10', '연골주사', '412', '문지호', '010-0000-3301', '2026-12-10', '아라간 3회째'),
    rc('r|vitd|3305|2026-12-07', '비타민D 주사', '3305', '배수아', '010-0000-3302', '2026-12-07', '비타민D 근육주사'),
    rc('r|cart|58|2026-12-13', '연골주사', '58', '임채원', '010-0000-3303', '2026-12-13', '연골주사 1회'),
  ],
}

type PanelProps = Parameters<typeof RevisitPanel>[0]
type Options = {
  tool?: 'followup' | 'recall'
  view?: PanelProps['view']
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
  const saveDefaults = options.saveDefaults ?? vi.fn(async () => 'ok' as const)
  const state: { tool: 'followup' | 'recall'; view: PanelProps['view']; defaults: RevisitDefaults; open: boolean; closed: ClosedInfo } = {
    tool: options.tool ?? 'followup',
    view: options.view ?? (options.tool === 'recall' ? RC_VIEW : FU_VIEW),
    defaults: options.defaults ?? { ...REVISIT_DEFAULTS },
    open: true,
    closed: options.closed ?? null,
  }
  const element = () => {
    const common = {
      today: TODAY,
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
      onClose,
    }
    return state.tool === 'recall' ? (
      <RevisitPanel tool="recall" view={state.view as Pick<RecallView, 'rows'>} {...common} />
    ) : (
      <RevisitPanel tool="followup" view={state.view as Pick<FollowupView, 'rows' | 'undecided'>} {...common} />
    )
  }
  const view = render(element())
  const redraw = (patch: Partial<typeof state>) => {
    Object.assign(state, patch)
    view.rerender(element())
  }
  return { ...view, posted, send, reload, onClose, saveDefaults, redraw, user: userEvent.setup() }
}

const panel = () => within(screen.getByRole('region', { name: '리비짓 캘린더용 엑셀' }))
const box = (name: string) => screen.getByRole('textbox', { name }) as HTMLInputElement
const value = (name: string) => box(name).value
/** 표의 이름 칸 값들(위에서 아래로) */
const names = () =>
  screen
    .queryAllByRole('textbox')
    .filter((input) => / 이름$/.test(input.getAttribute('aria-label') ?? ''))
    .map((input) => (input as HTMLInputElement).value)
const download = () => screen.getByRole('button', { name: '리비짓 양식으로 받기' })
const unsentBox = () => screen.getByRole('checkbox', { name: '아직 안 넣은 분만' }) as HTMLInputElement
const edit = (name: string, text: string) => fireEvent.change(box(name), { target: { value: text } })
const bytes = () => new Uint8Array([80, 75, 3, 4]).buffer

describe('RevisitPanel 열기·글 (AC-9604.1·AC-9604.2·AC-9604.3)', () => {
  it('AC-9604.2: F/U 칸은 제목·설명·넣을 날짜(T+1~T+30)·[바꾸기]·`아직 안 넣은 분만`(켜짐)이다', () => {
    setup()
    const p = panel()
    expect(p.getByRole('heading', { level: 3, name: '리비짓 캘린더용 엑셀' })).toBeTruthy()
    expect(p.getByText(FU_DESC)).toBeTruthy()
    expect(p.getByText('12월 2일 (수) ~ 12월 31일 (목)').parentElement!.textContent).toBe('넣을 날짜 12월 2일 (수) ~ 12월 31일 (목)')
    expect(p.getByRole('button', { name: '바꾸기' })).toBeTruthy()
    expect(unsentBox().checked).toBe(true)
    expect(p.getByRole('button', { name: '닫기' })).toBeTruthy()
  })

  it('AC-9604.2: 정기 주사 칸의 설명은 `정기 주사 다음 예정일로 …`이다', () => {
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
    edit('이도윤 메모', '전화 먼저')
    t.redraw({ open: false })
    expect(t.container.querySelector('section')!.hidden).toBe(true)
    expect(screen.queryByRole('region', { name: '리비짓 캘린더용 엑셀' })).toBeNull()
    t.redraw({ open: true })
    expect(value('이도윤 메모')).toBe('전화 먼저')
  })

  it('AC-9604.3: [바꾸기]를 누르면 시작 날짜·끝 날짜 칸이 나오고 고친 기간으로 줄을 다시 만든다. 도구 고르기는 건드리지 않는다', async () => {
    const t = setup()
    await t.user.click(screen.getByRole('button', { name: '바꾸기' }))
    const from = screen.getByLabelText('시작 날짜') as HTMLInputElement
    const to = screen.getByLabelText('끝 날짜') as HTMLInputElement
    expect([from.type, from.value, to.type, to.value]).toEqual(['date', '2026-12-02', 'date', '2026-12-31'])
    fireEvent.change(to, { target: { value: '2026-12-06' } })
    expect(names()).toEqual(['이도윤', '한소율'])
    expect(panel().getByText('12월 2일 (수) ~ 12월 6일 (일)')).toBeTruthy()
    expect(t.posted).toEqual([])
  })

  it('AC-9604.3: 끝이 시작보다 앞이면 시작 하루다', async () => {
    const t = setup()
    await t.user.click(unsentBox())
    await t.user.click(screen.getByRole('button', { name: '바꾸기' }))
    fireEvent.change(screen.getByLabelText('끝 날짜'), { target: { value: '2026-11-25' } })
    expect(names()).toEqual(['김하늘', '박서준'])
  })
})

describe('RevisitPanel 줄 고르기·채우기 (AC-9604.4·AC-9604.5·AC-9604.6)', () => {
  it('AC-9604.4: F/U는 예정이고 넣을 날짜 안인 줄을 예약일자 → 이름 차례로, 넣음 표시가 있는 줄은 빼고 `이미 넣은 N명은 뺐어요`다', () => {
    setup()
    expect(names()).toEqual(FU_ORDER)
    expect(panel().getByText('이미 넣은 2명은 뺐어요')).toBeTruthy()
  })

  it('AC-9604.4: `아직 안 넣은 분만`을 끄면 넣은 줄도 나오고 뺀 수 글이 없다', async () => {
    const t = setup()
    await t.user.click(unsentBox())
    expect(unsentBox().checked).toBe(false)
    expect(names()).toEqual(['김하늘', '박서준', ...FU_ORDER])
    expect(panel().queryByText(/이미 넣은/)).toBeNull()
  })

  it('AC-9604.4·AC-9604.5: 정기 주사는 다음 예정일이 넣을 날짜 안인 줄이고 진료항목은 주사 종류 이름이다', () => {
    setup({ tool: 'recall' })
    expect(names()).toEqual(['배수아', '문지호', '임채원'])
    expect(value('배수아 진료항목')).toBe('비타민D 주사')
    expect(value('배수아 예약일자')).toBe('2026-12-07')
    expect(value('배수아 전화번호')).toBe('01000003302')
    expect(value('배수아 차트번호')).toBe('3305')
  })

  it('AC-9604.5: F/U 10칸은 처음 넣는 값·이름·숫자만 전화·빈 주민등록번호·차트번호·다음 날짜·구분별 진료항목이다', () => {
    setup()
    const cellsOf = (name: string) => ['진료상태', '이름', '전화번호', '주민등록번호', '차트번호', '예약일자', '예약시간', '진료항목', '담당자', '메모'].map((c) => value(`${name} ${c}`))
    expect(cellsOf('이도윤')).toEqual(['예약 예정', '이도윤', '01000001103', '', '587', '2026-12-03', '', '진료', '', ''])
    expect(cellsOf('최유나')).toEqual(['예약 예정', '최유나', '01000001104', '', '3120', '2026-12-29', '', '주사', '', ''])
    expect(value('정민호 차트번호')).toBe('0076')
  })

  it('AC-9604.6: F/U 표 마지막 글 칸은 `원장님이 쓴 말 (파일에 안 들어감)`이고 그 줄의 근거 문구를 보인다', () => {
    setup()
    const p = panel()
    expect(p.getByRole('columnheader', { name: '원장님이 쓴 말 (파일에 안 들어감)' })).toBeTruthy()
    const note = p.getByText('12/3 내원')
    expect(note.closest('tr')!.contains(box('이도윤 이름'))).toBe(true)
  })

  it('AC-9604.6: 정기 주사 표 마지막 글 칸은 `근거 문구 (파일에 안 들어감)`이다', () => {
    setup({ tool: 'recall' })
    expect(panel().getByRole('columnheader', { name: '근거 문구 (파일에 안 들어감)' })).toBeTruthy()
    expect(panel().getByText('아라간 3회째')).toBeTruthy()
  })
})

describe('RevisitPanel 칸 고치기·줄 더하기·빼기 (AC-9605.1·AC-9605.2)', () => {
  it('AC-9605.1: 고친 칸은 파란 칸이고 처음 값으로 되돌리면 보통이다', () => {
    setup()
    edit('이도윤 진료항목', '도수치료')
    expect(value('이도윤 진료항목')).toBe('도수치료')
    expect(box('이도윤 진료항목').className).toMatch(/\bbg-accent-soft\b/)
    expect(box('한소율 진료항목').className).not.toMatch(/\bbg-accent-soft\b/)
    edit('이도윤 진료항목', '진료')
    expect(box('이도윤 진료항목').className).not.toMatch(/\bbg-accent-soft\b/)
  })

  it('AC-9605.2: [줄 더하기]는 맨 아래에 진료상태·예약시간·담당자·메모만 처음 넣는 값인 새 줄을 만든다', async () => {
    const t = setup({ defaults: { ...REVISIT_DEFAULTS, status: '예약 확정', time: '09:00', staff: '김원장', memo: '메모1' } })
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    expect(names()).toEqual([...FU_ORDER, ''])
    const cells = ['진료상태', '이름', '전화번호', '주민등록번호', '차트번호', '예약일자', '예약시간', '진료항목', '담당자', '메모'].map((c) => value(`새 줄 ${c}`))
    expect(cells).toEqual(['예약 확정', '', '', '', '', '', '09:00', '', '김원장', '메모1'])
  })

  it('AC-9605.2: ×(`{이름} 줄 빼기`)는 그 줄을 표에서 뺀다', async () => {
    const t = setup()
    await t.user.click(screen.getByRole('button', { name: '이도윤 줄 빼기' }))
    expect(names()).toEqual(['한소율', '정민호', '최유나'])
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    await t.user.click(screen.getByRole('button', { name: '새 줄 줄 빼기' }))
    expect(names()).toEqual(['한소율', '정민호', '최유나'])
  })
})

const CLOSED: ClosedInfo = { hours: [...DEFAULT_HOURS], closedDates: ['2026-12-07'] }

describe('RevisitPanel 쉬는 날·휴대폰 아님·알림 줄 (AC-9605.3·AC-9605.4·AC-9605.5)', () => {
  it('AC-9605.3: 일요일 예약일자는 노란 칸이고 [다음 진료일로]는 다음 날(월)로 바꾼다(병원 정보 없음 → 일요일만)', async () => {
    const t = setup()
    expect(box('한소율 예약일자').closest('td')!.className).toMatch(/\bbg-warning-soft\b/)
    expect(box('이도윤 예약일자').closest('td')!.className).not.toMatch(/\bbg-warning-soft\b/)
    await t.user.click(within(box('한소율 예약일자').closest('td')!).getByRole('button', { name: '다음 진료일로' }))
    expect(value('한소율 예약일자')).toBe('2026-12-07')
    expect(box('한소율 예약일자').closest('td')!.className).not.toMatch(/\bbg-warning-soft\b/)
    expect(box('한소율 예약일자').className).toMatch(/\bbg-accent-soft\b/)
  })

  it('AC-9605.3: 병원 정보의 휴진일도 노란 칸이고 [다음 진료일로]는 휴진일을 건너뛴다', async () => {
    const t = setup({ closed: CLOSED })
    edit('이도윤 예약일자', '2026-12-07')
    expect(box('이도윤 예약일자').closest('td')!.className).toMatch(/\bbg-warning-soft\b/)
    await t.user.click(within(box('한소율 예약일자').closest('td')!).getByRole('button', { name: '다음 진료일로' }))
    expect(value('한소율 예약일자')).toBe('2026-12-08')
  })

  it('AC-9605.4: 휴대폰이 아닌 번호는 빨간 칸·`휴대폰 아님`이고 고치면 다시 본다', () => {
    setup()
    const cell = () => box('정민호 전화번호').closest('td')!
    expect(value('정민호 전화번호')).toBe('020001105')
    expect(within(cell()).getByText('휴대폰 아님')).toBeTruthy()
    edit('정민호 전화번호', '010-1234-5678')
    expect(within(cell()).queryByText('휴대폰 아님')).toBeNull()
    edit('이도윤 전화번호', '')
    expect(within(box('이도윤 전화번호').closest('td')!).getByText('휴대폰 아님')).toBeTruthy()
  })

  it('AC-9605.5: 표 위 한 줄에 쉬는 날 N명 · 휴대폰이 아닌 번호 N명 · 직접 고친 칸 설명이다', () => {
    setup()
    const line = panel().getByText('직접 고친 칸').closest('p, div')!
    expect(line.textContent).toBe('일요일 · 쉬는 날 1명 — 그날 카톡이 가요. 날짜를 확인해 주세요휴대폰이 아닌 번호 1명 — 카톡이 못 가요직접 고친 칸')
    const table = panel().getAllByRole('table')[0]!
    expect(line.compareDocumentPosition(table) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
  })

  it('AC-9605.5: 하나만 있으면 그것만, 둘 다 0이면 줄이 없다', () => {
    setup()
    edit('정민호 전화번호', '01012345678')
    expect(panel().queryByText(/휴대폰이 아닌 번호/)).toBeNull()
    expect(panel().getByText(/일요일 · 쉬는 날 1명/)).toBeTruthy()
    edit('한소율 예약일자', '2026-12-07')
    expect(panel().queryByText(/일요일 · 쉬는 날/)).toBeNull()
    expect(panel().queryByText('직접 고친 칸')).toBeNull()
  })
})

describe('RevisitPanel 칸 문제 (AC-9605.6)', () => {
  it('AC-9605.6: 이름이 비면 빨간 칸이고 [리비짓 양식으로 받기]가 막히며 표 아래 확인 글이다. 눌러도 보내지 않는다', async () => {
    const t = setup()
    expect(download().getAttribute('aria-disabled')).toBeNull()
    expect(panel().queryByText(PROBLEM)).toBeNull()
    edit('이도윤 이름', '')
    const nameBox = screen.getAllByRole('textbox', { name: '새 줄 이름' })[0]!
    expect(nameBox.getAttribute('aria-invalid')).toBe('true')
    expect(download().getAttribute('aria-disabled')).toBe('true')
    expect(panel().getByText(PROBLEM)).toBeTruthy()
    await t.user.click(download())
    expect(t.posted).toEqual([])
  })

  it('AC-9605.6: 예약일자가 날짜가 아니거나 예약시간이 HH:MM이 아니면 막히고, 고치면 풀린다', () => {
    setup()
    edit('한소율 예약일자', '12월 6일')
    expect(download().getAttribute('aria-disabled')).toBe('true')
    edit('한소율 예약일자', '2026-12-09')
    edit('정민호 예약시간', '9:00')
    expect(box('정민호 예약시간').getAttribute('aria-invalid')).toBe('true')
    expect(download().getAttribute('aria-disabled')).toBe('true')
    edit('정민호 예약시간', '09:00')
    expect(download().getAttribute('aria-disabled')).toBeNull()
    expect(panel().queryByText(PROBLEM)).toBeNull()
  })
})

describe('RevisitPanel 날짜 미정 (AC-9605.7)', () => {
  it('AC-9605.7: F/U 칸에는 날짜 미정 목록이 있고 [넣기]하면 큰 표 맨 아래 줄로 들어가며 목록에서 빠진다', async () => {
    const t = setup()
    expect(panel().getByText('날짜 미정 2명')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('오지환 날짜'), { target: { value: '2026-12-09' } })
    await t.user.click(within(screen.getByLabelText('오지환 날짜').closest('tr')!).getByRole('button', { name: '넣기' }))
    expect(names()).toEqual([...FU_ORDER, '오지환'])
    expect(value('오지환 예약일자')).toBe('2026-12-09')
    expect(value('오지환 진료항목')).toBe('진료')
    expect(value('오지환 전화번호')).toBe('01000001201')
    expect(value('오지환 차트번호')).toBe('920')
    expect(panel().getByText('날짜 미정 1명')).toBeTruthy()
    expect(screen.queryByLabelText('오지환 날짜')).toBeNull()
  })

  it('AC-9605.7: 넣은 줄을 ×로 빼면 목록으로 돌아온다', async () => {
    const t = setup()
    fireEvent.change(screen.getByLabelText('서다인 날짜'), { target: { value: '2026-12-10' } })
    await t.user.click(within(screen.getByLabelText('서다인 날짜').closest('tr')!).getByRole('button', { name: '넣기' }))
    await t.user.click(screen.getByRole('button', { name: '서다인 줄 빼기' }))
    expect(names()).toEqual(FU_ORDER)
    expect(panel().getByText('날짜 미정 2명')).toBeTruthy()
    expect(screen.getByLabelText('서다인 날짜')).toBeTruthy()
  })

  it('AC-9605.7: `아직 안 넣은 분만`이 켜져 있으면 넣음 표시가 있는 사람은 목록에 없다', async () => {
    const t = setup({ view: { rows: FU_ROWS, undecided: [...UNDECIDED, und('f|11|11|', '11', '넣은분', '010-0000-1203', { revisit: true })] } })
    expect(panel().getByText('날짜 미정 2명')).toBeTruthy()
    expect(screen.queryByLabelText('넣은분 날짜')).toBeNull()
    expect(panel().getByText('이미 넣은 3명은 뺐어요')).toBeTruthy()
    await t.user.click(unsentBox())
    expect(panel().getByText('날짜 미정 3명')).toBeTruthy()
  })

  it('AC-9605.7: 정기 주사 칸에는 날짜 미정 칸이 없다', () => {
    setup({ tool: 'recall' })
    expect(panel().queryByText(/날짜 미정/)).toBeNull()
  })
})

describe('RevisitPanel 표 아래·받기·표시 (AC-9604.7·AC-9606.3·AC-9606.5·AC-9606.6·AC-9606.7)', () => {
  it('AC-9604.7: 표 아래는 `N줄 · 예약시간이 빈 칸은 …` · [리비짓 양식으로 받기] · [리비짓 열기]와 차례 글 셋이다(F/U 파일 이름)', () => {
    setup()
    const p = panel()
    expect(p.getByText('4줄').parentElement!.textContent).toBe('4줄 · 예약시간이 빈 칸은 리비짓에 ‘시간 미정’으로 들어가요')
    expect(p.getByText('4줄').tagName).toBe('B')
    expect(download()).toBeTruthy()
    expect(p.getByText('리비짓 열기')).toBeTruthy()
    expect(p.getAllByRole('listitem').map((li) => li.textContent)).toEqual([
      `1. [리비짓 양식으로 받기] → 파일(${FU_FILE})이 받아져요.`,
      '2. [리비짓 열기] → 리비짓 캘린더 → 엑셀 업로드에 그 파일을 올려요. 리비짓이 그 날짜에 맞춰 카톡을 보내요.',
      '3. 주민등록번호는 웹앱이 읽지 않아 비어 있어요. 리비짓이 달라고 하면 직접 넣어 주세요.',
    ])
  })

  it('AC-9604.7: 정기 주사 파일 이름은 리비짓캘린더_정기주사_{오늘}.xlsx이다', () => {
    setup({ tool: 'recall' })
    expect(panel().getAllByRole('listitem')[0]!.textContent).toBe('1. [리비짓 양식으로 받기] → 파일(리비짓캘린더_정기주사_2026-12-01.xlsx)이 받아져요.')
    expect(panel().getByText('3줄')).toBeTruthy()
  })

  it('AC-9606.3: 받기는 줄마다 10칸 글을 Worker에 보내고, 답을 받으면 내려받은 뒤 명단에서 온 줄만 v| 표시를 보낸다([줄 더하기] 줄은 표시하지 않는다)', async () => {
    const t = setup()
    edit('이도윤 메모', '전화 먼저')
    await t.user.click(screen.getByRole('button', { name: '줄 더하기' }))
    edit('새 줄 이름', '추가분')
    edit('추가분 예약일자', '2026-12-10')
    await t.user.click(download())
    expect(t.posted).toEqual([
      {
        type: 'revisit-excel',
        ask: 1,
        tool: 'followup',
        today: TODAY,
        rows: [
          ['예약 예정', '이도윤', '01000001103', '', '587', '2026-12-03', '', '진료', '', '전화 먼저'],
          ['예약 예정', '한소율', '01000001106', '', '1880', '2026-12-06', '', '진료', '', ''],
          ['예약 예정', '정민호', '020001105', '', '0076', '2026-12-08', '', '진료', '', ''],
          ['예약 예정', '최유나', '01000001104', '', '3120', '2026-12-29', '', '주사', '', ''],
          ['예약 예정', '추가분', '', '', '', '2026-12-10', '', '', '', ''],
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
    expect(value('이도윤 메모')).toBe('')
    expect(names()).toEqual(FU_ORDER)
  })

  it('AC-9606.3: 날짜 미정에서 넣은 줄도 표시한다(v|f|…| 열쇠)', async () => {
    const t = setup()
    fireEvent.change(screen.getByLabelText('오지환 날짜'), { target: { value: '2026-12-09' } })
    await t.user.click(within(screen.getByLabelText('오지환 날짜').closest('tr')!).getByRole('button', { name: '넣기' }))
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 5 })
    expect(t.posted[1]).toMatchObject({ type: 'revisit-mark', keys: [...FU_KEYS.map((key) => `v|${key}`), 'v|f|9|920|'], on: true })
  })

  it('AC-9606.3: 다른 도구·다른 요청 번호의 답은 받지 않는다', async () => {
    const t = setup()
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'followup', ok: true, bytes: bytes(), fileName: 'F-U명단_x.xlsx', count: 3 })
    await t.send({ type: 'excel', ask: 7, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 3 })
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-recall', ok: true, bytes: bytes(), fileName: 'x.xlsx', count: 3 })
    await t.send({ type: 'marked', key: 'f|3|587|2026-12-03', ok: false, code: 'E-STORE-FAILED', counts: null })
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
    expect(panel().getByText('이미 넣은 6명은 뺐어요')).toBeTruthy()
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
    edit('이도윤 진료상태', '예약 확정')
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 6 })
    expect(value('이도윤 진료상태')).toBe('예약 예정')
    expect(names()).toEqual(['김하늘', '박서준', ...FU_ORDER])
    expect(panel().queryByText(/새로 넣을 분이 없어요/)).toBeNull()
  })

  it('AC-9606.7: 표시 저장이 실패하면 표 아래에 다음에 또 나올 수 있다는 줄과 오류 번호다(파일은 받았다)', async () => {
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
    edit('이도윤 메모', '전화 먼저')
    await t.user.click(download())
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: false, code: 'E-PATIENTS-EXCEL' })
    expect(saved.calls).toEqual([])
    expect(t.posted).toHaveLength(1)
    expect(panel().getByText(EXCEL_FAILED).closest('p')!.textContent).toContain('오류 번호 E-PATIENTS-EXCEL')
    expect(value('이도윤 메모')).toBe('전화 먼저')
    // 다시 누를 수 있다
    expect(download().getAttribute('aria-disabled')).toBeNull()
    await t.user.click(download())
    expect(t.posted[1]).toMatchObject({ type: 'revisit-excel', ask: 2 })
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

describe('RevisitPanel 넣음 표시를 못 불러옴 (AC-9604.9)', () => {
  it('AC-9604.9: `아직 안 넣은 분만`은 꺼진 채 막히고 그 아래 글 + 오류 번호 + [다시 불러오기]다', async () => {
    const t = setup({ marksLoaded: false, marksCode: 'E-STORE-BROKEN' })
    expect(unsentBox().checked).toBe(false)
    expect(unsentBox().getAttribute('aria-disabled')).toBe('true')
    await t.user.click(unsentBox())
    expect(unsentBox().checked).toBe(false)
    expect(names()).toEqual(['김하늘', '박서준', ...FU_ORDER])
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
    await t.send({ type: 'excel', ask: 1, tool: 'revisit-followup', ok: true, bytes: bytes(), fileName: FU_FILE, count: 6 })
    expect(saved.calls).toHaveLength(1)
    expect(t.posted.map((m) => m.type)).toEqual(['revisit-excel'])
  })
})

describe('RevisitPanel 처음 넣는 값 (AC-9607.1·AC-9607.3·AC-9607.4)', () => {
  const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement

  it('AC-9607.1: 접힌 `처음 넣는 값 (이 병원 모든 PC가 같이 써요)` 안에 여덟 칸·[저장]·안내 글이 있다', () => {
    setup()
    const summary = panel().getByText('처음 넣는 값 (이 병원 모든 PC가 같이 써요)')
    expect(summary.tagName).toBe('SUMMARY')
    expect((summary.closest('details') as HTMLDetailsElement).open).toBe(false)
    const labels = ['진료상태', '진료항목 — F/U 구분이 주사', '진료항목 — F/U 구분이 F/U', '진료항목 — 정기 주사', '예약시간', '담당자', '메모', '리비짓 주소 ([리비짓 열기])']
    expect(labels.map((label) => field(label).value)).toEqual(['예약 예정', '주사', '진료', '', '', '', '', ''])
    expect(['진료항목 — 정기 주사', '예약시간', '담당자', '메모'].map((label) => field(label).placeholder)).toEqual(['주사 종류 이름', '시간 미정', '비움', '비움'])
    const details = within(summary.closest('details')!)
    expect(details.getByRole('button', { name: '저장' })).toBeTruthy()
    expect(details.getByText('쉬는 날은 예약 탭의 휴진일을 따라요 · 담당자는 리비짓에 등록된 이름 그대로')).toBeTruthy()
  })

  it('AC-9607.1: 정기 주사 칸도 같은 여덟 칸이다', () => {
    setup({ tool: 'recall' })
    for (const label of ['진료상태', '진료항목 — F/U 구분이 주사', '진료항목 — F/U 구분이 F/U', '진료항목 — 정기 주사', '예약시간', '담당자', '메모', '리비짓 주소 ([리비짓 열기])']) {
      expect(field(label), label).toBeTruthy()
    }
  })

  it('AC-9607.3: 맞는 값이면 저장하고 `저장했어요`다', async () => {
    const t = setup()
    fireEvent.change(field('진료상태'), { target: { value: '예약 확정' } })
    fireEvent.change(field('리비짓 주소 ([리비짓 열기])'), { target: { value: 're-visit.kr/abc/hospital/calendar' } })
    await t.user.click(screen.getByRole('button', { name: '저장' }))
    expect(t.saveDefaults).toHaveBeenCalledWith({ ...REVISIT_DEFAULTS, status: '예약 확정', url: 're-visit.kr/abc/hospital/calendar' })
    expect(await panel().findByText('저장했어요')).toBeTruthy()
  })

  it.each([
    ['진료상태', '', '진료상태를 적어 주세요(30자까지).'],
    ['담당자', '가'.repeat(31), '진료항목·담당자는 30자, 메모는 100자까지예요.'],
    ['메모', '가'.repeat(101), '진료항목·담당자는 30자, 메모는 100자까지예요.'],
    ['예약시간', '9시', '예약시간은 14:30처럼 적거나 비워 두세요.'],
    ['리비짓 주소 ([리비짓 열기])', 'https://evil.example.com/x', '리비짓 주소는 re-visit.kr 주소만 넣을 수 있어요.'],
    ['메모', '010-1234-5678', '전화번호·주민번호·메일 모양은 처음 넣는 값에 넣을 수 없어요.'],
  ])('AC-9607.3: %s = %s 이면 저장하지 않고 까닭 한 줄이다', async (label, text, reason) => {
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
    t.redraw({ defaults: { ...REVISIT_DEFAULTS, status: '예약 확정', itemFollowup: '재진', time: '10:00' } })
    expect(value('이도윤 진료상태')).toBe('예약 확정')
    expect(value('이도윤 예약시간')).toBe('10:00')
    expect(value('이도윤 진료항목')).toBe('도수')
    expect(value('한소율 진료항목')).toBe('재진')
    expect(box('이도윤 진료항목').className).toMatch(/\bbg-accent-soft\b/)
    expect(box('한소율 진료항목').className).not.toMatch(/\bbg-accent-soft\b/)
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

// ── 울타리(AC-9608.1·AC-9605.2): 진짜 useRevisitSettings + Supabase 흉내로 처음부터 끝까지 해 보고 나간 것을 본다 ──
function WithSettings(props: Omit<Extract<PanelProps, { tool: 'followup' }>, 'settings'>) {
  const settings = useRevisitSettings()
  if (settings.state !== 'ready') return null
  return <RevisitPanel {...props} settings={settings} />
}

describe('RevisitPanel 울타리 (AC-9608.1·AC-9605.2)', () => {
  it('AC-9608.1·AC-9605.2: 고치기·더하기·받기·표시·처음 넣는 값 저장을 다 해도 서버·브라우저 저장소로 환자 값이 가지 않는다', async () => {
    sb.row = { enabled: true, defaults: { v: 1 } }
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
    edit('이도윤 메모', '전화 먼저')
    await user.click(screen.getByRole('button', { name: '줄 더하기' }))
    edit('새 줄 이름', '추가분')
    edit('추가분 예약일자', '2026-12-10')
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
    for (const secret of ['이도윤', '한소율', '정민호', '최유나', '추가분', '오지환', '010', '0000', '1103', '587', '0076', '3120', '2026-12-03', '전화 먼저']) {
      expect(sent, secret).not.toContain(secret)
    }
    expect(setItem).not.toHaveBeenCalled()
    expect(fetchSpy).not.toHaveBeenCalled()
    // 도우미로 가는 것은 Worker를 거치는 두 메시지뿐이다(고친 값 저장 같은 다른 메시지가 없다)
    expect(posted.map((m) => m.type)).toEqual(['revisit-excel', 'revisit-mark'])
  })
})
