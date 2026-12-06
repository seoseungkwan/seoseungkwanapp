import { describe, expect, it } from 'vitest'
import type { BoardCtx, CardModel, GoalsData, ItemId, RatesData, Viz } from '@/types/statsBoard'
import { collectAll } from '../collect'
import { PEOPLE_DOCTORS_5, PEOPLE_PERIODS, peopleSources } from '../fixtures/people'
import { SKIP_DOCTORS, skipBoard } from '../fixtures/skip'
import { BOARD_ITEMS, itemsOf } from '../registry'
import { cardModel } from './index'

// 원장님 체크 칸 — 모든 카드 모델(spec stats-board AC-10044.4 · AC-10044.5, design.md §28).
// 원장님 탭 · 재방문 탭의 원장님 카드 17장 자료를 모두 채운 시험 자료(원장님 셋)로 registry의 모든 카드 모델을 skip 없음 · 뺌으로 그려
// 뺌 쪽 결과 JSON 어디에도 뺀 이름이 없고(없음 쪽에는 17장마다 있다), 병원 숫자 · 합계 줄 · 원장님별로 나누지 않는 카드는 그대로인지 본다

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DOCTOR_CARDS: readonly ItemId[] = ['c24', 'c50', 'c51', 'c52', 'c53a', 'c53b', 'c53c', 'c53d', 'c54', 'c55', 'c56', 'c57', 'c58', 'c59', 'c60', 'c34', 'c39']
const TOTAL_ROWS = new Set(['합계', '병원 전체', '전체'])

const data = skipBoard()
type Ok = Extract<CardModel, { kind: 'ok' }>
type HBars = Extract<Viz, { kind: 'hbars' }>

function run(skip?: readonly string[]): Map<ItemId, CardModel> {
  const ctx: BoardCtx = skip === undefined ? ALL : { ...ALL, skip }
  return new Map(BOARD_ITEMS.map((item) => [item.id, cardModel(item, data, ctx)]))
}
const okOf = (models: Map<ItemId, CardModel>, id: ItemId): Ok => {
  const model = models.get(id)
  if (model?.kind !== 'ok') throw new Error(`${id} 카드가 그려지지 않았어요: ${JSON.stringify(model)}`)
  return model
}
/** 카드 안 모든 그림(viz · alt · 카드 안 탭) */
function vizes(model: Ok): Viz[] {
  const all: Viz[] = []
  const walk = (viz: Viz | null) => {
    if (viz === null) return
    all.push(viz)
    if (viz.kind === 'tabs') viz.tabs.forEach((tab) => walk(tab.viz))
  }
  walk(model.viz)
  walk(model.alt)
  return all
}
const hbarsOf = (model: Ok): HBars[] => vizes(model).filter((viz): viz is HBars => viz.kind === 'hbars')
const totalRows = (model: Ok) => model.table.rows.filter((row) => typeof row[0] === 'string' && TOTAL_ROWS.has(row[0]))

const BASE = run()
const SKIP_C = run(['원장 C'])
const SKIP_AC = run(['원장 A', '원장 C'])

describe('AC-10044.4 시험 자료', () => {
  it('AC-10044.4: 시험 자료는 원장님이 셋 이상이고 원장님 카드 17장이 모두 숫자로 그려지며, 뺄 이름(원장 A · 원장 C)이 17장마다 있다', () => {
    expect(SKIP_DOCTORS.length).toBeGreaterThanOrEqual(3)
    expect(data.clinic.doctors.map((doctor) => doctor.name)).toEqual(SKIP_DOCTORS.map((doctor) => doctor.name))
    for (const id of DOCTOR_CARDS) {
      const text = JSON.stringify(okOf(BASE, id))
      expect(text, id).toContain('원장 A')
      expect(text, id).toContain('원장 C')
    }
  })
})

describe('AC-10044.4 뺀 이름은 어느 카드 모델에도 없다', () => {
  it('AC-10044.4: 한 분(원장 C)을 빼면 registry 모든 카드 모델 결과 JSON에 그 이름이 없다', () => {
    const left = BOARD_ITEMS.filter((item) => JSON.stringify(SKIP_C.get(item.id)).includes('원장 C')).map((item) => item.id)
    expect(left).toEqual([])
  })

  it('AC-10044.4: 두 분(원장 A · 원장 C)을 빼면 두 이름 모두 없고, 원장님 카드 17장은 그대로 숫자로 그려진다', () => {
    const left = BOARD_ITEMS.filter((item) => /원장 [AC]/.test(JSON.stringify(SKIP_AC.get(item.id)))).map((item) => item.id)
    expect(left).toEqual([])
    for (const id of DOCTOR_CARDS) expect(SKIP_AC.get(id)?.kind, id).toBe('ok')
  })

  it('AC-10044.4: skip이 빈 목록이면 모든 카드가 skip 없음과 같다', () => {
    const none = run([])
    for (const item of BOARD_ITEMS) expect(none.get(item.id), item.id).toEqual(BASE.get(item.id))
  })
})

describe('AC-10044.5 병원 숫자는 그대로', () => {
  it('AC-10044.5: 원장님별로 나누지 않는 카드의 모델 결과는 skip 있음 · 없음이 같다', () => {
    for (const item of BOARD_ITEMS.filter((one) => !DOCTOR_CARDS.includes(one.id))) {
      expect(SKIP_C.get(item.id), item.id).toEqual(BASE.get(item.id))
      expect(SKIP_AC.get(item.id), item.id).toEqual(BASE.get(item.id))
    }
  })

  it("AC-10044.5: 원장님 카드의 '합계' · '병원 전체' · '전체' 줄과 병원 숫자(큰 숫자 · 병원 전체 글)는 뺀 원장님까지 다 센 값 그대로다", () => {
    for (const skipped of [SKIP_C, SKIP_AC]) {
      for (const id of DOCTOR_CARDS) {
        const base = okOf(BASE, id)
        const now = okOf(skipped, id)
        expect(totalRows(now), id).toEqual(totalRows(base))
        expect(now.num, id).toEqual(base.num)
        expect(now.delta, id).toEqual(base.delta)
      }
      expect(okOf(skipped, 'c50').compare).toBe(okOf(BASE, 'c50').compare)
      expect(okOf(skipped, 'c59').compare).toBe(okOf(BASE, 'c59').compare)
      expect(okOf(skipped, 'c34').phrase).toBe(okOf(BASE, 'c34').phrase)
      expect(okOf(skipped, 'c34').compare).toBe(okOf(BASE, 'c34').compare)
      expect(okOf(skipped, 'c39').phrase).toBe(okOf(BASE, 'c39').phrase)
    }
    // 합계 줄이 실제로 있는 카드(50 · 51 · 55 · 58 · 34 · 39)
    for (const id of ['c50', 'c51', 'c55', 'c58', 'c34', 'c39']) expect(totalRows(okOf(BASE, id)).length, id).toBeGreaterThan(0)
  })

  it("AC-10044.5: 매출 중 비율(몫)은 뺀 원장님까지 다 센 바탕 그대로다 — 남은 원장님 줄은 skip 없음의 그 줄과 같다", () => {
    const base = okOf(BASE, 'c50').table.rows
    for (const row of okOf(SKIP_C, 'c50').table.rows) expect(base, String(row[0])).toContainEqual(row)
  })

  it('AC-10050.2 · AC-10044.5: 24 가로 막대는 뺀 원장님 줄이 없고, 글 p는 다 센 신환 합으로 나누며(남은 줄 글 그대로), max는 빼기 전 가장 큰 값이다', () => {
    const bars = (models: Map<ItemId, CardModel>) => {
      const viz = okOf(models, 'c24').viz
      if (viz?.kind !== 'hbars') throw new Error('24는 가로 막대')
      return viz
    }
    const base = bars(BASE)
    expect(base.keepNames).toBe(true)
    expect(base.rows.every((row) => row.max === undefined)).toBe(true)
    // p = n ÷ 큰 숫자(뺀 원장님까지 다 센 신환 합)
    const total = okOf(BASE, 'c24').num!.value
    for (const row of base.rows) expect(row.text, row.label).toBe(`${row.value.toLocaleString('en-US')}명 · ${(Math.trunc((row.value / total) * 1000 + 1e-9) / 10).toFixed(1)}%`)
    const top = Math.max(...base.rows.map((row) => row.value))
    for (const [models, names] of [
      [SKIP_C, ['원장 C']],
      [SKIP_AC, ['원장 A', '원장 C']],
    ] as const) {
      const now = bars(models)
      const dropped = (label: string) => (names as readonly string[]).includes(label)
      expect(base.rows.filter((row) => dropped(row.label)).length).toBe(names.length)
      expect(now.keepNames).toBe(true)
      expect(now.rows).toEqual(base.rows.filter((row) => !dropped(row.label)).map((row) => ({ ...row, max: top })))
    }
  })

  it('AC-10044.5: max가 없는 원장님 가로 막대(56 · 58 · 39 원장님별)는 skip이 있으면 빼기 전 가장 큰 값을 max로 둔다', () => {
    const doctorBars = (model: Ok) => hbarsOf(model).filter((viz) => viz.rows.some((row) => SKIP_DOCTORS.some((doctor) => doctor.name === row.label)))
    for (const id of ['c56', 'c58', 'c39']) {
      const base = doctorBars(okOf(BASE, id))
      expect(base.length, id).toBe(1)
      expect(base[0]!.rows.every((row) => row.max === undefined), id).toBe(true)
      const top = Math.max(...base[0]!.rows.map((row) => row.value))
      const now = doctorBars(okOf(SKIP_C, id))
      expect(now.length, id).toBe(1)
      expect(now[0]!.rows.length, id).toBe(base[0]!.rows.length - 1)
      expect(now[0]!.rows.every((row) => row.max === top), id).toBe(true)
      // 남은 막대 값은 그대로
      for (const row of now[0]!.rows) expect(base[0]!.rows.find((one) => one.label === row.label)?.value, `${id} ${row.label}`).toBe(row.value)
    }
  })

  // 53a도 같은 비율 막대(rateBar)이지만 이 시험 자료에는 30일이 다 지난 달이 없어 선만 그린다
  it('AC-10044.5 · AC-10050.9: 이미 max가 있는 비율 막대(59 · 52 · 53c)는 그대로 max 100이다(55는 막대가 아닌 특수 부품)', () => {
    for (const id of ['c59', 'c52', 'c53c']) {
      const bars = hbarsOf(okOf(SKIP_C, id))
      expect(bars.length, id).toBeGreaterThan(0)
      for (const viz of bars) expect(viz.rows.every((row) => row.max === 100), id).toBe(true)
    }
    // 원장님 아닌 막대(39 치료별)는 skip이 있어도 그대로
    const groupTab = (models: Map<ItemId, CardModel>) => {
      const viz = okOf(models, 'c39').viz
      return viz?.kind === 'tabs' ? viz.tabs.find((tab) => tab.name === '치료별') : undefined
    }
    expect(groupTab(SKIP_C)).toEqual(groupTab(BASE))
  })
})

describe('AC-10050.9 · AC-10050.10 원장님 탭 특수 부품 자료도 뺀 원장님 없이 · 병원 숫자 그대로', () => {
  it('AC-10050.9 · AC-10044.5: 55 탭 그림은 특수 부품 c55:rates이고, 병원 전체 줄은 skip과 상관없이 같으며 뺀 원장님 줄이 없다', () => {
    const parts = (models: Map<ItemId, CardModel>) => {
      const viz = okOf(models, 'c55').viz
      if (viz?.kind !== 'tabs') throw new Error('55는 묶음 탭')
      return viz.tabs.map((tab) => {
        if (tab.viz.kind !== 'custom') throw new Error(`55 ${tab.name} 탭은 특수 부품`)
        expect(tab.viz.key).toBe('c55:rates')
        return { data: tab.viz.data as RatesData, fallback: tab.viz.fallback }
      })
    }
    const base = parts(BASE)
    expect(base.length).toBeGreaterThan(0)
    for (const [models, names] of [
      [SKIP_C, ['원장 C']],
      [SKIP_AC, ['원장 A', '원장 C']],
    ] as const) {
      const now = parts(models)
      expect(now.length).toBe(base.length)
      now.forEach((part, t) => {
        const was = base[t]!
        expect(part.data.rows.at(-1)!.name).toBe('병원 전체')
        expect(part.data.rows.filter((row) => row.total)).toEqual(was.data.rows.filter((row) => row.total))
        expect(part.fallback.rows.at(-1)).toEqual(was.fallback.rows.at(-1))
        expect(part.data.rows.map((row) => row.name)).toEqual(was.data.rows.map((row) => row.name).filter((name) => !(names as readonly string[]).includes(name)))
      })
    }
  })

  it('AC-10050.11 · AC-10050.10: 60은 목표 있는 보이는 원장님 두 분 이상이면 c60:goals(뺀 분 줄 없음), 한 분만 보이면 목표 막대', () => {
    const goals = (models: Map<ItemId, CardModel>) => {
      const viz = okOf(models, 'c60').viz
      if (viz?.kind !== 'custom' || viz.key !== 'c60:goals') throw new Error(`60은 c60:goals: ${JSON.stringify(viz)}`)
      return viz.data as GoalsData
    }
    expect(goals(BASE).rows.map((row) => row.name)).toEqual(['원장 A', '원장 B', '원장 C'])
    expect(goals(SKIP_C).rows.map((row) => row.name)).toEqual(['원장 A', '원장 B'])
    expect(okOf(SKIP_AC, 'c60').viz?.kind).toBe('progress')
  })
})

describe('AC-10050.11 원장님 다섯 분 문턱은 보이는 원장님으로 센다', () => {
  const FIVE = collectAll(peopleSources(PEOPLE_PERIODS.last, { doctors: PEOPLE_DOCTORS_5 }))
  const NAMES = PEOPLE_DOCTORS_5.map((doctor) => doctor.name)
  const PEOPLE = itemsOf('people')
  const runFive = (skip?: readonly string[]) => new Map(PEOPLE.map((item) => [item.id, cardModel(item, FIVE, skip === undefined ? ALL : { ...ALL, skip })]))
  /** 카드 안 그림 종류(탭이면 탭 안 그림들) */
  const kinds = (model: Ok) => vizes(model).filter((viz) => viz.kind !== 'tabs').map((viz) => viz.kind)

  it('AC-10050.11 · AC-10050.7 · AC-10050.8: 원장님 다섯 분이면 57 · 54는 칸 색표, 한 분을 빼 네 분이 되면 선', () => {
    const all = runFive()
    const four = runFive([NAMES[0]!])
    for (const id of ['c57', 'c54'] as const) {
      const heat = kinds(okOf(all, id))
      expect(heat.length, id).toBeGreaterThan(0)
      expect(heat.every((kind) => kind === 'heat'), id).toBe(true)
      const lines = kinds(okOf(four, id))
      expect(lines.length, id).toBeGreaterThan(0)
      expect(lines.every((kind) => kind === 'lines'), id).toBe(true)
    }
  })

  it('AC-10050.11 · AC-10044.4: 원장님 다섯 분 자료에서 한 분 · 두 분을 빼면 원장님 탭 모든 카드 JSON(칸 색표 · 특수 부품 포함)에 그 이름이 없다', () => {
    const base = runFive()
    for (const skip of [[NAMES[0]!], [NAMES[0]!, NAMES[3]!]]) {
      const now = runFive(skip)
      for (const name of skip) {
        expect(PEOPLE.filter((item) => JSON.stringify(base.get(item.id)).includes(name)).length, name).toBeGreaterThan(0)
        expect(PEOPLE.filter((item) => JSON.stringify(now.get(item.id)).includes(name)).map((item) => item.id), name).toEqual([])
      }
    }
  })
})

describe('AC-10044.5 원장님끼리 견주는 글은 보이는 원장님끼리', () => {
  const EPSILON = 1e-9
  const trunc1 = (x: number) => Math.trunc(x * 10 + EPSILON) / 10

  it("AC-10044.5: 53c '100건당 차이'는 보이는 원장님 비율끼리의 차이다(한 분만 남으면 –)", () => {
    for (const [models, shown] of [
      [SKIP_C, 2],
      [SKIP_AC, 1],
    ] as const) {
      const table = okOf(models, 'c53c').table
      expect(table.head.length, '치료 묶음 + 보이는 원장님 + 100건당 차이').toBe(shown + 2)
      for (const row of table.rows) {
        const rates = row.slice(1, -1).flatMap((cell) => (typeof cell === 'string' && cell.endsWith('%') ? [Number.parseFloat(cell)] : []))
        const spread = rates.length < 2 ? '–' : `${trunc1(Math.max(...rates) - Math.min(...rates)).toFixed(1)}건`
        expect(row.at(-1), String(row[0])).toBe(spread)
      }
    }
  })

  it('AC-10044.5: 머리 글이 원장님을 견주는 카드(50 · 56 · 57 · 60 · 52 · 55)는 보이는 원장님 이름으로 고른다', () => {
    for (const id of ['c50', 'c56', 'c57', 'c60', 'c52', 'c55']) {
      const phrase = okOf(SKIP_AC, id).phrase
      expect(phrase, id).not.toBeNull()
      expect(phrase, id).toContain('원장 B')
    }
  })
})
