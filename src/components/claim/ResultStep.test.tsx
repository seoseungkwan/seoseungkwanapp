// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import type { ClaimVisitView } from '@/types/precheck'
import { ResultStep } from './ResultStep'

afterEach(cleanup)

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
  it("AC-15102.4: '상병:' 묶음은 번호 없이 제목과 건수만 보이고 규칙은 번호가 보인다", () => {
    const groups = [
      { ruleId: 'IJ-05', title: '가상 규칙', visitKeys: ['a'] },
      { ruleId: '상병:xr-knee', title: '무릎 엑스레이에 맞는 상병이 없음', visitKeys: ['a'] },
    ]
    render(<ResultStep visits={[VISIT]} groups={groups} hasDx />)
    const options = within(screen.getByRole('combobox', { name: '규칙으로 거르기' })).getAllByRole('option')
    expect(options.map((option) => option.textContent)).toEqual(['모든 규칙', 'IJ-05 가상 규칙 (1건)', '무릎 엑스레이에 맞는 상병이 없음 (1건)'])
    expect(options[2]).toHaveProperty('value', '상병:xr-knee')
  })
})
