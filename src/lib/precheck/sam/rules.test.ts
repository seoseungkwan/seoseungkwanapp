import { beforeAll, describe, expect, it } from 'vitest'
import { loadTables } from '@/workers/precheck/tables'
import type { Tables } from '@/types/precheck'
import { needsSite, samNames, samRules } from './rules'

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error('표를 못 불렀다')
  tables = loaded.value
})
const ids = (car: boolean) => new Set(samRules(tables.rules, car).file.rules.map((rule) => rule.id))

describe('청구 파일에 돌릴 규칙 고르기', () => {
  it("AC-13002.1 차트 글이 없으면 '없음'으로 걸리는 규칙은 빼고, 글이 있을 때만 걸리는 규칙은 남긴다", () => {
    const kept = ids(false)
    for (const id of ['LA-21', 'LA-13', 'AG-03', 'US-05', 'XR-01', 'VF-01', 'CL-15', 'MN-06', 'IJ-10']) expect(kept.has(id), id).toBe(false)
    for (const id of ['DX-01', 'PH-01', 'PH-07', 'LA-15', 'LA-20', 'XR-03', 'VF-02', 'DR-14', 'MN-05', 'IJ-09', 'HY-01', 'HY-12']) expect(kept.has(id), id).toBe(true)
  })

  it('AC-13002.1 돌린 규칙과 뺀 규칙의 수를 더하면 엔진이 돌 수 있는 규칙 수다', () => {
    const { used, skipped, file } = samRules(tables.rules, false)
    expect(used).toBe(file.rules.length)
    expect(used).toBeGreaterThan(100)
    expect(used + skipped).toBe(153)
  })

  it('AC-13002.1 AG-06 · TP-08은 기록 조건만 떼고, 원래 규칙표는 그대로다', () => {
    const before = JSON.stringify(tables.rules)
    const byId = new Map(samRules(tables.rules, false).file.rules.map((rule) => [rule.id, rule]))
    expect(byId.get('AG-06')!.params).not.toHaveProperty('also_require_chart_regex_key')
    expect(byId.get('TP-08')!.params).not.toHaveProperty('secondary')
    expect(JSON.stringify(tables.rules)).toBe(before)
  })

  it('AC-13006.12 관절 MRI 규칙에 고시에 있는 무릎 손상 · 암 상병을 더하고, 원래 규칙표는 그대로다', () => {
    const before = JSON.stringify(tables.rules)
    const rule = samRules(structuredClone(tables.rules), false).file.rules.find((item) => item.id === 'MR-06')!
    expect((rule.params as { dx_prefixes: string[] }).dx_prefixes).toEqual(expect.arrayContaining(['M86', 'S83', 'M234', 'C40', 'C41', 'C49', 'C795', 'A180', 'M011', 'M45']))
    expect(JSON.stringify(tables.rules)).toBe(before)
  })

  it('AC-13002.8 자동차보험은 U항 · 비급여 · 초진 규칙을 빼고 PH-02를 돌린다', () => {
    const car = ids(true)
    for (const id of ['PH-01', 'PH-07', 'US-01', 'VF-02', 'HY-12']) expect(car.has(id), id).toBe(false)
    for (const id of ['PH-02', 'DX-01', 'LA-20', 'XR-03']) expect(car.has(id), id).toBe(true)
    expect(ids(false).has('PH-02')).toBe(false)
  })

  it('AC-13002.2 같은 부위 · 같은 관절을 따지는 규칙을 안다', () => {
    const byId = new Map(tables.rules.rules.map((rule) => [rule.id, rule]))
    for (const id of ['LA-23', 'LA-09', 'LA-20', 'IJ-01', 'IJ-02', 'AG-01', 'PH-02']) expect(needsSite(byId.get(id)!), id).toBe(true)
    for (const id of ['PH-01', 'PH-07', 'DX-01', 'LA-01', 'DR-14']) expect(needsSite(byId.get(id)!), id).toBe(false)
  })

  it('AC-13005.3 처방 이름: 규칙표 코드 묶음 · 약 성분 · 엑스레이 부위 · 부목', () => {
    const nameOf = samNames(tables)
    expect(nameOf('KK090')).toContain('관절강내')
    expect(nameOf('T6154030')).toContain('단하지')
    expect(nameOf('G7204')).toBe('슬관절 4매')
    expect(nameOf('G5105')).toBe('골반 5매 이상')
    expect(nameOf('620500010')).toBe('nifedipine 40mg')
    expect(nameOf('ZZ999')).toBe('')
    expect(nameOf('G2101')).toBe('흉부 1매')
    // 검사 · 영상 이름은 상병표에서 온다. 규칙표에 '명칭 확인 필요'로 적힌 코드도 제 이름으로 보인다
    expect(nameOf('EB422')).toBe('초음파 — 흉부(갈비뼈 · 흉막)')
    expect(nameOf('HE120006')).toBe('MRI — 무릎(슬관절)')
    expect(nameOf('D0002014Z')).toBe('일반혈액(CBC)')
    expect(nameOf('D2310004Z')).toBe('요산')
  })
})
