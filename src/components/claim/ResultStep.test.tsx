// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState, type ComponentProps } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaimVisitView } from '@/types/precheck'
import { ResultStep as Screen } from './ResultStep'

/** 의원 설정에 저장된 안 보는 규칙(화면을 다시 열어도 남는다) */
let saved: readonly string[] = []
let failed = false
afterEach(() => {
  cleanup()
  saved = []
  failed = false
})

function ResultStep(props: Omit<ComponentProps<typeof Screen>, 'hide'>) {
  const [hidden, setHidden] = useState(saved)
  const change = (apply: (now: readonly string[]) => readonly string[]) => {
    saved = apply(saved)
    setHidden(saved)
  }
  return <Screen {...props} hide={{ hidden, ready: true, failed, change }} />
}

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
  expect(screen.getByRole('heading', { name: '점검 경고 2개 · 안 보는 경고 1개' })).toBeTruthy()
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
  await user.click(screen.getByRole('button', { name: '모두 다시 보기' }))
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
  expect(screen.getByRole('heading', { name: '점검 경고 0개 · 안 보는 경고 1개' })).toBeTruthy()
  expect(screen.queryByText('걸린 규칙이 없어요.')).toBeNull()
})

describe('안 보는 규칙', () => {
  it('AC-15301.2: 규칙 목록에서 하나를 누르면 그 하나만 보낸다(다른 컴퓨터가 그사이 켜고 끈 것은 그대로다)', async () => {
    const user = userEvent.setup()
    const change = vi.fn<(apply: (now: readonly string[]) => readonly string[]) => void>()
    const { rerender } = render(<Screen visits={visits} groups={groups} hasDx hide={{ hidden: [], ready: true, failed: false, change }} />)
    await user.click(screen.getByLabelText('규칙으로 거르기'))
    await user.click(screen.getByRole('checkbox', { name: /규칙A/ }))
    expect(change.mock.calls[0][0](['B'])).toEqual(['B', 'A']) // 다른 컴퓨터가 B를 껐다
    rerender(<Screen visits={visits} groups={groups} hasDx hide={{ hidden: ['B'], ready: true, failed: false, change }} />)
    await user.click(screen.getByRole('checkbox', { name: /규칙A/ }))
    expect(change.mock.calls[1][0]([])).toEqual(['A']) // 다른 컴퓨터가 B를 다시 켰다
    await user.click(screen.getByRole('checkbox', { name: /규칙B/ }))
    expect(change.mock.calls[2][0](['B', 'C'])).toEqual(['C'])
  })

  type User = ReturnType<typeof userEvent.setup>
  const picker = () => screen.getByLabelText('규칙으로 거르기')
  const list = () => within(screen.getByRole('table', { name: '환자' }))
  const band = () => within(screen.getByRole('region', { name: '안 보는 규칙' }))
  const hide = async (user: User, name: RegExp) => {
    await user.click(picker())
    await user.click(screen.getByRole('checkbox', { name }))
    await user.keyboard('{Escape}')
  }
  const only = async (user: User, name: RegExp) => {
    await user.click(picker())
    await user.click(screen.getByRole('button', { name }))
  }
  const D = { ruleId: 'D', title: '규칙D', visitKeys: ['a'] }
  const withD = { ...visits[0], findings: [...visits[0].findings, { visitKey: 'a', ruleId: 'D', grade: '알림' as const, message: '경고D', detail: '', basis: [] }] }

  it('AC-15302.1 · AC-15302.3: 경고 줄의 [이 규칙 안 보기]를 누르면 그 규칙이 목록 · 자세히 · 단추 수에서 빠지고 제목에 안 보는 경고 수가 나온다', async () => {
    const user = userEvent.setup()
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    await user.click(screen.getByRole('button', { name: '규칙A 안 보기' }))
    expect(saved).toEqual(['A'])
    expect(screen.queryByText('경고A')).toBeNull()
    expect(screen.getByText('경고B')).toBeTruthy()
    expect(list().queryByText('다른환자')).toBeNull()
    expect(screen.getByRole('button', { name: '확인 필요 0' })).toBeTruthy()
    expect(screen.getByRole('heading', { name: '점검 경고 2개 · 안 보는 경고 1개' })).toBeTruthy()
  })

  it('AC-15302.2: 띠에 끈 규칙의 제목 · 건수가 보이고 하나씩 · 모두 다시 켠다. 이번 결과에 없는 번호는 띠에 없고 지워지지 않는다', async () => {
    saved = ['A', 'B', 'Z']
    const user = userEvent.setup()
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    expect(band().getByText('안 보는 규칙 2개')).toBeTruthy()
    expect(band().getAllByRole('listitem').map((item) => item.textContent)).toEqual(['규칙A 1건 다시 보기', '규칙B 1건 다시 보기'])
    await user.click(band().getByRole('button', { name: '규칙A 다시 보기' }))
    expect(saved).toEqual(['B', 'Z'])
    expect(screen.getByText('경고A')).toBeTruthy()
    await user.click(band().getByRole('button', { name: '모두 다시 보기' }))
    expect(saved).toEqual(['Z'])
    expect(screen.queryByRole('region', { name: '안 보는 규칙' })).toBeNull()
  })

  it('AC-15301.3: 끈 규칙은 다시 열어도 꺼져 있고, 그때 처음 나온 규칙은 보인다', async () => {
    const user = userEvent.setup()
    const first = render(<ResultStep visits={visits} groups={groups} hasDx />)
    await hide(user, /규칙A/)
    first.unmount()
    render(<ResultStep visits={[withD, visits[1]]} groups={[...groups, D]} hasDx />)
    expect(screen.queryByText('경고A')).toBeNull()
    expect(screen.getByText('경고D')).toBeTruthy()
    expect(picker().textContent).toContain('1개 숨김')
  })

  it('AC-15301.3: 끈 규칙이 이번 결과에 없어도 잊지 않는다', async () => {
    const user = userEvent.setup()
    saved = ['A']
    render(<ResultStep visits={visits} groups={groups.slice(1)} hasDx />)
    expect(picker().textContent).toContain('모든 규칙')
    await hide(user, /규칙B/)
    expect([...saved].sort()).toEqual(['A', 'B'])
  })

  it('AC-15301.4: 저장하지 못했으면 이 화면에서만 꺼졌다고 알린다', () => {
    saved = ['A']
    failed = true
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    expect(screen.getByRole('alert').textContent).toBe('저장하지 못했어요. 이 화면에서만 바뀌었어요.')
  })

  it('AC-15302.4: 잠깐 보는 중에는 켜고 끄기 · [전체 선택] · [전체 해제]가 저장한 목록을 바꾸지 않고 [원래대로]로 돌아온다', async () => {
    const user = userEvent.setup()
    saved = ['A']
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    await only(user, /규칙B 이것만 보기/)
    expect(screen.queryByText('경고C')).toBeNull()
    expect(screen.queryByRole('region', { name: '안 보는 규칙' })).toBeNull()
    await hide(user, /규칙C/)
    expect(screen.getByText('경고C')).toBeTruthy()
    await only(user, /전체 해제/)
    expect(screen.getByText('표시할 규칙을 선택해 주세요.')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '전체 선택' }))
    await user.keyboard('{Escape}')
    expect(screen.getByText('경고A')).toBeTruthy()
    expect(saved).toEqual(['A'])
    await user.click(screen.getByRole('button', { name: '원래대로' }))
    expect(screen.getByText('경고C')).toBeTruthy()
    expect(screen.queryByText('경고A')).toBeNull()
  })

  it('AC-15302.4: 잠깐 보던 규칙이 다시 점검으로 사라지면 잠깐 보기가 아주 풀린다(그 규칙이 다시 나와도 되살아나지 않는다)', async () => {
    const user = userEvent.setup()
    const view = render(<ResultStep visits={visits} groups={groups} hasDx />)
    await only(user, /규칙B 이것만 보기/)
    const without = visits.map((visit) => ({ ...visit, findings: visit.findings.filter(({ ruleId }) => ruleId !== 'B') }))
    view.rerender(<ResultStep visits={without} groups={groups.filter(({ ruleId }) => ruleId !== 'B')} hasDx />)
    expect(picker().textContent).toContain('모든 규칙')
    view.rerender(<ResultStep visits={visits} groups={groups} hasDx />)
    expect(picker().textContent).toContain('모든 규칙')
    expect(screen.getByText('경고A')).toBeTruthy()
  })

  it('AC-15302.4: 잠깐 보는 중 [전체 선택]이면 새로 나온 규칙도 보인다', async () => {
    const user = userEvent.setup()
    const view = render(<ResultStep visits={visits} groups={groups} hasDx />)
    await only(user, /규칙B 이것만 보기/)
    await only(user, /전체 선택/)
    view.rerender(<ResultStep visits={[withD, visits[1]]} groups={[...groups, D]} hasDx />)
    expect(screen.getByText('경고D')).toBeTruthy()
  })

  it('AC-15302.1: 잠깐 보던 규칙을 [이 규칙 안 보기]로 끄면 저장하고 잠깐 보기를 푼다', async () => {
    const user = userEvent.setup()
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    await only(user, /규칙B 이것만 보기/)
    await user.click(screen.getByRole('button', { name: '규칙B 안 보기' }))
    expect(saved).toEqual(['B'])
    expect(screen.getByText('경고A')).toBeTruthy()
    expect(screen.queryByText('경고B')).toBeNull()
  })

  it('AC-15302.5: 안 보는 규칙 때문에 0명이면 가려진 환자 수를 알리고, 찾기로 0명이면 그대로다', async () => {
    const user = userEvent.setup()
    saved = ['A']
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    await user.click(screen.getByRole('button', { name: '확인 필요 0' }))
    expect(screen.getByText('안 보는 규칙에 가려진 환자가 2명 있어요.')).toBeTruthy()
    await user.type(screen.getByLabelText('환자 찾기'), '없는이름')
    expect(screen.getByText('조건에 맞는 환자가 없어요.')).toBeTruthy()
  })
})

describe('추천 상병만 있는 환자', () => {
  const dxOnly: ClaimVisitView = { ...VISIT, key: 'd', name: '상병환자', dx: { ...VISIT.dx, visitKey: 'd', needsCheck: true, missingDx: true } }

  it('AC-15302.6: 다른 규칙을 꺼도 [경고 있는 환자]에 그대로 남는다', async () => {
    const user = userEvent.setup()
    render(<ResultStep visits={[...visits, dxOnly]} groups={groups} hasDx />)
    const list = within(screen.getByRole('table', { name: '환자' }))
    await user.click(screen.getByLabelText('규칙으로 거르기'))
    await user.click(screen.getByRole('checkbox', { name: /규칙A/ }))
    expect(list.getByText('상병환자')).toBeTruthy()
    expect(list.queryByText('다른환자')).toBeNull()
  })

  it("AC-15302.6: 보고 싶지 않으면 목록의 '추천 상병 확인'을 끈다. [추천 상병 확인] 단추에서는 계속 볼 수 있다", async () => {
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

describe('키보드로 환자 옮기기', () => {
  // 경고가 있는 가상 환자 n명(목록은 처음에 8명만 보인다)
  const people = (n: number): ClaimVisitView[] =>
    Array.from({ length: n }, (_, i) => ({
      ...VISIT,
      key: `k${i}`,
      chart: `90010${i}`,
      name: `가상${i}`,
      findings: [{ visitKey: `k${i}`, ruleId: 'A', grade: '확인필요' as const, message: `경고${i}`, detail: '', basis: [] }],
    }))
  const rules = [{ ruleId: 'A', title: '규칙A', visitKeys: [] }]
  const press = (key: string, init: object = {}, target: Element = document.body) => fireEvent.keyDown(target, { key, ...init })
  const picked = () => within(screen.getByRole('table', { name: '환자' })).getAllByRole('button', { pressed: true }).map((button) => button.textContent)

  it('AC-15305.1: ↓ · ↑로 다음 · 앞 환자를 고르고 자세히도 바뀐다. 맨 위 · 맨 아래에서는 그대로다', () => {
    render(<ResultStep visits={people(3)} groups={rules} hasDx />)
    expect(picked()).toEqual(['가상0'])
    press('ArrowUp') // 맨 위에서 ↑: 그대로
    expect(picked()).toEqual(['가상0'])
    expect(press('ArrowDown')).toBe(false) // 페이지가 내려가지 않게 막는다
    expect(picked()).toEqual(['가상1'])
    expect(screen.getByText('경고1')).toBeTruthy()
    press('ArrowDown')
    press('ArrowDown')
    expect(picked()).toEqual(['가상2'])
    press('ArrowUp')
    expect(picked()).toEqual(['가상1'])
    expect(screen.queryByText('경고2')).toBeNull()
  })

  it('AC-15305.2: 보이는 8명의 끝에서 ↓를 누르면 다음 8명을 더 보이고 그 환자로 가며, 고른 줄이 보이게 움직인다', () => {
    const scroll = vi.fn()
    const was = Element.prototype.scrollIntoView
    Element.prototype.scrollIntoView = scroll
    try {
      render(<ResultStep visits={people(10)} groups={rules} hasDx />)
      expect(screen.getByText('1–8 / 10명')).toBeTruthy()
      for (let i = 0; i < 8; i += 1) press('ArrowDown')
      expect(picked()).toEqual(['가상8'])
      expect(screen.getByText('1–10 / 10명')).toBeTruthy()
      expect(scroll).toHaveBeenLastCalledWith({ block: 'nearest' })
      expect(scroll.mock.contexts.at(-1)).toBe(screen.getByRole('button', { name: '가상8' }).closest('tr'))
    } finally {
      Element.prototype.scrollIntoView = was
    }
  })

  it('AC-15305.3: 글 칸 · 체크 상자에 초점, Ctrl · Alt · ⌘, 한글 조합 중에는 환자를 옮기지 않는다', async () => {
    render(<ResultStep visits={people(3)} groups={rules} hasDx />)
    const search = screen.getByLabelText('환자 찾기')
    expect(press('ArrowDown', {}, search)).toBe(true)
    press('ArrowDown', { ctrlKey: true })
    press('ArrowDown', { altKey: true })
    press('ArrowDown', { metaKey: true })
    press('ArrowDown', { isComposing: true })
    await userEvent.setup().click(screen.getByLabelText('규칙으로 거르기'))
    press('ArrowDown', {}, screen.getByRole('checkbox', { name: /규칙A/ }))
    expect(picked()).toEqual(['가상0'])
  })
})

describe('ui-mockb AC-17207.3 점검 결과 숫자 상자', () => {
  const classes = (element: Element) => element.className.split(/\s+/)
  const following = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)

  it('AC-17207.3: 거르기 꼬리표의 수가 둘씩 숫자 상자(이름 왼쪽 · 큰 수 오른쪽)로 보이고, 지금 거르기 상자만 눌린 모양(accent-rim)이다', () => {
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    const box = screen.getByRole('group', { name: '환자 거르기' })
    expect(classes(box)).toEqual(expect.arrayContaining(['grid', 'grid-cols-2']))
    const buttons = within(box).getAllByRole('button')
    expect(buttons.map((button) => button.textContent)).toEqual(['경고 있는 환자 2', '확인 필요 2', '알림 0', '참고 0', '추천 상병 확인 0', '경고 없음 1'])
    for (const button of buttons) {
      expect(classes(button)).toEqual(expect.arrayContaining(['flex', 'justify-between', 'bg-field', 'aria-pressed:border-accent-rim']))
      expect(classes(button.querySelector('b')!)).toEqual(expect.arrayContaining(['text-heading-m', 'font-semibold']))
    }
    expect(buttons.map((button) => button.getAttribute('aria-pressed'))).toEqual(['true', 'false', 'false', 'false', 'false', 'false'])
  })

  it('AC-17207.3: 숫자 상자를 누르면 지금 꼬리표와 같은 거르기가 된다(새 거르기 규칙 없음)', async () => {
    const user = userEvent.setup()
    render(<ResultStep visits={visits} groups={groups} hasDx />)
    const box = within(screen.getByRole('group', { name: '환자 거르기' }))
    const list = within(screen.getByRole('table', { name: '환자' }))
    expect(list.queryByText('정상환자')).toBeNull()
    await user.click(box.getByRole('button', { name: '경고 없음 1' }))
    expect(box.getByRole('button', { name: '경고 없음 1' }).getAttribute('aria-pressed')).toBe('true')
    expect(list.getByText('정상환자')).toBeTruthy()
    expect(list.queryByText('다른환자')).toBeNull()
    await user.click(box.getByRole('button', { name: '확인 필요 2' }))
    expect(list.getByText('다른환자')).toBeTruthy()
    expect(list.queryByText('정상환자')).toBeNull()
  })

  it('AC-17207.3: 위 요약 · 숫자 상자 → 규칙 거르기 · 찾기 한 줄 → 환자 표(제목 줄 오른쪽에 도구) + 자세히 차례다. AC-18510.4: 다음 단추는 맨 위 카드의 요약 줄 오른쪽 끝에 하나만 있다', () => {
    render(
      <ResultStep
        visits={visits}
        groups={groups}
        hasDx
        summary={<p>가상 요약 줄</p>}
        tools={<button type="button">가상 엑셀</button>}
        next={<button type="button">가상 다음</button>}
      />,
    )
    const summary = screen.getByText('가상 요약 줄')
    const box = screen.getByRole('group', { name: '환자 거르기' })
    const picker = screen.getByLabelText('규칙으로 거르기')
    const search = screen.getByLabelText('환자 찾기')
    const table = screen.getByRole('table', { name: '환자' })
    const card = table.closest('section')!
    const tools = screen.getByRole('button', { name: '가상 엑셀' })
    const next = screen.getByRole('button', { name: '가상 다음' })
    expect(following(summary, box)).toBe(true)
    expect(following(box, picker)).toBe(true)
    // 규칙 거르기 · 찾기는 한 줄(같은 칸)
    const line = search.parentElement!
    expect(line.contains(picker)).toBe(true)
    expect(following(picker, table)).toBe(true)
    // 도구는 표 카드 제목 줄 오른쪽(제목 '환자'와 같은 줄)
    const head = within(card).getByRole('heading', { name: '환자' }).parentElement!
    expect(head.contains(tools)).toBe(true)
    // 다음 단추는 요약과 같은 줄 오른쪽 끝(숫자 상자 위)
    expect(next.parentElement).toBe(summary.parentElement)
    expect(following(summary, next)).toBe(true)
    expect(following(next, box)).toBe(true)
    expect(classes(next.parentElement!)).toEqual(expect.arrayContaining(['flex', 'justify-between']))
    expect(screen.getByText('경고A')).toBeTruthy() // 자세히 그대로
  })

  it('AC-17207.3: 진료가 없어도 요약 · 도구 · 다음 단추는 그대로 있다', () => {
    render(<ResultStep visits={[]} groups={[]} hasDx summary={<p>가상 요약 줄</p>} tools={<button type="button">가상 엑셀</button>} next={<button type="button">가상 다음</button>} />)
    expect(screen.getByText('이 기간에 진료가 없어요.')).toBeTruthy()
    for (const name of ['가상 엑셀', '가상 다음']) expect(screen.getByRole('button', { name }).closest('div.justify-between')?.contains(screen.getByText('가상 요약 줄'))).toBe(true)
    expect(screen.getByText('가상 요약 줄')).toBeTruthy()
  })
})
