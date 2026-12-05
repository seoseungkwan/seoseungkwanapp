import { describe, expect, it } from 'vitest'
import { cleanPart, filePeriod, reportFileName } from './fileName'

// 받는 보고서 파일 이름(spec stats-board REQ-10022.1 · REQ-10023.1 · 시안과 다르게 정한 것 10, TASK-9).
// 모양 = {병원이름}_{틀이름}_{YYYY-MM}, 직접 기간이면 {병원이름}_{틀이름}_{YYYY-MM-DD}~{YYYY-MM-DD}. 확장자는 부르는 쪽이 붙인다.
// 띄어쓰기와 파일 이름에 못 쓰는 글자 \/:*?"<>|는 뺀다. 이름은 지어낸 값이다

describe('AC-10021.1·AC-10022.1 reportFileName: 받는 파일 이름', () => {
  it('AC-10022.1: 달 보고는 {병원이름}_{틀이름(띄어쓰기 없이)}_{YYYY-MM}이다', () => {
    expect(reportFileName('샘플정형외과의원', '월말 원장님 보고', { kind: 'month', month: '2026-11' })).toBe('샘플정형외과의원_월말원장님보고_2026-11')
    expect(reportFileName('샘플정형외과의원', '주차별 치료 현황', { kind: 'month', month: '2026-12' })).toBe('샘플정형외과의원_주차별치료현황_2026-12')
  })

  it('AC-10022.1: 직접 기간은 {YYYY-MM-DD}~{YYYY-MM-DD}다(시안과 다르게 정한 것 10)', () => {
    expect(reportFileName('샘플정형외과의원', '마케팅 점검', { kind: 'custom', from: '2026-11-10', to: '2026-11-30' })).toBe(
      '샘플정형외과의원_마케팅점검_2026-11-10~2026-11-30',
    )
  })

  it('AC-10022.1: 병원 이름 · 틀 이름의 띄어쓰기와 \\/:*?"<>| 는 빠진다', () => {
    expect(reportFileName(' 샘플 정형/외과:의원*? ', '월말 "원장님" <보고>|\\', { kind: 'month', month: '2026-11' })).toBe('샘플정형외과의원_월말원장님보고_2026-11')
    expect(cleanPart('a\tb\nc d')).toBe('abcd')
    expect(cleanPart('\\/:*?"<>|')).toBe('')
  })

  it('AC-10022.1: 지운 뒤 빈 조각(병원 이름을 아직 모름)은 이름에 넣지 않는다', () => {
    expect(reportFileName('  ', '월말 원장님 보고', { kind: 'month', month: '2026-11' })).toBe('월말원장님보고_2026-11')
  })
})

describe('AC-10021.6 filePeriod: 보고 기간 → 파일 이름 기간', () => {
  it('AC-10021.6: 이번 달 · 지난달은 범위 첫날의 달, 직접은 범위 그대로다', () => {
    expect(filePeriod(false, { from: '2026-11-01', to: '2026-11-30' })).toEqual({ kind: 'month', month: '2026-11' })
    expect(filePeriod(false, { from: '2026-12-01', to: '2026-12-04' })).toEqual({ kind: 'month', month: '2026-12' })
    expect(filePeriod(true, { from: '2026-11-10', to: '2026-11-30' })).toEqual({ kind: 'custom', from: '2026-11-10', to: '2026-11-30' })
  })
})
