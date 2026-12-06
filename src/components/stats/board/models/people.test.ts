import { describe, expect, it } from 'vitest'
import { injRates } from '@/components/stats/report/injRate'
import { compareYmd, monthRange } from '@/lib/analytics/dates'
import type { DoseRow } from '@/types/stats'
import type { BoardCtx, CardModel, RxPick, Viz } from '@/types/statsBoard'
import { blankSources, collectAll, type BoardData, type BoardSources } from '../collect'
import { itemsOf } from '../registry'
import { PEOPLE_KEYS, PEOPLE_PERIODS, peopleSources } from '../fixtures/people'
import { cardModel, NOT_READY } from './index'
import { MODELS } from './people'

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

  it('AC-10015.1: 53b · 53d는 원장님 줄 만들기 부품(custom)으로 감싸고 받는 HTML용 표를 같이 낸다', () => {
    const fresh = vizOf(ok(model('c53b')).viz, 'custom')
    expect(fresh.key).toBe('c53b:lines')
    expect(fresh.fallback.head[0]).toBe('기간')
    expect(fresh.fallback.rows.map((row) => row[0])).toEqual(['7일 안', '14일 안', '30일 안'])
    const dose = vizOf(ok(model('c53d')).viz, 'custom')
    expect(dose.key).toBe('c53d:lines')
  })

  it('AC-10015.1: 52 1회 신환은 줄면 좋은 카드라 표가 달마다 원장님 비율', () => {
    const m = ok(model('c52'))
    expect(m.table.head).toEqual(['달', '원장 A', '원장 B'])
    expect(m.table.rows).toHaveLength(6)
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
  it('AC-10015.5: 그 달 목표 대비 채운 막대(내원 건 · 신환 명 · 매출 만원)', () => {
    const src = peopleSources(LAST)
    const doc = src.months['2026-11']!.people!.docs.find((row) => row.name === '원장 A')!
    const m = ok(model('c60', dataOf(src)))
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

  it('AC-10034.3: 52 머리 글 `{M월} 다시 안 온 신환: …` · 칸 `{n}% ({신환}명 중 {once}명)` · 꼬리 글', () => {
    const m = ok(model('c52'))
    expect(m.phrase).toMatch(/^\d+월 다시 안 온 신환: 원장 A \d+\.\d% · 원장 B \d+\.\d%$/)
    const cells = m.table.rows.flatMap((row) => row.slice(1)).filter((cell) => cell !== '–')
    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) expect(cell).toMatch(/^\d+\.\d% \([\d,]+명 중 [\d,]+명\)$/)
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

  it('AC-10034.3: 53b 머리 글 `30일 안에 다시 온 신환: …` · 칸 `{n}% ({cohort}명 중 {within}명)` · 줄이 없을 때 안내 글', () => {
    const m = ok(model('c53b'))
    expect(m.phrase).toMatch(/^30일 안에 다시 온 신환: |^30일이 다 지난 신환이 없어 아직 셀 수 없어요$/)
    const cells = m.table.rows.flatMap((row) => row.slice(1)).filter((cell) => cell !== '–')
    for (const cell of cells) expect(cell).toMatch(/^\d+\.\d% \([\d,]+명 중 [\d,]+명\)$/)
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
  it('AC-10035.2: 53c → 묶음마다 탭, 탭 안은 원장님마다 가로 막대 {p}(표 칸과 같은 값)', () => {
    const data = dataOf()
    const doctors = data.slices.people.doctorRx!.view.doctors
    const m = ok(model('c53c', data))
    const tabs = vizOf(m.viz, 'tabs')
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(m.table.rows.map((row) => row[0]))
    for (const [t, tab] of tabs.tabs.entries()) {
      const bars = vizOf(tab.viz, 'hbars')
      const row = m.table.rows[t]!
      const want = doctors.flatMap((doctor, i) => (row[i + 1] === '–' ? [] : [{ label: doctor, value: Number.parseFloat(String(row[i + 1])), text: row[i + 1], max: 100 }]))
      expect(bars.rows).toEqual(want)
    }
    // 묶음을 거르면 그 묶음 탭이 맨 앞
    expect(vizOf(ok(model('c53c', data, GROUP)).viz, 'tabs').tabs[0]!.name).toBe('도수')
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

  it('AC-10035.2: 55 → 묶음마다 탭, 탭 안은 `{원장님} 신환` · `{원장님} 재진` 가로 막대(표 칸 글 그대로)', () => {
    const m = ok(model('c55'))
    const tabs = vizOf(m.viz, 'tabs')
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['주사', '도수', '충격파'].slice(0, tabs.tabs.length))
    const doctorRows = m.table.rows.filter((row) => row[0] !== '병원 전체')
    for (const [g, tab] of tabs.tabs.entries()) {
      const bars = vizOf(tab.viz, 'hbars')
      const want = doctorRows.flatMap((row) =>
        [
          [`${row[0]} 신환`, row[1 + g * 2]],
          [`${row[0]} 재진`, row[2 + g * 2]],
        ].flatMap(([label, text]) => (text === '–' ? [] : [{ label, value: Number.parseFloat(String(text)), text, max: 100 }])),
      )
      expect(bars.rows).toEqual(want)
      expect(bars.rows.length).toBeGreaterThan(0)
    }
  })

  it('AC-10035.2: 52 → 마지막 다 찬 달의 원장님마다 가로 막대, 바꿔 볼 그림(alt) = 달마다 선', () => {
    // 최근 30일: 12월은 아직 세는 중(settled 아님)이라 11월 막대
    for (const period of [LAST, PEOPLE_PERIODS.q30d]) {
      const data = dataOf(peopleSources(period))
      const m = ok(model('c52', data))
      const once = data.slices.people.once!
      const settled = [...once.all].reverse().find((row) => row.settled && row.docs.some((doc) => (doc.newPatients ?? 0) > 0))!
      const label = `${Number(settled.month.slice(5, 7))}월`
      const row = m.table.rows.find((line) => line[0] === label)!
      const bars = vizOf(m.viz, 'hbars')
      const want = ['원장 A', '원장 B'].flatMap((name, i) => {
        const cell = String(row[i + 1])
        return cell === '–' ? [] : [{ label: name, value: Number.parseFloat(cell), text: cell.split(' ')[0], max: 100 }]
      })
      expect(bars.rows, period.key).toEqual(want)
      const lines = vizOf(m.alt, 'lines')
      expect(lines.labels).toEqual(m.table.rows.map((line) => line[0]))
    }
  })

  it('AC-10035.2: 53a → 마지막 다 찬 달의 원장님마다 가로 막대, 바꿔 볼 그림(alt) = 달마다 선', () => {
    // 최근 30일(11/5~12/4): 12월은 다 지나지 않아 머리 글은 12월이어도 막대는 11월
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
    expect(m.phrase).toBe(`12월 30일 안에 다시 온 비율: ${doctors[0]} 20.0% · ${doctors[1]} –`)
    expect(vizOf(m.viz, 'hbars').rows).toEqual([
      { label: doctors[0], value: 30, text: '30.0%', max: 100 },
      { label: doctors[1], value: 25, text: '25.0%', max: 100 },
    ])
    const lines = vizOf(m.alt, 'lines')
    expect(lines.labels).toEqual(['11월', '12월'])
    expect(lines.series).toEqual([
      { name: doctors[0], values: [30, 20] },
      { name: doctors[1], values: [25, null] },
    ])
    expect(compareYmd(monthRange('2026-12').to, period.range.to)).toBeGreaterThan(0)
    // 다 찬 달이 없으면(12월만) 선만
    const only = ok(model('c53a', dataOf(withInterval(peopleSources(PEOPLE_PERIODS.q30d), { '2026-12': per['2026-12']! }))))
    expect(vizOf(only.viz, 'lines').labels).toEqual(['12월'])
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
