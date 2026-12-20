// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { act, cleanup, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useBridge } from '@/components/claim/useBridge'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { addMonths } from '@/lib/analytics/dates'
import { errorInfo } from '@/lib/errors'
import { ComparePage } from './ComparePage'
import { ADDED, emptyRegion, payDesc, rankDesc, salesDesc, sideDesc, TEXT } from './stats/texts'

// 의원 비교 화면 잇기(spec admin-view REQ-8017 AC-8017.1~AC-8017.4, REQ-8023 AC-8023.4, REQ-8015 AC-8015.5, compare-all TASK-21 REQ-12508 · REQ-12515 · REQ-12516).
// 시안 docs/mockups/compare-all: 통계 화면과 같은 회색 바탕 + 머리·고르기·바로가기 + 순위 → 통계 나란히 보기 → 월급 → 매출.
// 진짜 브라우저 함수(adminView·adminSync·adminRows·compareRows)를 돌리고 Supabase 클라이언트만 흉내 낸다 — 부른 rpc 이름·인자를 모두 적어 쓰기가 없는지 본다.
// 의원·주소·금액은 모두 지어낸 것이다. 오늘 = 2026-11-24(화), 지난달 = 2026년 10월

type Reply = { data: unknown; error: unknown }

const { supabaseBrowser, rpcCalls, fromCalls, answer } = vi.hoisted(() => {
  const rpcCalls: { name: string; args: Record<string, unknown> | undefined }[] = []
  const fromCalls: unknown[] = []
  type Answer = (name: string, args: Record<string, unknown> | undefined) => Promise<{ data: unknown; error: unknown }>
  const answer: { current: Answer } = { current: () => Promise.resolve({ data: null, error: null }) }
  const client = {
    rpc: (name: string, args?: Record<string, unknown>) => {
      rpcCalls.push({ name, args })
      const reply = answer.current(name, args)
      return {
        then: (ok: (value: unknown) => unknown, bad?: (reason: unknown) => unknown) => reply.then(ok, bad),
        range: (first: number, last: number) =>
          reply.then((r) => ({ ...r, data: Array.isArray(r.data) ? (r.data as unknown[]).slice(first, last + 1) : r.data })),
      }
    },
    from: (table: unknown) => {
      fromCalls.push(table)
      throw new Error('표를 바로 읽거나 쓰지 않는다')
    },
  }
  return { supabaseBrowser: () => client, rpcCalls, fromCalls, answer }
})
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser }))
// 비트 연결을 만들지 않는지 센다
vi.mock('@/components/claim/useBridge', () => ({ useBridge: vi.fn() }))

const TODAY = '2026-11-24'
// admin_uis_rows = 의사랑 두 종류 읽기(spec uisarang-upload AC-8813.6), 뒤 둘 = 새 표의 읽기 둘(spec compare-all). 모두 읽기만이고
// 이 가짜 DB에는 의사랑 의원 · 저장본 · 날 숫자가 없어 매출 날 줄만 준다
const NEW_RPCS = ['admin_compare_rows', 'admin_snapshot_rows']
const READ_RPCS = ['admin_view_hospitals', 'admin_compare_first_month', 'admin_rows', 'admin_uis_rows', ...NEW_RPCS]
const CARDS = ['cmp-rank', 'cmp-side', 'cmp-pay', 'cmp-sales'] as const
const OLD_TABLES = ['cmp-rank', 'cmp-pay', 'cmp-sales'] as const

// admin_view_hospitals 답 줄(DB 모양). 가나 = 내 의원(서울), 사아 = 지역 모름으로 정함
const HOSPITALS = [
  { hospital_id: 'h-ga', name: '가나 정형외과의원', address: '서울 가짜구 가짜로 1', region_set: false, region: null, is_me: true },
  { hospital_id: 'h-da', name: '다라 정형외과의원', address: '서울시 예시구 예시로 12, 3층', region_set: false, region: null, is_me: false },
  { hospital_id: 'h-ma', name: '마바 정형외과의원', address: '부산광역시 가짜구 가짜로 7', region_set: false, region: null, is_me: false },
  { hospital_id: 'h-sa', name: '사아 재활의학과의원', address: null, region_set: true, region: null, is_me: false },
]
const TOTAL: Record<string, number> = { 'h-ga': 132_610_000, 'h-da': 98_000_000, 'h-ma': 51_000_000, 'h-sa': 20_000_000 }

const salesDay = (day: string, total: number) => ({
  day,
  visits: 120,
  new_patients: 12,
  return_visits: 108,
  total,
  insurer: null,
  noncovered: null,
  copay: null,
  other_total: null,
  cash: 0,
  card: total,
  transfer: 0,
  receivable_in: 0,
  unconfirmed: false,
  split_unconfirmed: true,
  rough_total: null,
  day_codes: true,
})

/** 그 범위 안 달마다 1일 — 의원마다 매출이 달마다 하루씩 저장돼 있다 */
function firstDays(from: string, to: string): string[] {
  const days: string[] = []
  for (let month = from.slice(0, 7); month <= to.slice(0, 7); month = addMonths(month, 1)) days.push(`${month}-01`)
  return days.filter((day) => day >= from)
}

let firstMonthReply: () => Promise<Reply>
let failing: Set<string>
let holds: Map<string, Promise<void>>
let newReply: () => Promise<Reply>

function rowsReply(args: Record<string, unknown>): Promise<Reply> {
  const id = (args.p_hospital_ids as string[])[0]!
  const to = args.p_to as string
  const kind = args.p_kind as string
  const go = async (): Promise<Reply> => {
    await holds.get(id)
    if (failing.has(id)) return { data: null, error: { message: '가짜 실패' } }
    const month = to.slice(0, 7)
    const rows =
      kind === 'sales_days'
        ? firstDays(args.p_from as string, to).map((day) => salesDay(day, TOTAL[id]!))
        : kind === 'staff_members'
          ? [{ id: `${id}-s1`, job: '간호사', employment: 'regular', hired_on: '2025-01-02', left_on: null }]
          : kind === 'staff_pay'
            ? [{ month, staff_id: `${id}-s1`, amounts: { base: 2_520_000 }, incentives: [], adjust: 0 }]
            : []
    return { data: rows.map((row) => ({ hospital_id: id, row })), error: null }
  }
  return go()
}

beforeEach(() => {
  rpcCalls.length = 0
  fromCalls.length = 0
  failing = new Set()
  holds = new Map()
  newReply = () => Promise.resolve({ data: [], error: null })
  firstMonthReply = () => Promise.resolve({ data: '2025-03-01', error: null })
  answer.current = (name, args) => {
    if (name === 'admin_view_hospitals') return Promise.resolve({ data: HOSPITALS, error: null })
    if (name === 'admin_compare_first_month') return firstMonthReply()
    if (name === 'admin_rows') return rowsReply(args ?? {})
    if (name === 'admin_uis_rows') return Promise.resolve({ data: [], error: null })
    if (NEW_RPCS.includes(name)) return newReply()
    return Promise.resolve({ data: null, error: { message: '모르는 함수' } })
  }
  vi.mocked(useBridge).mockClear()
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

const callsOf = (name: string) => rpcCalls.filter((call) => call.name === name)
/** 옛 세 표가 그 의원을 몇 번 읽었나 — 새 표의 요약 탭은 예약 줄(calendar_counts)을 읽지 않는다 */
const loadsOf = (id: string) => callsOf('admin_rows').filter((call) => (call.args?.p_hospital_ids as string[])[0] === id && call.args?.p_kind === 'calendar_counts').length

/** 고르기가 그려지고 지역 안 의원을 모두 읽을 때까지 */
async function ready() {
  await screen.findByRole('group', { name: '기간 고르기' })
  await waitFor(() => expect(screen.queryAllByText('불러오는 중')).toEqual([]))
}
const card = (id: string) => document.getElementById(id)!
/** 카드 제목 아래 설명 글 */
const descOf = (id: string) => within(card(id)).getByRole('heading', { level: 2 }).parentElement!.textContent
const check = (name: string) => screen.getByRole('checkbox', { name: new RegExp(`^${name}`) })
const regionSelect = () => screen.getByRole('combobox', { name: '지역' })

describe('AC-8017.1 · AC-8015.5 화면 짜임', () => {
  it.each(['읽는 중', '읽기 실패'])('AC-17117.1: %s에도 의원 비교 위에 userCheck와 관리자 한 줄만 보인다', async (state) => {
    firstMonthReply = () => state === '읽는 중' ? new Promise<Reply>(() => {}) : Promise.resolve({ data: null, error: { message: '가짜 실패' } })
    render(<ComparePage today={TODAY} />)
    if (state === '읽기 실패') await screen.findByRole('alert')
    else expect(screen.getByText('불러오는 중')).toBeTruthy()

    const h1 = screen.getByRole('heading', { level: 1 })
    const label = screen.getByText('관리자')
    expect(h1.textContent).toBe('의원 비교')
    expect(h1.previousElementSibling).toBe(label)
    expect(label.textContent).toBe('관리자')
    const icon = render(<Icon name="userCheck" size={14} />).container.querySelector('svg')!
    const svg = label.querySelector('svg')
    expect(svg?.innerHTML).toBe(icon.innerHTML)
    expect(svg?.getAttribute('aria-hidden')).toBe('true')
    expect([svg?.getAttribute('width'), svg?.getAttribute('height')]).toEqual(['14', '14'])
    expect(h1.classList).toContain('text-headline-page')
    expect(h1.closest('[data-rise="0"]')?.querySelectorAll('p')).toHaveLength(1)
    expect([...label.classList]).toEqual(expect.arrayContaining(['text-body', 'font-semibold', 'text-accent']))
  })

  // ui-mockb: 비교 화면도 선택된 통계 탭에만 공용 작은 탭의 강조색을 쓴다.
  it('AC-17118.4: 통계 나란히 보기에서 선택한 탭만 ds.tabs.pill.on 모양이다', async () => {
    render(<ComparePage today={TODAY} />)
    await ready()
    const side = within(card('cmp-side'))
    const current = side.getByRole('tab', { selected: true })
    const others = side.getAllByRole('tab', { selected: false })
    for (const c of ds.tabs.pill.on.split(' ')) {
      expect(current.classList.contains(c), c).toBe(true)
      for (const tab of others) expect(tab.classList.contains(c), c).toBe(false)
    }
  })

  it('AC-8017.1·AC-8015.5: 통계 화면과 같은 회색 바탕(data-st-canvas) 위에 관리자 · h1 의원 비교 · 관리자 안 메뉴(의원 비교가 지금) · 안내 · 고르기 · 바로가기, 그 아래 순위 → 나란히 보기 → 월급 → 매출(시안 차례)', async () => {
    const { container } = render(<ComparePage today={TODAY} />)
    await ready()
    const canvas = container.firstElementChild!
    expect(canvas.hasAttribute('data-st-canvas')).toBe(true)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('의원 비교')
    const nav = screen.getByRole('navigation', { name: '관리자 안 메뉴' })
    expect(within(nav).getByRole('link', { name: '의원 비교' }).getAttribute('aria-current')).toBe('page')
    expect(within(nav).getByRole('link', { name: '가입 승인' }).getAttribute('href')).toBe('/admin')
    expect(screen.getByText('승인한 의원들의 숫자를 나란히 봐요. 의원마다 저장된 숫자로 세고, 환자 이름 같은 개인정보는 없어요.')).toBeTruthy()
    const ids = [...canvas.querySelectorAll('[id^="cmp-"]')].map((el) => el.id)
    expect(ids.filter((id) => (CARDS as readonly string[]).includes(id))).toEqual([...CARDS])
    // 넷 다 흰 큰 카드(StatsCard)
    for (const id of CARDS) expect(card(id).tagName).toBe('SECTION')
    expect(within(card('cmp-rank')).getByRole('heading', { level: 2 }).textContent).toBe('의원 순위')
    expect(within(card('cmp-side')).getByRole('heading', { level: 2 }).textContent).toBe('통계 나란히 보기')
    expect(within(card('cmp-pay')).getByRole('heading', { level: 2 }).textContent).toBe('직군별 월급')
    expect(within(card('cmp-sales')).getByRole('heading', { level: 2 }).textContent).toBe('매출·환자 수')
  })

  it('AC-8015.1·AC-8015.5: 바로가기 띠가 화면 끝까지 붙도록 고르기 묶음 바깥 상자를 풀어(contents) 띠가 회색 바탕 상자의 자식처럼 놓인다', async () => {
    const { container } = render(<ComparePage today={TODAY} />)
    await ready()
    const canvas = container.firstElementChild!
    const toc = screen.getByRole('navigation', { name: '의원 비교 바로가기' })
    expect(toc.parentElement).toBe(canvas.firstElementChild)
    expect(canvas.getAttribute('class')?.split(/\s+/)).toContain('[&>div:first-child]:contents')
  })

  it('AC-8015.5: 폰 전용 모양(max-md:)이 없다 — 이 화면의 새 파일 둘', () => {
    for (const file of ['ComparePage.tsx', 'useCompareData.ts']) {
      expect(readFileSync(join(process.cwd(), 'src/components/admin/compare', file), 'utf8'), file).not.toMatch(/max-md:/)
    }
  })

  it('AC-8017.1: 처음 읽는 동안은 머리(관리자 · 의원 비교 · 안쪽 메뉴)와 불러오는 중 한 줄만 그리고, 그 동안 의원 숫자는 읽지 않는다', async () => {
    let release!: () => void
    firstMonthReply = () =>
      new Promise((resolve) => {
        release = () => resolve({ data: '2025-03-01', error: null })
      })
    render(<ComparePage today={TODAY} />)
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('의원 비교')
    expect(screen.getByRole('navigation', { name: '관리자 안 메뉴' })).toBeTruthy()
    expect(screen.getByText('불러오는 중')).toBeTruthy()
    expect(screen.queryByRole('group', { name: '달 고르기' })).toBeNull()
    await waitFor(() => expect(callsOf('admin_compare_first_month')).toHaveLength(1))
    expect(callsOf('admin_rows')).toHaveLength(0)
    await act(async () => release())
    await ready()
  })
})

describe('AC-12508.1 · AC-8017.4 같은 지역·기간·의원', () => {
  it('AC-12508.1: 처음은 지역 전체 · 한 달(지난달) · 의원 모두 고름이고, 지역을 고르지 않아도 새 표가 나온다', async () => {
    render(<ComparePage today={TODAY} />)
    await ready()
    expect((regionSelect() as HTMLSelectElement).value).toBe('전체')
    expect(screen.getByRole('button', { name: '한 달' }).getAttribute('aria-pressed')).toBe('true')
    expect(screen.getAllByRole('checkbox').map((box) => (box as HTMLInputElement).checked)).toEqual([true, true, true, true])
    expect(descOf('cmp-side')).toContain(sideDesc('2026년 10월'))
    const side = within(card('cmp-side'))
    expect(side.getAllByRole('tab').map((tab) => tab.textContent)).toEqual(['요약 8', '매출 16', '환자 15', '재방문·끊김 14', '진료·처방 9', '원장님 15', '운영·예약 12'])
    const heads = within(side.getByRole('table')).getAllByRole('columnheader').slice(2)
    expect(heads.map((th) => th.textContent)).toEqual(['가나 정형외과의원', '다라 정형외과의원', '마바 정형외과의원', '사아 재활의학과의원'])
    // 옛 나란히 보기의 안내는 없다
    expect(document.body.textContent).not.toContain('지역을 골라 주세요')
  })

  it('AC-8017.4: 네 칸이 모두 같은 지역·달 — 고르기 아래 줄·순위·나란히 보기·월급·매출이 같은 달이고, 달을 바꾸면 넷 다 새 달, 지역을 바꾸면 넷 다 그 지역 의원', async () => {
    const user = userEvent.setup()
    render(<ComparePage today={TODAY} />)
    await ready()
    const sameMonth = (text: string) => {
      for (const id of CARDS) expect(card(id).textContent, id).toContain(text)
    }
    sameMonth('2026년 10월')
    expect(screen.getByText(/· 10월 1일 – 10월 31일 · 의원 4곳/)).toBeTruthy()

    await user.click(screen.getByRole('button', { name: '앞 달' }))
    await ready()
    sameMonth('2026년 9월')
    for (const id of CARDS) expect(card(id).textContent, id).not.toContain('2026년 10월')
    expect(screen.getByText(/· 9월 1일 – 9월 30일 · 의원 4곳/)).toBeTruthy()

    await user.selectOptions(regionSelect(), '부산')
    await ready()
    sameMonth('2026년 9월')
    expect(screen.getByText(/· 9월 1일 – 9월 30일 · 부산 의원 1곳/)).toBeTruthy()
    for (const id of CARDS) {
      expect(card(id).textContent, id).toContain('마바 정형외과의원')
      expect(card(id).textContent, id).not.toContain('가나 정형외과의원')
    }
  })

  it('AC-12508.4·AC-12516.3: 견줄 의원 체크를 끄고 켜면 새 표와 옛 세 표가 함께 바뀌고, 이미 읽은 의원은 다시 읽지 않는다', async () => {
    const user = userEvent.setup()
    render(<ComparePage today={TODAY} />)
    await ready()
    const before = rpcCalls.length
    await user.click(check('다라 정형외과의원'))
    for (const id of CARDS) {
      expect(card(id).textContent, id).not.toContain('다라 정형외과의원')
      expect(card(id).textContent, id).toContain('가나 정형외과의원')
    }
    expect(screen.getByText(/· 10월 1일 – 10월 31일 · 의원 4곳 가운데 3곳$/)).toBeTruthy()
    // 지역을 바꿔도 뺀 의원은 뺀 채다
    await user.selectOptions(regionSelect(), '서울')
    for (const id of CARDS) expect(card(id).textContent, id).not.toContain('다라 정형외과의원')
    await user.click(check('다라 정형외과의원'))
    for (const id of CARDS) expect(card(id).textContent, id).toContain('다라 정형외과의원')
    expect(rpcCalls).toHaveLength(before)
  })

  it('AC-12516.3: 하나도 안 골랐으면 새 표와 옛 세 표 모두 `고른 의원 없음`이고 불러오는 중 · 자료 없음 · 급여 없음이 아니다', async () => {
    const user = userEvent.setup()
    render(<ComparePage today={TODAY} />)
    await ready()
    await user.click(screen.getByRole('button', { name: '모두 빼기' }))
    for (const id of CARDS) {
      expect(card(id).textContent, id).toContain(`${TEXT.emptyPick.title} · ${TEXT.emptyPick.text}`)
      expect(card(id).textContent, id).not.toMatch(/불러오는 중|자료 없음|급여 없음/)
    }
    // 의원이 없는 지역은 그 글 그대로다
    await user.selectOptions(regionSelect(), '제주')
    for (const id of CARDS) expect(card(id).textContent, id).toContain(emptyRegion('제주').join(' · '))
  })

  it('AC-12516.1: 한 달을 보면 옛 세 표의 설명은 지금 글 그대로다(달 안내 없음)', async () => {
    render(<ComparePage today={TODAY} />)
    await ready()
    expect(descOf('cmp-rank')).toBe('의원 순위2026년 10월 · 칸 이름을 누르면 그 숫자로 줄을 세워요. 한 번 더 누르면 거꾸로예요.')
    expect(descOf('cmp-pay')).toBe('직군별 월급2026년 10월 급여 · 정규직·계약직 · 실수령 기준 · 평균과 가장 적은~많은')
    expect(descOf('cmp-sales')).toBe('매출·환자 수2026년 10월 · 저장된 숫자 · 총진료비는 수납한 날 기준')
  })

  it('AC-12516.2: 기간이 한 달이 아니면 옛 세 표는 지난달 숫자이고 설명에 달 안내가 붙는다. 새 표만 그 기간이다', async () => {
    const user = userEvent.setup()
    render(<ComparePage today={TODAY} />)
    await ready()
    await user.click(screen.getByRole('button', { name: '앞 달' }))
    await ready()
    await user.click(screen.getByRole('button', { name: '최근 30일' }))
    await ready()
    expect(descOf('cmp-side')).toContain(sideDesc('최근 30일'))
    expect(descOf('cmp-rank')).toBe('의원 순위2026년 10월 · 달로만 세는 표라 2026년 10월 숫자예요')
    for (const id of OLD_TABLES) expect(descOf(id), id).toMatch(/^.+2026년 10월.* · 달로만 세는 표라 2026년 10월 숫자예요$/)
    expect(card('cmp-rank').textContent).toContain('1억 3,261만 원')
  })

  it('AC-12516.2: 옛 세 표의 설명은 읽는 중과 읽은 뒤가 같다 — 한 달이든 달이 아닌 기간이든(달 안내 포함)', async () => {
    const user = userEvent.setup()
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    for (const h of HOSPITALS) holds.set(h.hospital_id, wait)
    render(<ComparePage today={TODAY} />)
    await screen.findByRole('group', { name: '달 고르기' })
    const same = (fixed: boolean) => {
      const a = { month: '2026-10', fixed }
      expect(OLD_TABLES.map(descOf)).toEqual([`의원 순위${rankDesc(a)}`, `직군별 월급${payDesc(a)}`, `매출·환자 수${salesDesc(a)}`])
    }
    same(false)
    await user.click(screen.getByRole('button', { name: '최근 7일' }))
    for (const id of OLD_TABLES) expect(card(id).textContent, id).toContain('불러오는 중')
    same(true)
    await act(async () => release())
    await ready()
    same(true)
    await user.click(screen.getByRole('button', { name: '한 달' }))
    await ready()
    same(false)
  })

  it('AC-8017.4: Web Worker·비트 연결·쓰기 요청이 없다 — rpc는 읽기 여섯뿐, 표를 바로 부르지 않고(from 없음), 쓰기 단추가 없다', async () => {
    const worker = vi.fn()
    vi.stubGlobal('Worker', worker)
    const user = userEvent.setup()
    render(<ComparePage today={TODAY} />)
    await ready()
    await user.selectOptions(regionSelect(), '서울')
    await user.click(screen.getByRole('button', { name: '앞 달' }))
    await ready()
    expect(worker).not.toHaveBeenCalled()
    expect(vi.mocked(useBridge)).not.toHaveBeenCalled()
    expect(fromCalls).toEqual([])
    expect(new Set(rpcCalls.map((call) => call.name))).toEqual(new Set(READ_RPCS))
    // 단추는 고르기(기간 · 달 옮기기 · 모두 빼기)와 순위 표 줄 세우기(칸 이름), 새 표 안(읽기만 — StatsSection 시험)뿐
    const sortLabels = ['총진료비', '내원 수', '신환', '재진', '하루 평균 내원', '간호사', '간호조무사', '물리치료사', '방사선사', '원무', '기타']
    const pickLabels = ['한 달', '최근 7일', '최근 30일', '최근 90일', '최근 12달', '올해 누적', '앞 달', '다음 달', '모두 빼기']
    for (const button of screen.getAllByRole('button')) {
      const name = button.getAttribute('aria-label') ?? button.textContent ?? ''
      expect(card('cmp-rank').contains(button) || card('cmp-side').contains(button) || pickLabels.includes(name), name).toBe(true)
    }
    expect(within(card('cmp-rank')).getAllByRole('button').map((button) => button.textContent)).toEqual(expect.arrayContaining(sortLabels))
  })

  it('AC-8017.4: 이 화면의 소스는 Worker·비트 연결·저장 함수를 부르지 않는다(useBridge·workers·statsClient·.insert/.update/.upsert/.delete 없음)', () => {
    for (const file of ['ComparePage.tsx', 'useCompareData.ts']) {
      const source = readFileSync(join(process.cwd(), 'src/components/admin/compare', file), 'utf8')
      // Supabase 지우기는 인자 없는 .delete()다(Set.delete(key)는 손에 든 읽기 차례 정리라 뺀다)
      expect(source, file).not.toMatch(/useBridge|@\/workers|statsClient|new Worker|\.insert\(|\.update\(|\.upsert\(|\.delete\(\s*\)|\.rpc\(|\.from\(|supabaseBrowser/)
    }
  })
})

describe('AC-8017.2 · AC-12515.3 읽기 실패한 의원 · SQL 없음', () => {
  /** 옛 세 표의 실패 카드(고르기 아래) — 새 표의 실패 카드는 새 표 안에 있다 */
  const oldAlerts = () => screen.queryAllByRole('alert').filter((alert) => !card('cmp-side').contains(alert))
  const sideAlerts = () => within(card('cmp-side')).queryAllByRole('alert')

  it.each(['전체', '서울'])('AC-8017.2: 지역 %s — 한 의원만 읽지 못하면 고르기 아래에 그 의원 이름 + E-COMPARE-READ 카드 + [다시 불러오기], 다른 의원 숫자는 그대로이고 누르면 그 의원만 다시 읽는다', async (region) => {
    failing.add('h-da')
    const user = userEvent.setup()
    render(<ComparePage today={TODAY} />)
    await ready()
    await user.selectOptions(regionSelect(), region)
    expect(oldAlerts()).toHaveLength(1)
    const alert = oldAlerts()[0]!
    expect(alert.textContent).toContain(errorInfo('E-COMPARE-READ').what)
    expect(alert.textContent).toContain('E-COMPARE-READ')
    const box = alert.parentElement!
    expect(within(box).getByText('다라 정형외과의원', { selector: 'p' })).toBeTruthy()
    // 새 표는 자기 실패 카드를 따로 둔다
    expect(sideAlerts()).toHaveLength(1)
    // 다른 의원 숫자는 순위 표에 그대로(가나 1억 3,261만 원)
    expect(card('cmp-rank').textContent).toContain('1억 3,261만 원')
    expect(loadsOf('h-da')).toBe(1)
    expect(loadsOf('h-ga')).toBe(1)

    failing.delete('h-da')
    await user.click(within(box).getByRole('button', { name: '다시 불러오기' }))
    await waitFor(() => expect(oldAlerts()).toEqual([]))
    expect(loadsOf('h-da')).toBe(2)
    expect(loadsOf('h-ga')).toBe(1)
    expect(card('cmp-rank').textContent).toContain('9,800만 원')
  })

  it('AC-12515.3: SQL을 아직 실행하지 않은 서버면 새 표 자리에만 `준비 중`이고 옛 세 표는 그대로 되며 오류 카드가 없다', async () => {
    newReply = () => Promise.resolve({ data: null, error: { code: 'PGRST202', message: '가짜: 함수 없음' } })
    render(<ComparePage today={TODAY} />)
    await ready()
    expect(card('cmp-side').textContent).toContain(`${ADDED.missing.title} · ${ADDED.missing.text}`)
    expect(within(card('cmp-side')).queryByRole('table')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(card('cmp-rank').textContent).toContain('1억 3,261만 원')
    expect(card('cmp-pay').textContent).toContain('평균 252만 원')
    expect(card('cmp-sales').textContent).toContain('전체 4곳')
    for (const id of OLD_TABLES) expect(card(id).textContent, id).not.toContain(ADDED.missing.title)
  })

  it('AC-8017.2: 숫자가 하나도 오지 않은 채 읽는 동안은 표가 `자료 없음` 대신 불러오는 중이다', async () => {
    let release!: () => void
    const wait = new Promise<void>((resolve) => {
      release = resolve
    })
    for (const h of HOSPITALS) holds.set(h.hospital_id, wait)
    render(<ComparePage today={TODAY} />)
    await screen.findByRole('group', { name: '달 고르기' })
    for (const id of OLD_TABLES) {
      expect(card(id).textContent, id).toContain('불러오는 중')
      expect(card(id).textContent, id).not.toContain('자료 없음')
      expect(card(id).textContent, id).not.toContain('급여 없음')
    }
    await act(async () => release())
    await ready()
    expect(card('cmp-rank').textContent).toContain('1억 3,261만 원')
  })
})

describe('AC-8023.4 가장 이른 달', () => {
  it('AC-8023.4: 화면을 열 때 가장 이른 달을 한 번 읽어 달 고르기에 넘기고(2025년 3월 ~ 2026년 10월), 지역·달을 바꿔도 다시 읽지 않는다', async () => {
    const user = userEvent.setup()
    render(<ComparePage today={TODAY} />)
    await ready()
    const choices = (name: string) => within(screen.getByRole('combobox', { name })).getAllByRole('option').map((one) => (one as HTMLOptionElement).value)
    expect(choices('연도').sort()).toEqual(['2025', '2026'])
    expect(choices('월').map(Number).sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10])
    await user.selectOptions(regionSelect(), '서울')
    await user.selectOptions(screen.getByRole('combobox', { name: '연도' }), '2025')
    await ready()
    expect(choices('월').map(Number).sort((a, b) => a - b)).toEqual([3, 4, 5, 6, 7, 8, 9, 10, 11, 12])
    await user.selectOptions(regionSelect(), '전체')
    await ready()
    expect(callsOf('admin_compare_first_month')).toHaveLength(1)
    expect(callsOf('admin_view_hospitals')).toHaveLength(1)
  })

  it('AC-8023.4: 가장 이른 달을 읽지 못하면 화면 오류(E-PAGE-FAILED) 카드 + [다시 불러오기], 누르면 다시 읽어 고르기·표를 그린다', async () => {
    firstMonthReply = () => Promise.resolve({ data: null, error: { message: '가짜 실패' } })
    const user = userEvent.setup()
    render(<ComparePage today={TODAY} />)
    const alert = await screen.findByRole('alert')
    expect(alert.textContent).toContain(errorInfo('E-PAGE-FAILED').what)
    expect(alert.textContent).toContain('E-PAGE-FAILED')
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('의원 비교')
    expect(screen.queryByRole('group', { name: '달 고르기' })).toBeNull()
    expect(callsOf('admin_rows')).toHaveLength(0)

    firstMonthReply = () => Promise.resolve({ data: '2025-03-01', error: null })
    await user.click(screen.getByRole('button', { name: '다시 불러오기' }))
    await ready()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(callsOf('admin_compare_first_month')).toHaveLength(2)
    expect(card('cmp-rank').textContent).toContain('1억 3,261만 원')
  })
})

describe('AC-12518.2 문서', () => {
  const doc = (name: string) => readFileSync(join(process.cwd(), name), 'utf8')
  /** 그 ADR 하나의 글(다음 ADR 앞까지) */
  const adr = (no: string) => {
    const all = doc('docs/ADR.md')
    const at = all.indexOf(`### ADR-${no}:`)
    expect(at, no).toBeGreaterThan(-1)
    const next = all.indexOf('\n### ADR-', at + 1)
    return all.slice(at, next < 0 ? undefined : next)
  }

  it('AC-12518.2: 새 ADR 하나와 ADR-047 · 061의 `바뀜` 줄, 구조 · 화면 문서의 의원 비교 설명, CLAUDE.md 예외 줄의 함수 이름 둘이 있다', () => {
    const made = adr('077')
    expect(made).toContain('specs/compare-all')
    for (const name of NEW_RPCS) expect(made).toContain(`\`${name}\``)
    for (const part of ['**맥락**', '**결정**', '**이유**', '**대안**', '**트레이드오프**']) expect(made).toContain(part)
    for (const no of ['047', '061']) expect(adr(no), no).toContain('**바뀜(ADR-077)**')
    const exception = doc('CLAUDE.md').split('\n').find((line) => line.startsWith('- 예외 (ADR-046·047'))!
    for (const name of NEW_RPCS) {
      expect(exception).toContain(`\`${name}\``)
      expect(doc('docs/ARCHITECTURE.md')).toContain(`\`${name}\``)
    }
    expect(doc('docs/UI_GUIDE.md')).toContain('compare-all')
  })
})
