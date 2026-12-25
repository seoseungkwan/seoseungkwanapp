// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ClaimVisitView, Finding, Grade } from '@/types/precheck'
import type { DateRow } from '../dateList'
import { AutoSwitch } from './AutoSwitch'
import { DoneView, OffView, RunCard } from './parts'

// 저절로 점검의 화면 조각(specs/claim-morning REQ-20702 · 20703 · 20704 · 20706). 이름 · 차트번호는 모두 지어낸 것이다

const finding = (ruleId: string, grade: Grade, over: Partial<Finding> = {}): Finding => ({
  visitKey: 'k',
  ruleId,
  grade,
  message: `${ruleId} 내용`,
  detail: `${ruleId} 세부`,
  basis: [{ doc: `${ruleId} 고시`, number: `고시 ${ruleId}` }],
  ...over,
})
const visit = (key: string, name: string, findings: Finding[], over: Partial<ClaimVisitView> = {}): ClaimVisitView => ({
  key,
  chart: `9${key}`,
  date: '2026-12-24',
  name,
  findings,
  skippedNoHistory: 0,
  skippedNoDx: 0,
  checked: 1,
  memo: { text: `${name} 메모` } as ClaimVisitView['memo'],
  rx: ['세레콕시브캡슐'],
  dxNow: [{ c: 'M6534', n: '방아쇠손가락, 손', m: true, s: '', d: '', t: '' }],
  dx: { visitKey: key, missingDx: false, needsCheck: false, issues: [], recommendations: [] },
  ...over,
})
const NEED = { dxNeed: { codes: ['CELE'], dx: ['M17'], name: '세레콕시브' }, dxPicks: [{ code: 'M1716', name: '원발성 무릎관절증', n: 392 }] }
const VISITS: ClaimVisitView[] = [
  visit('01', '가상환자A', [finding('RX-1', '알림', NEED), finding('PT-01', '알림')]),
  visit('02', '가상환자B', [finding('MT-02', '확인필요')]),
  visit('03', '가상환자C', [finding('PT-01', '알림')]),
  visit('04', '가상환자D', []),
  visit('05', '가상환자E', [], { rx: ['표층열치료'], dxNow: [], memo: { text: '' } as ClaimVisitView['memo'], dx: { visitKey: '05', missingDx: true, needsCheck: true, issues: [], recommendations: [] } }),
]
const TITLES = new Map([
  ['RX-1', '세레콕시브 — 급여기준에 맞는 상병이 없음'],
  ['MT-02', '도수치료 주 2회'],
  ['PT-01', '물리치료 3가지'],
])
const DAY = { from: '2026-12-24', to: '2026-12-24' }

function done(over: Partial<Parameters<typeof DoneView>[0]> = {}) {
  const props = {
    visits: VISITS,
    titles: TITLES,
    hidden: [],
    period: DAY,
    checkedAt: '08:41',
    enabledRules: 251,
    memo: { left: 23, done: 0 } as Parameters<typeof DoneView>[0]['memo'],
    next: <button type="button">다음: 메모 확인</button>,
    foot: <p>스위치 자리</p>,
    busy: false,
    onAll: vi.fn(),
    onAgain: vi.fn(),
    onOpenMemo: vi.fn(),
    ...over,
  }
  return { ...render(<DoneView {...props} />), props }
}
const table = () => screen.getByRole('table', { name: '고칠 환자' })
const picked = () => within(table()).getAllByRole('button').filter((button) => button.getAttribute('aria-pressed') === 'true').map((button) => button.textContent)
const side = () => screen.getByRole('region', { name: '환자 자세히' })

afterEach(cleanup)

describe('끝난 화면', () => {
  it('AC-20702.2: 요약 줄 · 두 단추 · 상자 셋의 수와 뜻이 있고, 고칠 환자 + 뺀 사람 + 이상 없음 = 환자 수다', () => {
    const { props } = done()
    expect(screen.getByText('12/24 (목) · 환자 5명 · 08:41에 점검함 · 켜진 규칙 251개')).toBeTruthy()
    expect(screen.getByRole('button', { name: '다음: 메모 확인' })).toBeTruthy()
    const tiles = within(screen.getByRole('list', { name: '점검한 수' })).getAllByRole('listitem').map((item) => item.textContent)
    expect(tiles).toEqual(['고칠 환자비트에서 고칠 것이 있어요3', '메모 넣을 사람아직 넣은 사람은 없어요23', '이상 없음알림만 있는 1명은 뺐어요1'])
    fireEvent.click(screen.getByRole('button', { name: '전체 결과 보기' }))
    fireEvent.click(screen.getByRole('button', { name: '모두 보기' }))
    expect(props.onAll).toHaveBeenCalledTimes(2)
    expect(screen.getByText('알림 · 참고만 있는 환자 1명은 여기서 뺐어요.')).toBeTruthy()
    expect(screen.getByText('스위치 자리')).toBeTruthy()
  })

  it('AC-20702.2: 메모 넣을 사람은 넣은 사람이 있으면 그 수를, 세는 중 · 모름이면 숫자를 지어내지 않는다', () => {
    const tile = () => within(screen.getByRole('list', { name: '점검한 수' })).getAllByRole('listitem')[1].textContent
    done({ memo: { left: 7, done: 16 } })
    expect(tile()).toBe('메모 넣을 사람16명은 넣었어요7')
    cleanup()
    done({ memo: { left: 0, done: 0 } })
    expect(tile()).toBe('메모 넣을 사람넣을 사람이 없어요0')
    cleanup()
    done({ memo: null })
    expect(tile()).toBe('메모 넣을 사람메모 확인에서 볼 수 있어요—')
  })

  it('AC-20702.3: 표에는 고칠 환자만 있고 고칠 것마다 까닭 칩이 붙는다. 안 보기로 한 규칙은 뺀다', () => {
    done()
    const rows = within(table()).getAllByRole('row').slice(1)
    expect(rows.map((row) => within(row).getByRole('button').textContent)).toEqual(['가상환자A', '가상환자B', '가상환자E'])
    expect(rows[0].textContent).toContain('상병 없음세레콕시브 — 급여기준에 맞는 상병이 없음지금 상병 M6534 방아쇠손가락, 손')
    expect(rows[0].textContent).not.toContain('물리치료 3가지')
    expect(rows[1].textContent).toContain('확인 필요도수치료 주 2회MT-02 내용')
    expect(rows[2].textContent).toContain('상병 없음이 진료에 상병이 없어요표층열치료')
    cleanup()
    done({ hidden: ['MT-02'] })
    expect(within(table()).getAllByRole('button').map((button) => button.textContent)).toEqual(['가상환자A', '가상환자E'])
  })

  it('AC-20702.4: 고른 환자의 처방 · 상병 · 고칠 것 · 넣을 상병 · 근거 · 메모 초안이 옆에 보이고 메모 확인을 연다', () => {
    const { props } = done()
    expect(within(side()).getByRole('heading', { name: '가상환자A 901 · 12/24 (목) 진료' })).toBeTruthy()
    expect(side().textContent).toContain('고칠 것 1개')
    expect(within(side()).getByRole('group', { name: '넣을 상병' }).textContent).toContain('환자에게 실제로 있는 상병만 넣으세요')
    expect(within(side()).getByText('상병 없음')).toBeTruthy()
    expect(within(side()).queryByText('알림')).toBeNull()
    fireEvent.click(within(side()).getByRole('button', { name: '근거 보기' }))
    expect(side().textContent).toContain('RX-1 고시 · 고시 RX-1')
    fireEvent.click(within(side()).getByRole('button', { name: '메모 확인에서 고치기' }))
    expect(props.onOpenMemo).toHaveBeenCalledWith('01')

    fireEvent.click(screen.getByRole('button', { name: '가상환자E' }))
    expect(side().textContent).toContain('이 진료에 상병이 없어요')
    expect(side().textContent).toContain('메모를 넣을 환자가 아니에요.')
    expect(within(side()).queryByRole('button', { name: '메모 확인에서 고치기' })).toBeNull()
  })

  it('AC-20702.4: ↑↓로 앞뒤 환자를 고르고, 8명이 넘으면 다음 사람까지 더 보인다', () => {
    done({ visits: Array.from({ length: 10 }, (_, i) => visit(String(10 + i), `가상환자${i}`, [finding('MT-02', '확인필요')])) })
    expect(within(table()).getAllByRole('button')).toHaveLength(8)
    fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(picked()).toEqual(['가상환자1'])
    for (let i = 0; i < 7; i++) fireEvent.keyDown(document.body, { key: 'ArrowDown' })
    expect(picked()).toEqual(['가상환자8'])
    fireEvent.keyDown(document.body, { key: 'ArrowUp' })
    expect(picked()).toEqual(['가상환자7'])
    expect(within(table()).getAllByRole('button')).toHaveLength(10)
  })

  it('AC-20702.5: [다시 점검]을 누를 수 있고 읽는 동안에는 막는다', () => {
    const { props, rerender } = done()
    fireEvent.click(screen.getByRole('button', { name: '다시 점검' }))
    expect(props.onAgain).toHaveBeenCalledTimes(1)
    rerender(<DoneView {...props} busy />)
    expect((screen.getByRole('button', { name: '다시 점검' }) as HTMLButtonElement).disabled).toBe(true)
  })

  it('AC-20702.7: 고칠 환자가 0명이면 표 대신 다 봤다고 알린다', () => {
    const { props } = done({ visits: VISITS.slice(2, 4) })
    expect(screen.queryByRole('table')).toBeNull()
    expect(screen.getByRole('heading', { name: '고칠 환자가 없어요' })).toBeTruthy()
    expect(screen.getByText('12/24 (목) 2명을 모두 점검했어요. 바로 메모를 확인하면 돼요.')).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '알림 · 참고만 있는 환자 1명 보기' }))
    expect(props.onAll).toHaveBeenCalled()
    expect(within(screen.getByRole('list', { name: '점검한 수' })).getAllByRole('listitem')[0].textContent).toBe('고칠 환자고칠 것이 없어요0')
  })
})

describe('하는 중 · 못 한 화면', () => {
  it('AC-20703.1: 단계 넷의 상태와 [멈추기], 다른 탭으로 가도 된다는 글이 보인다', () => {
    const onStop = vi.fn()
    const { rerender } = render(<RunCard period={DAY} step="memos" onStop={onStop} foot={<p>스위치 자리</p>} />)
    const steps = () => within(screen.getByRole('list', { name: '점검 단계' })).getAllByRole('listitem').map((item) => item.textContent)
    expect(steps()).toEqual(['이 기간 자료와 12개월 이력다 받음', '비트 메모하는 중', '저장한 작업기다리는 중', '점검기다리는 중'])
    expect(screen.getByText('12/24 (목) 자료를 비트에서 읽는 중')).toBeTruthy()
    expect(screen.getByText(/다른 탭으로 가도 알아서 마저 해요/)).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '멈추기' }))
    expect(onStop).toHaveBeenCalled()
    rerender(<RunCard period={DAY} step="learn" onStop={onStop} />)
    expect(steps()[3]).toBe('점검하는 중')
    expect(screen.getByText('12/24 (목) 점검하는 중')).toBeTruthy()
    expect(screen.getByText('점검이 끝나면 고칠 환자만 여기에 나와요.')).toBeTruthy()
  })

  const row = (date: string): DateRow => ({ date, visits: 5, memoInBit: 0, needMemo: null, entered: null, left: null, done: false, updatedAt: null, closedAt: null })

  it('AC-20704.1: 오류 카드 · 두 단추 · 해 본 때 · 아직 점검 안 한 날 표와 [날짜 고르기]가 보인다', () => {
    const onAgain = vi.fn()
    const onDates = vi.fn()
    const { rerender } = render(<OffView code="E-BIT-DB-FAILED" triedAt="08:41" retries days={[row('2026-12-23'), row('2026-12-24')]} onAgain={onAgain} onDates={onDates} foot={<p>스위치 자리</p>} />)
    expect(screen.getByRole('alert').textContent).toContain('E-BIT-DB-FAILED')
    expect(screen.getByRole('link', { name: '비트 PC 연결 확인' }).getAttribute('href')).toBe('/claim/setup')
    expect(screen.getByText('연결되면 저절로 다시 점검해요 · 08:41에 해 봤어요')).toBeTruthy()
    const rows = within(screen.getByRole('table', { name: '아직 점검 안 한 날' })).getAllByRole('row')
    expect(rows.slice(1).map((line) => line.textContent)).toEqual(['12/23 (수)점검하면 나와요점검하면 나와요점검 전', '12/24 (목)점검하면 나와요점검하면 나와요점검 전'])
    expect(screen.getByRole('heading', { name: '아직 점검 안 한 날 2일' })).toBeTruthy()
    fireEvent.click(screen.getByRole('button', { name: '다시 점검' }))
    fireEvent.click(screen.getByRole('button', { name: '날짜 고르기' }))
    expect([onAgain.mock.calls.length, onDates.mock.calls.length]).toEqual([1, 1])
    // 다섯 번을 다 썼으면 저절로 다시 한다고 적지 않는다(AC-20704.2)
    rerender(<OffView code="E-BIT-DB-FAILED" triedAt="08:41" retries={false} days={[]} onAgain={onAgain} onDates={onDates} />)
    expect(screen.getByText('08:41에 해 봤어요')).toBeTruthy()
  })
})

describe('켜고 끄기', () => {
  it('AC-20706.2: 끄고 켜는 단추. 저장하는 동안 한 번만 보내고, 못 하면 그대로 두고 알린다', async () => {
    let fail = false
    const onToggle = vi.fn<(on: boolean) => Promise<void>>(async () => {
      if (fail) throw new Error('x')
    })
    const { rerender } = render(<AutoSwitch on onToggle={onToggle} />)
    const knob = () => screen.getByRole('switch', { name: '저절로 점검' })
    expect(knob().getAttribute('aria-checked')).toBe('true')
    expect(screen.getByText(/비트에는 아무것도 넣지 않아요/)).toBeTruthy()
    fireEvent.click(knob())
    fireEvent.click(knob())
    await waitFor(() => expect(knob().getAttribute('aria-busy')).toBeNull())
    expect(onToggle.mock.calls).toEqual([[false]])
    fail = true
    rerender(<AutoSwitch on={false} onToggle={onToggle} />)
    expect(screen.getByText('꺼 두면 지금처럼 날짜를 고르고 [자료 불러오기]를 눌러야 점검해요.')).toBeTruthy()
    fireEvent.click(knob())
    expect((await screen.findByRole('alert')).textContent).toBe('저장하지 못했어요. 잠시 뒤 다시 눌러 주세요.')
    expect(knob().getAttribute('aria-checked')).toBe('false')
  })
})
