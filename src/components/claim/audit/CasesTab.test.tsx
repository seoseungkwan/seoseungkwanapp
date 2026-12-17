// @vitest-environment jsdom
// '실사 사례' 칸(specs/audit-ready REQ-15308). 건수는 지어낸 것이다
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { CASES } from '@/lib/audit/cases'
import type { AuditGroup, AuditView } from '@/types/audit'
import { CasesTab } from './CasesTab'

afterEach(cleanup)

const group = (ruleId: string, total: number): AuditGroup => ({ ruleId, title: '', message: '', basis: [], grade: '확인필요', kind: 'case', total, months: {}, last: '', rows: [] })
const view = (ran: string[], groups: AuditGroup[]): AuditView => ({ months: [{ month: '2026-11', state: 'done', visits: 10 }], ran, groups, drugs: [], purchase: { files: [], months: [], loose: 0 } })
const open = (given: AuditView | null = null) => {
  const props = { openRule: vi.fn(), go: vi.fn() }
  render(<CasesTab view={given} {...props} />)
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
    expect(groups.getAllByRole('button').map((button) => button.textContent)).toEqual(['모두', '신경차단', '물리치료', '직원과 시설', '엑스레이', '주사약', '진찰료', '소식과 판결'])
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
