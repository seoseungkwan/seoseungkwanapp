import { beforeAll, describe, expect, it } from 'vitest'
import type { Tables } from '@/types/precheck'
import { loadTables } from '@/workers/precheck/tables'
import { SELF_RULES } from './items'
import type { PurchaseFile, PurchaseLine } from './purchase'
import type { AuditHit, MonthScan } from './scan'
import { auditView, hitGroups } from './view'

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error(loaded.code)
  tables = loaded.value
}, 60_000)

const hit = (ruleId: string, date: string, chart: string, more: Partial<AuditHit> = {}): AuditHit => ({
  ruleId, title: `${ruleId} 제목`, message: `${ruleId} 고치는 법`, basis: [], grade: '확인필요', kind: 'self',
  row: { key: `${ruleId}|${chart}|${date}`, date, chart, name: '가상환자', detail: 'KK090 + C8020' }, ...more,
})
const scan = (more: Partial<MonthScan>): MonthScan => ({ visits: 1, ran: [], hits: [], uses: [], ...more })
const line = (more: Partial<PurchaseLine>): PurchaseLine => ({ key: 'a', name: '가상마취주', cls: 'local_anesthetic', known: true, qty: 1, day: '2026-10-02', ...more })
const file = (lines: PurchaseLine[], from = '2026-10-01', to = '2026-10-31'): PurchaseFile => ({ name: '입고.xlsx', from, to, whole: false, lines })
const use = { key: 'a', names: ['가상마취주', '가상 마취주 2'], cls: 'local_anesthetic' as const, qty: 3, unread: 1 }

describe('보기 모양', () => {
  it('AC-15303.1: 자율점검 일곱은 건수가 많은 차례로 늘 있고, 0건이면 규칙표의 글과 빈 달이다', () => {
    const scans = new Map([
      ['2026-10', scan({ visits: 12, hits: [hit('IJ-18', '2026-10-09', '900002'), hit('IJ-18', '2026-10-02', '900001'), hit('IJ-08', '2026-10-01', '900001')] })],
      ['2026-09', scan({ visits: 8, hits: [hit('IJ-18', '2026-09-09', '900003')] })],
    ])
    const view = auditView(scans, ['2026-10', '2026-09'], [], tables)
    expect(view.groups.map((group) => group.ruleId).slice(0, 2)).toEqual(['IJ-18', 'IJ-08'])
    expect(new Set(view.groups.map((group) => group.ruleId))).toEqual(new Set(SELF_RULES))
    expect(view.groups[0]).toMatchObject({ kind: 'self', total: 3, months: { '2026-10': 2, '2026-09': 1 }, last: '2026-10' })
    expect(view.groups.find((group) => group.ruleId === 'VF-01')).toMatchObject({ kind: 'self', title: tables.rules.rules.find((rule) => rule.id === 'VF-01')!.title, total: 0, last: '', rows: [] })
    expect(view.months).toEqual([{ month: '2026-10', state: 'done', visits: 12 }, { month: '2026-09', state: 'done', visits: 8 }])
  })

  it('AC-15303.2: 한 규칙이 두 갈래면 그 밖의 규칙으로 모으고, 묶음 등급은 가장 높은 것이다', () => {
    const scans = new Map([['2026-10', scan({ ran: ['LA-13', 'CL-17'], hits: [hit('LA-13', '2026-10-09', '900002', { kind: 'case', grade: '알림' }), hit('LA-13', '2026-10-02', '900001', { kind: 'rule' }), hit('CL-17', '2026-10-01', '900001', { kind: 'case', grade: '참고' })] })]])
    const view = auditView(scans, ['2026-10'], [], tables)
    expect(view.groups.slice(7)).toMatchObject([{ ruleId: 'LA-13', kind: 'rule', grade: '확인필요', total: 2 }, { ruleId: 'CL-17', kind: 'case', grade: '참고', total: 1 }])
    expect(view.ran).toEqual(['LA-13', 'CL-17'])
  })

  it('AC-15303.3: 줄은 최근 날부터 300건까지고 건수와 엑셀에 쓸 묶음에는 모두 있다', () => {
    const many = (month: string, n: number) => scan({ hits: Array.from({ length: n }, (_, i) => hit('IJ-08', `${month}-01`, String(900001 + i))) })
    const scans = new Map([['2026-09', many('2026-09', 200)], ['2026-10', many('2026-10', 200)]])
    const group = auditView(scans, ['2026-10', '2026-09'], [], tables).groups[0]
    expect([group.total, group.rows.length, group.rows[0].date, group.rows[299].date]).toEqual([400, 300, '2026-10-01', '2026-09-01'])
    expect(hitGroups(scans, ['2026-10', '2026-09'])[0].rows).toHaveLength(400)
  })

  it('AC-15302.3: 고른 달만 보이고, 진료 없는 달과 못 읽은 달은 그렇게 적는다', () => {
    const scans = new Map<string, MonthScan | 'empty' | 'failed'>([['2026-10', scan({ hits: [hit('IJ-08', '2026-10-01', '900001')] })], ['2026-09', 'empty'], ['2026-08', 'failed'], ['2026-07', scan({ hits: [hit('IJ-08', '2026-07-01', '900001')] })]])
    const view = auditView(scans, ['2026-10', '2026-09', '2026-08', '2026-06'], [], tables)
    expect(view.months).toEqual([{ month: '2026-10', state: 'done', visits: 1 }, { month: '2026-09', state: 'empty', visits: 0 }, { month: '2026-08', state: 'failed', visits: 0 }])
    expect(view.groups[0]).toMatchObject({ total: 1, months: { '2026-10': 1, '2026-09': 0 } })
  })

  it('AC-15305.1: 약마다 · 달마다 청구한 것과 못 읽은 줄을 더한다', () => {
    const scans = new Map([['2026-10', scan({ uses: [{ ...use, qty: 0.1 }] })], ['2026-09', scan({ uses: [{ ...use, qty: 0.2 }] })]])
    expect(auditView(scans, ['2026-10', '2026-09'], [], tables).drugs).toEqual([{ key: 'a', name: '가상마취주', cls: 'local_anesthetic', claimed: { '2026-10': 0.1, '2026-09': 0.2 }, bought: {}, unread: 2 }])
  })

  it('AC-15305.3: 코드가 같으면 그 약에, 코드로 못 이으면 빈칸을 지운 이름이 같은 약에 잇고, 못 이은 줄은 센다', () => {
    const scans = new Map([['2026-10', scan({ uses: [use, { key: '999999999', names: ['가상영상주'], cls: 'contrast' as const, qty: 1, unread: 0 }] })]])
    const lines = [
      line({ qty: 5 }),
      line({ key: 'name:가상마취주2', name: '가상마취주2', cls: null, known: false, qty: 7 }),
      line({ key: '999999999', name: '다른 이름', cls: null, known: false, qty: 2 }),
      line({ key: 'name:리도카인새주', name: '리도카인 새주', cls: 'local_anesthetic', known: false, qty: 9 }),
      line({ key: 'name:가상소모품', name: '가상 소모품', cls: null, known: false, qty: 100 }),
    ]
    const view = auditView(scans, ['2026-10'], [file(lines)], tables)
    expect(view.drugs.map((drug) => [drug.key, drug.claimed['2026-10'], drug.bought['2026-10']])).toEqual([['a', 3, 12], ['999999999', 1, 2], ['name:리도카인새주', 0, 9]])
    expect(view.purchase.loose).toBe(1)
  })

  it('AC-15305.3: 같은 이름으로 청구한 약이 둘이면 이름만으로 어느 약인지 몰라 잇지 않는다. 약 표에 있는 코드는 이름으로 잇지 않는다', () => {
    const scans = new Map([['2026-10', scan({ uses: [use, { ...use, key: 'b' }] })]])
    const view = auditView(scans, ['2026-10'], [file([line({ key: 'name:가상마취주', cls: null, known: false }), line({ key: 'c', name: '가상마취주' })])], tables)
    expect(view.drugs.map((drug) => [drug.key, drug.bought['2026-10']])).toEqual([['a', 0], ['b', 0], ['c', 1]])
    expect(view.purchase.loose).toBe(1)
  })

  it('AC-15305.4: 올린 파일이 맡은 날짜가 걸친 달을 낸다', () => {
    const view = auditView(new Map(), [], [file([line({ day: '2026-12-01' })], '2026-11-20', '2027-01-03'), file([], '2026-10-01', '2026-10-31')], tables)
    expect(view.purchase).toEqual({ files: [{ name: '입고.xlsx', from: '2026-11-20', to: '2027-01-03' }, { name: '입고.xlsx', from: '2026-10-01', to: '2026-10-31' }], months: ['2026-10', '2026-11', '2026-12', '2027-01'], loose: 0 })
    expect(view.drugs).toMatchObject([{ key: 'a', bought: { '2026-12': 1 }, claimed: {} }])
  })
})
