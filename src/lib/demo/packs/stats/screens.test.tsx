// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { AiReportScreen } from '@/components/ai-report/AiReportScreen'
import { LiveDashboard } from '@/components/dashboard/summary/LiveDashboard'
import { BOARD_TABS } from '@/components/stats/board/registry'
import { StatsScreen } from '@/components/stats/StatsScreen'
import { addDays } from '@/lib/analytics/dates'
import { loadGoal } from '@/lib/storage/goals'
import { readDays } from '@/lib/storage/stats'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { openDemoPage, TEST_TODAY } from '../../helper/kit.test.data'
import type { DemoWorld } from '../../types'
import { sumVisits, visitsIn } from '../../world'
import { settingRows } from '../money/sunapTables'
import { pack } from './index'
import { thinWorld } from './thin.test.data'

// Next 링크가 쓰는 '한가할 때 부르기'. 시험 도구의 같은 창 Worker가 파일을 부르는 동안 self를 잠깐 바꿔, 없으면 그때 그려진 링크가 던진다
vi.hoisted(() => Object.assign(globalThis, { requestIdleCallback: (run: () => void) => setTimeout(run), cancelIdleCallback: clearTimeout }))

// 진짜 화면 부품을 체험 통로 위에 띄운다(AC-14005.1 · AC-14007.1). 다른 묶음의 표(병원 정보 · 공지 · 재고 …)는 빈 표로 답한다

const TODAY = TEST_TODAY
const YESTERDAY = addDays(TODAY, -1)
const WAIT = { timeout: 90_000, interval: 100 }
/** 앞뒤 글까지 잡아 어느 칸인지 실패 글에 보이게 한다 */
const BROKEN = /.{0,60}(불러오지 못했|읽지 못했|찾지 못했|저장하지 못했|오류 번호|문제가 생겼|E-[A-Z]+-[A-Z-]+).{0,60}/

let w: DemoWorld
const page = () => document.body.textContent ?? ''
/** 대시보드의 고시 · 공지 칸은 다른 묶음의 표를 읽는다 → 그 표 없이 여는 이 시험에서는 그 글만 빼고 본다 */
const NOTICES = '고시·공지를 불러오지 못했어요'
/** 보고 탭의 지난달 보고서는 진짜 화면도 늘 이 글이다: 목표는 오늘이 든 달 것만 읽는다(useStatsGoals · board/collect/summary.ts goalOf) */
const PAST_GOAL = '11월목표를 읽지 못했어요'
/** 읽는 동안 잠깐 못 읽음으로 그리는 칸이 있어 가라앉을 때까지 본다. except 말고 남아 있으면 떨어진다 */
const sound = (except = '') => waitFor(() => expect(BROKEN.exec(page().replace(except, ''))?.[0] ?? null).toBeNull(), { ...WAIT, timeout: 30_000 })

beforeAll(async () => {
  w = thinWorld(TODAY)
  // 통계는 수납일지 설정(Block · 물리치료 묶음)으로 날 줄의 수납 칸을 센다 → 그 설정 줄도 진짜 것을 함께 연다
  await openDemoPage({ world: w, packs: [pack, { tables: () => ({ sunap_settings: settingRows() }) }] })
  vi.stubGlobal('ResizeObserver', class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} disconnect() {} takeRecords() { return [] } })
  Element.prototype.scrollIntoView = () => {}
  window.scrollTo = () => {}
})
afterEach(cleanup)

describe('통계 · 대시보드 · AI 리포트 화면(specs/demo TASK-5)', { timeout: 240_000 }, () => {
  it('AC-14005.1 대시보드가 체험 비트를 읽어 오늘 숫자를 보이고, 그 날 줄이 저장된다', async () => {
    render(<LiveDashboard today={TODAY} isAdmin={Promise.resolve(false)} />)
    await waitFor(() => expect(page()).toContain('체험판 예시'), WAIT)
    await waitFor(async () => {
      const { data } = await supabaseBrowser().from('dash_days').select('day, totals:payload->totals').eq('day', TODAY)
      expect(data).toHaveLength(1)
    }, WAIT)
    const today = sumVisits(visitsIn(w, TODAY, TODAY))
    const { data } = await supabaseBrowser().from('dash_days').select('totals:payload->totals').eq('day', TODAY)
    expect(data![0]!.totals).toMatchObject({ patients: today.visits, newPatients: today.new })
    expect((await readDays({ from: TODAY, to: TODAY })).rows[0]!.totals).toMatchObject({ patients: today.visits, newPatients: today.new })
    await sound(NOTICES)
    expect(page()).toContain(`${today.visits}`)
  })

  it('AC-14005.1 통계 일곱 탭과 보고 탭이 오류 · 빈 안내 없이 열리고, 목표를 고치면 남는다', async () => {
    render(<StatsScreen hospitalName="체험정형외과의원" today={TODAY} />)
    const tabs = await screen.findByRole('tablist', { name: '통계 탭' })
    const all = sumVisits(visitsIn(w, addDays(YESTERDAY, -29), YESTERDAY))
    await waitFor(() => expect(page()).toContain(all.visits.toLocaleString('ko-KR')), WAIT)
    for (const { name } of [...BOARD_TABS, { name: '보고' }]) {
      fireEvent.click(within(tabs).getByRole('tab', { name: new RegExp(`^${name}`) }))
      await waitFor(() => expect(within(tabs).getByRole('tab', { name: new RegExp(`^${name}`) }).getAttribute('aria-selected')).toBe('true'), WAIT)
      await sound(name === '보고' ? PAST_GOAL : '')
      expect(page()).not.toContain('저장본이 없')
      expect(page()).not.toMatch(/NaN|undefined|1900년/)
    }

    fireEvent.click(within(tabs).getByRole('tab', { name: /^요약/ }))
    fireEvent.click((await screen.findAllByRole('button', { name: '목표 고치기' }, WAIT))[0]!)
    fireEvent.change(screen.getByLabelText('내원 (건)'), { target: { value: '777' } })
    fireEvent.click(screen.getByRole('button', { name: '저장' }))
    await waitFor(async () => expect((await loadGoal(supabaseBrowser(), '2026-12')).visits).toBe(777), WAIT)
    await waitFor(() => expect(screen.queryByLabelText('내원 (건)')).toBeNull(), WAIT)
    expect(page()).toContain('777건')
    await sound()
  })

  it('AC-14005.1 [이 기간 불러오기]를 누르면 진짜 Worker가 세고 저장까지 끝나며 숫자가 그대로다', async () => {
    // 읽은 첫 30일의 같은 처방 재방문(again)만은 진짜 통계에서도 읽은 범위에 따라 달라진다(stats.test.ts의 settled와 같은 까닭)
    const read = async () =>
      JSON.stringify((await readDays({ from: '2026-10-01', to: TODAY })).rows.map((row) => (row.day < '2026-10-31' ? { ...row, again: null } : row)))
    const before = await read()
    render(<StatsScreen hospitalName="체험정형외과의원" today={TODAY} />)
    // 같은 일을 하는 단추가 기간 줄과 불러오기 줄에 하나씩 있다
    fireEvent.click((await screen.findAllByRole('button', { name: '이 기간 불러오기' }, WAIT))[0]!)
    await waitFor(() => expect(page()).toContain('불러왔어요'), WAIT)
    await waitFor(() => expect(screen.getAllByRole('button', { name: '이 기간 불러오기' })[0]!.getAttribute('aria-disabled')).toBeNull(), WAIT)
    await sound()
    expect(await read()).toBe(before)
  })

  it('AC-14007.1 AI 리포트 화면이 예시 답을 보이고, 없는 달은 [AI 분석]으로 만들어 남는다', async () => {
    render(<AiReportScreen today={TODAY} />)
    await waitFor(() => expect(page()).toContain('체험판 예시'), WAIT)
    expect(page()).toContain('2026년 11월')
    for (let i = 0; i < 2; i += 1) fireEvent.click(screen.getByRole('button', { name: '이전 달' }))
    const make = (await screen.findAllByRole('button', { name: /AI 분석/ }, WAIT))[0]!
    expect(page()).not.toContain('체험판 예시')
    fireEvent.click(make)
    await waitFor(() => expect(page()).toContain('체험판 예시'), WAIT)
    await sound()
    cleanup()
    render(<AiReportScreen today={TODAY} />)
    await waitFor(() => expect(page()).toContain('체험판 예시'), WAIT)
    for (let i = 0; i < 2; i += 1) fireEvent.click(screen.getByRole('button', { name: '이전 달' }))
    await waitFor(() => expect(page()).toMatch(/2026년 9월[\s\S]*체험판 예시/), WAIT)
    await sound()
  })
})
