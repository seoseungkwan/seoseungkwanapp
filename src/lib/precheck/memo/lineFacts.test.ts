import { describe, expect, it } from 'vitest'
import type { RxLine, Visit } from '@/types/precheck'
import { createMemoEngine, fullText, ourClinicPhrases, prepareVisit, type Phrases } from './index'

// 줄 정보 lineFacts(claim-memo-tune REQ-9405, design.md 3-3): 메모 줄마다 그 줄의 처방 코드와 부위. 메모 글은 바꾸지 않는다. 차트 글은 지어낸 값이다

const NO_TABLES = {}
const rx = (code: string, qty: number | null = 1): RxLine => ({ code, name: code, qty, benefit: true, pay: '급여' })
const visit = (lines: string[], rows: RxLine[]): Visit => ({ key: 't1', chart: '900001', date: '2026-11-20', month: '2026-11', name: '가상환자01', lines, hints: lines.map(() => null), rx: rows, dx: [], memosInBit: [] })
const facts = (lines: string[], rows: RxLine[], p: Phrases = ourClinicPhrases()) => createMemoEngine(p, NO_TABLES).lineFacts(visit(lines, rows))
const memo = (lines: string[], rows: RxLine[], p: Phrases = ourClinicPhrases()) => fullText(prepareVisit(visit(lines, rows), p, NO_TABLES), p, NO_TABLES)
const NONE = { codes: [], regions: [] }

describe('REQ-9405 줄 정보 — 그 줄의 처방 코드와 부위', () => {
  it('AC-9405.1(줄 정보 재료): 처방 LA358·KK090, 허리·무릎 진료면 MBB 줄은 LA358·허리, IA 줄은 KK090·무릎이고 사유 줄은 빈 정보다', () => {
    const lines = ['L-spine pain', 'MBB L 4,5 Rt', 'Rt knee IA']
    const rows = [rx('LA358'), rx('KK090'), rx('A19')]
    const out = memo(lines, rows).split('\n').filter((line) => line.trim())
    const got = facts(lines, rows)
    expect(got.map((fact) => fact.line)).toEqual(out)
    expect(got.slice(0, 2)).toEqual([
      { line: '◈MBB L 4,5 Rt', codes: ['LA358'], regions: ['lumbar'] },
      { line: '◈IA injection of - knee(dexa)', codes: ['KK090'], regions: ['knee'] },
    ])
    expect(got.slice(2).map(({ codes, regions }) => ({ codes, regions }))).toEqual([NONE])
  })

  it('AC-9405.1(줄 정보 재료): 목+어깨 묶음 줄은 두 부위를 갖고 코드는 그 줄 시술 코드다', () => {
    expect(facts(['neck pain', 'C-MBB 5,6 Rt', 'Rt shoulder SSNB'], [rx('LA358'), rx('LA247')])).toEqual([
      { line: '◈MBB C 5,6 Rt', codes: ['LA358'], regions: ['cervical', 'shoulder'] },
      { line: '◈Rt shoulder SSNB', codes: ['LA247'], regions: ['cervical', 'shoulder'] },
    ])
  })

  it('AC-9405.1(줄 정보 재료): 건초내주사 줄은 고른 부위(손가락은 손), [부위 확인] 줄은 부위가 없다', () => {
    expect(facts(['Rt knee pain', 'Rt 3rd finger TS'], [rx('KK062'), rx('A19')])).toEqual([{ line: '◈3rd finger 건초내주사 시행(dexa)', codes: ['KK062'], regions: ['hand'] }])
    expect(facts(['Rt knee pain', 'Rt shoulder pain'], [rx('KK090')])).toEqual([{ line: '◈IA injection of - [부위 확인]', codes: ['KK090'], regions: [] }])
  })

  it('AC-9405.1(줄 정보 재료): 차트 연골주사 줄은 그 묶음 부위와 KK090이다', () => {
    expect(facts(['Rt knee OA', 'Rt knee 아라간'], [rx('KK090'), rx('A49')])).toEqual([{ line: '◈우측 슬관절 강내 연골주사 [회차 확인]', codes: ['KK090'], regions: ['knee'] }])
  })

  it('AC-9405.1(줄 정보 재료): 따로 한 줄 약(◈약:)은 그 시술 줄 정보, 확인 표시 줄은 빈 정보다', () => {
    const own = ourClinicPhrases()
    own.procedureDrugs.LA358 = { 덱사: { use: 'include', place: 'ownLine' } }
    expect(facts(['L-spine pain', 'MBB L 4,5 Rt'], [rx('LA358'), rx('A19')], own)).toEqual([
      { line: '◈MBB L 4,5 Rt', codes: ['LA358'], regions: ['lumbar'] },
      { line: '◈약: 덱사', codes: ['LA358'], regions: ['lumbar'] },
    ])
    expect(facts(['L-spine pain', 'MBB L 4,5 Rt'], [rx('LA358'), rx('A19'), rx('ZZ999')])).toEqual([
      { line: '◈MBB L 4,5 Rt', codes: ['LA358'], regions: ['lumbar'] },
      { line: '[코드 확인: ZZ999]', ...NONE },
    ])
  })

  it('AC-9405.1(줄 정보 재료): 줄 순서(memoRules.order)로 줄이 옮겨도 줄 정보가 그 줄을 따라간다', () => {
    const p = ourClinicPhrases()
    p.memoRules = { ...p.memoRules, order: { KK090: 1 } }
    const got = facts(['L-spine pain', 'MBB L 4,5 Rt', 'Rt knee IA'], [rx('LA358'), rx('KK090')], p)
    expect(got.slice(0, 2)).toEqual([
      { line: '◈IA injection of - knee', codes: ['KK090'], regions: ['knee'] },
      { line: '◈MBB L 4,5 Rt', codes: ['LA358'], regions: ['lumbar'] },
    ])
  })

  it('AC-9405.1(줄 정보 재료): 레벨 붙여 쓰기·좌우 표기 뒤의 마지막 글 줄이다', () => {
    const p = ourClinicPhrases()
    p.TPL.levelTight = true
    p.TPL.sideStyle = 'upper'
    const out = memo(['L-spine pain', 'MBB L 4,5 Rt'], [rx('LA358')], p)
    expect(out).toBe('◈MBB L4,5 RT')
    expect(facts(['L-spine pain', 'MBB L 4,5 Rt'], [rx('LA358')], p)).toEqual([{ line: out, codes: ['LA358'], regions: ['lumbar'] }])
  })

  it('AC-9405.3: 문장 모드(TPL.sentence)·한 줄 모드(lineJoin oneLine)면 줄 정보가 없다(진료 전체로 본다)', () => {
    const sentence = ourClinicPhrases()
    sentence.TPL.sentence = '{좌우} {시술목록} 시행함'
    const oneLine = ourClinicPhrases()
    oneLine.TPL.lineJoin = 'oneLine'
    for (const p of [sentence, oneLine]) expect(facts(['L-spine pain', 'MBB L 4,5 Rt', 'Rt knee IA'], [rx('LA358'), rx('KK090')], p)).toEqual([])
  })

  it('AC-9414.1: 줄 정보를 불러도 메모 글은 한 글자도 같다', () => {
    const p = ourClinicPhrases()
    const lines = ['L-spine pain', 'MBB L 4,5 Rt', 'Rt knee IA']
    const rows = [rx('LA358'), rx('KK090'), rx('A19')]
    const engine = createMemoEngine(p, NO_TABLES)
    const v = engine.prepareVisit(visit(lines, rows))
    const before = engine.fullText(v)
    engine.lineFacts(v)
    expect(engine.fullText(v)).toBe(before)
    expect(before).toBe(memo(lines, rows))
  })
})
