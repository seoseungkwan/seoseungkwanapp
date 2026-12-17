import { beforeAll, describe, expect, it } from 'vitest'
import casesFile from '@/lib/audit/cases.json'
import { NO_SETTINGS, ruleStatuses } from '@/lib/precheck/rules/engine'
import type { AuditOptions } from '@/types/audit'
import type { RuleSettings, RuleUpdate, Tables } from '@/types/precheck'
import { loadTables } from '@/workers/precheck/tables'
import { fakeMonth, knee, type FakeVisit } from './fakeMonth.test.data'
import { CASE_RULES, SELF_RULES } from './items'
import { scanMonth } from './scan'

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error(loaded.code)
  tables = loaded.value
}, 60_000)

const OCT = { from: '2026-10-01', to: '2026-10-31' }
const options = (settings: Partial<RuleSettings> = {}, updates: RuleUpdate[] = []): AuditOptions => ({ settings: { ...NO_SETTINGS, ...settings }, updates, own: [] })
const scan = (visits: FakeVisit[], opts = options(), visible = OCT) => scanMonth(fakeMonth(visits), visible, tables, opts)
const of = (result: ReturnType<typeof scan>, ruleId: string) => result.hits.filter((hit) => hit.ruleId === ruleId)

/** C-arm 차단인데 차트에 투시 기록이 없다(LA-13, 사례 규칙. 영상으로 갖췄을 수 있어 엔진이 알림으로 낮춘다) */
const carm: FakeVisit = { id: 'c1', chart: 3, date: '2026-10-07', text: 'MBB L4,5 Rt', rx: [['LA354'], ['T1', '가상호르몬주'], ['D1', '가상조영 30']], dx: 'M5456' }
/** 비급여 시술일의 급여 물리치료(CL-17, 사례 규칙, 참고) */
const both: FakeVisit = { id: 'b1', chart: 4, date: '2026-10-08', text: 'S) LBP', rx: [['MY142', '가상 증식치료', '1', '비급여'], ['MM010']], dx: 'M5456' }
/** 수부 촬영 1매와 2매를 함께(XR-03, 사례 아님) */
const hand: FakeVisit = { id: 'h1', chart: 5, date: '2026-10-09', text: 'S) Rt hand pain', rx: [['G6501'], ['G6502']], dx: 'M7964' }

describe('한 달 살펴보기', () => {
  it('AC-15303.1 · AC-15303.2: 자율점검 일곱과 사례 규칙은 지금 엔진에서 도는 규칙이고, 사례 자료의 규칙을 빠뜨리지 않는다', () => {
    const statuses = ruleStatuses(tables)
    for (const id of [...SELF_RULES, ...CASE_RULES]) expect(['auto', 'hist'], id).toContain(statuses.get(id))
    const linked = new Set(casesFile.cases.flatMap((item) => ('rules' in item && item.rules) || []))
    // CL-16은 주사약 맞추기 칸이 맡고 XR-04는 지금 엔진에서 돌지 않는다
    expect([...linked].filter((id) => !(SELF_RULES as readonly string[]).includes(id) && !['CL-16', 'XR-04'].includes(id)).sort()).toEqual([...CASE_RULES].sort())
    expect(statuses.get('XR-04')).not.toBe('auto')
  })

  it('AC-15302.5: 앞쪽 날이 함께 온 달 자료에서 고른 날짜의 진료만 센다. 옆 달과 겹쳐 두 번 세지 않는다', () => {
    const visits = [knee('v1', 1, '2026-09-28'), knee('v2', 2, '2026-10-01'), knee('v3', 1, '2026-10-31')]
    const oct = scan(visits)
    const sep = scan(visits, options(), { from: '2026-09-01', to: '2026-09-30' })
    expect(of(oct, 'IJ-08').map((hit) => hit.row.date)).toEqual(['2026-10-31', '2026-10-01'])
    expect(of(sep, 'IJ-08').map((hit) => hit.row.date)).toEqual(['2026-09-28'])
    expect([oct.visits, sep.visits]).toEqual([2, 1])
    expect(scan(visits, options(), { from: '2026-10-01', to: '2026-10-17' }).visits).toBe(1)
  })

  it('AC-15302.5: 같은 날 내원번호가 둘이어도 규칙마다 한 건이고, 걸린 내용이 다르면 이어 적는다', () => {
    const same = of(scan([knee('v1', 1, '2026-10-05'), { ...knee('v2', 1, '2026-10-05'), rx: [] }]), 'IJ-08')
    expect(same).toHaveLength(1)
    expect(same[0].row).toEqual({ key: 'IJ-08|900001|2026-10-05', date: '2026-10-05', chart: '900001', name: '가상환자1', detail: 'KK090 + C8020' })
    const block: FakeVisit = { id: 'a1', chart: 2, date: '2026-10-06', text: 'MBB L4,5', rx: [['LA358', 'LA358', '1.5'], ['T1']], dx: 'M5456' }
    const [first, ...rest] = of(scan([block, { ...block, id: 'a2', text: 'Rt', rx: [] }]), 'LA-21')
    expect(rest).toEqual([])
    expect(first.row.detail.split(' / ')).toHaveLength(2)
    expect(first.message).toBe(tables.rules.rules.find((rule) => rule.id === 'LA-21')!.message)
  })

  it('AC-15303.1: 병원이 끈 자율점검 규칙도 돌고 병원 설정을 바꾸지 않는다', () => {
    const settings = { ...NO_SETTINGS, off: [...SELF_RULES, ...CASE_RULES] }
    const result = scan([knee('v1', 1, '2026-10-05')], options(settings))
    expect(of(result, 'IJ-08')).toMatchObject([{ kind: 'self', grade: '확인필요' }])
    expect(result.ran).toEqual(expect.arrayContaining([...SELF_RULES, ...CASE_RULES]))
    expect(settings.off).toEqual([...SELF_RULES, ...CASE_RULES])
  })

  it('AC-15303.2: 그 밖의 규칙은 병원이 켠 확인필요 줄만 남는다', () => {
    const grade = { 'XR-03': '확인필요' as const }
    expect(of(scan([hand], options({ grade })), 'XR-03')).toMatchObject([{ kind: 'rule' }])
    expect(of(scan([hand], options({ grade: { 'XR-03': '알림' } })), 'XR-03')).toEqual([])
    const off = scan([hand], options({ grade, off: ['XR-03'] }))
    expect(of(off, 'XR-03')).toEqual([])
    expect(off.ran).not.toContain('XR-03')
    expect(off.ran).not.toContain('XR-07') // 처음부터 꺼진 규칙
  })

  it('AC-15303.2: 사례 규칙은 병원이 껐거나 등급이 낮으면 사례 줄, 켠 확인필요면 그 밖의 규칙 줄이다', () => {
    const grade = { 'LA-13': '확인필요' as const }
    expect(of(scan([carm], options({ grade })), 'LA-13')).toMatchObject([{ kind: 'rule', grade: '확인필요' }])
    expect(of(scan([carm], options({ grade, off: ['LA-13'] })), 'LA-13')).toMatchObject([{ kind: 'case' }])
    expect(of(scan([carm]), 'LA-13')).toMatchObject([{ kind: 'case', grade: '알림' }])
    expect(of(scan([both]), 'CL-17')).toMatchObject([{ kind: 'case', grade: '참고' }])
  })

  it('AC-15303.2: 고시로 바뀐 판을 진료일에 맞춰 따른다', () => {
    const base = tables.rules.rules.find((rule) => rule.id === 'IJ-08')!
    const update: RuleUpdate = { changeId: 'x1', ruleId: 'IJ-08', from: '2026-10-10', baseVersion: tables.rules.version, rule: { ...base, title: '바뀐 제목', message: '바뀐 고치는 법', effective_from: '2026-10-10' } }
    const hits = of(scan([knee('v1', 1, '2026-10-05'), knee('v2', 1, '2026-10-12')], options({}, [update])), 'IJ-08')
    expect(hits.map((hit) => [hit.row.date, hit.title, hit.message])).toEqual([['2026-10-12', '바뀐 제목', '바뀐 고치는 법'], ['2026-10-05', base.title, base.message]])
  })

  it('AC-15302.3: 모양이 틀린 달은 번호만 들고 던진다', () => {
    const raw = fakeMonth([knee('v1', 1, '2026-10-05')])
    expect(() => scanMonth({ ...raw, counts: { ...raw.counts, s47: 99 } }, OCT, tables, options())).toThrow('E-CLAIM-PARTIAL')
  })
})
