import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { injRates } from '@/components/stats/report/injRate'
import { compareYmd, monthRange } from '@/lib/analytics/dates'
import type { DoseRow, Per } from '@/types/stats'
import type { BoardCtx, CardModel, GoalsData, GroupPicks, RatesData, RxPick, Viz } from '@/types/statsBoard'
import type { SunapRates } from '@/types/sunap'
import type { UisCaps } from '@/types/uisMerge'
import { blankSources, collectAll, type BoardData, type BoardSources } from '../collect'
import type { PeopleInjGroup, PeopleOnceRow } from '../collect/people'
import { itemById, itemsOf } from '../registry'
import { PEOPLE_DOCTORS_10, PEOPLE_DOCTORS_5, PEOPLE_KEYS, PEOPLE_PERIODS, peopleSources } from '../fixtures/people'
import { cardModel, NOT_READY } from './index'
import { MODELS, type BlockData, type FuData, type SplitData } from './people'

// 원장님 탭 카드 모델 15개(spec stats-board REQ-10015 · REQ-10004 · REQ-10032 · REQ-10034 · REQ-10035). 숫자 · 이름은 모두 fixtures/people.ts의 지어낸 값이다

const LAST = PEOPLE_PERIODS.last
/** 치료사 묶음(d3) 카드 — 빠졌다(REQ-10032). 항목 목록(registry, TASK-30)에서 빠지기 전에도 이 시험은 그 일곱을 보지 않는다 */
const GONE = ['c61', 'c62', 'c63', 'c64', 'c65', 'c66', 'c67']
const ITEMS = itemsOf('people').filter((item) => !GONE.includes(item.id))
const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const ctxOf = (rx: RxPick): BoardCtx => ({ doc: null, rx, cmp: 'prev' })
const GROUP = ctxOf({ kind: 'group', key: PEOPLE_KEYS.도수 })
const CODE = ctxOf({ kind: 'code', code: 'DS060' })
const NOT_LOADED = {
  title: '이 기간 숫자가 아직 없어요',
  text: '비트 PC에서 [이 기간 불러오기]를 누르면 보여요. 다른 병원을 볼 때는 그 병원 비트 PC에서 웹앱을 열면 저장돼요.',
}
const NO_GROUPS = '처방 묶음이 아직 없어요. 처방 묶음을 만든 뒤 다시 불러오면 보여요.'
const SINGLE = '원장님이 한 분이라 나누어 볼 것이 없어요.'

const dataOf = (src: BoardSources = peopleSources(LAST)): BoardData => collectAll(src)
const model = (id: string, data: BoardData = dataOf(), ctx: BoardCtx = ALL): CardModel => MODELS[id]!(data, ctx)
function ok(m: CardModel) {
  if (m.kind !== 'ok') throw new Error(`ok가 아니다: ${JSON.stringify(m)}`)
  return m
}
function vizOf<K extends Viz['kind']>(viz: Viz | null, kind: K): Extract<Viz, { kind: K }> {
  if (viz === null || viz.kind !== kind) throw new Error(`${kind} 그림이 아니다: ${JSON.stringify(viz)}`)
  return viz as Extract<Viz, { kind: K }>
}
/** 53c 부품(c53c:split)의 [기간 합계] 그림 = 지금 묶음 탭 그림(stats-restore AC-17708.4) */
function splitTabs(m: CardModel): Extract<Viz, { kind: 'tabs' }> {
  const part = vizOf(ok(m).viz, 'custom')
  if (part.key !== 'c53c:split') throw new Error(`c53c:split이 아니다: ${part.key}`)
  return vizOf((part.data as SplitData).tabs, 'tabs')
}
/** slice 하나만 바꾼 자료 */
function withPeople(data: BoardData, over: Partial<BoardData['slices']['people']>): BoardData {
  return { ...data, slices: { ...data.slices, people: { ...data.slices.people, ...over } } }
}
const pct = (v: number) => `${v.toFixed(1)}%`
/**
 * 53a 다시 온 간격 달 칸을 지어낸 값으로 바꾼 자료(시험 자료는 30일이 다 지난 날이 없다).
 * per = 달마다 [센 날, 30일 안에 다시 온 날] × 원장님(view.doctors 차례)
 */
function withInterval(src: BoardSources, per: Record<string, [number, number][]>): BoardSources {
  const view = src.doctorRx
  if (view?.kind !== 'ready') throw new Error('원장님 진료가 없다')
  const month = Object.entries(per).map(([key, cells]) => {
    const counted = cells.map(([n]) => n)
    const d30 = cells.map(([, n]) => n)
    return { key, value: { counted, d7: d30, d14: d30, d30, days: d30.map(() => 0) } }
  })
  const [base, ...rest] = view.bases
  const interval = { ...base!.interval, visit: { ...base!.interval.visit, month } }
  return { ...src, doctorRx: { ...view, bases: [{ ...base!, interval }, ...rest] } }
}

/** 어느 값에도 NaN · Infinity · undefined가 없고, 글에도 그 글자가 없다 */
function bad(value: unknown, path = '$'): string | null {
  if (value === undefined) return path
  if (typeof value === 'number') return Number.isFinite(value) ? null : path
  if (typeof value === 'string') return /NaN|undefined|Infinity/.test(value) ? `${path}: ${value}` : null
  if (Array.isArray(value)) {
    for (const [i, item] of value.entries()) {
      const found = bad(item, `${path}[${i}]`)
      if (found) return found
    }
    return null
  }
  if (typeof value === 'object' && value !== null) {
    for (const [key, item] of Object.entries(value)) {
      const found = bad(item, `${path}.${key}`)
      if (found) return found
    }
  }
  return null
}

describe('AC-10015.6 · AC-10032.1 치료사 카드(61~67)는 없고 원장님 탭은 15개다', () => {
  it('AC-10015.6 · AC-10032.1: 61~67 모델이 없고, MODELS 열쇠 15개 = 항목 목록 people(61~67 뺌)', () => {
    for (const id of GONE) expect(MODELS[id], id).toBeUndefined()
    expect(Object.keys(MODELS)).toHaveLength(15)
    expect(Object.keys(MODELS).sort()).toEqual(ITEMS.map((item) => item.id).sort())
  })
})

// 표 칸 · 그림 글 · 한 줄 글에서 소수 없는 비율 글('50%')을 찾는다. 비교 한 줄(compare)은 보지 않는다
const WHOLE_PCT = /(^|[^\d.,])[\d,]+%/
function wholePcts(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return WHOLE_PCT.test(value) ? [`${path}=${value}`] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => wholePcts(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => wholePcts(item, `${path}.${key}`))
  return []
}

describe('AC-10015.1 비율 글은 늘 소수 첫째 자리까지다', () => {
  it('AC-10015.1: 15개 × 기간 셋에서 표 칸 · 그림 글 · 한 줄 글에 소수 없는 비율("50%")이 없다', () => {
    const found = Object.values(PEOPLE_PERIODS).flatMap((period) => {
      const data = dataOf(peopleSources(period))
      return ITEMS.flatMap((item) => {
        const m = cardModel(item, data, ALL)
        return m.kind === 'ok' ? wholePcts({ phrase: m.phrase, table: m.table, viz: m.viz, alt: m.alt }, `${item.id} ${period.key}`) : []
      })
    })
    expect(found).toEqual([])
  })
})

describe('AC-10004.7 15개 × 기간 셋 × 거르기 셋에 NaN · undefined · Infinity가 없다', () => {
  const periods = Object.entries(PEOPLE_PERIODS)
  const filters: [string, BoardCtx][] = [
    ['전체', ALL],
    ['묶음', GROUP],
    ['코드', CODE],
  ]
  it.each(periods)('AC-10004.7: %s 기간', (_key, period) => {
    const data = dataOf(peopleSources(period))
    for (const [name, ctx] of filters) {
      for (const item of ITEMS) {
        const m = cardModel(item, data, ctx)
        expect(m, `${item.id} ${name}`).not.toEqual(NOT_READY)
        expect(bad(m), `${item.id} ${name}`).toBeNull()
      }
    }
  })

  it('AC-10004.7: 자료가 없거나 옛 도우미 · 의사랑이어도 빈 자리 글만 나오고 NaN이 없다', () => {
    const sources: BoardSources[] = [
      blankSources(LAST),
      { ...peopleSources(LAST), helper: { version: '0.17.0', board: false } },
      { ...peopleSources(LAST), clinic: { name: '시험 의원', emr: 'uisarang', hours: null } },
    ]
    for (const src of sources) {
      const data = dataOf(src)
      for (const ctx of [ALL, GROUP, CODE]) {
        for (const item of ITEMS) {
          const m = cardModel(item, data, ctx)
          expect(m, item.id).not.toEqual(NOT_READY)
          expect(bad(m), item.id).toBeNull()
        }
      }
    }
  })
})

describe('AC-10015.1 이미 있는 카드의 숫자는 지금 셈과 같다', () => {
  it('AC-10015.1 · AC-10034.3: 50 원장님별 환자·매출 표 = 고친 doctorStats 줄(환자 명 · 내원 건 · 매출 만원) + 합계, 위 칸용 원장님 매출 stat4', () => {
    const src = peopleSources(LAST)
    const doctors = src.bit!.doctors
    if (doctors.kind !== 'table') throw new Error('표가 아니다')
    const m = ok(model('c50', dataOf(src)))
    expect(m.table.head).toEqual(['원장님', '환자', '신환', '내원', '매출', '한 번 평균 진료비', '매출 중 비율'])
    expect(m.table.rows.map((row) => row[0])).toEqual([...doctors.rows.map((row) => row.label), '합계'])
    const a = doctors.rows.find((row) => row.label === '원장 A')!
    expect(m.table.rows.find((row) => row[0] === '원장 A')).toEqual([
      '원장 A',
      `${a.patients.toLocaleString('en-US')}명`,
      `${a.newPatients}명`,
      `${a.visits.toLocaleString('en-US')}건`,
      `${Math.trunc(a.amount / 10000).toLocaleString('en-US')}만원`,
      `${a.perVisit!.toLocaleString('en-US')}원`,
      `${(Math.round(a.share! * 1000) / 10).toFixed(1)}%`,
    ])
    const stat = vizOf(m.alt, 'stat4')
    expect(stat.cells.map((cell) => cell.label)).toEqual(['원장 A', '원장 B'])
    expect(stat.cells[0]!.num).toEqual({ value: Math.trunc(a.amount / 10000), unit: '만원', digits: 0 })
  })

  it('AC-10015.1: 50 · 24는 처방 거르기를 따른다(그 묶음 받은 날의 원장님 합계)', () => {
    const src = peopleSources(LAST)
    const rx = src.totals!.people!.rx[PEOPLE_KEYS.도수]!
    const m50 = ok(model('c50', dataOf(src), GROUP))
    expect(m50.table.rows.slice(0, -1).map((row) => row[0])).toEqual(rx.map((row) => row.name))
    const m24 = ok(model('c24', dataOf(src), GROUP))
    expect(m24.num).toEqual({ value: rx.reduce((sum, row) => sum + row.newPatients, 0), unit: '명', digits: 0 })
    const all24 = ok(model('c24', dataOf(src)))
    const doctors = src.bit!.doctors
    if (doctors.kind !== 'table') throw new Error('표가 아니다')
    expect(all24.num).toEqual({ value: doctors.total.newPatients, unit: '명', digits: 0 })
  })

  it('AC-10015.1 · AC-10034.3: 55 여러 묶음 치료율 = 지금 report/injRate 셈(묶음마다 신환 · 재진 치료율)', () => {
    const data = dataOf()
    const m = ok(model('c55', data))
    const inj = data.slices.people.inj!
    const picked = ['주사', '도수'].map((name) => inj.find((row) => row.name === name)!)
    const view = injRates(
      { month: picked[0]!.sum, previous: null, fates: [], fees: null },
      picked.map((row) => ({ name: row.name, month: row.sum })),
      { hospitalName: '', groupName: picked[0]!.name, loadedOn: '', note: '' },
    )
    expect(m.table.head.slice(0, 5)).toEqual(['원장님', '신환 중 주사', '재진 중 주사', '신환 중 도수', '재진 중 도수'])
    expect(m.table.rows.map((row) => row.slice(0, 5))).toEqual(view.rows.map((row) => [row.name, ...row.cells.slice(0, 4).map((cell) => cell.text)]))
  })

  it('AC-10015.1: 53c 원장님별 처방 비교는 줄 열쇠 group:<열쇠>를 내고, 묶음을 거르면 그 줄이 맨 위', () => {
    const all = ok(model('c53c'))
    expect(all.table.rowKeys).toContain(`group:${PEOPLE_KEYS.주사}`)
    const picked = ok(model('c53c', dataOf(), GROUP))
    expect(picked.table.rowKeys![0]).toBe(`group:${PEOPLE_KEYS.도수}`)
    const code = ok(model('c53c', dataOf(), CODE))
    expect(code.table.rowKeys![0]).toBe('code:DS060')
  })

  it('AC-10015.1 · AC-10050.5: 53b · 53d는 원장님 줄 만들기 부품(custom)으로 감싸고 받는 HTML용 표(원장님이 줄)를 같이 낸다', () => {
    const data = dataOf()
    const doctors = data.slices.people.doctorRx!.view.doctors
    const fresh = vizOf(ok(model('c53b', data)).viz, 'custom')
    expect(fresh.key).toBe('c53b:lines')
    expect(fresh.fallback.head).toEqual(['원장님', '7일 안', '14일 안', '30일 안'])
    expect(fresh.fallback.rows.map((row) => row[0])).toEqual(doctors)
    const dose = vizOf(ok(model('c53d', data)).viz, 'custom')
    expect(dose.key).toBe('c53d:lines')
  })

  it('AC-10015.1 · AC-10050.3: 52 1회 신환은 줄면 좋은 카드라 표가 원장님마다 최근 6달 비율', () => {
    const m = ok(model('c52'))
    expect(m.table.head).toEqual(['원장님', '6월', '7월', '8월', '9월', '10월', '11월'])
    expect(m.table.rows.map((row) => row[0])).toEqual(['원장 A', '원장 B'])
  })
})

describe('AC-10015.2 원장님이 한 분이면 지금처럼 한 줄', () => {
  it('AC-10015.2: 원장님 카드는 큰 숫자 없이 `원장님 한 분` 한 줄', () => {
    const src = peopleSources(LAST)
    const data = dataOf({ ...src, bit: { ...src.bit!, doctors: { kind: 'single' } } })
    for (const id of ['c24', 'c50', 'c56', 'c53c']) {
      const m = ok(model(id, data))
      expect(m.num, id).toBeNull()
      expect(m.phrase, id).toBe('원장님 한 분')
      expect(m.compare, id).toBe(SINGLE)
      expect(m.viz, id).toBeNull()
    }
  })
})

describe('AC-10015.3 오래 다니는 환자(58) · 시간대(57)', () => {
  it('AC-10015.3: 58 큰 숫자 = 오래 다니는 환자 수(명), 원장님마다 막대', () => {
    const src = peopleSources(LAST)
    const long = src.totals!.people!.long!
    const m = ok(model('c58', dataOf(src)))
    expect(m.num).toEqual({ value: long.n, unit: '명', digits: 0 })
    expect(vizOf(m.viz, 'hbars').rows.map((row) => [row.label, row.value])).toEqual(long.docs.map((doc) => [doc.name, doc.n]))
  })

  it('AC-10015.3: 58 최근 6달을 다 불러오지 않았으면 빈 자리', () => {
    const m = model('c58', dataOf(peopleSources(LAST, { longShort: true })))
    expect(m).toEqual({ kind: 'empty', note: { title: '', text: '최근 6달을 불러오면 셀 수 있어요.' } })
  })

  it('AC-10015.3 · AC-10035.2: 57 선 = 원장님마다 한 줄, x = {h}시, 값 = 그 시 접수 ÷ 그 원장님 진료한 날(소수 첫째 자리 버림)', () => {
    const src = peopleSources(LAST)
    const hours = src.totals!.people!.hours
    const m = ok(model('c57', dataOf(src)))
    const lines = vizOf(m.viz, 'lines')
    expect(lines.labels).toEqual(['9시', '10시', '11시', '12시', '13시', '14시', '15시', '16시', '17시', '18시'])
    expect(lines.unit).toBe('건')
    const a = hours.docs.find((row) => row.name === '원장 A')!
    const line = (viz: typeof lines, name: string) => viz.series.find((s) => s.name === name)!.values
    expect(line(lines, '원장 A')).toEqual(a.cells.map((n) => Math.trunc((n / a.days) * 10 + 1e-9) / 10))
    // 표는 그대로 모든 숫자
    expect(m.table.head).toEqual(['원장님', ...lines.labels])
    const rx = ok(model('c57', dataOf(src), GROUP))
    const rxA = hours.rx[PEOPLE_KEYS.도수]!.find((row) => row.name === '원장 A')!
    expect(line(vizOf(rx.viz, 'lines'), '원장 A')).toEqual(rxA.cells.map((n) => Math.trunc((n / a.days) * 10 + 1e-9) / 10))
  })
})

describe('AC-10015.4 원장님별 매출 중 비급여 비율(59)', () => {
  it('AC-10015.4: 원장님마다 비급여 합 ÷ 매출(%, 소수 첫째 자리 버림)', () => {
    const src = peopleSources(LAST)
    const docs = src.totals!.people!.docs.filter((doc) => doc.name !== '진료의 미지정')
    const m = ok(model('c59', dataOf(src)))
    const bars = vizOf(m.viz, 'hbars')
    expect(bars.rows.map((row) => [row.label, row.value])).toEqual(
      docs.map((doc) => [doc.name, Math.trunc((doc.nonPay! / doc.amount!) * 1000 + 1e-9) / 10]),
    )
    expect(bars.rows[0]!.text).toMatch(/^\d+\.\d%$/)
  })

  it('AC-10015.4: 0.18.0 미만 도우미면 `도우미를 업데이트하면 보여요`', () => {
    const src = peopleSources(LAST)
    expect(model('c59', dataOf({ ...src, helper: { version: '0.17.2', board: false } }))).toEqual({
      kind: 'empty',
      note: { title: '', text: '도우미를 업데이트하면 보여요' },
    })
    expect(model('c59', dataOf(peopleSources(LAST, { noNonPay: true })))).toEqual({ kind: 'empty', note: { title: '', text: '도우미를 업데이트하면 보여요' } })
  })
})

describe('AC-10015.5 원장님별 목표(60)', () => {
  it('AC-10015.5 · AC-10050.10: 보이는 원장님이 한 분이면 그 달 목표 대비 채운 막대(내원 건 · 신환 명 · 매출 만원)', () => {
    const src = peopleSources(LAST)
    const doc = src.months['2026-11']!.people!.docs.find((row) => row.name === '원장 A')!
    const m = ok(model('c60', dataOf(src), { ...ALL, skip: ['원장 B'] }))
    const progress = vizOf(m.viz, 'progress')
    expect(progress.rows.slice(0, 3)).toEqual([
      { label: '원장 A 내원', value: doc.visits, goal: 60, unit: '건' },
      { label: '원장 A 신환', value: doc.newPatients, goal: 8, unit: '명' },
      { label: '원장 A 매출', value: Math.trunc(doc.amount! / 10000), goal: 300, unit: '만원' },
    ])
  })

  it('AC-10015.5: 목표가 없으면 안내 한 줄만', () => {
    const src = peopleSources(LAST)
    expect(model('c60', dataOf({ ...src, server: { ...src.server, doctorGoals: [] } }))).toEqual({
      kind: 'empty',
      note: { title: '', text: '설정에서 원장님마다 달 목표를 적으면 채운 만큼 보여요.' },
    })
  })
})

describe('AC-10034.3 원장님 탭 글은 design.md §19-C 바꿀 글이다', () => {
  it('AC-10034.3: 56 하루 평균 매출 표 머리', () => {
    expect(ok(model('c56')).table.head).toEqual(['원장님', '진료한 날', '매출', '하루 평균 매출'])
  })

  it('AC-10034.3: 59 머리 글 `매출 중 비급여: …` · 꼬리 글 `병원 전체 {n}%` · 표 머리', () => {
    const m = ok(model('c59'))
    const bars = vizOf(m.viz, 'hbars')
    expect(m.phrase).toBe(`매출 중 비급여: ${bars.rows.map((row) => `${row.label} ${row.text}`).join(' · ')}`)
    expect(m.compare).toMatch(/^병원 전체 \d+\.\d%$/)
    expect(m.table.head).toEqual(['원장님', '비급여', '매출', '매출 중 비급여'])
  })

  it('AC-10034.3: 50 머리 글 `매출 {원장님} {n}만원 · …`(매출을 모르면 `내원 {원장님} {n}건 · …`)', () => {
    const m = ok(model('c50'))
    expect(m.phrase).toMatch(/^매출 원장 [AB] [\d,]+만원 · 원장 [AB] [\d,]+만원$/)
    const src = peopleSources(LAST)
    const doctors = src.bit!.doctors
    if (doctors.kind !== 'table') throw new Error('표가 아니다')
    // 매출을 모름 = 합계 한 번 평균 진료비가 null(doctorAmountsKnown)
    const unknown = { ...doctors, total: { ...doctors.total, perVisit: null } }
    const visits = ok(model('c50', dataOf({ ...src, bit: { ...src.bit!, doctors: unknown } })))
    expect(visits.table.rows[0]![4]).toBe('–')
    expect(visits.phrase).toMatch(/^내원 원장 [AB] [\d,]+건 · 원장 [AB] [\d,]+건$/)
  })

  it('AC-10034.3: 51 표 머리 · 머리 글 `신환 중 Block 받은 비율: …` · 꼬리 글', () => {
    const m = ok(model('c51'))
    expect(m.table.head).toEqual(['원장님', '내원', '신환', '90일초진', 'Block', '물리치료', '신환 중 Block', '90일초진 중 Block', 'Block 중 재진'])
    expect(m.phrase).toMatch(/^신환 중 Block 받은 비율: 원장 A \d+\.\d%/)
    expect(m.compare).toBe("괄호 안 %는 앞 네 칸은 내원 가운데, 뒤 세 칸은 칸 이름의 '중' 앞에 적힌 사람 가운데 비율이에요. 수납일지에서 고친 체크는 안 들어가요.")
  })

  it('AC-10034.3: 51 원장님 코드가 있는 줄이 없으면 머리 글이 없다(`비율:` 뒤가 비지 않게)', () => {
    const data = dataOf(peopleSources(LAST))
    const sunap = data.slices.people.sunap
    if (sunap.state !== 'ready') throw new Error('수납일지 숫자가 아니다')
    const nameless = { ...data, slices: { ...data.slices, people: { ...data.slices.people, sunap: { ...sunap, rows: sunap.rows.map((row) => ({ ...row, code: null })) } } } }
    expect(ok(model('c51', nameless)).phrase).toBeNull()
  })

  it('AC-10034.3 · AC-10050.3: 52 머리 글 `{M월} 다시 안 온 신환: …` · 칸 `{n}% · {once}/{신환}명` · 꼬리 글', () => {
    const m = ok(model('c52'))
    expect(m.phrase).toMatch(/^\d+월 다시 안 온 신환: 원장 A \d+\.\d% · 원장 B \d+\.\d%$/)
    const cells = m.table.rows.flatMap((row) => row.slice(1)).filter((cell) => cell !== '–')
    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) expect(cell).toMatch(/^\d+\.\d% · [\d,]+\/[\d,]+명$/)
    expect(m.compare).toBe('신환 가운데 그 달 말일까지 다시 오지 않은 사람 비율이에요. 줄수록 좋아요.')
  })

  it('AC-10034.3: 60 표 머리 `목표 · 채운 비율 · 목표 숫자` · 꼬리 글 `{M월} 목표를 얼마나 채웠나`', () => {
    const m = ok(model('c60'))
    expect(m.table.head).toEqual(['목표', '채운 비율', '목표 숫자'])
    expect(m.compare).toBe('11월 목표를 얼마나 채웠나')
  })

  it('AC-10034.3: 53a 머리 글 `{M월} 30일 안에 다시 온 비율: …` · 꼬리 글 `{묶음} 받은 뒤 30일 안에 다시 온 비율이에요.`', () => {
    const data = dataOf(withInterval(peopleSources(LAST), { '2026-11': [
      [10, 3],
      [4, 1],
    ] }))
    const doctors = data.slices.people.doctorRx!.view.doctors
    const m = ok(model('c53a', data))
    expect(m.phrase).toBe(`11월 30일 안에 다시 온 비율: ${doctors[0]} 30.0% · ${doctors[1]} 25.0%`)
    const base = data.slices.people.doctorRx!.view.bases[0]!
    const name = data.clinic.groups.find((group) => group.key === base.key)!.name
    expect(m.compare).toBe(`${name} 받은 뒤 30일 안에 다시 온 비율이에요.`)
  })

  it('AC-10034.3 · AC-10050.5: 53b 머리 글 `30일 안에 다시 온 신환: …` · 칸 `{n}% · {cohort}명 중 {within}명` · 줄이 없을 때 안내 글', () => {
    const m = ok(model('c53b'))
    expect(m.phrase).toMatch(/^30일 안에 다시 온 신환: |^30일이 다 지난 신환이 없어 아직 셀 수 없어요$/)
    const cells = m.table.rows.flatMap((row) => row.slice(1)).filter((cell) => cell !== '–')
    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) expect(cell).toMatch(/^\d+\.\d% · [\d,]+명 중 [\d,]+명$/)
    expect(model('c53b', dataOf(), ctxOf({ kind: 'code', code: 'PT1' }))).toEqual({
      kind: 'empty',
      note: {
        title: '',
        text: "이 처방으로 센 줄이 아직 없어요. 처방 고르기를 '처방 전체'로 돌리고 아래 '볼 처방 더하기'에서 이 처방을 더하면 다음에 불러올 때 보여요.",
      },
    })
  })

  it('AC-10034.3: 53c 표 머리 `치료 묶음 · {원장님…} · 100건당 차이` · 차이 칸 `{n}건` · 머리 글 · 꼬리 글', () => {
    const data = dataOf()
    const doctors = data.slices.people.doctorRx!.view.doctors
    const m = ok(model('c53c', data))
    expect(m.table.head).toEqual(['치료 묶음', ...doctors, '100건당 차이'])
    for (const row of m.table.rows) expect(String(row.at(-1))).toMatch(/^\d+\.\d건$|^–$/)
    expect(m.phrase).toMatch(/^.+: 원장 [AB] 쪽이 내원 100건마다 \d+\.\d건 더 처방해요$/)
    expect(m.compare).toBe('원장님 내원 100건 가운데 그 치료를 처방한 건수(%)예요')
  })

  it('AC-10034.3 · AC-10047.1 · AC-10047.3: 53d 표 머리 `원장님` · 머리 글(줄 없음 · 줄 {n}가지)', () => {
    const src = peopleSources(LAST)
    const m = ok(model('c53d', dataOf(src)))
    expect(m.table.head[0]).toBe('원장님')
    const view = src.doctorRx
    if (view?.kind !== 'ready') throw new Error('원장님 진료가 없다')
    expect(ok(model('c53d', dataOf({ ...src, doctorRx: { ...view, hasDose: true } }))).phrase).toBe(`약·처방 ${view.dose.length}가지 · 보는 기간 총 투여량`)
    expect(ok(model('c53d', dataOf({ ...src, doctorRx: { ...view, dose: [] } }))).phrase).toBe('아래에서 볼 약을 더하면 보여요')
  })

  it('AC-10034.3: 55 머리 글 `재진 중 {묶음} 받은 비율: …` · 꼬리 글', () => {
    const m = ok(model('c55'))
    expect(m.phrase).toMatch(/^재진 중 주사 받은 비율: 원장 [AB] (\d+\.\d%|–)/)
    expect(m.compare).toBe('신환·재진 가운데 그날 그 묶음을 받은 비율이에요(원장님은 접수 때 정한 원장님).')
  })

  it('AC-10034.3: 54 표 머리 `{원장님} · {묶음} 받은 비율` · 머리 글 `{주} {원장님} 환자 가운데 {묶음} 받은 비율 {n}%` · 꼬리 글', () => {
    const m = ok(model('c54'))
    expect(m.table.head).toEqual(['주', '원장 A · 주사 받은 비율', '원장 A · 도수 받은 비율', '원장 B · 주사 받은 비율', '원장 B · 도수 받은 비율'])
    const last = m.table.rows.at(-1)!
    expect(m.phrase).toBe(`${last[0]} 원장 A 환자 가운데 주사 받은 비율 ${last[1]}`)
    expect(m.compare).toBe('주마다 원장님 내원 가운데 그 묶음을 받은 비율이에요')
  })

  it('AC-10037.5 · AC-10037.11: 54 아직 끝나지 않은 주 이름 꼬리는 ` (아직 세는 중)`이다(` (집계 중)` 아님), 머리 글엔 꼬리가 없고 꼬리표 열쇠는 그대로', () => {
    const data = dataOf()
    const plain = ok(model('c54', data)).table.rows.map((row) => String(row[0]).replace(/ \(.*\)$/, ''))
    // 오늘을 마지막 주 끝날로 옮기면 그 주만 아직 끝나지 않은 주다
    const [month, day] = plain.at(-1)!.split('–')[1]!.split('/').map(Number)
    const today = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    const busy = ok(model('c54', { ...data, period: { ...data.period, today } }))
    expect(busy.table.rows.map((row) => row[0])).toEqual([...plain.slice(0, -1), `${plain.at(-1)} (아직 세는 중)`])
    for (const tab of vizOf(busy.viz, 'tabs').tabs) expect(vizOf(tab.viz, 'lines').labels.at(-1)).toBe(`${plain.at(-1)} (아직 세는 중)`)
    expect(busy.phrase).toMatch(/^\d+\/\d+–\d+\/\d+ 원장 A 환자 가운데 주사 받은 비율 /)
    expect(busy.phrase).toBe(`${plain.at(-1)} 원장 A 환자 가운데 주사 받은 비율 ${busy.table.rows.at(-1)![1]}`)
    expect(JSON.stringify({ table: busy.table, viz: busy.viz, phrase: busy.phrase })).not.toContain('집계 중')
    expect(busy.tags).toEqual(['집계 중'])
  })

  it('AC-10034.3: 57 머리 글 `{원장님} {h}시가 가장 바빠요 (하루 평균 접수 {n}건)` · 꼬리 글', () => {
    const m = ok(model('c57'))
    expect(m.phrase).toMatch(/^원장 [AB] \d+시가 가장 바빠요 \(하루 평균 접수 \d+\.\d건\)$/)
    expect(m.compare).toBe('하루 평균 접수 건수예요. 9시 전 접수는 9시 칸, 18시 뒤 접수는 18시 칸에 넣었어요.')
  })

  it('AC-10034.3: 처방 묶음이 없으면 53a · 53c · 55 · 54는 `처방 묶음이 아직 없어요. …` 한 줄', () => {
    const data = dataOf()
    const view = data.slices.people.doctorRx!.view
    const noRx = withPeople(data, { doctorRx: { ...data.slices.people.doctorRx!, view: { ...view, bases: [], compare: [] } } })
    const noInj = withPeople(data, { inj: [] })
    const empty = { kind: 'empty', note: { title: '', text: NO_GROUPS } }
    expect(model('c53a', noRx)).toEqual(empty)
    expect(model('c53c', noRx)).toEqual(empty)
    expect(model('c55', noInj)).toEqual(empty)
    expect(model('c54', noInj)).toEqual(empty)
  })
})

// 피할 말(design.md §19 머리): 코호트 · F/U · 부하 · 전환 · 몫 · 구성 · 추세 · 분포 · 지표 · 건당 · 시행자 · 이탈 · 퍼널 · %p · 중앙값 · 가운데값 · 누적 · 비중
// '100건당 차이'(53c 표 머리)는 §19-C가 정한 글이라 옛 '건당 진료비'의 건당과 다르다
const AVOID = /코호트|F\/U|부하|전환|몫|구성|추세|분포|지표|(?<!100)건당|시행자|이탈|퍼널|%p|중앙값|가운데값|누적|비중/
function avoided(value: unknown, path: string): string[] {
  if (typeof value === 'string') return AVOID.test(value) ? [`${path}: ${value}`] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => avoided(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => avoided(item, `${path}.${key}`))
  return []
}

describe('AC-10034.3 · AC-10034.6 원장님 탭 카드 글에 피할 말(몫 · %p · 시행자 …)이 없다', () => {
  it('AC-10034.3 · AC-10034.6: 기간 셋 × 거르기 셋 · 빈 자료 · 처방 묶음 없음에서 어느 글에도 피할 말이 없다', () => {
    const datas: BoardData[] = [...Object.values(PEOPLE_PERIODS).map((period) => dataOf(peopleSources(period))), dataOf(blankSources(LAST))]
    const base = dataOf()
    datas.push(withPeople(base, { inj: [], doctorRx: { ...base.slices.people.doctorRx!, view: { ...base.slices.people.doctorRx!.view, bases: [], compare: [] } } }))
    const found = datas.flatMap((data, d) => [ALL, GROUP, CODE, ctxOf({ kind: 'code', code: 'PT1' })].flatMap((ctx) => ITEMS.flatMap((item) => avoided(cardModel(item, data, ctx), `${d} ${item.id} ${ctx.rx.kind}`))))
    expect(found).toEqual([])
  })
})

describe('AC-10035.2 원장님 탭 쉬운 그림(design.md §20: 53c · 54 · 55 · 52 · 53a, 57은 위)', () => {
  it('AC-10035.2 · AC-17708.4: 53c [기간 합계] → 묶음마다 탭, 탭 안은 원장님마다 가로 막대 {p}(표 칸과 같은 값) — 부품 자료 tabs', () => {
    const data = dataOf()
    const doctors = data.slices.people.doctorRx!.view.doctors
    const m = ok(model('c53c', data))
    const tabs = splitTabs(m)
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(m.table.rows.map((row) => row[0]))
    for (const [t, tab] of tabs.tabs.entries()) {
      const bars = vizOf(tab.viz, 'hbars')
      const row = m.table.rows[t]!
      const want = doctors.flatMap((doctor, i) => (row[i + 1] === '–' ? [] : [{ label: doctor, value: Number.parseFloat(String(row[i + 1])), text: row[i + 1], max: 100 }]))
      expect(bars.rows).toEqual(want)
    }
    // 묶음을 거르면 그 묶음 탭이 맨 앞
    expect(splitTabs(ok(model('c53c', data, GROUP))).tabs[0]!.name).toBe('도수')
  })

  it('AC-10035.2: 54 → 묶음마다 탭, 탭 안은 원장님마다 선(최근 주, 표 칸과 같은 값)', () => {
    const m = ok(model('c54'))
    const tabs = vizOf(m.viz, 'tabs')
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['주사', '도수'])
    for (const tab of tabs.tabs) {
      const lines = vizOf(tab.viz, 'lines')
      expect(lines.labels).toEqual(m.table.rows.map((row) => row[0]))
      expect(lines.unit).toBe('%')
      expect(lines.series.map((s) => s.name)).toEqual(['원장 A', '원장 B'])
      for (const s of lines.series) {
        const col = m.table.head.indexOf(`${s.name} · ${tab.name} 받은 비율`)
        expect(s.values.map((v) => (v === null ? '–' : pct(v)))).toEqual(m.table.rows.map((row) => row[col]))
      }
    }
  })

  it('AC-10035.2 · AC-10050.9: 55 → 묶음마다 탭, 탭 안은 특수 부품 `c55:rates`(원장님 줄 + 병원 전체, 칸 = 표 칸 글 그대로)', () => {
    const m = ok(model('c55'))
    const tabs = vizOf(m.viz, 'tabs')
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['주사', '도수', '충격파'].slice(0, tabs.tabs.length))
    for (const [g, tab] of tabs.tabs.entries()) {
      const part = vizOf(tab.viz, 'custom')
      expect(part.key).toBe('c55:rates')
      const data = part.data as RatesData
      expect(data.rows.map((row) => [row.name, row.fresh.text, row.again.text])).toEqual(m.table.rows.map((row) => [row[0], row[1 + g * 2], row[2 + g * 2]]))
    }
  })

  it('AC-10035.2 · AC-10050.3: 52 → 마지막 다 찬 달의 원장님마다 가로 막대, 바꿔 볼 그림(alt) = 달마다 선', () => {
    // 최근 30일: 12월은 아직 세는 중(settled 아님)이라 11월 막대
    for (const period of [LAST, PEOPLE_PERIODS.q30d]) {
      const data = dataOf(peopleSources(period))
      const m = ok(model('c52', data))
      const once = data.slices.people.once!
      const settled = [...once.all].reverse().find((row) => row.settled && row.docs.some((doc) => (doc.newPatients ?? 0) > 0))!
      const col = m.table.head.indexOf(`${Number(settled.month.slice(5, 7))}월`)
      expect(col, period.key).toBeGreaterThan(0)
      const bars = vizOf(m.viz, 'hbars')
      const want = ['원장 A', '원장 B'].flatMap((name) => {
        const cell = String(m.table.rows.find((row) => row[0] === name)![col])
        return cell === '–' ? [] : [{ label: name, value: Number.parseFloat(cell), text: cell.split(' ')[0], max: 100 }]
      })
      expect(bars.rows, period.key).toEqual(want)
      const lines = vizOf(m.alt, 'lines')
      expect(lines.labels).toEqual(m.table.head.slice(1))
    }
  })

  it('AC-10050.4 · AC-17708.1: 53a 머리 글은 값 있는 원장님만(지금 그대로), 그림 자리는 원장님별 진료 부품 c53a:fu · 받는 HTML은 지금 표(원장님 × 달)', () => {
    // 최근 30일(11/5~12/4): 12월은 다 지나지 않았어도 머리 글은 값이 있는 마지막 달
    const period = PEOPLE_PERIODS.q30d
    const per: Record<string, [number, number][]> = {
      '2026-11': [
        [10, 3],
        [4, 1],
      ],
      '2026-12': [
        [5, 1],
        [0, 0],
      ],
    }
    const data = dataOf(withInterval(peopleSources(period), per))
    const doctors = data.slices.people.doctorRx!.view.doctors
    const m = ok(model('c53a', data))
    expect(m.phrase).toBe(`12월 30일 안에 다시 온 비율: ${doctors[0]} 20.0%`)
    expect(m.table).toEqual({
      head: ['원장님', '11월', '12월'],
      rows: [
        [doctors[0], '30.0%', '20.0%'],
        [doctors[1], '25.0%', '–'],
      ],
      lefts: [0],
    })
    const part = vizOf(m.viz, 'custom')
    expect(part.key).toBe('c53a:fu')
    expect(part.fallback).toEqual(m.table)
    expect(m.alt).toBeNull()
    expect(compareYmd(monthRange('2026-12').to, period.range.to)).toBeGreaterThan(0)
    // 다 찬 달이 없어도(12월만) 같은 부품
    const only = ok(model('c53a', dataOf(withInterval(peopleSources(PEOPLE_PERIODS.q30d), { '2026-12': per['2026-12']! }))))
    expect(vizOf(only.viz, 'custom').key).toBe('c53a:fu')
    expect(only.alt).toBeNull()
  })
})

describe('AC-10004.6 · AC-10034.5 자료가 없는 카드는 까닭 한 줄', () => {
  it('AC-10004.6: 의사랑 의원이면 비트 카드는 `의사랑 의원은 셀 수 없어요`', () => {
    const data = dataOf({ ...peopleSources(LAST), clinic: { name: '', emr: 'uisarang', hours: null } })
    for (const id of ['c24', 'c50', 'c56', 'c58', 'c59', 'c57']) {
      expect(model(id, data), id).toEqual({ kind: 'empty', note: { title: '', text: '의사랑 의원은 셀 수 없어요' } })
    }
  })

  it('AC-10034.5: 아직 불러오지 않은 기간이면 굵은 글 `이 기간 숫자가 아직 없어요` · 뒤 글 비트 PC 안내', () => {
    const data = dataOf(blankSources(LAST))
    for (const id of ['c24', 'c50', 'c56', 'c58', 'c57', 'c53a', 'c55', 'c51']) {
      expect(model(id, data), id).toEqual({ kind: 'empty', note: NOT_LOADED })
    }
  })
})

describe('AC-10047 원장님별 총 투여량 이름 · 건수 · 한 번 평균 · 원장님 세로 줄', () => {
  const split = <T>(sum: T) => ({ sum, week: [] as T[], month: [] as { key: string; value: T }[] })
  const ready = () => {
    const src = peopleSources(LAST)
    const view = src.doctorRx
    if (view?.kind !== 'ready') throw new Error('원장님 진료가 없다')
    expect(view.doctors).toHaveLength(2)
    return { src, view }
  }
  const doseData = (dose: DoseRow[], hasDose = true) => {
    const { src, view } = ready()
    return dataOf({ ...src, doctorRx: { ...view, dose, hasDose } })
  }

  it('AC-10047.1: 원장님이 줄 · 만든 줄이 칸, 칸 글 `{양} · {n}건 · 한 번 평균 {r}` · 0건이면 `0건` · 양 자료가 없으면 `{n}건`', () => {
    const { view } = ready()
    const m = ok(
      model(
        'c53d',
        doseData([
          { line: 0, n: split([222, 0]), q: split<(number | null)[]>([555, 0]) },
          { line: 0, n: split([21, 1234]), q: split<(number | null)[]>([51.5, 3085.5]) },
          { line: 0, n: split([12, 3]), q: split<(number | null)[]>([null, null]) },
        ]),
      ),
    )
    expect(m.table.head).toEqual(['원장님', '주사 A 합', '주사 A 합', '주사 A 합'])
    expect(m.table.rows).toEqual([
      [view.doctors[0], '555.0 · 222건 · 한 번 평균 2.5', '51.5 · 21건 · 한 번 평균 2.45', '12건'],
      [view.doctors[1], '0건', '3085.5 · 1,234건 · 한 번 평균 2.5', '3건'],
    ])
  })

  it('AC-10047.1: 이름 없는 줄은 `줄 {차례}`, 만든 줄이 없으면 줄 없는 빈 표', () => {
    const m = ok(model('c53d', doseData([{ line: 5, n: split([1, 0]), q: split<(number | null)[]>([2, 0]) }])))
    expect(m.table.head).toEqual(['원장님', '줄 6'])
    expect(ok(model('c53d', doseData([]))).table.rows).toEqual([])
  })

  it('AC-10047.1: 원장님 체크로 뺀 원장님은 줄이 없다', () => {
    const { view } = ready()
    const rows: DoseRow[] = [{ line: 0, n: split([2, 1]), q: split<(number | null)[]>([5, 2]) }]
    const m = ok(model('c53d', doseData(rows), { ...ALL, skip: [view.doctors[0]!] }))
    expect(m.table.rows).toEqual([[view.doctors[1], '2.0 · 1건 · 한 번 평균 2']])
  })

  it('AC-10047.3: 머리 글 · 꼬리 글이 총 투여량(띄어 씀)', () => {
    const rows: DoseRow[] = [{ line: 0, n: split([2, 1]), q: split<(number | null)[]>([5, 2]) }]
    const m = ok(model('c53d', doseData(rows)))
    expect(m.phrase).toBe('약·처방 1가지 · 보는 기간 총 투여량')
    expect(m.compare).toBe('만든 줄의 처방 코드 총 투여량(투여량 × 일수)을 원장님마다 더해요. 건은 그 처방이 들어간 진료 건수, 한 번 평균은 총 투여량 ÷ 건이에요.')
    expect(ok(model('c53d', doseData(rows, false))).phrase).toBe('총 투여량 자료가 없어 처방 건수로 보여요')
  })
})

// 원장님 1 · 3 · 10분 모두 깔끔하게(REQ-10050, design.md §32 '모델 — 원장님 탭'). 원장님 다섯 · 열 분 자료는 fixtures/people.ts의 지어낸 이름
describe('AC-10050 원장님 탭 카드 — 원장님이 늘면 아래로 길어지고 다섯 분부터 칸 색표', () => {
  const once = <T>(make: () => T) => {
    let value: T | undefined
    return () => (value ??= make())
  }
  const five = once(() => dataOf(peopleSources(LAST, { doctors: PEOPLE_DOCTORS_5 })))
  const ten = once(() => dataOf(peopleSources(LAST, { doctors: PEOPLE_DOCTORS_10 })))
  const skipOne = (names: string[]): BoardCtx => ({ ...ALL, skip: names })
  const monthText = (month: string) => `${Number(month.slice(5, 7))}월`

  it('AC-10050.2: 24 → 원장님마다 가로 막대(keepNames), 글 `{n}명 · {p}%`(p = 다 센 신환 합으로 나눠 소수 첫째 자리 버림), 꼬리 글 없음, 큰 숫자 · 표 그대로', () => {
    const src = peopleSources(LAST)
    const doctors = src.bit!.doctors
    if (doctors.kind !== 'table') throw new Error('표가 아니다')
    const total = doctors.total.newPatients
    const m = ok(model('c24', dataOf(src)))
    const bars = vizOf(m.viz, 'hbars')
    expect(bars.keepNames).toBe(true)
    const want = doctors.rows
      .filter((row) => row.newPatients > 0)
      .map((row) => ({ label: row.label, value: row.newPatients, text: `${row.newPatients}명 · ${(Math.trunc((row.newPatients / total) * 1000 + 1e-9) / 10).toFixed(1)}%` }))
    expect(want.length).toBeGreaterThan(1)
    expect(bars.rows).toEqual(want)
    expect(m.compare).toBeNull()
    expect(m.alt).toBeNull()
    expect(m.num).toEqual({ value: total, unit: '명', digits: 0 })
    expect(m.table).toEqual({ head: ['원장님', '신환'], rows: want.map((row) => [row.label, `${row.value}명`]), lefts: [0] })
  })

  it('AC-10050.2: 24 막대 글 예 `41명 · 2.9%` · 천 단위 쉼표 `1,234명 · 88.1%`, 신환 0명 원장님은 줄 없음', () => {
    const data = dataOf()
    const table = data.slices.people.doctors!
    const counts = [41, 1234]
    const rows = table.rows.map((row, k) => ({ ...row, newPatients: counts[k] ?? 0 }))
    const m = ok(model('c24', withPeople(data, { doctors: { ...table, rows, total: { ...table.total, newPatients: 1400 } } })))
    expect(vizOf(m.viz, 'hbars').rows).toEqual([
      { label: rows[0]!.label, value: 41, text: '41명 · 2.9%' },
      { label: rows[1]!.label, value: 1234, text: '1,234명 · 88.1%' },
    ])
  })

  it('AC-10050.3: 52 표 = 원장님이 줄 · 최근 6달이 칸, 칸 `{n.n}% · {a}/{b}명`(없으면 `–`), split, 칸 풍선(비율 · 그 달 신환 없음 · 불러오지 않은 달과 모르는 칸은 null)', () => {
    const data = dataOf()
    const slice = data.slices.people.once!
    const months = slice.months
    expect(months).toHaveLength(6)
    const row = (month: string, docs: PeopleOnceRow['docs']): PeopleOnceRow => ({ month, settled: true, docs })
    const all: PeopleOnceRow[] = [
      row(months[0]!, [
        { name: '원장 A', newPatients: 25, once: 10 },
        { name: '원장 B', newPatients: 1234, once: 617 },
      ]),
      // months[1]: 불러오지 않은 달(그 달 줄 없음)
      row(months[2]!, [{ name: '원장 A', newPatients: 4, once: 1 }]), // 원장 B 줄 없음 = 그 달 신환 없음
      row(months[3]!, [
        { name: '원장 A', newPatients: 0, once: 0 }, // 신환 0명 = 그 달 신환 없음
        { name: '원장 B', newPatients: 3, once: null }, // 다시 안 온 수를 모름
      ]),
      row(months[4]!, [
        { name: '원장 A', newPatients: 2, once: 0 },
        { name: '원장 B', newPatients: 2, once: 2 },
      ]),
      row(months[5]!, [
        { name: '원장 A', newPatients: 5, once: 1 },
        { name: '원장 B', newPatients: 4, once: 1 },
      ]),
    ]
    const m = ok(model('c52', withPeople(data, { once: { ...slice, all } })))
    expect(m.table.head).toEqual(['원장님', ...months.map(monthText)])
    expect(m.table.lefts).toEqual([0])
    expect(m.table.split).toBe(true)
    expect(m.table.rows).toEqual([
      ['원장 A', '40.0% · 10/25명', '–', '25.0% · 1/4명', '–', '0.0% · 0/2명', '20.0% · 1/5명'],
      ['원장 B', '50.0% · 617/1,234명', '–', '–', '–', '100.0% · 2/2명', '25.0% · 1/4명'],
    ])
    expect(m.table.tips).toEqual([
      [null, '신환 25명 중 10명이 다시 안 왔어요', null, '신환 4명 중 1명이 다시 안 왔어요', '그 달 신환 없음', '신환 2명 중 0명이 다시 안 왔어요', '신환 5명 중 1명이 다시 안 왔어요'],
      [null, '신환 1,234명 중 617명이 다시 안 왔어요', null, '그 달 신환 없음', null, '신환 2명 중 2명이 다시 안 왔어요', '신환 4명 중 1명이 다시 안 왔어요'],
    ])
    // 머리 글 · 꼬리 글은 그대로
    expect(m.phrase).toBe(`${monthText(months[5]!)} 다시 안 온 신환: 원장 A 20.0% · 원장 B 25.0%`)
    expect(m.compare).toBe('신환 가운데 그 달 말일까지 다시 오지 않은 사람 비율이에요. 줄수록 좋아요.')
  })

  it('AC-10050.3: 52 원장님 열 분이면 표가 열 줄(병원 원장님 차례)이고 칸은 6달 그대로', () => {
    const m = ok(model('c52', ten()))
    expect(m.table.head).toHaveLength(7)
    const names = PEOPLE_DOCTORS_10.map((doctor) => doctor.name)
    const rows = m.table.rows.map((row) => String(row[0]))
    expect(rows.length).toBeGreaterThanOrEqual(5)
    expect(rows).toEqual(names.filter((name) => rows.includes(name)))
    for (const row of m.table.tips!) expect(row).toHaveLength(7)
  })

  it('AC-10050.4: 53a 표 = 원장님이 줄 · 달이 칸(`{n.n}%` · `–`), 머리 글은 그 달 비율이 있는 원장님만', () => {
    const data = dataOf(
      withInterval(peopleSources(LAST), {
        '2026-10': [
          [4, 1],
          [5, 2],
        ],
        '2026-11': [
          [0, 0],
          [10, 3],
        ],
      }),
    )
    const doctors = data.slices.people.doctorRx!.view.doctors
    const m = ok(model('c53a', data))
    expect(m.table).toEqual({
      head: ['원장님', '10월', '11월'],
      rows: [
        [doctors[0], '25.0%', '–'],
        [doctors[1], '40.0%', '30.0%'],
      ],
      lefts: [0],
    })
    expect(m.phrase).toBe(`11월 30일 안에 다시 온 비율: ${doctors[1]} 30.0%`)
  })

  it('AC-10050.5: 53b 표 = 원장님이 줄 · `7일 안` · `14일 안` · `30일 안`이 칸, 칸 `{n.n}% · {b}명 중 {a}명`(무리가 없으면 `–`), split', () => {
    const data = dataOf()
    const rx = data.slices.people.doctorRx!
    const win = (cohort: number[], within: number[]) => ({ cohort: { sum: cohort, week: [], month: [] }, within: { sum: within, week: [], month: [] } })
    const fresh = [{ line: null, d7: win([23, 0], [7, 0]), d14: win([1234, 0], [617, 0]), d30: win([23, 4], [10, 0]) }]
    const m = ok(model('c53b', withPeople(data, { doctorRx: { ...rx, view: { ...rx.view, fresh } } })))
    expect(m.table).toEqual({
      head: ['원장님', '7일 안', '14일 안', '30일 안'],
      rows: [
        [rx.view.doctors[0], '30.4% · 23명 중 7명', '50.0% · 1,234명 중 617명', '43.4% · 23명 중 10명'],
        [rx.view.doctors[1], '–', '–', '0.0% · 4명 중 0명'],
      ],
      lefts: [0],
      split: true,
    })
    expect(vizOf(m.viz, 'custom').fallback).toEqual(m.table)
    // 원장님 열 분이어도 칸은 넷 그대로, 줄이 는다
    const many = ok(model('c53b', ten()))
    expect(many.table.head).toEqual(['원장님', '7일 안', '14일 안', '30일 안'])
    expect(many.table.rows.map((row) => row[0])).toEqual(ten().slices.people.doctorRx!.view.doctors)
  })

  it('AC-10050.6: 53d 표(fallback 포함)에 split: true', () => {
    const m = ok(model('c53d'))
    expect(m.table.split).toBe(true)
    expect(vizOf(m.viz, 'custom').fallback.split).toBe(true)
  })

  it('AC-10050.7 · AC-10050.1: 57 접수 있는 보이는 원장님 다섯 분 이상 → 칸 색표(원장님 줄 · 9시~18시 · 선 값 · 건 · docRows), 바꿔 볼 그림 없음, 넷이면 선', () => {
    const data = five()
    const m = ok(model('c57', data))
    const heat = vizOf(m.viz, 'heat')
    expect(heat).toEqual({
      kind: 'heat',
      rows: m.table.rows.map((row) => row[0]),
      cols: ['9시', '10시', '11시', '12시', '13시', '14시', '15시', '16시', '17시', '18시'],
      cells: m.table.rows.map((row) => row.slice(1)),
      unit: '건',
      docRows: true,
    })
    expect([...heat.rows].sort()).toEqual(PEOPLE_DOCTORS_5.map((doctor) => doctor.name).sort())
    expect(m.alt).toBeNull()
    expect(m.compare).toBe('하루 평균 접수 건수예요. 9시 전 접수는 9시 칸, 18시 뒤 접수는 18시 칸에 넣었어요.')
    expect(m.phrase).toMatch(/^.+ \d+시가 가장 바빠요 \(하루 평균 접수 \d+\.\d건\)$/)
    // 한 분을 빼면 네 분 → 지금 선(값 같음)
    const four = ok(model('c57', data, skipOne([heat.rows[0]!])))
    const lines = vizOf(four.viz, 'lines')
    expect(lines.series).toEqual(heat.rows.slice(1).map((name, r) => ({ name, values: heat.cells[r + 1] })))
    // 원장님 열 분도 칸 색표(접수 있는 원장님 줄만)
    const many = ok(model('c57', ten()))
    expect(vizOf(many.viz, 'heat').rows).toEqual(many.table.rows.map((row) => row[0]))
  })

  it('AC-10050.8 · AC-10050.1: 54 보이는 원장님 다섯 분 이상 → 탭마다 칸 색표(원장님 줄 · 주 이름 칸 · 표 칸 % 값 · docRows), 넷이면 선', () => {
    const data = five()
    const names = PEOPLE_DOCTORS_5.map((doctor) => doctor.name)
    const m = ok(model('c54', data))
    const tabs = vizOf(m.viz, 'tabs')
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['주사', '도수'])
    for (const tab of tabs.tabs) {
      const cells = names.map((name) => {
        const col = m.table.head.indexOf(`${name} · ${tab.name} 받은 비율`)
        expect(col, name).toBeGreaterThan(0)
        return m.table.rows.map((row) => (row[col] === '–' ? null : Number.parseFloat(String(row[col]))))
      })
      expect(tab.viz).toEqual({ kind: 'heat', rows: names, cols: m.table.rows.map((row) => row[0]), cells, unit: '%', docRows: true })
    }
    expect(m.compare).toBe('주마다 원장님 내원 가운데 그 묶음을 받은 비율이에요')
    // 한 분을 빼면 네 분 → 지금 선
    const four = ok(model('c54', data, skipOne([names[2]!])))
    for (const tab of vizOf(four.viz, 'tabs').tabs) expect(vizOf(tab.viz, 'lines').series.map((s) => s.name)).toEqual(names.filter((_, k) => k !== 2))
  })

  it('AC-10050.9: 55 탭마다 특수 부품 c55:rates — 줄 = 지금 셈 원장님 줄 + 병원 전체, 칸 = 글 · 막대 값 · 풍선(`{이름} 신환 {a}/{b}명` · `{이름} 재진 {a}/{b}건`), fallback 표 · tips', () => {
    const data = dataOf()
    const m = ok(model('c55', data))
    const tabs = vizOf(m.viz, 'tabs')
    const inj = data.slices.people.inj!
    const picked = tabs.tabs.map((tab) => inj.find((row) => row.name === tab.name)!)
    const view = injRates(
      { month: picked[0]!.sum, previous: null, fates: [], fees: null },
      picked.map((row) => ({ name: row.name, month: row.sum })),
      { hospitalName: '', groupName: picked[0]!.name, loadedOn: '', note: '' },
    )
    type Row = (typeof view.rows)[number]
    const cellOf = (row: Row, cell: Row['cells'][number], what: string, unit: string) => ({
      text: cell.text,
      value: cell.text === '–' ? null : Number.parseFloat(cell.text),
      tip: !row.total && cell.sub !== null ? `${row.name} ${what} ${cell.sub}${unit}` : null,
    })
    const tips: string[] = []
    for (const [g, tab] of tabs.tabs.entries()) {
      const part = vizOf(tab.viz, 'custom')
      expect(part.key).toBe('c55:rates')
      const rows = view.rows.map((row) => ({ name: row.name, total: row.total, fresh: cellOf(row, row.cells[g * 2]!, '신환', '명'), again: cellOf(row, row.cells[g * 2 + 1]!, '재진', '건') }))
      expect(part.data).toEqual({ rows } satisfies RatesData)
      expect(rows.at(-1)).toMatchObject({ name: '병원 전체', total: true, fresh: { tip: null }, again: { tip: null } })
      expect(part.fallback).toEqual({
        head: ['원장님', '신환', '재진'],
        rows: rows.map((row) => [row.name, row.fresh.text, row.again.text]),
        lefts: [0],
        tips: rows.map((row) => [null, row.fresh.tip, row.again.tip]),
      })
      tips.push(...rows.flatMap((row) => [row.fresh.tip, row.again.tip]).filter((tip): tip is string => tip !== null))
    }
    expect(tips.some((tip) => /^원장 [AB] 신환 [\d,]+\/[\d,]+명$/.test(tip))).toBe(true)
    expect(tips.some((tip) => /^원장 [AB] 재진 [\d,]+\/[\d,]+건$/.test(tip))).toBe(true)
    // 머리 글 · 꼬리 글 · 넓은 표는 그대로
    expect(m.table.head[0]).toBe('원장님')
    expect(m.compare).toBe('신환·재진 가운데 그날 그 묶음을 받은 비율이에요(원장님은 접수 때 정한 원장님).')
  })

  it('AC-10050.10 · AC-10050.1: 60 목표 있는 보이는 원장님 두 분 이상 → 특수 부품 c60:goals(목표 없음 · 숫자 모름 · 채움), fallback 표 · 풍선, 머리 글 · 꼬리 글 · 표 그대로', () => {
    const data = dataOf()
    const goals = {
      month: '2026-11',
      rows: [
        { name: '원장 A', goal: { visits: 430, newPatients: 50, revenue: null }, cur: { visits: 420, newPatients: 52, amount: 30_000_000 } },
        { name: '원장 D', goal: { visits: null, newPatients: 0, revenue: null }, cur: { visits: 10, newPatients: 1, amount: 100_000 } }, // 목표 없음 → 줄 없음
        { name: '원장 B', goal: { visits: 0, newPatients: 10, revenue: 30_000_000 }, cur: null },
        { name: '원장 C', goal: { visits: 1200, newPatients: 8, revenue: 25_000_000 }, cur: { visits: 1300, newPatients: 8, amount: 24_999_999 } },
      ],
    }
    const m = ok(model('c60', withPeople(data, { goals })))
    const cell = (text: string, tip: string | null, good: boolean) => ({ text, tip, good })
    const rows: GoalsData['rows'] = [
      { name: '원장 A', visits: cell('97.6%', '420건 / 목표 430건', false), newPatients: cell('104.0%', '52명 / 목표 50명', true), revenue: cell('–', '목표 없음', false) },
      { name: '원장 B', visits: cell('–', '목표 없음', false), newPatients: cell('–', null, false), revenue: cell('–', null, false) },
      {
        name: '원장 C',
        visits: cell('108.3%', '1,300건 / 목표 1,200건', true),
        newPatients: cell('100.0%', '8명 / 목표 8명', true),
        revenue: cell('99.9%', '2,499만원 / 목표 2,500만원', false),
      },
    ]
    const part = vizOf(m.viz, 'custom')
    expect(part.key).toBe('c60:goals')
    expect(part.data).toEqual({ rows })
    expect(part.fallback).toEqual({
      head: ['원장님', '내원', '신환', '매출'],
      rows: rows.map((row) => [row.name, row.visits.text, row.newPatients.text, row.revenue.text]),
      lefts: [0],
      tips: rows.map((row) => [null, row.visits.tip, row.newPatients.tip, row.revenue.tip]),
    })
    expect(m.phrase).toBe('원장 C 내원 목표를 넘었어요 (108.3%)')
    expect(m.compare).toBe('11월 목표를 얼마나 채웠나')
    expect(m.table.head).toEqual(['목표', '채운 비율', '목표 숫자'])
    // 한 분을 빼도 두 분 → c60:goals(뺀 분 줄 없음), 두 분을 빼 한 분만 보이면 목표 막대
    const two = vizOf(ok(model('c60', withPeople(data, { goals }), skipOne(['원장 B']))).viz, 'custom')
    expect((two.data as GoalsData).rows.map((row) => row.name)).toEqual(['원장 A', '원장 C'])
    const one = ok(model('c60', withPeople(data, { goals }), skipOne(['원장 B', '원장 C'])))
    expect(vizOf(one.viz, 'progress').rows.map((row) => row.label)).toEqual(['원장 A 내원', '원장 A 신환'])
    // 목표 줄이 둘이어도 목표가 있는 원장님이 한 분이면 목표 막대
    const lone = ok(model('c60', withPeople(data, { goals: { ...goals, rows: goals.rows.slice(0, 2) } })))
    expect(lone.viz?.kind).toBe('progress')
  })
})

describe('AC-10053 원장님 탭 묶음 고르기 — c55 · c54 모델(고르기 목록 · 고른 묶음 · pick)', () => {
  const base = dataOf()
  const inj = base.slices.people.inj!
  const groupOf = (name: string) => inj.find((row) => row.name === name)!
  /** 지어낸 묶음: from 묶음 숫자 그대로, 이름 · 열쇠만 바꿈 */
  const made = (from: string, name: string, key: string): PeopleInjGroup => ({ ...groupOf(from), name, key })
  /** 이 기간 신환 + 재진 0인 묶음(none) */
  const none = (group: PeopleInjGroup): PeopleInjGroup => ({ ...group, sum: { ...group.sum, total: { ...group.sum.total, fresh: 0, again: 0 } } })
  // 받은 차례: 물리치료 · 도수 · '주사·도수 세트'(두 낱말) · 주사 · 무릎 보조기(none) · 도수(같은 이름 둘째 — 충격파 숫자)
  const MIXED: PeopleInjGroup[] = [
    groupOf('물리치료'),
    groupOf('도수'),
    made('충격파', '주사·도수 세트', 'k-mix'),
    groupOf('주사'),
    none(made('충격파', '무릎 보조기', 'k-none')),
    made('충격파', '도수', 'k-dup'),
  ]
  const mixed = withPeople(base, { inj: MIXED })
  const MIXED_LIST = [
    { name: '주사·도수 세트', none: false },
    { name: '주사', none: false },
    { name: '도수', none: false },
    { name: '물리치료', none: false },
    { name: '무릎 보조기', none: true },
  ]
  const BASE_LIST = ['주사', '도수', '충격파', '물리치료'].map((name) => ({ name, none: false }))
  const withPicks = (picks: GroupPicks, ctx: BoardCtx = ALL): BoardCtx => ({ ...ctx, picks })
  const tabsOf = (m: CardModel) => vizOf(ok(m).viz, 'tabs')
  /** 지금 셈(injRates)으로 그 묶음들의 표 줄 */
  const ratesOf = (groups: PeopleInjGroup[]) =>
    injRates(
      { month: groups[0]!.sum, previous: null, fates: [], fees: null },
      groups.map((row) => ({ name: row.name, month: row.sum })),
      { hospitalName: '', groupName: groups[0]!.name, loadedOn: '', note: '' },
    )
  const rowsOf = (view: ReturnType<typeof ratesOf>) => view.rows.map((row) => [row.name, ...row.cells.map((cell) => cell.text)])
  /** 54 표에서 그 칸 머리의 열 */
  const column = (m: Extract<CardModel, { kind: 'ok' }>, head: string) => {
    const col = m.table.head.indexOf(head)
    expect(col, head).toBeGreaterThan(0)
    return m.table.rows.map((row) => row[col])
  }
  const five = dataOf(peopleSources(LAST, { doctors: PEOPLE_DOCTORS_5 }))
  const OTHERS = ITEMS.filter((item) => item.id !== 'c55' && item.id !== 'c54')

  it('AC-10053.1 · AC-10053.4: 고르기 목록 = 주사 → 도수 → 나머지(받은 차례), 두 낱말 묶음은 주사 자리에 한 번, 같은 이름은 목록 차례 첫 묶음만, none = 이 기간 신환 + 재진 0', () => {
    expect(tabsOf(model('c55', mixed)).pick).toEqual({ card: 'c55', items: MIXED_LIST, chosen: ['주사·도수 세트', '주사', '도수'] })
    expect(tabsOf(model('c54', mixed)).pick).toEqual({ card: 'c54', items: MIXED_LIST, chosen: ['주사·도수 세트', '주사'] })
    // 지금 시험 자료: 도수 · 주사 · 충격파 · 물리치료(받은 차례) → 주사 · 도수 · 충격파 · 물리치료
    expect(tabsOf(model('c55')).pick).toEqual({ card: 'c55', items: BASE_LIST, chosen: ['주사', '도수', '충격파'] })
    expect(tabsOf(model('c54')).pick).toEqual({ card: 'c54', items: BASE_LIST, chosen: ['주사', '도수'] })
    // 같은 이름 '도수' 둘 → 목록 차례 첫 묶음(진짜 도수) 숫자로 그린다
    const dosu = ok(model('c55', mixed, withPicks({ c55: ['도수'] })))
    expect(rowsOf(ratesOf([groupOf('도수')]))).not.toEqual(rowsOf(ratesOf([groupOf('충격파')])))
    expect(dosu.table.rows).toEqual(rowsOf(ratesOf([groupOf('도수')])))
    // none 묶음은 목록 자리 그대로(주사가 든 이름이라 맨 앞)이고, 처음 고름은 그 줄을 건너뛴 앞 3 · 앞 2
    const injNone = withPeople(base, { inj: [none(groupOf('주사')), groupOf('도수'), groupOf('충격파'), groupOf('물리치료')] })
    const items = [{ name: '주사', none: true }, ...['도수', '충격파', '물리치료'].map((name) => ({ name, none: false }))]
    expect(tabsOf(model('c55', injNone)).pick).toEqual({ card: 'c55', items, chosen: ['도수', '충격파', '물리치료'] })
    expect(tabsOf(model('c54', injNone)).pick).toEqual({ card: 'c54', items, chosen: ['도수', '충격파'] })
  })

  it('AC-10053.4: c55 · c54 밖 카드의 탭 그림에는 pick이 없다', () => {
    const tabs: string[] = []
    for (const data of [base, mixed]) {
      for (const item of OTHERS) {
        for (const ctx of [ALL, GROUP, withPicks({ c55: ['도수'], c54: ['도수'], [item.id]: ['도수'] })]) {
          const m = cardModel(item, data, ctx)
          if (m.kind !== 'ok') continue
          // 53c 탭 그림은 [기간 합계] 부품 자료 안(stats-restore AC-17708.4)
          const inner = m.viz?.kind === 'custom' && m.viz.key === 'c53c:split' ? (m.viz.data as SplitData).tabs : null
          for (const viz of [m.viz, m.alt, inner]) {
            if (viz?.kind !== 'tabs') continue
            tabs.push(item.id)
            expect('pick' in viz, item.id).toBe(false)
          }
        }
      }
    }
    expect(tabs).toContain('c53c')
  })

  it('AC-10053.2 · AC-10053.3: picks 없음 · 그 카드 칸 없음 · 빈 칸 · 겹침 없음(없는 이름 · none 이름만)이면 c55 앞 3 · c54 앞 2 — 모델이 지금과 같다', () => {
    for (const data of [base, mixed, five]) {
      for (const id of ['c55', 'c54'] as const) {
        const plain = model(id, data)
        const other = id === 'c55' ? 'c54' : 'c55'
        const cases: GroupPicks[] = [{}, { c53c: ['물리치료'] }, { [other]: ['물리치료'] }, { [id]: [] }, { [id]: ['없는 묶음'] }, { [id]: ['무릎 보조기'] }, { [id]: ['무릎 보조기', '없는 묶음'] }]
        for (const picks of cases) expect(model(id, data, withPicks(picks)), `${id} ${JSON.stringify(picks)}`).toEqual(plain)
      }
    }
  })

  it('AC-10053.2 · AC-10053.3: c55 picks가 있으면 고른 묶음만 목록 차례로 — 표 머리 · 표 줄(지금 셈) · 탭 이름 · 머리 글(고른 첫 묶음) · c55:rates 칸', () => {
    const m = ok(model('c55', base, withPicks({ c55: ['물리치료', '충격파'] })))
    const tabs = vizOf(m.viz, 'tabs')
    expect(tabs.pick).toEqual({ card: 'c55', items: BASE_LIST, chosen: ['충격파', '물리치료'] })
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['충격파', '물리치료'])
    expect(m.table.head).toEqual(['원장님', '신환 중 충격파', '재진 중 충격파', '신환 중 물리치료', '재진 중 물리치료'])
    const view = ratesOf([groupOf('충격파'), groupOf('물리치료')])
    expect(m.table.rows).toEqual(rowsOf(view))
    const doctors = view.rows.filter((row) => !row.total)
    expect(m.phrase).toBe(`재진 중 충격파 받은 비율: ${doctors.slice(0, 3).map((row) => `${row.name} ${row.cells[1]!.text}`).join(' · ')}`)
    for (const [g, tab] of tabs.tabs.entries()) {
      const part = vizOf(tab.viz, 'custom')
      expect(part.key).toBe('c55:rates')
      expect((part.data as RatesData).rows.map((row) => [row.name, row.fresh.text, row.again.text])).toEqual(m.table.rows.map((row) => [row[0], row[1 + g * 2], row[2 + g * 2]]))
    }
    expect(m.compare).toBe('신환·재진 가운데 그날 그 묶음을 받은 비율이에요(원장님은 접수 때 정한 원장님).')
    // 넷 이상 고르면 넷 모두(목록 차례)
    const four = ok(model('c55', base, withPicks({ c55: ['물리치료', '충격파', '도수', '주사'] })))
    expect(vizOf(four.viz, 'tabs').tabs.map((tab) => tab.name)).toEqual(['주사', '도수', '충격파', '물리치료'])
    expect(four.table.head).toHaveLength(9)
    expect(four.table.rows).toEqual(rowsOf(ratesOf(['주사', '도수', '충격파', '물리치료'].map(groupOf))))
    // none · 없는 이름이 섞이면 빠지고 남은 것만
    const some = tabsOf(model('c55', mixed, withPicks({ c55: ['무릎 보조기', '없는 묶음', '물리치료'] })))
    expect(some.pick?.chosen).toEqual(['물리치료'])
    expect(some.tabs.map((tab) => tab.name)).toEqual(['물리치료'])
  })

  it('AC-10053.2 · AC-10053.3: c54 picks가 있으면 고른 묶음만 목록 차례로 — 표 머리 · 칸(그 묶음 주 자료) · 탭 이름 · 머리 글 · 다섯 분 칸 색표 · 집계 중 tags', () => {
    const plain = ok(model('c54', base))
    const m = ok(model('c54', base, withPicks({ c54: ['물리치료', '충격파'] })))
    const tabs = vizOf(m.viz, 'tabs')
    expect(tabs.pick).toEqual({ card: 'c54', items: BASE_LIST, chosen: ['충격파', '물리치료'] })
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['충격파', '물리치료'])
    expect(m.table.head).toEqual(['주', '원장 A · 충격파 받은 비율', '원장 A · 물리치료 받은 비율', '원장 B · 충격파 받은 비율', '원장 B · 물리치료 받은 비율'])
    expect(m.table.rows.map((row) => row[0])).toEqual(plain.table.rows.map((row) => row[0]))
    const last = m.table.rows.at(-1)!
    expect(m.phrase).toBe(`${last[0]} 원장 A 환자 가운데 충격파 받은 비율 ${last[1]}`)
    expect(m.compare).toBe('주마다 원장님 내원 가운데 그 묶음을 받은 비율이에요')
    expect(m.tags).toEqual([])
    for (const tab of tabs.tabs) {
      const lines = vizOf(tab.viz, 'lines')
      expect(lines.series.map((s) => s.name)).toEqual(['원장 A', '원장 B'])
      for (const s of lines.series) expect(s.values.map((v) => (v === null ? '–' : pct(v)))).toEqual(column(m, `${s.name} · ${tab.name} 받은 비율`))
    }
    // 넷 고르면 넷 모두 — 각 묶음 칸은 그 묶음 주 자료(처음 고름 · 둘 고름의 같은 칸과 같음)
    const four = ok(model('c54', base, withPicks({ c54: ['물리치료', '충격파', '도수', '주사'] })))
    expect(vizOf(four.viz, 'tabs').tabs.map((tab) => tab.name)).toEqual(['주사', '도수', '충격파', '물리치료'])
    for (const doctor of ['원장 A', '원장 B']) {
      for (const [one, name] of [
        [plain, '주사'],
        [plain, '도수'],
        [m, '충격파'],
        [m, '물리치료'],
      ] as const) {
        expect(column(four, `${doctor} · ${name} 받은 비율`), `${doctor} ${name}`).toEqual(column(one, `${doctor} · ${name} 받은 비율`))
      }
    }
    expect(column(m, '원장 A · 충격파 받은 비율')).not.toEqual(column(plain, '원장 A · 주사 받은 비율'))
    // 오늘이 마지막 주 안이면 집계 중
    const [month, day] = String(last[0]).split('–')[1]!.split('/').map(Number)
    const today = `2026-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`
    expect(ok(model('c54', { ...base, period: { ...base.period, today } }, withPicks({ c54: ['물리치료', '충격파'] }))).tags).toEqual(['집계 중'])
    // 보이는 원장님 다섯 분 → 고른 묶음 탭마다 칸 색표
    const heat = ok(model('c54', five, withPicks({ c54: ['물리치료', '충격파'] })))
    const names = PEOPLE_DOCTORS_5.map((doctor) => doctor.name)
    expect(vizOf(heat.viz, 'tabs').tabs.map((tab) => tab.name)).toEqual(['충격파', '물리치료'])
    for (const tab of vizOf(heat.viz, 'tabs').tabs) {
      const cells = names.map((name) => column(heat, `${name} · ${tab.name} 받은 비율`).map((cell) => (cell === '–' ? null : Number.parseFloat(String(cell)))))
      expect(tab.viz).toEqual({ kind: 'heat', rows: names, cols: heat.table.rows.map((row) => row[0]), cells, unit: '%', docRows: true })
    }
  })

  it('AC-10053.2: 고를 수 있는 묶음이 0이면 picks가 있어도 NO_GROUPS 그대로(고르기 없음)', () => {
    const allNone = withPeople(base, { inj: inj.map(none) })
    const empty = { kind: 'empty', note: { title: '', text: NO_GROUPS } }
    for (const ctx of [ALL, withPicks({ c55: ['주사'], c54: ['주사'] })]) {
      expect(model('c55', allNone, ctx)).toEqual(empty)
      expect(model('c54', allNone, ctx)).toEqual(empty)
    }
  })

  it('AC-10053.3 · AC-10044.5: skip과 picks를 같이 줘도 뺀 원장님 줄 · 이름이 없고 고른 묶음으로 그린다', () => {
    const names = PEOPLE_DOCTORS_5.map((doctor) => doctor.name)
    const picks: GroupPicks = { c55: ['물리치료', '충격파'], c54: ['물리치료', '충격파'] }
    for (const id of ['c55', 'c54'] as const) {
      expect(JSON.stringify(model(id, five, withPicks(picks))), id).toContain(names[1])
      const m = ok(model(id, five, withPicks(picks, { ...ALL, skip: [names[1]!] })))
      expect(JSON.stringify(m), id).not.toContain(names[1])
      expect(JSON.stringify(m), id).toContain(names[0])
      expect(vizOf(m.viz, 'tabs').pick?.chosen, id).toEqual(['충격파', '물리치료'])
    }
  })

  it('AC-10053.17: 원장님 탭 다른 13장 모델은 picks가 있거나 없거나 같고, models/*.ts에서 picks를 읽는 곳은 people.ts뿐이다', () => {
    expect(OTHERS).toHaveLength(13)
    const picks: GroupPicks = Object.fromEntries(ITEMS.map((item) => [item.id, ['물리치료', '충격파']]))
    for (const data of [base, mixed, five]) {
      for (const item of OTHERS) {
        for (const ctx of [ALL, GROUP, CODE, { ...ALL, skip: ['원장 B'] }]) expect(cardModel(item, data, withPicks(picks, ctx)), item.id).toEqual(cardModel(item, data, ctx))
      }
    }
    const dir = join(process.cwd(), 'src/components/stats/board/models')
    const readers = readdirSync(dir)
      .filter((file) => file.endsWith('.ts') && !file.endsWith('.test.ts'))
      .filter((file) => /\bpicks\b/.test(readFileSync(join(dir, file), 'utf8')))
    expect(readers).toEqual(['people.ts'])
  })
})

// ── stats-restore REQ-17706 · REQ-17708(design.md §6 · §8): 원장님 한 분 병원 51 · 53a · 53c 부품 자료 ──
const SUNAP_HEAD = ['원장님', '내원', '신환', '90일초진', 'Block', '물리치료', '신환 중 Block', '90일초진 중 Block', 'Block 중 재진']
/** 원장님 한 분 병원(비트 single) 자료. sunap = 병원 전체 Block 전환 수 */
function singleOf(sunap: SunapRates | null, over: Partial<BoardSources> = {}): BoardData {
  const src = peopleSources(LAST)
  return dataOf({ ...src, bit: { ...src.bit!, doctors: { kind: 'single' }, sunap }, ...over })
}
const BLOCK: SunapRates = { visits: 1402, first_n: 131, d90_n: 40, ret_n: 1271, block_n: 297, pt_n: 812, first_block: 38, d90_block: 12, ret_block: 247 }

describe('AC-17706.3 원장님 한 분 병원 51 = 병원 전체 Block 줄', () => {
  it('AC-17706.3: 큰 줄 글 `병원 전체 · 신환 중 Block 받은 비율` · 다섯 줄(c51:block, 가는 선 아래 둘) · 아래 글 두 줄 · 표는 지금 머리에 병원 전체 한 줄', () => {
    const m = ok(model('c51', singleOf(BLOCK)))
    expect(m.num).toBeNull()
    expect(m.phrase).toBe('병원 전체 · 신환 중 Block 받은 비율 29.0%')
    const part = vizOf(m.viz, 'custom')
    expect(part.key).toBe('c51:block')
    expect(part.data as BlockData).toEqual({
      top: [
        { label: '신환+Block', note: null, middle: '38/131', value: '29.0%' },
        { label: '90일+Block', note: null, middle: '12/40', value: '30.0%' },
        { label: '재진+Block', note: '(Block 중)', middle: '247/297', value: '83.1%' },
      ],
      below: [
        { label: 'Block', note: null, middle: '297/1,402', value: '21.1%' },
        { label: '물리치료', note: null, middle: '812/1,402', value: '57.9%' },
      ],
    })
    expect(m.compare).toBe('신환+Block % = 신환 중 · 90일+Block % = 90일초진 중 · 재진+Block % = Block 받은 사람 중(엑셀과 같음)\nBlock·물리치료 % = 내원 중 · 수납일지를 마감한 날만 세요')
    expect(m.table).toEqual({
      head: SUNAP_HEAD,
      rows: [['병원 전체', '1,402건', '131 (9.3%)', '40 (2.8%)', '297 (21.1%)', '812 (57.9%)', '38 (29.0%)', '12 (30.0%)', '247 (83.1%)']],
      lefts: [0],
    })
    expect(part.fallback).toEqual(m.table)
    expect(m.alt).toBeNull()
  })

  it('AC-18119.6: 의사랑 병원은 마감한 날이 따로 없어 내원을 모두 세므로 아래 글에 그 말이 없다(숫자 줄은 그대로)', () => {
    const caps: UisCaps = { time: false, dx: false, dose: true, stay: false, receivable: false, nextRsv: true, pay: true, rxAmount: true, payNote: '', rxMonths: [] }
    const m = ok(model('c51', singleOf(BLOCK, { uis: { caps } })))
    expect(m.compare).toBe('신환+Block % = 신환 중 · 90일+Block % = 90일초진 중 · 재진+Block % = Block 받은 사람 중(엑셀과 같음)\nBlock·물리치료 % = 내원 중')
    expect(m.table).toEqual(ok(model('c51', singleOf(BLOCK))).table)
  })

  it('AC-17706.3: 분모가 0인 줄은 `–`, 신환이 없으면 큰 줄 글이 없다', () => {
    const m = ok(model('c51', singleOf({ ...BLOCK, first_n: 0, first_block: 0 })))
    expect(m.phrase).toBeNull()
    expect((vizOf(m.viz, 'custom').data as BlockData).top[0]).toEqual({ label: '신환+Block', note: null, middle: '0/0', value: '–' })
  })

  it('AC-17706.3: 묶음을 안 골랐거나 · 안 불러왔거나 · Block 전환 수가 없으면 지금 글 그대로(원장님 한 분)', () => {
    const one = { kind: 'ok', num: null, phrase: '원장님 한 분', delta: null, viz: null, alt: null, compare: SINGLE, tags: [] }
    const src = peopleSources(LAST)
    expect(model('c51', singleOf(BLOCK, { sunap: { ...src.sunap!, groups: 'none' } }))).toMatchObject(one)
    expect(model('c51', singleOf(null))).toMatchObject(one)
    expect(model('c51', dataOf({ ...blankSources(LAST), doctorRx: { kind: 'one' } }))).toMatchObject(one)
    // 의사랑은 지금 그대로
    expect(model('c51', singleOf(BLOCK, { clinic: { name: '', emr: 'uisarang', hours: null } }))).toEqual({ kind: 'empty', note: { title: '', text: '의사랑 의원은 셀 수 없어요' } })
  })

  it('AC-17706.4: 원장님이 두 분 이상이면 51은 지금 원장님 표 그대로(그림 = 표)', () => {
    const m = ok(model('c51'))
    expect(m.phrase).toMatch(/^신환 중 Block 받은 비율: /)
    expect(vizOf(m.viz, 'table').table).toEqual(m.table)
  })
})

/** 보이는 원장님 칸으로 옮긴 숫자 자리(view.doctors 차례 → 보이는 차례) */
const project = (per: readonly number[], at: readonly number[]) => at.map((i) => per[i] ?? 0)
const nameOf = (data: BoardData, key: string) => data.clinic.groups.find((group) => group.key === key)?.name

describe('AC-17708.1 · AC-17708.5 53a 원장님별 진료 부품 자료(c53a:fu)', () => {
  it('AC-17708.1: 그림 자리는 c53a:fu, 자료 = 보이는 원장님 · 이름 있는 기준 묶음마다 기간 합(간격 · 횟수 · 함께 받은 묶음 · 그것만), fallback = 지금 표', () => {
    const data = dataOf()
    const view = data.slices.people.doctorRx!.view
    const m = ok(model('c53a', data))
    const part = vizOf(m.viz, 'custom')
    expect(part.key).toBe('c53a:fu')
    expect(part.fallback).toEqual(m.table)
    const fu = part.data as FuData
    const all = view.doctors.map((_, i) => i)
    expect(fu.doctors).toEqual(view.doctors)
    const named = view.bases.filter((base) => nameOf(data, base.key) !== undefined)
    expect(named.length).toBeGreaterThan(1)
    expect(fu.bases.map((base) => [base.key, base.name])).toEqual(named.map((base) => [base.key, nameOf(data, base.key)]))
    for (const [b, base] of named.entries()) {
      const side = (which: 'visit' | 'base') => {
        const sum = base.interval[which].sum
        const times = base.times[which]
        return {
          counted: project(sum.counted, all),
          d7: project(sum.d7, all),
          d14: project(sum.d14, all),
          d30: project(sum.d30, all),
          days: project(sum.days, all),
          patients: project(times.patients, all),
          times: project(times.sum, all),
        }
      }
      expect(fu.bases[b]).toEqual({
        key: base.key,
        name: nameOf(data, base.key),
        visit: side('visit'),
        base: side('base'),
        got: project(base.base.sum, all),
        with: base.with.flatMap((key, i) => {
          const name = nameOf(data, key)
          return name === undefined ? [] : [{ key, name, days: project(base.withCounts[i]!.sum, all) }]
        }),
        only: project(base.only.sum, all),
      })
    }
    // 큰 줄 글 · 비교 줄은 지금 그대로
    expect(m.compare).toBe(`${nameOf(data, view.bases[0]!.key)} 받은 뒤 30일 안에 다시 온 비율이에요.`)
  })

  it('AC-17708.5: 원장님 빼기를 하면 부품 자료도 보이는 원장님만(숫자 자리도 그 차례로)', () => {
    const data = dataOf(peopleSources(LAST, { doctors: PEOPLE_DOCTORS_5 }))
    const view = data.slices.people.doctorRx!.view
    const skip = [view.doctors[1]!, view.doctors[3]!]
    const fu = vizOf(ok(model('c53a', data, { ...ALL, skip })).viz, 'custom').data as FuData
    const shown = view.doctors.map((doctor, i) => ({ doctor, i })).filter(({ doctor }) => !skip.includes(doctor))
    expect(fu.doctors).toEqual(shown.map(({ doctor }) => doctor))
    const at = shown.map(({ i }) => i)
    const base = view.bases[0]!
    expect(fu.bases[0]!.visit.counted).toEqual(project(base.interval.visit.sum.counted, at))
    expect(fu.bases[0]!.got).toEqual(project(base.base.sum, at))
    expect(JSON.stringify(fu)).not.toContain(skip[0])
  })
})

describe('AC-17708.4 · AC-17708.5 53c 원장님별 처방 비교 부품 자료(c53c:split)', () => {
  it('AC-17708.4: 그림 자리는 c53c:split, 자료 = 보이는 원장님 · 진료 건(합 · 요일 · 달) · 묶음 줄(합 · 요일 · 달) · 지금 묶음 탭 그림, fallback = 지금 표', () => {
    const data = dataOf()
    const view = data.slices.people.doctorRx!.view
    const m = ok(model('c53c', data))
    const part = vizOf(m.viz, 'custom')
    expect(part.key).toBe('c53c:split')
    expect(part.fallback).toEqual(m.table)
    const split = part.data as SplitData
    const all = view.doctors.map((_, i) => i)
    const splitOf = (counts: { sum: Per; week: Per[]; month: { key: string; value: Per }[] }) => ({
      sum: project(counts.sum, all),
      week: counts.week.map((per) => project(per, all)),
      month: counts.month.map((month) => ({ key: month.key, value: project(month.value, all) })),
    })
    expect(split.doctors).toEqual(view.doctors)
    expect(split.visits).toEqual(splitOf(view.visits))
    expect(split.lines).toEqual(view.compare.map((group) => ({ key: `group:${group.key}`, name: nameOf(data, group.key) ?? group.key, ...splitOf(group.counts) })))
    expect(split.lines.map((line) => line.name)).toEqual(m.table.rows.map((row) => row[0]))
    // 받는 HTML(부품 대신 표를 그림)에서도 지금 묶음 탭 그림을 볼 수 있게 바꿔 볼 그림(alt)으로 둔다
    expect(m.alt).toEqual(split.tabs)
    expect(m.compare).toBe('원장님 내원 100건 가운데 그 치료를 처방한 건수(%)예요')
  })

  it('AC-17708.4: 묶음을 거르면 그 묶음 줄이 맨 앞, 코드를 거르면 탭 맨 앞은 그 코드이고 나눠 보기 줄(묶음 칩)에는 코드가 없다', () => {
    const data = dataOf()
    const group = vizOf(ok(model('c53c', data, GROUP)).viz, 'custom').data as SplitData
    expect(group.lines[0]!.key).toBe(`group:${PEOPLE_KEYS.도수}`)
    const view = data.slices.people.doctorRx!.view
    const code = view.compare.flatMap((one) => one.codes)[0]!.code
    const byCode = ok(model('c53c', data, ctxOf({ kind: 'code', code })))
    const split = vizOf(byCode.viz, 'custom').data as SplitData
    expect(splitTabs(byCode).tabs[0]!.name).toBe(code.toUpperCase())
    expect(split.lines.map((line) => line.key)).toEqual(view.compare.map((one) => `group:${one.key}`))
  })

  it('AC-17708.5: 원장님 빼기를 하면 부품 자료도 보이는 원장님만', () => {
    const data = dataOf(peopleSources(LAST, { doctors: PEOPLE_DOCTORS_5 }))
    const view = data.slices.people.doctorRx!.view
    const skip = [view.doctors[0]!]
    const split = vizOf(ok(model('c53c', data, { ...ALL, skip })).viz, 'custom').data as SplitData
    expect(split.doctors).toEqual(view.doctors.slice(1))
    expect(split.visits.sum).toEqual(project(view.visits.sum, view.doctors.slice(1).map((_, i) => i + 1)))
    expect(JSON.stringify(split)).not.toContain(skip[0])
  })

  it('AC-17708.4: 하루 · 한 주 · 한 달로 볼 때 [기간 합계] 탭 그림은 지금처럼 비교할 쪽과 짝지은 막대다', () => {
    const now = dataOf()
    const was = dataOf(peopleSources(PEOPLE_PERIODS.q30d))
    const joined: BoardData = { ...now, period: { ...now.period, span: 'month' }, base: { data: was, name: '10월', nowName: '11월', lack: null } }
    const item = itemById('c53c')!
    const tabs = splitTabs(cardModel(item, joined, ALL))
    const bars = vizOf(tabs.tabs[0]!.viz, 'hbars')
    expect(bars.pairNames).toEqual(['10월', '11월'])
    const plain = vizOf(splitTabs(ok(model('c53c', was))).tabs.find((tab) => tab.name === tabs.tabs[0]!.name)!.viz, 'hbars').rows
    expect(bars.rows.length).toBeGreaterThan(0)
    for (const row of bars.rows) expect(row.prev?.value ?? null, row.label).toBe(plain.find((one) => one.label === row.label)?.value ?? null)
    expect(bars.rows.some((row) => row.prev !== null && row.prev !== undefined)).toBe(true)
  })
})
