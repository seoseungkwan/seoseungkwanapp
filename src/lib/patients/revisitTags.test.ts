import { describe, expect, it } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { BridgeError } from '@/lib/bridge/protocol'
import type { FollowupRow, RecallRow } from '@/types/patients'
import type { RevisitRxGroup, RevisitTagDraft, RevisitTagRule } from '@/types/revisit'
import { monthsBack } from './lapsed'
import { countRule, readLastVisits, revisitTags, type LastVisitRow } from './revisitTags'

// 리비짓 꼬리표 판정(spec revisit-sync REQ-9709, design.md 3-3) [환자 자료 구역].
// 이름·전화·차트번호·처방 코드·날짜·꼬리표 id는 모두 지어낸 값이다. 오늘은 2026-12-01 화요일이다

const TODAY = '2026-12-01'
const ID = (i: number) => `00000000-0000-4000-8000-${String(i).padStart(12, '0')}`

// ── 줄 만들기 ───────────────────────────────────────────

const fu = (chart: string, next: string, more: Partial<Pick<FollowupRow, 'plan' | 'visitKind'>> = {}): FollowupRow => ({
  key: `f|1|${chart}|${next}`,
  chart,
  name: '가나다',
  phone: '010-0000-0000',
  lastVisit: '2026-11-20',
  next,
  nextLabel: next,
  plan: more.plan ?? '예정',
  visitKind: more.visitKind ?? 'F/U',
  site: '',
  tx: '',
  evidence: '',
  contacted: false,
})

const rc = (chart: string, ruleId: string, due: string): RecallRow => ({
  key: `r|${ruleId}|${chart}|${due}`,
  ruleId,
  label: ruleId === 'cartilage' ? '연골주사' : '비타민D',
  months: ruleId === 'cartilage' ? 6 : 3,
  chart,
  name: '가나다',
  phone: '010-0000-0000',
  last: '2026-06-01',
  due,
  status: '',
  evidence: '',
  contacted: false,
})

const lv = (chart: string, last: string, days = 3, rx: LastVisitRow['rx'] = []): LastVisitRow => ({ chart, last, days, rx })

type Facts = { followup?: FollowupRow[]; recall?: RecallRow[]; lastVisits?: LastVisitRow[]; groups?: RevisitRxGroup[]; today?: string }
const facts = (f: Facts) => ({
  today: f.today ?? TODAY,
  groups: f.groups ?? [],
  followup: f.followup ?? [],
  recall: f.recall ?? [],
  lastVisits: f.lastVisits ?? [],
})

const fuRule = (i: number, params: Partial<{ split: 'all' | '주사' | 'F/U'; days: number; cond: boolean }> = {}, more: Partial<RevisitTagRule> = {}): RevisitTagRule =>
  ({ id: ID(i), name: `fu${i}`, enabled: true, sort: i, kind: 'fu', params: { split: 'all', days: 30, cond: false, ...params }, ...more }) as RevisitTagRule
const recallRule = (i: number, params: Partial<{ rule: 'all' | 'cartilage' | 'vitamin-d'; days: number; past: boolean }> = {}, more: Partial<RevisitTagRule> = {}): RevisitTagRule =>
  ({ id: ID(i), name: `rc${i}`, enabled: true, sort: i, kind: 'recall', params: { rule: 'all', days: 30, past: false, ...params }, ...more }) as RevisitTagRule
const lapsedRule = (i: number, months: 1 | 3 | 6 | 12, more: Partial<RevisitTagRule> = {}): RevisitTagRule =>
  ({ id: ID(i), name: `lp${i}`, enabled: true, sort: i, kind: 'lapsed', params: { months }, ...more }) as RevisitTagRule
const rxRule = (i: number, group: string, more: Partial<RevisitTagRule> = {}): RevisitTagRule =>
  ({ id: ID(i), name: `rx${i}`, enabled: true, sort: i, kind: 'rx', params: { group }, ...more }) as RevisitTagRule

/** 규칙 하나로 판정해 붙은 차트를 차례대로 */
const chartsOf = (rule: RevisitTagRule, f: Facts) => Object.keys(revisitTags({ ...facts(f), rules: [rule] }).tags).sort()

// ── readLastVisits ──────────────────────────────────────

const FROM = addDays(monthsBack(TODAY, 24), 1) // 2024-12-02
const EXPECT = { from: FROM, to: TODAY }
const reply = (rows: unknown[], over: Record<string, unknown> = {}) => ({ v: 1, kind: 'lastvisit', from: FROM, to: TODAY, today: TODAY, rows, ...over })
const badCode = (json: unknown, expect = EXPECT) => {
  try {
    readLastVisits(json, expect)
  } catch (error) {
    return error instanceof BridgeError ? error.code : 'other'
  }
  return 'none'
}

describe('readLastVisits — 도우미 contact.targets lastvisit 답', () => {
  it('AC-9709.1: 줄 [차트번호, YYYYMMDD, 내원한 날 수, 처방]을 날짜 YYYY-MM-DD 줄로 읽는다(한 번 온 분 · 오늘 온 분 포함, 차트번호 앞뒤 빈칸 뺌)', () => {
    const rows = readLastVisits(
      reply([
        [' 55500001 ', '20261130', 3, [['MM042', '도수치료'], ['inj1', null], ['ESWT1', '  ']]],
        ['55500002', '20261201', 1, []],
        ['55500003', '20241202', 2, []],
      ]),
      EXPECT,
    )
    expect(rows).toEqual([
      { chart: '55500001', last: '2026-11-30', days: 3, rx: [{ code: 'MM042', name: '도수치료' }, { code: 'inj1', name: null }, { code: 'ESWT1', name: null }] },
      { chart: '55500002', last: '2026-12-01', days: 1, rx: [] },
      { chart: '55500003', last: '2024-12-02', days: 2, rx: [] },
    ])
    expect(readLastVisits(reply([]), EXPECT)).toEqual([])
  })

  it('AC-9709.1: 처방은 20개까지 받는다', () => {
    const rx = Array.from({ length: 20 }, (_, i) => [`C${i}`, null])
    expect(readLastVisits(reply([['55500001', '20261130', 2, rx]]), EXPECT)[0].rx).toHaveLength(20)
  })

  it('AC-9709.1: 머리 모양이 틀리면 E-BRIDGE-BAD-REPLY로 던진다', () => {
    expect(badCode(null)).toBe('E-BRIDGE-BAD-REPLY')
    expect(badCode([])).toBe('E-BRIDGE-BAD-REPLY')
    expect(badCode(reply([], { v: 2 }))).toBe('E-BRIDGE-BAD-REPLY')
    expect(badCode(reply([], { kind: 'lapsed' }))).toBe('E-BRIDGE-BAD-REPLY')
    expect(badCode(reply([], { from: '20241202' }))).toBe('E-BRIDGE-BAD-REPLY')
    expect(badCode(reply([], { today: '2026-02-30' }))).toBe('E-BRIDGE-BAD-REPLY')
    expect(badCode(reply([], { rows: {} }))).toBe('E-BRIDGE-BAD-REPLY')
    // from > to
    expect(badCode(reply([], { from: '2026-12-01', to: '2026-11-30' }), { from: '2026-12-01', to: '2026-11-30' })).toBe('E-BRIDGE-BAD-REPLY')
    // to > 오늘
    expect(badCode(reply([], { to: '2026-12-02' }), { from: FROM, to: '2026-12-02' })).toBe('E-BRIDGE-BAD-REPLY')
  })

  it('AC-9709.1: 물어본 기간과 다른 답은 쓰지 않는다', () => {
    expect(badCode(reply([]), { from: addDays(FROM, 1), to: TODAY })).toBe('E-BRIDGE-BAD-REPLY')
    expect(badCode(reply([]), { from: FROM, to: addDays(TODAY, -1) })).toBe('E-BRIDGE-BAD-REPLY')
  })

  it('AC-9709.1: 마지막 내원일이 기간 밖이면 던진다', () => {
    expect(badCode(reply([['55500001', '20241201', 2, []]]))).toBe('E-BRIDGE-BAD-REPLY')
    expect(badCode(reply([['55500001', '20261202', 2, []]]))).toBe('E-BRIDGE-BAD-REPLY')
    expect(badCode(reply([['55500001', '20241202', 2, []]]))).toBe('none')
    expect(badCode(reply([['55500001', '20261201', 2, []]]))).toBe('none')
  })

  it('AC-9709.1: 틀린 줄이면 던진다', () => {
    const cases: unknown[] = [
      'x',
      ['55500001', '20261130', 2],
      ['55500001', '20261130', 2, [], 'more'],
      [55500001, '20261130', 2, []],
      ['   ', '20261130', 2, []],
      [null, '20261130', 2, []],
      ['55500001', '2026-11-30', 2, []],
      ['55500001', '20261131', 2, []],
      ['55500001', 20261130, 2, []],
      ['55500001', '20261130', 0, []],
      ['55500001', '20261130', -1, []],
      ['55500001', '20261130', 1.5, []],
      ['55500001', '20261130', '2', []],
      ['55500001', '20261130', 2, null],
      ['55500001', '20261130', 2, [['MM042']]],
      ['55500001', '20261130', 2, [['MM042', null, 'x']]],
      ['55500001', '20261130', 2, [['  ', null]]],
      ['55500001', '20261130', 2, [[42, null]]],
      ['55500001', '20261130', 2, [['MM042', 7]]],
      ['55500001', '20261130', 2, Array.from({ length: 21 }, (_, i) => [`C${i}`, null])],
    ]
    for (const row of cases) expect(badCode(reply([row])), JSON.stringify(row)).toBe('E-BRIDGE-BAD-REPLY')
  })

  it('AC-9709.1: 같은 차트번호가 두 번 오면 던진다(환자마다 한 줄)', () => {
    expect(badCode(reply([['55500001', '20261130', 2, []], [' 55500001', '20261129', 2, []]]))).toBe('E-BRIDGE-BAD-REPLY')
  })
})

// ── 결과 모양 ───────────────────────────────────────────

describe('revisitTags — 결과 모양', () => {
  it('AC-9709.1: tagNames는 켜진 규칙 이름을 sort 차례로(같은 sort는 받은 차례), 차트마다 꼬리표 번호 오름차순 · 겹침 없음, 꼬리표 없는 차트는 없다', () => {
    const rules = [
      lapsedRule(3, 6, { name: '장기미방문', sort: 2 }),
      fuRule(1, {}, { name: 'F/U', sort: 0 }),
      recallRule(2, {}, { name: '정기주사', sort: 1 }),
      rxRule(4, 'g1', { name: '도수', sort: 2 }),
    ]
    const out = revisitTags({
      ...facts({
        followup: [fu('100', '2026-12-05'), fu('100', '2026-12-06'), fu('200', '2026-12-10'), fu('900', '2027-03-01')],
        recall: [rc('100', 'cartilage', '2026-12-20'), rc('300', 'vitamin-d', '2026-12-02')],
        lastVisits: [lv('100', '2026-11-30', 4, [{ code: 'MM042', name: null }]),lv('400', '2026-03-01', 2, [{ code: 'mm042', name: null }]), lv('500', '2026-11-30', 2)],
        groups: [{ id: 'g1', name: '도수치료', codes: ['MM042'] }],
      }),
      rules,
    })
    expect(out.tagNames).toEqual(['F/U', '정기주사', '장기미방문', '도수'])
    expect(out.tags).toEqual({ '100': [0, 1, 3], '200': [0], '300': [1], '400': [2, 3] })
    expect(out.counts).toEqual({ [ID(1)]: 2, [ID(2)]: 2, [ID(3)]: 1, [ID(4)]: 2 })
    // 차트 900(F/U 30일 밖) · 500(한 달이 안 됨)은 꼬리표가 없어 표에 없다
    expect(Object.hasOwn(out.tags, '900')).toBe(false)
    expect(Object.hasOwn(out.tags, '500')).toBe(false)
  })

  it('AC-9709.1: 아무도 안 붙은 켜진 규칙은 tagNames에 있고 수는 0이다', () => {
    const out = revisitTags({ ...facts({}), rules: [fuRule(1, {}, { name: 'F/U' })] })
    expect(out).toEqual({ tagNames: ['F/U'], tags: {}, counts: { [ID(1)]: 0 } })
  })

  it('AC-9709.1: 꼬리표가 붙은 차트가 50,000을 넘으면 E-REVISIT-TAGS로 던진다', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i) => lv(String(10_000_000 + i), '2026-03-01', 2))
    const rules = [lapsedRule(1, 6)]
    expect(Object.keys(revisitTags({ ...facts({ lastVisits: many(50_000) }), rules }).tags)).toHaveLength(50_000)
    let code = 'none'
    try {
      revisitTags({ ...facts({ lastVisits: many(50_001) }), rules })
    } catch (error) {
      code = error instanceof BridgeError ? error.code : 'other'
    }
    expect(code).toBe('E-REVISIT-TAGS')
  })

  it('AC-9709.1: 차트번호는 앞뒤 빈칸을 빼고 맞춘다(F/U · 정기 주사 · 마지막 내원이 같은 차트)', () => {
    const out = revisitTags({
      ...facts({ followup: [fu(' 100 ', '2026-12-01')], recall: [rc('100 ', 'cartilage', '2026-12-01')], lastVisits: [lv('100', '2026-01-10', 2)] }),
      rules: [fuRule(1), recallRule(2), lapsedRule(3, 6)],
    })
    expect(out.tags).toEqual({ '100': [0, 1, 2] })
  })
})

// ── F/U 예정 ────────────────────────────────────────────

describe('revisitTags — F/U 예정', () => {
  it('AC-9709.2: 다음 날짜가 T ~ T+N−1 안인 예정 줄에 붙는다(경계 T · T+N−1 포함, T−1 · T+N 빠짐)', () => {
    const followup = [fu('1', addDays(TODAY, -1)), fu('2', TODAY), fu('3', addDays(TODAY, 9)), fu('4', addDays(TODAY, 10))]
    expect(chartsOf(fuRule(1, { days: 10 }), { followup })).toEqual(['2', '3'])
    expect(chartsOf(fuRule(1, { days: 1 }), { followup })).toEqual(['2'])
  })

  it('AC-9709.2: 조건부 줄은 조건부를 켰을 때만 붙는다', () => {
    const followup = [fu('1', TODAY), fu('2', TODAY, { plan: '조건부' })]
    expect(chartsOf(fuRule(1, { cond: false }), { followup })).toEqual(['1'])
    expect(chartsOf(fuRule(1, { cond: true }), { followup })).toEqual(['1', '2'])
  })

  it('AC-9709.2: 구분 전체 · 주사 · F/U', () => {
    const followup = [fu('1', TODAY, { visitKind: '주사' }), fu('2', TODAY, { visitKind: 'F/U' })]
    expect(chartsOf(fuRule(1, { split: 'all' }), { followup })).toEqual(['1', '2'])
    expect(chartsOf(fuRule(1, { split: '주사' }), { followup })).toEqual(['1'])
    expect(chartsOf(fuRule(1, { split: 'F/U' }), { followup })).toEqual(['2'])
  })

  it('AC-9709.2: 같은 차트 줄이 여럿이면 하나라도 맞으면 붙는다(한 번만)', () => {
    const followup = [fu('1', addDays(TODAY, 40)), fu('1', addDays(TODAY, 3), { plan: '조건부' }), fu('1', addDays(TODAY, 5), { visitKind: '주사' })]
    const out = revisitTags({ ...facts({ followup }), rules: [fuRule(1, { split: '주사' })] })
    expect(out.tags).toEqual({ '1': [0] })
    expect(out.counts).toEqual({ [ID(1)]: 1 })
    expect(chartsOf(fuRule(1, { split: 'F/U' }), { followup })).toEqual([])
  })
})

// ── 정기 주사 ───────────────────────────────────────────

describe('revisitTags — 정기 주사', () => {
  it('AC-9709.3: 주사 전체 · 연골주사 · 비타민D', () => {
    const recall = [rc('1', 'cartilage', TODAY), rc('2', 'vitamin-d', TODAY)]
    expect(chartsOf(recallRule(1, { rule: 'all' }), { recall })).toEqual(['1', '2'])
    expect(chartsOf(recallRule(1, { rule: 'cartilage' }), { recall })).toEqual(['1'])
    expect(chartsOf(recallRule(1, { rule: 'vitamin-d' }), { recall })).toEqual(['2'])
  })

  it('AC-9709.3: 다음 예정일이 T ~ T+N−1 안(경계 포함), 지난 예정은 켰을 때만', () => {
    const recall = [rc('1', 'cartilage', '2025-06-01'), rc('2', 'cartilage', addDays(TODAY, -1)), rc('3', 'cartilage', TODAY), rc('4', 'cartilage', addDays(TODAY, 29)), rc('5', 'cartilage', addDays(TODAY, 30))]
    expect(chartsOf(recallRule(1, { days: 30, past: false }), { recall })).toEqual(['3', '4'])
    expect(chartsOf(recallRule(1, { days: 30, past: true }), { recall })).toEqual(['1', '2', '3', '4'])
  })

  it('AC-9709.3: 같은 차트가 두 주사에 있어도 한 번만 붙는다', () => {
    const recall = [rc('1', 'cartilage', TODAY), rc('1', 'vitamin-d', addDays(TODAY, 2))]
    const out = revisitTags({ ...facts({ recall }), rules: [recallRule(1)] })
    expect(out.tags).toEqual({ '1': [0] })
    expect(out.counts).toEqual({ [ID(1)]: 1 })
  })
})

// ── 장기 미방문 ─────────────────────────────────────────

describe('revisitTags — 장기 미방문', () => {
  for (const k of [1, 3, 6, 12] as const) {
    it(`AC-9709.4: ${k}달 — monthsBack(T, 24) < 마지막 내원 ≤ monthsBack(T, ${k})`, () => {
      const edge = monthsBack(TODAY, k)
      const oldest = monthsBack(TODAY, 24)
      const lastVisits = [lv('1', edge), lv('2', addDays(edge, 1)), lv('3', addDays(oldest, 1)), lv('4', oldest), lv('5', addDays(oldest, -1))]
      expect(chartsOf(lapsedRule(1, k), { lastVisits })).toEqual(['1', '3'])
    })
  }

  it('AC-9709.4: 달 끝 날도 장기 미방문 명단과 같은 경계(3월 31일의 1달 전은 2월 28일)', () => {
    const today = '2026-03-31'
    expect(monthsBack(today, 1)).toBe('2026-02-28')
    const lastVisits = [lv('1', '2026-02-28'), lv('2', '2026-03-01'), lv('3', '2024-04-01'), lv('4', '2024-03-31')]
    expect(chartsOf(lapsedRule(1, 1), { today, lastVisits })).toEqual(['1', '3'])
  })

  it('AC-9709.4: 내원한 날 수가 1이면 붙지 않고, 오늘 온 분도 붙지 않는다', () => {
    const lastVisits = [lv('1', '2026-03-01', 1), lv('2', '2026-03-01', 2), lv('3', TODAY, 9)]
    expect(chartsOf(lapsedRule(1, 1), { lastVisits })).toEqual(['2'])
  })
})

// ── 마지막 진료 ─────────────────────────────────────────

describe('revisitTags — 마지막 진료', () => {
  const groups: RevisitRxGroup[] = [
    { id: 'g1', name: '도수치료', codes: ['MM042', 'mm043'] },
    { id: 'g2', name: '체외충격파', codes: ['ESWT1'] },
  ]

  it('AC-9709.5: 마지막 진료 처방 코드가 묶음 코드와 하나라도 같으면(대소문자 무시) 붙는다', () => {
    const lastVisits = [
      lv('1', '2026-11-30', 3, [{ code: 'mm042', name: null }]),
      lv('2', '2026-11-30', 3, [{ code: 'X1', name: '다른 것' }, { code: 'MM043', name: null }]),
      lv('3', '2026-11-30', 3, [{ code: 'ESWT1', name: null }]),
      lv('4', '2026-11-30', 3, []),
    ]
    expect(chartsOf(rxRule(1, 'g1'), { groups, lastVisits })).toEqual(['1', '2'])
    expect(chartsOf(rxRule(1, 'g2'), { groups, lastVisits })).toEqual(['3'])
  })

  it('AC-9709.5: 내원 날 수와 상관없다(한 번 온 분 · 오늘 온 분 · 2년 가까이 된 분도)', () => {
    const rx = [{ code: 'MM042', name: null }]
    const lastVisits = [lv('1', TODAY, 1, rx), lv('2', '2024-12-02', 1, rx)]
    expect(chartsOf(rxRule(1, 'g1'), { groups, lastVisits })).toEqual(['1', '2'])
  })

  it('AC-9709.5: 묶음을 못 찾으면(지운 묶음) 아무에게도 붙지 않는다', () => {
    const lastVisits = [lv('1', '2026-11-30', 3, [{ code: 'MM042', name: null }])]
    const out = revisitTags({ ...facts({ groups, lastVisits }), rules: [rxRule(1, 'gone', { name: '도수' })] })
    expect(out).toEqual({ tagNames: ['도수'], tags: {}, counts: { [ID(1)]: 0 } })
  })
})

// ── 꺼진 규칙 · 모르는 규칙 ─────────────────────────────

describe('revisitTags — 꺼진 규칙 · 모르는 모양', () => {
  const followup = [fu('1', TODAY)]
  const lastVisits = [lv('2', '2026-03-01', 2)]

  it('AC-9709.6: 꺼진 규칙은 tagNames에 없고 아무에게도 붙지 않으며 번호는 켜진 규칙 차례로 매긴다', () => {
    const out = revisitTags({ ...facts({ followup, lastVisits }), rules: [fuRule(1, {}, { name: 'F/U', enabled: false }), lapsedRule(2, 6, { name: '장기미방문' })] })
    expect(out).toEqual({ tagNames: ['장기미방문'], tags: { '2': [0] }, counts: { [ID(2)]: 1 } })
  })

  it('AC-9709.6: 모르는 모양의 규칙(모르는 kind · 범위 밖 params · 틀린 이름 · 틀린 id)은 빼고 판정한다', () => {
    const odd = [
      { ...fuRule(11), kind: 'birthday' },
      fuRule(12, { days: 0 }),
      fuRule(13, { days: 91 }),
      { ...lapsedRule(14, 6), params: { months: 2 } },
      recallRule(15, { days: 181 }),
      { ...recallRule(16), params: { rule: 'botox', days: 30, past: false } },
      rxRule(17, ''),
      fuRule(18, {}, { name: '띄어 쓴 이름' }),
      fuRule(19, {}, { name: '' }),
      fuRule(20, {}, { id: 'not-a-uuid' }),
      { ...fuRule(21), params: null },
      null,
      'x',
    ] as unknown as RevisitTagRule[]
    const out = revisitTags({ ...facts({ followup, lastVisits }), rules: [...odd, lapsedRule(2, 6, { name: '장기미방문' })] })
    expect(out).toEqual({ tagNames: ['장기미방문'], tags: { '2': [0] }, counts: { [ID(2)]: 1 } })
  })

  it('AC-9709.6: 판정은 받은 값을 바꾸지 않는 순수 함수다', () => {
    const input = {
      ...facts({ followup, lastVisits, recall: [rc('3', 'cartilage', TODAY)], groups: [{ id: 'g1', name: '묶음', codes: ['A'] }] }),
      rules: [lapsedRule(2, 6), fuRule(1), recallRule(3), rxRule(4, 'g1')],
    }
    const frozen = structuredClone(input)
    const deepFreeze = (x: unknown): void => {
      if (typeof x === 'object' && x !== null) {
        for (const v of Object.values(x)) deepFreeze(v)
        Object.freeze(x)
      }
    }
    deepFreeze(frozen)
    const first = revisitTags(frozen)
    expect(revisitTags(frozen)).toEqual(first)
    expect(frozen).toEqual(input)
  })
})

// ── countRule ───────────────────────────────────────────

describe('countRule — 편집기의 새 규칙 하나', () => {
  const draft = (rule: RevisitTagRule, more: Partial<RevisitTagDraft> = {}): RevisitTagDraft =>
    ({ id: null, name: rule.name, enabled: rule.enabled, kind: rule.kind, params: rule.params, ...more }) as RevisitTagDraft
  const all = facts({
    followup: [fu('1', TODAY), fu('2', addDays(TODAY, 5), { plan: '조건부' })],
    recall: [rc('3', 'vitamin-d', addDays(TODAY, -3))],
    lastVisits: [lv('4', '2026-03-01', 2, [{ code: 'A1', name: null }]), lv('5', TODAY, 1, [{ code: 'a1', name: null }])],
    groups: [{ id: 'g1', name: '묶음', codes: ['A1'] }],
  })

  it('AC-9709.2: F/U 예정 규칙의 맞는 분 수(조건부 켜면 더함)', () => {
    expect(countRule({ ...all, rule: draft(fuRule(1)) })).toBe(1)
    expect(countRule({ ...all, rule: draft(fuRule(1, { cond: true })) })).toBe(2)
  })

  it('AC-9709.3: 정기 주사 규칙의 맞는 분 수(지난 예정)', () => {
    expect(countRule({ ...all, rule: draft(recallRule(1)) })).toBe(0)
    expect(countRule({ ...all, rule: draft(recallRule(1, { past: true })) })).toBe(1)
  })

  it('AC-9709.4: 장기 미방문 · AC-9709.5: 마지막 진료 규칙의 맞는 분 수', () => {
    expect(countRule({ ...all, rule: draft(lapsedRule(1, 6)) })).toBe(1)
    expect(countRule({ ...all, rule: draft(rxRule(1, 'g1')) })).toBe(2)
    expect(countRule({ ...all, rule: draft(rxRule(1, 'gone')) })).toBe(0)
  })

  it('AC-9709.1: 꺼 둔 꼬리표를 고칠 때도 조건으로 센다(이름은 보지 않음), revisitTags의 수와 같다', () => {
    const rule = lapsedRule(1, 6)
    expect(countRule({ ...all, rule: draft(rule, { enabled: false, name: '' }) })).toBe(1)
    expect(countRule({ ...all, rule: draft(rule) })).toBe(revisitTags({ ...all, rules: [rule] }).counts[ID(1)])
  })

  it('AC-9709.6: 모르는 모양이면 0명', () => {
    expect(countRule({ ...all, rule: { ...draft(fuRule(1)), kind: 'birthday' } as unknown as RevisitTagDraft })).toBe(0)
    expect(countRule({ ...all, rule: draft(fuRule(1, { days: 0 })) })).toBe(0)
    expect(countRule({ ...all, rule: { ...draft(lapsedRule(1, 6)), params: { months: 2 } } as unknown as RevisitTagDraft })).toBe(0)
  })
})
