import { describe, expect, it } from 'vitest'
import { BadQuery, compareRows, readQuery, splitList, test as check, type Cond } from './restQuery'

// 저장 응답기의 글 풀기(specs/demo design.md 4절). 모르는 문법은 조용히 넘기지 않고 BadQuery를 던진다(화면 시험에서 드러나게)
const q = (text: string) => readQuery(new URLSearchParams(text))
const where = (key: string, value: string): Cond => q(new URLSearchParams([[key, value]]).toString()).where[0]
const holds = (row: Record<string, unknown>, key: string, value: string) => check(row, where(key, value))

describe('AC-14003.2 select 풀기', () => {
  it('AC-14003.2: 별 · 칸 · 별칭 · JSON 화살표를 안다', () => {
    expect(q('select=*').select).toEqual([{ kind: 'all' }])
    expect(q('select=day,sunap:payload->sunap,key:payload->pickOnce->>key,rule->>title').select).toEqual([
      { kind: 'column', as: 'day', column: { path: ['day'], text: false } },
      { kind: 'column', as: 'sunap', column: { path: ['payload', 'sunap'], text: false } },
      { kind: 'column', as: 'key', column: { path: ['payload', 'pickOnce', 'key'], text: true } },
      { kind: 'column', as: 'title', column: { path: ['rule', 'title'], text: true } },
    ])
  })

  it('AC-14003.2: 끼워 읽기와 !inner를 안다', () => {
    expect(q('select=item_id,inventory_counts!inner(counted_on)').select[1]).toEqual({
      kind: 'embed',
      as: 'inventory_counts',
      table: 'inventory_counts',
      inner: true,
      select: [{ kind: 'column', as: 'counted_on', column: { path: ['counted_on'], text: false } }],
    })
    expect(q('select=id,posts:notice_posts(source)').select[1]).toMatchObject({ as: 'posts', table: 'notice_posts', inner: false })
  })

  it.each(['select=amount.sum()', 'select=count()', 'select=...notices(id)', 'select=day::date', 'select=a(b', 'select=a,,b'])('AC-14003.2: 모르는 %s는 던진다', (text) => {
    expect(() => q(text)).toThrow(BadQuery)
  })
})

describe('AC-14003.2 거르기', () => {
  it('AC-14003.2: 견주기는 값의 종류를 따른다(수 · 글 · 참거짓)', () => {
    expect(holds({ n: 10 }, 'n', 'gt.9')).toBe(true)
    expect(holds({ n: 10 }, 'n', 'lte.9')).toBe(false)
    expect(holds({ d: '2026-12-01' }, 'd', 'gte.2026-11-30')).toBe(true)
    expect(holds({ on: true }, 'on', 'eq.true')).toBe(true)
    expect(holds({ on: false }, 'on', 'neq.true')).toBe(true)
    expect(() => holds({ n: 10 }, 'n', 'eq.열')).toThrow(BadQuery)
  })

  it('AC-14003.2: 시각은 시간대가 달라도 같은 때로 견준다', () => {
    const row = { at: '2026-12-13T15:00:00.000000+00:00' }
    expect(holds(row, 'at', 'gte.2026-12-14T00:00:00+09:00')).toBe(true)
    expect(holds(row, 'at', 'lt.2026-12-14T00:00:00+09:00')).toBe(false)
    expect(holds(row, 'at', 'eq.2026-12-13T15:00:00Z')).toBe(true)
    expect(holds({ at: '2026-12-13T15:00:00.000002+00:00' }, 'at', 'gt.2026-12-13T15:00:00.000001+00:00')).toBe(true)
  })

  it('AC-14003.2: 빈 값은 DB처럼 어느 견주기에도 들지 않고, not을 붙여도 들지 않는다', () => {
    for (const op of ['eq.a', 'neq.a', 'gt.a', 'not.eq.a', 'in.(a)', 'not.in.(a)', 'like.a']) expect(holds({ x: null }, 'x', op)).toBeNull()
    expect(holds({ x: null }, 'x', 'is.null')).toBe(true)
    expect(holds({}, 'x', 'is.null')).toBe(true)
    expect(holds({ x: 'a' }, 'x', 'not.is.null')).toBe(true)
    expect(holds({ x: true }, 'x', 'is.true')).toBe(true)
    expect(holds({ x: false }, 'x', 'is.true')).toBe(false)
  })

  it('AC-14003.2: in · like · ilike', () => {
    expect(holds({ x: 'a,b' }, 'x', 'in.("a,b",c)')).toBe(true)
    expect(holds({ x: 'd"e' }, 'x', String.raw`in.("d\"e")`)).toBe(true)
    expect(holds({ n: 3 }, 'n', 'in.(1,2,3)')).toBe(true)
    expect(holds({ n: 3 }, 'n', 'in.()')).toBe(false)
    expect(holds({ x: '김○하' }, 'x', 'like.김%')).toBe(true)
    expect(holds({ x: 'ABC' }, 'x', 'ilike.*b*')).toBe(true)
    expect(holds({ x: 'ABC' }, 'x', 'like.*b*')).toBe(false)
    expect(holds({ x: 'a.c' }, 'x', 'like.a.c')).toBe(true)
    expect(holds({ x: 'abc' }, 'x', 'like.a.c')).toBe(false)
  })

  it('AC-14003.2: or · and · 따옴표 값 · not을 안다', () => {
    const cond = where('or', '(g_updated.is.null,g_updated.lt."2026-12-14T00:00:00.000Z")')
    expect(check({ g_updated: null }, cond)).toBe(true)
    expect(check({ g_updated: '2026-12-13T00:00:00Z' }, cond)).toBe(true)
    expect(check({ g_updated: '2026-12-15T00:00:00Z' }, cond)).toBe(false)
    const nested = where('or', '(and(a.gte.1,a.lte.3),and(b.eq.x,not.and(a.eq.9,b.eq.x)),a.in.(7,8))')
    expect(check({ a: 2, b: 'y' }, nested)).toBe(true)
    expect(check({ a: 5, b: 'x' }, nested)).toBe(true)
    expect(check({ a: 9, b: 'x' }, nested)).toBe(false)
    expect(check({ a: 8, b: 'y' }, nested)).toBe(true)
    expect(check({ a: 1 }, where('not.or', '(a.eq.1,a.eq.2)'))).toBe(false)
  })

  it('AC-14003.2: 끼운 표의 거르기는 따로 모은다', () => {
    const query = q('select=id,r!inner(day)&r.day=gte.2026-12-01&r.or=(day.eq.x,day.eq.y)&id=eq.1')
    expect(query.where).toHaveLength(1)
    expect(query.embedWhere.r).toHaveLength(2)
  })

  it.each([
    ['x', 'cs.{a}'],
    ['x', 'fts.a'],
    ['x', 'like(any).{a}'],
    ['x', 'match.a'],
    ['x', 'isdistinct.a'],
    ['x', 'a'],
    ['x', 'is.maybe'],
    ['x', 'in.a'],
    ['or', 'a.eq.1'],
    ['or', '(a.cs.1)'],
    ['r.order', 'day.asc'],
    ['r.limit', '1'],
  ])('AC-14003.2: 모르는 거르기 %s=%s는 던진다', (key, value) => {
    expect(() => where(key, value)).toThrow(BadQuery)
  })
})

describe('AC-14003.2 차례 · 자르기', () => {
  it('AC-14003.2: 여러 칸 차례, 빈 값은 오름이면 뒤 · 내림이면 앞, nullsfirst · nullslast를 따른다', () => {
    const rows = [{ a: 2, b: 'x' }, { a: null, b: 'y' }, { a: 1, b: 'z' }, { a: 2, b: 'a' }]
    const sorted = (order: string) => [...rows].sort(compareRows(q(`order=${order}`).order)).map((row) => `${row.a}${row.b}`)
    expect(sorted('a.asc,b.asc')).toEqual(['1z', '2a', '2x', 'nully'])
    expect(sorted('a.desc,b.desc')).toEqual(['nully', '2x', '2a', '1z'])
    expect(sorted('a.desc.nullslast,b')).toEqual(['2a', '2x', '1z', 'nully'])
    expect(sorted('a.asc.nullsfirst,b')[0]).toBe('nully')
  })

  it('AC-14003.2: offset · limit · on_conflict · columns를 읽고 이상한 값은 던진다', () => {
    expect(q('offset=10&limit=5')).toMatchObject({ offset: 10, limit: 5 })
    expect(q('')).toMatchObject({ offset: 0, limit: null, onConflict: null, columns: null })
    expect(q('on_conflict=hospital_id,day&columns="a","b"')).toMatchObject({ onConflict: ['hospital_id', 'day'], columns: ['a', 'b'] })
    expect(() => q('limit=x')).toThrow(BadQuery)
    expect(() => q('order=a.up')).toThrow(BadQuery)
  })

  it('AC-14003.2: 쉼표 나누기는 괄호와 따옴표 안을 건드리지 않는다', () => {
    expect(splitList('a,b(c,d),"e,f"')).toEqual(['a', 'b(c,d)', '"e,f"'])
  })
})
