// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { sunapPct, sunapSpan, workedDays } from '@/components/stats/sunapView'
import { statsRange } from '@/components/stats/view'
import { VISIT_HOURS } from '@/lib/analytics/visitHours'
import type { SunapDay } from '@/lib/storage/sunap'
import type { DayPayload } from '@/types/payload'
import type { BitSectionsView, PatientMix } from '@/types/stats'
import { SUNAP_TOTAL_KEYS, type DoctorBreakdown, type SunapRates, type SunapTotals } from '@/types/sunap'
import { BitEmpty, BitLoadContext, type BitLoad } from './BitEmpty'
import { StatsCard } from './parts'
import type { BitSectionsShown } from './PatientMixSection'
import { SunapDoctors, SunapSection, type SunapClosed, type SunapGroupsState } from './SunapSection'

// 통계 '예약·전환' 칸 (spec sunap-ilji REQ-4906 AC-4906.2·AC-4906.3, 시안 docs/mockups/sunap-ilji/index.html ?s=stats).
// 글은 시안 그대로이고 원장님별 표는 뺐다(design.md '시안과 다른 곳'). 숫자는 시안의 지어낸 숫자다.
// stats-tabs TASK-9: Block 전환 빈 자리 작은 상자(AC-9104.3) · 세 칸 아래 원장님별 표 대신 안내 줄(AC-9102.3) · 원장님별 탭의 원장님별 예약·전환 칸(SunapDoctors, AC-9103.3·9103.4)

const TODAY = '2026-11-16'
const ZERO = Object.fromEntries(SUNAP_TOTAL_KEYS.map((key) => [key, 0])) as SunapTotals
const closedDay = (day: string, over: Partial<SunapTotals>, late = false): SunapDay => ({ day, closedAt: `${day}T09:52:00Z`, late, totals: { ...ZERO, ...over } })
// 진료한 날 14일(11월 2일 ~ 15일) 중 마감한 날 12일, 그중 늦은 마감 1일. 합 = 신환 112명 중 예약 71명 · 90일초진 82명 중 예약 42명
const DATES = Array.from({ length: 14 }, (_, i) => `2026-11-${String(i + 2).padStart(2, '0')}`)
const CLOSED: SunapDay[] = DATES.slice(0, 12).map((day, i) =>
  i < 11 ? closedDay(day, { first_n: 9, rsv_first: 6, d90_n: 7, rsv_d90: 3 }) : closedDay(day, { first_n: 13, rsv_first: 5, d90_n: 5, rsv_d90: 9 }, true),
)
// 비트에서 바로 센 기간 전체(시안 Block 전환 칸)
const RATES: SunapRates = { visits: 1388, first_n: 131, d90_n: 95, ret_n: 1162, block_n: 302, pt_n: 829, first_block: 58, d90_block: 31, ret_block: 213 }
const MIX: PatientMix = { total: { people: 900, visits: 1388 }, compared: false, age: [], insurance: [], city: [], town: [] }
const ready = (sunap?: SunapRates, visits = 1388, sunapDoctors?: DoctorBreakdown | null): BitSectionsView => ({
  kind: 'ready',
  mix: { all: { ...MIX, total: { people: 900, visits } }, new: MIX },
  hours: { hours: [...VISIT_HOURS], rows: [], unknown: 0, peak: null },
  doctors: { kind: 'single' },
  ...(sunap === undefined ? {} : { sunap }),
  ...(sunapDoctors === undefined ? {} : { sunapDoctors }),
})
// 원장님별(spec sunap-doctors AC-5004.2): RATES를 두 분으로 나눈 지어낸 숫자. Worker는 진료의 코드를 비워 보낸다(AC-2702.4)
const DOCTORS: DoctorBreakdown = {
  rows: [
    { code: null, label: '김가상', rates: { visits: 800, first_n: 80, d90_n: 55, ret_n: 665, block_n: 180, pt_n: 480, first_block: 35, d90_block: 18, ret_block: 127 } },
    { code: null, label: '이가상', rates: { visits: 588, first_n: 51, d90_n: 40, ret_n: 497, block_n: 122, pt_n: 349, first_block: 23, d90_block: 13, ret_block: 86 } },
  ],
  total: RATES,
}
const DOCTOR_HINT = '비트에서 바로 · 수납일지에서 고친 체크는 안 들어가요'

const RSV_FIRST = '신환 예약률'
const RSV_D90 = '90일 예약률'
const BLOCK = 'Block 전환'
const NO_CLOSED = '수납일지를 마감한 날이 없어요'
const NO_GROUPS = '수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요'

type Drawn = {
  closed?: SunapClosed
  groups?: SunapGroupsState
  bit?: BitSectionsShown
  worked?: readonly string[]
  onReread?: () => void
  saved?: SunapRates
  uis?: boolean
  onDoctors?: () => void
  load?: BitLoad // 빈 자리 단추 문맥(통계 화면이 주는 BitLoadContext). null = 이 기기에서 불러올 수 없음
}
function draw({ closed = CLOSED, groups = 'chosen', bit = ready(RATES), worked = DATES, onReread = () => undefined, saved, uis, onDoctors, load = null }: Drawn = {}) {
  return render(
    <BitLoadContext.Provider value={load}>
      <StatsCard id="stats-sunap" title="예약·전환">
        <SunapSection closed={closed} groups={groups} bit={bit} worked={worked} onReread={onReread} saved={saved} uis={uis} onDoctors={onDoctors} />
      </StatsCard>
    </BitLoadContext.Provider>,
  )
}
// 원장님별 탭의 카드 '원장님별' 안 원장님별 예약·전환 칸(stats-tabs AC-9103.3·9103.4)
const DOCTORS_TITLE = '원장님별 예약·전환'
function drawDoctors(groups: SunapGroupsState, bit: BitSectionsShown) {
  return render(
    <StatsCard id="stats-doctors" title="원장님별">
      <SunapDoctors groups={groups} bit={bit} />
    </StatsCard>,
  )
}
const cell = (title: string) => screen.getByRole('heading', { level: 3, name: title }).closest('section')!
// 칸 안 줄: [이름, 가운데 글, 값]
const rowsOf = (title: string) => [...cell(title).querySelectorAll('dl > div')].map((row) => [...row.children].map((el) => el.textContent))
const tokens = (el: Element) => (el.getAttribute('class') ?? '').split(/\s+/).filter(Boolean)

afterEach(() => {
  cleanup()
})

describe('AC-4906.2 신환·90일 예약률(수납일지 마감한 날만)', () => {
  it('AC-4906.2: 마감한 날 합으로 센 비율과 시안 글 그대로의 줄이다(마감한 날 n일 · 늦은 마감 섞임 n일)', () => {
    draw()
    expect(within(cell(RSV_FIRST)).getByText('수납일지 마감한 날만')).toBeTruthy()
    expect(within(cell(RSV_FIRST)).getByText('63.4%')).toBeTruthy()
    expect(rowsOf(RSV_FIRST)).toEqual([
      ['신환', '', '112명'],
      ['예약률 ○ 종류 예약', '', '71명'],
      ['마감한 날', '진료한 날 14일 중', '12일'],
      ['늦은 마감 섞임', '', '1일'],
    ])
    expect(within(cell(RSV_D90)).getByText('수납일지 마감한 날만')).toBeTruthy()
    expect(within(cell(RSV_D90)).getByText('51.2%')).toBeTruthy()
    expect(rowsOf(RSV_D90)).toEqual([
      ['90일초진', '', '82명'],
      ['예약률 ○ 종류 예약', '', '42명'],
      ['마감 안 한 날 2일은 빼고 셈', '', ''],
    ])
  })

  it('AC-4906.2: 늦은 마감이 섞인 날 수는 경고 색이고, 없으면 0일이다', () => {
    const { unmount } = draw()
    const late = within(cell(RSV_FIRST)).getByText('1일')
    expect(tokens(late)).toContain('text-st-warn-ink')
    unmount()
    draw({ closed: CLOSED.map((day) => ({ ...day, late: false })) })
    expect(rowsOf(RSV_FIRST).at(-1)).toEqual(['늦은 마감 섞임', '', '0일'])
  })

  it('AC-4906.2: 마감한 날이 없으면 두 칸 모두 "수납일지를 마감한 날이 없어요"이고 비율·줄이 없다', () => {
    draw({ closed: [] })
    for (const title of [RSV_FIRST, RSV_D90]) {
      expect(within(cell(title)).getByText(NO_CLOSED)).toBeTruthy()
      expect(rowsOf(title)).toEqual([])
      expect(cell(title).textContent).not.toContain('%')
    }
  })

  it('AC-4906.2: 분모가 0이면 비율은 – 다', () => {
    draw({ closed: [closedDay('2026-11-02', { rsv_first: 0, first_n: 0, d90_n: 0, rsv_d90: 0 })], worked: ['2026-11-02'] })
    expect(within(cell(RSV_FIRST)).getByText('–')).toBeTruthy()
    expect(within(cell(RSV_D90)).getByText('–')).toBeTruthy()
    expect(rowsOf(RSV_FIRST)[0]).toEqual(['신환', '', '0명'])
  })

  it('AC-4906.2: 진료한 날을 모르면(이 기간 저장된 날 숫자 없음) "진료한 날 n일 중"과 마감 안 한 날 줄이 없다. 모두 마감했으면 마감 안 한 날 줄이 없다', () => {
    const { unmount } = draw({ worked: [] })
    expect(rowsOf(RSV_FIRST)[2]).toEqual(['마감한 날', '', '12일'])
    expect(rowsOf(RSV_D90)).toHaveLength(2)
    unmount()
    draw({ worked: DATES.slice(0, 12) })
    expect(rowsOf(RSV_FIRST)[2]).toEqual(['마감한 날', '진료한 날 12일 중', '12일'])
    expect(rowsOf(RSV_D90)).toHaveLength(2)
  })
})

describe('AC-4906.3 Block 전환(비트에서 바로 · 기간 전체)', () => {
  it('AC-4906.3: sunapRates로 비율을 보이고 재진+Block은 Block 중이다(시안 글 그대로)', () => {
    draw()
    expect(within(cell(BLOCK)).getByText('비트에서 바로 · 기간 전체')).toBeTruthy()
    expect(rowsOf(BLOCK)).toEqual([
      ['신환+Block', '58/131', '44.3%'],
      ['90일+Block', '31/95', '32.6%'],
      ['재진+Block (Block 중)', '213/302', '70.5%'],
      ['Block', '302/1,388', '21.8%'],
      ['물리치료', '829/1,388', '59.7%'],
    ])
    // 위 셋과 아래 둘 사이에 선이 있다(시안 hr)
    const lists = cell(BLOCK).querySelectorAll('dl')
    expect([...lists].map((dl) => dl.querySelectorAll(':scope > div').length)).toEqual([3, 2])
    expect(tokens(lists[1]!)).toEqual(expect.arrayContaining(['border-t', 'border-st-line']))
  })

  it('AC-4906.3: 분모가 0이면 – 다', () => {
    draw({ bit: ready({ ...RATES, d90_n: 0, d90_block: 0 }) })
    expect(rowsOf(BLOCK)[1]).toEqual(['90일+Block', '0/0', '–'])
  })

  it('AC-4906.3: 묶음 설정이 없으면 "수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요"이고 줄이 없다(비트 답이 있어도·불러오지 않았어도)', () => {
    for (const bit of [ready(RATES), ready(), null] as const) {
      const { unmount } = draw({ groups: 'none', bit })
      expect(within(cell(BLOCK)).getByText(NO_GROUPS)).toBeTruthy()
      expect(rowsOf(BLOCK)).toEqual([])
      expect(screen.queryByText('비트 PC에서 불러오면 보여요')).toBeNull()
      unmount()
    }
  })

  it('AC-4906.3: 이 기기에서 불러오지 않았으면 비트 PC 안내, 이 기간을 불러오지 않았으면 그 안내, 옛 도우미면 업데이트 안내다', () => {
    const cases: [BitSectionsShown, string][] = [
      [null, '비트 PC에서 불러오면 보여요'],
      [{ kind: 'none' }, '이 기간은 아직 불러오지 않았어요'],
      [{ kind: 'old-helper' }, '도우미를 업데이트하면 보여요'],
      [ready(RATES, 0), '자료 없음'],
    ]
    for (const [bit, note] of cases) {
      const { unmount } = draw({ bit })
      expect(within(cell(BLOCK)).getByText(note)).toBeTruthy()
      expect(rowsOf(BLOCK)).toEqual([])
      unmount()
    }
  })

  it('AC-4906.3: 이 기간 답을 기다리거나 묶음을 넘긴 답이 아직 없으면 제목·옆 글만 있다', () => {
    for (const bit of ['waiting', ready()] as const) {
      const { unmount } = draw({ bit })
      expect(rowsOf(BLOCK)).toEqual([])
      expect(cell(BLOCK).textContent).toBe(`${BLOCK}비트에서 바로 · 기간 전체`)
      unmount()
    }
  })
})

describe('AC-9104.3 Block 전환 빈 자리(작은 상자, stats-tabs)', () => {
  const LOAD = '이 기간 불러오기'
  const box = () => cell(BLOCK).querySelector<HTMLElement>('[data-bit-empty]')
  const withLoad = (onLoad: () => void = () => undefined): BitLoad => ({ onLoad, busy: false, loading: false })
  // BitEmpty compact가 그리는 작은 상자 모양(단추가 글 아래). 칸 파일은 글과 단추 여부만 정한다
  function compactClass() {
    const { container, unmount } = render(<BitEmpty compact title="제목" text="설명" />, { container: document.createElement('div') })
    const name = container.firstElementChild!.getAttribute('class')
    unmount()
    return name
  }

  it('AC-9104.3: 이 기기에서 안 불러옴(null) · 이 기간 없음(none)이면 Block 전환 칸 안이 작은 빈 자리 상자이고, [이 기간 불러오기]는 문맥의 onLoad를 한 번 부른다', () => {
    const compact = compactClass()
    const cases: [BitSectionsShown, string][] = [
      [null, '비트 PC에서 불러오면 보여요'],
      [{ kind: 'none' }, '이 기간은 아직 불러오지 않았어요'],
    ]
    for (const [bit, title] of cases) {
      const onLoad = vi.fn()
      const { unmount } = draw({ bit, load: withLoad(onLoad) })
      const found = box()
      if (found === null) throw new Error('빈 자리 상자가 없다')
      expect(found.getAttribute('class')).toBe(compact)
      expect(within(found).getByText(title)).toBeTruthy()
      expect(rowsOf(BLOCK)).toEqual([])
      fireEvent.click(within(found).getByRole('button', { name: LOAD }))
      expect(onLoad).toHaveBeenCalledTimes(1)
      unmount()
    }
  })

  it('AC-9104.3: 옛 도우미 · 접수 없음(자료 없음)은 같은 작은 상자에 지금 글이고 문맥이 있어도 단추가 없다', () => {
    const cases: [BitSectionsShown, string][] = [
      [{ kind: 'old-helper' }, '도우미를 업데이트하면 보여요'],
      [ready(RATES, 0), '자료 없음'],
    ]
    for (const [bit, title] of cases) {
      const { unmount } = draw({ bit, load: withLoad() })
      const found = box()
      if (found === null) throw new Error('빈 자리 상자가 없다')
      expect(within(found).getByText(title)).toBeTruthy()
      expect(screen.queryByRole('button', { name: LOAD })).toBeNull()
      unmount()
    }
  })

  it('AC-9104.3: 이 기기에서 불러올 수 없으면(문맥 없음) 상자는 있고 단추가 없다', () => {
    draw({ bit: null })
    expect(box()).not.toBeNull()
    expect(screen.queryByRole('button', { name: LOAD })).toBeNull()
  })

  it('AC-9104.3: 묶음을 안 골랐으면 지금 한 줄이고, 답이 있거나 기다리는 중이면 상자가 없다', () => {
    const cases: [SunapGroupsState, BitSectionsShown][] = [
      ['none', null],
      ['none', { kind: 'none' }],
      ['chosen', ready(RATES)],
      ['chosen', ready()],
      ['chosen', 'waiting'],
    ]
    for (const [groups, bit] of cases) {
      const { unmount } = draw({ groups, bit, load: withLoad() })
      expect(box()).toBeNull()
      expect(screen.queryByRole('button', { name: LOAD })).toBeNull()
      if (groups === 'none') expect(within(cell(BLOCK)).getByText(NO_GROUPS)).toBeTruthy()
      unmount()
    }
  })

  it('AC-9104.3: 다른 의원 보는 중 저장 합계로 그리면 비트 답이 없어도 지금 그대로 숫자다(상자 없음)', () => {
    draw({ bit: null, saved: RATES })
    expect(box()).toBeNull()
    expect(rowsOf(BLOCK)[0]).toEqual(['신환+Block', '58/131', '44.3%'])
  })
})

describe('AC-4906.2·AC-4906.3 읽는 중 · 읽기 실패', () => {
  it('AC-4906.2: 마감한 날·설정을 읽는 동안은 세 칸 모두 제목·옆 글만이고 "불러오는 중"·오류가 없다', () => {
    draw({ closed: 'reading', groups: 'reading' })
    expect(cell(RSV_FIRST).textContent).toBe(`${RSV_FIRST}수납일지 마감한 날만`)
    expect(cell(RSV_D90).textContent).toBe(`${RSV_D90}수납일지 마감한 날만`)
    expect(cell(BLOCK).textContent).toBe(`${BLOCK}비트에서 바로 · 기간 전체`)
    expect(screen.queryByText('불러오는 중')).toBeNull()
    expect(screen.queryByRole('alert')).toBeNull()
  })

  it('AC-4906.2: 읽기에 실패하면 오류 카드(E-STATS-READ-FAILED) 하나와 [다시 읽기]이고, 누르면 다시 읽는다', () => {
    const onReread = vi.fn()
    draw({ closed: 'failed', groups: 'failed', onReread })
    const alerts = screen.getAllByRole('alert')
    expect(alerts).toHaveLength(1)
    expect(alerts[0]!.textContent).toContain('오류 번호 E-STATS-READ-FAILED')
    expect(rowsOf(RSV_FIRST)).toEqual([])
    expect(rowsOf(BLOCK)).toEqual([])
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(onReread).toHaveBeenCalledTimes(1)
  })

  it('AC-4906.2: 설정만 실패해도 오류 카드 하나이고 예약률은 그대로 보인다', () => {
    draw({ groups: 'failed' })
    expect(screen.getAllByRole('alert')).toHaveLength(1)
    expect(within(cell(RSV_FIRST)).getByText('63.4%')).toBeTruthy()
    expect(rowsOf(BLOCK)).toEqual([])
  })
})

describe('AC-4906.2·AC-4906.3 칸 모양 · 시안과 다른 곳', () => {
  it('AC-4906.2·AC-4906.3: 칸 셋(신환 예약률 · 90일 예약률 · Block 전환)이 h3 차례로 넓은 화면 세 열, 휴대폰 한 열이다', () => {
    draw()
    expect(screen.getAllByRole('heading', { level: 3 }).map((node) => node.textContent)).toEqual([RSV_FIRST, RSV_D90, BLOCK])
    const grid = cell(RSV_FIRST).parentElement!
    expect(tokens(grid)).toEqual(expect.arrayContaining(['grid', 'grid-cols-3', 'max-md:grid-cols-1']))
    expect([...grid.children]).toEqual([cell(RSV_FIRST), cell(RSV_D90), cell(BLOCK)])
  })

  it('AC-4906.3: 원장님별 표·시안 꼬리표(새 칸)는 없다', () => {
    draw()
    expect(screen.queryByRole('table')).toBeNull()
    for (const word of ['원장님', '새 칸', '진료실']) expect(document.body.textContent, word).not.toContain(word)
  })

  it('AC-4906.2·AC-4906.3: [어떻게 세나요?]를 펴면 세는 법이 보인다(재진+Block은 Block 받은 사람 중, 고친 체크는 안 들어감)', () => {
    draw()
    const button = screen.getByRole('button', { name: '어떻게 세나요?' })
    const body = document.getElementById(button.getAttribute('aria-controls')!)!
    expect(body.hidden).toBe(true)
    fireEvent.click(button)
    expect(body.hidden).toBe(false)
    expect(body.textContent).toContain('신환+Block % = 신환 중 · 90일+Block % = 90일초진 중 · 재진+Block % = Block 받은 사람 중(엑셀과 같음)')
    expect(body.textContent).toContain('비트에서 바로 · 수납일지에서 고친 체크는 안 들어가요')
    expect(body.textContent).toContain('마감할 때 예약률 ○였던 종류만')
  })
})

describe('AC-4906.2·AC-4906.3 셈 도우미(sunapView)', () => {
  it('AC-4906.2·AC-4906.3: 비율은 소수 첫째 자리(시안과 같이 반올림)이고 분모 0이면 –', () => {
    expect(sunapPct(71, 112)).toBe('63.4%')
    expect(sunapPct(302, 1388)).toBe('21.8%')
    expect(sunapPct(58, 131)).toBe('44.3%')
    expect(sunapPct(0, 5)).toBe('0.0%')
    expect(sunapPct(3, 3)).toBe('100.0%')
    expect(sunapPct(0, 0)).toBe('–')
  })

  it('AC-4906.2: 셀 기간은 고른 기간 첫날 ~ 기간 끝과 오늘 가운데 이른 날이다', () => {
    const r30 = statsRange(TODAY, '30d')
    const r12 = statsRange(TODAY, '12m')
    expect(sunapSpan(r30)).toEqual({ from: r30.current.from, to: r30.current.to })
    expect(r12.current.to > TODAY).toBe(true)
    expect(sunapSpan(r12)).toEqual({ from: r12.current.from, to: TODAY })
  })

  it('AC-4906.2: 진료한 날 = 기간 안 저장된 날 숫자에서 환자가 있는 날(같은 날은 한 번, 날짜 차례)', () => {
    const day = (ymd: string, patients: number) => ({ day: ymd, totals: { patients, newPatients: 0, returning: patients, unknown: 0 } }) as DayPayload
    const days = [day('2026-11-03', 5), day('2026-11-01', 0), day('2026-11-02', 7), day('2026-11-02', 7), day('2026-10-31', 9), day('2026-11-17', 4)]
    expect(workedDays(days, { from: '2026-11-01', to: TODAY })).toEqual(['2026-11-02', '2026-11-03'])
  })
})

describe('AC-9102.3 예약·전환 카드: 원장님별 표 대신 안내 한 줄(stats-tabs)', () => {
  const MOVED = '원장님마다 나눈 표는 원장님별 탭에 있어요.'
  const GO = '원장님별 탭에서 보기'

  it('AC-9102.3: 답에 sunapDoctors가 있어도 세 칸 아래에 원장님별 표가 없다(원장님별 탭으로 옮김)', () => {
    draw({ bit: ready(RATES, 1388, DOCTORS), onDoctors: () => undefined })
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.queryByRole('region', { name: '원장님별' })).toBeNull()
    for (const name of ['김가상', '이가상']) expect(document.body.textContent, name).not.toContain(name)
    // 세 칸 글은 그대로다
    expect(rowsOf(BLOCK)[0]).toEqual(['신환+Block', '58/131', '44.3%'])
  })

  it('AC-9102.3: onDoctors를 주면 세 칸 아래·[어떻게 세나요?] 위에 안내 한 줄 뒤 글자 단추 [원장님별 탭에서 보기]이고, 누르면 onDoctors를 한 번 부른다', () => {
    const onDoctors = vi.fn()
    draw({ bit: ready(RATES, 1388, DOCTORS), onDoctors })
    const line = screen.getByText(MOVED)
    expect(line.textContent).toBe(`${MOVED} ${GO}`)
    const button = within(line).getByRole('button', { name: GO })
    expect(button.getAttribute('type')).toBe('button')
    // 세 칸 묶음 바로 다음(세 칸 안이 아님), [어떻게 세나요?] 위
    const grid = cell(RSV_FIRST).parentElement!
    expect(grid.contains(line)).toBe(false)
    expect(grid.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    const how = screen.getByRole('button', { name: '어떻게 세나요?' })
    expect(line.compareDocumentPosition(how) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(onDoctors).not.toHaveBeenCalled()
    fireEvent.click(button)
    expect(onDoctors).toHaveBeenCalledTimes(1)
  })

  it('AC-9102.3: 줄은 비트 답 · 묶음 설정과 상관없이 있다(안 불러옴 · 묶음 안 고름 · 읽기 실패)', () => {
    const cases: Drawn[] = [{ bit: null }, { groups: 'none' }, { closed: 'failed', groups: 'failed' }]
    for (const drawn of cases) {
      const { unmount } = draw({ ...drawn, onDoctors: () => undefined })
      expect(screen.getByRole('button', { name: GO })).toBeTruthy()
      unmount()
    }
  })

  it('AC-9102.3: onDoctors를 주지 않거나 의사랑 의원이면 줄이 없다', () => {
    const cases: Drawn[] = [{}, { uis: true, onDoctors: () => undefined }]
    for (const drawn of cases) {
      const { unmount } = draw({ bit: ready(RATES, 1388, DOCTORS), ...drawn })
      expect(screen.queryByText(MOVED)).toBeNull()
      expect(screen.queryByRole('button', { name: GO })).toBeNull()
      unmount()
    }
  })
})

describe('AC-9103.3·AC-9103.4 원장님별 탭의 원장님별 예약·전환 칸(SunapDoctors, stats-tabs)', () => {
  const region = () => screen.queryByRole('region', { name: DOCTORS_TITLE })

  it('AC-9103.3: 묶음을 골랐고 답에 sunapDoctors가 있으면 제목 "원장님별 예약·전환" 표이고 옆 글·칸·합계·풀이 두 줄은 지금 그대로다', () => {
    drawDoctors('chosen', ready(RATES, 1388, DOCTORS))
    const table = region()
    if (table === null) throw new Error('원장님별 예약·전환 표가 없다')
    expect(within(table).getByRole('heading', { name: DOCTORS_TITLE })).toBeTruthy()
    expect(within(table).getByText(DOCTOR_HINT)).toBeTruthy()
    expect(within(table).getAllByRole('columnheader').map((th) => th.textContent)).toEqual([
      '원장님',
      '내원',
      '신환',
      '90일초진',
      'Block',
      '물리치료',
      '신환+Block',
      '90일+Block',
      '재진+Block',
    ])
    const names = within(table)
      .getAllByRole('row')
      .slice(1)
      .map((row) => row.firstElementChild?.textContent)
    expect(names).toEqual(['김가상', '이가상', '합계'])
    expect(within(table).getAllByRole('row').at(-1)?.textContent).toContain('1,388명')
    expect(table.textContent).toContain('신환·90일초진·Block·물리치료 % = 그 원장님 내원 중')
    expect(table.textContent).toContain('신환+Block % = 신환 중 · 90일+Block % = 90일초진 중 · 재진+Block % = Block 받은 사람 중(엑셀과 같음)')
  })

  it('AC-9103.4: 묶음 설정이 none이면 칸 제목 아래 "수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요" 한 줄이고 표가 없다', () => {
    for (const bit of [ready(RATES), ready(RATES, 1388, DOCTORS)]) {
      const { unmount } = drawDoctors('none', bit)
      const found = region()
      if (found === null) throw new Error('원장님별 예약·전환 칸이 없다')
      const heading = within(found).getByRole('heading', { name: DOCTORS_TITLE })
      const line = within(found).getByText(NO_GROUPS)
      expect(heading.compareDocumentPosition(line) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(screen.queryByRole('table')).toBeNull()
      unmount()
    }
  })

  it('AC-9103.4: 묶음을 읽는 중·실패이거나 답에 sunapDoctors가 없으면(undefined·null) 칸을 그리지 않는다(비트 답이 없거나 접수가 없어도)', () => {
    const cases: [SunapGroupsState, BitSectionsShown][] = [
      ['reading', ready(RATES, 1388, DOCTORS)],
      ['failed', ready(RATES, 1388, DOCTORS)],
      ['chosen', ready(RATES)],
      ['chosen', ready(RATES, 1388, null)],
      ['chosen', ready(RATES, 0, DOCTORS)],
      ['chosen', null],
      ['chosen', 'waiting'],
      ['chosen', { kind: 'none' }],
      ['chosen', { kind: 'old-helper' }],
    ]
    for (const [groups, bit] of cases) {
      const { container, unmount } = drawDoctors(groups, bit)
      expect(region()).toBeNull()
      // 카드 안(머리 줄 다음 몸)이 비어 있다
      expect(container.querySelector('section')!.lastElementChild!.childElementCount).toBe(0)
      unmount()
    }
  })
})

describe('AC-5503.8 설정을 따르는 예약률 글(spec sunap-kinds)', () => {
  const HOW_FIRST = '예약률 = 수납일지 마감한 날의 합 · 마감할 때 예약률 ○였던 종류만(예약 안 하고 가심·종류 모름은 빼요)'

  it('AC-5503.8: 신환·90일 예약률 칸의 예약 줄 이름은 "예약률 ○ 종류 예약"이고 종류 이름을 늘어놓지 않는다', () => {
    draw()
    expect(rowsOf(RSV_FIRST)[1]).toEqual(['예약률 ○ 종류 예약', '', '71명'])
    expect(rowsOf(RSV_D90)[1]).toEqual(['예약률 ○ 종류 예약', '', '42명'])
    for (const word of ['주사치료', '진료(경과)']) expect(document.body.textContent, word).not.toContain(word)
  })

  it('AC-5503.8: [어떻게 세나요?] 첫 줄은 마감할 때 예약률 ○였던 종류만 센다는 글이다', () => {
    draw()
    const button = screen.getByRole('button', { name: '어떻게 세나요?' })
    fireEvent.click(button)
    const body = document.getElementById(button.getAttribute('aria-controls')!)!
    const lines = [...body.querySelectorAll('p')].map((p) => p.textContent)
    expect(lines[0]).toBe(HOW_FIRST)
    expect(body.textContent).not.toContain('기타·종류 모름')
  })
})

// ── '초진' 글을 '신환'으로(spec sunap-new-label REQ-5601). '90일초진'은 그대로 ─────────
describe("AC-5601.3 통계 탭 수납일지 칸의 '초진'은 '신환'", () => {
  it('AC-5601.3: 칸 제목 신환 예약률, 첫 줄 신환, Block 전환 첫 줄 신환+Block이다', () => {
    draw()
    expect(screen.getByRole('heading', { level: 3, name: '신환 예약률' })).toBeTruthy()
    expect(rowsOf('신환 예약률')[0]).toEqual(['신환', '', '112명'])
    expect(rowsOf(BLOCK)[0]).toEqual(['신환+Block', '58/131', '44.3%'])
  })

  it('AC-5601.3: [어떻게 세나요?] Block 줄은 신환으로 쓰고, 원장님별 표까지 90일초진이 아닌 초진 글자가 없다', () => {
    draw({ bit: ready(RATES, 1388, DOCTORS) })
    // 원장님별 표는 원장님별 탭(SunapDoctors)으로 옮겼다(stats-tabs AC-9103.3)
    drawDoctors('chosen', ready(RATES, 1388, DOCTORS))
    expect(screen.getByRole('region', { name: DOCTORS_TITLE })).toBeTruthy()
    const button = screen.getByRole('button', { name: '어떻게 세나요?' })
    const body = document.getElementById(button.getAttribute('aria-controls')!)!
    expect(body.textContent).toContain('신환+Block % = 신환 중 · 90일+Block % = 90일초진 중 · 재진+Block % = Block 받은 사람 중(엑셀과 같음)')
    expect(document.body.textContent).not.toMatch(/(?<!90일)초진/)
  })
})
