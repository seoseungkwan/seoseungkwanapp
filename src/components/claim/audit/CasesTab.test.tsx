// @vitest-environment jsdom
// '실사 사례' 칸(specs/audit-ready REQ-15308). 건수는 지어낸 것이다
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { useState } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CASES } from '@/lib/audit/cases'
import { EMPTY_OWN, MAX_CASES, NEW_CASE } from '@/lib/audit/own'
import type { AuditGroup, AuditView } from '@/types/audit'
import type { AuditOwn } from '@/types/auditOwn'
import { CasesTab } from './CasesTab'

afterEach(cleanup)

const group = (ruleId: string, total: number): AuditGroup => ({ ruleId, title: '', message: '', basis: [], grade: '확인필요', kind: 'case', total, months: {}, last: '', rows: [] })
const view = (ran: string[], groups: AuditGroup[]): AuditView => ({ months: [{ month: '2026-11', state: 'done', visits: 10 }], ran, groups, drugs: [], purchase: { files: [], months: [], loose: 0 } })
let saved: AuditOwn
function Screen({ start, ...props }: Omit<Parameters<typeof CasesTab>[0], 'own'> & { start: AuditOwn }) {
  const [own, setOwn] = useState(start)
  saved = own
  return <CasesTab {...props} own={{ value: own, code: null, change: (next) => setOwn(next), retry: vi.fn(), latest: async () => own }} />
}
const open = (given: AuditView | null = null, start: AuditOwn = EMPTY_OWN, readOnly = false) => {
  const props = { openRule: vi.fn(), go: vi.fn() }
  render(<Screen view={given} start={start} readOnly={readOnly} {...props} />)
  return props
}
const rows = () => screen.getAllByRole('row').slice(1)
const rowOf = (title: string) => within(screen.getByText(title).closest('tr')!)
const KNEE = '양쪽 무릎을 한 번에 찍고 두 번으로 청구' // XR-01
const VISIT = '진찰 없이 물리치료만 한 날 재진료를 전부 청구' // VF-01
const READING = '판독소견서 없이 판독료까지 청구' // XR-04
const CONTRAST = '조영제 4mL를 쓰고 10mL로 청구' // CL-16

describe('실사 사례', () => {
  it('AC-15308.1: 모든 사례가 무슨 일 · 우리가 볼 것 · 출처와 쪽으로 나오고 묶음을 골라 본다', () => {
    open()
    expect(rows()).toHaveLength(CASES.length)
    const knee = rowOf(KNEE)
    expect(knee.getByText('엑스레이')).toBeTruthy()
    expect(knee.getByText('한 번에 양쪽을 찍었으면 한 번으로 청구하세요.')).toBeTruthy()
    const source = knee.getByRole('link', { name: /부당사례 모음집 39쪽/ })
    expect(source.getAttribute('target')).toBe('_blank')
    expect(source.getAttribute('rel')).toBe('noreferrer')
    const groups = within(screen.getByRole('group', { name: '사례 묶음' }))
    expect(groups.getAllByRole('button').map((button) => button.textContent)).toEqual(['모두', '내가 더한 것', '신경차단', '물리치료', '직원과 시설', '엑스레이', '주사약', '진찰료', '소식과 판결'])
    fireEvent.click(groups.getByRole('button', { name: '엑스레이' }))
    expect(rows()).toHaveLength(CASES.filter((item) => item.group === 'xray').length)
    expect(screen.queryByText(VISIT)).toBeNull()
    fireEvent.click(groups.getByRole('button', { name: '모두' }))
    expect(rows()).toHaveLength(CASES.length)
  })

  it('AC-15308.2: 걸린 것이 있으면 [우리 의원 N건 보기]로 그 규칙에 가고 0건이면 안 나왔다고 한다', () => {
    const props = open(view(['XR-01', 'VF-01'], [group('XR-01', 1203), group('VF-01', 0)]))
    fireEvent.click(rowOf(KNEE).getByRole('button', { name: '우리 의원 1,203건 보기' }))
    expect(props.openRule).toHaveBeenCalledExactlyOnceWith('XR-01')
    expect(rowOf(VISIT).getByText('살펴본 기간에는 안 나왔어요')).toBeTruthy()
    expect(rowOf(VISIT).queryByRole('button')).toBeNull()
  })

  it('AC-15308.2: 걸린 묶음이 없는 돌았던 규칙도 0건이다', () => {
    open(view(['XR-01'], []))
    expect(rowOf(KNEE).getByText('살펴본 기간에는 안 나왔어요')).toBeTruthy()
  })

  it('AC-15308.2: 살펴보지 않았거나 돌지 않은 규칙은 아무 말도 하지 않는다', () => {
    open(view(['XR-01'], [group('XR-01', 0)]))
    for (const title of [READING, VISIT]) expect(rowOf(title).getAllByRole('cell').at(-1)!.textContent).toBe('')
    cleanup()
    open(null)
    expect(screen.queryByText(/우리 의원 .*건 보기|안 나왔어요/)).toBeNull()
  })

  it("AC-15308.2: 주사약 사례는 '주사약 맞추기' 칸으로 간다", () => {
    const props = open()
    fireEvent.click(rowOf(CONTRAST).getByRole('button', { name: '주사약 맞추기' }))
    expect(props.go).toHaveBeenCalledExactlyOnceWith('drug')
    expect(props.openRule).not.toHaveBeenCalled()
  })
})

describe('내가 더한 사례', () => {
  const mine = { ...NEW_CASE, id: 'case-a1', group: 'pt' as const, title: '치료사가 쉬는 날에도 물리치료를 청구', text: '휴가 날에 다른 직원이 치료했어요.', check: '근무표와 맞춰 보세요.', where: '원장 모임에서 들음' }
  const dialog = () => within(screen.getByRole('dialog'))
  const put = (name: string, value: string) => fireEvent.change(dialog().getByRole('textbox', { name }), { target: { value } })

  it("AC-15605.1: [사례 더하기]로 적으면 맨 위에 '내가 더함'으로 나온다. 제목과 무슨 일은 꼭 적는다", () => {
    open()
    fireEvent.click(screen.getByRole('button', { name: '사례 더하기' }))
    expect(dialog().getByText('환자 이름, 주민번호, 전화번호는 적지 마세요.')).toBeTruthy()
    fireEvent.change(dialog().getByRole('combobox', { name: '묶음' }), { target: { value: 'pt' } })
    fireEvent.click(dialog().getByRole('button', { name: '더하기' }))
    expect(dialog().getByRole('alert').textContent).toBe('제목을 적어 주세요.')
    put('제목', mine.title)
    put('무슨 일', mine.text)
    put('우리가 볼 것', mine.check)
    put('어디서 봤나', mine.where)
    fireEvent.click(dialog().getByRole('button', { name: '더하기' }))
    expect(screen.queryByRole('dialog')).toBeNull()
    expect(saved.cases).toEqual([{ ...mine, id: expect.stringMatching(/^case-[0-9a-z]+$/) }])
    expect(rows()).toHaveLength(CASES.length + 1)
    expect(rows()[0].textContent).toBe(`물리치료${mine.title}내가 더함${mine.text}${mine.where}${mine.check}고치기빼기`)
  })

  it('AC-15606.2: 전화번호가 든 글은 저장하지 않는다', () => {
    open(null, { ...EMPTY_OWN, cases: [mine] })
    fireEvent.click(rowOf(mine.title).getByRole('button', { name: '고치기' }))
    put('무슨 일', '010-1234-5678')
    fireEvent.click(dialog().getByRole('button', { name: '저장' }))
    expect(dialog().getByRole('alert').textContent).toMatch(/적을 수 없어요/)
    expect(saved.cases).toEqual([mine])
  })

  it("AC-15605.2: '내가 더한 것'과 그 묶음에 함께 나오고, 고치고 빼고 되돌린다", () => {
    const other = { ...mine, id: 'case-b1', group: 'xray' as const, title: '다른 사례' }
    open(null, { ...EMPTY_OWN, cases: [mine, other] })
    const groups = within(screen.getByRole('group', { name: '사례 묶음' }))
    fireEvent.click(groups.getByRole('button', { name: '내가 더한 것' }))
    expect(rows()).toHaveLength(2)
    fireEvent.click(groups.getByRole('button', { name: '엑스레이' }))
    expect(rows()).toHaveLength(CASES.filter((item) => item.group === 'xray').length + 1)
    expect(screen.queryByText(mine.title)).toBeNull()
    fireEvent.click(groups.getByRole('button', { name: '모두' }))
    fireEvent.click(rowOf(mine.title).getByRole('button', { name: '고치기' }))
    put('제목', '고친 제목')
    fireEvent.click(dialog().getByRole('button', { name: '저장' }))
    expect(saved.cases).toEqual([{ ...mine, title: '고친 제목' }, other])
    fireEvent.click(rowOf('고친 제목').getByRole('button', { name: '빼기' }))
    expect(saved.cases).toEqual([other])
    fireEvent.click(screen.getByRole('button', { name: '되돌리기' }))
    expect(saved.cases.map(({ id }) => id)).toEqual(['case-a1', 'case-b1'])
  })

  it('AC-15605.2 · AC-15601.5: 더한 것이 없으면 그렇게 알리고, 50개이거나 다른 의원을 보는 중이면 더할 수 없다', () => {
    open()
    fireEvent.click(within(screen.getByRole('group', { name: '사례 묶음' })).getByRole('button', { name: '내가 더한 것' }))
    expect(screen.getByText('아직 더한 사례가 없어요. [사례 더하기]로 들은 이야기를 적어 두세요.')).toBeTruthy()
    const add = () => screen.getByRole<HTMLButtonElement>('button', { name: '사례 더하기' })
    expect(add().disabled).toBe(false)
    cleanup()
    open(null, { ...EMPTY_OWN, cases: Array.from({ length: MAX_CASES }, (_, i) => ({ ...mine, id: `case-n${i}` })) })
    expect(add().disabled).toBe(true)
    cleanup()
    open(null, EMPTY_OWN, true)
    expect(add().disabled).toBe(true)
  })
})
