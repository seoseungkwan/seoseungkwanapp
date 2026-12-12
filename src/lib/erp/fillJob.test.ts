import fs from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import cases from './fillJob.cases.test.json'
import { ERP_URL, MAX_FILL_DAYS, readFillJob, sameWhere, whereKey, type FillJob, type Where } from './fillJob'

// 채울 숫자 쪽지 검사 (spec erp-tab AC-11415.2, design.md 5-1). 보기 파일은 도우미 C# 시험도 읽는다. 값은 모두 지어낸 것

const good = cases.good[0].job as unknown as FillJob
const clone = (): FillJob => structuredClone(good)
const iso = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10)

describe('AC-11415.2: 쪽지는 모양이 모두 맞을 때만 받는다', () => {
  it.each(cases.good)('AC-11415.2: 맞는 쪽지 — $name', ({ job }) => {
    expect(readFillJob(job)).toEqual(job)
  })

  it.each(cases.bad)('AC-11415.2: 틀린 쪽지는 null — $name', ({ job }) => {
    expect(readFillJob(job)).toBeNull()
  })

  it('AC-11415.2: 300칸까지 받고 301칸은 받지 않는다', () => {
    const make = (n: number) => {
      const job = clone()
      job.cells = Array.from({ length: n }, (_, i): Where => ({ j: 2, field: `칸${i}` }))
      job.days = [{ date: '2026-11-02', zero: false, values: job.cells.map(() => '1') }]
      return job
    }
    expect(readFillJob(make(300))).not.toBeNull()
    expect(readFillJob(make(301))).toBeNull()
  })

  it('AC-11415.2: 366일까지 받고 367일은 받지 않는다', () => {
    const make = (n: number) => ({ ...clone(), days: Array.from({ length: n }, (_, i) => ({ date: iso(i), zero: false, values: ['1', null, null] })) })
    expect(MAX_FILL_DAYS).toBe(366)
    expect(readFillJob(make(366))).not.toBeNull()
    expect(readFillJob(make(367))).toBeNull()
  })

  it('AC-11415.2: 돌려준 쪽지는 새 물건이라 받은 것을 고쳐도 바뀌지 않는다', () => {
    const raw = clone()
    const read = readFillJob(raw)!
    raw.days[0].values[0] = '바뀜'
    raw.cells[0] = { j: 2, field: '바뀜' }
    expect(read.days[0].values[0]).toBe('12')
    expect(read.cells[0]).toEqual({ j: 1, box: '환자현황', row: '신환' })
  })

  it('AC-11415.2: 칸 자리 열쇠는 자리가 같을 때만 같다(이름에 든 글자로 섞이지 않는다)', () => {
    expect(sameWhere({ j: 2, card: 'a', row: 'b', col: 'c' }, { j: 2, card: 'a', row: 'b', col: 'c' })).toBe(true)
    expect(whereKey({ j: 1, box: 'a', row: 'b|c' })).not.toBe(whereKey({ j: 1, box: 'a|b', row: 'c' }))
    expect(whereKey({ j: 1, box: 'a', row: 'b' })).not.toBe(whereKey({ j: 2, field: 'a' }))
  })

  it('AC-11415.2: ERP 주소는 마감일지 하나이고, 이 파일은 아무것도 불러오지 않는다(ERP 화면 프로그램과 같이 쓴다)', () => {
    expect(ERP_URL).toBe('https://erp.minesolution.com/h/closing')
    const source = fs.readFileSync(path.join(process.cwd(), 'src/lib/erp/fillJob.ts'), 'utf8')
    expect(source).not.toMatch(/^\s*import\b|\brequire\(|\bimport\(/m)
  })
})
