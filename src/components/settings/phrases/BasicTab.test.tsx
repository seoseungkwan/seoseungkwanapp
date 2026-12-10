// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { useState } from 'react'
import { afterEach, describe, expect, it } from 'vitest'
import { allowedTokens, neutralPhrases, validatePhrases, type Phrases } from '@/lib/precheck/memo'
import { BasicTab } from './BasicTab'

// 설정 › 병원 문구 › 기본 탭의 '한 줄 문장 틀' 칸(specs/memo-auto design.md 11-7절, AC-10717.7). 틀 글은 지어낸 것이다

afterEach(cleanup)

const HELP = '(비우면 시술마다 줄을 나눠요 · 예: {좌우} {시술목록} 시행함)'

let latest: Phrases
/** 고친 값을 들고 있고, 지금 검사(validatePhrases)의 오류를 탭에 준다(설정 화면과 같게) */
function Harness({ start = neutralPhrases() }: { start?: Phrases }) {
  const [draft, setDraft] = useState(start)
  latest = draft
  const check = validatePhrases(draft)
  return <BasicTab draft={draft} errors={check.ok ? [] : check.errors} onChange={setDraft} />
}

const field = (label: string) => screen.getByLabelText(label) as HTMLInputElement
const follows = (a: Node, b: Node) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
const withSentence = (value: string): Phrases => {
  const phrases = neutralPhrases()
  phrases.TPL.sentence = value
  return phrases
}

describe('AC-10717.7 한 줄 문장 틀 칸', () => {
  it("AC-10717.7: '줄 나눔' 바로 아래에 '한 줄 문장 틀' 칸(도움 글)이 있고, 자동 채움 단추는 그 칸의 allowedTokens다", () => {
    render(<Harness />)
    const lineJoin = field('줄 나눔')
    const sentence = field('한 줄 문장 틀')
    const controls = [...document.querySelectorAll('input, select, textarea')]
    expect(controls.indexOf(sentence)).toBe(controls.indexOf(lineJoin) + 1)
    expect(follows(sentence, field('약 모양'))).toBe(true)
    expect(sentence.value).toBe('')
    const help = screen.getByText(HELP)
    expect(follows(sentence, help)).toBe(true)
    expect(follows(help, field('약 모양'))).toBe(true)
    const names = within(screen.getByRole('group', { name: '한 줄 문장 틀 자동 채움 넣기' }))
      .getAllByRole('button')
      .map((button) => button.textContent)
    expect(names).toEqual(allowedTokens('TPL.sentence', neutralPhrases()).map((token) => `{${token}}`))
    expect(names).toEqual(expect.arrayContaining(['{좌우}', '{시술목록}']))
  })

  it('AC-10717.7: 고치면 draft의 TPL.sentence가 그 글이 되고, 비우면 빈 글로 둔다', async () => {
    const user = userEvent.setup()
    render(<Harness />)
    fireEvent.change(field('한 줄 문장 틀'), { target: { value: '{좌우} {시술목록} 시행함' } })
    expect(latest.TPL.sentence).toBe('{좌우} {시술목록} 시행함')
    await user.clear(field('한 줄 문장 틀'))
    expect(latest.TPL.sentence).toBe('')
    expect(Object.hasOwn(latest.TPL, 'sentence')).toBe(true)
    await user.click(within(screen.getByRole('group', { name: '한 줄 문장 틀 자동 채움 넣기' })).getByRole('button', { name: '{시술목록}' }))
    expect(latest.TPL.sentence).toBe('{시술목록}')
  })

  it('AC-10717.7: 지금 값이 있으면 그 글을 보이고, 틀린 토큰은 지금 검사 오류(TPL.sentence)를 그 칸 아래에 보인다', () => {
    const start = withSentence('{없는칸} 시행함')
    const check = validatePhrases(start)
    const message = check.ok ? '' : (check.errors.find((error) => error.path === 'TPL.sentence')?.message ?? '')
    expect(message).not.toBe('')
    render(<Harness start={start} />)
    const sentence = field('한 줄 문장 틀')
    expect(sentence.value).toBe('{없는칸} 시행함')
    expect(sentence.getAttribute('aria-invalid')).toBe('true')
    expect(follows(sentence, screen.getByText(message))).toBe(true)
    expect(follows(screen.getByText(message), field('약 모양'))).toBe(true)
  })

  it('AC-10717.7: 맞는 틀이면 오류가 없다', () => {
    render(<Harness start={withSentence('{좌우} {시술목록} 시행함')} />)
    expect(field('한 줄 문장 틀').value).toBe('{좌우} {시술목록} 시행함')
    expect(field('한 줄 문장 틀').getAttribute('aria-invalid')).toBeNull()
  })
})

describe('AC-10717.7 한 줄 문장 틀 보기', () => {
  it("AC-10717.7: '보기:' 미리 보기는 {시술목록}을 보기 값 'MBB L4,5, FNB'로 채운다", () => {
    render(<Harness start={withSentence('{좌우} {시술목록} 시행함')} />)
    expect(document.body.textContent).toContain('보기: Rt MBB L4,5, FNB 시행함')
  })
})

describe('AC-10720.6 한 줄 문장 틀의 {차트시술}', () => {
  it("AC-10720.6: 자동 채움 단추에 '{차트시술}'이 있고, '보기:'는 보기 값 'Rt PDNB L5 FNB,SNB, 관절강내 주사 시행함'으로 채운다", () => {
    render(<Harness start={withSentence('{차트시술}')} />)
    within(screen.getByRole('group', { name: '한 줄 문장 틀 자동 채움 넣기' })).getByRole('button', { name: '{차트시술}' })
    expect(document.body.textContent).toContain('보기: Rt PDNB L5 FNB,SNB, 관절강내 주사 시행함')
  })
})
