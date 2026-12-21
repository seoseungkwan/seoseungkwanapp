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
  rxDays,
  rxSetOf,
  rxSources,
} from '@/components/stats/board/fixtures/rx'
import type { DayPayload } from '@/types/payload'
import type { BoardCtx, CardModel, TableModel, Viz } from '@/types/statsBoard'
import type { BoardData } from '../collect'
import { blankSources } from '../collect'
import { itemsOf } from '../registry'
import { c43Blank, c43Pick, c43Total, MODELS, rxSummaryCell, type C43Data, type C43Row } from './rx'

// 진료·처방 탭 카드 모델(stats-board REQ-10014 · AC-10005.2 · AC-10004.7). 시험 자료는 fixtures/rx.ts(지어낸 값)

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DOC: BoardCtx = { doc: '01', rx: { kind: 'all' }, cmp: 'prev' }
const GROUP = (i: number): BoardCtx => ({ doc: null, rx: { kind: 'group', key: RX_KEYS[i]! }, cmp: 'prev' })
const CODE: BoardCtx = { doc: null, rx: { kind: 'code', code: 'DS060' }, cmp: 'prev' }
const YOY: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'yoy' }
const CTXS = [ALL, DOC, GROUP(1), CODE, YOY, { ...DOC, rx: { kind: 'group', key: RX_KEYS[2]! } } as BoardCtx]

const IDS = ['cRX', 'c42', 'c45', 'c46', 'c43', 'c44', 'c47', 'c48', 'c49']
const NOT_LOADED = {
  title: '이 기간 숫자가 아직 없어요',
  text: '비트 PC에서 [이 기간 불러오기]를 누르면 보여요. 다른 병원을 볼 때는 그 병원 비트 PC에서 웹앱을 열면 저장돼요.',
}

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
  it('AC-10014.2 · AC-10034.3: 머리 칸 · 묶음 여덟 줄 · 줄 열쇠 · 코드 펼침 · 아래 안내 글', () => {
    const m = ok(model('cRX'))
    const viz = vizOf(m, 'table')
    expect(viz).toMatchObject({ sortable: true, expandable: true, clickRows: true })
    expect(viz.table).toEqual(m.table)
    expect(m.table.head).toEqual(['처방', '환자 (명)', '신환 (명)', '재진 (건)', '내원 (건)', '매출', '한 번 평균 진료비', '7일 안 다시 받음', '14일 안 다시 받음', '30일 안 다시 받음', '한 번만 받음', '지난 30일보다 내원'])
    expect(m.table.lefts).toEqual([0])
    expect(m.table.rows.map((row) => row[0])).toEqual(RX_BOARD_GROUPS.map((g) => g.name))
    expect(m.table.rowKeys).toEqual(RX_KEYS)
    expect(m.table.children?.[RX_KEYS[0]!]?.map((row) => row[0])).toEqual(['PT01 물리치료 기본', 'PT02 물리치료 심층'])
    expect(m.table.children?.[RX_KEYS[7]!]?.map((row) => row[0])).toEqual(['TR01'])
    // 아래 안내 글('줄을 누르면 …')은 표 그림(viz/Table, clickRows)이 그린다 — 비교 한 줄에 또 쓰지 않는다(두 번 보임)
    expect(m.compare).toBeNull()
    expect(m.phrase).toBe('처방 묶음 8개 · 코드 12개를 한 표에 모았어요')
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

  it('AC-10005.2 · AC-10034.3: 처방을 고르면 줄은 그대로이고 한 줄 글이 그 처방 숫자다(묶음 · 코드)', () => {
    expect(ok(model('cRX', rxData(), GROUP(1))).phrase).toBe('도수치료: 환자 108명이 모두 270건 받았어요')
    expect(ok(model('cRX', rxData(), CODE)).phrase).toBe('DS060 도수치료 60분: 환자 43명이 모두 108건 받았어요')
    expect(ok(model('cRX', rxData(), GROUP(1))).table.rows).toHaveLength(8)
  })

  it('AC-10014.2 · AC-10034.3: 비교 이름은 고른 비교를 따른다(달 · 작년 같은 때)', () => {
    expect(ok(model('cRX', rxData(rxSources({ period: RX_PERIOD_LAST })))).table.head.at(-1)).toBe('10월보다 내원')
    const yoy = ok(model('cRX', rxData(), YOY))
    expect(yoy.table.head.at(-1)).toBe('작년 같은 때보다 내원')
    expect(yoy.table.rows.every((row) => row.at(-1) === null)).toBe(true)
    expect(yoy.compare).toBe('작년 같은 달과는 견줄 수 없어요')
  })
})

describe('AC-10014.1 이미 있는 카드(42 · 45 · 43 · 44)는 지금 셈과 같은 숫자다', () => {
  it('AC-10014.1 · AC-10034.3: 42 묶음별 추세 = 저장된 날 묶음 줄(신환 · 재진 · 전체 내원 중 · 비교)', () => {
    const data = rxData()
    const saved = data.slices.rx.saved!
    const m = ok(model('c42', data))
    expect(m.table.head).toEqual(['치료 묶음', '신환 (명)', '재진 (건)', '전체 내원 중', '지난 30일보다'])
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

  it('AC-10014.1 · AC-10034.3: 43 처방 골라 보기 = 저장된 날 코드 줄(특수 부품, 받는 HTML은 많은 차례 10줄 표)', () => {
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
    expect(viz.fallback.head).toEqual(['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', '지난 30일보다'])
    expect(viz.fallback.rows.length).toBeLessThanOrEqual(10)
    expect(viz.fallback.rowKeys?.[0]).toBe('code:PT01')
    expect(viz.fallback.rows[0]?.slice(0, 2)).toEqual(['PT01', '물리치료 기본'])
  })

  it('AC-10014.1 · AC-10034.3: 44 함께 받은 치료 = 기준 묶음 날 가운데 함께 받은 날 비율(doctorRx 셈과 같은 합계, 소수 첫째 버림), 앞 묶음 다섯 — 색칸은 표에', () => {
    const m = ok(model('c44'))
    const five = RX_BOARD_GROUPS.slice(0, 5).map((g) => g.name)
    expect(m.table.head).toEqual(['이 치료를 받은 날', ...five])
    expect(m.table.rows.map((row) => row[0])).toEqual(five)
    const base = RX_TOTALS.all.together.base[RX_KEYS[0]!]!
    const pair = RX_TOTALS.all.together.pairs[`${RX_KEYS[0]}>${RX_KEYS[1]}`]!
    expect(m.table.rows[0]?.[2]).toBe(`${(Math.trunc((pair * 1000) / base) / 10).toFixed(1)}%`)
    expect(m.table.rows[0]?.[1]).toBeNull()
    expect(m.table.rowKeys).toEqual(RX_KEYS.slice(0, 5))
    expect(m.phrase).toMatch(/^.+[을를] 받은 날 가운데 \d+(\.\d)?%는 .+도 함께 받아요$/)
  })
})

describe('AC-10014.4 46 진료만 온 비율 · 47 치료 넘어감 흐름', () => {
  it('AC-10014.4 · AC-10034.3: 46 = 달마다 진료만 온 내원 ÷ 내원(12달, 이번 달 집계 중), 큰 숫자는 마지막 다 찬 달', () => {
    const m = ok(model('c46'))
    const viz = vizOf(m, 'bars')
    expect(viz.labels).toEqual(['1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월', '12월'])
    expect(viz.values[0]).toBe(20)
    expect(viz.values[2]).toBeNull()
    expect(viz).toMatchObject({ unit: '%', partialLast: true })
    expect(m.num).toEqual({ value: 15.7, unit: '%', digits: 1 }) // 11월 330 ÷ 2100
    expect(m.delta).toEqual({ abs: -0.4, pct: null, unit: '%', rate: true, better: 'down' }) // 10월 16.1%
    expect(m.compare).toBe('11월 내원 2,100건 가운데 330건이 진찰·약만 받았어요')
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

  it('AC-10014.4 · AC-10034.3: 47 = 첫 치료 묶음 → 다음 내원 다른 묶음 짝마다 비율, 큰 차례 상위 6줄', () => {
    const m = ok(model('c47'))
    const viz = vizOf(m, 'hbars')
    expect(viz.rows).toHaveLength(6)
    const values = viz.rows.map((row) => row.value)
    expect([...values].sort((a, b) => b - a)).toEqual(values)
    expect(viz.rows[0]?.label).toBe('주사 → 도수치료')
    expect(m.phrase).toBe(`주사 받은 신환 ${viz.rows[0]?.text}가 다음에 도수치료로 넘어가요`)
    expect(m.table.head).toEqual(['첫날 치료', '다음 번 치료', '첫날 그 치료 받은 신환 중'])
  })

  it('AC-10005.2: 47 처방을 고르면 그 처방에서 넘어간 줄만 보인다(없으면 모두)', () => {
    const viz = vizOf(model('c47', rxData(), GROUP(0)), 'hbars')
    expect(viz.rows.map((row) => row.label)).toEqual(['물리치료 → 도수치료', '물리치료 → 주사'])
    expect(vizOf(model('c47', rxData(), GROUP(7)), 'hbars').rows).toHaveLength(6)
  })
})

describe('AC-10014.5 48 · 49 상병 부위', () => {
  it('AC-10014.5 · AC-10034.3: 48 = 부위마다 환자 · 매출(환자 많은 차례, 0명 부위 뺌, 기타는 끝), 기타 [펼치기] 자료는 코드 · N명과 그 밖 한 줄', () => {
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
    expect(m.phrase).toBe('허리 환자가 가장 많아요 (전체 환자의 29.4%)') // 412 ÷ 1,399(기타 포함 부위 합)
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

  it('AC-10014.5 · AC-10034.3: 49 = 부위마다 내원 가운데 묶음을 받은 비율(소수 첫째 버림), 내원 많은 차례 · 기타 끝, 앞 묶음 다섯 — 모든 칸은 표에', () => {
    const m = ok(model('c49'))
    expect(m.table.rows.map((row) => row[0])).toEqual(['허리', '무릎', '어깨', '목', '손목·손', '발목·발', '팔꿈치', '기타'])
    expect(m.table.head).toEqual(['부위', ...RX_BOARD_GROUPS.slice(0, 5).map((g) => g.name)])
    const back = RX_TOTALS.all.dx!.parts.find((p) => p.part === 'back')!
    expect(m.table.rows[0]?.[1]).toBe(`${(Math.trunc((back.groups[RX_KEYS[0]!]! * 1000) / back.visits) / 10).toFixed(1)}%`)
    expect(m.table.rows[0]).toHaveLength(6)
    expect(m.phrase).toMatch(/^.+ 환자는 다른 부위보다 .+[을를] 더 많이 받아요 \(내원의 \d+(\.\d)?%\)$/)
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

  it('AC-10004.6 · AC-10034.5: board 합계가 없으면 비트 칸 카드는 아직 숫자가 없다는 안내이고, 저장된 날이 없으면 42 · 45 · 43은 자료 없음이다', () => {
    const data = rxData(rxSources({ totals: null, months: {} }))
    for (const id of ['cRX', 'c46', 'c44', 'c47', 'c48', 'c49']) expect(model(id, data)).toEqual({ kind: 'empty', note: NOT_LOADED })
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
  it('AC-10002.7 · AC-10034.6: 치료 받은 내원 = 46의 마지막 다 찬 달 (내원 − 진료만) ÷ 내원, 변화는 비율 변화(rate, 글은 format.ts가 앞%→이번%로 씀)', () => {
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

describe('AC-10034.3 진료·처방 쉬운 말(design.md §19-C, models/rx 자리)', () => {
  /** 저장된 날 묶음 줄 하나의 비교 값을 건수 절반으로 줄여 그 묶음이 가장 많이 늘게 한다 */
  function grown(i: number): { data: BoardData; p: number } {
    const data = structuredClone(rxData())
    const saved = data.slices.rx.saved!
    for (const line of Object.values(saved.groups)) if (line !== null) line.prev = line.count
    const line = saved.groups[RX_KEYS[i]!]!
    if (line.count < 2) line.count = 10 // 시험 자료에 건수가 없는 묶음(견인)은 지어낸 건수를 넣는다
    line.prev = Math.trunc(line.count / 2)
    return { data, p: Math.trunc(((line.count - line.prev) * 1000) / line.prev) }
  }
  const f1 = (p: number) => `${Math.trunc(p / 10).toLocaleString('en-US')}.${p % 10}`

  it('AC-10034.3: 42 머리 글은 {묶음}이 {비교}보다 가장 많이 늘었어요 (건수 ▲ n%)이고 받침에 따라 이/가다', () => {
    const one = grown(1)
    expect(ok(model('c42', one.data)).phrase).toBe(`도수치료가 지난 30일보다 가장 많이 늘었어요 (건수 ▲ ${f1(one.p)}%)`)
    const last = grown(7)
    expect(ok(model('c42', last.data)).phrase).toBe(`견인이 지난 30일보다 가장 많이 늘었어요 (건수 ▲ ${f1(last.p)}%)`)
  })

  it('AC-10034.3: 45 표 머리는 치료 묶음 · 건수 · {비교}보다다', () => {
    expect(ok(model('c45')).table.head).toEqual(['치료 묶음', '건수', '지난 30일보다'])
    expect(ok(model('c45', rxData(rxSources({ period: RX_PERIOD_LAST })))).table.head.at(-1)).toBe('10월보다')
  })

  it('AC-10034.3: 46 표 머리 · 범례는 진찰·약만이고, 달 자료가 없으면 꼬리 글은 {기간} 내원 {전체}건 가운데 {n}건이다', () => {
    const m = ok(model('c46'))
    expect(m.table.head).toEqual(['달', '진찰·약만 비율', '진찰·약만 받은 내원', '전체 내원'])
    expect(m.alt).toMatchObject({ kind: 'lines', series: [{ name: '진찰·약만 비율' }] })
    const flat = ok(model('c46', rxData(rxSources({ months: {} }))))
    expect(flat.compare).toBe('최근 30일 내원 1,000건 가운데 186건이 진찰·약만 받았어요')
    expect(flat.table.head).toEqual(['기간', '진찰·약만 비율', '진찰·약만 받은 내원', '전체 내원'])
  })

  it('AC-10034.3: 44 머리 글은 {A}를 받은 날 가운데 n%는 {B}도 함께 받아요이고, 처방을 고르면 그 줄에서 고른다', () => {
    expect(ok(model('c44')).phrase).toBe('물리치료를 받은 날 가운데 53.0%는 초음파도 함께 받아요')
    expect(ok(model('c44', rxData(), GROUP(1))).phrase).toBe('도수치료를 받은 날 가운데 52.9%는 체외충격파도 함께 받아요')
  })

  it('AC-10034.3: 49 머리 글은 {부위} 환자는 다른 부위보다 {치료}를 더 많이 받아요 (내원의 n%)다', () => {
    const m = ok(model('c49'))
    const hit = /^(.+) 환자는 다른 부위보다 (.+)[을를] 더 많이 받아요 \(내원의 (\d+\.\d)%\)$/.exec(m.phrase ?? '')
    expect(hit).not.toBeNull()
    const row = m.table.rows.find((line) => line[0] === hit![1])!
    const col = m.table.head.indexOf(hit![2]!)
    expect(row[col]).toBe(`${hit![3]}%`)
  })

  it('AC-10034.3: 피할 말(몫 · 건당 · 추세 · 1회 비율 · 대비)이 카드 글에 없다', () => {
    for (const id of IDS) {
      for (const ctx of CTXS) {
        const text = JSON.stringify(model(id, rxData(), ctx))
        for (const word of ['몫', '건당', '추세', '1회 비율', '대비']) expect(text.includes(word), `${id} ${word}`).toBe(false)
      }
    }
  })
})

describe('AC-10034.6 비율 변화 글에 %p가 없다', () => {
  it('AC-10034.6: 카드 아홉 × 기간 셋 × 거르기 어디에도 %p가 없고, 46 변화는 rate 칸(글은 format.ts가 앞%→이번%로 씀)이다', () => {
    for (const period of RX_PERIODS) {
      const data = rxData(rxSources({ period }))
      for (const id of IDS) for (const ctx of CTXS) expect(JSON.stringify(model(id, data, ctx)).includes('%p'), `${id} ${period.key}`).toBe(false)
    }
    expect(ok(model('c46')).delta).toMatchObject({ unit: '%', rate: true })
  })
})

describe('AC-10035.2 쉬운 그림(design.md §20 — 44 · 49)', () => {
  it('AC-10035.2: 44 = hbars 큰 차례 6줄, label {A} 받은 날 → {B}도 · text {p}%(표 칸과 같은 값)', () => {
    const m = ok(model('c44'))
    const viz = vizOf(m, 'hbars')
    expect(viz.rows).toHaveLength(6)
    const values = viz.rows.map((row) => row.value)
    expect([...values].sort((a, b) => b - a)).toEqual(values)
    expect(viz.rows.slice(0, 2)).toEqual([
      { label: '물리치료 받은 날 → 초음파도', value: 53, text: '53.0%' },
      { label: '도수치료 받은 날 → 체외충격파도', value: 52.9, text: '52.9%' },
    ])
    // 표(색칸 자리)의 같은 칸 글과 같다
    const names = m.table.head.slice(1)
    for (const row of viz.rows) {
      const [, a, b] = /^(.+) 받은 날 → (.+)도$/.exec(row.label)!
      const line = m.table.rows.find((cells) => cells[0] === a)!
      expect(line[names.indexOf(b!) + 1]).toBe(row.text)
    }
    expect(m.alt).toBeNull()
  })

  it('AC-10035.2: 44 함께 받은 날이 하나도 없으면 그림이 없다', () => {
    const totals = structuredClone(RX_TOTALS)
    totals.all.together.pairs = {}
    expect(ok(model('c44', rxData(rxSources({ totals: boardTotalsOf(totals) })))).viz).toBeNull()
  })

  it('AC-10035.2: 49 = sentences 부위마다 {부위} 환자: {치료1} {p1} · {치료2} {p2}(그 줄 큰 두 칸), 부위 차례는 표와 같다', () => {
    const m = ok(model('c49'))
    const viz = vizOf(m, 'sentences')
    expect(viz.rows).toHaveLength(m.table.rows.length)
    expect(viz.rows[0]).toEqual({ text: '허리 환자: 물리치료 57.9% · 초음파 45.9%', tone: null, sub: null })
    viz.rows.forEach((row, i) => {
      const cells = m.table.rows[i]!
      const ranked = cells
        .slice(1)
        .map((cell, j) => ({ name: m.table.head[j + 1]!, text: String(cell), value: Number(String(cell).replace('%', '')) }))
        .sort((a, b) => b.value - a.value)
      expect(row.text).toBe(`${cells[0]} 환자: ${ranked[0]!.name} ${ranked[0]!.text} · ${ranked[1]!.name} ${ranked[1]!.text}`)
    })
  })

  it('AC-10035.2: 49 0인 칸은 문장에 쓰지 않고, 모든 칸이 0인 부위는 문장 줄이 없다(표에는 남음)', () => {
    const totals = structuredClone(RX_TOTALS)
    const parts = totals.all.dx!.parts
    const back = parts.find((p) => p.part === 'back')!
    back.groups = { [RX_KEYS[2]!]: back.groups[RX_KEYS[2]!]! }
    const knee = parts.find((p) => p.part === 'knee')!
    knee.groups = {}
    const m = ok(model('c49', rxData(rxSources({ totals: boardTotalsOf(totals) }))))
    const viz = vizOf(m, 'sentences')
    const texts = viz.rows.map((row) => row.text)
    expect(texts.find((text) => text.startsWith('허리 '))).toMatch(/^허리 환자: 주사 \d+\.\d%$/)
    expect(texts.some((text) => text.startsWith('무릎 '))).toBe(false)
    expect(m.table.rows.some((row) => row[0] === '무릎')).toBe(true)
  })
})

describe('AC-17601 · AC-17702.1 43 처방 골라 보기 — 한 달이면 작년 같은 달과도 견준다', () => {
  const YEAR = RX_PERIOD_LAST.yoy!
  const HEAD9 = ['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', '10월보다', '작년 같은 달보다']
  // 작년 11월 날 숫자가 저장돼 있는 11월(여러 날 · 지난달)
  const withYear = (period = RX_PERIOD_LAST) => rxData(rxSources({ period, days: [...rxDays(YEAR.from, YEAR.to), ...rxDays()] }))
  const c43 = (data: BoardData, ctx: BoardCtx = ALL) => vizOf(model('c43', data, ctx), 'custom') as Extract<Viz, { kind: 'custom' }> & { data: { head: string[]; rows: { code: string; count: number; cells: (string | null)[] }[] } }

  it('AC-17601.1 · AC-17702.1: 머리 칸 아홉, 마지막 칸 = 그 처방 건수를 작년 같은 날들 건수와 견준 증감(작년 비교 표와 같은 글)', () => {
    const data = withYear()
    const viz = c43(data)
    expect(viz.data.head).toEqual(HEAD9)
    expect(viz.fallback.head).toEqual(HEAD9)
    expect(viz.data.rows.every((row) => row.cells.length === 9)).toBe(true)
    // 보고에서 작년과 견준 표(cmp 'yoy')의 비교 칸과 같은 글이다
    const yoy = c43(data, YOY)
    expect(yoy.data.head.at(-1)).toBe('작년 같은 달보다')
    expect(viz.data.rows.map((row) => row.cells[8])).toEqual(yoy.data.rows.map((row) => row.cells[7]))
    expect(viz.data.rows.some((row) => typeof row.cells[8] === 'string' && /^(▲ \+|▼ −)\d+\.\d%$|^– 0$/.test(row.cells[8]))).toBe(true)
    // 바로 앞 칸은 그대로다
    expect(viz.data.rows.map((row) => row.cells.slice(0, 8))).toEqual(c43(rxData(rxSources({ period: RX_PERIOD_LAST }))).data.rows.map((row) => row.cells.slice(0, 8)))
    expect(viz.fallback.rows.every((row) => row.length === 9)).toBe(true)
  })

  it('AC-17601.1 · AC-17702.1: 한 달 보기(span month)도 아홉 칸이다', () => {
    expect(c43(withYear({ ...RX_PERIOD_LAST, key: 'm2026-11', span: 'month' })).data.head).toEqual(HEAD9)
  })

  it('AC-17601.2: 작년 같은 날들 저장된 숫자가 하나도 없으면 칸을 붙이지 않는다(모두 – 인 칸을 만들지 않는다)', () => {
    const viz = c43(rxData(rxSources({ period: RX_PERIOD_LAST })))
    expect(viz.data.head).toEqual(HEAD9.slice(0, 8))
    expect(viz.data.rows.every((row) => row.cells.length === 8)).toBe(true)
    expect(viz.fallback.rows.every((row) => row.length === 8)).toBe(true)
  })

  it('AC-17601.2: 원장님을 고르면(원장님별 작년 숫자 없음) 칸을 붙이지 않는다', () => {
    const viz = c43(withYear(), DOC)
    expect(viz.data.head).toEqual(HEAD9.slice(0, 8))
    expect(viz.data.rows.length).toBeGreaterThan(0)
    expect(viz.data.rows.every((row) => row.cells.length === 8)).toBe(true)
  })

  it('AC-17601.2: 작년 숫자는 있는데 그 처방 작년 건수가 0이면 그 줄 칸은 – 다', () => {
    // 작년 11월 날 줄에서 PT01을 빼면 PT01의 작년 건수는 0이다
    const year = rxDays(YEAR.from, YEAR.to).map((row) => ({ ...row, rx: row.rx.filter((line) => line.code !== 'PT01') }))
    const viz = c43(rxData(rxSources({ period: RX_PERIOD_LAST, days: [...year, ...rxDays()] })))
    expect(viz.data.head).toEqual(HEAD9)
    expect(viz.data.rows.find((row) => row.code === 'PT01')?.cells[8]).toBeNull()
    expect(viz.data.rows.some((row) => row.code !== 'PT01' && row.cells[8] !== null)).toBe(true)
  })

  it('AC-17601.3 · AC-17702.1: 달 하나가 아니거나 이미 작년과 견주면 칸은 여덟이다', () => {
    expect(c43(rxData()).data.head).toEqual(['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', '지난 30일보다'])
    expect(c43(withYear(), YOY).data.head).toEqual(['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', '작년 같은 달보다'])
    const vsYear = c43(withYear({ ...RX_PERIOD_LAST, prev: YEAR, prevName: '작년 같은 때', vs: 'year' }))
    expect(vsYear.data.head).toEqual(['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', '작년 같은 때보다'])
    expect(c43(withYear({ ...RX_PERIOD_LAST, span: 'week' })).data.head).toHaveLength(8)
    expect(vsYear.data.rows.every((row) => row.cells.length === 8)).toBe(true)
  })
})

describe('AC-17702.1 · AC-17702.2 43 처방 골라 보기 — 신환율 · 재진율 · 합계 줄', () => {
  const c43 = (data: BoardData = rxData(), ctx: BoardCtx = ALL) => vizOf(model('c43', data, ctx), 'custom') as Extract<Viz, { kind: 'custom' }> & { data: { head: string[]; rows: C43Row[] } }
  /** 건수가 밑수, 소수 첫째 자리까지 버림 */
  const rate = (part: number, whole: number) => `${(Math.trunc((part * 1000) / whole) / 10).toFixed(1)}%`

  it('AC-17702.1: 재진 (건) 뒤에 신환율 · 재진율 두 칸, 그 뒤가 비교 칸이다(부품 자료 · 받는 HTML 표 · 카드 표 같음), 글 칸은 앞 둘', () => {
    const m = ok(model('c43'))
    const viz = c43()
    const head = ['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', '지난 30일보다']
    expect(viz.data.head).toEqual(head)
    expect(viz.fallback.head).toEqual(head)
    expect(m.table.head).toEqual(head)
    expect(viz.fallback.lefts).toEqual([0, 1])
    expect(m.table.lefts).toEqual([0, 1])
  })

  it('AC-17702.1: 신환율 = 신환 ÷ 건수 · 재진율 = 재진 ÷ 건수(소수 첫째 버림), 줄마다 숫자(건수 · 신환 · 재진 · 비교 밑수)도 싣는다', () => {
    const data = rxData()
    const saved = data.slices.rx.saved!.codes
    const rows = c43(data).data.rows
    expect(rows).toHaveLength(saved.length)
    rows.forEach((row, i) => {
      const line = saved[i]!
      expect(row).toMatchObject({ code: line.key.slice(5), count: line.count, newCount: line.newCount, returningCount: line.returningCount, base: line.prev, yoy: null })
      expect(row.cells[5]).toBe(rate(line.newCount, line.count))
      expect(row.cells[6]).toBe(rate(line.returningCount, line.count))
    })
    // 지어낸 처방 하나: 4건 중 신환 1 · 재진 3 → 25.0% · 75.0%
    const days = rxDays().map((day, i) => (i === 40 ? { ...day, rx: [...day.rx, { code: 'QZ100', name: '지어낸 처방', patients: 4, newPatients: 1, returning: 3, type: '' }] } : day))
    const made = c43(rxData(rxSources({ days }))).data.rows.find((row) => row.code === 'QZ100')!
    expect(made.cells.slice(2, 7)).toEqual(['4건', '1명', '3건', '25.0%', '75.0%'])
  })

  it('AC-17702.1: 그 기간 줄이 없는 고른 처방(0건 줄)은 0건 · 0명 · 0건 뒤 칸이 모두 비어(–) 있고 칸 수는 머리와 같다', () => {
    const eight = c43().data.head
    expect(c43Blank(eight, { code: 'QQ777', name: '지어낸 처방' })).toEqual({
      code: 'QQ777',
      name: '지어낸 처방',
      count: 0,
      newCount: 0,
      returningCount: 0,
      base: null,
      yoy: null,
      cells: ['QQ777', '지어낸 처방', '0건', '0명', '0건', null, null, null],
    })
    expect(c43Blank([...eight, '작년 같은 달보다'], { code: 'QQ777', name: '지어낸 처방' }).cells).toHaveLength(9)
  })

  const row = (over: Partial<C43Row>): C43Row => ({ code: 'A', name: 'A', count: 0, newCount: 0, returningCount: 0, base: null, yoy: null, cells: [], ...over })

  it('AC-17702.2: 합계 줄 = 합계 · {n}가지 · 건수 · 신환 · 재진 합, 비율은 합으로 다시 센 값, 비교는 견준 짝의 합끼리 증감', () => {
    const head = ['코드', '이름', '건수', '신환 (명)', '재진 (건)', '신환율', '재진율', '10월보다', '작년 같은 달보다']
    const rows = [
      row({ code: 'A', count: 3, newCount: 1, returningCount: 2, base: 2, yoy: 4 }),
      row({ code: 'B', count: 1, newCount: 0, returningCount: 1, base: null, yoy: 1 }),
      row({ code: 'C', count: 1200, newCount: 200, returningCount: 1000, base: 1000, yoy: null }),
      row({ code: 'D' }),
    ]
    // 비교 짝: 10월은 A · C(3 + 1,200 ÷ 2 + 1,000 → ▲ +20.0%), 작년은 A · B(4 ÷ 5 → ▼ −20.0%)
    expect(c43Total(head, rows)).toEqual(['합계', '4가지', '1,204건', '201명', '1,003건', '16.6%', '83.3%', '▲ +20.0%', '▼ −20.0%'])
    expect(c43Total(head.slice(0, 8), rows)).toHaveLength(8)
  })

  it('AC-17702.2: 견줄 짝이 없으면 비교 칸 · 건수가 0이면 비율 칸이 비어 있고, 하나만 고르면 합계 줄이 없다', () => {
    const head = c43().data.head
    expect(c43Total(head, [row({ code: 'A' }), row({ code: 'B' })])).toEqual(['합계', '2가지', '0건', '0명', '0건', null, null, null])
    expect(c43Total(head, [row({ code: 'A', count: 5, base: 4 })])).toBeNull()
    expect(c43Total(head, [])).toBeNull()
  })
})

describe('AC-17701.5 42 어떤 치료가 늘었나요? — 한 달이면 작년 같은 달과도 견준다', () => {
  const YEAR = RX_PERIOD_LAST.yoy!
  const HEAD6 = ['치료 묶음', '신환 (명)', '재진 (건)', '전체 내원 중', '10월보다', '작년 같은 달보다']
  const withYear = (period = RX_PERIOD_LAST, year = rxDays(YEAR.from, YEAR.to)) => rxData(rxSources({ period, days: [...year, ...rxDays()] }))

  it('AC-17701.5: 두 비교 조건이면 머리 칸 여섯, 마지막 칸 = 그 묶음 건수를 작년 같은 날들 건수와 견준 증감(10월보다 칸과 같은 글 모양)', () => {
    const m = ok(model('c42', withYear()))
    expect(m.table.head).toEqual(HEAD6)
    expect(vizOf(m, 'table').table.head).toEqual(HEAD6)
    expect(m.table.rows.every((row) => row.length === 6)).toBe(true)
    // 작년과 견준 표(cmp 'yoy')의 비교 칸과 같은 글이다
    const yoy = ok(model('c42', withYear(), YOY))
    expect(m.table.rows.map((row) => row[5])).toEqual(yoy.table.rows.map((row) => row[4]))
    expect(m.table.rows.some((row) => typeof row[5] === 'string' && /^(▲ \+|▼ −)\d+\.\d%$|^– 0$/.test(row[5]))).toBe(true)
    // 앞 다섯 칸은 그대로다
    expect(m.table.rows.map((row) => row.slice(0, 5))).toEqual(ok(model('c42', rxData(rxSources({ period: RX_PERIOD_LAST })))).table.rows)
  })

  it('AC-17701.5: 그 묶음 작년 건수가 0이면 그 줄 마지막 칸은 – (null)이다', () => {
    const key = RX_KEYS[0]!
    const year = rxDays(YEAR.from, YEAR.to).map((row) => ({ ...row, groups: row.groups.map((line) => (line.id === key ? { ...line, patients: 0, newPatients: 0, returning: 0 } : line)) }))
    const m = ok(model('c42', withYear(RX_PERIOD_LAST, year)))
    expect(m.table.head).toEqual(HEAD6)
    expect(m.table.rows[0]?.[5]).toBeNull()
    expect(m.table.rows.slice(1).some((row) => row[5] !== null)).toBe(true)
  })

  it('AC-17701.5: 조건이 아니면(여러 날 · 작년 날 숫자 없음 · 원장님 고름 · 작년과 견줌 · 한 주) 지금처럼 다섯 칸이다', () => {
    expect(ok(model('c42')).table.head).toEqual(['치료 묶음', '신환 (명)', '재진 (건)', '전체 내원 중', '지난 30일보다'])
    expect(ok(model('c42', rxData(rxSources({ period: RX_PERIOD_LAST })))).table.head).toHaveLength(5)
    expect(ok(model('c42', withYear(), DOC)).table.head).toHaveLength(5)
    expect(ok(model('c42', withYear(), YOY)).table.head).toEqual(['치료 묶음', '신환 (명)', '재진 (건)', '전체 내원 중', '작년 같은 달보다'])
    expect(ok(model('c42', withYear({ ...RX_PERIOD_LAST, span: 'week' }))).table.head).toHaveLength(5)
    for (const data of [rxData(), withYear({ ...RX_PERIOD_LAST, span: 'week' })]) expect(ok(model('c42', data)).table.rows.every((row) => row.length === 5)).toBe(true)
  })
})

describe('AC-17705.1 · AC-17705.4 42 표 그림의 묶음 그래프 자료(charts)', () => {
  it('AC-17705.1: 표 그림 charts = 줄 열쇠마다 모은 그래프(저장된 날 줄로 센 saved.charts), 그 묶음 숫자가 없는 줄은 없다', () => {
    const data = rxData(rxSources({ period: RX_PERIOD_LAST }))
    const viz = vizOf(model('c42', data), 'table')
    const saved = data.slices.rx.saved!
    const shown = RX_KEYS.filter((key) => saved.groups[key] !== null)
    expect(Object.keys(viz.charts ?? {}).sort()).toEqual([...shown].sort())
    for (const key of shown) expect(viz.charts?.[key]).toEqual(saved.charts[key])
    expect(viz).toMatchObject({ sortable: true, expandable: false, clickRows: false })
  })

  it('AC-17705.1: 원장님을 고르거나(원장님별 날 줄 없음) 작년과 견주면 그래프 자료가 없다', () => {
    const data = rxData(rxSources({ period: RX_PERIOD_LAST }))
    expect(vizOf(model('c42', data, DOC), 'table').charts).toBeUndefined()
    expect(vizOf(model('c42', data, YOY), 'table').charts).toBeUndefined()
  })

  it('AC-17705.4: 카드 표 글(table — MediAi · 받는 HTML 표)에는 그래프 자료가 없고 그림의 표와 같다', () => {
    const m = ok(model('c42', rxData(rxSources({ period: RX_PERIOD_LAST }))))
    expect(m.table).not.toHaveProperty('charts')
    expect(vizOf(m, 'table').table).toEqual(m.table)
  })
})

// ── stats-restore TASK-14: 고른 처방 표의 숫자는 표 복사(rxPickRows · rxPickTotal)와 같은 날 줄로 센다 ──

/** 지어낸 처방 줄만 든 날 줄(건수 = 재진, 묶음 줄 없음) */
function lineDay(day: string, lines: readonly [code: string, count: number][]): DayPayload {
  return {
    schemaVersion: 2,
    quality: 'valid',
    day,
    partial: false,
    totals: { patients: 40, newPatients: 4, returning: 36, unknown: 0 },
    rx: lines.map(([code, count]) => ({ code, name: `지어낸 ${code}`, patients: count, newPatients: 0, returning: count, type: '' })),
    groups: [],
    revisit: { cohort: 0, within7: null, within14: null },
  }
}
const c43Of = (data: BoardData, ctx: BoardCtx = ALL) => vizOf(model('c43', data, ctx), 'custom').data as C43Data

describe('AC-17702.2 · AC-17702.7 43 합계 줄 증감은 비교 기간에만 있던 처방도 센다', () => {
  // 11월(보는 달)엔 QA100 10건, 10월(비교)엔 QA100 5건 · QB200 15건 — 고른 두 처방의 합은 10건 ÷ 20건
  const DAYS = [lineDay('2026-10-10', [['QA100', 5], ['QB200', 15]]), lineDay('2026-11-10', [['QA100', 10]])]
  const data = () => c43Of(rxData(rxSources({ period: RX_PERIOD_LAST, days: DAYS })))

  it('AC-17702.1 · AC-17702.2: 이 기간 줄이 없고 비교 기간에만 있던 처방은 칸이 0건 줄 그대로이고, 합계 줄이 셀 비교 밑수(비교 기간 건수)를 싣는다', () => {
    const shown = data()
    expect(shown.rows.map((row) => row.code)).toEqual(['QA100'])
    expect(c43Pick(shown, { code: 'qb200', name: '고른 이름' })).toEqual({
      code: 'qb200',
      name: '고른 이름',
      count: 0,
      newCount: 0,
      returningCount: 0,
      base: 15,
      yoy: null,
      cells: ['qb200', '고른 이름', '0건', '0명', '0건', null, null, null],
    })
    // 이 기간 줄은 그 줄 그대로, 두 기간 모두 없는 처방은 지금 0건 줄 그대로다
    expect(c43Pick(shown, { code: 'qa100', name: '다른 이름' })).toBe(shown.rows[0])
    expect(c43Pick(shown, { code: 'QQ777', name: '지어낸 처방' })).toEqual(c43Blank(shown.head, { code: 'QQ777', name: '지어낸 처방' }))
  })

  it('AC-17702.2: 합계 줄 비교 = 견준 짝 합끼리 — 10건 ÷ (5 + 15)건 → ▼ −50.0%(표 복사 합계와 같은 방향)', () => {
    const shown = data()
    const rows = [c43Pick(shown, { code: 'QA100', name: '가' }), c43Pick(shown, { code: 'QB200', name: '나' })]
    expect(c43Total(shown.head, rows)).toEqual(['합계', '2가지', '10건', '0명', '10건', '0.0%', '100.0%', '▼ −50.0%'])
  })
})

describe('AC-17702.2 · AC-17702.8 43 비교 기간에만 있던 처방은 견주는 쪽에 있을 때만 싣는다(MediAi · 의원 비교와 같은 카드)', () => {
  // 보는 쪽 QA100 10건, 바로 앞 기간 QB200 15건, 작년 같은 날들 QC300 7건
  const DAYS = [lineDay('2025-11-10', [['QC300', 7]]), lineDay('2026-10-10', [['QB200', 15]]), lineDay('2026-11-10', [['QA100', 10]])]
  const goneOf = (data: C43Data) => (data.gone ?? []).map((row) => [row.code, row.base, row.yoy])
  const YEAR_BACK = { from: '2025-11-05', to: '2025-12-04' }

  it('AC-17702.8: 작년 칸이 없는 기간(최근 30일)은 작년 날을 읽었든 안 읽었든 같은 부품 자료다 — 작년에만 있던 처방을 싣지 않는다', () => {
    const read = c43Of(rxData(rxSources({ period: { ...RX_PERIOD, yoy: YEAR_BACK }, days: DAYS })))
    const unread = c43Of(rxData(rxSources({ period: RX_PERIOD, days: DAYS })))
    expect(goneOf(read)).toEqual([['QB200', 15, null]])
    expect(read).toEqual(unread)
  })

  it('AC-17702.2: 작년과 견주면(작년 쪽이 밑수) 작년에만 있던 처방을 싣고 바로 앞 기간에만 있던 처방은 싣지 않는다', () => {
    const data = rxData(rxSources({ period: { ...RX_PERIOD, yoy: YEAR_BACK }, days: DAYS }))
    expect(goneOf(c43Of(data, YOY))).toEqual([['QC300', 7, null]])
  })

  it('AC-17702.2: 달 하나(작년 칸 있음)면 두 쪽에만 있던 처방을 다 싣는다', () => {
    expect(goneOf(c43Of(rxData(rxSources({ period: RX_PERIOD_LAST, days: DAYS }))))).toEqual([['QB200', 15, 0], ['QC300', 0, 7]])
  })
})

describe('AC-17702.6 43 많은 차례 목록 밖 처방도 실제 건수다', () => {
  // 한 날에 처방 201가지(QZ000 201건 … QZ200 1건)
  const CODES = Array.from({ length: 201 }, (_, i): [string, number] => [`QZ${String(i).padStart(3, '0')}`, 201 - i])
  const src = () => rxSources({ period: RX_PERIOD_LAST, days: [lineDay('2026-11-10', CODES)] })

  it('AC-17702.6: 부품 자료는 그 기간 처방을 다 싣고 201번째 처방(QZ200)을 골라도 1건이다', () => {
    const shown = c43Of(rxData(src()))
    expect(shown.rows).toHaveLength(201)
    const last = c43Pick(shown, { code: 'QZ200', name: '고른 이름' })
    expect(last).toMatchObject({ code: 'QZ200', count: 1, returningCount: 1 })
    expect(last.cells.slice(2, 5)).toEqual(['1건', '0명', '1건'])
  })

  it('AC-17702.6: 받는 HTML · 카드 표(fallback)는 지금처럼 많은 차례 위 10줄이다', () => {
    expect(ok(model('c43', rxData(src()))).table.rows.map((row) => row[0])).toEqual(CODES.slice(0, 10).map(([code]) => code))
  })
})
