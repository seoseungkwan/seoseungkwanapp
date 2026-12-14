import { describe, expect, it, vi } from 'vitest'
import { DEMO_HOSPITAL } from './mode'
import { collectPacks, PACKS } from './packs'
import { createStore, DemoError, openKeeper, type DemoStore } from './store'
import type { DemoPack, Row } from './types'
import { makeWorld } from './world'

// 체험 저장소(specs/demo design.md 4절): 처음 줄은 묶음이, 바뀐 줄만 sessionStorage에
const TODAY = '2026-12-14'

class Memory implements Storage {
  map = new Map<string, string>()
  full = false
  get length() {
    return this.map.size
  }
  key = (i: number) => [...this.map.keys()][i] ?? null
  getItem = (k: string) => this.map.get(k) ?? null
  removeItem = (k: string) => void this.map.delete(k)
  clear = () => this.map.clear()
  setItem = (k: string, v: string) => {
    if (this.full) throw new DOMException('가득 참', 'QuotaExceededError')
    this.map.set(k, v)
  }
}

const days = (n: number): Row[] => Array.from({ length: n }, (_, i) => ({ day: `2026-11-${String(i + 1).padStart(2, '0')}`, total: i, big: '가'.repeat(500) }))
const pack: DemoPack = {
  tables: () => ({
    sales_days: days(30),
    companies: [
      { id: 'c1', name: '가상의료상사', updated_at: '2026-12-01T00:00:00+00:00' },
      { id: 'c2', name: '샘플메디칼', updated_at: '2026-12-01T00:00:00+00:00' },
    ],
    people: [
      { id: 'p1', company_id: 'c1', name: '이○수' },
      { id: 'p2', company_id: 'c2', name: '박○희' },
    ],
    notes: [{ id: 'n1', person_id: 'p1' }],
  }),
  rules: {
    sales_days: { key: ['hospital_id', 'day'] },
    companies: { conflict: ['hospital_id', 'name'], cascade: [{ table: 'people', column: 'company_id' }] },
    people: { defaults: (w) => ({ joined: w.today, name: '이름 없음' }), touch: ['touched_at'], cascade: [{ table: 'notes', column: 'person_id' }] },
  },
}

const open = (storage: Storage | null, today = TODAY): DemoStore => {
  const world = makeWorld(today)
  const parts = collectPacks([pack], world)
  return createStore({ world, tables: parts.tables, rules: parts.rules, keeper: openKeeper(storage, today) })
}
const names = (db: DemoStore) => db.rows('companies').map((row) => row.name)

describe('AC-14004.1 더하기 · 고치기 · 지우기', () => {
  it('AC-14004.1: 처음 줄은 묶음에서 오고, 없는 표는 빈 표다', () => {
    const db = open(null)
    expect(db.rows('sales_days')).toHaveLength(30)
    expect(db.rows('sales_days')[0].hospital_id).toBe(DEMO_HOSPITAL.id)
    expect(db.rows('없는 표')).toEqual([])
  })

  it('AC-14004.1: 넣으면 빠진 칸을 DB처럼 채운다(id · 병원 · 시각 · 규칙의 기본값). 준 값은 null이라도 그대로다', () => {
    const db = open(null)
    const [made] = db.insert('people', [{ company_id: null }])
    expect(made.id).toMatch(/^[0-9a-f-]{36}$/)
    expect(made).toMatchObject({ company_id: null, hospital_id: DEMO_HOSPITAL.id, joined: TODAY, name: '이름 없음' })
    expect(made.created_at).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{6}\+00:00$/)
    expect(db.rows('people').at(-1)).toEqual(made)
  })

  it('AC-14004.1: 고치면 updated_at과 규칙의 touch 칸이 늘 앞선 값과 달라진다', () => {
    const db = open(null)
    const first = db.update('companies', (row) => row.id === 'c1', { name: '새이름상사' })[0]
    const second = db.update('companies', (row) => row.id === 'c1', { name: '또새이름' })[0]
    expect(first.updated_at).not.toBe('2026-12-01T00:00:00+00:00')
    expect(String(second.updated_at) > String(first.updated_at)).toBe(true)
    expect(db.update('people', (row) => row.id === 'p1', { name: '최○우' })[0].touched_at).toBeTruthy()
    expect(names(db)).toEqual(['또새이름', '샘플메디칼'])
  })

  it('AC-14004.1: 지우면 묶인 줄도 함께 지운다', () => {
    const db = open(null)
    expect(db.remove('companies', (row) => row.id === 'c1')).toHaveLength(1)
    expect(db.rows('people').map((row) => row.id)).toEqual(['p2'])
    expect(db.rows('notes')).toEqual([])
  })

  it('AC-14004.1: 겹치면 23505를 던지고 아무것도 바꾸지 않는다', () => {
    const db = open(null)
    const taken = () => db.insert('companies', [{ name: '새곳' }, { name: '샘플메디칼' }])
    expect(taken).toThrow(DemoError)
    try {
      taken()
    } catch (error) {
      expect((error as DemoError).code).toBe('23505')
    }
    expect(names(db)).toEqual(['가상의료상사', '샘플메디칼'])
    expect(() => db.update('companies', (row) => row.id === 'c1', { name: '샘플메디칼' })).toThrow(DemoError)
    expect(() => db.insert('people', [{ id: 'p1' }])).toThrow(DemoError)
  })

  it('AC-14004.1: 겹침 열쇠로 덮어쓰거나(merge) 넘어간다(ignore)', () => {
    const db = open(null)
    const on = ['hospital_id', 'day']
    expect(db.upsert('sales_days', [{ day: '2026-11-01', total: 999 }, { day: '2026-12-01', total: 1 }], { on, ignore: false })).toHaveLength(2)
    expect(db.rows('sales_days')).toHaveLength(31)
    expect(db.rows('sales_days')[0]).toMatchObject({ total: 999, big: '가'.repeat(500) })
    expect(db.upsert('sales_days', [{ day: '2026-11-01', total: 5 }], { on, ignore: true })).toEqual([])
    expect(db.rows('sales_days')[0].total).toBe(999)
    // 겹침 열쇠를 말하지 않으면 규칙의 conflict → key
    db.upsert('companies', [{ name: '샘플메디칼', memo: '적음' }], { on: null, ignore: false })
    expect(db.rows('companies')[1]).toMatchObject({ id: 'c2', memo: '적음' })
  })

  it('AC-14004.1: 돌려준 배열을 고쳐도 저장되지 않고, 줄은 얼어 있다', () => {
    const db = open(null)
    db.rows('companies').pop()
    expect(db.rows('companies')).toHaveLength(2)
    expect(() => {
      db.rows('companies')[0].name = '몰래'
    }).toThrow(TypeError)
  })
})

describe('AC-14004.2 새로 고쳐도 그대로', () => {
  it('AC-14004.2: 바뀐 줄만 적고, 다시 켜면 처음 줄 위에 얹는다(더한 줄은 뒤, 고친 줄은 제자리)', () => {
    const storage = new Memory()
    const db = open(storage)
    db.insert('companies', [{ id: 'c9', name: '새거래처' }])
    db.update('companies', (row) => row.id === 'c1', { name: '고친상사' })
    db.remove('companies', (row) => row.id === 'c2')
    db.update('sales_days', (row) => row.day === '2026-11-03', { total: 77 })
    db.set('연결', { on: true })
    const saved = [...storage.map.entries()].filter(([key]) => key.includes('sales_days'))
    expect(saved).toHaveLength(1)
    expect(saved[0][0].startsWith('ssk-demo:')).toBe(true)
    expect(saved[0][1].length).toBeLessThan(2_000) // 서른 날을 통째로 적지 않는다

    const again = open(storage)
    expect(names(again)).toEqual(['고친상사', '새거래처'])
    expect(again.rows('people').map((row) => row.id)).toEqual(['p1'])
    expect(again.rows('sales_days')[2].total).toBe(77)
    expect(again.get('연결')).toEqual({ on: true })
    // 이어서 더해도 앞에 더한 것과 섞이지 않는다
    again.insert('companies', [{ name: '하나더' }])
    expect(names(open(storage))).toEqual(['고친상사', '새거래처', '하나더'])
    again.remove('companies', (row) => row.id === 'c9')
    expect(names(open(storage))).toEqual(['고친상사', '하나더'])
  })

  it('AC-14004.2: 날짜가 바뀌었으면 버리고 새로 시작한다. 체험 것이 아닌 열쇠는 건드리지 않는다', () => {
    const storage = new Memory()
    storage.setItem('남의 것', '그대로')
    open(storage).insert('companies', [{ name: '어제것' }])
    const next = open(storage, '2026-12-15')
    expect(names(next)).toEqual(['가상의료상사', '샘플메디칼'])
    expect(storage.getItem('남의 것')).toBe('그대로')
  })

  it('AC-14004.2: 적힌 글이 깨졌으면 처음 줄로 시작한다', () => {
    const storage = new Memory()
    open(storage).insert('companies', [{ name: '새곳' }])
    for (const key of storage.map.keys()) if (key.includes('companies')) storage.map.set(key, '{깨짐')
    expect(names(open(storage))).toEqual(['가상의료상사', '샘플메디칼'])
  })
})

describe('AC-14004.3 저장 자리가 막힘', () => {
  it('AC-14004.3: 가득 차면 화면은 성공하고 그 창에서는 남는다', () => {
    const storage = new Memory()
    const db = open(storage)
    storage.full = true
    db.insert('companies', [{ name: '메모리에만' }])
    db.set('값', 1)
    expect(names(db)).toContain('메모리에만')
    expect(db.get('값')).toBe(1)
  })

  it('AC-14004.3: 한 표가 아주 커도 다른 표가 적을 자리를 다 쓰지 않는다', () => {
    const storage = new Memory()
    const db = open(storage)
    db.insert('sales_days', [{ day: '2026-12-14', big: '가'.repeat(3_000_000) }])
    db.insert('companies', [{ name: '작은 것' }])
    expect([...storage.map.values()].reduce((sum, text) => sum + text.length, 0)).toBeLessThan(10_000)
    expect(db.rows('sales_days')).toHaveLength(31)
    expect(names(open(storage))).toContain('작은 것')
  })

  it('AC-14004.3: 저장소가 없거나 쓸 때마다 던져도 된다', () => {
    const broken = new Proxy({} as Storage, {
      get() {
        throw new DOMException('막힘', 'SecurityError')
      },
    })
    for (const storage of [null, broken]) {
      const db = open(storage)
      db.insert('companies', [{ name: '새곳' }])
      expect(names(db)).toContain('새곳')
    }
  })
})

describe('AC-14004.1 묶음 모으기', () => {
  it('AC-14004.1: 같은 표 · 규칙 · 함수 · 명령 · 주소 · 파일을 두 묶음이 등록하면 이름을 대고 던진다', () => {
    const world = makeWorld(TODAY)
    const both = (a: DemoPack, b: DemoPack = a) => () => collectPacks([a, b], world)
    expect(both({ tables: () => ({ t1: [] }) })).toThrow(/t1/)
    expect(both({ rules: { t2: {} } })).toThrow(/t2/)
    expect(both({ rpc: { f1: () => null } })).toThrow(/f1/)
    expect(both({ bit: { 'claim.dates': () => ({ small: {} }) } })).toThrow(/claim\.dates/)
    expect(both({ ai: { '/api/ai/forms': () => new Response() } })).toThrow(/api\/ai\/forms/)
    expect(both({ files: () => ({ 'b/1': { name: 'a', type: 'b', body: '' } }) })).toThrow(/b\/1/)
    expect(both({ tables: () => ({ t1: [] }) }, { tables: () => ({ t2: [] }) })).not.toThrow()
  })

  it('AC-14004.1: 표를 getter로 주면 처음 읽을 때 한 번만 만든다', () => {
    const make = vi.fn(() => [{ id: 'a' }])
    const world = makeWorld(TODAY)
    const lazy: DemoPack = {
      tables: () => ({
        get heavy() {
          return make()
        },
      }),
    }
    const parts = collectPacks([lazy], world)
    const db = createStore({ world, tables: parts.tables, rules: parts.rules, keeper: openKeeper(null, TODAY) })
    expect(make).not.toHaveBeenCalled()
    db.rows('heavy')
    db.rows('heavy')
    expect(make).toHaveBeenCalledTimes(1)
  })

  it('AC-14004.1: 진짜 다섯 묶음은 서로 겹치지 않는다', () => {
    expect(PACKS).toHaveLength(5)
    expect(() => collectPacks(PACKS, makeWorld(TODAY))).not.toThrow()
  })
})

describe('AC-14004.1 DB 규칙 흉내: 쓰는 중이면 못 지움 · 둘째 겹침 열쇠 · 트리거', () => {
  const rulesPack: DemoPack = {
    tables: () => ({
      cats: [
        { id: 'k1', name: '주사제' },
        { id: 'k2', name: '소모품' },
      ],
      items: [{ id: 'i1', cat_id: 'k1', code: 'A1', name: '가상주사액', qty: 3 }],
      moves: [],
    }),
    rules: {
      cats: { restrict: [{ table: 'items', column: 'cat_id' }] },
      items: {
        conflict: ['hospital_id', 'name'],
        unique: [['hospital_id', 'code']],
        before: (row, old) => {
          if (Number(row.qty) < 0) throw new DemoError('23514', 'qty')
          return { ...row, changes: old === null ? 0 : Number(old.changes ?? 0) + 1 }
        },
      },
      moves: {
        after: ({ now, old }, db) => {
          const id = (now ?? old)?.item_id
          const by = Number(now?.qty ?? 0) - Number(old?.qty ?? 0)
          db.update('items', (row) => row.id === id, { qty: Number(db.rows('items').find((row) => row.id === id)?.qty) + by })
        },
      },
    },
  }
  const start = () => {
    const world = makeWorld(TODAY)
    const parts = collectPacks([rulesPack], world)
    return createStore({ world, tables: parts.tables, rules: parts.rules, keeper: openKeeper(null, TODAY) })
  }
  const codeOf = (work: () => unknown) => {
    try {
      work()
    } catch (error) {
      return error instanceof DemoError ? error.code : error
    }
    return null
  }

  it('AC-14004.1: 다른 줄이 쓰는 줄은 23503으로 막고 아무것도 지우지 않는다', () => {
    const db = start()
    expect(codeOf(() => db.remove('cats', () => true))).toBe('23503')
    expect(db.rows('cats')).toHaveLength(2)
    expect(codeOf(() => db.remove('cats', (row) => row.id === 'k2'))).toBeNull()
    expect(db.rows('cats').map((row) => row.id)).toEqual(['k1'])
  })

  it('AC-14004.1: 둘째 겹침 열쇠도 23505다', () => {
    const db = start()
    expect(codeOf(() => db.insert('items', [{ name: '다른 이름', code: 'A1' }]))).toBe('23505')
    expect(codeOf(() => db.insert('items', [{ name: '다른 이름', code: 'A2', qty: 1 }]))).toBeNull()
  })

  it('AC-14004.1: before는 넣고 고칠 때 줄을 바꾸거나 막고, 막으면 하나도 안 바뀐다', () => {
    const db = start()
    expect(db.update('items', () => true, { qty: 5 })[0]).toMatchObject({ qty: 5, changes: 1 })
    expect(codeOf(() => db.update('items', () => true, { qty: -1 }))).toBe('23514')
    expect(db.rows('items')[0]).toMatchObject({ qty: 5, changes: 1 })
    expect(db.upsert('items', [{ name: '가상주사액', qty: 7 }], { on: ['hospital_id', 'name'], ignore: false })[0]).toMatchObject({ qty: 7, changes: 2 })
  })

  it('AC-14004.1: after는 넣기 · 고치기 · 지우기 뒤에 다른 표를 고친다', () => {
    const db = start()
    const qty = () => db.rows('items')[0].qty
    const [move] = db.insert('moves', [{ item_id: 'i1', qty: 10 }])
    expect(qty()).toBe(13)
    db.update('moves', (row) => row.id === move.id, { qty: 4 })
    expect(qty()).toBe(7)
    db.remove('moves', (row) => row.id === move.id)
    expect(qty()).toBe(3)
  })
})
