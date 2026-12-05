import { describe, expect, it } from 'vitest'
import {
  RX_BOARD_GROUPS,
  RX_KEYS,
  RX_PERIOD,
  RX_PERIOD_LAST,
  RX_PERIODS,
  RX_TOTALS,
  boardTotalsOf,
  rxData,
  rxSetOf,
  rxSources,
} from '@/components/stats/board/fixtures/rx'
import type { BoardCtx, CardModel, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData } from '../collect'
import { blankSources } from '../collect'
import { itemsOf } from '../registry'
import { MODELS, rxSummaryCell } from './rx'

// 진료·처방 탭 카드 모델(stats-board REQ-10014 · AC-10005.2 · AC-10004.7). 시험 자료는 fixtures/rx.ts(지어낸 값)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DOC: BoardCtx = { doc: '01', rx: { kind: 'all' }, cmp: 'prev' }
const GROUP = (i: number): BoardCtx => ({ doc: null, rx: { kind: 'group', key: RX_KEYS[i]! }, cmp: 'prev' })
const CODE: BoardCtx = { doc: null, rx: { kind: 'code', code: 'DS060' }, cmp: 'prev' }
const YOY: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'yoy' }
const CTXS = [ALL, DOC, GROUP(1), CODE, YOY, { ...DOC, rx: { kind: 'group', key: RX_KEYS[2]! } } as BoardCtx]

const IDS = ['cRX', 'c42', 'c45', 'c46', 'c43', 'c44', 'c47', 'c48', 'c49']

function model(id: string, data: BoardData = rxData(), ctx: BoardCtx = ALL): CardModel {
  const fn = MODELS[id]
  if (fn === undefined) throw new Error(`모델 없음 ${id}`)
  return fn(data, ctx)
}
function ok(m: CardModel): Extract<CardModel, { kind: 'ok' }> {
  if (m.kind !== 'ok') throw new Error(`ok가 아님: ${JSON.stringify(m)}`)
  return m
}
function vizOf<K extends Viz['kind']>(m: CardModel, kind: K): Extract<Viz, { kind: K }> {
  const viz = ok(m).viz
  if (viz === null || viz.kind !== kind) throw new Error(`그림이 ${kind}가 아님: ${viz?.kind}`)
  return viz as Extract<Viz, { kind: K }>
}

// 끝나지 않는 수 · undefined · 'NaN' 같은 글이 어디에도 없는지(JSON은 NaN을 null로 바꾸므로 직접 훑는다)
function badValues(value: unknown, path = '$'): string[] {
  if (value === undefined) return [path]
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [path]
  if (typeof value === 'string') return /NaN|undefined|Infinity/.test(value) ? [`${path}=${value}`] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => badValues(item, `${path}[${i}]`))
  if (value !== null && typeof value === 'object') return Object.entries(value).flatMap(([key, item]) => badValues(item, `${path}.${key}`))
  return []
}

describe('AC-10014.1 탭 카드 아홉 모두 모델이 있다', () => {
  it('AC-10014.1: 진료·처방 탭 항목은 이 아홉이고 모두 모델이 있으며 다른 탭 항목은 없다', () => {
    expect(itemsOf('rx').map((item) => item.id).sort()).toEqual([...IDS].sort())
    expect(Object.keys(MODELS).sort()).toEqual([...IDS].sort())
  })
})

describe('AC-10014.2 · AC-10014.3 처방별 한눈에(cRX)', () => {
  it('AC-10014.2: 머리 칸 · 묶음 여덟 줄 · 줄 열쇠 · 코드 펼침 · 아래 안내 글', () => {
    const m = ok(model('cRX'))
    const viz = vizOf(m, 'table')
    expect(viz).toMatchObject({ sortable: true, expandable: true, clickRows: true })
    expect(viz.table).toEqual(m.table)
    expect(m.table.head).toEqual(['처방', '환자', '신환', '재진', '내원(건)', '매출', '건당', '7일', '14일', '30일', '1회 비율', '지난 30일 대비'])
    expect(m.table.lefts).toEqual([0])
    expect(m.table.rows.map((row) => row[0])).toEqual(RX_BOARD_GROUPS.map((g) => g.name))
    expect(m.table.rowKeys).toEqual(RX_KEYS)
    expect(m.table.children?.[RX_KEYS[0]!]?.map((row) => row[0])).toEqual(['PT01 물리치료 기본', 'PT02 물리치료 심층'])
    expect(m.table.children?.[RX_KEYS[7]!]?.map((row) => row[0])).toEqual(['TR01'])
    // 아래 안내 글('줄을 누르면 …')은 표 그림(viz/Table, clickRows)이 그린다 — 비교 한 줄에 또 쓰지 않는다(두 번 보임)
    expect(m.compare).toBeNull()
    expect(m.phrase).toBe('처방 8묶음 · 코드 12개')
  })

  it('AC-10014.3: 칸 값 — 환자 · 신환 · 재진 · 내원 · 매출(만 원 버림) · 건당 · 재방문율(무리 기준, 소수 첫째 버림) · 1회 비율 · 비교', () => {
    const m = ok(model('cRX'))
    // 묶음 0: 환자 120 · 신환 24 · 내원 300 · 재진 276 · 무리 18(7일 5 · 14일 9 · 30일 12 · 1회 3) · 비교 270 · 매출 12,000,000
    expect(m.table.rows[0]).toEqual(['물리치료', '120명', '24명', '276건', '300건', '1,200만원', '40,000원', '27.7%', '50.0%', '66.6%', '16.6%', '▲ +11.1%'])
    // 묶음 1: 내원 270 · 비교 297(줄어듦) · 매출 18,000,000
    expect(m.table.rows[1]?.[5]).toBe('1,800만원')
    expect(m.table.rows[1]?.[11]).toBe('▼ −9.0%')
    // 묶음 7: 비교 null · 매출 줄 없음
    expect(m.table.rows[7]?.[11]).toBeNull()
    expect(m.table.rows[7]?.[5]).toBe('0만원')
    expect(m.table.children?.[RX_KEYS[0]!]?.[0]).toEqual(['PT01 물리치료 기본', '72명', '14명', '166건', '180건', '900만원', '50,000원', '30.0%', '50.0%', '70.0%', '20.0%', '▲ +11.1%'])
  })

  it('AC-10014.3: 무리가 0이면 재방문율 · 1회 비율은 null(–)이고, 매출이 없으면 매출 · 건당은 null이다', () => {
    const src = rxSources({ revenue: null })
    const totals = structuredClone(RX_TOTALS)
    totals.all.lines[RX_KEYS[0]!]!.cohort = 0
    const m = ok(model('cRX', rxData({ ...src, totals: boardTotalsOf(totals) })))
    expect(m.table.rows[0]?.slice(5, 11)).toEqual([null, null, null, null, null, null])
  })

  it('AC-10005.2: 원장님을 고르면 그 원장님 합계이고 매출 · 건당은 원장님별로 나눌 수 없어 null이다', () => {
    const m = ok(model('cRX', rxData(), DOC))
    expect(m.table.rows[0]?.slice(1, 5)).toEqual(['72명', '14명', '166건', '180건'])
    expect(m.table.rows[0]?.[5]).toBeNull()
    expect(m.table.rows[0]?.[6]).toBeNull()
  })

  it("AC-10026.1: 원장님 칸 열쇠는 'd:' + 코드이고, 숫자만 6자리 원장님 코드를 골라도 docKey로 읽어 같은 카드다", () => {
    expect(Object.keys(RX_TOTALS.byDoc).sort()).toEqual(['d:01', 'd:02'])
    const src = rxSources()
    const swap = <T,>(value: T): T => JSON.parse(JSON.stringify(value).replaceAll('"d:01"', '"d:123456"')) as T
    const renamed = rxData({ ...src, totals: swap(src.totals), months: swap(src.months) })
    const NUM: BoardCtx = { ...DOC, doc: '123456' }
    for (const item of itemsOf('rx')) {
      expect(model(item.id, renamed, NUM), item.id).toEqual(model(item.id, rxData(), DOC))
      expect(model(item.id, renamed, { ...NUM, rx: { kind: 'group', key: RX_KEYS[2]! } }), item.id).toEqual(model(item.id, rxData(), { ...DOC, rx: { kind: 'group', key: RX_KEYS[2]! } }))
    }
  })

  it('AC-10005.2: 처방을 고르면 줄은 그대로이고 한 줄 글이 그 처방 숫자다(묶음 · 코드)', () => {
    expect(ok(model('cRX', rxData(), GROUP(1))).phrase).toBe('도수치료 · 환자 108명 · 내원 270건')
    expect(ok(model('cRX', rxData(), CODE)).phrase).toBe('DS060 도수치료 60분 · 환자 43명 · 내원 108건')
    expect(ok(model('cRX', rxData(), GROUP(1))).table.rows).toHaveLength(8)
  })

  it('AC-10014.2: 비교 이름은 고른 비교를 따른다(달 · 작년 같은 때)', () => {
    expect(ok(model('cRX', rxData(rxSources({ period: RX_PERIOD_LAST })))).table.head.at(-1)).toBe('10월 대비')
    const yoy = ok(model('cRX', rxData(), YOY))
    expect(yoy.table.head.at(-1)).toBe('작년 같은 때 대비')
    expect(yoy.table.rows.every((row) => row.at(-1) === null)).toBe(true)
    expect(yoy.compare).toBe('작년 같은 달과는 견줄 수 없어요')
  })
})

describe('AC-10014.1 이미 있는 카드(42 · 45 · 43 · 44)는 지금 셈과 같은 숫자다', () => {
  it('AC-10014.1: 42 묶음별 추세 = 저장된 날 묶음 줄(신환 · 재진 · 환자 대비 · 비교)', () => {
    const data = rxData()
    const saved = data.slices.rx.saved!
    const m = ok(model('c42', data))
    expect(m.table.head).toEqual(['묶음', '신환 (명)', '재진 (건)', '환자 대비', '지난 30일 대비'])
    expect(m.table.rowKeys).toEqual(RX_KEYS)
    const g = saved.groups[RX_KEYS[0]!]!
    expect(m.table.rows[0]?.slice(0, 3)).toEqual(['물리치료', `${g.newCount.toLocaleString('en-US')}명`, `${g.returningCount.toLocaleString('en-US')}건`])
    const share = Math.trunc((g.count * 1000) / saved.visits)
    expect(m.table.rows[0]?.[3]).toBe(`${Math.trunc(share / 10)}.${share % 10}%`)
    expect(vizOf(m, 'table').clickRows).toBe(false)
  })

  it('AC-10014.1: 비교 칸이 같으면(버려서 0) 화살표 없이 – 0이다(– 0.0% · −0.0%를 쓰지 않는다)', () => {
    const changes = ok(model('c42')).table.rows.map((row) => row.at(-1))
    expect(changes).toContain('– 0')
    expect(changes.filter((cell) => typeof cell === 'string' && /0\.0%/.test(cell))).toEqual([])
    for (const cell of changes) if (typeof cell === 'string' && cell.startsWith('–')) expect(cell).toBe('– 0')
  })

  it('AC-10014.1: 45 치료 건수 = 저장된 날 묶음 건수 합(묶음 차례), 가장 많은 묶음 한 줄 글', () => {
    const data = rxData()
    const saved = data.slices.rx.saved!
    const viz = vizOf(model('c45', data), 'hbars')
    const filled = RX_BOARD_GROUPS.filter((g) => (saved.groups[g.key]?.count ?? 0) > 0)
    expect(viz.rows.map((row) => row.label)).toEqual(filled.map((g) => g.name))
    expect(viz.rows.map((row) => row.value)).toEqual(filled.map((g) => saved.groups[g.key]!.count))
    expect(viz.rows[0]?.text).toBe(`${saved.groups[RX_KEYS[0]!]!.count.toLocaleString('en-US')}건`)
    expect(ok(model('c45', data)).phrase).toBe(`물리치료 ${viz.rows[0]?.text}이 가장 많아요`)
    expect(ok(model('c45', data, GROUP(1))).phrase).toBe(`도수치료 ${viz.rows[1]?.text}`)
  })

  it('AC-10014.1: 43 처방 골라 보기 = 저장된 날 코드 줄(특수 부품, 받는 HTML은 많은 차례 10줄 표)', () => {
    const data = rxData()
    const m = ok(model('c43', data))
    const viz = vizOf(m, 'custom')
    expect(viz.key).toBe('c43')
    const saved = data.slices.rx.saved!.codes
    const shown = viz.data as { head: string[]; rows: { code: string; name: string; count: number; cells: (string | null)[] }[] }
    expect(shown.head).toEqual(viz.fallback.head)
    expect(shown.rows.map((row) => row.code)).toEqual(saved.map((line) => line.key.slice(5)))
    expect(shown.rows[0]).toMatchObject({ code: 'PT01', name: '물리치료 기본', count: saved[0]!.count })
    expect(shown.rows[0]?.cells.slice(0, 5)).toEqual(['PT01', '물리치료 기본', `${saved[0]!.count.toLocaleString('en-US')}건`, `${saved[0]!.newCount}명`, `${saved[0]!.returningCount.toLocaleString('en-US')}건`])
    expect(viz.fallback.head).toEqual(['코드', '이름', '건수', '신환', '재진', '지난 30일 대비'])
    expect(viz.fallback.rows.length).toBeLessThanOrEqual(10)
    expect(viz.fallback.rowKeys?.[0]).toBe('code:PT01')
    expect(viz.fallback.rows[0]?.slice(0, 2)).toEqual(['PT01', '물리치료 기본'])
  })

  it('AC-10014.1: 44 함께 받은 치료 = 기준 묶음 날 가운데 함께 받은 날 몫(doctorRx 셈과 같은 합계, 소수 첫째 버림), 앞 묶음 다섯', () => {
    const viz = vizOf(model('c44'), 'heat')
    const five = RX_BOARD_GROUPS.slice(0, 5).map((g) => g.name)
    expect(viz.rows).toEqual(five)
    expect(viz.cols).toEqual(five)
    expect(viz.unit).toBe('%')
    const base = RX_TOTALS.all.together.base[RX_KEYS[0]!]!
    const pair = RX_TOTALS.all.together.pairs[`${RX_KEYS[0]}>${RX_KEYS[1]}`]!
    expect(viz.cells[0]?.[1]).toBe(Math.trunc((pair * 1000) / base) / 10)
    expect(viz.cells[0]?.[0]).toBeNull()
    expect(ok(model('c44')).table.rowKeys).toEqual(RX_KEYS.slice(0, 5))
    expect(ok(model('c44')).phrase).toMatch(/^.+ 받은 날 \d+(\.\d)?%는 .+도 받아요$/)
  })
})

describe('AC-10014.4 46 진료만 온 비율 · 47 치료 넘어감 흐름', () => {
  it('AC-10014.4: 46 = 달마다 진료만 온 내원 ÷ 내원(12달, 이번 달 집계 중), 큰 숫자는 마지막 다 찬 달', () => {
    const m = ok(model('c46'))
    const viz = vizOf(m, 'bars')
    expect(viz.labels).toEqual(['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'])
    expect(viz.values[0]).toBe(20)
    expect(viz.values[2]).toBeNull()
    expect(viz).toMatchObject({ unit: '%', partialLast: true })
    expect(m.num).toEqual({ value: 15.7, unit: '%', digits: 1 }) // 11월 330 ÷ 2100
    expect(m.delta).toEqual({ abs: -0.4, pct: null, unit: '%', rate: true, better: 'down' }) // 10월 16.1%
    expect(m.compare).toBe('치료 없이 진찰·약만 받은 내원 330건')
    expect(m.alt).toMatchObject({ kind: 'lines', labels: viz.labels, unit: '%' })
  })

  it('AC-10014.4: 46 원장님을 고르면 그 원장님 달 값이다', () => {
    const viz = vizOf(model('c46', rxData(), DOC), 'bars')
    expect(viz.values[0]).toBe(20.8) // 250 ÷ 1200
  })

  it('AC-10014.4: 46 저장된 달이 없으면 이 기간 합계 값 하나만 보이고, 둘 다 없으면 빈 자리다', () => {
    const m = ok(model('c46', rxData(rxSources({ months: {} }))))
    expect(m.num).toEqual({ value: 18.6, unit: '%', digits: 1 })
    expect(m.viz).toBeNull()
    expect(model('c46', rxData(rxSources({ months: {}, totals: null }))).kind).toBe('empty')
  })

  it('AC-10014.4: 47 = 첫 치료 묶음 → 다음 내원 다른 묶음 짝마다 몫, 몫 큰 차례 상위 6줄', () => {
    const m = ok(model('c47'))
    const viz = vizOf(m, 'hbars')
    expect(viz.rows).toHaveLength(6)
    const values = viz.rows.map((row) => row.value)
    expect([...values].sort((a, b) => b - a)).toEqual(values)
    expect(viz.rows[0]?.label).toBe('주사 → 도수치료')
    expect(m.phrase).toBe(`주사 받은 신환 ${viz.rows[0]?.text}가 다음에 도수치료로 넘어가요`)
    expect(m.table.head).toEqual(['첫 치료', '다음 치료', '몫'])
  })

  it('AC-10005.2: 47 처방을 고르면 그 처방에서 넘어간 줄만 보인다(없으면 모두)', () => {
    const viz = vizOf(model('c47', rxData(), GROUP(0)), 'hbars')
    expect(viz.rows.map((row) => row.label)).toEqual(['물리치료 → 도수치료', '물리치료 → 주사'])
    expect(vizOf(model('c47', rxData(), GROUP(7)), 'hbars').rows).toHaveLength(6)
  })
})

describe('AC-10014.5 48 · 49 상병 부위', () => {
  it('AC-10014.5: 48 = 부위마다 환자 · 매출(환자 많은 차례, 0명 부위 뺌, 기타는 끝), 기타 [펼치기] 자료는 코드 · N명과 그 밖 한 줄', () => {
    const m = ok(model('c48'))
    const viz = vizOf(m, 'custom')
    expect(viz.key).toBe('c48')
    const fallback: TableModel = viz.fallback
    expect(fallback.head).toEqual(['부위', '환자', '매출'])
    expect(fallback.rows.map((row) => row[0])).toEqual(['허리', '무릎', '어깨', '목', '손목·손', '발목·발', '팔꿈치', '기타'])
    expect(fallback.rows[0]).toEqual(['허리', '412명', '3,502만원'])
    expect(fallback.rowKeys?.at(-1)).toBe('part:other')
    expect(fallback.children?.['part:other']).toEqual([
      ['M7966', '12명', null],
      ['R51', '8명', null],
      ['그 밖 4개 코드', '9명', null],
    ])
    expect(m.table).toEqual(fallback)
    expect(m.phrase).toBe('허리 환자가 가장 많아요 (29.4%)') // 412 ÷ 1,399(기타 포함 부위 합)
    const shown = viz.data as { rows: { label: string; value: number; text: string }[]; other: unknown[] }
    expect(shown.rows).toHaveLength(8)
    expect(shown.rows[0]).toMatchObject({ label: '허리', value: 412, text: '412명 · 3,502만원' })
    expect(shown).toMatchObject({
      other: [
        { label: 'M7966', text: '12명', mono: true },
        { label: 'R51', text: '8명', mono: true },
        { label: '그 밖 4개 코드', text: '9명', mono: false },
      ],
    })
  })

  it('AC-10014.5: 49 = 부위마다 내원 가운데 묶음을 받은 몫(소수 첫째 버림), 내원 많은 차례 · 기타 끝, 앞 묶음 다섯', () => {
    const viz = vizOf(model('c49'), 'heat')
    expect(viz.rows).toEqual(['허리', '무릎', '어깨', '목', '손목·손', '발목·발', '팔꿈치', '기타'])
    expect(viz.cols).toEqual(RX_BOARD_GROUPS.slice(0, 5).map((g) => g.name))
    const back = RX_TOTALS.all.dx!.parts.find((p) => p.part === 'back')!
    expect(viz.cells[0]?.[0]).toBe(Math.trunc((back.groups[RX_KEYS[0]!]! * 1000) / back.visits) / 10)
    expect(viz.cells[0]).toHaveLength(5)
    expect(ok(model('c49')).phrase).toMatch(/^.+ 환자는 .+[을를] 더 많이 받아요 \(\d+(\.\d)?%\)$/)
  })

  it('AC-10014.5: 0.18.0 미만 도우미(상병 없음)면 48 · 49는 "도우미를 업데이트하면 보여요"다', () => {
    const old = structuredClone(RX_TOTALS)
    old.all.dx = null
    const data = rxData(rxSources({ totals: boardTotalsOf(old) }))
    for (const id of ['c48', 'c49']) expect(model(id, data)).toEqual({ kind: 'empty', note: { title: '도우미를 업데이트하면 보여요', text: '' } })
    const oldHelper = rxData(rxSources({ totals: null, helper: { version: '0.17.0', board: false } }))
    for (const id of ['c48', 'c49']) expect(model(id, oldHelper)).toEqual({ kind: 'empty', note: { title: '도우미를 업데이트하면 보여요', text: '' } })
  })
})

describe('AC-10004.6 빈 자리 까닭', () => {
  it('AC-10004.6: 의사랑 의원이면 비트 칸 카드는 "의사랑 의원은 셀 수 없어요"다', () => {
    const data = rxData(rxSources({ clinic: { name: '샘플정형외과의원', emr: 'uisarang', hours: null } }))
    for (const id of ['cRX', 'c46', 'c44', 'c47', 'c48', 'c49']) expect(model(id, data)).toEqual({ kind: 'empty', note: { title: '의사랑 의원은 셀 수 없어요', text: '' } })
  })

  it('AC-10004.6: board 합계가 없으면 비트 칸 카드는 지금 BitEmpty 글이고, 저장된 날이 없으면 42 · 45 · 43은 자료 없음이다', () => {
    const data = rxData(rxSources({ totals: null, months: {} }))
    for (const id of ['cRX', 'c46', 'c44', 'c47']) expect(model(id, data)).toEqual({ kind: 'empty', note: { title: '이 기간은 아직 불러오지 않았어요', text: '[이 기간 불러오기]를 누르면 보여요.' } })
    const noDays = rxData(rxSources({ days: null }))
    for (const id of ['c42', 'c45', 'c43']) expect(model(id, noDays)).toEqual({ kind: 'empty', note: { title: '자료 없음', text: '이 기간에 저장된 처방 숫자가 없어요.' } })
  })

  it('AC-10004.6: 원장님을 골랐는데 board 합계가 없으면 42 · 45도 불러오기 글이다(저장된 날에는 원장님 나눔이 없다)', () => {
    const data = rxData(rxSources({ totals: null }))
    for (const id of ['c42', 'c45']) expect(model(id, data, DOC).kind).toBe('empty')
  })
})

describe('AC-10004.7 어느 칸에도 NaN · undefined · Infinity가 없다', () => {
  it('AC-10004.7: 카드 아홉 × 기간 셋 × 거르기(전체 · 원장님 · 묶음 · 코드 · 작년 · 원장님+묶음)', () => {
    for (const period of RX_PERIODS) {
      const data = rxData(rxSources({ period }))
      for (const id of IDS) for (const ctx of CTXS) expect(badValues(model(id, data, ctx)), `${id} ${period.key} ${JSON.stringify(ctx)}`).toEqual([])
    }
  })

  it('AC-10004.7: 자료가 하나도 없거나 0뿐이어도 그렇다', () => {
    const blank = rxData({ ...blankSources(RX_PERIOD), rxGroups: [], clinic: { name: '', emr: 'bit', hours: null } })
    const zero = rxData(rxSources({ totals: boardTotalsOf({ cohort: null, all: rxSetOf(0), byDoc: {} }) }))
    for (const data of [blank, zero]) for (const id of IDS) for (const ctx of CTXS) expect(badValues(model(id, data, ctx)), id).toEqual([])
  })
})

describe('AC-10002.7 위 4칸: 카드 모델과 같은 값', () => {
  it('AC-10002.7: 치료 받은 내원 = 46의 마지막 다 찬 달 (내원 − 진료만) ÷ 내원, 변화는 %p', () => {
    expect(rxSummaryCell(rxData(), ALL, '치료 받은 내원')).toEqual({
      num: { value: 84.2, unit: '%', digits: 1 },
      delta: { abs: 0.4, pct: null, unit: '%', rate: true, better: 'up' },
    })
  })

  it('AC-10002.7: grp1~grp3 = 45의 묶음 차례 건수와 비교 변화', () => {
    const data = rxData()
    const viz = vizOf(model('c45', data), 'hbars')
    const g = data.slices.rx.saved!.groups[RX_KEYS[1]!]!
    const cell = rxSummaryCell(data, ALL, 'grp2')
    expect(cell?.num).toEqual({ value: viz.rows[1]!.value, unit: '건', digits: 0 })
    expect(cell?.delta).toMatchObject({ abs: g.count - g.prev!, unit: '건', rate: false, better: 'up' })
    expect(rxSummaryCell(data, ALL, 'grp9')).toBeNull()
    expect(rxSummaryCell(data, ALL, '모르는 칸')).toBeNull()
  })
})
