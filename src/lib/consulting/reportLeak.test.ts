import { describe, expect, it } from 'vitest'
import type { Clinic, ReportBody } from '@/types/consulting'
import { leakedNames } from './reportLeak'

// 원장님용에 다른 의원 이름이 섞였는지(spec consult-report-all REQ-21604)

const clinic = (id: string, name: string): Clinic => ({ id, name, own: false, region: '부산' })
const OWN = clinic('a', '가나정형외과')
const OTHERS = [clinic('b', '다라의원'), clinic('c', '우리정형외과')]
const report = (text: string, sub?: string, title = '가나정형외과 2026년 11월 경영 보고서'): ReportBody => ({
  v: 1, title, clinicName: '가나정형외과', month: '2026-11', audience: 'owner', madeOn: '2026-12-26', evidence: [], ai: false,
  sections: [{ id: 's', kind: 'summary', title: '핵심 요약', items: [{ id: 'x', text, ...(sub ? { sub } : {}), refs: [] }, { id: 'y', text: '우리 1,200만 원 · 비슷한 의원 평균 1,300만 원', refs: [] }] }],
})

describe('다른 의원 이름 찾기', () => {
  it('AC-21604.1: 고친 글에 다른 의원 이름이 있으면 찾아내고, 자기 이름은 괜찮다', () => {
    const made = report('처음 글')
    expect(leakedNames(report('다라의원처럼 해 봐요'), made, OWN, OTHERS)).toEqual(['다라의원'])
    expect(leakedNames(report('처음 글', '다라 의원은 이렇게 했어요'), made, OWN, OTHERS)).toEqual(['다라의원'])
    expect(leakedNames(report('가나정형외과는 좋아졌어요'), made, OWN, OTHERS)).toEqual([])
  })
  it('AC-21604.1: 규칙이 쓴 글은 보지 않는다(‘우리’ 같은 이름에 잘못 걸리지 않게)', () => {
    const made = report('처음 글')
    expect(leakedNames(made, made, OWN, OTHERS)).toEqual([])
    expect(leakedNames(report('고친 글'), made, OWN, OTHERS)).toEqual([])
  })
})
