import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { beforeAll, describe, expect, it } from 'vitest'
import { monthOf as monthOfDay } from '@/lib/analytics/dates'
import type { CatalogCode, ClaimMonth, DxLine, RxLine, Tables, Visit } from '@/types/precheck'
import { loadTables } from '@/workers/precheck/tables'
import { NO_SETTINGS, runRules } from './engine'
import { createRun } from './run'

// 한 번 맞는 히알루론산 주사는 그 기준으로만 점검한다(spec misread-fix REQ-14701). 모두 지어낸 환자이고,
// 보험코드와 성분 글은 약제급여목록 표(data/drugInfo.json)의 것이다. 병원 처방 이름은 성분이 드러나지 않게 둔다

let tables: Tables
beforeAll(async () => {
  const loaded = await loadTables()
  if (!loaded.ok) throw new Error(loaded.code)
  tables = loaded.value
}, 60_000)

type VisitSeed = { key: string; date?: string; lines?: string[]; codes: string[]; dx?: [string, DxLine['m']][] }
type PastSeed = [key: string, date: string, codes: string[], memo?: string]

const NAME = '가상주사'
const DAY = '2026-10-12'

/** 처방코드 → 보험코드 달. 진료 하나가 환자 하나다 */
function month(seeds: VisitSeed[], past: PastSeed[], codes: Record<string, string>, names: Record<string, string> = {}): ClaimMonth {
  const nameOf = (code: string) => names[code] ?? (code === 'KK090' ? '관절강내주사' : NAME)
  const rxByDay: ClaimMonth['rxByDay'] = new Map()
  const rxDayOrder: ClaimMonth['rxDayOrder'] = []
  const visits: Visit[] = seeds.map((seed) => {
    const date = seed.date ?? DAY
    const rx: RxLine[] = ['KK090', ...seed.codes].map((code) => ({ code, name: nameOf(code), qty: 1, benefit: true, pay: '급여' }))
    const days = rxByDay.get(seed.key) ?? new Map<string, RxLine[]>()
    days.set(date, rx)
    rxByDay.set(seed.key, days)
    rxDayOrder.push(rx)
    const lines = seed.lines ?? ['Rt knee']
    return {
      key: seed.key,
      chart: seed.key,
      date,
      month: monthOfDay(date),
      name: '가상환자01',
      lines,
      hints: lines.map(() => null),
      rx,
      dx: (seed.dx ?? [['M1706', true]]).map(([c, m]) => ({ c, n: '', m, s: '', d: '', t: '' })),
      memosInBit: [],
    }
  })
  const history: ClaimMonth['history'] = new Map()
  for (const [key, date, list, memo] of past) {
    const days = history.get(key) ?? new Map<string, { codes: string[]; memo: string }>()
    days.set(date, { codes: ['KK090', ...list], memo: memo ?? 'Rt knee' })
    history.set(key, days)
  }
  const catalog: CatalogCode[] = [
    { code: 'KK090', name: '관절강내주사', kind: 'procedure', active: true, standardCode: 'KK090' },
    ...Object.entries(codes).map(([code, standardCode]) => ({ code, name: nameOf(code), kind: 'drug' as const, active: true, standardCode })),
  ]
  return {
    period: { from: '2026-10-01', to: '2026-10-31' },
    visits,
    history,
    historyRange: { from: '2025-10-01', to: '2026-10-31' },
    rxByDay,
    rxDayOrder,
    dxTrend: { from: '2025-11-01', to: '2026-11-01', visits: 0, codes: new Map(), suggestions: [] },
    catalog: { codes: catalog, la: [] },
    hasDx: true,
  }
}

/** 연골주사 규칙(HY)만 '규칙:등급' */
function hits(m: ClaimMonth): Record<string, string[]> {
  return Object.fromEntries([...runRules(m, tables, NO_SETTINGS).perVisit].map(([key, v]) => [key, v.hits.filter((h) => h.ruleId.startsWith('HY')).map((h) => `${h.ruleId}:${h.grade}`)]))
}

const KINDS = ['hyaluronate_20mg', 'hyaluronate_25mg', 'hyaluronate_single']
/** 오늘 처방한 코드의 연골주사 분류 */
function kindsOf(codes: Record<string, string>, names: Record<string, string> = {}): Record<string, string[]> {
  const list = Object.keys(codes)
  const m = month([{ key: 'a', codes: list }], [], codes, names)
  const c = createRun(m, tables).contextOf(m.visits[0]!)
  return Object.fromEntries(c.lines.filter((l) => l.code !== 'KK090').map((l) => [l.code, KINDS.filter((kind) => l.classes.has(kind))]))
}

/** 약제급여목록에서 성분 글이 맞는 보험코드 */
const codesWith = (re: RegExp) => Object.entries(tables.drugInfo.map).filter(([, info]) => re.test(String(info[2] ?? ''))).map(([code]) => code)
const coded = (list: readonly string[]) => Object.fromEntries(list.map((edi, i) => [`Z${i + 1}`, edi]))

const BDDE = '648507821'
/** 기준 밖이면 HY-12(약값 전액 본인부담 확인)가 늘 따라 나온다 */
const OUT = ['HY-03:확인필요', 'HY-12:알림']
const CROSSED = /bridged sodium hyaluronate|cross-?linked by (?:divinyl sulfone|hexamethylenediamine)/i

describe('AC-14701.1 ~ .4 분류', () => {
  it('AC-14701.1: 시노비안은 한 번 맞는 주사이고 20mg · 25mg이 아니다', () => {
    const m = month([{ key: 'a', codes: ['S1'] }], [], { S1: BDDE }, { S1: '시노비안주' })
    const line = createRun(m, tables).contextOf(m.visits[0]!).lines.find((l) => l.code === 'S1')!
    expect(line.label).toMatch(/60mg\(20mg\/mL\)/)
    expect(KINDS.filter((kind) => line.classes.has(kind))).toEqual(['hyaluronate_single'])
    expect(line.classes.has('viscosupplement_any')).toBe(true)
  })

  it('AC-14701.2: 병원이 지은 이름이어도 가교 히알루론산 14개 보험코드는 모두 한 번 맞는 주사만이다', () => {
    const list = codesWith(CROSSED)
    expect(list).toHaveLength(14)
    for (const [code, kinds] of Object.entries(kindsOf(coded(list)))) expect(kinds, code).toEqual(['hyaluronate_single'])
  })

  it('AC-14701.2: 이번 달 처방에 없고 지난 이력에만 있는 코드도 같다', () => {
    const codes = { S1: BDDE, S2: '641807001', S3: '648508321', T20: '645902041' }
    const m = month([{ key: 'a', codes: ['T20'] }], [['a', '2026-10-07', ['S1', 'S2', 'S3']]], codes)
    const run = createRun(m, tables)
    const past = run.pastOf(run.contextOf(m.visits[0]!)).flatMap((p) => p.lines).filter((l) => l.code !== 'KK090')
    expect(past).toHaveLength(3)
    for (const line of past) expect(KINDS.filter((kind) => line.classes.has(kind)), line.code).toEqual(['hyaluronate_single'])
    // 20mg의 직전 투여는 한 번 맞는 주사라 같은 주기가 아니다(AC-14701.7)
    expect(hits(m)).toEqual({ a: ['HY-04:확인필요', 'HY-12:알림'] })
  })

  it.each(['히알루론산 60mg(20mg/mL)', 'hyaluronate 60mg/3mL', '히알루론산나트륨 60 mg'])('AC-14701.3: 이름이 %s', (name) => {
    expect(kindsOf({ X1: '' }, { X1: name })).toEqual({ X1: ['hyaluronate_single'] })
  })

  it('AC-14701.4: 20mg · 25mg 주사는 지금과 같다', () => {
    for (const [re, kind] of [
      [/^sodium hyaluronate 20mg\(10mg\/mL\)/i, 'hyaluronate_20mg'],
      [/^sodium hyaluronate 25mg\(10mg\/mL\)/i, 'hyaluronate_25mg'],
    ] as const) {
      const list = codesWith(re)
      expect(list.length).toBeGreaterThan(9)
      for (const [code, kinds] of Object.entries(kindsOf(coded(list)))) expect(kinds, `${kind} ${code}`).toEqual([kind])
    }
    expect(kindsOf({ X1: '', X2: '', X3: '' }, { X1: '가상주(히알루론산나트륨)_(20mg/2mL)', X2: '히알루론산 25mg/2.5mL', X3: '히알루론산 160mg' })).toEqual({
      X1: ['hyaluronate_20mg'],
      X2: ['hyaluronate_25mg'],
      X3: [],
    })
  })

  it("AC-14701.4: 병원이 '연골주사'로 고른 코드는 성분을 모르면 지금처럼 20mg이다", () => {
    const m = month([{ key: 'a', codes: ['X1'] }], [], { X1: '' })
    const line = createRun(m, tables, new Map([['X1', 'cartilage']])).contextOf(m.visits[0]!).lines.find((l) => l.code === 'X1')!
    expect(KINDS.filter((kind) => line.classes.has(kind))).toEqual(['hyaluronate_20mg'])
  })

  it('AC-14701.4: 성분이 히알루론산인 안약 · 수술용 약은 한 번 맞는 주사가 아니다', () => {
    const list = codesWith(/hyaluron/i).filter((code) => !CROSSED.test(String(tables.drugInfo.map[code]![2])))
    expect(list.length).toBeGreaterThan(60)
    for (const [code, kinds] of Object.entries(kindsOf(coded(list)))) expect(kinds, code).not.toContain('hyaluronate_single')
  })
})

describe('AC-14701.6 원본과 견주기', () => {
  it('AC-14701.6: 이 고침 때문에 원본(골든)과 다르다고 적은 줄이 없다', () => {
    const source = readFileSync(join(process.cwd(), 'src/lib/precheck/rules/golden.test.ts'), 'utf8')
    expect(source).toContain('KNOWN_DIFFS')
    expect(source).not.toMatch(/misread-fix|AC-14701/)
  })
})

describe('AC-14701.5 ~ .8 점검', () => {
  const codes = { S1: BDDE, T20: '645902041', T25: '642904921', PN: '' }

  it('AC-14701.5: 무릎 관절염 환자에게 한 번 놓으면 걸리는 것이 없고, 어깨 상병만 있으면 HY-03이다', () => {
    expect(
      hits(month([{ key: 'knee', codes: ['S1'] }, { key: 'shoulder', codes: ['S1'], lines: ['Rt shoulder'], dx: [['M750', true]] }], [], codes)),
    ).toEqual({ knee: [], shoulder: OUT })
  })

  it('AC-14701.7: 같은 무릎에 6개월 안에 또 놓으면 며칠 만이든 HY-04가 알림이다', () => {
    const m = month(
      ['d3', 'd8', 'd20', 'weekly', 'first', 'old'].map((key) => ({ key, codes: ['S1'] })),
      [
        ['d3', '2026-10-09', ['S1']],
        ['d8', '2026-10-04', ['S1']],
        ['d20', '2026-09-22', ['S1']],
        ...['2026-09-21', '2026-09-28', '2026-10-05'].map((date): PastSeed => ['weekly', date, ['S1']]),
        ['old', '2026-04-01', ['S1']],
      ],
      codes,
    )
    expect(hits(m)).toEqual({ d3: ['HY-04:알림'], d8: ['HY-04:알림'], d20: ['HY-04:알림'], weekly: ['HY-04:알림'], first: [], old: [] })
  })

  it('AC-14701.7: 20mg 주사의 주기 셈은 지금과 같다', () => {
    const m = month(
      [{ key: 'w1', codes: ['T20'] }, { key: 'd4', codes: ['T20'] }],
      [
        ['w1', '2026-10-05', ['T20']],
        ['d4', '2026-10-08', ['T20']],
      ],
      codes,
    )
    expect(hits(m)).toEqual({ w1: [], d4: ['HY-08:알림'] })
  })

  it('AC-14701.7: 한 번 맞는 주사 뒤 6개월 안에 20mg · 25mg을 새로 시작하면 첫 투여에 HY-04이고, 둘째부터는 주기 중간이다', () => {
    const FIRST = ['HY-04:확인필요', 'HY-12:알림']
    const m = month(
      [
        { key: 't20d3', codes: ['T20'] },
        { key: 't25d5', codes: ['T25'] },
        { key: 't20d13', codes: ['T20'] },
        { key: 'second', codes: ['T20'] },
        { key: 'later', codes: ['T20'] },
      ],
      [
        ['t20d3', '2026-10-09', ['S1']],
        ['t25d5', '2026-10-07', ['S1']],
        ['t20d13', '2026-09-29', ['S1']],
        ['second', '2026-09-28', ['S1']],
        ['second', '2026-10-05', ['T20']],
        ['later', '2026-04-01', ['S1']],
      ],
      codes,
    )
    expect(hits(m)).toEqual({ t20d3: FIRST, t25d5: FIRST, t20d13: FIRST, second: [], later: [] })
  })

  it('AC-14701.8: 무릎 상병이 있어도 차트 관절이 무릎이 아닌 곳뿐이면 HY-03이다', () => {
    const at = (key: string, lines: string[], dx?: VisitSeed['dx']): VisitSeed => ({ key, codes: ['S1'], lines, dx })
    const m = month(
      [
        at('ankle', ['Rt ankle pain']),
        at('shoulder', ['Rt shoulder pain'], [['M750', true], ['M1706', false]]),
        at('none', ['pain']),
        at('both', ['Rt knee pain, Rt shoulder pain']),
      ],
      [],
      codes,
    )
    expect(hits(m)).toEqual({ ankle: OUT, shoulder: OUT, none: [], both: [] })
  })

  it('AC-14701.8: PN 주사(HY-16)는 차트 관절을 견주지 않는 지금 그대로다', () => {
    const m = month([{ key: 'pn', codes: ['PN'], lines: ['Rt ankle pain'] }], [], codes, { PN: '콘쥬란' })
    expect(createRun(m, tables).contextOf(m.visits[0]!).lines.some((l) => l.classes.has('pn'))).toBe(true)
    expect(hits(m).pn).not.toContain('HY-16:확인필요')
  })
})
