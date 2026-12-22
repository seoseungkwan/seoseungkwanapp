// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { ds } from '@/components/ui/classes'
import { DEFAULT_TEMPLATES } from '@/lib/kakao/template'
import type { RecallRow } from '@/types/patients'
import type { KakaoSetup } from './KakaoPanel'
import { Segment } from './PlanSegment'
import { RecallKakao } from './RecallKakao'

vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: vi.fn() }))

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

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
  templates: [...DEFAULT_TEMPLATES],
  clinic: { name: '가나정형외과의원', tel: null },
}

const recallRow = (chart: string, due: string): RecallRow => ({
  key: `r|cartilage|${chart}|${due}`,
  ruleId: 'cartilage',
  label: '연골주사',
  months: 6,
  chart,
  name: `시험${chart}`,
  phone: `010-0000-${chart}`,
  last: '2026-06-14',
  due,
  status: '',
  evidence: '',
  contacted: false,
})

function drawSegment() {
  const options = [['today', '오늘'], ['week', '이번 주'], ['month', '이번 달']] as const
  render(<Segment label="기간" options={options} value="today" onPick={vi.fn()} />)
  return screen.getByRole('group', { name: '기간' })
}

function drawKakaoGrid() {
  vi.useFakeTimers({ toFake: ['Date', 'setInterval', 'clearInterval'] })
  vi.setSystemTime(new Date('2026-12-14T14:20:00+09:00'))
  // 지난 예정일과 앞으로 올 예정일을 하나씩 골라 두 미리 보기를 모두 그린다.
  const rows = [recallRow('3301', '2026-12-13'), recallRow('3302', '2026-12-15')]
  render(<RecallKakao rows={rows} kakao={KAKAO} />)
  return screen.getByRole('region', { name: '카톡 보내기' }).querySelector<HTMLElement>(':scope > .grid')!
}

const desktopClasses = (el: HTMLElement) => Array.from(el.classList).filter((c) => !c.startsWith('max-md:')).join(' ')

describe('환자 탭의 폰 화면 맞춤', () => {
  it('AC-18704.1: 고르기 단추 묶음은 기존 모양을 유지하고 폰에서 묶음 안에서만 옆으로 밀린다', () => {
    const track = drawSegment()
    expect(Array.from(track.classList)).toEqual(expect.arrayContaining([...ds.seg.track.split(' '), 'max-md:max-w-full', 'max-md:overflow-x-auto']))
  })

  it('AC-18704.2: 카톡 보내기 설정과 미리 보기 두 칸은 폰에서 한 열로 쌓인다', () => {
    const grid = drawKakaoGrid()
    expect(grid.children).toHaveLength(3)
    expect(Array.from(grid.classList)).toEqual(expect.arrayContaining(['grid-cols-[minmax(0,1fr)_300px_300px]', 'max-md:grid-cols-1']))
  })

  it('AC-18704.3: 768px 이상에서 고르기 단추 묶음과 카톡 세 칸 격자의 클래스가 그대로다', () => {
    expect(desktopClasses(drawSegment())).toBe(ds.seg.track)
    expect(desktopClasses(drawKakaoGrid())).toBe('mt-3 grid grid-cols-[minmax(0,1fr)_300px_300px] items-start gap-6')
  })
})
