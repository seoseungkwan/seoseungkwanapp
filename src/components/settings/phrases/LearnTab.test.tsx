// @vitest-environment jsdom
import { act, cleanup, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { LEARN_MAX, ourClinicPhrases, type LearnRule, type LearnWait, type PhraseError, type Phrases } from '@/lib/precheck/memo'
import { LearnTab } from './LearnTab'

// 설정 › 병원 문구 › 학습 탭(claim-learn AC-9304.1~.3·AC-9306.2, 시안 ?s=list, notes '설정 › 병원 문구 › 학습 탭'). draft만 고친다(저장은 아래 [저장] → 바뀐 부분 표).
// 학습 값은 지어낸 값이다

const RULES: LearnRule[] = [
  {
    id: 'l0000abcd',
    name: 'LA358 · 허리',
    kind: 'replace',
    from: '{좌우} {레벨} MBB 시행 (C-arm guide 하에)',
    to: '{좌우} {레벨} 내측지 신경차단술(MBB) 시행, C-arm 유도 하',
    after: '',
    when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] },
    on: true,
    left: 2,
    made: '2026-11-28',
  },
  {
    id: 'l0000abce',
    name: 'LA358 · 허리',
    kind: 'add',
    from: '',
    to: '시술 후 30분 관찰함',
    after: '{좌우} {레벨} MBB 시행 (C-arm guide 하에)',
    when: { codes: ['LA358'], regions: ['lumbar'], chartWords: [], withCodes: [], doctors: [] },
    on: true,
    left: 0,
    made: '2026-11-28',
  },
  {
    id: 'l0000abcf',
    name: 'KK062 · 손목 (C-arm)',
    kind: 'remove',
    from: '{좌우} wrist 건초내주사 시행',
    to: '',
    after: '',
    when: { codes: ['KK062'], regions: ['wrist'], chartWords: ['C-arm'], withCodes: [], doctors: [] },
    on: false,
    left: 0,
    made: '2026-11-27',
  },
]
const withRules = (learned: LearnRule[] | undefined): Phrases => ({ ...ourClinicPhrases(), learned })

/** 오늘(한국 날짜). 90일 쉼(claim-memo-tune AC-9406.4)을 셈하므로 시험은 날을 정해 준다 */
const TODAY = '2026-11-29'
let latest: Phrases
function Harness({ start = withRules(RULES), errors = [], flashId, limit }: { start?: Phrases; errors?: PhraseError[]; flashId?: string | null; limit?: boolean }) {
  const [draft, setDraft] = useState(start)
  latest = draft
  return <LearnTab draft={draft} errors={errors} onChange={setDraft} flashId={flashId} limit={limit} today={TODAY} />
}
const table = () => screen.getByRole('table', { name: '학습 목록' })
const bodyRows = () => within(table()).getAllByRole('row').slice(1)
const cells = (row: HTMLElement) => within(row).getAllByRole('cell').map((cell) => cell.textContent)

const scrolled = vi.fn()
beforeEach(() => {
  scrolled.mockClear()
  Element.prototype.scrollIntoView = scrolled
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

describe('AC-9304.1 학습 목록', () => {
  it('AC-9304.1·AC-9406.5: 표 머리는 이름·할 일·조건·문장·남은 확인·만든 날·마지막 쓴 날이고, 학습마다 그 값과 [켜짐/꺼짐]·[고치기]·[지우기]가 있다', () => {
    render(<Harness />)
    expect(
      within(table())
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['이름', '할 일', '조건', '문장', '남은 확인', '만든 날', '마지막 쓴 날', ''])
    const [first, second, third] = bodyRows()
    expect(cells(first).slice(0, 6)).toEqual(['LA358 · 허리', '줄 바꿈', '처방 LA358 · 부위 허리', '{좌우} {레벨} 내측지 신경차단술(MBB) 시행, C-arm 유도 하', '2', '11/28'])
    expect(cells(second).slice(0, 6)).toEqual(['LA358 · 허리', '줄 더함', '처방 LA358 · 부위 허리', '시술 후 30분 관찰함', '0', '11/28'])
    expect(cells(third).slice(0, 6)).toEqual(['KK062 · 손목 (C-arm)', '줄 뺌', '처방 KK062 · 부위 손목 · 차트 말 ‘C-arm’', '(빼는 줄)', '0', '11/27'])
    const on = within(first).getByRole('switch', { name: '학습 1 켜기' })
    expect(on.getAttribute('aria-checked')).toBe('true')
    expect(on.textContent).toBe('켜짐')
    const off = within(third).getByRole('switch', { name: '학습 3 켜기' })
    expect(off.getAttribute('aria-checked')).toBe('false')
    expect(off.textContent).toBe('꺼짐')
    for (const [index, row] of bodyRows().entries()) {
      expect(within(row).getByRole('button', { name: `학습 ${index + 1} 고치기` }).textContent).toBe('고치기')
      expect(within(row).getByRole('button', { name: `학습 ${index + 1} 지우기` }).textContent).toBe('지우기')
    }
  })

  it("AC-9304.1: 학습이 없으면 표 대신 '학습 없음' 글이다", () => {
    render(<Harness start={withRules(undefined)} />)
    expect(screen.getByText('아직 학습이 없어요. 청구 메모를 고쳐 저장하면 저절로 학습해요. 청구 화면에서 [처음 학습]을 해 보세요.')).toBeTruthy()
    expect(screen.queryByRole('table', { name: '학습 목록' })).toBeNull()
  })

  it('AC-9304.1: [켜짐/꺼짐]을 누르면 draft의 그 학습만 켜고 끈다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('switch', { name: '학습 1 켜기' }))
    expect(latest.learned?.map((rule) => rule.on)).toEqual([false, true, false])
    expect(screen.getByRole('switch', { name: '학습 1 켜기' }).textContent).toBe('꺼짐')
    await user.click(screen.getByRole('switch', { name: '학습 3 켜기' }))
    expect(latest.learned?.map((rule) => rule.on)).toEqual([false, true, true])
  })
})

describe('AC-9304.2 고치기·지우기', () => {
  it("AC-9304.2: [지우기]는 '‘{이름}’ 학습을 지울까요?'를 묻고 [취소]면 그대로, [지우기]면 draft에서 지운다", async () => {
    const user = userEvent.setup()
    render(<Harness />)
    await user.click(screen.getByRole('button', { name: '학습 3 지우기' }))
    expect(screen.getByText('‘KK062 · 손목 (C-arm)’ 학습을 지울까요?')).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '취소' }))
    expect(screen.queryByText('‘KK062 · 손목 (C-arm)’ 학습을 지울까요?')).toBeNull()
    expect(latest.learned).toHaveLength(3)
    await user.click(screen.getByRole('button', { name: '학습 3 지우기' }))
    await user.click(screen.getByRole('button', { name: '지우기' }))
    expect(latest.learned?.map((rule) => rule.id)).toEqual(['l0000abcd', 'l0000abce'])
    expect(screen.queryByText(/학습을 지울까요\?/)).toBeNull()
  })

  it('AC-9304.2: [고치기]는 학습 창과 같은 칸(이름·조건·문장·바뀌는 칸 단추)을 열고, 고친 값은 draft에 들어간다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    const open = screen.getByRole('button', { name: '학습 1 고치기' })
    expect(open.getAttribute('aria-expanded')).toBe('false')
    await user.click(open)
    expect(open.getAttribute('aria-expanded')).toBe('true')
    const editor = screen.getByRole('region', { name: 'LA358 · 허리 고치기' })
    expect(within(editor).getByRole('textbox', { name: '이름' })).toBeTruthy()
    expect((within(editor).getByRole('checkbox', { name: '처방 코드' }) as HTMLInputElement).checked).toBe(true)
    expect(within(editor).getByRole('button', { name: 'LA358' }).getAttribute('aria-pressed')).toBe('true')
    for (const name of ['{좌우}', '{레벨}', '{부위}']) expect(within(editor).getByRole('button', { name })).toBeTruthy()
    const text = within(editor).getByRole('textbox', { name: '학습할 문장' })
    await user.clear(text)
    await user.type(text, 'Rt 내측지 시행')
    expect(latest.learned?.[0].to).toBe('Rt 내측지 시행')
    expect(within(editor).getByText('‘Rt’가 글자 그대로 있어요. 다른 환자에게도 ‘Rt’로 나와요.')).toBeTruthy()
    await user.click(within(editor).getByRole('button', { name: '{좌우}로 바꾸기' }))
    expect(latest.learned?.[0].to).toBe('{좌우} 내측지 시행')
    expect(latest.learned?.slice(1)).toEqual(RULES.slice(1))
    await user.click(open)
    expect(screen.queryByRole('region', { name: 'LA358 · 허리 고치기' })).toBeNull()
  })

  it('AC-9304.2: 검사에서 틀린 학습 칸은 그 학습 줄에 까닭이 보인다', () => {
    render(<Harness errors={[{ path: 'learned.2.when', message: '학습 조건을 하나 이상 골라 주세요.' }]} />)
    expect(within(bodyRows()[2]).getByText('학습 조건을 하나 이상 골라 주세요.')).toBeTruthy()
  })
})

describe('AC-9304.3 한도', () => {
  const many = (count: number): LearnRule[] => Array.from({ length: count }, (_, index) => ({ ...RULES[0], id: `l${index.toString(16).padStart(8, '0')}` }))

  it(`AC-9304.3: 학습이 한도(${LEARN_MAX}개)를 넘으면 notes '한도' 글이 보인다`, () => {
    render(<Harness start={withRules(many(LEARN_MAX + 1))} />)
    expect(screen.getByText(`학습은 ${LEARN_MAX}개까지 둘 수 있어요. 쓰지 않는 학습을 지운 뒤 더해 주세요.`)).toBeTruthy()
  })

  it('AC-9304.3: 한도 안이면 글이 없고, 위(저장)가 한도로 막았다고 알리면 보인다', () => {
    render(<Harness start={withRules(many(LEARN_MAX))} />)
    expect(screen.queryByText(/개까지 둘 수 있어요/)).toBeNull()
    cleanup()
    render(<Harness limit />)
    expect(screen.getByText(`학습은 ${LEARN_MAX}개까지 둘 수 있어요. 쓰지 않는 학습을 지운 뒤 더해 주세요.`)).toBeTruthy()
  })
})

describe('AC-9306.2 주소로 학습 열기', () => {
  it('AC-9306.2: flashId 학습 줄로 내려가 2초 강조한다', () => {
    vi.useFakeTimers()
    render(<Harness flashId="l0000abcf" />)
    const row = bodyRows()[2]
    expect(scrolled).toHaveBeenCalled()
    expect(scrolled.mock.contexts.at(-1)).toBe(row)
    expect(row.classList.contains('bg-accent-soft')).toBe(true)
    expect(bodyRows()[0].classList.contains('bg-accent-soft')).toBe(false)
    act(() => vi.advanceTimersByTime(2000))
    expect(bodyRows()[2].classList.contains('bg-accent-soft')).toBe(false)
  })

  it('AC-9306.2: 강조하는 2초 안에 강조할 학습이 비면(다른 고침) 강조도 바로 끝나 남지 않는다', () => {
    vi.useFakeTimers()
    const view = render(<Harness flashId="l0000abcf" />)
    expect(bodyRows()[2].classList.contains('bg-accent-soft')).toBe(true)
    view.rerender(<Harness flashId={null} />)
    expect(bodyRows()[2].classList.contains('bg-accent-soft')).toBe(false)
    view.rerender(<Harness flashId="l0000abcf" />)
    expect(bodyRows()[2].classList.contains('bg-accent-soft')).toBe(true)
    act(() => vi.advanceTimersByTime(2000))
    expect(bodyRows()[2].classList.contains('bg-accent-soft')).toBe(false)
  })

  it('AC-9306.2: 없는 학습 번호면 내려가지 않는다', () => {
    render(<Harness flashId="l9999ffff" />)
    expect(scrolled).not.toHaveBeenCalled()
  })
})

// ── claim-memo-tune TASK-6: 마지막 쓴 날·꺼진 까닭·다시 켜기·후보 묶음(requirements.md '화면 글', 시안 ?s=learn). 값은 지어낸 값이다 ─────────────

const LINE_WHEN = (codes: string[], regions: string[]) => ({ codes, regions, chartWords: [], withCodes: [], doctors: [], line: true as const })
/** 쓰인 학습: 마지막 쓴 날 11/27 */
const USED: LearnRule = { ...RULES[0], id: 'l0000aaa1', to: 'MBB {레벨} {좌우} (C-arm guide)', when: LINE_WHEN(['LA358'], ['lumbar']), left: 1, made: '2026-11-12', used: '2026-11-27' }
/** 두 번 잇달아 고쳐져 꺼진 학습 */
const EDITED_OFF: LearnRule = { ...RULES[0], id: 'l0000aaa2', name: 'KK062 · 손목', to: '{좌우} {부위} 건초내주사 시행 (US guide)', when: LINE_WHEN(['KK062'], ['wrist']), on: false, off: 'edited', left: 0, made: '2026-10-20', used: '2026-11-20' }
/** 90일 넘게 안 쓰인 학습(만든 날 8/14, 쓴 날 없음): 저장된 켜짐 값은 참이다 */
const RESTING: LearnRule = { ...RULES[1], id: 'l0000aaa3', name: 'LA247 · 어깨', to: '시술 후 20분 관찰함', when: LINE_WHEN(['LA247'], ['shoulder']), on: true, left: 0, made: '2026-08-14' }
/** 쓴 날이 꼭 90일 전(쉼 아님) */
const NINETY: LearnRule = { ...RULES[0], id: 'l0000aaa4', name: 'KK090 · 무릎', on: true, left: 0, made: '2026-08-01', used: '2026-08-31' }
const TUNE_RULES = [USED, EDITED_OFF, RESTING, NINETY]
const WAITS: LearnWait[] = [
  { id: 'w0000aaa1', name: 'KK090 · 어깨', kind: 'replace', from: 'IA inject of joint- {좌우} {부위}', to: 'IA inject of joint - {좌우} {부위} (US guide)', after: '', when: LINE_WHEN(['KK090'], ['shoulder']), made: '2026-11-26' },
  { id: 'w0000aaa2', name: 'LA358 · 목', kind: 'add', from: '', to: '시술 후 30분 관찰함', after: 'MBB {레벨} {좌우}', when: LINE_WHEN(['LA358'], ['cervical']), made: '2026-11-24' },
  { id: 'w0000aaa3', name: 'KK062 · 손', kind: 'remove', from: '{좌우} hand 건초내주사 시행', to: '', after: '', when: LINE_WHEN(['KK062'], ['hand']), made: '2026-11-18' },
]
const withTune = (learned: LearnRule[] | undefined, learnWait?: LearnWait[]): Phrases => ({ ...ourClinicPhrases(), learned, ...(learnWait ? { learnWait } : {}) })
const switchOf = (n: number) => screen.getByRole('switch', { name: `학습 ${n} 켜기` })
const OFF_EDITED_TEXT = '두 번 잇달아 고쳐져 꺼졌어요'
const OFF_RESTING_TEXT = '90일 동안 쓰이지 않아 꺼졌어요'
const WAIT_TITLE = (n: number) => `한 번 더 보면 학습할 고침 (${n})`
const WAIT_HELP = '다른 진료에서 똑같이 한 번 더 고치면 학습이 돼요. 쓰지 않을 것은 지워 주세요.'
const waitTable = () => screen.getByRole('table', { name: '한 번 더 보면 학습할 고침' })

describe('AC-9406.5 마지막 쓴 날·꺼진 까닭', () => {
  it("AC-9406.5: '마지막 쓴 날' 칸은 쓴 날을 M/d로, 쓴 날이 없으면 '—'로 보인다", () => {
    render(<Harness start={withTune([USED, RULES[0]])} />)
    const [used, never] = bodyRows()
    expect(cells(used).slice(0, 7)).toEqual(['LA358 · 허리', '줄 바꿈', '처방 LA358 · 부위 허리', 'MBB {레벨} {좌우} (C-arm guide)', '1', '11/12', '11/27'])
    expect(cells(never)[6]).toBe('—')
  })

  it("AC-9406.5: 두 번 잇달아 고쳐져 꺼진 학습은 [꺼짐] 아래에 '두 번 잇달아 고쳐져 꺼졌어요'가 있다", () => {
    render(<Harness start={withTune(TUNE_RULES)} />)
    expect(switchOf(2).getAttribute('aria-checked')).toBe('false')
    expect(switchOf(2).textContent).toBe('꺼짐')
    expect(within(bodyRows()[1]).getByText(OFF_EDITED_TEXT)).toBeTruthy()
    expect(within(bodyRows()[0]).queryByText(OFF_EDITED_TEXT)).toBeNull()
    expect(within(bodyRows()[0]).queryByText(OFF_RESTING_TEXT)).toBeNull()
  })

  it("AC-9406.4: 마지막 쓴 날(없으면 만든 날)이 오늘보다 90일 넘게 전이면 저장된 켜짐과 상관없이 [꺼짐]이고 '90일 동안 쓰이지 않아 꺼졌어요'가 있다. 꼭 90일이면 켜짐이다", () => {
    render(<Harness start={withTune(TUNE_RULES)} />)
    expect(switchOf(3).getAttribute('aria-checked')).toBe('false')
    expect(switchOf(3).textContent).toBe('꺼짐')
    expect(within(bodyRows()[2]).getByText(OFF_RESTING_TEXT)).toBeTruthy()
    expect(cells(bodyRows()[2])[6]).toBe('—')
    expect(switchOf(4).getAttribute('aria-checked')).toBe('true')
    expect(within(bodyRows()[3]).queryByText(OFF_RESTING_TEXT)).toBeNull()
  })

  it('AC-9406.5: 사람이 끈 학습(꺼진 까닭 없음)은 까닭 글이 없다', () => {
    render(<Harness />)
    expect(switchOf(3).textContent).toBe('꺼짐')
    expect(screen.queryByText(OFF_EDITED_TEXT)).toBeNull()
    expect(screen.queryByText(OFF_RESTING_TEXT)).toBeNull()
  })

  it('AC-9406.5: 꺼진 학습의 [꺼짐]을 누르면 켜고, 꺼진 까닭·잇달아 고침을 지우고, 마지막 쓴 날이 오늘이 된다', async () => {
    const user = userEvent.setup()
    render(<Harness start={withTune([USED, { ...EDITED_OFF, miss: 1 }])} />)
    await user.click(switchOf(2))
    const rule = latest.learned?.[1]
    const expected: LearnRule = { ...EDITED_OFF, on: true, used: TODAY }
    delete expected.off
    expect(rule).toEqual(expected)
    expect(Object.hasOwn(rule!, 'off')).toBe(false)
    expect(Object.hasOwn(rule!, 'miss')).toBe(false)
    expect(switchOf(2).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByText(OFF_EDITED_TEXT)).toBeNull()
    expect(cells(bodyRows()[1])[6]).toBe('11/29')
    expect(latest.learned?.[0]).toEqual(USED)
  })

  it('AC-9406.4·AC-9406.5: 90일 쉰 학습의 [꺼짐]을 누르면 마지막 쓴 날이 오늘이 되어 다시 켜진다', async () => {
    const user = userEvent.setup()
    render(<Harness start={withTune(TUNE_RULES)} />)
    await user.click(switchOf(3))
    expect(latest.learned?.[2]).toEqual({ ...RESTING, on: true, used: TODAY })
    expect(switchOf(3).getAttribute('aria-checked')).toBe('true')
    expect(screen.queryByText(OFF_RESTING_TEXT)).toBeNull()
  })

  it('AC-9406.5: 켜진 학습의 [켜짐]을 누르면 켜짐만 끄고 마지막 쓴 날·잇달아 고침은 그대로다', async () => {
    const user = userEvent.setup()
    render(<Harness start={withTune([{ ...USED, miss: 1 }])} />)
    await user.click(switchOf(1))
    expect(latest.learned).toEqual([{ ...USED, miss: 1, on: false }])
    expect(screen.queryByText(OFF_EDITED_TEXT)).toBeNull()
  })

  it('AC-9414.4: 새 칸(used·miss·off·when.line)이 없는 옛 학습은 지금처럼 켜짐이고 마지막 쓴 날은 —다', () => {
    render(<Harness start={withTune([RULES[0]])} />)
    expect(switchOf(1).getAttribute('aria-checked')).toBe('true')
    expect(cells(bodyRows()[0])[6]).toBe('—')
    expect(screen.queryByText(OFF_RESTING_TEXT)).toBeNull()
  })
})

describe("AC-9403.8 '후보' 묶음", () => {
  it("AC-9403.8: 후보가 있으면 학습 표 아래에 '한 번 더 보면 학습할 고침 (n)' 묶음(설명·이름·할 일·문장·처음 본 날·[지우기])이 있다", () => {
    render(<Harness start={withTune(TUNE_RULES, WAITS)} />)
    const title = screen.getByRole('heading', { name: WAIT_TITLE(3) })
    expect(title.tagName).toBe('H3')
    expect(screen.getByText(WAIT_HELP)).toBeTruthy()
    expect(table().compareDocumentPosition(title) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
    expect(
      within(waitTable())
        .getAllByRole('columnheader')
        .map((th) => th.textContent),
    ).toEqual(['이름', '할 일', '문장', '처음 본 날', ''])
    const rows = within(waitTable()).getAllByRole('row').slice(1)
    expect(rows.map(cells)).toEqual([
      ['KK090 · 어깨', '줄 바꿈', 'IA inject of joint - {좌우} {부위} (US guide)', '11/26', '지우기'],
      ['LA358 · 목', '줄 더함', '시술 후 30분 관찰함', '11/24', '지우기'],
      ['KK062 · 손', '줄 뺌', '(빼는 줄)', '11/18', '지우기'],
    ])
    rows.forEach((row, index) => expect(within(row).getByRole('button', { name: `후보 ${index + 1} 지우기` }).textContent).toBe('지우기'))
  })

  it('AC-9403.8: 후보 [지우기]는 묻지 않고 draft에서 그 후보만 빼고, 다 지우면 묶음이 없어진다', async () => {
    const user = userEvent.setup()
    render(<Harness start={withTune(TUNE_RULES, WAITS)} />)
    await user.click(screen.getByRole('button', { name: '후보 2 지우기' }))
    expect(screen.queryByText(/지울까요\?/)).toBeNull()
    expect(latest.learnWait?.map((wait) => wait.id)).toEqual(['w0000aaa1', 'w0000aaa3'])
    expect(latest.learned).toEqual(TUNE_RULES)
    expect(screen.getByRole('heading', { name: WAIT_TITLE(2) })).toBeTruthy()
    await user.click(screen.getByRole('button', { name: '후보 2 지우기' }))
    await user.click(screen.getByRole('button', { name: '후보 1 지우기' }))
    expect(latest.learnWait).toEqual([])
    expect(screen.queryByRole('heading', { name: /한 번 더 보면 학습할 고침/ })).toBeNull()
    expect(screen.queryByRole('table', { name: '한 번 더 보면 학습할 고침' })).toBeNull()
  })

  it('AC-9403.8: 후보가 없으면(칸 없음·빈 목록) 묶음이 없다', () => {
    render(<Harness start={withTune(TUNE_RULES)} />)
    expect(screen.queryByText(WAIT_HELP)).toBeNull()
    cleanup()
    render(<Harness start={withTune(TUNE_RULES, [])} />)
    expect(screen.queryByRole('heading', { name: /한 번 더 보면 학습할 고침/ })).toBeNull()
  })

  it("AC-9403.8: 학습이 없어도 후보가 있으면 '학습 없음' 글 아래에 후보 묶음이 있다", () => {
    render(<Harness start={withTune(undefined, WAITS.slice(0, 1))} />)
    expect(screen.getByText('아직 학습이 없어요. 청구 메모를 고쳐 저장하면 저절로 학습해요. 청구 화면에서 [처음 학습]을 해 보세요.')).toBeTruthy()
    expect(screen.getByRole('heading', { name: WAIT_TITLE(1) })).toBeTruthy()
  })

  it('AC-9403.8: 검사에서 틀린 후보 칸은 그 후보 줄에 까닭이 보인다', () => {
    render(<Harness start={withTune(TUNE_RULES, WAITS)} errors={[{ path: 'learnWait.1.name', message: '학습 이름은 1~40자로 적어 주세요.' }]} />)
    const rows = within(waitTable()).getAllByRole('row').slice(1)
    expect(within(rows[1]).getByText('학습 이름은 1~40자로 적어 주세요.')).toBeTruthy()
  })
})

// ── claim-memo-tune TASK-13: 저절로 학습 칸·되돌림 까닭(requirements.md '화면 글', design.md 11-6절, 시안 ?s=learntab2). 값은 지어낸 값이다 ─────────────

const AUTO_LABEL = '고친 메모를 저절로 학습하기'
const AUTO_HELP = '끄면 고친 메모로 후보·학습을 새로 만들지 않아요. 이미 있는 학습은 그대로 쓰고, 학습 창·처음 학습으로 일부러 가르칠 수는 있어요.'
const OFF_REVERTED_TEXT = '원래 글로 되돌려 꺼졌어요'
const NO_LEARN_TEXT = '아직 학습이 없어요. 청구 메모를 고쳐 저장하면 저절로 학습해요. 청구 화면에서 [처음 학습]을 해 보세요.'
const autoBox = () => screen.getByRole('checkbox', { name: AUTO_LABEL }) as HTMLInputElement
const helpOf = (box: HTMLElement) => document.getElementById(box.getAttribute('aria-describedby') ?? '')
const precedes = (a: Node, b: Node) => Boolean(a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING)
const withAuto = (memoRules: Phrases['memoRules'], learned: LearnRule[] | undefined = TUNE_RULES, learnWait?: LearnWait[]): Phrases => ({
  ...ourClinicPhrases(),
  learned,
  ...(memoRules ? { memoRules } : {}),
  ...(learnWait ? { learnWait } : {}),
})
/** 원래 글로 되돌려 꺼진 학습(AC-9416.3): 잇달아 고침 1이 남아 있었다 */
const REVERTED_OFF: LearnRule = { ...RULES[0], id: 'l0000aaa5', name: 'KK090 · 무릎', to: 'IA inject of joint - {좌우} {부위}', when: LINE_WHEN(['KK090'], ['knee']), on: false, off: 'reverted', left: 0, made: '2026-10-02', used: '2026-11-21' }

describe('AC-9415.2 저절로 학습 칸', () => {
  it("AC-9415.2: 맨 위(학습 표 위)에 칸 '고친 메모를 저절로 학습하기'가 있고, 그 아래 작은 글이 '화면 글' 그대로다", () => {
    render(<Harness start={withAuto(undefined)} />)
    const box = autoBox()
    const help = helpOf(box)
    expect(help?.textContent).toBe(AUTO_HELP)
    expect(precedes(box, help!)).toBe(true)
    expect(precedes(help!, table())).toBe(true)
    expect(screen.getByText(AUTO_LABEL)).toBeTruthy()
  })

  it("AC-9415.2: 학습이 없을 때의 '학습 없음' 글과 한도 글보다도 위다", () => {
    render(<Harness start={withRules(undefined)} />)
    expect(precedes(autoBox(), screen.getByText(NO_LEARN_TEXT))).toBe(true)
    cleanup()
    render(<Harness start={withAuto(undefined)} limit />)
    expect(precedes(autoBox(), screen.getByText(`학습은 ${LEARN_MAX}개까지 둘 수 있어요. 쓰지 않는 학습을 지운 뒤 더해 주세요.`))).toBe(true)
  })

  it.each([
    ['칸 없음(memoRules 없음)이면 체크됨', undefined, true],
    ['칸 없음(다른 memoRules 칸만 있음)이면 체크됨', { iaSide: true }, true],
    ['true면 체크됨', { autoLearn: true }, true],
    ['false면 빈 칸', { autoLearn: false }, false],
  ] as [string, Phrases['memoRules'], boolean][])('AC-9415.2: memoRules.autoLearn이 %s', (_label, memoRules, checked) => {
    render(<Harness start={withAuto(memoRules)} />)
    expect(autoBox().checked).toBe(checked)
  })

  it('AC-9415.2: 칸을 끄면 draft의 memoRules.autoLearn이 false(다른 memoRules 칸 그대로)이고, 다시 켜면 true다. 학습·후보는 그대로다', async () => {
    const user = userEvent.setup()
    render(<Harness start={withAuto({ iaSide: true, order: { KK090: 1 } }, TUNE_RULES, WAITS)} />)
    await user.click(autoBox())
    expect(autoBox().checked).toBe(false)
    expect(latest.memoRules).toEqual({ iaSide: true, order: { KK090: 1 }, autoLearn: false })
    expect(latest.learned).toEqual(TUNE_RULES)
    expect(latest.learnWait).toEqual(WAITS)
    await user.click(autoBox())
    expect(autoBox().checked).toBe(true)
    expect(latest.memoRules).toEqual({ iaSide: true, order: { KK090: 1 }, autoLearn: true })
  })

  it('AC-9415.2: memoRules가 없는 병원에서 끄면 memoRules가 그 칸 하나로 생긴다', async () => {
    const user = userEvent.setup()
    render(<Harness start={withAuto(undefined)} />)
    await user.click(autoBox())
    expect(latest.memoRules).toEqual({ autoLearn: false })
  })

  it('AC-9415.2: 그 칸의 틀린 값 오류는 칸 아래에 보인다', () => {
    render(<Harness start={withAuto(undefined)} errors={[{ path: 'memoRules.autoLearn', message: '켜기·끄기 값을 확인해 주세요.' }]} />)
    const box = autoBox()
    expect(box.getAttribute('aria-invalid')).toBe('true')
    const error = screen.getByText('켜기·끄기 값을 확인해 주세요.')
    expect(precedes(box, error)).toBe(true)
    expect(precedes(error, table())).toBe(true)
  })
})

describe('AC-9416.5 되돌림 꺼진 까닭', () => {
  it("AC-9416.5: 원래 글로 되돌려 꺼진 학습은 [꺼짐] 아래에 '원래 글로 되돌려 꺼졌어요'가 있고, 다른 학습에는 없다", () => {
    render(<Harness start={withAuto(undefined, [USED, REVERTED_OFF, EDITED_OFF])} />)
    expect(switchOf(2).getAttribute('aria-checked')).toBe('false')
    expect(switchOf(2).textContent).toBe('꺼짐')
    const row = bodyRows()[1]
    expect(within(row).getByText(OFF_REVERTED_TEXT)).toBeTruthy()
    expect(precedes(within(row).getByRole('switch'), within(row).getByText(OFF_REVERTED_TEXT))).toBe(true)
    expect(within(row).queryByText(OFF_EDITED_TEXT)).toBeNull()
    expect(within(bodyRows()[0]).queryByText(OFF_REVERTED_TEXT)).toBeNull()
    expect(within(bodyRows()[2]).queryByText(OFF_REVERTED_TEXT)).toBeNull()
    expect(within(bodyRows()[2]).getByText(OFF_EDITED_TEXT)).toBeTruthy()
  })

  it('AC-9416.5: [꺼짐]을 눌러 켜면 꺼진 까닭이 지워지고(off·miss 지움) 마지막 쓴 날이 오늘이다', async () => {
    const user = userEvent.setup()
    render(<Harness start={withAuto(undefined, [{ ...REVERTED_OFF, miss: 1 }])} />)
    await user.click(switchOf(1))
    const rule = latest.learned?.[0]
    const expected: LearnRule = { ...REVERTED_OFF, on: true, used: TODAY }
    delete expected.off
    expect(rule).toEqual(expected)
    expect(Object.hasOwn(rule!, 'off')).toBe(false)
    expect(Object.hasOwn(rule!, 'miss')).toBe(false)
    expect(screen.queryByText(OFF_REVERTED_TEXT)).toBeNull()
  })
})
