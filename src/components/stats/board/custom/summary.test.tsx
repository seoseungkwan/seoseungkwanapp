// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { BoardCtx, TableModel } from '@/types/statsBoard'
import { CUSTOM } from './summary'

// 요약 탭 특수 부품(stats-board design.md §1 Viz 'custom'): 72 알림 줄 · 85 목표 막대와 목표 적기 · 101 날마다 점.
// 85 목표 적기는 통계 요약 GoalSection 편집을 그대로 옮겼다 — 저장은 lib/storage/goals saveGoal 하나(시험은 가짜로 바꿈).
// 숫자는 모두 지어낸 값이다

// 저장 부름 기록. 실패는 보통 async 함수로 던진다(거절하는 vi.fn은 Vitest가 잡히지 않은 거절로 센다)
const saved: unknown[][] = []
let saveFails = false
vi.mock('@/lib/storage/goals', () => ({
  saveGoal: async (...args: unknown[]) => {
    saved.push(args)
    if (saveFails) throw new Error('가짜 실패')
  },
}))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => ({ fake: true }) }))

const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const FALLBACK: TableModel = { head: ['x'], rows: [], lefts: [0] }

function draw(key: string, data: unknown, readOnly = false) {
  const Part = CUSTOM[key]
  if (Part === undefined) throw new Error(`부품 없음: ${key}`)
  return render(<Part data={data} fallback={FALLBACK} ctx={CTX} mode="stats" readOnly={readOnly} />)
}

beforeEach(() => {
  saved.length = 0
  saveFails = false
})
afterEach(cleanup)

describe('AC-10010.1 부품 열쇠', () => {
  it('AC-10010.1: 요약 탭 부품은 c72 · c85 · c101 셋이고 열쇠는 항목 id다', () => {
    expect(Object.keys(CUSTOM).sort()).toEqual(['c101', 'c72', 'c85'])
  })
})

describe('AC-10010.1 72 평소와 다른 것', () => {
  it('AC-10010.1: 알림 줄마다 ▼ · ▲ · ! 표시와 글 · 기간을 그리고, 줄이 없으면 평소와 비슷해요', () => {
    draw('c72', {
      rows: [
        { kind: 'down', name: '내원', text: '내원 120건 · 평소보다 25% 적어요', range: '11/30~12/4' },
        { kind: 'up', name: '도수치료', text: '도수치료 60건 · 평소보다 40% 많아요', range: '11/30~12/4' },
        { kind: 'warn', name: '취소', text: '예약 취소가 많아요', range: '11/30~12/4' },
      ],
    })
    const items = screen.getAllByRole('listitem')
    expect(items).toHaveLength(3)
    expect(items[0]!.textContent).toContain('▼')
    expect(items[0]!.textContent).toContain('내원 120건 · 평소보다 25% 적어요')
    expect(items[1]!.textContent).toContain('▲')
    expect(items[2]!.textContent).toContain('!')
    expect(items[0]!.textContent).toContain('11/30~12/4')
    cleanup()
    draw('c72', { rows: [] })
    expect(screen.getByText('평소와 비슷해요')).toBeTruthy()
  })

  // 알림 줄 → 그 줄 카드(AC-10027.5 · AC-10025.4): 예약 안 옴(!) → 운영·예약 94 종류별 예약, 내원 → 환자 19 일별 내원 구성,
  // 신환 → 환자 18 신환 수, 처방 묶음 → 진료·처방 42 묶음별 추세
  it('AC-10027.5·AC-10025.4: onJump를 주면 줄마다 그 줄 카드로 가는 단추이고 누르면 그 카드 id로 onJump를 부른다', () => {
    const onJump = vi.fn()
    const Part = CUSTOM.c72!
    render(
      <Part
        data={{
          rows: [
            { kind: 'down', name: '내원', text: '내원 120건 · 평소보다 25% 적어요', range: '11/30~12/4' },
            { kind: 'up', name: '신환', text: '신환 30명 · 평소보다 30% 많아요', range: '11/30~12/4' },
            { kind: 'up', name: '도수치료', text: '도수치료 60건 · 평소보다 40% 많아요', range: '11/30~12/4' },
            { kind: 'warn', name: '물리치료', text: '물리치료 예약 안 옴이 늘었어요', range: '11/30~12/4' },
          ],
        }}
        fallback={FALLBACK}
        ctx={CTX}
        mode="stats"
        readOnly={false}
        onJump={onJump}
      />,
    )
    const buttons = screen.getAllByRole('button')
    expect(buttons).toHaveLength(4)
    for (const button of buttons) fireEvent.click(button)
    expect(onJump.mock.calls).toEqual([['c19'], ['c18'], ['c42'], ['c94']])
    expect(screen.getByRole('button', { name: /신환 30명 · 평소보다 30% 많아요/ })).toBeTruthy()
  })

  it('AC-10010.1: 알림 줄 목록은 글머리 점이 없다(list-none — 단추 줄 · 그냥 줄 모두)', () => {
    const rows = [{ kind: 'down', name: '내원', text: '내원 120건 · 평소보다 25% 적어요', range: '11/30~12/4' }]
    const Part = CUSTOM.c72!
    const jump = render(<Part data={{ rows }} fallback={FALLBACK} ctx={CTX} mode="stats" readOnly={false} onJump={() => {}} />)
    expect(jump.container.querySelector('ul')!.className.split(/\s+/)).toContain('list-none')
    cleanup()
    draw('c72', { rows })
    expect(document.querySelector('ul')!.className.split(/\s+/)).toContain('list-none')
  })

  it('AC-10027.5: onJump가 없으면 줄은 단추가 아니다(지금 그대로)', () => {
    draw('c72', { rows: [{ kind: 'down', name: '내원', text: '내원 120건 · 평소보다 25% 적어요', range: '11/30~12/4' }] })
    expect(screen.queryByRole('button')).toBeNull()
  })
})

const PACE = {
  mode: 'pace',
  month: '2026-11',
  early: false,
  elapsed: 17 / 30,
  lines: [
    { key: 'visits', soFar: 480, goal: 600, forecast: 820, donePct: 80, forecastPct: 136 },
    { key: 'newPatients', soFar: 30, goal: 80, forecast: 50, donePct: 37, forecastPct: 62 },
    { key: 'revenue', soFar: null, goal: 40_000_000, forecast: null, donePct: null, forecastPct: null },
  ],
  editable: true,
}

describe('AC-10009.4 85 목표·월말 예상', () => {
  it('AC-10010.1·AC-10034.1: 목표가 있는 지표마다 지금까지 / 목표 · 목표의 몇 %와 월말 예상 · 모자라요 / 넘길 것 같아요', () => {
    draw('c85', PACE)
    const visits = screen.getByRole('group', { name: '내원' })
    expect(visits.textContent).toContain('480건 / 목표 600건 · 목표의 80%')
    expect(visits.textContent).toContain('이 속도면 월말 820건 · 목표의 136% 넘길 것 같아요')
    const fresh = screen.getByRole('group', { name: '신환' })
    expect(fresh.textContent).toContain('30명 / 목표 80명 · 목표의 37%')
    expect(within(fresh).getByText('30명 모자라요').className).toContain('text-negative')
  })

  it('AC-10009.4: 자료가 없는 지표는 빨간 모자라요를 그리지 않는다', () => {
    draw('c85', PACE)
    const revenue = screen.getByRole('group', { name: '매출' })
    expect(revenue.textContent).toContain('목표 4,000만 원')
    expect(revenue.textContent).not.toContain('모자라요')
    expect(revenue.querySelector('.text-negative')).toBeNull()
  })

  it('AC-10009.4: 7일까지는 월말 예상 줄이 없고, "월말 예상은 {M}/8부터"는 카드 비교 한 줄(모델 compare) 하나뿐이라 부품 본문에 다시 쓰지 않는다', () => {
    draw('c85', { ...PACE, month: '2026-12', early: true, lines: PACE.lines.map((line) => ({ ...line, forecast: null, forecastPct: null })) })
    expect(screen.queryByText(/월말 예상은/)).toBeNull()
    expect(screen.getByRole('group', { name: '내원' })).toBeTruthy()
    expect(screen.queryByText(/이 속도면/)).toBeNull()
    expect(screen.queryByText(/모자라요/)).toBeNull()
  })

  it('AC-10009.4·AC-10034.1: 다 끝난 달은 실적 / 목표 · 목표의 몇 %만 있고 월말 예상 · 목표 적기는 없다', () => {
    draw('c85', { ...PACE, mode: 'done', editable: false, lines: PACE.lines.map((line) => ({ ...line, forecast: null, forecastPct: null })) })
    expect(screen.getByRole('group', { name: '내원' }).textContent).toContain('480건 / 목표 600건 · 목표의 80%')
    expect(screen.queryByText(/이 속도면/)).toBeNull()
    expect(screen.queryByRole('button')).toBeNull()
  })

  it('AC-10010.1·AC-10034.1: [목표 고치기] → 세 칸을 고쳐 [저장]하면 saveGoal(그 달)로 저장하고 새 목표로 다시 그린다', async () => {
    draw('c85', PACE)
    fireEvent.click(screen.getByRole('button', { name: '목표 고치기' }))
    expect((screen.getByLabelText('내원 (건)') as HTMLInputElement).value).toBe('600')
    expect((screen.getByLabelText('매출 (만 원)') as HTMLInputElement).value).toBe('4000')
    fireEvent.change(screen.getByLabelText('내원 (건)'), { target: { value: '1,000' } })
    fireEvent.change(screen.getByLabelText('신환 (명)'), { target: { value: '' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '저장' }))
    })
    expect(saved).toEqual([[{ fake: true }, '2026-11', { visits: 1000, newPatients: null, revenue: 40_000_000 }]])
    expect(screen.getByRole('group', { name: '내원' }).textContent).toContain('480건 / 목표 1,000건 · 목표의 48%')
    expect(screen.getByRole('group', { name: '내원' }).textContent).toContain('목표의 82%')
    expect(screen.queryByRole('group', { name: '신환' })).toBeNull()
    expect(screen.queryByRole('button', { name: '저장' })).toBeNull()
  })

  it('AC-10010.1·AC-10034.1: 틀린 값은 칸 아래 안내를 보이고 저장하지 않으며, 저장이 실패하면 오류 카드를 보인다', async () => {
    saveFails = true
    draw('c85', PACE)
    fireEvent.click(screen.getByRole('button', { name: '목표 고치기' }))
    fireEvent.change(screen.getByLabelText('내원 (건)'), { target: { value: '12.5' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '저장' }))
    })
    expect(saved).toEqual([])
    expect(screen.getByText('0~1,000,000 사이 숫자로, 소수점 없이 적어 주세요')).toBeTruthy()
    fireEvent.change(screen.getByLabelText('내원 (건)'), { target: { value: '700' } })
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '저장' }))
    })
    expect(saved).toHaveLength(1)
    expect(screen.getByRole('alert').textContent).toContain('E-STATS-GOAL-SAVE-FAILED')
  })

  it('AC-10010.1·AC-10034.1: 목표가 하나도 없으면 안내 글과 [목표 적기], 읽기만(관리자 보는 중 · 미리 보기)이면 단추가 없다', () => {
    const none = { ...PACE, lines: PACE.lines.map((line) => ({ ...line, goal: null, donePct: null, forecastPct: null })) }
    draw('c85', none)
    expect(screen.getByText('이번 달 목표를 적어 두면 얼마나 채웠는지 보여 줘요')).toBeTruthy()
    expect(screen.getByRole('button', { name: '목표 적기' })).toBeTruthy()
    cleanup()
    draw('c85', PACE, true)
    expect(screen.queryByRole('button')).toBeNull()
  })
})

describe('AC-10010.5 101 자료 점검', () => {
  it('AC-10010.5·AC-10034.1: 진료한 날마다 점 하나, 빠진 날은 노란 점과 날짜 · 무엇이 빠졌는지', () => {
    draw('c101', {
      days: [
        { day: '11/20', has: 'both' },
        { day: '11/21', has: 'revenue' },
        { day: '11/22', has: 'both' },
        { day: '11/24', has: 'visits' },
      ],
    })
    const dots = screen.getAllByRole('img')
    expect(dots).toHaveLength(4)
    expect(dots[0]!.getAttribute('aria-label')).toBe('11/20 다 있음')
    expect(dots[1]!.getAttribute('aria-label')).toBe('11/21 내원 숫자 빠짐')
    expect(dots[1]!.className).toContain('bg-warning')
    expect(dots[3]!.getAttribute('aria-label')).toBe('11/24 매출 숫자 빠짐')
    expect(dots[0]!.className).not.toContain('bg-warning')
  })
})

describe('AC-10004.7 부품은 모르는 모양을 받아도 깨지지 않는다', () => {
  it('AC-10004.7: data가 비었거나 틀리면 아무것도 그리지 않는다(NaN · undefined 글 없음)', () => {
    for (const key of ['c72', 'c85', 'c101']) {
      for (const data of [null, undefined, {}, { rows: 'x' }, { lines: [{}] }, { days: [{}] }]) {
        const { container } = draw(key, data)
        expect(container.textContent ?? '').not.toMatch(/NaN|undefined|Infinity/)
        cleanup()
      }
    }
  })
})
