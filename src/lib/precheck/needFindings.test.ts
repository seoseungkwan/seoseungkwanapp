import { beforeAll, describe, expect, it } from 'vitest'
import type { CatalogCode, CheckView, ClaimMonth, DxLine, DxLink, RuleSettings, Tables, Visit } from '@/types/precheck'
import { checkMonth } from '@/workers/precheck/jobs'
import { loadTables } from '@/workers/precheck/tables'
import { samNeeds } from './sam/needs'

// 비트 진료에 처방별 상병 표 대기(specs/claim-need-dx). 점검(checkMonth) 결과에서 '상병:' 줄만 본다. 자료는 모두 지어낸 값이다

const DATE = '2026-10-12'
const NONE: RuleSettings = { off: [], on: [], grade: {} }
let tables: Tables
let catalog: CatalogCode[]
let eperisone: string
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error(loaded.code)
  tables = loaded.value
  const edi = (name: RegExp) => Object.entries(tables.drugInfo.map).find(([code, info]) => /^\d{9}$/.test(code) && name.test(info[2]))![0]
  eperisone = edi(/^eperisone hydrochloride/i)
  const drug = (code: string, standardCode: string): CatalogCode => ({ code, name: `가상약 ${code}`, kind: 'drug', active: true, standardCode })
  catalog = [drug('C1', eperisone), drug('A1', edi(/^aceclofenac/i)), drug('R1', edi(/^pantoprazole/i)), drug('PP100', edi(/^pantoprazole/i))]
})

/** dx: 첫 코드가 주상병, 나머지 부상병. 앞에 '-'를 붙이면 배제상병. unpaid = 비급여 줄 */
type Seed = { key: string; rx: string[]; dx: string[]; unpaid?: boolean }
function month(seeds: Seed[], hasDx = true): ClaimMonth {
  const rxByDay: ClaimMonth['rxByDay'] = new Map()
  const rxDayOrder: ClaimMonth['rxDayOrder'] = []
  const visits = seeds.map((seed, i): Visit => {
    const rx = seed.rx.map((code) => ({ code, name: `가상처방 ${code}`, qty: 1, benefit: !seed.unpaid, pay: seed.unpaid ? '비급여' : '급여' }))
    rxByDay.set(seed.key, new Map([[DATE, rx]]))
    rxDayOrder.push(rx)
    const dx = seed.dx.map((code, n): DxLine => ({ c: code.replace('-', ''), n: '', m: code.startsWith('-') ? 'x' : n === 0, s: '', d: '', t: '' }))
    return { key: seed.key, chart: seed.key, date: DATE, month: '2026-10', name: `가상환자${i}`, lines: [], hints: [], rx, dx, memosInBit: [] }
  })
  return {
    period: { from: '2026-10-01', to: '2026-10-31' },
    visits,
    history: new Map(),
    historyRange: { from: '2025-10-01', to: '2026-10-31' },
    rxByDay,
    rxDayOrder,
    dxTrend: { from: '2025-11-01', to: '2026-11-01', visits: 0, codes: new Map(), suggestions: [] },
    catalog: { codes: catalog, la: [] },
    hasDx,
  }
}
const check = (seeds: Seed[], { settings = NONE, links = [], hasDx = true }: { settings?: RuleSettings; links?: DxLink[]; hasDx?: boolean } = {}) =>
  checkMonth(month(seeds, hasDx), tables, settings, { phrases: null }, links)
const found = (view: CheckView, key: string) => view.visits.find((visit) => visit.key === key)!.findings.filter((finding) => finding.ruleId.startsWith('상병:'))
const brief = (view: CheckView, key: string) => found(view, key).map((finding) => `${finding.ruleId}/${finding.grade}`)

describe('청구메모 점검의 처방별 상병', { timeout: 30_000 }, () => {
  it('AC-15101.1: 약은 보험코드(없으면 비트 코드) 성분의 상병이 주 · 부상병에 하나도 없을 때만 알림 한 줄이다', () => {
    const view = check([
      { key: 'miss', rx: ['C1'], dx: ['K219'] },
      { key: 'sub', rx: ['C1'], dx: ['K219', 'M5456'] },
      { key: 'own', rx: [eperisone], dx: ['K219'] },
    ])
    expect(brief(view, 'miss')).toEqual(['상병:eperisone/알림'])
    expect(brief(view, 'sub')).toEqual([])
    expect(brief(view, 'own')).toEqual(['상병:eperisone/알림'])
  })

  it('AC-15101.2: 부위 · 갈래 · 검사는 SAM점검과 같은 등급이고 같은 표 줄의 처방은 한 줄이다', () => {
    const view = check([
      { key: 'knee', rx: ['G7201', 'G7202'], dx: ['M545'] },
      { key: 'unknown', rx: ['G7201'], dx: ['M199'] },
      { key: 'uric', rx: ['D2310'], dx: ['M545'] },
      { key: 'pt', rx: ['MM010'], dx: ['K219'] },
    ])
    expect(brief(view, 'knee')).toEqual(['상병:xr-knee/알림'])
    expect(found(view, 'knee')[0].detail).toContain('G7201·G7202')
    expect(brief(view, 'unknown')).toEqual(['상병:xr-knee/참고'])
    expect(brief(view, 'uric')).toEqual(['상병:lab-uric/참고'])
    expect(brief(view, 'pt')).toEqual(['상병:pt/알림'])
  })

  it('AC-15101.3: 비급여 · 상병 없음 · 배제뿐 · 표에 없는 처방은 보지 않고, 배제로만 있는 상병은 코드를 알린다', () => {
    const view = check([
      { key: 'paid', rx: ['C1'], dx: ['K219'] },
      { key: 'unpaid', rx: ['C1'], dx: ['K219'], unpaid: true },
      { key: 'nodx', rx: ['C1'], dx: [] },
      { key: 'excluded', rx: ['C1'], dx: ['-K219'] },
      { key: 'unlisted', rx: ['ZZ999'], dx: ['K219'] },
      { key: 'ruledout', rx: ['C1'], dx: ['K219', '-M5456'] },
    ])
    expect(brief(view, 'paid')).toHaveLength(1)
    for (const key of ['unpaid', 'nodx', 'excluded', 'unlisted']) expect(brief(view, key)).toEqual([])
    expect(found(view, 'ruledout')[0].detail).toContain('M5456')
    expect(found(view, 'ruledout')[0].detail).toContain('배제된 상병으로만')
    expect(brief(check([{ key: 'paid', rx: ['C1'], dx: ['K219'] }], { hasDx: false }), 'paid')).toEqual([])
  })

  it('AC-15101.4: 급여기준 상병 규칙에 걸린 처방은 또 알리지 않고, 그 규칙을 끄면 표가 알린다', () => {
    // 비트 코드는 걸린 글에서 못 찾는 모양도 있다('R1'). 규칙 대상인 줄은 코드 모양과 상관없이 뺀다
    const seeds = [{ key: 'gi', rx: ['A1', 'R1', 'PP100'], dx: ['M170'] }]
    const view = check(seeds)
    expect(view.visits[0].findings.map((finding) => finding.ruleId)).toContain('DR-14')
    expect(brief(view, 'gi')).toEqual([])
    expect(brief(check(seeds, { settings: { off: ['DR-14'], on: [], grade: {} } }), 'gi')).toEqual(['상병:pantoprazole/알림'])
  })

  it('AC-15101.4: 같은 번호 규칙이 여러 판이면(고시 바꿈) 진료일에 맞는 판의 대상만 뺀다', () => {
    const versions = (next: object): Tables => ({
      ...tables,
      rules: {
        ...tables.rules,
        rules: tables.rules.rules.flatMap((rule) => (rule.id !== 'DR-14' ? [rule] : [{ ...rule, effective_to: DATE }, { ...rule, effective_from: '2026-10-13', params: { ...rule.params, target: next } }])),
      },
    })
    const seeds = [{ key: 'gi', rx: ['A1', 'R1', 'C1'], dx: ['M170'] }]
    // 뒤 판이 대상을 넓혀도 옛 판이 안 본 에페리손은 알리고, 좁혀도 옛 판이 본 위장약은 또 알리지 않는다
    for (const next of [{ drug_classes: ['gi_protectant'], codes: ['C1'] }, { codes: ['ZZZ'] }]) {
      const view = checkMonth(month(seeds), versions(next), NONE, { phrases: null })
      expect(view.visits[0].findings.map((finding) => finding.ruleId)).toContain('DR-14')
      expect(brief(view, 'gi')).toEqual(['상병:eperisone/알림'])
    }
  })

  it("AC-15101.5: 연결표의 '직접 추가' 줄에 맞으면 알리지 않고, 연결표 · 기록 줄로는 없애지 않는다", () => {
    const seeds = [
      { key: 'main', rx: ['C1'], dx: ['K219'] },
      { key: 'excluded', rx: ['C1'], dx: ['J00', '-K219'] },
    ]
    const link = (src: 's' | 't' | 'r', ex: 0 | 1 = 0): DxLink[] => [['C1', 'K21', '가상 상병', ex, src]]
    const added = check(seeds, { links: link('s') })
    expect(brief(added, 'main')).toEqual([])
    expect(brief(added, 'excluded')).toHaveLength(1)
    expect(brief(check(seeds, { links: link('s', 1) }), 'excluded')).toEqual([])
    for (const src of ['t', 'r'] as const) expect(brief(check(seeds, { links: link(src) }), 'main')).toHaveLength(1)
    // 모양이 틀린 연결표로도 점검은 던지지 않는다(E-SETTINGS-FAILED는 claimView가 낸다)
    expect(brief(check(seeds, { links: [['C1'] as unknown as DxLink] }), 'main')).toHaveLength(1)
  })

  it('AC-15102.1: 제목 · 글 · 세부 · 근거가 지금 경고 모양에 담긴다', () => {
    const view = check([
      { key: 'drug', rx: ['C1'], dx: ['K219'] },
      { key: 'site', rx: ['G7201'], dx: ['M545'] },
    ])
    const [drug] = found(view, 'drug')
    const group = view.groups.find((item) => item.ruleId === drug.ruleId)!
    expect(group.title).toMatch(/ — (쓰임|급여기준)에 맞는 상병이 없음$/)
    expect(drug.message).toContain('주상병 · 부상병 어디에도 없어요')
    expect(drug.message).toMatch(/ 환자에게 실제로 있는 상병일 때만 넣으세요\.$/)
    expect(drug.detail).toContain('처방 C1')
    expect(drug.detail).toContain('지금 상병 K219')
    expect(drug.detail).toMatch(/있어야 할 상병 [A-Z]\d+ \S/)
    const [site] = found(view, 'site')
    expect(view.groups.find((item) => item.ruleId === site.ruleId)!.title).toBe('무릎(슬관절 · 슬개골) 엑스레이에 맞는 상병이 없음')
    expect(site.detail).toContain('M17')
    expect(site.basis.map((basis) => basis.number)).toContain('심평원 목록 아님')
    for (const finding of [drug, site]) for (const basis of finding.basis) expect(basis.number).not.toBe('')
  })

  it('AC-15102.2: 표 줄마다 한 묶음이고 번호가 겹치지 않으며 등급은 가장 높은 것이다', () => {
    const view = check([
      { key: 'unknown', rx: ['G7201'], dx: ['M199'] },
      { key: 'knee', rx: ['G7201'], dx: ['M545'] },
    ])
    const groups = view.groups.filter((group) => group.ruleId.startsWith('상병:'))
    expect(groups).toEqual([expect.objectContaining({ ruleId: '상병:xr-knee', domain: '처방별 상병', grade: '알림', visitKeys: ['unknown', 'knee'] })])
    const all = view.visits.flatMap((visit) => visit.findings)
    for (const [key, grade] of [['mid', '알림'], ['lo', '참고']] as const) expect(view.totals[key]).toBe(all.filter((finding) => finding.grade === grade).length)
    const ids = samNeeds(tables)
      .all.filter((need) => !need.id.startsWith('rule:'))
      .map((need) => need.id.slice(need.id.indexOf(':') + 1))
    expect(ids.length).toBeGreaterThan(300)
    expect(new Set(ids).size).toBe(ids.length)
  })
})
