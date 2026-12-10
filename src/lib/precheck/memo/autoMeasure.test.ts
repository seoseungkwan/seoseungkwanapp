import { describe, expect, it, vi } from 'vitest'
import type { Change } from '@/types/memoAuto'
import type { Visit } from '@/types/precheck'
import { setAt } from './autoFields'
import { evidenceRange, evidenceVisits, gate, groupSame, measure, normMemo, procCodesOf, type AutoEngine, type Evidence, type GateCandidate } from './autoMeasure'
import { neutralPhrases } from './phrases'
import type { LearnRule, Phrases } from './types'

// 재기(specs/memo-auto design.md 3절). 진료 · 메모 · 이름 · 차트번호는 지어낸 값이고, 엔진은 진료 번호 → 글 표를 주는 가짜다

const visit = (key: string, date: string, codes: string[], bit: string | string[], patch: Partial<Visit> = {}): Visit => ({
  key,
  chart: `9${key.padStart(5, '0')}`,
  date,
  month: date.slice(0, 7),
  name: `가짜${key}`,
  lines: [],
  hints: [],
  rx: codes.map((code) => ({ code, name: code, qty: 1, benefit: true, pay: '' })),
  dx: [],
  memosInBit: Array.isArray(bit) ? bit : [bit],
  ...patch,
})

/** 고정 표 엔진: 설정과 상관없이 진료 번호 → 글 */
const fixed = (texts: Record<string, string>): AutoEngine => ({
  render: () => new Map(Object.entries(texts)),
  facts: () => [],
  origins: () => [],
})

/** 설정을 읽는 가짜 엔진: 코드마다 CODEMAP memo, 없으면 '{이름} 시행' (+ TPL.main이 '{시술} 시행함'이면 '함') */
const reading = (visits: readonly Visit[]): AutoEngine & { calls: Phrases[] } => {
  const calls: Phrases[] = []
  const lineOf = (p: Phrases, code: string) => {
    const row = p.CODEMAP[code]
    const own = row?.memo
    return own || `${row?.n ?? code} 시행${p.TPL.main === '{시술} 시행함' ? '함' : ''}`
  }
  return {
    calls,
    render: (p) => {
      calls.push(p)
      return new Map(visits.map((v) => [v.key, v.rx.map((row) => lineOf(p, row.code)).join('\n')]))
    },
    facts: () => [],
    origins: () => [],
  }
}

const ev = (visits: readonly Visit[]): Evidence[] => visits.map((v) => ({ visit: v, bit: v.memosInBit[0] }))

const candidate = (id: string, edits: GateCandidate['edits'], touches: GateCandidate['touches'], place: GateCandidate['place']): GateCandidate => ({
  id,
  edits,
  touches,
  place,
  change: { kind: 'line', label: '처방 문구', what: id, before: '', after: '', edits },
})

describe('AC-10701.3 견주는 글', () => {
  it('AC-10701.3: 줄바꿈 · 탭 · 줄 앞뒤 빈칸 · 이어진 빈칸 · 빈 줄을 맞춘 글이 같으면 같음', () => {
    expect(normMemo('  Rt knee  IA\t시행 \r\n\r\n\rL4,5   MBB  \n')).toBe('Rt knee IA 시행\nL4,5 MBB')
    expect(normMemo('a\r\nb')).toBe(normMemo('a\n\n b '))
    expect(normMemo('')).toBe('')
  })

  it('AC-10701.3: 글자 · 줄 차례 · 대소문자는 그대로 본다', () => {
    expect(normMemo('Rt knee')).not.toBe(normMemo('rt knee'))
    expect(normMemo('a\nb')).not.toBe(normMemo('b\na'))
    expect(normMemo('Rt knee IA')).not.toBe(normMemo('Rt knee IA.'))
    expect(normMemo('Rtknee')).not.toBe(normMemo('Rt knee'))
  })
})

describe('AC-10701.5 증거 진료', () => {
  const month = (visits: Visit[]) => ({ period: { from: '2026-11-01', to: '2026-11-30' }, visits })
  const ours = (keys: string[], text = 'IA 시행') => Object.fromEntries(keys.map((key) => [key, text]))

  it('AC-10701.5: 빈 글 아닌 비트 메모가 정확히 하나이고 500자 미만인 진료만 증거다', () => {
    const visits = [
      visit('1', '2026-11-03', ['KK090'], 'IA 시행함'),
      visit('2', '2026-11-03', ['KK090'], []),
      visit('3', '2026-11-03', ['KK090'], ['  ', '\n']),
      visit('4', '2026-11-03', ['KK090'], ['IA 시행함', 'IA 시행']),
      visit('5', '2026-11-03', ['KK090'], ['  ', 'IA 시행']),
      visit('6', '2026-11-03', ['KK090'], 'x'.repeat(500)),
      visit('7', '2026-11-03', ['KK090'], 'x'.repeat(499)),
    ]
    const got = evidenceVisits(month(visits), neutralPhrases(), [], fixed(ours(['1', '2', '3', '4', '5', '6', '7'])))
    expect(got.map((row) => row.visit.key)).toEqual(['1', '5', '7'])
    expect(got.map((row) => row.bit)).toEqual(['IA 시행함', 'IA 시행', 'x'.repeat(499)])
  })

  it('AC-10701.5 · AC-10719.1: 우리 메모가 빈 진료만 빠지고 빈칸 표시([… 확인 …])가 남은 진료는 증거에 든다', () => {
    const visits = ['1', '2', '3', '4', '5'].map((key) => visit(key, '2026-11-03', ['KK090'], 'IA 시행'))
    const engine = fixed({ '1': 'IA 시행', '2': '  \n ', '3': '[좌우 확인] knee IA 시행', '4': 'IA [약 확인: 하이알]', '5': 'LA358 [코드 확인: 새 처방]' })
    expect(evidenceVisits(month(visits), neutralPhrases(), [], engine).map((row) => row.visit.key)).toEqual(['1', '3', '4', '5'])
  })

  it('AC-10701.5: 그 진료 코드에 닿는 마지막 바뀐 날 이후 진료만 증거다(그날 진료와 그 전은 옛 설정으로 만든 메모)', () => {
    const changes: Change[] = [
      { id: 'c1', at: '2026-11-10', who: 'auto', kind: 'line', label: '처방 문구', what: 'KK090 IA', before: '', after: '', edits: [{ path: '/CODEMAP/KK090/memo', after: 'IA 시행' }] },
      { id: 'c2', at: '2026-11-02', who: 'auto', kind: 'line', label: '처방 문구', what: 'KK062', before: '', after: '', edits: [{ path: '/CODEMAP/KK062/memo', after: 'TS' }], undone: '2026-11-15' },
    ]
    const visits = [
      visit('1', '2026-11-09', ['KK090'], 'IA 시행'),
      visit('2', '2026-11-10', ['KK090'], 'IA 시행'),
      visit('3', '2026-11-11', ['kk090'], 'IA 시행'),
      visit('4', '2026-11-15', ['KK062'], 'IA 시행'),
      visit('5', '2026-11-16', ['KK062'], 'IA 시행'),
      visit('6', '2026-11-05', ['LA358'], 'IA 시행'),
    ]
    const got = evidenceVisits(month(visits), neutralPhrases(), changes, fixed(ours(['1', '2', '3', '4', '5', '6'])))
    expect(got.map((row) => row.visit.key)).toEqual(['3', '5', '6'])
  })

  it('AC-10701.5: 함께 쓰는 칸의 바뀜은 모든 진료에 닿는다', () => {
    const changes: Change[] = [{ id: 'c1', at: '2026-11-10', who: 'hand', via: 'settings', kind: 'shape', label: '글 모양', what: 'main', before: '', after: '', edits: [{ path: '/TPL/main', before: '{시술}', after: '{시술} 시행' }] }]
    const visits = [visit('1', '2026-11-09', ['LA358'], 'MBB'), visit('2', '2026-11-12', ['LA358'], 'MBB')]
    expect(evidenceVisits(month(visits), neutralPhrases(), changes, fixed(ours(['1', '2'], 'MBB'))).map((row) => row.visit.key)).toEqual(['2'])
  })

  it('AC-10701.5: 잰 기간 두 끝은 불러온 차트 기간(ClaimMonth.period)의 두 끝이다', () => {
    expect(evidenceRange(month([]))).toEqual({ from: '2026-11-01', to: '2026-11-30' })
  })
})

describe('AC-10702.1 재기', () => {
  it('AC-10702.1: measure는 { visits: 증거 수, same: normMemo가 비트 메모와 같은 수 }다', () => {
    const visits = [visit('1', '2026-11-03', ['KK090'], 'IA 시행 '), visit('2', '2026-11-03', ['KK090'], 'IA 시행함'), visit('3', '2026-11-03', ['KK062'], '건초내주사  시행')]
    expect(measure(neutralPhrases(), ev(visits), reading(visits))).toEqual({ visits: 3, same: 2 })
    expect(measure(neutralPhrases(), [], reading(visits))).toEqual({ visits: 0, same: 0 })
  })

  it('AC-10702.1: groupSame은 시술 코드 모음(대문자, 정렬, +로 이음)마다 같음 수다', () => {
    const visits = [
      visit('1', '2026-11-03', ['KK062', 'KK090'], 'IA 시행\n건초내주사 시행'),
      visit('2', '2026-11-03', ['kk090', 'KK062'], '다름'),
      visit('3', '2026-11-03', ['LA358'], 'MBB 시행'),
      visit('4', '2026-11-03', ['AA157'], '진찰 시행'),
    ]
    const p = neutralPhrases()
    p.CODEMAP.AA157 = { n: '진찰', k: 'skip', rg: null }
    const got = groupSame(p, ev(visits), reading(visits))
    expect(got.get('KK062+KK090')).toEqual({ visits: 2, same: 0 })
    expect(got.get('LA358')).toEqual({ visits: 1, same: 1 })
    expect(got.get('')).toEqual({ visits: 1, same: 1 })
  })

  it("AC-10702.1: 시술 코드는 CODEMAP에 줄이 있고 k가 'proc'이며 pendingReview가 아닌 코드다", () => {
    const p = neutralPhrases()
    p.CODEMAP.ZZ001 = { n: '새 시술', k: 'proc', rg: null, pendingReview: true }
    expect(procCodesOf(['kk090', 'KK090', 'ZZ001', 'ZZ404', 'LA358'], p)).toEqual(['KK090', 'LA358'])
  })
})

describe('AC-10702.2~.6 gate — 재 보고 나아질 때만 넣는다', () => {
  // KK090 6번: 우리 'IA 시행' · 비트 'IA 시행함'(고침) / KK062 4번: 우리와 비트가 같음 / LA358 4번: 비트 'MBB 시행함'
  const visits = [
    ...['1', '2', '3', '4', '5', '6'].map((key, i) => visit(key, '2026-11-03', ['KK090'], 'IA 시행함', { chart: `1000${i}` })),
    ...['7', '8', '9', '10'].map((key) => visit(key, '2026-11-04', ['KK062'], '건초내주사 시행')),
    ...['11', '12', '13', '14'].map((key) => visit(key, '2026-11-05', ['LA358'], 'MBB 시행함', { lines: ['허리 MBB'] })),
  ]
  const evidence = ev(visits)

  it('AC-10702.2: 넷을 다 맞는 후보만 넣고, 넣으면 바탕을 그 설정으로 바꾼 뒤 다음 후보를 잰다', async () => {
    const engine = reading(visits)
    const a = candidate('a', [{ path: '/CODEMAP/KK090/memo', after: 'IA 시행함' }], ['KK090'], { kind: 'code', codes: ['KK090'] })
    const b = candidate('b', [{ path: '/CODEMAP/KK090/memo', before: 'IA 시행함', after: 'IA 시행함.' }], ['KK090'], { kind: 'code', codes: ['KK090'] })
    const result = await gate({ base: neutralPhrases(), candidates: [a, b], evidence, engine, stop: () => false })
    if (result.stopped) throw new Error('멈추면 안 된다')
    expect(result.added.map((row) => row.id)).toEqual(['a'])
    expect(result.dropped).toEqual([{ id: 'b', why: 'worse' }])
    expect(result.before).toBe(4)
    expect(result.after).toBe(10)
    expect(result.visits).toBe(14)
    expect(result.phrases.CODEMAP.KK090.memo).toBe('IA 시행함')
    // b는 a를 얹은 설정 위에서 쟀다
    expect(engine.calls.some((p) => p.CODEMAP.KK090.memo === 'IA 시행함.')).toBe(true)
  })

  it('AC-10702.2: 받은 바탕 설정은 고치지 않는다', async () => {
    const base = neutralPhrases()
    const copy = JSON.parse(JSON.stringify(base))
    await gate({ base, candidates: [candidate('a', [{ path: '/CODEMAP/KK090/memo', after: 'IA 시행함' }], ['KK090'], { kind: 'code', codes: ['KK090'] })], evidence, engine: reading(visits), stop: () => false })
    expect(base).toEqual(copy)
  })

  it('AC-10702.2: 모양 후보는 그 칸 글이 우리 메모에 나오는 증거 진료로, 차트 말 후보는 그 낱말이 든 증거 진료로 자리 증거를 센다', async () => {
    // 'IA'가 나오는 증거 6번 → 넉넉함 · '허리'가 든 증거 4번(차트 말은 3번이면 넉넉함)
    const field = candidate('field', [{ path: '/CODEMAP/KK090/memo', after: 'IA 시행함' }], 'all', { kind: 'field', fieldText: 'IA' })
    const word = candidate('word', [{ path: '/CODEMAP/LA358/memo', after: 'MBB 시행함' }], ['LA358'], { kind: 'word', word: '허리' })
    const result = await gate({ base: neutralPhrases(), candidates: [field, word], evidence, engine: reading(visits), stop: () => false })
    if (result.stopped) throw new Error('멈추면 안 된다')
    expect(result.added.map((row) => row.id)).toEqual(['field', 'word'])
    expect(result.after).toBe(14)
  })

  it('AC-10702.3: 얹은 설정이 validatePhrases를 지나지 못하거나 overLearnLimit이 참이면 재지 않고 뺀다', async () => {
    const engine = reading(visits)
    const bad = candidate('bad', [{ path: '/TPL/없는칸', after: 'x' }], 'all', { kind: 'field', fieldText: 'IA' })
    const base = neutralPhrases()
    base.learned = Array.from({ length: 300 }, (_, i): LearnRule => ({
      id: `l${String(i).padStart(8, '0')}`,
      name: '학습',
      kind: 'replace',
      from: `옛 줄 ${i}`,
      to: `새 줄 ${i}`,
      after: '',
      when: { codes: ['LA247'], regions: [], chartWords: [], withCodes: [], doctors: [] },
      on: true,
      left: 0,
      made: '2026-11-01',
    }))
    const over = candidate('over', [{ path: '/learned/@l99999999', after: { ...base.learned[0], id: 'l99999999' } }], ['LA247'], { kind: 'code', codes: ['KK090'] })
    const result = await gate({ base, candidates: [bad, over], evidence, engine, stop: () => false })
    if (result.stopped) throw new Error('멈추면 안 된다')
    expect(result.added).toEqual([])
    expect(result.dropped).toEqual([
      { id: 'bad', why: 'invalid' },
      { id: 'over', why: 'invalid' },
    ])
    expect(engine.calls.some((p) => (p.learned?.length ?? 0) > 300 || Object.hasOwn(p.TPL, '없는칸'))).toBe(false)
  })

  it('AC-10702.4: 다수결로 맞아도 다른 시술 진료를 덜 맞게 하는 후보는 넣지 않는다(11-29 회귀)', async () => {
    // 같은 고침 6번(KK090 '…시행함')이지만 함께 쓰는 칸 main을 바꾸면 지금 같음인 KK062 진료 4개가 다름이 된다
    const engine = reading(visits)
    const base = neutralPhrases()
    const habit = candidate('habit', [{ path: '/TPL/main', before: base.TPL.main, after: '{시술} 시행함' }], ['KK090'], { kind: 'code', codes: ['KK090'] })
    const result = await gate({ base, candidates: [habit], evidence, engine, stop: () => false })
    if (result.stopped) throw new Error('멈추면 안 된다')
    expect(result.added).toEqual([])
    expect(result.dropped).toEqual([{ id: 'habit', why: 'worse' }])
    expect(result.phrases).toEqual(base)
    expect(result.after).toBe(result.before)
  })

  it('AC-10702.4: 전체 같음 수가 줄면 뺀다', async () => {
    const worse = candidate('worse', [{ path: '/CODEMAP/KK062/memo', after: 'TS 시행' }], ['KK062'], { kind: 'code', codes: ['KK062', 'KK090'] })
    const result = await gate({ base: neutralPhrases(), candidates: [worse], evidence, engine: reading(visits), stop: () => false })
    if (result.stopped) throw new Error('멈추면 안 된다')
    expect(result.dropped).toEqual([{ id: 'worse', why: 'worse' }])
  })

  it('AC-10702.5: stop()이 참이면 다음 후보로 가지 않고 stopped: true만 준다(넣은 후보 · 설정 없음)', async () => {
    const a = candidate('a', [{ path: '/CODEMAP/KK090/memo', after: 'IA 시행함' }], ['KK090'], { kind: 'code', codes: ['KK090'] })
    expect(await gate({ base: neutralPhrases(), candidates: [a], evidence, engine: reading(visits), stop: () => true })).toEqual({ stopped: true })
  })

  it('AC-10702.5: 후보마다 한 번 쉬어(await) 다른 일이 끼어들 틈을 준다', async () => {
    let flag = false
    const a = candidate('a', [{ path: '/CODEMAP/KK090/memo', after: 'IA 시행함' }], ['KK090'], { kind: 'code', codes: ['KK090'] })
    const b = candidate('b', [{ path: '/CODEMAP/LA358/memo', after: 'MBB 시행함' }], ['LA358'], { kind: 'code', codes: ['KK090'] })
    const running = gate({ base: neutralPhrases(), candidates: [a, b], evidence, engine: reading(visits), stop: () => flag })
    setTimeout(() => {
      flag = true
    }, 0)
    expect(await running).toEqual({ stopped: true })
  })

  it('AC-10702.6: 증거 메모를 한 글자도 바꾸지 않는 후보와 자리 증거가 4번뿐인 후보는 넣지 않는다', async () => {
    const engine = reading(visits)
    const spy = vi.fn(engine.render)
    // 이번 기간에 안 나온 코드의 틀 — 바뀜 없음 (자리 증거는 넉넉함: 'IA'가 나오는 증거 6번)
    const unseen = candidate('unseen', [{ path: '/CODEMAP/LA247/memo', after: 'SSNB 시행함' }], ['LA247'], { kind: 'field', fieldText: 'IA' })
    // LA358 진료 4번을 모두 맞게 하지만 자리 증거 4번 — 증거 적음
    const thin = candidate('thin', [{ path: '/CODEMAP/LA358/memo', after: 'MBB 시행함' }], ['LA358'], { kind: 'code', codes: ['LA358'] })
    const result = await gate({ base: neutralPhrases(), candidates: [unseen, thin], evidence, engine: { ...engine, render: spy }, stop: () => false })
    if (result.stopped) throw new Error('멈추면 안 된다')
    expect(result.added).toEqual([])
    expect(result.dropped).toEqual([
      { id: 'unseen', why: 'nochange' },
      { id: 'thin', why: 'thin' },
    ])
    expect(result.after).toBe(result.before)
    expect(result.phrases).toEqual(neutralPhrases())
  })

  it('AC-10702.6: 차트 말 후보는 낱말이 든 증거 진료 3번이면 넉넉하고 2번이면 증거 적음이다', async () => {
    const two = visits.map((v) => (['11', '12'].includes(v.key) ? { ...v, lines: ['손목 TS'] } : v))
    const word = candidate('word', [{ path: '/CODEMAP/LA358/memo', after: 'MBB 시행함' }], ['LA358'], { kind: 'word', word: '손목' })
    const result = await gate({ base: neutralPhrases(), candidates: [word], evidence: ev(two), engine: reading(two), stop: () => false })
    if (result.stopped) throw new Error('멈추면 안 된다')
    expect(result.dropped).toEqual([{ id: 'word', why: 'thin' }])
  })

  it('AC-10702.2: 후보를 얹을 때는 setAt으로 칸 고침을 쓴다', async () => {
    const a = candidate('a', [{ path: '/CODEMAP/KK090/memo', after: 'IA 시행함' }], ['KK090'], { kind: 'code', codes: ['KK090'] })
    const result = await gate({ base: neutralPhrases(), candidates: [a], evidence, engine: reading(visits), stop: () => false })
    if (result.stopped) throw new Error('멈추면 안 된다')
    expect(result.phrases).toEqual(setAt(neutralPhrases(), '/CODEMAP/KK090/memo', 'IA 시행함'))
  })
})
