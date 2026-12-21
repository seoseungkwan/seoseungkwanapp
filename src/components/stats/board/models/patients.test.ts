import { describe, expect, it } from 'vitest'
import { sumClosed } from '@/components/stats/sections/SunapSection'
import { statsRange, summaryCells, visitMix } from '@/components/stats/view'
import { liteMix, type PatientsDoc, type PatientsTotals } from '@/lib/analytics/board/patients'
import type { BoardCtx, CardModel, Viz } from '@/types/statsBoard'
import type { UisCaps } from '@/types/uisMerge'
import type { BoardData } from '../collect'
import { collectPatients, type PatientsSlice } from '../collect/patients'
import { itemById, itemsOf } from '../registry'
import { cardModel } from './index'
import { MODELS } from './patients'
import { PT_CLOSED, PT_DAYS, PT_GROUP_DEFS, PT_TODAY, ptData, ptPeriod, ptSources, type PtPeriodKey } from '../fixtures/patients'

// 환자 탭 카드 모델(spec stats-board REQ-10012 · REQ-10004). 시험 자료는 모두 지어낸 값이다(fixtures/patients.ts).
// 이미 있는 카드(18 · 20 · 6 · 23 · 19 · 22 · 21)는 지금 셈(PeriodSummary · patientValue · sunapRates · 내원 구성 · rxVisitSplit · patientMix)과 숫자가 같다

const ALL: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const DOC: BoardCtx = { ...ALL, doc: 'D1' }
const PHYSIO = PT_GROUP_DEFS[0].id
const RX: BoardCtx = { ...ALL, rx: { kind: 'group', key: PHYSIO } }
const CODE: BoardCtx = { ...ALL, rx: { kind: 'code', code: 'PT01' } }
const Q30 = ptPeriod('q30d')
const DATA = ptData(Q30)
const PATIENTS = itemsOf('patients')
const totals = ptSources(Q30).totals!.patients!

function model(id: string, data = DATA, ctx: BoardCtx = ALL): CardModel {
  const item = itemById(id)
  if (item === undefined) throw new Error(id)
  return cardModel(item, data, ctx)
}

function okOf(id: string, data = DATA, ctx: BoardCtx = ALL) {
  const got = model(id, data, ctx)
  if (got.kind !== 'ok') throw new Error(`${id}: ${JSON.stringify(got)}`)
  return got
}

function vizOf<K extends NonNullable<Viz>['kind']>(id: string, kind: K, data = DATA, ctx: BoardCtx = ALL): Extract<Viz, { kind: K }> {
  const viz = okOf(id, data, ctx).viz
  if (viz?.kind !== kind) throw new Error(`${id}: ${viz?.kind}`)
  return viz as Extract<Viz, { kind: K }>
}

// 환자 탭 조각을 조금 바꾼 시험 자료(지어낸 값)
function withSlice(patch: Partial<PatientsSlice>, data: BoardData = DATA): BoardData {
  return { ...data, slices: { ...data.slices, patients: { ...data.slices.patients, ...patch } } }
}
function withTotals(change: (one: PatientsTotals) => PatientsTotals): BoardData {
  return withSlice({ totals: change(DATA.slices.patients.totals!) })
}
function withDoc(patch: Partial<PatientsDoc>): BoardData {
  return withTotals((one) => ({ ...one, doc: { ...one.doc, all: { ...one.doc.all, ...patch } } }))
}

// 어느 칸이든 NaN · Infinity 수, undefined 값, 'NaN' · 'undefined' · 'Infinity' 글이 있는 자리
function bad(value: unknown, path = ''): string[] {
  if (value === undefined) return [path]
  if (typeof value === 'number') return Number.isFinite(value) ? [] : [path]
  if (typeof value === 'string') return /NaN|undefined|Infinity/.test(value) ? [`${path}=${value}`] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => bad(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => bad(item, `${path}.${key}`))
  return []
}

const floor1 = (part: number, whole: number) => Math.floor((part * 1000) / whole) / 10
/** 비율 글: 소수 첫째 자리까지 버린 값을 늘 한 자리로('20.0' · '19.4') */
const one = (part: number, whole: number) => floor1(part, whole).toFixed(1)

// 표 칸 · 그림 글 · 한 줄 글에서 소수 없는 비율 글('20%')을 찾는다. 비교 한 줄(compare) · 설명은 보지 않는다
const WHOLE_PCT = /(^|[^\d.,])[\d,]+%/
function wholePcts(value: unknown, path = ''): string[] {
  if (typeof value === 'string') return WHOLE_PCT.test(value) ? [`${path}=${value}`] : []
  if (Array.isArray(value)) return value.flatMap((item, i) => wholePcts(item, `${path}[${i}]`))
  if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => wholePcts(item, `${path}.${key}`))
  return []
}

describe('AC-10012.1 · AC-10004.7 환자 탭 15개 모델', () => {
  it('AC-10012.1: 환자 탭 항목 15개 모두 모델이 있고 다른 탭 항목은 없다', () => {
    expect(PATIENTS).toHaveLength(15)
    expect(Object.keys(MODELS).sort()).toEqual(PATIENTS.map((item) => item.id).sort())
  })

  it('AC-10012.1: 비율 글은 늘 소수 첫째 자리까지다(처방별 신환·재진 "20%"와 "19.4%", 보험 "12%"와 "44.8%"가 한 표에 섞이지 않게)', () => {
    const found = PATIENTS.flatMap((item) =>
      [ALL, DOC, RX].flatMap((ctx) => {
        const m = model(item.id, DATA, ctx)
        return m.kind === 'ok' ? wholePcts({ phrase: m.phrase, table: m.table, viz: m.viz, alt: m.alt }, `${item.id}`) : []
      }),
    )
    expect(found).toEqual([])
  })

  it('AC-10004.7: 모든 카드 × 기간 셋 × 거르기 셋에 NaN · undefined · Infinity가 없다', () => {
    for (const key of ['q30d', 'm11', 'q12m'] as PtPeriodKey[]) {
      const data = ptData(ptPeriod(key))
      for (const ctx of [ALL, DOC, RX]) {
        for (const item of PATIENTS) {
          const got = cardModel(item, data, ctx)
          expect(bad(got), `${key} ${item.id} ${JSON.stringify(ctx)}`).toEqual([])
          expect(got, item.id).not.toEqual({ kind: 'empty', note: { title: '', text: '준비 중' } })
        }
      }
    }
  })

  it('AC-10004.7: 자료가 없거나 옛 도우미 · 의사랑 · 작년 비교 · 코드 거르기여도 NaN · undefined · Infinity가 없다', () => {
    const datas = [
      ptData(Q30, { totals: false, saved: false, helper: null }),
      ptData(Q30, { totals: false, helper: '0.17.0' }),
      ptData(Q30, { emr: 'uisarang', totals: false }),
      ptData(Q30, { v: 6 }),
    ]
    for (const data of datas) {
      for (const ctx of [ALL, DOC, RX, CODE, { ...ALL, cmp: 'yoy' as const }, { ...DOC, rx: RX.rx }]) {
        for (const item of PATIENTS) expect(bad(cardModel(item, data, ctx)), item.id).toEqual([])
      }
    }
  })
})

describe('AC-10012.1 이미 있는 카드는 지금 셈과 같다', () => {
  const input = { days: PT_DAYS, covered: [], range: statsRange(PT_TODAY, '30d') }
  const cells = summaryCells(input)

  it('AC-10012.1 · AC-10034.2: 18 신환 수 · 20 90일초진 = PeriodSummary, 19 일별 내원 구성 = 내원 구성 합', () => {
    expect(okOf('c18').num).toEqual({ value: cells.find((cell) => cell.key === 'new')?.value, unit: '명', digits: 0 })
    expect(okOf('c20').num).toEqual({ value: cells.find((cell) => cell.key === 'first90')?.value, unit: '명', digits: 0 })
    const mix = visitMix(input)
    expect(okOf('c19').num).toEqual({ value: mix?.total, unit: '건', digits: 0 })
    const [n, f, r] = (mix?.slices ?? []).map((slice) => slice.value)
    const c = (value: number | undefined) => (value ?? 0).toLocaleString('en-US')
    expect(okOf('c19').phrase).toBe(`내원 ${c(mix?.total)}건 가운데 신환 ${c(n)}건 · 90일초진 ${c(f)}건 · 재진 ${c(r)}건`)
    const stack = vizOf('c19', 'stack')
    expect(stack.series.map((one) => one.name)).toEqual(['신환', '90일초진', '재진'])
  })

  it('AC-10012.1: 18 비교는 지난 기간 날 숫자 합과의 차이와 비율(버림)이다', () => {
    const now = okOf('c18').num?.value ?? 0
    const before = PT_DAYS.filter((row) => row.day >= '2026-10-06' && row.day <= '2026-11-04').reduce((sum, row) => sum + row.totals.newPatients, 0)
    expect(okOf('c18').delta).toEqual({ abs: now - before, pct: Math.trunc(((now - before) * 1000) / before) / 10, unit: '명', rate: false, better: 'up' })
    expect(okOf('c18').compare).toBe(`지난 30일 ${before}명 → 최근 30일 ${now}명`)
  })

  it('AC-10012.1 · AC-10034.2: 6 신환 1명당 매출 = patientValue 평균(만원, 소수 첫째 버림)', () => {
    const period = ptSources(Q30).bit?.period
    expect(okOf('c6').num).toEqual({ value: Math.floor((period?.average ?? 0) / 1000) / 10, unit: '만원', digits: 1 })
    expect(okOf('c6').compare).toBe(`신환 ${period?.n}명 · 한 사람이 평균 ${period?.times}번 왔어요`)
  })

  it('AC-10012.1 · AC-10034.2: 23 신환 예약률 = 보는 기간 마감한 날 sumClosed(예약 잡은 신환 ÷ 신환, 소수 첫째 버림)', () => {
    const sums = sumClosed(PT_CLOSED.filter((one) => one.day >= Q30.range.from && one.day <= Q30.range.to))
    expect(okOf('c23').num).toEqual({ value: floor1(sums.rsvFirst, sums.first), unit: '%', digits: 1 })
    expect(sums.late).toBeGreaterThan(0)
    // stats-restore AC-17706.1: 비교 줄은 옛 한 줄 글, 마감한 날 · 넘겨 마감한 날은 [표로 보기]에
    expect(okOf('c23').compare).toBe(`신환 ${sums.first}명 가운데 ${sums.rsvFirst}명이 다음 예약을 잡고 갔어요`)
    expect(okOf('c23').table.rows.slice(0, 4)).toEqual([
      ['마감한 날', `${sums.days}일`],
      ['신환', `${sums.first}명`],
      ['예약 잡은 신환', `${sums.rsvFirst}명`],
      ['그날 넘겨 마감한 날', `${sums.late}일`],
    ])
    expect(model('c23', DATA, DOC)).toEqual({ kind: 'dim', why: 'doc' })
  })

  it('AC-10012.1 · AC-10034.2: 22 처방별 신환·재진 = rxVisitSplit 줄, 처방 묶음을 고르면 그 묶음 코드 줄만', () => {
    const split = ptSources(Q30).split!
    const table = vizOf('c22', 'table').table
    expect(table.head).toEqual(['처방', '신환 (명)', '재진 (명)', '받은 사람 중 신환'])
    expect(table.rows.map((row) => row.slice(0, 3))).toEqual(split.lines.map((line) => [line.label, line.newPatients, line.returning]))
    expect(table.rowKeys).toEqual(split.lines.map((line) => `code:${line.code}`))
    const top = [...split.lines].sort((a, b) => b.newPatients - a.newPatients)[0]
    expect(okOf('c22').phrase).toBe(`신환이 가장 많이 받은 처방: ${top?.label} (${top?.newPatients}명)`)
    const physio = vizOf('c22', 'table', DATA, RX).table
    expect(physio.rowKeys?.every((key) => PT_GROUP_DEFS[0].codes.includes(key.slice(5)))).toBe(true)
    const doctor = vizOf('c22', 'table', DATA, DOC).table
    expect(doctor.rows.map((row) => row[1])).toEqual((totals.byDoc['d:D1']?.split ?? []).map(([, , n]) => n))
  })

  it('AC-10012.1 · AC-10034.2: 21 연령·보험·동네 = patientMix(카드 안 [전체 | 신환]), 원장님을 고르면 그 원장님 칸', () => {
    const bit = ptSources(Q30).bit!
    const viz = vizOf('c21', 'custom')
    expect(viz.key).toBe('c21')
    expect(viz.data).toMatchObject({ all: liteMix(bit.mix.all), new: liteMix(bit.mix.new) })
    expect(okOf('c21').num).toEqual({ value: bit.mix.all.total.people, unit: '명', digits: 0 })
    expect(okOf('c21').compare).toBe(`환자 ${bit.mix.all.total.people}명 · 5명 이상인 항목만 보여요`)
    expect(okOf('c21').phrase).toMatch(/^\S+ 환자가 가장 많아요 \(온 환자의 \d+\.\d%\)$/)
    expect(okOf('c21').table.head).toEqual(['나눈 기준', '항목', '사람 수', '비율'])
    expect(vizOf('c21', 'custom', DATA, DOC).data).toEqual(totals.byDoc['d:D1']?.mix)
    expect(vizOf('c21', 'custom', DATA, RX).data).toEqual(totals.byRx[PHYSIO]?.mix)
    expect(model('c21', DATA, CODE)).toEqual({ kind: 'dim', why: 'rx' })
  })

  it('AC-10012.1: 거르기를 켜면 18 · 20 · 19는 Worker 합계의 그 칸 숫자다', () => {
    expect(okOf('c18', DATA, DOC).num?.value).toBe(totals.byDoc['d:D1']?.now[2])
    expect(okOf('c20', DATA, RX).num?.value).toBe(totals.byRx[PHYSIO]?.now[3])
    expect(okOf('c19', DATA, { ...DOC, rx: RX.rx }).num?.value).toBe(totals.byDocRx['d:D1']?.[PHYSIO]?.now[0])
    expect(okOf('c18', DATA, CODE).num?.value).toBe(totals.byRx['code:PT01']?.now[2])
  })

  it('AC-14703.1: 처방 코드는 대소문자가 달라도 같은 수다(저장된 열쇠의 글자도 가리지 않는다)', () => {
    const small: BoardCtx = { ...ALL, rx: { kind: 'code', code: 'pt01' } }
    expect(model('c18', DATA, small)).toEqual(model('c18', DATA, CODE))
    const saved = withTotals((one) => ({ ...one, byRx: Object.fromEntries(Object.entries(one.byRx).map(([key, cut]) => [key === 'code:PT01' ? 'code:pt01' : key, cut])) }))
    expect(model('c18', saved, CODE)).toEqual(model('c18', DATA, CODE))
  })

  it('AC-14703.2: 22 처방별 표도 묶음 · 코드로 거를 때 대소문자를 가리지 않는다', () => {
    const lower = (key: string) => (key === 'PT01' || key === 'code:PT01' ? key.replace('PT01', 'pt01') : key)
    const split = withSlice({ split: DATA.slices.patients!.split!.map(([key, ...rest]) => [lower(key), ...rest]) })
    for (const ctx of [CODE, RX]) {
      const want = vizOf('c22', 'table', DATA, ctx).table
      expect(want.rowKeys).toContain('code:PT01')
      const got = vizOf('c22', 'table', split, ctx).table
      expect(got.rowKeys).toEqual(want.rowKeys!.map(lower))
      expect(got.rows).toEqual(want.rows)
    }
  })
})

describe('AC-10012.2 · AC-10035.2 25 신환 요일·시간대', () => {
  const rowSums = (heat: number[][]) => heat.map((row) => row.reduce((sum, n) => sum + n, 0))
  const colSums = (heat: number[][]) => (heat[0] ?? []).map((_, c) => heat.reduce((sum, row) => sum + (row[c] ?? 0), 0))

  it('AC-10035.2: 그림은 [요일별 | 시간별] 탭, 요일별 = 요일 줄 합 막대 · 시간별 = 시간 칸 합 막대(사람 수)', () => {
    const tabs = vizOf('c25', 'tabs')
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['요일별', '시간별'])
    const [day, hour] = tabs.tabs.map((tab) => tab.viz)
    expect(day).toEqual({ kind: 'bars', labels: ['월', '화', '수', '목', '금', '토'], values: rowSums(totals.all.heat), unit: '명', partialLast: false })
    expect(hour).toEqual({ kind: 'bars', labels: ['9시', '10시', '11시', '12시', '13시', '14시', '15시', '16시', '17시'], values: colSums(totals.all.heat), unit: '명', partialLast: false })
    const doc = vizOf('c25', 'tabs', DATA, DOC).tabs[0]?.viz
    expect(doc?.kind === 'bars' ? doc.values : null).toEqual(rowSums(totals.byDoc['d:D1']!.heat))
  })

  it('AC-10012.2: 월~토 × 9~17시 칸은 표에 그대로, 가장 많은 칸을 한 줄로', () => {
    const table = okOf('c25').table
    expect(table.head).toEqual(['요일', '9시', '10시', '11시', '12시', '13시', '14시', '15시', '16시', '17시'])
    expect(table.rows).toEqual(totals.all.heat.map((row, r) => [['월', '화', '수', '목', '금', '토'][r], ...row]))
    const max = Math.max(...totals.all.heat.flat())
    expect(okOf('c25').phrase).toMatch(new RegExp(`^[월화수목금토]요일 \\d+시에 신환이 가장 많아요 \\(${max}명\\)$`))
  })
})

describe('AC-10012.3 27 광고비 대비 신환', () => {
  it('AC-10012.3 · AC-10034.2: 최근 6달 광고비 ÷ 그 달 신환(만원, 소수 첫째 버림), 광고비 없는 달은 막대가 없다', () => {
    const newIn = (month: string) => PT_DAYS.filter((row) => row.day.startsWith(month)).reduce((n, row) => n + row.totals.newPatients, 0)
    const bars = vizOf('c27', 'bars')
    expect(bars.labels).toEqual(['7월', '8월', '9월', '10월', '11월', '12월'])
    const oct = Math.floor(900_000 / (newIn('2026-10') * 1000)) / 10
    const nov = Math.floor(1_500_000 / (newIn('2026-11') * 1000)) / 10
    const dec = Math.floor(300_000 / (newIn('2026-12') * 1000)) / 10
    expect(bars.values).toEqual([null, null, null, oct, nov, dec])
    expect(bars.unit).toBe('만원')
    expect(bars.partialLast).toBe(true)
    const card = okOf('c27')
    expect(card.num).toEqual({ value: nov, unit: '만원', digits: 1 })
    expect(card.delta).toMatchObject({ unit: '만원', better: 'down' })
    expect(card.compare).toBe(`광고비 150만원을 신환 ${newIn('2026-11')}명으로 나눴어요`)
    expect(card.table.head).toEqual(['달', '광고비', '신환', '신환 1명당 광고비'])
  })

  it('AC-10012.3: 광고비를 하나도 적지 않았으면 빈 자리 안내다', () => {
    const src = ptSources(Q30)
    const data = { ...DATA, slices: { ...DATA.slices, patients: { ...DATA.slices.patients, ad: DATA.slices.patients.ad.map((one) => ({ ...one, amount: null })) } } }
    expect(src.server.adCosts.length).toBeGreaterThan(0)
    expect(model('c27', data)).toEqual({ kind: 'empty', note: { title: '', text: '설정에 달마다 광고비를 적으면 보여요' } })
  })
})

describe('AC-10012.4 79 성별', () => {
  it('AC-10012.4 · AC-10034.2: 여성 · 남성 비율(소수 첫째 버림), 신환 줄도, 거르기를 따른다', () => {
    const [f, m, u] = totals.all.sex!.all
    const [nf, nm, nu] = totals.all.sex!.new
    expect(okOf('c79').phrase).toBe(`온 환자의 ${one(f, f + m + u)}%가 여성 · 신환은 ${one(nf, nf + nm + nu)}%가 여성`)
    const stack = vizOf('c79', 'stack')
    expect(stack.labels).toEqual(['전체', '신환'])
    expect(stack.series.slice(0, 2).map((one) => one.name)).toEqual(['여성', '남성'])
    expect(stack.series.slice(2).map((one) => one.name)).toEqual(u + nu > 0 ? ['성별 모름'] : [])
    expect(okOf('c79').table.head).toEqual(['누구', '여성', '남성', '성별 모름'])
    const [df, dm, du] = totals.byDoc['d:D1']!.sex!.all
    expect(okOf('c79', DATA, DOC).phrase?.startsWith(`온 환자의 ${one(df, df + dm + du)}%가 여성`)).toBe(true)
  })

  it('AC-10012.4 · AC-10004.6: 0.18.0 미만 도우미 답이면 도우미를 업데이트하면 보여요', () => {
    expect(model('c79', ptData(Q30, { v: 6, helper: '0.17.0' }))).toEqual({ kind: 'empty', note: { title: '', text: '도우미를 업데이트하면 보여요' } })
  })
})

describe('AC-10012.5 80 · 83 · 81 · 82 · 84', () => {
  const doc = totals.doc.all
  const man1 = (won: number) => Math.floor(won / 1000) / 10
  const comma = (n: number) => n.toLocaleString('en-US')

  it('AC-10012.5 · AC-10034.2: 80 = [연령대 | 동네] 탭마다 30일 안 다시 온 비율 · 1명당 매출 표', () => {
    const tabs = vizOf('c80', 'tabs')
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['연령대', '동네'])
    const age = tabs.tabs[0]?.viz
    if (age?.kind !== 'table') throw new Error('표가 아니에요')
    expect(age.table.head).toEqual(['연령대', '30일 안 다시 온 비율', '1명당 매출'])
    expect(age.table.rows).toEqual(
      doc.revisit.age.map(([label, people, cohort, back, amount]) => [label, cohort === 0 ? '–' : `${one(back, cohort)}%`, amount === null ? '–' : `${comma(man1(Math.trunc(amount / people)))}만원`]),
    )
    expect(okOf('c80').table.head).toEqual(['나눈 기준', '항목', '30일 안 다시 온 비율', '1명당 매출'])
    expect(okOf('c80').phrase).toMatch(/^\S.* 환자가 30일 안에 가장 잘 다시 와요 \(\d+\.\d%\)$/)
    const md = (ymd: string) => `${Number(ymd.slice(5, 7))}/${Number(ymd.slice(8, 10))}`
    expect(doc.revisit.from <= doc.revisit.to).toBe(true)
    expect(okOf('c80').compare).toBe(`${md(doc.revisit.from)}–${md(doc.revisit.to)}에 온 환자 가운데 30일 안에 다시 온 비율이에요`)
  })

  it('AC-10012.5 · AC-10035.2: 83 = 나이대마다 한 줄 문장, 그 줄에서 큰 두 칸(내원 가운데 받은 비율, 0은 뺌)', () => {
    const viz = vizOf('c83', 'sentences')
    const groups = DATA.clinic.groups
    const want = doc.ageRx.flatMap(([label, , visits, by]) => {
      const top = groups
        .map((group) => ({ name: group.name, value: floor1(by[group.key] ?? 0, visits) }))
        .filter((cell) => cell.value > 0)
        .sort((a, b) => b.value - a.value)
        .slice(0, 2)
      return top.length === 0 ? [] : [{ text: `${label}: ${top.map((cell) => `${cell.name} ${cell.value.toFixed(1)}%`).join(' · ')}`, tone: null, sub: null }]
    })
    expect(want.length).toBeGreaterThan(0)
    expect(viz.rows).toEqual(want)
    // 표로 보기는 지금 그대로(나이대 × 묶음 모든 칸)
    expect(okOf('c83').table.rows).toEqual(doc.ageRx.map(([label, , visits, by]) => [label, ...groups.map((group) => `${one(by[group.key] ?? 0, visits)}%`)]))
  })

  it('AC-10035.2: 83 한 줄에 받은 묶음이 하나면 그 하나만, 하나도 없으면 그 나이대 줄은 없다', () => {
    const [g0, g1] = DATA.clinic.groups
    const data = withDoc({
      ageRx: [
        ['30대', 6, 10, { [g0!.key]: 3, [g1!.key]: 0 }],
        ['40대', 6, 8, {}],
        ['50대', 6, 4, { [g0!.key]: 1, [g1!.key]: 1 }],
      ],
    })
    expect(vizOf('c83', 'sentences', data).rows).toEqual([
      { text: `30대: ${g0!.name} 30.0%`, tone: null, sub: null },
      { text: `50대: ${g0!.name} 25.0% · ${g1!.name} 25.0%`, tone: null, sub: null },
    ])
  })

  it('AC-10012.5 · AC-10034.2: 81 = 보험마다 내원 · 매출 · 한 번 평균 진료비 · 매출 비율', () => {
    const table = vizOf('c81', 'table').table
    expect(table.head).toEqual(['보험', '내원', '매출', '한 번 평균 진료비', '매출 비율'])
    expect(okOf('c81').phrase).toMatch(/^자보는 한 번에 [\d,]+원 · 건강보험의 \d+(\.\d)?배$/)
    const whole = doc.insurance.reduce((sum, row) => sum + (row[3] ?? 0), 0)
    const shown = doc.insurance.filter(([name, people]) => name !== '그 밖' || people > 0)
    expect(table.rows).toEqual(
      shown.map(([name, , visits, amount]) => [
        name,
        `${comma(visits)}건`,
        `${comma(man1(amount ?? 0))}만원`,
        visits === 0 ? '–' : `${comma(Math.trunc((amount ?? 0) / visits))}원`,
        `${one(amount ?? 0, whole)}%`,
      ]),
    )
  })

  it('AC-10012.5 · AC-10034.2: 82 = 자보 환자 · 내원 · 매출 · 전체 매출 중 자보', () => {
    const [people, visits, amount, whole] = doc.auto
    const stat = vizOf('c82', 'stat4')
    expect(stat.cells.map((cell) => [cell.label, cell.num])).toEqual([
      ['자보 환자', { value: people, unit: '명', digits: 0 }],
      ['자보 내원', { value: visits, unit: '건', digits: 0 }],
      ['자보 매출', { value: man1(amount ?? 0), unit: '만원', digits: 1 }],
      ['전체 매출 중 자보', { value: floor1(amount ?? 0, whole ?? 1), unit: '%', digits: 1 }],
    ])
    expect(okOf('c82').table.rows.map((row) => row[0])).toEqual(['자보 환자', '자보 내원', '자보 매출', '전체 매출 중 자보'])
    expect(okOf('c82').phrase).toBe(`자보 환자 ${people}명 · 매출의 ${one(amount ?? 0, whole ?? 1)}%`)
  })

  it('AC-10012.5 · AC-10026.2 · AC-10034.2: 84 = 1회 · 2–5회 · 6–20회 · 21회 넘게 사람 수 비율과 매출 비율(카드 부품 c84, 합계 칸 이름 cells)', () => {
    const viz = vizOf('c84', 'custom')
    expect(viz.key).toBe('c84')
    const { people, amount, cells: rows } = doc.tiers
    expect(viz.data).toEqual({
      rows: ['1회', '2–5회', '6–20회', '21회 넘게'].map((label, i) => ({
        label,
        people: rows[i]?.[0],
        peopleShare: floor1(rows[i]?.[0] ?? 0, people),
        amountShare: amount === null || amount === 0 ? null : floor1(rows[i]?.[1] ?? 0, amount),
      })),
    })
    expect(viz.fallback.head).toEqual(['1년에 온 횟수', '사람 수', '사람 수 비율', '매출 비율'])
    const loyal = viz.fallback.rows[3]!
    expect(okOf('c84').phrase).toBe(`1년에 21번 넘게 온 환자는 전체의 ${loyal[2]}인데 매출의 ${loyal[3]}를 내요`)
    expect(okOf('c84').phrase).toMatch(/^1년에 21번 넘게 온 환자는 전체의 \d+\.\d%인데 매출의 \d+\.\d%를 내요$/)
  })

  it('AC-10034.2: 84 매출을 모르면 머리 글은 사람 비율만이다', () => {
    const data = withDoc({ tiers: { ...doc.tiers, amount: null, cells: doc.tiers.cells.map(([people]) => [people, null]) } })
    const card = okOf('c84', data)
    expect(card.phrase).toMatch(/^1년에 21번 넘게 온 환자는 전체의 \d+\.\d%$/)
  })

  it('AC-10034.2: 80 · 83 빈 칸 안내와 80 짧은 범위 꼬리 글', () => {
    expect(model('c80', withDoc({ revisit: { ...doc.revisit, age: [], town: [] } }))).toEqual({ kind: 'empty', note: { title: '', text: '5명 이상인 나이대·동네가 없어요' } })
    expect(model('c83', withDoc({ ageRx: [] }))).toEqual({ kind: 'empty', note: { title: '', text: '5명 이상인 나이대가 없어요' } })
    expect(okOf('c80', withDoc({ revisit: { ...doc.revisit, from: '2026-12-01', to: '2026-11-30' } })).compare).toBe('불러온 기간이 짧아 30일 안에 다시 왔는지 셀 수 없어요')
  })

  it('AC-10012.5: 원장님을 고르면 그 원장님 접수 칸으로 센다', () => {
    const [people] = totals.doc.byDoc['d:D1']!.auto
    expect(vizOf('c82', 'stat4', DATA, DOC).cells[0]?.num.value).toBe(people)
  })
})

describe("AC-10026.1 원장님 열쇠 'd:' + 코드", () => {
  it("AC-10026.1: 원장님 칸 열쇠는 'd:' + 코드이고, 숫자만 6자리 원장님 코드를 골라도 docKey로 읽어 같은 카드다", () => {
    expect(Object.keys(totals.byDoc).sort()).toEqual(['d:D1', 'd:D2'])
    const src = ptSources(Q30)
    const swapped = JSON.parse(JSON.stringify(src.totals).replaceAll('"d:D1"', '"d:123456"')) as typeof src.totals
    const renamed = { ...DATA, slices: { ...DATA.slices, patients: collectPatients({ ...src, totals: swapped }) } }
    const NUM: BoardCtx = { ...ALL, doc: '123456' }
    for (const item of PATIENTS) {
      expect(cardModel(item, renamed, NUM), item.id).toEqual(cardModel(item, DATA, DOC))
      expect(cardModel(item, renamed, { ...NUM, rx: RX.rx }), item.id).toEqual(cardModel(item, DATA, { ...DOC, rx: RX.rx }))
    }
  })
})

describe('AC-10004.6 자료가 없는 카드의 까닭 한 줄', () => {
  it('AC-10004.6: 옛 도우미면 도우미를 업데이트하면 보여요', () => {
    const data = ptData(Q30, { totals: false, helper: '0.17.0' })
    for (const id of ['c25', 'c80', 'c81', 'c82', 'c83', 'c84', 'c79']) {
      expect(model(id, data), id).toEqual({ kind: 'empty', note: { title: '', text: '도우미를 업데이트하면 보여요' } })
    }
  })

  it('AC-10004.6 · AC-10034.2: 비트 칸이 저장본에도 없으면 BitEmpty 상자 글', () => {
    const data = ptData(Q30, { totals: false, saved: false, helper: null })
    for (const id of ['c25', 'c21', 'c22', 'c6', 'c84']) {
      expect(model(id, data), id).toEqual({
        kind: 'empty',
        note: { title: '비트 PC에서 불러오면 보여요', text: '환자 한 명 한 명의 진료 기록은 병원 밖에 두지 않아서, 비트가 깔린 PC에서 불러와야 볼 수 있어요.' },
      })
    }
  })

  it('AC-10004.6: 의사랑 의원이면 의사랑 의원은 셀 수 없어요', () => {
    const data = ptData(Q30, { emr: 'uisarang', totals: false, saved: false })
    for (const id of ['c25', 'c21', 'c22', 'c6', 'c79', 'c80', 'c81', 'c82', 'c83', 'c84']) {
      expect(model(id, data), id).toEqual({ kind: 'empty', note: { title: '', text: '의사랑 의원은 셀 수 없어요' } })
    }
  })

  it('AC-10004.6: 날 숫자가 없으면 18 · 20 · 19는 Worker 합계로, 그것도 없으면 자료 없음', () => {
    const noDays = { ...DATA, slices: { ...DATA.slices, patients: { ...DATA.slices.patients, days: null } } }
    expect(okOf('c18', noDays).num?.value).toBe(totals.all.now[2])
    const none = ptData(Q30, { totals: false, saved: false })
    expect(model('c18', none)).toEqual({ kind: 'empty', note: { title: '자료 없음', text: '이 기간에 저장된 숫자가 없어요.' } })
  })
})

describe('AC-10034.2 환자 탭 쉬운 말(§19-B models/patients 자리)', () => {
  it('AC-10034.2: 6 표 줄 이름은 한 사람 평균 내원 · {M}월 신환 1명당 매출', () => {
    const table = okOf('c6').table
    const months = DATA.slices.patients.valueMonths.map((one) => `${Number(one.month.slice(5))}월 신환 1명당 매출`)
    expect(table.rows.map((row) => row[0])).toEqual(['신환', '1명당 매출', '한 사람 평균 내원', ...months])
  })

  it('AC-10034.2: 23 표 줄 이름 늦은 마감 → 그날 넘겨 마감한 날(stats-restore AC-17706.1: 그 뒤 90일초진 두 줄)', () => {
    expect(okOf('c23').table.rows.map((row) => row[0])).toEqual(['마감한 날', '신환', '예약 잡은 신환', '그날 넘겨 마감한 날', '90일초진', '예약 잡은 90일초진'])
  })

  it('AC-10034.2: 22 받은 처방이 없으면 이 기간에 받은 처방이 없어요', () => {
    expect(okOf('c22', DATA, { ...ALL, rx: { kind: 'code', code: 'ZZZ' } }).phrase).toBe('이 기간에 받은 처방이 없어요')
  })

  it('AC-10034.2: 21 이렇게 골라 나눠 셀 수 없으면 그 안내', () => {
    const data = withTotals((one) => ({ ...one, byDoc: { ...one.byDoc, 'd:D1': { ...one.byDoc['d:D1']!, mix: null } } }))
    expect(model('c21', data, DOC)).toEqual({ kind: 'empty', note: { title: '', text: '이렇게 골라 보면 나이·보험·동네로 나눠 셀 수 없어요' } })
  })

  it('AC-10034.2: 20 옛 도우미 안내 · 19 90일초진을 모를 때 머리 글', () => {
    const days = DATA.slices.patients.days!
    const unknown = withSlice({
      days: {
        ...days,
        now: { ...days.now, first90: null, returning: days.now.returning + (days.now.first90 ?? 0) },
        series: days.series.map(([n, f, r]): [number, number | null, number] => [n, null, r + (f ?? 0)]),
      },
    })
    expect(model('c20', unknown)).toEqual({ kind: 'empty', note: { title: '', text: '도우미 프로그램이 옛날 판이라 90일초진을 따로 세지 못해요. 지금은 재진 숫자에 들어 있어요.' } })
    const c = (value: number) => value.toLocaleString('en-US')
    const back = days.now.visits - days.now.newPatients
    expect(okOf('c19', unknown).phrase).toBe(`내원 ${c(days.now.visits)}건 가운데 신환 ${c(days.now.newPatients)}건 · 재진 ${c(back)}건 (90일초진은 재진에 넣음)`)
  })

  it('AC-10034.2: 18 · 20 원장님·처방을 골라 작년 같은 때와 견주면 그 안내', () => {
    const yoy: BoardCtx = { ...DOC, cmp: 'yoy' }
    expect(okOf('c18', DATA, yoy).compare).toBe('원장님·처방을 골라 볼 때는 작년 같은 때와 견줄 수 없어요')
    expect(okOf('c20', DATA, { ...RX, cmp: 'yoy' }).compare).toBe('원장님·처방을 골라 볼 때는 작년 같은 때와 견줄 수 없어요')
  })
})

describe('AC-11110.8 합친 의사랑 자료로 그린 20 90일초진', () => {
  const CAPS: UisCaps = { time: false, dx: false, dose: false, stay: false, receivable: false, nextRsv: false, pay: true, rxAmount: true, payNote: '', rxMonths: [] }
  const UIS: BoardData = { ...DATA, notes: { ...DATA.notes, uisCaps: CAPS } }
  const F90 = "90일초진은 의사랑 '초진' 가운데 신환이 아닌 접수로 셌어요."

  it("AC-11110.8: 20은 숫자 아래 마지막 줄이 `90일초진은 의사랑 '초진' 가운데 신환이 아닌 접수로 셌어요.`다(숫자 · 비교 줄은 그대로)", () => {
    const plain = okOf('c20')
    const merged = okOf('c20', UIS)
    expect(merged.num).toEqual(plain.num)
    expect(merged.compare).toBe(plain.compare === null ? F90 : `${plain.compare}\n${F90}`)
    expect(okOf('c20', UIS, { ...RX, cmp: 'yoy' }).compare).toBe(`원장님·처방을 골라 볼 때는 작년 같은 때와 견줄 수 없어요\n${F90}`)
  })

  it('AC-11110.8: 합친 자료가 없는 20 · 합친 자료의 18 신환에는 그 글이 없다', () => {
    expect(okOf('c20').compare ?? '').not.toContain(F90)
    expect(okOf('c18', UIS).compare ?? '').not.toContain(F90)
  })
})

describe('AC-10035.2 19 일별 내원 꼬리 글', () => {
  it('AC-10035.2: 그림은 그대로 쌓은 막대, 꼬리 글은 기간 합 신환 {a}건 · 90일초진 {b}건 · 재진 {c}건', () => {
    const stack = vizOf('c19', 'stack')
    const sum = (i: number) => (stack.series[i]?.values ?? []).reduce((total, n) => total + n, 0).toLocaleString('en-US')
    expect(stack.series.map((one) => one.name)).toEqual(['신환', '90일초진', '재진'])
    expect(okOf('c19').compare).toBe(`신환 ${sum(0)}건 · 90일초진 ${sum(1)}건 · 재진 ${sum(2)}건`)
    const doc = vizOf('c19', 'stack', DATA, DOC)
    const docSum = (i: number) => (doc.series[i]?.values ?? []).reduce((total, n) => total + n, 0).toLocaleString('en-US')
    expect(okOf('c19', DATA, DOC).compare).toBe(`신환 ${docSum(0)}건 · 90일초진 ${docSum(1)}건 · 재진 ${docSum(2)}건`)
  })
})

describe('AC-10034.6 비율 글에 %p · 몫을 쓰지 않는다', () => {
  // 비율 칸 이름은 '비율' 또는 '{무엇} 중 %'(옛 몫), 변화 글에 %p 없음
  function words(value: unknown, path = ''): string[] {
    if (typeof value === 'string') return /몫|%p/.test(value) ? [`${path}=${value}`] : []
    if (Array.isArray(value)) return value.flatMap((item, i) => words(item, `${path}[${i}]`))
    if (typeof value === 'object' && value !== null) return Object.entries(value).flatMap(([key, item]) => words(item, `${path}.${key}`))
    return []
  }

  it('AC-10034.6: 환자 탭 모든 카드 × 거르기 · 비교에 %p · 몫 글이 없다', () => {
    const found = PATIENTS.flatMap((item) =>
      [ALL, DOC, RX, { ...ALL, cmp: 'yoy' as const }, { ...DOC, cmp: 'yoy' as const }].flatMap((ctx) => words(model(item.id, DATA, ctx), item.id)),
    )
    expect(found).toEqual([])
  })
})

// ── stats-restore TASK-3: 23 90일초진 예약률 · 6 받은 치료별 · 21 구·시/동(시험 자료는 모두 지어낸 값이다) ──

describe('AC-17706.1 · AC-17706.2 23 90일초진 예약률', () => {
  const RSV = { days: 20, late: 0, first: 214, rsvFirst: 136, d90: 61, rsvD90: 33, notClosed: 2 }
  const data = withSlice({ rsv: RSV, rsvPrev: null })
  const SUB = '예약률 ○ 종류 예약'

  it('AC-17706.1: 큰 숫자 63.5% · 옆 글 신환 예약률 · 비교 줄 옛 한 줄 글, 그림은 c23:rsv 두 줄 + 마감 안 한 날 글', () => {
    const card = okOf('c23', data)
    expect(card.num).toEqual({ value: 63.5, unit: '%', digits: 1 })
    expect(card.phrase).toBe('신환 예약률')
    expect(card.compare).toBe('신환 214명 가운데 136명이 다음 예약을 잡고 갔어요')
    const viz = vizOf('c23', 'custom', data)
    expect(viz.key).toBe('c23:rsv')
    expect(viz.data).toEqual({
      rows: [
        { label: '신환', sub: SUB, mid: '136/214명', value: '63.5%' },
        { label: '90일초진', sub: SUB, mid: '33/61명', value: '54.0%' },
      ],
      note: '수납일지 마감한 날만 · 마감 안 한 날 2일은 빼고 셈',
    })
    expect(viz.fallback).toEqual(card.table)
  })

  it('AC-17706.1: [표로 보기] 표는 지금 줄 뒤에 90일초진 · 예약 잡은 90일초진 줄', () => {
    expect(okOf('c23', data).table).toEqual({
      head: ['항목', '값'],
      rows: [
        ['마감한 날', '20일'],
        ['신환', '214명'],
        ['예약 잡은 신환', '136명'],
        ['그날 넘겨 마감한 날', '0일'],
        ['90일초진', '61명'],
        ['예약 잡은 90일초진', '33명'],
      ],
      lefts: [0],
    })
  })

  it('AC-17706.1: 마감 안 한 날이 0일이면 아래 글은 수납일지 마감한 날만', () => {
    const viz = vizOf('c23', 'custom', withSlice({ rsv: { ...RSV, notClosed: 0 }, rsvPrev: null }))
    expect((viz.data as { note: string }).note).toBe('수납일지 마감한 날만')
  })

  it('AC-17706.1: 증감은 지금 그대로(지난 기간 마감한 날 예약률과 견줌)', () => {
    const prev = { ...RSV, first: 200, rsvFirst: 123 }
    expect(okOf('c23', withSlice({ rsv: RSV, rsvPrev: prev })).delta).toEqual({ abs: 2, pct: null, unit: '%', rate: true, better: 'up' })
  })

  it('AC-17706.2: 90일초진이 0명이면 그 줄은 0/0명 · –', () => {
    const viz = vizOf('c23', 'custom', withSlice({ rsv: { ...RSV, d90: 0, rsvD90: 0 }, rsvPrev: null }))
    expect((viz.data as { rows: unknown[] }).rows[1]).toEqual({ label: '90일초진', sub: SUB, mid: '0/0명', value: '–' })
  })

  it('AC-17706.2: 마감한 날이 없거나 · 수납일지를 못 읽었거나 · 원장님을 고르면 지금 글 · 흐림 그대로', () => {
    expect(model('c23', withSlice({ rsv: { ...RSV, days: 0 } }))).toEqual({ kind: 'empty', note: { title: '', text: '보는 기간에 수납일지를 마감한 날이 없어요' } })
    expect(model('c23', withSlice({ rsv: 'failed' }))).toEqual({ kind: 'empty', note: { title: '', text: '수납일지를 읽지 못했어요' } })
    expect(model('c23', withSlice({ rsv: 'reading' }))).toEqual({ kind: 'empty', note: { title: '', text: '수납일지를 읽는 중이에요' } })
    expect(model('c23', withSlice({ rsv: null }))).toEqual({ kind: 'empty', note: { title: '', text: '수납일지를 읽으면 보여요' } })
    expect(model('c23', data, DOC)).toEqual({ kind: 'dim', why: 'doc' })
  })
})

describe('AC-17709.1 ~ AC-17709.3 6 신환 1명당 매출 받은 치료별', () => {
  const [g1, g2, g3] = DATA.clinic.groups
  const LINES = [
    { groups: [], n: 72, average: 32_000 },
    { groups: [g1!.key], n: 53, average: 68_400 },
    { groups: [g3!.key], n: 41, average: 91_000 },
    { groups: [g2!.key], n: 18, average: 120_000 },
    { groups: [g3!.key, g2!.key], n: 12, average: 214_000 },
    { groups: ['t0000000000000000'], n: 9, average: 50_000 },
    { groups: null, n: 36, average: 156_000 },
  ]
  const VALUE = { n: 232, average: 86_000, times: 2, perVisit: 43_100, lines: LINES }
  const data = withSlice({ value: VALUE })
  const plainData = withSlice({ value: { ...VALUE, lines: null } })
  const CARE = [
    { label: '진료만', value: 32_000, text: '3만 2,000원 · 72명', rest: false },
    { label: `진료 + ${g1!.name}`, value: 68_400, text: '6만 8,400원 · 53명', rest: false },
    { label: `진료 + ${g3!.name}`, value: 91_000, text: '9만 1,000원 · 41명', rest: false },
    { label: `진료 + ${g2!.name}`, value: 120_000, text: '12만 원 · 18명', rest: false },
    { label: `${g2!.name} + ${g3!.name}`, value: 214_000, text: '21만 4,000원 · 12명', rest: false },
    { label: '그 밖', value: 156_000, text: '15만 6,000원 · 36명', rest: true },
  ]

  it('AC-17709.1: 큰 숫자 · 증감 · 비교 줄 · 표는 그대로, 그림은 카드 안 탭 [달마다] · [받은 치료별]', () => {
    const plain = okOf('c6', plainData)
    const card = okOf('c6', data)
    expect(card.num).toEqual(plain.num)
    expect(card.delta).toEqual(plain.delta)
    expect(card.compare).toBe(plain.compare)
    expect(card.compare).toBe('신환 232명 · 한 사람이 평균 2번 왔어요')
    expect(card.table).toEqual(plain.table)
    const tabs = vizOf('c6', 'tabs', data)
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['달마다', '받은 치료별'])
    expect(plain.viz?.kind).toBe('spark')
    expect(tabs.tabs[0]?.viz).toEqual(plain.viz)
  })

  it('AC-17709.1 · AC-17709.2: [받은 치료별] = 줄마다 이름 · 1명당 금액 · 명(받은 차례, 그 밖은 끝 회색), 아래 글 한 번 올 때 평균', () => {
    const care = vizOf('c6', 'tabs', data).tabs[1]!
    expect(care.note).toBe('한 번 올 때 평균 4만 3,100원')
    expect(care.viz).toEqual({
      kind: 'custom',
      key: 'c6:care',
      data: { rows: CARE },
      fallback: { head: ['받은 치료', '1명당 매출', '신환'], rows: CARE.map((one) => [one.label, one.text.split(' · ')[0]!, one.text.split(' · ')[1]!]), lefts: [0] },
    })
  })

  it('AC-17709.2: 금액 글은 만 원 아래까지(6,800원 · 12만 원 · 1억 2,345만 678원), 원 미만은 버린다', () => {
    const lines = [
      { groups: [], n: 5, average: 6_800.9 },
      { groups: [], n: 6, average: 120_000 },
      { groups: [], n: 7, average: 123_450_678 },
    ]
    const care = vizOf('c6', 'tabs', withSlice({ value: { ...VALUE, perVisit: 9_999, lines } })).tabs[1]!
    const rows = (care.viz as { data: { rows: { text: string }[] } }).data.rows
    expect(rows.map((one) => one.text)).toEqual(['6,800원 · 5명', '12만 원 · 6명', '1억 2,345만 678원 · 7명'])
    expect(care.note).toBe('한 번 올 때 평균 9,999원')
  })

  it('AC-17709.2: 달마다 줄이 없으면 [받은 치료별] 탭 하나다', () => {
    const tabs = vizOf('c6', 'tabs', withSlice({ value: VALUE, valueMonths: [] }))
    expect(tabs.tabs.map((tab) => tab.name)).toEqual(['받은 치료별'])
  })

  it('AC-17709.3: 처방이나 원장님을 고르거나 · 받은 치료별 줄이 없으면(옛 도우미 · 저장본) · 그릴 줄이 없으면 지금 그림 그대로', () => {
    for (const ctx of [DOC, RX]) expect(model('c6', data, ctx), JSON.stringify(ctx)).toEqual(model('c6', plainData, ctx))
    expect(okOf('c6', withSlice({ value: { ...VALUE, lines: [] } })).viz).toEqual(okOf('c6', plainData).viz)
    expect(okOf('c6', withSlice({ value: { ...VALUE, lines: [{ groups: ['t0000000000000000'], n: 9, average: 50_000 }] } })).viz).toEqual(okOf('c6', plainData).viz)
  })
})

describe('AC-17710.1 ~ AC-17710.3 21 동네 구·시 / 동', () => {
  const M11 = ptPeriod('m11')
  const data = ptData(M11)
  const mix = data.slices.patients.mix!

  it('AC-17710.1 · AC-17710.2: 처방 전체 · 원장님 안 고름이면 그림 자료에 동네 줄(구·시 · 동)과 견줌 글이 있다', () => {
    expect(mix.towns).not.toBeNull()
    expect(mix.compared).toBe(true)
    expect(vizOf('c21', 'custom', data).data).toEqual({ all: mix.all, new: mix.new, towns: mix.towns, note: '증감은 10월(10월 1일 – 10월 31일)의 명 수와 견줬어요.' })
  })

  it('AC-17710.1: 큰 숫자 · 글 · 비교 줄 · 표는 지금 그대로', () => {
    const card = okOf('c21', data)
    const plain = okOf('c21', withSlice({ mix: { ...mix, towns: null, compared: false } }, data))
    expect(card.num).toEqual(plain.num)
    expect(card.phrase).toBe(plain.phrase)
    expect(card.compare).toBe(`환자 ${mix.all.people}명 · 5명 이상인 항목만 보여요`)
    expect(card.table).toEqual(plain.table)
  })

  it('AC-17710.2: 견주지 않았으면(또는 바로 앞 기간이 아니면) 견줌 글이 없다', () => {
    const viz = vizOf('c21', 'custom', withSlice({ mix: { ...mix, compared: false } }, data))
    expect((viz.data as { note: string | null }).note).toBeNull()
  })

  it('AC-17710.3: 원장님 · 처방 묶음을 고르면 Worker 합계 모양 그대로(동네 줄 없음)', () => {
    for (const ctx of [DOC, RX]) {
      const got = vizOf('c21', 'custom', data, ctx).data as Record<string, unknown>
      expect(Object.keys(got).sort(), JSON.stringify(ctx)).toEqual(['all', 'new'])
    }
  })
})
