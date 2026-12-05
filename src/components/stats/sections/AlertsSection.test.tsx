// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { groupKey } from '@/components/stats/treatmentView'
import type { WideDays } from '@/components/stats/useWideDays'
import type { CalCountRow } from '@/types/calendar'
import type { DayPayload } from '@/types/payload'
import type { StatsRxGroup } from '@/types/rxGroups'
import { alertJump, goText, type TabJump } from '@/components/stats/tabs/statsTabs'
import { AlertsSection } from './AlertsSection'
import { StatsCard } from './parts'

// 평소와 다른 것 (stats-insights REQ-6101 AC-6101.5, 시안 docs/mockups/stats-insights ①). 일 줄·예약·이름은 지어낸 값이다.
// 오늘 2026-11-18(수) → 이번 주 11-16(월) ~ 11-17(화)

const TODAY = '2026-11-18'
const MON = ['2026-11-16', '2026-11-09', '2026-11-02', '2026-10-26', '2026-10-19']
const TUE = ['2026-11-17', '2026-11-10', '2026-11-03', '2026-10-27', '2026-10-20']
const NOTE = '이번 주(월~어제)를 지난 4주의 같은 요일과 견줘요. 15% 넘게 달라지고 평소 수가 10 이상일 때만 보여요.'
const NONE = '이번 주는 아직 견줄 수 있는 날이 없어요.'
const DOSU: StatsRxGroup = { id: 'g1', name: '도수', codes: ['MM101'], sortOrder: 0 }
const EMPTY_GROUP: StatsRxGroup = { id: 'g2', name: '빈 묶음', codes: [], sortOrder: 1 }
const DOSU_KEY = groupKey(DOSU.codes, DOSU)

function day(ymd: string, patients: number, newPatients: number, dosu: number): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day: ymd,
    partial: false,
    totals: { patients, newPatients, returning: patients - newPatients, unknown: 0 },
    rx: [],
    groups: [{ id: DOSU_KEY, patients: dosu, newPatients: 0, returning: dosu }],
    revisit: { cohort: 0, within7: null, within14: null },
  }
}

// 내원 80 vs 100(20% 적음) · 신환 30 vs 20(50% 많음) · 도수 26 vs 20(30% 많음)
const CHANGED = MON.map((ymd, w) => (w === 0 ? day(ymd, 80, 30, 26) : day(ymd, 100, 20, 20)))
const FLAT = MON.map((ymd) => day(ymd, 100, 20, 20))

function appt(ymd: string, status: CalCountRow['status']): CalCountRow {
  return { day: ymd, staffId: 's1', staffName: '김○○', kindId: 'dosu', kindName: '도수', status, auto: null, origDay: null, gMoved: false }
}
// 도수 예약 안 옴: 이번 주 10건 중 2건(20%) · 앞선 4주 20건 중 2건(10%)
const CAL = [
  ...Array.from({ length: 10 }, (_, i) => appt(i % 2 === 0 ? MON[0]! : TUE[0]!, i < 2 ? 'noshow' : 'came')),
  ...Array.from({ length: 20 }, (_, i) => appt([...MON.slice(1), ...TUE.slice(1)][i % 8]!, i < 2 ? 'noshow' : 'came')),
]

const wide = (days: readonly DayPayload[], state: WideDays['state'] = 'ready', retry = vi.fn()): WideDays => ({ state, days, retry })

type Props = Partial<{ today: string; wide: WideDays; groups: readonly StatsRxGroup[]; cal: readonly CalCountRow[] | null }>
const section = ({ today = TODAY, wide: w = wide(CHANGED), groups = [DOSU, EMPTY_GROUP], cal = CAL }: Props = {}) => (
  <AlertsSection today={today} wide={w} groups={groups} cal={cal} />
)
// 요약 카드 안에 놓는다(TASK-7이 잇는 자리)
const inCard = (props: Props = {}) => (
  <StatsCard id="stats-summary" title="환자 요약">
    {section(props)}
  </StatsCard>
)

// 통계 화면 요약 탭 첫 카드 자리(stats-tabs AC-9109.1): 카드 제목과 칸 제목이 같아 카드 h2 하나다
const inAlertsCard = ({ onJump, ...rest }: Props & { onJump?: (jump: TabJump) => void } = {}) => (
  <StatsCard id="stats-summary" title="평소와 다른 것">
    {onJump ? (
      <AlertsSection today={rest.today ?? TODAY} wide={rest.wide ?? wide(CHANGED)} groups={rest.groups ?? [DOSU, EMPTY_GROUP]} cal={rest.cal === undefined ? CAL : rest.cal} onJump={onJump} />
    ) : (
      section(rest)
    )}
  </StatsCard>
)
const card = () => screen.getByRole('heading', { level: 2, name: '평소와 다른 것' }).closest('section')!

const list = () => screen.getByRole('list', { name: '평소와 다른 것' })
const items = () => within(list()).getAllByRole('listitem')
// 줄마다 [표시, 문장, 기간]
const cellsOf = (li: HTMLElement) => [...li.children].map((el) => el.textContent)

afterEach(cleanup)

describe('AC-6101.5 평소와 다른 것 칸', () => {
  it('AC-10009.1·AC-6101.5: 요약 카드 안에서 h3 "평소와 다른 것" 아래 알림 줄이 차례로(warn 먼저, 비율 큰 차례) 보인다', () => {
    render(inCard())
    expect(screen.getByRole('heading', { level: 3, name: '평소와 다른 것' })).toBeTruthy()
    expect(items().map(cellsOf)).toEqual([
      ['!', '도수 예약 안 옴 · 이번 주 20%, 지난 4주 평균 10%보다 높아요', '11/16~11/17'],
      ['▲', '신환 · 이번 주 30명, 지난 4주 평균 20명보다 50% 많아요', '11/16~11/17'],
      ['▲', '도수 · 이번 주 26건, 지난 4주 평균 20건보다 30% 많아요', '11/16~11/17'],
      ['▼', '내원 · 이번 주 80건, 지난 4주 평균 100건보다 20% 적어요', '11/16~11/17'],
    ])
  })

  it('AC-6101.5: 이름은 굵게, 표시는 종류마다 색(▼ 적음 · ▲ 많음 · ! 주의)이고 표시는 화면 읽기에서 뺀다(문장이 뜻을 말한다)', () => {
    render(inCard())
    const [warn, up, , down] = items()
    expect(within(warn!).getByText('도수 예약 안 옴').className).toContain('font-semibold')
    expect(within(down!).getByText('내원').className).toContain('font-semibold')
    const mark = (li: HTMLElement) => li.firstElementChild as HTMLElement
    expect(mark(warn!).getAttribute('aria-hidden')).toBe('true')
    expect(mark(warn!).className).toContain('text-warning')
    expect(mark(up!).className).toContain('text-positive')
    expect(mark(down!).className).toContain('text-negative')
  })

  it('AC-6101.5: 맨 아래 세는 법 한 줄이 보인다', () => {
    render(inCard())
    expect(screen.getByText(NOTE)).toBeTruthy()
  })

  it('AC-6101.5: 알림이 없으면 "평소와 비슷해요" 한 줄과 세는 법이 보이고 목록은 없다', () => {
    render(inCard({ wide: wide(FLAT), cal: null }))
    expect(screen.getByRole('heading', { level: 3, name: '평소와 다른 것' })).toBeTruthy()
    expect(screen.getByText('평소와 비슷해요')).toBeTruthy()
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(screen.queryByRole('list', { name: '평소와 다른 것' })).toBeNull()
  })

  // stats-tabs REQ-9109가 바꿈: 칸은 늘 자리를 지킨다(아래 AC-9109.1 시험)
  it('AC-6101.5·AC-9109.1: 견줄 날이 하루도 없어도 칸이 있다(이유 한 줄 + 세는 법)', () => {
    const { container } = render(section({ wide: wide([]), cal: null }))
    expect(container.innerHTML).not.toBe('')
    expect(screen.getByText(NONE)).toBeTruthy()
  })

  it('AC-6101.5·AC-9109.1: 넓은 하루를 읽는 중이어도 칸이 있다(제목만)', () => {
    const { container } = render(section({ wide: wide(CHANGED, 'reading') }))
    expect(container.innerHTML).not.toBe('')
    expect(screen.getByRole('heading', { name: '평소와 다른 것' })).toBeTruthy()
  })

  it('AC-6101.5: 넓은 하루 읽기에 실패하면 제목 아래 오류 카드와 [다시 읽기]가 보이고 누르면 retry를 부른다', () => {
    const retry = vi.fn()
    render(inCard({ wide: wide([], 'failed', retry) }))
    expect(screen.getByRole('heading', { level: 3, name: '평소와 다른 것' })).toBeTruthy()
    expect(within(screen.getByRole('alert')).getByText('저장된 통계를 읽지 못했어요')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('AC-6101.5: 기간 고르기와 상관없이 오늘 기준이다(오늘이 월요일이면 지난 월~일)', () => {
    render(inCard({ today: '2026-11-23', cal: null }))
    expect(items().map((li) => li.lastElementChild?.textContent)).toEqual(['11/16~11/22', '11/16~11/22', '11/16~11/22'])
  })

  it('AC-6101.5: 묶음은 처방 칸 묶음(넣는 처방 열쇠)의 이름으로 세고, 처방 없는 묶음은 세지 않는다', () => {
    render(inCard({ cal: null, groups: [{ ...DOSU, name: '도수치료' }, EMPTY_GROUP] }))
    expect(items().map((li) => li.children[1]?.textContent)).toContain('도수치료 · 이번 주 26건, 지난 4주 평균 20건보다 30% 많아요')
    expect(screen.queryByText(/빈 묶음/)).toBeNull()
  })

  it('AC-6101.5: 예약 줄이 없으면(null) 예약 알림 없이 그린다', () => {
    render(inCard({ cal: null }))
    expect(items().map((li) => li.firstElementChild?.textContent)).toEqual(['▲', '▲', '▼'])
  })
})

// stats-tabs AC-9109.1: '평소와 다른 것'은 요약 탭 첫 카드로 늘 자리를 지킨다 — 읽는 중 제목만 · 실패 지금 그대로 · 견줄 날 없음(buildAlerts null) 이유 한 줄 ·
// 견줬는데 없음 '평소와 비슷해요' · 아니면 알림 줄. 읽는 중·실패가 아니면 맨 아래 세는 법 한 줄
describe('AC-9109.1 평소와 다른 것은 늘 자리를 지킨다', () => {
  it('AC-9109.1: 넓은 하루를 읽는 중이면 카드에 제목만 있다(안은 비고 세는 법·목록·이유 글이 없다)', () => {
    render(inAlertsCard({ wide: wide(CHANGED, 'reading') }))
    expect(card().textContent).toBe('평소와 다른 것')
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(screen.queryByRole('list')).toBeNull()
  })

  it('AC-9109.1: 견줄 날이 하루도 없고 알림도 없으면(buildAlerts null) `이번 주는 아직 견줄 수 있는 날이 없어요.` 한 줄 아래 세는 법이다', () => {
    render(inAlertsCard({ wide: wide([]), cal: null }))
    expect(screen.queryByRole('list')).toBeNull()
    expect(screen.queryByText('평소와 비슷해요')).toBeNull()
    const none = screen.getByText(NONE)
    expect(none.tagName).toBe('P')
    expect(none.className.split(' ')).toEqual(expect.arrayContaining(['mt-3', 'text-st-15', 'text-st-ink-2']))
    expect(none.nextElementSibling!.textContent).toBe(NOTE)
    expect(card().textContent).toBe(`평소와 다른 것${NONE}${NOTE}`)
  })

  it('AC-9109.1: 견줬는데 알림이 없으면 `평소와 비슷해요` + 세는 법이고, 알림이 있으면 줄 + 세는 법이다', () => {
    render(inAlertsCard({ wide: wide(FLAT), cal: null }))
    expect(card().textContent).toBe(`평소와 다른 것평소와 비슷해요${NOTE}`)
    cleanup()
    render(inAlertsCard())
    expect(items()).toHaveLength(4)
    expect(screen.getByText(NOTE)).toBeTruthy()
    expect(screen.queryByText(NONE)).toBeNull()
  })

  it('AC-9109.1: 읽기 실패면 지금 오류 카드 + [다시 읽기]이고 세는 법·이유 글이 없다', () => {
    const retry = vi.fn()
    render(inAlertsCard({ wide: wide([], 'failed', retry) }))
    expect(within(card()).getByRole('alert')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '다시 읽기' }))
    expect(retry).toHaveBeenCalledTimes(1)
    expect(screen.queryByText(NOTE)).toBeNull()
    expect(screen.queryByText(NONE)).toBeNull()
  })
})

// stats-tabs AC-9107.3: onJump를 주면 알림 줄마다 줄 전체를 덮는 단추(이름 `{alert.text}, {탭} 탭에서 보기`, 기간 글 없음)이고 alertJump의 탭으로 간다
describe('AC-9107.3 평소와 다른 것 줄 → 그 탭', () => {
  const jumps = () => {
    const onJump = vi.fn()
    render(inAlertsCard({ onJump }))
    return onJump
  }
  const buttonOf = (li: HTMLElement) => within(li).getByRole('button')

  it('AC-10009.1·AC-9107.3: 줄마다 단추 하나이고 이름은 줄에 보이는 알림 글 + `, {탭} 탭에서 보기`다(내원·신환 → 환자, 예약 안 옴 → 예약, 묶음 → 처방). 기간 글은 넣지 않는다', () => {
    jumps()
    expect(items().map((li) => buttonOf(li).getAttribute('aria-label'))).toEqual([
      '도수 예약 안 옴 · 이번 주 20%, 지난 4주 평균 10%보다 높아요, 예약 탭에서 보기',
      '신환 · 이번 주 30명, 지난 4주 평균 20명보다 50% 많아요, 환자 탭에서 보기',
      '도수 · 이번 주 26건, 지난 4주 평균 20건보다 30% 많아요, 처방 탭에서 보기',
      '내원 · 이번 주 80건, 지난 4주 평균 100건보다 20% 적어요, 환자 탭에서 보기',
    ])
    for (const li of items()) expect(buttonOf(li).getAttribute('aria-label')).not.toContain('11/16')
  })

  it('AC-9107.3·AC-9107.4: 줄을 누르면 alertJump의 갈 곳으로 onJump를 부르고(묶음은 처방 · 묶음별 추세) 예약·전환으로 가지 않는다', () => {
    const onJump = jumps()
    for (const li of items()) fireEvent.click(buttonOf(li))
    expect(onJump.mock.calls).toEqual([[{ tab: 'calendar' }], [{ tab: 'patients' }], [{ tab: 'rx', inner: '묶음별 추세' }], [{ tab: 'patients' }]])
    for (const [jump] of onJump.mock.calls) expect((jump as TabJump).tab).not.toBe('sunap')
  })

  it('AC-9107.3: 이름은 알림마다 alert.text와 goText(alertJump(alert).tab)로 만든다(묶음 이름이 바뀌어도 같은 규칙)', () => {
    render(inAlertsCard({ onJump: vi.fn(), cal: null, groups: [{ ...DOSU, name: '도수치료' }, EMPTY_GROUP] }))
    const alert = { kind: 'up' as const, name: '도수치료' }
    expect(screen.getByRole('button', { name: `도수치료 · 이번 주 26건, 지난 4주 평균 20건보다 30% 많아요, ${goText(alertJump(alert).tab)}` })).toBeTruthy()
  })

  it('AC-9107.1·AC-9107.3: 줄은 지금 표시·문장·기간 그대로이고, 오른쪽 위 흐린 `›`와 올림·초점 때 보이는 갈 곳 글이 있으며 그 자리를 비켜 둔다', () => {
    jumps()
    const [warn, up] = items()
    expect(cellsOf(warn!).slice(0, 3)).toEqual(['!', '도수 예약 안 옴 · 이번 주 20%, 지난 4주 평균 10%보다 높아요', '11/16~11/17'])
    expect(within(warn!).getByText('예약 탭에서 보기')).toBeTruthy()
    expect(within(up!).getByText('환자 탭에서 보기')).toBeTruthy()
    const mark = within(warn!).getByText('›')
    expect(mark.parentElement!.className.split(' ')).toEqual(expect.arrayContaining(['absolute', 'top-3', 'right-2.5', 'text-st-muted']))
    // 오른쪽 120px(줄 96px + 기간 글 바깥 24px)을 갈 곳 글 자리로 비켜 둔다(시안 .arow padding-right 120px)
    expect(warn!.className.split(' ')).toEqual(expect.arrayContaining(['relative', 'pl-3', 'pr-24', 'hover:bg-st-canvas', 'has-[:focus-visible]:bg-st-canvas', 'border', 'rounded-st-sm']))
    expect(warn!.className.split(' ')).not.toContain('px-3')
    expect(within(warn!).getByText('11/16~11/17').className.split(' ')).toContain('mr-6')
    expect(buttonOf(warn!).className.split(' ')).toEqual(expect.arrayContaining(['absolute', 'inset-0', 'focus-visible:outline-accent']))
  })

  it('AC-9107.3: onJump를 주지 않으면 줄에 단추·`›`가 없다(지금 줄 그대로)', () => {
    render(inAlertsCard())
    for (const li of items()) expect(within(li).queryByRole('button')).toBeNull()
    expect(screen.queryByText('›')).toBeNull()
    expect(items()[0]!.className.split(' ')).toEqual(expect.arrayContaining(['px-3', 'py-2']))
    expect(items()[0]!.className.split(' ')).not.toContain('pr-24')
    expect(within(items()[0]!).getByText('11/16~11/17').className.split(' ')).not.toContain('mr-6')
  })
})
