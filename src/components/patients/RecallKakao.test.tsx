// @vitest-environment jsdom
import { createClient } from '@supabase/supabase-js'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { errorInfo } from '@/lib/errors'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import type { KakaoSettings } from '@/types/kakao'
import type { RecallRow } from '@/types/patients'
import type { KakaoSetup } from './KakaoPanel'
import { RecallKakao } from './RecallKakao'

// 정기 주사 명단에서 고른 분께 [카톡 보내기](spec kakao-alimtalk AC-11321.4 · 11321.5 · 11322.1, 시안 ?s=picksend, TASK-23).
// 저장 층은 진짜다: 가짜 fetch로 서버로 떠나는 요청 글자 전체를 본다. 이름 · 차트번호 · 전화는 모두 지어낸 것이다

const net = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => net.client }))

const MOCKUP = readFileSync(join(process.cwd(), 'docs/mockups/kakao-alimtalk/index.html'), 'utf8')
type Sent = { path: string; body: unknown; raw: string }
let sent: Sent[] = []
let answer: () => unknown = () => ({ made: 3, appt: 0, again: 0 })

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date('2026-12-14T14:20:00+09:00'))
  sent = []
  answer = () => ({ made: 3, appt: 0, again: 0 })
  net.client = createClient('http://localhost:54321', 'fake-anon-key', {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      fetch: async (input, init) => {
        const url = new URL(String(input))
        sent.push({ path: url.pathname.replace('/rest/v1/', ''), body: JSON.parse(String(init?.body)), raw: `${decodeURIComponent(url.href)} ${String(init?.body)}` })
        const reply = answer()
        if (reply instanceof Error) throw reply
        return new Response(JSON.stringify(reply), { status: 200, headers: { 'content-type': 'application/json' } })
      },
    },
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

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
const KAKAO: KakaoSetup = { settings: SETTINGS, templates: [...DEFAULT_TEMPLATES], clinic: { name: '가나정형외과의원', tel: '0510000000' } }
const rc = (name: string, chart: string, due: string, over: Partial<RecallRow> = {}): RecallRow => ({
  key: `r|cartilage|${chart}|${due}`,
  ruleId: 'cartilage',
  label: '연골주사',
  months: 6,
  chart,
  name,
  phone: `010-0000-${chart.padStart(4, '0')}`,
  last: '2026-04-08',
  due,
  status: '지남 67일',
  evidence: `근거글 ${name}`,
  contacted: false,
  ...over,
})
// 시안 ?s=picksend에서 고른 셋: 지난 두 분 · 앞으로 한 분
const PICKED = [rc('문지호', '3301', '2026-10-08'), rc('서하윤', '3304', '2026-11-12'), rc('오지환', '3307', '2026-12-15')]
const HOME = rc('하은결', '3311', '2026-11-25', { phone: '051-000-3311' })

const draw = (rows: RecallRow[] = PICKED, kakao: KakaoSetup = KAKAO) => render(<RecallKakao rows={rows} kakao={kakao} />)
const region = () => screen.getByRole('region', { name: '카톡 보내기' })
const button = (name: string | RegExp) => screen.getByRole('button', { name })
const sendButton = () => button(/보내기$/)
const times = () => within(screen.getByRole('group', { name: '보낼 때' })).getAllByRole('button').map((b) => [b.textContent, b.getAttribute('aria-pressed')])
const press = async (target: HTMLElement) => {
  fireEvent.click(target)
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0))
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

describe('AC-11321.4 카톡 보내기 칸', () => {
  it('AC-11321.4 칩 · 보낼 때 셋(처음은 지금) · 지난/앞으로 수 · 시험 글 · 단추가 시안 글 그대로다', () => {
    draw([...PICKED, HOME])
    expect(within(region()).getByRole('heading', { level: 3, name: '카톡 보내기' })).toBeTruthy()
    expect(screen.getByText('시험 중 · 기록만')).toBeTruthy()
    expect(times()).toEqual([
      ['지금', 'true'],
      ['오늘 20:00', 'false'],
      ['내일 08:00', 'false'],
    ])
    const text = region().textContent!
    expect(text).toContain('예정일이 지난 분 2명 · 앞으로 오실 분 1명')
    expect(text).toContain('휴대폰이 아닌 1명은 빠져요')
    expect(screen.getByText('시험 중이라 환자에게는 아무것도 나가지 않아요.').tagName).toBe('B')
    expect(text).toContain('리비짓이나 문자로 보내신 뒤 [완료]를 눌러 주세요.')
    for (const one of ['시험 중이라 환자에게는 아무것도 나가지 않아요.', '리비짓이나 문자로 보내신 뒤 [완료]를 눌러 주세요.']) expect(MOCKUP).toContain(one)
    expect(sendButton().textContent).toBe('3명 지금 보내기')
  })

  it('AC-11321.4 한쪽만 있으면 그 글만이고, 빠지는 분이 없으면 그 줄이 없다. 내 번호로만 방식이면 칩이 다르다', () => {
    draw([PICKED[2]!], { ...KAKAO, settings: { ...SETTINGS, mode: 'me' } })
    expect(screen.getByText('시험 중 · 내 번호로만')).toBeTruthy()
    expect(region().textContent).toContain('앞으로 오실 분 1명')
    expect(region().textContent).not.toContain('예정일이 지난 분')
    expect(region().textContent).not.toContain('빠져요')
  })

  it('AC-11321.4 · AC-11321.6 차트번호가 숫자가 아니거나 예정일이 2년 넘게 지난 분도 몇 명이 빠지는지 적고, 보낼 분이 없으면 단추가 눌리지 않는다', async () => {
    draw([rc('가', 'c-1', '2026-12-15'), rc('나', '2', '2024-01-01')])
    expect(region().textContent).toContain('차트번호가 숫자가 아닌 1명은 빠져요')
    expect(region().textContent).toContain('예정일이 2년 넘게 지난 1명은 빠져요')
    expect(sendButton().textContent).toBe('0명 지금 보내기')
    expect(sendButton().getAttribute('aria-disabled')).toBe('true')
    await press(sendButton())
    expect(sent).toEqual([])
    expect(screen.queryByText(/님께 갈 카톡/)).toBeNull()
  })

  it('AC-11321.4 미리 보기: 지난 분은 지난 예정일 안내, 앞으로 오실 분은 주사 예정일 안내이고 둘 이상이면 `(같은 글 N명)`이다', () => {
    draw()
    expect([...region().querySelectorAll('p')].map((p) => p.textContent).filter((text) => text!.includes('님께 갈 카톡'))).toEqual(['문지호님께 갈 카톡 (같은 글 2명)', '오지환님께 갈 카톡'])
    const bubbles = screen.getAllByText('알림톡 도착').map((head) => head.parentElement!.textContent!)
    expect(bubbles[0]).toContain('문지호님')
    expect(bubbles[0]).toContain('10월 8일 (목)')
    expect(bubbles[1]).toContain('주사 치료 예정일을 알려 드립니다.')
    expect(bubbles[1]).toContain('12월 15일 (화)')
  })

  it('AC-11322.1 두 미리 보기 모두 그 자리에서 문구를 고쳐 저장한다', async () => {
    const saveBody = vi.fn(async () => {})
    draw(PICKED, { ...KAKAO, saveBody })
    const [late, soon] = screen.getAllByRole('button', { name: '문구 고치기' })
    fireEvent.click(late!)
    fireEvent.change(screen.getByRole('textbox', { name: '지난 예정일 안내' }), { target: { value: '{환자명}님 오세요' } })
    await press(button('저장'))
    expect(saveBody).toHaveBeenCalledExactlyOnceWith(DEFAULT_TEMPLATES.find(({ id }) => id === 'late'), '{환자명}님 오세요')
    fireEvent.click(soon!)
    expect(screen.getByRole('textbox', { name: '주사 예정일 안내' })).toBeTruthy()
  })
})

describe('AC-11321.5 보내기', () => {
  it('AC-11321.5 지금 보내기: 서버에는 차트번호 · 예정일 · 문구 id만 가고, 결과는 환자에게 안 나갔다고 적는다', async () => {
    draw()
    await press(sendButton())
    expect(sent.map((s) => s.path)).toEqual(['rpc/kakao_add_late'])
    expect(sent[0]!.body).toEqual({
      p_send: null,
      p_when: 'now',
      p_items: [
        { chart: '3301', day: '2026-10-08', template: 'late' },
        { chart: '3304', day: '2026-11-12', template: 'late' },
        { chart: '3307', day: '2026-12-15', template: 'inj' },
      ],
    })
    expect(sent[0]!.raw).not.toMatch(/문지호|서하윤|오지환|0000-33|근거글/)
    expect(screen.getByRole('status').textContent).toBe('시험으로 기록했어요 · 환자에게는 안 나갔어요')
    expect(MOCKUP).toContain('시험으로 기록했어요 · 환자에게는 안 나갔어요')
  })

  it('AC-11321.5 나중에 보낼 때면 `보낼 카톡에 N명을 넣었어요`이고, 뺀 분이 있으면 뒤에 붙는다', async () => {
    answer = () => ({ made: 1, appt: 1, again: 1 })
    draw()
    fireEvent.click(button('오늘 20:00'))
    expect(sendButton().textContent).toBe('3명 오늘 20:00에 보내기')
    await press(sendButton())
    expect(sent[0]!.body).toMatchObject({ p_send: '2026-12-14', p_when: 'pre' })
    expect(screen.getByRole('status').textContent).toBe('보낼 카톡에 1명을 넣었어요 · 예약이 있거나 이미 만든 2명은 뺐어요')
    fireEvent.click(button('내일 08:00'))
    expect(screen.queryByRole('status')).toBeNull()
    await press(sendButton())
    expect(sent[1]!.body).toMatchObject({ p_send: '2026-12-15', p_when: 'day' })
  })

  it('AC-11321.5 모두 빠졌으면 기록했다고 적지 않는다', async () => {
    answer = () => ({ made: 0, appt: 0, again: 3 })
    draw()
    await press(sendButton())
    expect(screen.getByRole('status').textContent).toBe('보낼 카톡에 0명을 넣었어요 · 예약이 있거나 이미 만든 3명은 뺐어요')
  })

  it('AC-11321.5 저장이 안 되면 E-KAKAO-SAVE이고 다시 누를 수 있다. 고른 분이 바뀌면 지난 결과는 사라진다', async () => {
    answer = () => new Error('secret')
    const { rerender } = draw()
    await press(sendButton())
    const { what, fix } = errorInfo('E-KAKAO-SAVE')
    expect(region().textContent).toContain(`${what}. ${fix}`)
    expect(region().textContent).toContain('오류 번호 E-KAKAO-SAVE')
    expect(region().textContent).not.toContain('secret')
    answer = () => ({ made: 3, appt: 0, again: 0 })
    await press(sendButton())
    expect(region().textContent).not.toContain('E-KAKAO-SAVE')
    expect(screen.getByRole('status')).toBeTruthy()
    rerender(<RecallKakao rows={PICKED.slice(0, 2)} kakao={KAKAO} />)
    expect(screen.queryByRole('status')).toBeNull()
  })

  it('AC-11321.5 보내는 중에는 다시 눌러도 한 번만 간다', async () => {
    draw()
    fireEvent.click(sendButton())
    expect(sendButton().getAttribute('aria-busy')).toBe('true')
    await press(sendButton())
    expect(sent).toHaveLength(1)
  })

  it('AC-11321.4 켜 둔 사이 그 시각이 지나면 단추 글이 다음 차례로 바뀌고, 바뀐 글을 본 뒤 다시 눌러야 간다', async () => {
    draw()
    fireEvent.click(button('오늘 20:00'))
    vi.setSystemTime(new Date('2026-12-14T20:00:00+09:00'))
    await press(sendButton())
    expect(sent).toEqual([])
    expect(sendButton().textContent).toBe('3명 내일 20:00에 보내기')
    await press(sendButton())
    expect(sent[0]!.body).toMatchObject({ p_send: '2026-12-15', p_when: 'pre' })
  })

  it('AC-11321.4 켜 둔 사이 자정이 지나면 예정일이 어제가 된 분은 지난 분으로 옮겨진다', () => {
    draw([rc('오늘분', '1', '2026-12-14')])
    expect(region().textContent).toContain('앞으로 오실 분 1명')
    act(() => {
      vi.setSystemTime(new Date('2026-12-15T00:01:00+09:00'))
      vi.advanceTimersByTime(30_000)
    })
    expect(region().textContent).toContain('예정일이 지난 분 1명')
  })
})
