// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { statsRange } from '@/components/stats/view'
import { DaysContext, useDaysContext, type DaysView } from './context'

// 날 줄 문맥(spec stats-restore design.md §0): StatsScreen이 통계 판을 감쌀 때만 보는 기간 날 줄 · 병원 이름 · 저장 차례 · 그래프 칸을 준다.
// 의원 비교 · 컨설팅 · MediAi · 보고 미리 보기 · 받는 HTML은 감싸지 않아 null이다. 날 숫자는 지어낸 값이다

afterEach(cleanup)

const VIEW: DaysView = {
  input: { days: [], covered: [], range: statsRange('2026-12-05', '30d') },
  hospitalName: '샘플정형외과의원',
  revision: 3,
  grain: 'week',
}

function Probe() {
  const days = useDaysContext()
  return <p>{days === null ? '문맥 없음' : `${days.hospitalName} · ${days.revision} · ${days.grain} · ${days.input.range.name}`}</p>
}

describe('AC-17702.8 날 줄 문맥', () => {
  it('AC-17702.8: 감싸지 않으면(의원 비교 · 컨설팅 · MediAi · 받는 HTML) null이다', () => {
    render(<Probe />)
    expect(screen.getByText('문맥 없음')).toBeTruthy()
  })

  it('AC-17702.8: 보고 미리 보기처럼 null로 감싸도 null이다', () => {
    render(
      <DaysContext.Provider value={VIEW}>
        <DaysContext.Provider value={null}>
          <Probe />
        </DaysContext.Provider>
      </DaysContext.Provider>,
    )
    expect(screen.getByText('문맥 없음')).toBeTruthy()
  })

  it('AC-17702.3: 감싸면 날 줄 · 병원 이름 · 저장 차례 · 그래프 칸을 그대로 준다', () => {
    render(
      <DaysContext.Provider value={VIEW}>
        <Probe />
      </DaysContext.Provider>,
    )
    expect(screen.getByText('샘플정형외과의원 · 3 · week · 최근 30일')).toBeTruthy()
  })
})
