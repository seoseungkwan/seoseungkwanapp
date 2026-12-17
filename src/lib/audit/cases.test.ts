import { describe, expect, it } from 'vitest'
import { loadTables } from '@/workers/precheck/tables'
import { CASE_GROUPS, CASES, sourceOf } from './cases'

describe('의원급 실사 사례 자료', () => {
  it('AC-15308.1: 묶음 일곱이 차례대로 있고 묶음마다 사례가 있다', () => {
    expect(CASE_GROUPS.map((group) => group.name)).toEqual(['신경차단', '물리치료', '직원과 시설', '엑스레이', '주사약', '진찰료', '소식과 판결'])
    for (const group of CASE_GROUPS) expect(CASES.some((item) => item.group === group.id), group.id).toBe(true)
    const known = CASE_GROUPS.map((group) => group.id)
    for (const item of CASES) expect(known, item.id).toContain(item.group)
    expect(new Set(CASES.map((item) => item.id)).size).toBe(CASES.length)
  })

  it('AC-15308.1: 사례마다 무슨 일 · 우리가 볼 것 · 출처가 있고, 사례집에서 온 것은 쪽도 있다', () => {
    for (const item of CASES) {
      expect(item.title && item.text && item.check, item.id).toBeTruthy()
      const source = sourceOf(item)
      expect(source.url, item.id).toMatch(/^https:\/\//)
      if (item.source === 'hira2025') expect(source.text, item.id).toBe(`심평원 2025년 요양급여 청구 부당사례 모음집 ${item.page}쪽`)
    }
    expect(sourceOf(CASES.find((item) => item.id === 'news-2')!).text).toBe('의협신문 2020년 2월 11일')
  })

  it('AC-15308.2: 사례와 이어진 규칙 번호는 모두 점검 규칙에 있다', async () => {
    const loaded = await loadTables()
    if (!loaded.ok) throw new Error(loaded.code)
    const ids = new Set(loaded.value.rules.rules.map((rule) => rule.id))
    const linked = CASES.flatMap((item) => item.rules ?? [])
    expect(linked.length).toBeGreaterThan(0)
    for (const id of linked) expect(ids.has(id), id).toBe(true)
  }, 60_000)
})
