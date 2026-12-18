import { beforeAll, describe, expect, it } from 'vitest'
import type { CatalogCode, CheckSettings, CheckView, ClaimMonth, ClaimView, DxLine, RuleSettings, Tables, TrendDiagnosis, Visit } from '@/types/precheck'
import type { SamPair } from '@/types/sam'
import { checkMonth, claimView, readCheckSettings } from '@/workers/precheck/jobs'
import { loadTables } from '@/workers/precheck/tables'
import { addDx, dropRule, findRx, ownRules, ownVisit, putRule, readOwnRule, readPairs, restoreRules, ruleFor, rxNameFor } from './ownDx'
import { settingsChanged, type SettingsBundle } from './settingsChanged'

// 처방별 필요 상병(specs/claim-own-dx). 자료는 모두 지어낸 값이다

const DATE = '2026-10-12'
const PERIOD = { from: '2026-10-01', to: '2026-10-31' }
const NONE: RuleSettings = { off: [], on: [], grade: {} }
let tables: Tables
let catalog: CatalogCode[]
let eperisone: string
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error(loaded.code)
  tables = loaded.value
  eperisone = Object.entries(tables.drugInfo.map).find(([code, info]) => /^\d{9}$/.test(code) && /^eperisone hydrochloride/i.test(info[2]))![0]
  catalog = [{ code: 'C1', name: '가상약 C1', kind: 'drug', active: true, standardCode: eperisone }]
})

/** dx: 첫 코드가 주상병, 나머지 부상병. 앞에 '-'를 붙이면 배제상병 */
type Seed = { key: string; rx: string[]; dx: string[] }
function month(seeds: Seed[]): ClaimMonth {
  const rxByDay: ClaimMonth['rxByDay'] = new Map()
  const rxDayOrder: ClaimMonth['rxDayOrder'] = []
  const visits = seeds.map((seed, i): Visit => {
    const rx = seed.rx.map((code) => ({ code, name: `가상처방 ${code}`, qty: 1, benefit: true, pay: '급여' }))
    rxByDay.set(seed.key, new Map([[DATE, rx]]))
    rxDayOrder.push(rx)
    const dx = seed.dx.map((code, n): DxLine => ({ c: code.replace('-', ''), n: '', m: code.startsWith('-') ? 'x' : n === 0, s: '', d: '', t: '' }))
    return { key: seed.key, chart: seed.key, date: DATE, month: '2026-10', name: `가상환자${i}`, lines: [], hints: [], rx, dx, memosInBit: [] }
  })
  return {
    period: PERIOD,
    visits,
    history: new Map(),
    historyRange: { from: '2025-10-01', to: '2026-10-31' },
    rxByDay,
    rxDayOrder,
    dxTrend: { from: '2025-11-01', to: '2026-11-01', visits: 0, codes: new Map(), suggestions: [] },
    catalog: { codes: catalog, la: [] },
    hasDx: true,
  }
}
const need = (code: string, dx: string[], grade?: SamPair['grade']): SamPair => ({ code, dx, mode: 'need', ...(grade ? { grade } : {}) })
const check = (seeds: Seed[], pairs: SamPair[] = []) => checkMonth(month(seeds), tables, NONE, { phrases: null }, [], pairs)
const settings = (pairs: SamPair[]): CheckSettings => ({ rules: { schema: 1, off: [], on: [], grade: [] }, phrases: null, dxLinks: [], pairs })
function view(seeds: Seed[], pairs: SamPair[] = []): ClaimView {
  const answer = claimView(month(seeds), tables, settings(pairs), new Map(), PERIOD)
  if (!answer.ok) throw new Error(answer.code)
  return answer.value
}
/** 상병이 없다는 경고만(표 점검 · 처방별 필요 상병 · 필수 상병 규칙). 차트 기록 규칙 등은 이 기능과 상관없다 */
const isDx = (ruleId: string) => ruleId.startsWith('상병:') || ruleId.startsWith('직접:') || tables.rules.rules.some((rule) => rule.id === ruleId && rule.type === 'required_dx')
const ids = (result: CheckView | ClaimView, key: string) =>
  result.visits
    .find((visit) => visit.key === key)!
    .findings.filter((finding) => isDx(finding.ruleId))
    .map((finding) => `${finding.ruleId}/${finding.grade}`)
/** 합계가 보이는 경고와 맞는가 */
function totalsMatch(result: CheckView | ClaimView) {
  const all = result.visits.flatMap((visit) => visit.findings)
  for (const [key, grade] of [['hi', '확인필요'], ['mid', '알림'], ['lo', '참고']] as const) expect(result.totals[key]).toBe(all.filter((finding) => finding.grade === grade).length)
  expect(result.totals.patients).toBe(result.visits.filter((visit) => visit.findings.some((finding) => finding.grade === '확인필요')).length)
}
const findingOf = (result: CheckView | ClaimView, key: string, ruleId: string) => result.visits.find((visit) => visit.key === key)!.findings.find((finding) => finding.ruleId === ruleId)

describe('처방별 필요 상병 규칙 읽기 · 저장 모양', () => {
  it('AC-15201.1: 등급은 짝에 함께 남고, 칸이 없거나 틀린 등급은 확인 필요다', () => {
    const pairs = readPairs([
      { code: 'MM410', dx: ['M751'], mode: 'need', grade: '알림' },
      { code: 'KK090', dx: ['M17'], mode: 'need' },
      { code: 'HA280', dx: ['M75'], mode: 'need', grade: '높음' },
      { code: 'G7201', dx: ['M17'], mode: 'ok', grade: '추천' },
      { code: 'G7202', dx: ['M17'], mode: 'ok', plus: true },
      { code: 'G7203', dx: ['M17'], mode: 'need', plus: true },
      { code: 'bad code', dx: ['M17'], mode: 'need' },
      { code: 'D2310', dx: ['m10', 7], mode: 'need' },
      'MM410',
    ])
    expect(pairs).toEqual([
      { code: 'MM410', dx: ['M751'], mode: 'need', grade: '알림' },
      { code: 'KK090', dx: ['M17'], mode: 'need' },
      { code: 'HA280', dx: ['M75'], mode: 'need' },
      { code: 'G7201', dx: ['M17'], mode: 'ok', grade: '추천' },
      { code: 'G7202', dx: ['M17'], mode: 'ok', plus: true },
      { code: 'G7203', dx: ['M17'], mode: 'need' },
    ])
    // plus가 있는 ok 짝은 기본 기준에 더한 규칙(claim-easy AC-15303.2, 등급 없음), 없는 ok 짝은 SAM점검만 본다
    expect(ownRules(pairs)).toEqual([
      { code: 'MM410', dx: ['M751'], grade: '알림' },
      { code: 'KK090', dx: ['M17'], grade: '확인필요' },
      { code: 'HA280', dx: ['M75'], grade: '확인필요' },
      { code: 'G7202', dx: ['M17'], grade: null },
      { code: 'G7203', dx: ['M17'], grade: '확인필요' },
    ])
    expect(readPairs('MM410')).toEqual([])
  })

  it('AC-15201.2: 적은 글은 대문자 · 점 없는 코드로 읽고, 틀린 칸의 이름을 돌려준다', () => {
    expect(readOwnRule(' mm410 ', 'm75.1, M17·s83.5  M17', '참고')).toEqual({ code: 'MM410', dx: ['M751', 'M17', 'S835'], grade: '참고' })
    expect(readOwnRule('가상처방!1', 'M', '추천')).toEqual({ code: '가상처방!1', dx: ['M'], grade: '추천' })
    expect(readOwnRule('', 'M17', '알림')).toBe('code')
    expect(readOwnRule('MM410', '', '알림')).toBe('dx')
    expect(readOwnRule('MM410', '17M', '알림')).toBe('dx')
  })

  it('AC-15202.4: 같은 처방 코드 짝은 상병을 합치고 가장 높은 등급이다', () => {
    expect(ownRules([need('MM410', ['M751'], '참고'), need('MM410', ['M750', 'M751'], '알림'), need('MM410', ['M752'], '추천')])).toEqual([{ code: 'MM410', dx: ['M751', 'M750', 'M752'], grade: '알림' }])
  })

  it('AC-15203.1: 고치기는 그 처방의 need 짝을 한 줄로 바꾸고 자리 · ok 짝을 지키며, 지우기는 그 처방의 need 짝만 뺀다', () => {
    const pairs: SamPair[] = [need('A1', ['K21']), { code: 'MM410', dx: ['M75'], mode: 'ok' }, need('MM410', ['M751']), need('B1', ['M17']), need('MM410', ['M750'])]
    expect(putRule(pairs, { code: 'MM410', dx: ['M752'], grade: '참고' })).toEqual([need('A1', ['K21']), { code: 'MM410', dx: ['M75'], mode: 'ok' }, need('MM410', ['M752'], '참고'), need('B1', ['M17'])])
    expect(putRule(pairs, { code: 'B2', dx: ['M17'], grade: '알림' }, 'B1')).toEqual([need('A1', ['K21']), { code: 'MM410', dx: ['M75'], mode: 'ok' }, need('MM410', ['M751']), need('B2', ['M17'], '알림'), need('MM410', ['M750'])])
    expect(putRule([], { code: 'C1', dx: ['K21'], grade: '확인필요' })).toEqual([need('C1', ['K21'], '확인필요')])
    expect(dropRule(pairs, 'MM410')).toEqual([need('A1', ['K21']), { code: 'MM410', dx: ['M75'], mode: 'ok' }, need('B1', ['M17'])])
  })
})

describe('처방별 필요 상병으로 점검', { timeout: 30_000 }, () => {
  it('AC-15202.1·AC-15202.6: 규칙이 있는 처방은 정한 상병(앞자리가 같으면 됨)이 있으면 필수 상병 규칙 · 표 점검 경고가 뜨지 않고, 묶음 · 합계에서도 빠진다', () => {
    const seeds = [
      { key: 'shoulder', rx: ['MM410'], dx: ['M7510'] },
      { key: 'drug', rx: ['C1'], dx: ['K219'] },
    ]
    // 규칙이 없으면 지금처럼 걸린다(AC-15202.3)
    expect(ids(check(seeds), 'shoulder')).toContain('HD-01/확인필요')
    expect(ids(check(seeds), 'drug')).toContain('상병:eperisone/알림')
    const own = check(seeds, [need('MM410', ['M751'], '알림'), need('C1', ['K2'], '참고')])
    expect(ids(own, 'shoulder')).toEqual([])
    expect(ids(own, 'drug')).toEqual([])
    expect(own.groups.map((group) => group.ruleId)).not.toContain('HD-01')
    expect(check(seeds).groups.map((group) => group.ruleId)).toContain('HD-01')
    totalsMatch(own)
  })

  it('AC-15202.2: 정한 상병이 없으면 고른 등급 한 줄이 기본 규칙 경고 대신 뜨고, 배제상병은 세지 않는다', () => {
    const seeds = [
      { key: 'none', rx: ['MM410'], dx: ['K219'] },
      { key: 'excluded', rx: ['MM410'], dx: ['K219', '-M7510'] },
    ]
    for (const grade of ['확인필요', '알림', '참고'] as const) {
      const own = check(seeds, [need('MM410', ['M751'], grade)])
      expect(ids(own, 'none')).toEqual([`직접:MM410/${grade}`])
      expect(own.groups).toContainEqual(expect.objectContaining({ ruleId: '직접:MM410', title: '가상처방 MM410 필요 상병(우리 의원)', domain: '처방별 상병', grade, visitKeys: ['none', 'excluded'] }))
    }
    const finding = findingOf(check(seeds, [need('MM410', ['M751'], '알림')]), 'excluded', '직접:MM410')!
    expect(finding.message).toBe('우리 의원이 정한 상병(M751) 가운데 하나가 있어야 해요. 환자에게 실제로 있는 상병일 때만 넣으세요.')
    // 이름은 claim-dx-suggest AC-16102.1: 비트 이름이 없으면 약 상병표 이름표
    expect(finding.detail).toBe('처방 MM410 가상처방 MM410 · 지금 상병 K219 식도염을 동반하지 않은 위-식도역류병 · 맞는 상병(M7510)이 배제된 상병으로만 들어 있어요 · 있어야 할 상병 M751 회전근개증후군')
    expect(finding.basis).toEqual([{ doc: '우리 의원 설정', number: '처방별 필요 상병' }])
    expect(finding.dxNeed).toEqual({ codes: ['MM410'], dx: ['M751'], name: '가상처방 MM410' })
    totalsMatch(check(seeds, [need('MM410', ['M751'], '알림')]))
  })

  it("AC-15202.2: 등급 '추천'이면 경고 없이 '추천 상병 확인' 칸의 '상병 없음' 줄이고, 상병이 있으면 고시 상병 확인 줄도 뺀다", () => {
    const seeds = [
      { key: 'none', rx: ['MM410'], dx: ['K219'] },
      { key: 'ok', rx: ['MM410'], dx: ['M7510'] },
    ]
    const before = view(seeds)
    expect(before.visits[1].dx.issues.map((issue) => issue.code)).toEqual(['MM410'])
    const after = view(seeds, [need('MM410', ['M751'], '추천')])
    const [none, ok] = after.visits
    expect(ids(after, 'none')).toEqual([])
    expect(none.dx.issues).toEqual([expect.objectContaining({ code: 'MM410', own: true, rec: [expect.objectContaining({ dx: 'M751', src: ['staff'] })] })])
    expect(none.dx.needsCheck).toBe(true)
    expect(ids(after, 'ok')).toEqual([])
    expect(ok.dx.issues).toEqual([])
    expect(ok.dx.needsCheck).toBe(false)
    totalsMatch(after)
    expect(after.groups.map((group) => group.ruleId)).not.toContain('HD-01')
  })

  it('AC-15202.3: 규칙이 없는 처방은 지금 규칙대로이고, 상병 자료가 없는 달은 보지 않는다', () => {
    const seeds = [{ key: 'both', rx: ['MM410', 'C1'], dx: ['K719'] }]
    const own = check(seeds, [need('MM410', ['K71'])])
    expect(ids(own, 'both')).toEqual(['상병:eperisone/알림'])
    const noDx = checkMonth({ ...month(seeds), hasDx: false }, tables, NONE, { phrases: null }, [], [need('MM410', ['M751'])])
    expect(ids(noDx, 'both')).toEqual([])
  })

  it('AC-15202.4: 다섯 자리 규칙은 산정코드가 붙은 처방에도 맞고, 같은 코드가 먼저다', () => {
    const rules = ownRules([need('MM410', ['M75']), need('MM41000', ['M17'])])
    expect(ruleFor(rules, { code: 'MM41000', edi: 'MM41000' })?.dx).toEqual(['M17'])
    expect(ruleFor(rules, { code: 'MM41010', edi: 'MM41010' })?.dx).toEqual(['M75'])
    expect(ruleFor(rules, { code: 'X1', edi: 'MM410' })?.dx).toEqual(['M75'])
    expect(ruleFor(rules, { code: 'MM42000', edi: 'MM42000' })).toBeUndefined()
    const line = (code: string, benefit = true) => ({ code, edi: code, name: '', benefit })
    const result = ownVisit('v', [line('MM41010'), line('MM410', false)], [{ code: 'K219', pos: '주' }], rules)
    expect([...result.covered]).toEqual(['MM41010'])
    expect(result.findings.map(({ finding }) => finding.ruleId)).toEqual(['직접:MM410'])
  })

  it('AC-15202.5: 상병이 없다는 규칙이 아닌 경고(부위 대조 등)는 그대로다', () => {
    // HA280(관절조영)의 부위 대조(AG-05)는 상병 부위를 본다. 필수 상병 규칙이 아니라 처방별 필요 상병으로 빼지 않는다
    const seeds = [{ key: 'ag', rx: ['HA280'], dx: ['M545'] }]
    const before = ids(check(seeds), 'ag').filter((id) => !id.startsWith('상병:'))
    const after = ids(check(seeds, [need('HA280', ['M54'])]), 'ag')
    expect(after).toEqual(before)
  })

  it('AC-15204.1: 상병이 없어 걸린 줄은 걸린 처방 코드와 있어야 할 상병을 싣는다', () => {
    const seeds = [
      { key: 'shoulder', rx: ['MM410'], dx: ['K219'] },
      { key: 'drug', rx: ['C1'], dx: ['K219'] },
    ]
    const result = check(seeds)
    expect(findingOf(result, 'shoulder', 'HD-01')!.dxNeed).toEqual({ codes: ['MM410'], dx: ['M750'], name: '가상처방 MM410' })
    const drug = findingOf(result, 'drug', '상병:eperisone')!
    expect(drug.dxNeed!.codes).toEqual([eperisone])
    expect(drug.dxNeed!.dx.length).toBeGreaterThan(0)
    expect(drug.dxNeed!.name).toBe('가상처방 C1')
  })

  it('AC-15204.1: 한 규칙에 걸린 처방 가운데 처방별 필요 상병이 있는 것은 빼고 싣는다([필요 상병 추가]의 처음 처방이 아직 규칙 없는 처방이다)', () => {
    const seeds = [{ key: 'nerve', rx: ['LA340', 'LA341'], dx: ['K219'] }]
    expect(findingOf(check(seeds), 'nerve', 'LA-26')!.dxNeed!.codes).toEqual(['LA340', 'LA341'])
    const partly = check(seeds, [need('LA340', ['K21'])])
    expect(findingOf(partly, 'nerve', 'LA-26')!.dxNeed!.codes).toEqual(['LA341'])
    expect(ids(partly, 'nerve')).not.toContain('직접:LA340')
    expect(findingOf(check(seeds, [need('LA340', ['K21']), need('LA341', ['K21'])]), 'nerve', 'LA-26')).toBeUndefined()
  })
})

describe('넣을 상병 추천 · 경고 글 이름(claim-dx-suggest)', { timeout: 30_000 }, () => {
  const d = (c: string, nm: string, m: number, s = 0, x = 0): TrendDiagnosis => ({ c, nm, m, s, x, l: null })
  /** 비트 상병 이름과 우리 의원 기록(12개월 상병 추세)을 더한 달 */
  function named(seeds: Seed[], names: Record<string, string>, codes: Record<string, TrendDiagnosis[]>): ClaimMonth {
    const base = month(seeds)
    for (const visit of base.visits) visit.dx = visit.dx.map((line) => ({ ...line, n: names[line.c] ?? '' }))
    return { ...base, dxTrend: { ...base.dxTrend, codes: new Map(Object.entries(codes).map(([code, list]) => [code, { n: 100, d: list }])) } }
  }
  const run = (value: ClaimMonth, pairs: SamPair[] = []) => checkMonth(value, tables, NONE, { phrases: null }, [], pairs)

  it('AC-16101.1 · AC-16102.1: 처방별 필요 상병 경고에 넣을 상병과 이름 붙은 세부 줄이 실린다', () => {
    const value = named([{ key: 'gi', rx: ['C1'], dx: ['J00', 'M545'] }], { J00: '급성 비인두염' }, { C1: [d('K219', '기록 역류', 10, 20), d('M545', '요통', 50)] })
    const finding = findingOf(run(value, [need('C1', ['K21', 'K30'])]), 'gi', '직접:C1')!
    expect(finding.dxPicks).toEqual([
      { code: 'K219', name: '기록 역류', n: 30 },
      { code: 'K30', name: '기능성 소화불량', n: 0 },
    ])
    expect(finding.detail).toBe('처방 C1 가상처방 C1 · 지금 상병 J00 급성 비인두염, M545 요통 · 있어야 할 상병 K21 위-식도역류병, K30 기능성 소화불량')
  })

  it('AC-16101.1: 약 상병표 · 필수 상병 규칙 경고에도 넣을 상병이 실린다', () => {
    const value = named(
      [
        { key: 'drug', rx: ['C1'], dx: ['K219'] },
        { key: 'shoulder', rx: ['MM410'], dx: ['K219'] },
      ],
      {},
      { C1: [d('M545', '요통', 5), d('M542', '', 0, 2), d('K219', '역류', 99)], MM410: [d('M7500', '오십견 세부', 7)] },
    )
    const result = run(value)
    const drug = findingOf(result, 'drug', '상병:eperisone')!
    expect(drug.dxPicks!.map((row) => row.code)).toEqual(['M545', 'M542', 'M531', 'M75', 'M544', 'M791', 'S335', 'S134'])
    expect(drug.dxPicks![0]).toEqual({ code: 'M545', name: '요통', n: 5 })
    expect(drug.dxPicks![1].n).toBe(2)
    expect(drug.dxPicks!.slice(2).every((row) => row.n === 0 && row.name !== '')).toBe(true)
    expect(drug.detail).toMatch(/^처방 C1 가상처방 C1 · 지금 상병 K219 \S/)
    expect(findingOf(result, 'shoulder', 'HD-01')!.dxPicks).toEqual([{ code: 'M7500', name: '오십견 세부', n: 7 }])
  })

  it('AC-16102.1: 이름 함수 없이 부른 계산은 지금 글 그대로이고 넣을 상병을 싣지 않는다', () => {
    const { findings } = ownVisit('v', [{ code: 'MM410', edi: 'MM410', name: '가상처방', benefit: true }], [{ code: 'K219', pos: '주' }], [{ code: 'MM410', dx: ['M751'], grade: '알림' }])
    expect(findings[0].finding.detail).toBe('처방 MM410 · 지금 상병 K219 · 있어야 할 상병 M751')
    expect(findings[0].finding.dxPicks).toBeUndefined()
  })
})

describe('처방별 필요 상병 설정 묶음', () => {
  it('AC-15203.3: 설정 묶음에 처방별 필요 상병이 실리고, 바뀌면 설정 바뀜이다(ok 짝만 바뀌면 아니다)', () => {
    const base: SettingsBundle = { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: null, dxLinks: [], templates: [] }
    expect(settingsChanged(base, { ...base, pairs: [] })).toBe(false)
    expect(settingsChanged(base, { ...base, pairs: [need('MM410', ['M751'])] })).toBe(true)
    expect(settingsChanged({ ...base, pairs: [need('MM410', ['M751'])] }, { ...base, pairs: [need('MM410', ['M751'], '알림')] })).toBe(true)
    expect(settingsChanged(base, { ...base, pairs: [{ code: 'MM410', dx: ['M751'], mode: 'ok' }] })).toBe(false)
    expect(readCheckSettings({ ...settings([]), pairs: 'MM410' })).toBeNull()
    expect(readCheckSettings(settings([need('MM410', ['M751'])]))).not.toBeNull()
    expect(readCheckSettings({ ...settings([]), pairs: undefined })).not.toBeNull()
  })
})

describe('claim-easy 한 번 눌러 넣기 · 이름', () => {
  const ok: SamPair = { code: 'KK090', dx: ['M17'], mode: 'ok' }
  const plus = (code: string, dx: string[]): SamPair => ({ code, dx, mode: 'ok', plus: true })

  it('AC-15303.2: 규칙이 없는 처방은 기본 기준에 더하는 규칙을, 있는 처방은 그 규칙에 더한다. SAM점검에서 넣은 ok 짝은 건드리지 않는다', () => {
    const pairs = [ok, need('KK061', ['M77'], '알림')]
    const once = addDx(pairs, ['KK090', 'KK061'], 'M750')
    expect(once).toEqual([ok, need('KK061', ['M77', 'M750'], '알림'), plus('KK090', ['M750'])])
    expect(addDx(once, ['KK090'], 'S46')).toEqual([ok, need('KK061', ['M77', 'M750'], '알림'), plus('KK090', ['M750', 'S46'])])
    expect(addDx(pairs, ['KK061'], 'M77')).toEqual([ok, need('KK061', ['M77'], '알림')])
    expect(ownRules(once)).toEqual([{ code: 'KK061', dx: ['M77', 'M750'], grade: '알림' }, { code: 'KK090', dx: ['M750'], grade: null }])
  })

  it('AC-15303.3: 되돌리면 그 처방의 규칙만 누르기 전으로 돌아가고, 그사이 바뀐 다른 처방과 ok 짝은 그대로다', () => {
    const before = [ok, need('KK061', ['M77'], '알림'), need('KK061', ['M72'])]
    const after = [...addDx(before, ['KK090', 'KK061'], 'M750'), need('MM085', ['M54'])]
    expect(restoreRules(after, ['KK090', 'KK061'], before)).toEqual([...before, need('MM085', ['M54'])])
  })

  it('AC-15303.2: 더한 규칙을 그 상병만 보는 규칙으로 바꾸면 한 줄만 남고, 지우면 SAM점검의 ok 짝만 남는다', () => {
    const pairs = [ok, plus('KK090', ['M750'])]
    expect(putRule(pairs, { code: 'KK090', dx: ['M17'], grade: '알림' })).toEqual([ok, need('KK090', ['M17'], '알림')])
    expect(putRule([need('KK090', ['M17'], '알림')], { code: 'KK090', dx: ['M17'], grade: null })).toEqual([plus('KK090', ['M17'])])
    expect(dropRule(pairs, 'KK090')).toEqual([ok])
    expect(ownRules([plus('KK090', ['M750']), need('KK090', ['M17'], '알림')])).toEqual([{ code: 'KK090', dx: ['M750', 'M17'], grade: '알림' }])
  })

  // 진짜 상병 표의 처방: 화면에 보이는 상병보다 통과 기준이 넓다(약 성분 · 물리치료 · 부위 엑스레이 · 필수 상병 규칙)
  it.each([
    ['C1', 'K219', ['M626', 'M791', 'M4786', 'M545', 'G544', 'M750', 'R522', 'K719']],
    ['MM010', 'K219', ['R522', 'Z988', 'B022', 'M545', 'S335', 'K719']],
    ['G7201', 'M545', ['M2556', 'S724', 'S820', 'M170', 'K719', 'M4786']],
    ['MM410', 'M545', ['M750', 'M7510', 'M751', 'S460', 'K719']],
    // 같은 처방도 기본 경고의 등급 · 번호가 진료마다 다르다(도수치료 · 신경차단술)
    ['KR006', 'S460', ['K219', 'S335', 'M545']],
    ['KR006', 'K219', ['S460', 'S335', 'M545']],
    ['G7201', 'M545', ['M659', 'M170']],
    ['LA340', 'K219', ['K297', 'M545', 'M501', 'R51']],
  ])('AC-15303.4: %s에 %s를 눌러 넣어도 다른 환자의 경고는 번호 · 등급까지 그대로다', (rx, dx, others) => {
    const seeds = [{ key: 'me', rx: [rx], dx: [dx] }, ...others.map((code) => ({ key: code, rx: [rx], dx: [code] }))]
    const before = check(seeds)
    const mine = before.visits.find(({ key }) => key === 'me')!.findings.filter((finding) => finding.dxNeed)
    expect(mine.length).toBeGreaterThan(0)
    const after = check(seeds, addDx([], mine[0].dxNeed!.codes, dx))
    for (const { ruleId } of mine) expect(ids(after, 'me').filter((id) => id.startsWith(`${ruleId}/`))).toEqual([])
    for (const code of others) expect(ids(after, code), code).toEqual(ids(before, code))
    expect(others.some((code) => !ids(before, code).length)).toBe(true)
    totalsMatch(after)
  })

  it('AC-15303.1: 걸린 처방이 여럿이면 첫 이름과 나머지 수를 싣는다', () => {
    const finding = findingOf(check([{ key: 'nerve', rx: ['LA340', 'LA341'], dx: ['K219'] }]), 'nerve', 'LA-26')!
    expect(finding.dxNeed!.name).toBe('가상처방 LA340 외 1개')
  })

  it('AC-15304.2: 점검 답에 이번 자료의 처방 코드(비트 · 보험)마다 이름이 있다', () => {
    const result = view([{ key: 'a', rx: ['MM410', 'C1'], dx: ['K219'] }])
    expect(result.rxNames).toEqual({ MM410: '가상처방 MM410', C1: '가상처방 C1', [eperisone]: '가상처방 C1' })
  })

  it('AC-15304.2: 처방을 이름(빈칸 무시) · 코드로 찾고, 같은 이름이면 보험코드만 보인다', () => {
    const names = { KK090: '관절강내 주사', INJ1: '관절강내 주사', MM085: '심층열치료', 가상1: '관절 조영' }
    expect(findRx(names, '관절강내주사')).toEqual([{ code: 'KK090', name: '관절강내 주사' }])
    expect(findRx(names, '관절')).toEqual([{ code: 'KK090', name: '관절강내 주사' }, { code: '가상1', name: '관절 조영' }])
    expect(findRx(names, 'mm0')).toEqual([{ code: 'MM085', name: '심층열치료' }])
    expect(findRx(names, ' ')).toEqual([])
  })

  it('AC-15304.3: 처방 이름은 같은 코드, 없으면 다섯 자리 규칙에 맞는 코드에서 찾고 모르면 빈 글이다', () => {
    const names = { KK09010: '관절강내 주사', MM085: '심층열치료' }
    expect(rxNameFor(names, 'MM085')).toBe('심층열치료')
    expect(rxNameFor(names, 'KK090')).toBe('관절강내 주사')
    expect(rxNameFor(names, 'T6154')).toBe('')
  })
})
