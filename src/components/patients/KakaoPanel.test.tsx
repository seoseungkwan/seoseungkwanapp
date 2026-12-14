// @vitest-environment jsdom
import { createClient } from '@supabase/supabase-js'
import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import type { ReactNode } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ViewingProvider } from '@/components/shell/viewing'
import { errorInfo } from '@/lib/errors'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import type { KakaoSettings } from '@/types/kakao'
import type { FollowupRow } from '@/types/patients'
import { KakaoBlocked, KakaoPanel, useKakaoSetup, type KakaoSetup } from './KakaoPanel'

// 환자 탭 [카톡 보내기] 칸(spec kakao-alimtalk REQ-11317 · 11318, design.md 3-4 · 9절, 시안 ?s=fu · ?s=lapsed, TASK-14).
// 저장 층은 진짜다: 진짜 postgrest-js에 가짜 fetch만 넣어 서버로 떠나는 요청 글자 전체를 본다(AC-11317.3). 이름 · 차트번호 · 전화는 모두 지어낸 것이다

type Reply = unknown | Error | { status: number; error: unknown }
const net = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => net.client }))

type Sent = { path: string; query: URLSearchParams; body: unknown; raw: string }
let sent: Sent[] = []
/** 길(표 · 함수 이름)마다 답 */
let answers: Record<string, Reply | ((s: Sent) => Reply | Promise<Reply>)> = {}

const DENIED = { status: 403, error: { message: 'secret detail', code: '42501' } }
const ROW = {
  enabled: true,
  mode: 'rec',
  pre_at: '20:00:00',
  day_at: '08:00:00',
  confirm_default: true,
  day_limit: 300,
  kind_map: {},
  pc_tag: null,
  seen_at: null,
  paused_day: null,
  resumed_day: null,
  live_day: null,
  channel_id: null,
  channel_name: null,
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(new Date('2026-12-14T14:20:00+09:00'))
  sent = []
  answers = { calendar_appts: [], kakao_msgs: [], 'rpc/kakao_add_one': { made: 2, appt: 0, again: 0 }, kakao_settings: [ROW], kakao_templates: [] }
  net.client = createClient('http://localhost:54321', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input))
        const one: Sent = {
          path: url.pathname.replace('/rest/v1/', ''),
          query: url.searchParams,
          body: init?.body == null ? undefined : JSON.parse(String(init.body)),
          raw: `${init?.method} ${decodeURIComponent(url.href)} ${String(init?.body ?? '')}`,
        }
        sent.push(one)
        const answer = answers[one.path]
        const reply = await (typeof answer === 'function' ? (answer as (s: Sent) => Reply)(one) : answer)
        if (reply instanceof Error) throw reply
        const bad = typeof reply === 'object' && reply !== null && 'status' in reply && 'error' in reply ? (reply as { status: number; error: unknown }) : null
        return new Response(JSON.stringify(bad ? bad.error : reply), { status: bad ? bad.status : 200, headers: { 'content-type': 'application/json' } })
      },
    },
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const TODAY = '2026-12-14'
const DAY = '2026-12-15' // 화요일

const fu = (name: string, chart: string, over: Partial<FollowupRow> = {}): FollowupRow => ({
  key: `f|${chart}|${name}|${DAY}`,
  chart,
  name,
  phone: `010-0000-${chart.padStart(4, '0')}`,
  lastVisit: '2026-12-01',
  next: DAY,
  nextLabel: DAY,
  plan: '예정',
  visitKind: 'F/U',
  site: '',
  tx: '',
  evidence: `근거글 ${name}`,
  contacted: false,
  ...over,
})
const FU = [
  fu('김하늘', '1042', { visitKind: '주사' }),
  fu('박민서', '2204', { visitKind: '주사' }),
  fu('이도윤', '587'),
  fu('정민호', '76', { phone: '051-000-1105' }),
  fu('최유나', '3120'),
  fu('글피분', '9001', { next: '2026-12-17' }),
]

const SETTINGS: KakaoSettings = {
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
}
const setupOf = (over: Partial<KakaoSettings> = {}): KakaoSetup => ({
  settings: { ...SETTINGS, ...over },
  templates: [...DEFAULT_TEMPLATES],
  clinic: { name: '가나정형외과의원', tel: '0510000000' },
})

const flush = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

/** 김하늘 = 예약 있음, 최유나 = 이미 만듦, 정민호 = 휴대폰 아님 → 박민서 · 이도윤 둘을 보낼 수 있다 */
async function open(kakao: KakaoSetup = setupOf(), rows: FollowupRow[] = FU) {
  answers.calendar_appts = [{ chart: ' 1042 ' }]
  answers.kakao_msgs = [{ chart: '3120', due_at: '2026-12-12T05:00:00+00:00' }]
  const view = render(<KakaoPanel view={{ rows }} today={TODAY} kakao={kakao} />)
  await flush()
  return view
}
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const sendButton = () => button(/보내기$/)
const box = (name: string) => screen.getByRole('checkbox', { name: `${name} 고르기` }) as HTMLInputElement
const adds = () => sent.filter((s) => s.path === 'rpc/kakao_add_one')
const READ = errorInfo('E-KAKAO-READ')
const SAVE = errorInfo('E-KAKAO-SAVE')

describe('AC-11317.1 카톡 보내기 칸', () => {
  it('AC-11317.1 제목 · 칩 · 오실 날(처음은 내일) · 바꾸기 · 보낼 때 셋 · 표 · 미리 보기 · 도움 글이 시안 글 그대로다', async () => {
    const { container } = await open()
    expect(screen.getByRole('region', { name: '카톡 보내기' })).toBeTruthy()
    expect(screen.getByRole('heading', { level: 3, name: '카톡 보내기' })).toBeTruthy()
    expect(screen.getByText('시험 중 · 기록만')).toBeTruthy()
    expect(container.textContent).toContain('오실 날 12월 15일 (화)')
    expect(button('바꾸기').getAttribute('aria-expanded')).toBe('false')
    const when = within(screen.getByRole('group', { name: '보낼 때' })).getAllByRole('button')
    expect(when.map((b) => [b.textContent, b.getAttribute('aria-pressed')])).toEqual([
      ['전날 20:00', 'true'],
      ['당일 08:00', 'false'],
      ['지금', 'false'],
    ])
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['고르기', '받는 분', '휴대폰', '구분', '문구', '원장님이 쓴 말'])
    expect(screen.getByText('박민서님께 갈 카톡')).toBeTruthy()
    expect(container.textContent).toContain('▶ 예정일: 12월 15일 (화)')
    expect(sendButton().textContent).toBe('2명 오늘 20:00에 보내기')
    expect(screen.getByText('예약 탭에 예약이 있는 분은 예약 안내에 이미 들어 있어서 빼 두었어요. 한 분께 두 번 만들지 않아요.')).toBeTruthy()
  })

  it('AC-11317.1 내 번호로만 방식이면 칩이 `시험 중 · 내 번호로만`이다', async () => {
    await open(setupOf({ mode: 'me' }))
    expect(screen.getByText('시험 중 · 내 번호로만')).toBeTruthy()
  })

  it('AC-11317.1 문구는 그 병원이 고친 글로 보인다', async () => {
    const kakao = setupOf()
    const templates = kakao.templates.map((t) => (t.id === 'inj' ? { ...t, name: '주사 알림', body: '{환자명}님 고친 글' } : t))
    const { container } = await open({ ...kakao, templates })
    expect(within(box('박민서').closest('tr')!).getByText('주사 알림')).toBeTruthy()
    expect(container.textContent).toContain('박민서님 고친 글')
  })

  it('AC-11322.1 · AC-11322.3 미리 보기에서 보이는 문구를 고쳐 저장한다. 저장된 문구가 없어 처음 글로 보이면 고칠 수 없다', async () => {
    const saveBody = vi.fn(async () => {})
    const { unmount } = await open({ ...setupOf(), saveBody })
    fireEvent.click(button('문구 고치기'))
    fireEvent.change(screen.getByRole('textbox', { name: '주사 예정일 안내' }), { target: { value: '{환자명}님 오세요' } })
    expect(screen.getByText('알림톡 도착').parentElement!.textContent).toBe('알림톡 도착박민서님 오세요')
    fireEvent.click(button('저장'))
    await flush()
    expect(saveBody).toHaveBeenCalledExactlyOnceWith(DEFAULT_TEMPLATES.find(({ id }) => id === 'inj'), '{환자명}님 오세요')
    fireEvent.click(button('문구 고치기'))
    fireEvent.click(box('박민서'))
    expect(screen.getByText('이도윤님께 갈 카톡')).toBeTruthy()
    expect(screen.queryByRole('textbox')).toBeNull()
    unmount()
    await open({ ...setupOf(), templates: [], saveBody })
    expect(screen.getByText('박민서님께 갈 카톡')).toBeTruthy()
    expect(screen.queryByRole('button', { name: '문구 고치기' })).toBeNull()
  })

  it('AC-11317.1 [바꾸기]로 오실 날을 바꾸면 그날 예정인 분과 그날 예약을 다시 본다. 지난 날은 받지 않는다', async () => {
    const user = userEvent.setup()
    const { container } = await open()
    await user.click(box('박민서'))
    await user.click(button('바꾸기'))
    const input = screen.getByLabelText('오실 날') as HTMLInputElement
    expect([input.type, input.value, input.min]).toEqual(['date', DAY, TODAY])
    fireEvent.change(input, { target: { value: '2026-12-13' } })
    await flush()
    expect(container.textContent).toContain('오실 날 12월 15일 (화)')
    fireEvent.blur(input)
    expect(input.value).toBe(DAY)

    answers.calendar_appts = []
    answers.kakao_msgs = []
    fireEvent.change(input, { target: { value: '2026-12-17' } })
    await flush()
    expect(container.textContent).toContain('오실 날 12월 17일 (목)')
    expect(sent.filter((s) => s.path === 'calendar_appts').map((s) => s.query.get('day'))).toEqual([`eq.${DAY}`, 'eq.2026-12-17'])
    expect(screen.getAllByRole('checkbox')).toHaveLength(1)
    expect(box('글피분').checked).toBe(true)
    expect(sendButton().textContent).toBe('1명 12월 16일 20:00에 보내기')
    // 되돌아오면 뺀 분도 처음처럼 골라져 있다
    fireEvent.change(input, { target: { value: DAY } })
    await flush()
    expect(box('박민서').checked).toBe(true)
  })

  it('AC-11324.5 · AC-11326.2 이은 문구면 강조 제목이 말풍선 위에 있고 빈 병원 전화는 실제로 나가는 글과 같다. [문구 고치기]는 없다', async () => {
    const link = { channelId: 'KA01PF1', vars: { 이름: '환자명', 전화: '병원전화' } as const, title: '주사 예정일 안내', sub: '가나의원' }
    const templates = DEFAULT_TEMPLATES.map((one) => (one.id === 'inj' ? { ...one, body: '{환자명}님, 문의 {병원전화}', solapiId: 'KA01TP1', talk: link } : one))
    await open({ ...setupOf(), templates, clinic: { name: '가나정형외과의원', tel: null }, saveBody: vi.fn(async () => {}) })
    expect(screen.getByText('알림톡 도착').parentElement!.textContent).toBe('알림톡 도착가나의원주사 예정일 안내박민서님, 문의 병원 전화')
    expect(screen.queryByRole('button', { name: '문구 고치기' })).toBeNull()
  })

  it('AC-11317.1 그날 오실 분이 없으면 표 · 보내는 단추 · 미리 보기가 없다', async () => {
    await open(setupOf(), [FU[5]!])
    expect(screen.getByText('이 날 오실 분이 없어요.')).toBeTruthy()
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('button', { name: /보내기$/ })).toBeNull()
    expect(screen.queryByText(/님께 갈 카톡$/)).toBeNull()
  })
})

describe('AC-11317.5 시험판은 환자에게 안 나간다', () => {
  it.each(['rec', 'me'] as const)('AC-11317.5 방식 %s: 보내기 단추 바로 위에 환자에게 나가지 않는다는 글이 있다', async (mode) => {
    await open(setupOf({ mode }))
    const note = screen.getByText('시험 중이라 환자에게는 아무것도 나가지 않아요.')
    expect(note.tagName).toBe('B')
    expect(note.parentElement!.textContent).toBe('시험 중이라 환자에게는 아무것도 나가지 않아요. 리비짓 카톡은 지금처럼 그대로 나가요.')
    expect(note.parentElement!.nextElementSibling!.contains(sendButton())).toBe(true)
  })

  it('AC-11317.5 [지금]으로 보낸 뒤에도 보냈다고 적지 않는다', async () => {
    const user = userEvent.setup()
    await open()
    answers['rpc/kakao_add_one'] = () => {
      // 서버가 적은 때는 누른 때보다 1초 늦고, 답은 2초 뒤에 온다
      answers.kakao_msgs = ['3120', '2204', '587'].map((chart) => ({ chart, due_at: '2026-12-14T05:20:01+00:00' }))
      vi.setSystemTime(new Date('2026-12-14T14:20:02+09:00'))
      return { made: 2, appt: 0, again: 0 }
    }
    await user.click(button('지금'))
    await user.click(sendButton())
    await flush()
    expect(screen.getAllByText('12월 14일 시험 · 환자에게 안 나감')).toHaveLength(3)
    expect(document.body.textContent).not.toMatch(/에 보냄|저절로 나가/)
  })
})

describe('AC-11317.2 고르기', () => {
  it('AC-11317.2 처음에 모두 골라져 있되 예약 있음 · 이미 보냄 · 휴대폰 아님은 빠져 있다', async () => {
    await open()
    expect(FU.slice(0, 5).map((row) => [row.name, box(row.name).checked, box(row.name).disabled])).toEqual([
      ['김하늘', false, true],
      ['박민서', true, false],
      ['이도윤', true, false],
      ['정민호', false, true],
      ['최유나', false, true],
    ])
    expect(screen.getByText('예약 있음 · 예약 안내에 있어요')).toBeTruthy()
    expect(screen.getByText('12월 12일 시험 · 환자에게 안 나감')).toBeTruthy()
    expect(screen.getByText('휴대폰이 아니에요')).toBeTruthy()
  })

  it('AC-11317.2 끄면 단추 수와 미리 보기가 따라 바뀌고, 0명이면 누를 수 없다', async () => {
    const user = userEvent.setup()
    await open()
    await user.click(box('박민서'))
    expect(sendButton().textContent).toBe('1명 오늘 20:00에 보내기')
    expect(screen.getByText('이도윤님께 갈 카톡')).toBeTruthy()
    await user.click(box('이도윤'))
    expect(sendButton().textContent).toBe('0명 오늘 20:00에 보내기')
    expect(sendButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(sendButton())
    expect(adds()).toEqual([])
  })

  it('AC-11317.2 그날 예약을 읽기 전 · 못 읽었을 때는 줄도 보내는 단추도 없다(예약 있는 분께 보내지 않게). [다시 불러오기]로 다시 읽는다', async () => {
    const user = userEvent.setup()
    answers.calendar_appts = () => new Promise(() => {})
    render(<KakaoPanel view={{ rows: FU }} today={TODAY} kakao={setupOf()} />)
    await flush()
    expect(screen.getByRole('status').textContent).toBe('예약을 불러오는 중이에요')
    expect(screen.queryByRole('checkbox')).toBeNull()
    cleanup()

    answers.calendar_appts = DENIED
    const { container } = render(<KakaoPanel view={{ rows: FU }} today={TODAY} kakao={setupOf()} />)
    await flush()
    expect(container.textContent).toContain(`${READ.what}. ${READ.fix}`)
    expect(container.textContent).toContain('오류 번호 E-KAKAO-READ')
    expect(container.textContent).not.toContain('secret')
    expect(screen.queryByRole('button', { name: /보내기$/ })).toBeNull()
    expect(screen.queryByRole('checkbox')).toBeNull()

    answers.calendar_appts = []
    await user.click(button('다시 불러오기'))
    await flush()
    expect(box('김하늘').checked).toBe(true)
    expect(container.textContent).not.toContain('E-KAKAO-READ')
  })
})

describe('AC-11317.3 보내기', () => {
  it('AC-11317.3 서버에는 차트번호 · 오실 날 · 보낼 때 · 문구 id만 간다. 이름 · 전화 · 원장님이 쓴 말은 어느 요청에도 없다', async () => {
    const user = userEvent.setup()
    await open()
    await user.click(sendButton())
    await flush()
    expect(adds().map((s) => s.body)).toEqual([
      {
        p_day: DAY,
        p_when: 'pre',
        p_items: [
          { chart: '2204', template: 'inj' },
          { chart: '587', template: 'fu' },
        ],
      },
    ])
    const raw = sent.map((s) => s.raw).join('\n')
    for (const row of FU) {
      expect(raw).not.toContain(row.name)
      expect(raw).not.toContain(row.phone)
      expect(raw).not.toContain(row.phone.replace(/-/g, ''))
      expect(raw).not.toContain(row.evidence)
    }
    expect(raw).not.toMatch(/근거글|010|\*\*\*/)
    expect(window.localStorage.length + window.sessionStorage.length).toBe(0)
  })

  it('AC-11317.3 보낸 뒤 그날 줄을 다시 읽어 `{날} {시각} 시험 대기`가 되고 다시 고를 수 없다', async () => {
    const user = userEvent.setup()
    await open()
    answers['rpc/kakao_add_one'] = () => {
      answers.kakao_msgs = ['3120', '2204', '587'].map((chart) => ({ chart, due_at: '2026-12-14T11:00:00+00:00' }))
      return { made: 2, appt: 0, again: 0 }
    }
    await user.click(sendButton())
    await flush()
    expect(screen.getByRole('status').textContent).toBe('보낼 카톡에 2명을 넣었어요')
    expect(screen.getAllByText('12월 14일 20:00 시험 대기')).toHaveLength(3)
    expect(document.body.textContent).not.toMatch(/에 보냄|저절로 나가/)
    expect([box('박민서').checked, box('박민서').disabled]).toEqual([false, true])
    expect(sendButton().getAttribute('aria-disabled')).toBe('true')
    await user.click(sendButton())
    expect(adds()).toHaveLength(1)
  })

  it('AC-11317.3 서버가 예약 있는 분 · 이미 만든 분을 다시 빼면 그 수를 알린다', async () => {
    const user = userEvent.setup()
    await open()
    answers['rpc/kakao_add_one'] = { made: 0, appt: 1, again: 1 }
    await user.click(sendButton())
    await flush()
    expect(screen.getByRole('status').textContent).toBe('보낼 카톡에 0명을 넣었어요 · 예약이 있거나 이미 만든 2명은 뺐어요')
  })

  it('AC-11317.3 다시 읽기가 안 되어도 보낸 분은 보낸 것으로 남는다', async () => {
    const user = userEvent.setup()
    await open()
    answers['rpc/kakao_add_one'] = () => {
      answers.kakao_msgs = DENIED
      return { made: 2, appt: 0, again: 0 }
    }
    await user.click(sendButton())
    await flush()
    expect(screen.getAllByText('12월 14일 20:00 시험 대기')).toHaveLength(2)
    expect(sendButton().getAttribute('aria-disabled')).toBe('true')
  })

  it('AC-11317.3 두 번 눌러도 요청은 한 번이다(기다리는 동안 aria-busy)', async () => {
    const user = userEvent.setup()
    await open()
    let done: (reply: unknown) => void = () => {}
    answers['rpc/kakao_add_one'] = () => new Promise((resolve) => (done = resolve))
    await user.dblClick(sendButton())
    await flush()
    expect(sendButton().getAttribute('aria-busy')).toBe('true')
    await user.click(sendButton())
    await flush()
    expect(adds()).toHaveLength(1)
    await act(async () => done({ made: 2, appt: 0, again: 0 }))
    await flush()
    expect(sendButton().getAttribute('aria-busy')).toBeNull()
    expect(adds()).toHaveLength(1)
  })

  it('AC-11317.3 보낼 때: 당일 · 지금을 고르면 단추 글과 보내는 값이 바뀐다', async () => {
    const user = userEvent.setup()
    await open()
    await user.click(button('당일 08:00'))
    expect(sendButton().textContent).toBe('2명 12월 15일 08:00에 보내기')
    await user.click(button('지금'))
    expect(sendButton().textContent).toBe('2명 지금 보내기')
    await user.click(sendButton())
    await flush()
    expect(adds()[0]!.body).toMatchObject({ p_day: DAY, p_when: 'now' })
  })

  it('AC-11317.3 이미 지난 때는 고를 수 없고 남은 첫 때가 골라져 있다(design 9절 9)', async () => {
    const user = userEvent.setup()
    vi.setSystemTime(new Date('2026-12-14T20:30:00+09:00'))
    await open()
    expect(button('전날 20:00').getAttribute('aria-disabled')).toBe('true')
    expect(button('당일 08:00').getAttribute('aria-pressed')).toBe('true')
    await user.click(button('전날 20:00'))
    expect(button('전날 20:00').getAttribute('aria-pressed')).toBe('false')
    expect(sendButton().textContent).toBe('2명 12월 15일 08:00에 보내기')
  })

  it('AC-11317.3 켜 둔 사이 보낼 때가 지났으면 보내지 않고 단추 글을 바꾼다(다시 눌러야 나간다)', async () => {
    const user = userEvent.setup()
    await open()
    vi.setSystemTime(new Date('2026-12-14T20:00:30+09:00'))
    await user.click(sendButton())
    await flush()
    expect(adds()).toEqual([])
    expect(sendButton().textContent).toBe('2명 12월 15일 08:00에 보내기')
    await user.click(sendButton())
    await flush()
    expect(adds()[0]!.body).toMatchObject({ p_when: 'day' })
  })

  it('AC-11317.3 저장이 안 되면 E-KAKAO-SAVE 글이 나오고 고른 것 그대로 다시 누를 수 있다', async () => {
    const user = userEvent.setup()
    const { container } = await open()
    await user.click(box('이도윤'))
    answers['rpc/kakao_add_one'] = DENIED
    await user.click(sendButton())
    await flush()
    expect(container.textContent).toContain(`${SAVE.what}. ${SAVE.fix}`)
    expect(container.textContent).toContain('오류 번호 E-KAKAO-SAVE')
    expect(container.textContent).not.toContain('secret')
    expect(screen.queryByText(/넣었어요/)).toBeNull()
    answers['rpc/kakao_add_one'] = { made: 1, appt: 0, again: 0 }
    await user.click(sendButton())
    await flush()
    expect(adds().map((s) => (s.body as { p_items: unknown }).p_items)).toEqual([[{ chart: '2204', template: 'inj' }], [{ chart: '2204', template: 'inj' }]])
    expect(container.textContent).not.toContain('E-KAKAO-SAVE')
  })
})

describe('AC-11318.1 장기 미방문', () => {
  it('AC-11318.1 막는 글 셋만 있고 누를 것이 없다', () => {
    const { container } = render(<KakaoBlocked />)
    expect(screen.getByRole('region', { name: '카톡 보내기' })).toBeTruthy()
    expect(container.textContent).toBe(
      '카톡 보내기이 명단은 카톡으로 보낼 수 없어요오래 안 오신 분께 다시 오시라고 하는 글은 카카오가 광고로 볼 수 있어요. 알림톡으로는 예약 · 예정일 같은 안내만 보낼 수 있어요.지금처럼 [명단 복사]로 문자를 보내 주세요.',
    )
    expect(screen.queryByRole('button')).toBeNull()
    expect(sent).toEqual([])
  })
})

describe('useKakaoSetup (카톡알림을 켠 의원만)', () => {
  const CLINIC = { name: '가나정형외과의원', tel: '0510000000' }
  const TEMPLATE = { id: 'inj', name: '주사 예정일 안내', body: '글', solapi_id: null, talk: null, builtin: true, sort: 3 }
  async function hook(wrapper?: (props: { children: ReactNode }) => ReactNode) {
    const view = renderHook(() => useKakaoSetup(CLINIC), { wrapper })
    const first = view.result.current
    await flush()
    return { first, now: view.result.current }
  }

  it('AC-11317.1 켠 의원이면 설정 · 문구 · 병원 정보를 준다. 읽는 중에는 없다', async () => {
    answers.kakao_templates = [TEMPLATE]
    const { first, now } = await hook()
    expect(first).toBeUndefined()
    expect(now?.settings.preAt).toBe('20:00')
    expect(now?.templates.map((t) => t.id)).toEqual(['inj'])
    expect(now?.clinic).toEqual(CLINIC)
  })

  it('AC-11322.2 saveBody는 그 문구의 글만 바꿔 저장하고(이름 · 솔라피 번호 · 차례 그대로), 저장된 글이 바로 모든 미리 보기에 쓰인다', async () => {
    answers.kakao_templates = [TEMPLATE]
    const view = renderHook(() => useKakaoSetup(CLINIC))
    await flush()
    const { saveBody, templates } = view.result.current!
    answers.kakao_templates = [{ ...TEMPLATE, body: '새 글' }]
    await act(() => saveBody!(templates[0]!, '새 글'))
    expect(sent.at(-1)!.query.get('id')).toBe('eq.inj')
    expect(sent.at(-1)!.body).toEqual({ body: '새 글' })
    expect(view.result.current!.templates).toEqual([{ id: 'inj', name: '주사 예정일 안내', body: '새 글', solapiId: null, talk: null, builtin: true, sort: 3 }])
    answers.kakao_templates = DENIED
    await expect(saveBody!(templates[0]!, '또 새 글')).rejects.toBeTruthy()
    expect(view.result.current!.templates[0]!.body).toBe('새 글')
  })

  it.each([
    ['안 켠 의원', []],
    ['꺼진 의원', [{ ...ROW, enabled: false }]],
    ['읽기 실패(SQL 실행 전 포함)', DENIED],
    ['연결 실패', new Error('offline')],
  ])('AC-11317.1 %s은 없다', async (_, reply) => {
    answers.kakao_settings = reply
    expect((await hook()).now).toBeUndefined()
  })

  it('AC-11301.5 카톡알림 도구에 있는 동안은 읽지 않고, 떠날 때마다 다시 읽는다. 다시 읽는 동안 · 실패하면 앞 값 그대로다', async () => {
    answers.kakao_templates = [TEMPLATE]
    const reads = () => sent.filter((one) => one.path === 'kakao_settings').length
    const view = renderHook(({ away }) => useKakaoSetup(CLINIC, away), { initialProps: { away: true } })
    await flush()
    expect(reads()).toBe(0)
    expect(view.result.current).toBeUndefined()
    view.rerender({ away: false })
    await flush()
    expect(reads()).toBe(1)
    expect(view.result.current?.templates[0]?.body).toBe('글')

    // 카톡알림에서 문구를 고치고 돌아온다
    view.rerender({ away: true })
    await flush()
    answers.kakao_templates = [{ ...TEMPLATE, body: '고친 글' }]
    expect(view.result.current?.templates[0]?.body).toBe('글')
    view.rerender({ away: false })
    expect(view.result.current?.templates[0]?.body).toBe('글')
    await flush()
    expect(reads()).toBe(2)
    expect(view.result.current?.templates[0]?.body).toBe('고친 글')

    // 다시 읽기가 실패해도 앞 값이 남는다
    view.rerender({ away: true })
    answers.kakao_settings = new Error('offline')
    view.rerender({ away: false })
    await flush()
    expect(view.result.current?.templates[0]?.body).toBe('고친 글')
  })

  it('AC-11317.1 다른 의원을 보는 중이면 읽지도 않는다', async () => {
    const { now } = await hook(({ children }) => <ViewingProvider viewing={{ hospitalId: 'h2', name: '다라의원' }}>{children}</ViewingProvider>)
    expect(now).toBeUndefined()
    expect(sent).toEqual([])
  })
})
