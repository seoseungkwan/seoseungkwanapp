// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaimVisitView } from '@/types/precheck'
import { ResultStep } from './ResultStep'

afterEach(() => {
  cleanup()
  localStorage.clear()
})

const VISIT: ClaimVisitView = {
  key: 'a',
  chart: '900001',
  date: '2026-10-12',
  name: '가상환자',
  findings: [],
  skippedNoHistory: 0,
  skippedNoDx: 0,
  checked: 1,
  memo: null,
  rx: [],
  dxNow: [],
  dx: { visitKey: 'a', missingDx: false, needsCheck: false, issues: [], recommendations: [] },
}

describe('규칙으로 거르기', () => {
  it("AC-15102.4: '상병:' 묶음은 번호 없이 제목과 건수만 보이고 규칙은 번호가 보인다", async () => {
    const groups = [
      { ruleId: 'IJ-05', title: '가상 규칙', visitKeys: ['a'] },
      { ruleId: '상병:xr-knee', title: '무릎 엑스레이에 맞는 상병이 없음', visitKeys: ['a'] },
    ]
    render(<ResultStep visits={[VISIT]} groups={groups} hasDx />)
    await userEvent.setup().click(screen.getByLabelText('규칙으로 거르기'))
    const options = screen.getAllByRole('checkbox')
    expect(options.map((option) => option.closest('label')?.textContent)).toEqual(['IJ-05 가상 규칙 (1건)', '무릎 엑스레이에 맞는 상병이 없음 (1건)'])
    expect(options[1]).toHaveProperty('value', '상병:xr-knee')
  })
})

const groups = ['A', 'B', 'C'].map((ruleId) => ({ ruleId, title: `규칙${ruleId}`, visitKeys: ['a'] }))
const visits: ClaimVisitView[] = [
  { ...VISIT, findings: groups.map(({ ruleId }) => ({
    visitKey: 'a', ruleId, grade: ruleId === 'A' ? '확인필요' : '알림', message: `경고${ruleId}`, detail: '', basis: [],
  })) },
  { ...VISIT, key: 'b', name: '다른환자', findings: [
    { visitKey: 'b', ruleId: 'A', grade: '확인필요', message: '다른 경고', detail: '', basis: [] },
  ] },
  { ...VISIT, key: 'c', name: '정상환자' },
]

it('선택한 규칙만 목록과 상세에 반영하고, 가린 경고는 경고 없음으로 바꾸지 않는다', async () => {
  const user = userEvent.setup()
  render(<ResultStep visits={visits} groups={groups} hasDx />)
  const pills = within(screen.getByRole('group', { name: '환자 거르기' }))
  const list = within(screen.getByRole('table', { name: '환자' }))
  await user.click(screen.getByLabelText('규칙으로 거르기'))
  await user.click(screen.getByRole('checkbox', { name: /규칙A/ }))
  expect(list.queryByText('다른환자')).toBeNull()
  expect(list.getByText('알림 2')).toBeTruthy()
  expect(screen.getByRole('heading', { name: '점검 경고 2개 · 1개 숨김' })).toBeTruthy()
  expect(screen.queryByText('경고A')).toBeNull()
  expect(screen.getByText('경고B')).toBeTruthy()
  expect(screen.getByText('경고C')).toBeTruthy()
  expect(pills.getByRole('button', { name: '확인 필요 0' })).toBeTruthy()
  expect(pills.getByRole('button', { name: '알림 1' })).toBeTruthy()
  await user.keyboard('{Escape}')
  expect(document.activeElement).toBe(screen.getByLabelText('규칙으로 거르기'))
  await user.click(pills.getByRole('button', { name: '경고 없음 1' }))
  expect(list.getByText('정상환자')).toBeTruthy()
  expect(list.queryByText('다른환자')).toBeNull()
  expect(visits[0].findings).toHaveLength(3)
})

it('규칙 검색은 선택을 유지한다. 전체 해제 후 골라 보고 바깥 클릭으로 닫고 전체 복원한다', async () => {
  const user = userEvent.setup()
  render(<ResultStep visits={visits} groups={groups} hasDx />)
  const trigger = screen.getByLabelText('규칙으로 거르기')
  await user.click(trigger)
  await user.click(screen.getByRole('button', { name: '전체 해제' }))
  expect(screen.queryByText('경고A')).toBeNull()
  await user.type(screen.getByLabelText('규칙 검색'), '규칙b')
  expect(screen.getAllByRole('checkbox')).toHaveLength(1)
  await user.click(screen.getByRole('checkbox', { name: /규칙B/ }))
  await user.click(screen.getByLabelText('환자 찾기'))
  expect(trigger.getAttribute('aria-expanded')).toBe('false')
  expect(screen.getByText('경고B')).toBeTruthy()
  expect(screen.queryByText('경고C')).toBeNull()
  await user.click(screen.getByRole('button', { name: '모든 규칙 보기' }))
  expect(screen.getByText('경고A')).toBeTruthy()
  expect(screen.getByText('경고C')).toBeTruthy()
})

it('규칙을 숨겨도 추천 상병은 확인할 수 있고 숨긴 경고 수가 보인다', async () => {
  const user = userEvent.setup()
  const dxVisit = { ...visits[1], dx: { ...visits[1].dx, needsCheck: true, missingDx: true } }
  render(<ResultStep visits={[dxVisit]} groups={groups} hasDx />)
  await user.click(screen.getByLabelText('규칙으로 거르기'))
  await user.click(screen.getByRole('checkbox', { name: /규칙A/ }))
  await user.click(screen.getByRole('button', { name: '추천 상병 확인 1' }))
  expect(screen.getByText('이 진료에 상병이 없어요.')).toBeTruthy()
  expect(screen.getByRole('heading', { name: '점검 경고 0개 · 1개 숨김' })).toBeTruthy()
  expect(screen.queryByText('걸린 규칙이 없어요.')).toBeNull()
})

describe('끈 규칙 기억하기', () => {
  const picker = () => screen.getByLabelText('규칙으로 거르기')
  const hide = async (user: ReturnType<typeof userEvent.setup>, name: RegExp) => {
    await user.click(picker())
    await user.click(screen.getByRole('checkbox', { name }))
    await user.keyboard('{Escape}')
  }

  it('끈 규칙은 화면을 다시 열어도 꺼져 있고, 그때 처음 나온 규칙은 보인다', async () => {
    const user = userEvent.setup()
    const first = render(<ResultStep visits={visits} groups={groups} hasDx />)
    await hide(user, /규칙A/)
    first.unmount()

    const fresh = { ruleId: 'D', title: '규칙D', visitKeys: ['a'] }
    const next = { ...visits[0], findings: [...visits[0].findings, { visitKey: 'a', ruleId: 'D', grade: '알림' as const, message: '경고D', detail: '', basis: [] }] }
    render(<ResultStep visits={[next, visits[1]]} groups={[...groups, fresh]} hasDx />)
    expect(screen.queryByText('경고A')).toBeNull()
    expect(screen.getByText('경고D')).toBeTruthy()
    expect(screen.queryByText('다른환자')).toBeNull()
    expect(picker().textContent).toContain('1개 숨김')
  })

  it('끈 규칙이 이번 결과에 없어도 잊지 않는다', async () => {
    const user = userEvent.setup()
    const first = render(<ResultStep visits={visits} groups={groups} hasDx />)
    await hide(user, /규칙A/)
    first.unmount()
    const second = render(<ResultStep visits={visits} groups={groups.slice(1)} hasDx />)
    expect(picker().textContent).toContain('모든 규칙')
    await hide(user, /규칙B/)
    second.unmount()
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    expect(picker().textContent).toContain('2개 숨김')
  })

  it('[모든 규칙 보기]를 누르면 끈 것을 모두 잊는다', async () => {
    const user = userEvent.setup()
    const first = render(<ResultStep visits={visits} groups={groups} hasDx />)
    await hide(user, /규칙A/)
    await user.click(screen.getByRole('button', { name: '모든 규칙 보기' }))
    first.unmount()
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    expect(screen.getByText('경고A')).toBeTruthy()
  })

  it('[이것만]은 잠깐 보기라 기억하지 않고, [원래대로]를 누르면 끈 규칙만 꺼진 채로 돌아온다', async () => {
    const user = userEvent.setup()
    const first = render(<ResultStep visits={visits} groups={groups} hasDx />)
    await hide(user, /규칙A/)
    await user.click(picker())
    await user.click(screen.getByRole('button', { name: /규칙B 이것만 보기/ }))
    expect(screen.queryByText('경고C')).toBeNull()
    await user.click(picker())
    await user.click(screen.getByRole('button', { name: '전체 선택' }))
    await user.keyboard('{Escape}')
    expect(screen.getByText('경고A')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '원래대로' }))
    expect(screen.getByText('경고C')).toBeTruthy()
    expect(screen.queryByText('경고A')).toBeNull()
    await user.click(picker())
    await user.click(screen.getByRole('button', { name: /규칙B 이것만 보기/ }))
    first.unmount()
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    expect(screen.getByText('경고C')).toBeTruthy()
    expect(screen.queryByText('경고A')).toBeNull()
  })

  it('저장된 글이 깨졌거나 저장소가 막혀도 모든 규칙을 보이고 화면은 그대로 쓴다', async () => {
    localStorage.setItem('ssk-claim-rule-hide', '{깨짐')
    const broken = render(<ResultStep visits={visits} groups={groups} hasDx />)
    expect(screen.getByText('경고A')).toBeTruthy()
    broken.unmount()
    const real = Object.getOwnPropertyDescriptor(globalThis, 'localStorage')!
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, get: () => { throw new Error('막힘') } })
    try {
      const user = userEvent.setup()
      render(<ResultStep visits={visits} groups={groups} hasDx />)
      await hide(user, /규칙A/)
      expect(screen.queryByText('경고A')).toBeNull()
    } finally {
      Object.defineProperty(globalThis, 'localStorage', real)
    }
  })
})

describe('추천 상병만 있는 환자', () => {
  const dxOnly: ClaimVisitView = { ...VISIT, key: 'd', name: '상병환자', dx: { ...VISIT.dx, visitKey: 'd', needsCheck: true, missingDx: true } }

  it('다른 규칙을 꺼도 [경고 있는 환자]에 그대로 남는다', async () => {
    const user = userEvent.setup()
    render(<ResultStep visits={[...visits, dxOnly]} groups={groups} hasDx />)
    const list = within(screen.getByRole('table', { name: '환자' }))
    await user.click(screen.getByLabelText('규칙으로 거르기'))
    await user.click(screen.getByRole('checkbox', { name: /규칙A/ }))
    expect(list.getByText('상병환자')).toBeTruthy()
    expect(list.queryByText('다른환자')).toBeNull()
  })

  it("보고 싶지 않으면 목록의 '추천 상병 확인'을 끈다. [추천 상병 확인] 단추에서는 계속 볼 수 있다", async () => {
    const user = userEvent.setup()
    render(<ResultStep visits={[...visits, dxOnly]} groups={groups} hasDx />)
    const list = within(screen.getByRole('table', { name: '환자' }))
    await user.click(screen.getByLabelText('규칙으로 거르기'))
    await user.click(screen.getByRole('checkbox', { name: '추천 상병 확인 (1건)' }))
    expect(list.queryByText('상병환자')).toBeNull()
    expect(list.getByText('가상환자')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '추천 상병 확인 1' }))
    expect(list.getByText('상병환자')).toBeTruthy()
  })
})
