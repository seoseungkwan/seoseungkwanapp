import { describe, expect, it } from 'vitest'
import type { DxLine, RxLine, Visit } from '@/types/precheck'
import { learningChanged, settingsChanged, type SettingsBundle } from '@/lib/precheck/settingsChanged'
import { createMemoEngine, defaultPhrases, fullText, neutralPhrases, ourClinicPhrases, prepareVisit, SITE_FALLBACK, type MemoCode, type Phrases, type SiteWord } from './index'

// 부위로 알아볼 차트 말(TPL.siteWords)·건초내주사 부위마다 한 줄(TPL.tsEach) (claim-memo-tune REQ-9420, design.md 14절).
// '예 문구'는 우리 의원 문구에 운영 같은 틀(TPL.ts·TPL.iaEtc의 {영문방향})과 IA·건초내주사 줄 좌우 켬을 얹은 것이다. 차트·처방·진단은 모두 지어낸 값이다

const NO_TABLES = {}
const rx = (code: string, qty: number | null = 1): RxLine => ({ code, name: code, qty, benefit: true, pay: '급여' })
const dx = (c: string, n: string): DxLine => ({ c, n, m: false, s: '', d: '', t: '' })
const visit = (lines: string[], rows: RxLine[], dxs: DxLine[] = []): Visit => ({ key: 't1', chart: '900001', date: '2026-11-20', month: '2026-11', name: '가상환자01', lines, hints: lines.map(() => null), rx: rows, dx: dxs, memosInBit: [] })

/** 예 문구(requirements.md REQ-9420 머리 글): ourClinicPhrases() + TPL.ts·TPL.iaEtc 방향 칸 틀 + memoRules.iaSide 켬. siteWords·tsEach는 주면 얹는다 */
const example = (siteWords?: SiteWord[], tsEach?: boolean): Phrases => {
  const p = ourClinicPhrases()
  p.TPL.ts = '{영문방향} {부위}  건초내주사 시행{약제}'
  p.TPL.iaEtc = 'IA inject of joint- {영문방향} {부위}{약제}'
  p.memoRules = { ...p.memoRules, iaSide: true }
  if (siteWords !== undefined) p.TPL.siteWords = siteWords
  if (tsEach !== undefined) p.TPL.tsEach = tsEach
  return p
}
/** 코드표에 {부위} 틀을 쓰는 지어낸 처방코드 X9001을 더한 예 문구 */
const withSiteCode = (siteWords?: SiteWord[], tsEach?: boolean): Phrases => {
  const p = example(siteWords, tsEach)
  p.CODEMAP.X9001 = { n: '시술엑스', k: 'note', rg: null, memo: '{부위} 시술엑스 시행' } as MemoCode
  return p
}
const memo = (lines: string[], rows: RxLine[], p: Phrases, dxs: DxLine[] = []) => fullText(prepareVisit(visit(lines, rows, dxs), p, NO_TABLES), p, NO_TABLES)
const tsChoices = (lines: string[], rows: RxLine[], p: Phrases, dxs: DxLine[] = []) => createMemoEngine(p, NO_TABLES).tsHoleChoices(visit(lines, rows, dxs))
const holes = (lines: string[], rows: RxLine[], p: Phrases, dxs: DxLine[] = []) => createMemoEngine(p, NO_TABLES).siteChoices(visit(lines, rows, dxs))
const facts = (lines: string[], rows: RxLine[], p: Phrases) => createMemoEngine(p, NO_TABLES).lineFacts(visit(lines, rows))
const rxOut = (lines: string[], rows: RxLine[], p: Phrases) => createMemoEngine(p, NO_TABLES).rxLines(prepareVisit(visit(lines, rows), p, NO_TABLES))
/** 글에서 그 말이 든 줄들 */
const lineWith = (out: string, word: string) => out.split('\n').filter((line) => line.includes(word))

/** 원장 차트(requirements.md REQ-9420 머리 글): 처방 KK062 수량 2 · LA358 수량 1 · A21(트리암, 메모 글 triam) 수량 1 */
const OWNER = ['Rt SSNB ANB 건초내주사', 'Rt FNB SNB 건초내주사', 'MBB L4,5,S1 both']
const OWNER_RX = [rx('KK062', 2), rx('LA358'), rx('A21')]
/** 2부위 사유 문장(지금 그대로) */
const REASON = ourClinicPhrases().TPL.ia2 as string
const FNB_KNEE: SiteWord = { codes: ['KK062'], word: 'FNB', site: 'knee' }
const SNB_KNEE: SiteWord = { codes: ['KK062'], word: 'SNB', site: 'knee' }
const OWNER_NOW = `◈MBB L4,5,S1 both\n◈both shoulder 건초내주사 시행(triam)\n\n${REASON}`
const OWNER_TWO = `◈MBB L4,5,S1 both\n◈Rt shoulder 건초내주사 시행(triam)\n◈Rt knee 건초내주사 시행(triam)\n\n${REASON}`
/** 메모에 차트 말을 옮기지 않았는지(AC-9420.4) */
const noChartWords = (out: string) => {
  for (const bad of ['knee SNB', 'knee FNB SNB', 'knee knee', 'Rt knee, Rt knee', 'knee FNB']) expect(out, bad).not.toContain(bad)
}

describe('REQ-9420 줄이 없으면 지금 그대로', () => {
  it('AC-9420.1: 예 문구에 siteWords·tsEach가 없으면 원장 차트 메모가 지금과 한 글자도 같다', () => {
    const p = example()
    expect(p.TPL.splitEach).toBe(true)
    expect(memo(OWNER, OWNER_RX, p)).toBe(OWNER_NOW)
  })

  it('AC-9420.1: siteWords 빈 목록·tsEach 거짓도 칸이 없을 때와 같다', () => {
    expect(memo(OWNER, OWNER_RX, example([], false))).toBe(OWNER_NOW)
    expect(memo(OWNER, OWNER_RX, example([]))).toBe(OWNER_NOW)
    expect(memo(OWNER, OWNER_RX, example(undefined, false))).toBe(OWNER_NOW)
  })

  it('AC-9420.1: 줄이 있어도 그 처방코드가 그날 부위를 찾지 않으면 지금과 같다', () => {
    expect(memo(OWNER, OWNER_RX, example([{ codes: ['ZZ001'], word: 'FNB', site: 'knee' }]))).toBe(OWNER_NOW)
    expect(memo(OWNER, OWNER_RX, example([{ codes: ['KK090'], word: 'FNB', site: 'knee' }]))).toBe(OWNER_NOW)
  })

  it.each([
    ['원장 차트', OWNER, OWNER_RX],
    ['건초 말 줄 둘', ['Lt knee pain', 'Rt wrist TS', 'Lt knee TS'], [rx('KK062', 2)]],
    ['빈칸 둘', ['Rt elbow TS', 'Lt knee TS', 'Rt wrist TS'], [rx('KK062', 2)]],
    ['손가락', ['Rt wrist TS', 'Lt 3rd finger trigger finger'], [rx('KK062', 2)]],
    ['IA 두 부위', ['Rt knee IA', 'Lt shoulder IA'], [rx('KK090', 2)]],
    ['IA 빈칸', ['Rt knee pain', 'Rt shoulder pain'], [rx('KK090')]],
    ['연골주사 날 IA', ['Rt knee 아라간 2차', 'Lt knee IA triam'], [rx('KK090', 2), rx('A49'), rx('A21')]],
    ['{부위} 코드', ['Rt knee pain', 'Lt shoulder pain'], [rx('X9001', 2)]],
    ['MBB·IA', ['L-spine pain', 'MBB L 4,5 Rt', 'Rt knee IA'], [rx('LA358'), rx('KK090'), rx('A19')]],
  ] as [string, string[], RxLine[]][])('AC-9420.1 AC-9420.17: %s — 빈 목록·거짓 칸, 받지 않는 코드의 줄은 메모·줄 정보·빈칸 후보가 칸 없을 때와 같다', (_name, lines, rows) => {
    const base = withSiteCode()
    for (const p of [withSiteCode([], false), withSiteCode(undefined, false), withSiteCode([{ codes: ['ZZ001'], word: 'pain', site: 'knee' }])]) {
      expect(memo(lines, rows, p)).toBe(memo(lines, rows, base))
      expect(facts(lines, rows, p)).toEqual(facts(lines, rows, base))
      expect(holes(lines, rows, p)).toEqual(holes(lines, rows, base))
      expect(rxOut(lines, rows, p)).toEqual(rxOut(lines, rows, base))
    }
  })
})

describe('REQ-9420 건초내주사 부위마다 한 줄(TPL.tsEach)', () => {
  it("AC-9420.2: 줄 'KK062 · FNB → 무릎'과 tsEach 켬이면 원장 차트 건초내주사 줄이 어깨 줄·무릎 줄 둘이다(차트 차례, 줄마다 좌우·약, 수량 both 없음)", () => {
    const out = memo(OWNER, OWNER_RX, example([FNB_KNEE], true))
    expect(out).toBe(OWNER_TWO)
    expect(lineWith(out, '건초내주사')).toEqual(['◈Rt shoulder 건초내주사 시행(triam)', '◈Rt knee 건초내주사 시행(triam)'])
    noChartWords(out)
  })

  it("AC-9420.2: 줄 'KK062 · SNB → 무릎'을 더해도 같은 글이다", () => {
    const out = memo(OWNER, OWNER_RX, example([FNB_KNEE, SNB_KNEE], true))
    expect(out).toBe(OWNER_TWO)
    noChartWords(out)
  })

  it('AC-9420.3: tsEach가 없거나 거짓이면 건초내주사 줄은 쓴 부위 둘을 쉼표로 잇는 한 줄이다', () => {
    const one = `◈MBB L4,5,S1 both\n◈Rt shoulder, knee 건초내주사 시행(triam)\n\n${REASON}`
    expect(memo(OWNER, OWNER_RX, example([FNB_KNEE]))).toBe(one)
    expect(memo(OWNER, OWNER_RX, example([FNB_KNEE], false))).toBe(one)
    expect(memo(OWNER, OWNER_RX, example([FNB_KNEE, SNB_KNEE]))).toBe(one)
  })

  it('AC-9420.3: tsEach 켬이고 줄이 없으면 원장 차트는 쓴 부위가 하나라 나누지 않는다(AC-9420.1과 같음)', () => {
    expect(memo(OWNER, OWNER_RX, example(undefined, true))).toBe(OWNER_NOW)
    expect(memo(OWNER, OWNER_RX, example([], true))).toBe(OWNER_NOW)
  })

  it("AC-9420.3: tsEach 켬이면 줄이 없어도 쓴 부위가 둘 이상인 건초내주사 줄은 나눈다('Rt wrist TS'·'Lt knee TS', 수량 2, 약 없음)", () => {
    const lines = ['Rt wrist TS', 'Lt knee TS']
    expect(memo(lines, [rx('KK062', 2)], example(undefined, true))).toBe('◈Rt wrist 건초내주사 시행\n◈Lt knee 건초내주사 시행')
    expect(memo(lines, [rx('KK062', 2)], example())).toBe('◈Rt wrist, Lt knee 건초내주사 시행')
  })

  it('AC-9420.3: [부위 확인]이 남은 건초내주사 줄은 tsEach 켬이어도 한 줄이다', () => {
    const lines = ['Rt elbow TS', 'Lt knee TS', 'Rt wrist TS']
    expect(memo(lines, [rx('KK062', 2)], example(undefined, true))).toBe('◈[부위 확인], [부위 확인] 건초내주사 시행')
    expect(memo(['Rt SSNB ANB 건초내주사', 'Rt FNB SNB 건초내주사'], [rx('KK062'), rx('A21')], example([FNB_KNEE], true))).toBe('◈[부위 확인] 건초내주사 시행(triam)')
  })

  it('AC-9420.3: IA(KK090)·{부위} 처방코드 줄은 tsEach와 상관없이 한 줄이다', () => {
    expect(memo(['Rt knee IA', 'Lt shoulder IA'], [rx('KK090', 2)], example(undefined, true))).toBe('◈IA inject of joint- Rt knee, Lt shoulder')
    expect(memo(['Rt knee pain', 'Lt shoulder pain'], [rx('X9001', 2)], withSiteCode(undefined, true))).toBe('◈Rt knee, Lt shoulder 시술엑스 시행')
    const both = { codes: ['KK090', 'X9001'], word: 'FNB', site: 'knee' }
    expect(memo(['Rt FNB IA', 'Lt shoulder IA'], [rx('KK090', 2)], example([both], true))).toBe('◈IA inject of joint- Rt knee, Lt shoulder')
  })
})

describe('REQ-9420 부위로 알아볼 차트 말 — 메모에는 부위 이름만', () => {
  const RX1 = [rx('KK062'), rx('A21')]

  it("AC-9420.4: 줄 'KK062 · FNB → 무릎', 차트 'Rt FNB SNB 건초내주사'(수량 1)면 'Rt knee'다", () => {
    const out = memo(['Rt FNB SNB 건초내주사'], RX1, example([FNB_KNEE]))
    expect(out).toBe('◈Rt knee 건초내주사 시행(triam)')
    noChartWords(out)
  })

  it('AC-9420.4: 무릎 말이 둘(FNB·SNB)이거나 엔진 부위 말 knee와 함께여도 부위 하나라 같은 글이다', () => {
    for (const [lines, rows] of [
      [['Rt FNB SNB 건초내주사'], [FNB_KNEE, SNB_KNEE]],
      [['Rt knee FNB SNB 건초내주사'], [FNB_KNEE]],
      [['Rt knee FNB SNB 건초내주사'], [FNB_KNEE, SNB_KNEE]],
    ] as [string[], SiteWord[]][]) {
      const out = memo(lines, RX1, example(rows))
      expect(out, lines[0]).toBe('◈Rt knee 건초내주사 시행(triam)')
      noChartWords(out)
    }
  })

  it('AC-9420.4: 줄이 없으면 지금처럼 [부위 확인]이고 후보가 없다', () => {
    expect(memo(['Rt FNB SNB 건초내주사'], RX1, example())).toBe('◈[부위 확인] 건초내주사 시행(triam)')
    expect(tsChoices(['Rt FNB SNB 건초내주사'], RX1, example())).toEqual([])
  })

  it("AC-9420.5: 메모에 쓸 글이 있으면 그 글 그대로다('무릎' → 'Rt 무릎', 'knee SNB' → 'Rt knee SNB')", () => {
    expect(memo(['Rt FNB SNB 건초내주사'], RX1, example([{ ...FNB_KNEE, text: '무릎' }]))).toBe('◈Rt 무릎 건초내주사 시행(triam)')
    expect(memo(['Rt FNB SNB 건초내주사'], RX1, example([{ ...FNB_KNEE, text: 'knee SNB' }]))).toBe('◈Rt knee SNB 건초내주사 시행(triam)')
  })

  it('AC-9420.5: 같은 부위의 줄이 둘 이상 맞으면 표에서 맨 위의 맞은 줄이 글을 정한다(그 줄 글이 비면 영어 이름)', () => {
    const lower = { ...SNB_KNEE, text: 'knee SNB' }
    expect(memo(['Rt FNB SNB 건초내주사'], RX1, example([{ ...FNB_KNEE, text: '무릎' }, lower]))).toBe('◈Rt 무릎 건초내주사 시행(triam)')
    expect(memo(['Rt FNB SNB 건초내주사'], RX1, example([FNB_KNEE, lower]))).toBe('◈Rt knee 건초내주사 시행(triam)')
    expect(memo(['Rt SNB 건초내주사'], RX1, example([{ ...FNB_KNEE, text: '무릎' }, lower]))).toBe('◈Rt knee SNB 건초내주사 시행(triam)')
  })

  it('AC-9420.5: 엔진 부위 말만 맞은 부위는 줄에 글이 있어도 부위 영어 이름이다', () => {
    expect(memo(['Rt knee 건초내주사'], RX1, example([{ ...FNB_KNEE, text: '무릎' }]))).toBe('◈Rt knee 건초내주사 시행(triam)')
  })

  it("AC-9420.5: 글이 없는 줄은 부위 영어 이름(RG_EN: 목 neck, 팔 arm)이고 '부위 영어 표기'(TPL.siteNames)는 쓰지 않는다", () => {
    const p = withSiteCode([
      { codes: ['X9001'], word: 'FNB', site: 'cervical' },
      { codes: ['X9001'], word: 'ANB', site: 'upper' },
      { codes: ['X9001'], word: 'SNB', site: 'knee' },
    ])
    p.TPL.siteNames = { ...SITE_FALLBACK, knee: 'KNEE' }
    expect(memo(['Rt FNB block'], [rx('X9001')], p)).toBe('◈Rt neck 시술엑스 시행')
    expect(memo(['Rt ANB block'], [rx('X9001')], p)).toBe('◈Rt arm 시술엑스 시행')
    expect(memo(['Rt SNB block'], [rx('X9001')], p)).toBe('◈Rt knee 시술엑스 시행')
  })
})

describe('REQ-9420 줄을 쓰는 처방코드', () => {
  it("AC-9420.6: 줄 'KK062 · FNB → 무릎'만 있으면 IA 줄(KK090)은 지금처럼 [부위 확인]이고 후보가 없다", () => {
    const p = example([FNB_KNEE])
    expect(memo(['Rt FNB IA'], [rx('KK090')], p)).toBe('◈IA inject of joint- [부위 확인]')
    expect(holes(['Rt FNB IA'], [rx('KK090')], p)).toEqual([{ code: 'KK090', choices: [] }])
  })

  it("AC-9420.6: 줄 'KK090 · FNB → 무릎'만 있으면 원장 차트 건초내주사 줄은 tsEach 켬이어도 지금 그대로다", () => {
    expect(memo(OWNER, OWNER_RX, example([{ codes: ['KK090'], word: 'FNB', site: 'knee' }], true))).toBe(OWNER_NOW)
  })

  it("AC-9420.6: 처방코드가 둘인 줄 'KK062, KK090 · FNB → 무릎'은 두 처방 줄 모두에 쓴다", () => {
    const p = example([{ codes: ['KK062', 'KK090'], word: 'FNB', site: 'knee' }], true)
    expect(memo(['Rt FNB IA'], [rx('KK090')], p)).toBe('◈IA inject of joint- Rt knee')
    expect(memo(OWNER, OWNER_RX, p)).toBe(OWNER_TWO)
  })

  it('AC-9420.6: 줄 처방코드는 대소문자를 가리지 않는다(kk062도 KK062)', () => {
    expect(memo(OWNER, OWNER_RX, example([{ codes: ['kk062'], word: 'FNB', site: 'knee' }], true))).toBe(OWNER_TWO)
    expect(memo(['Rt FNB IA'], [rx('KK090')], example([{ codes: ['Kk090'], word: 'FNB', site: 'knee' }]))).toBe('◈IA inject of joint- Rt knee')
  })

  it("AC-9420.7: 줄 'KK090 · FNB → 무릎', 차트 'Rt FNB IA'(수량 1)면 IA 줄이 'Rt knee'다", () => {
    const p = example([{ codes: ['KK090'], word: 'FNB', site: 'knee' }])
    expect(memo(['Rt FNB IA'], [rx('KK090')], p)).toBe('◈IA inject of joint- Rt knee')
    expect(holes(['Rt FNB IA'], [rx('KK090')], p)).toEqual([])
  })

  it('AC-9420.7: 연골주사 날 일반 IA 줄(KK090 부위 찾기)도 같은 줄을 쓴다', () => {
    const lines = ['Rt knee 아라간 2차', 'Rt FNB IA triam']
    const rows = [rx('KK090', 2), rx('A49'), rx('A21')]
    expect(lineWith(memo(lines, rows, example()), 'IA inject')).toEqual(['◈IA inject of joint- [부위 확인](triam)'])
    expect(lineWith(memo(lines, rows, example([{ codes: ['KK090'], word: 'FNB', site: 'knee' }])), 'IA inject')).toEqual(['◈IA inject of joint- Rt knee(triam)'])
  })

  it("AC-9420.7: 틀에 {부위}가 든 처방코드 X9001, 차트 'Rt FNB block'은 줄이 없으면 [부위 확인], 줄 'X9001 · FNB → 무릎'이 있으면 'Rt knee'다", () => {
    expect(memo(['Rt FNB block'], [rx('X9001')], withSiteCode())).toBe('◈[부위 확인] 시술엑스 시행')
    expect(memo(['Rt FNB block'], [rx('X9001')], withSiteCode([{ codes: ['X9001'], word: 'FNB', site: 'knee' }]))).toBe('◈Rt knee 시술엑스 시행')
    // X9001 줄은 KK090 줄에 쓰지 않는다
    const out = memo(['Rt FNB block'], [rx('X9001'), rx('KK090')], withSiteCode([{ codes: ['X9001'], word: 'FNB', site: 'knee' }]))
    expect(out).toBe('◈Rt knee 시술엑스 시행\n\n◈IA inject of joint- [부위 확인]')
  })
})

describe('REQ-9420 차트 말 찾기', () => {
  const RX1 = [rx('KK062'), rx('A21')]
  const fnb = () => example([FNB_KNEE])
  const korean = () => example([{ codes: ['KK062'], word: '오금', site: 'knee' }])

  it("AC-9420.8: 대소문자 없이 낱말로 찾는다('rt fnb 건초내주사'는 맞고 'FNBX 건초내주사'는 맞지 않는다)", () => {
    expect(memo(['rt fnb 건초내주사'], RX1, fnb())).toBe('◈Rt knee 건초내주사 시행(triam)')
    expect(memo(['Rt FNBX 건초내주사'], RX1, fnb())).toBe('◈[부위 확인] 건초내주사 시행(triam)')
    expect(memo(['Rt XFNB 건초내주사'], RX1, fnb())).toBe('◈[부위 확인] 건초내주사 시행(triam)')
  })

  it("AC-9420.8: 차트 사전이 FNB로 바꾸는 '대퇴신경차단술 건초내주사'도 맞는다", () => {
    expect(memo(['대퇴신경차단술 건초내주사'], [rx('KK062')], example())).toBe('◈[부위 확인] 건초내주사 시행')
    expect(memo(['대퇴신경차단술 건초내주사'], [rx('KK062')], fnb())).toBe('◈knee 건초내주사 시행')
  })

  it('AC-9420.8: 한글이 든 말은 그대로 찾는다(앞뒤에 글자가 붙어도)', () => {
    expect(memo(['Rt 오금건초내주사'], RX1, example())).toBe('◈[부위 확인] 건초내주사 시행(triam)')
    expect(memo(['Rt 오금건초내주사'], RX1, korean())).toBe('◈Rt knee 건초내주사 시행(triam)')
  })

  it('AC-9420.8: 좌우는 그 말이 든 조각의 좌우, 없으면 그 차트 줄 좌우다', () => {
    expect(memo(['Lt FNB 건초내주사'], RX1, fnb())).toBe('◈Lt knee 건초내주사 시행(triam)')
    expect(memo(['Lt shoulder pain, FNB 건초내주사'], RX1, example())).toBe('◈Lt shoulder 건초내주사 시행(triam)')
    expect(memo(['Lt shoulder pain, FNB 건초내주사'], RX1, fnb())).toBe('◈Lt knee 건초내주사 시행(triam)')
  })

  it('AC-9420.8: 줄 말은 진단 이름 차례(KK062의 건초염 진단 이름)에서는 찾지 않는다', () => {
    const lines = ['Rt shoulder pain', 'Rt wrist pain']
    const dxs = [dx('M6586', '오금 건초염')]
    expect(memo(lines, [rx('KK062')], korean(), dxs)).toBe('◈[부위 확인] 건초내주사 시행')
    expect(tsChoices(lines, [rx('KK062')], korean(), dxs)).toEqual(['Rt shoulder', 'Rt wrist'])
  })

  it("AC-9420.8: 그 처방이 받지 않는 부위의 줄은 쓰지 않는다('KK062 · FNB → 허리(요추)')", () => {
    const lumbar = example([{ codes: ['KK062'], word: 'FNB', site: 'lumbar' }])
    expect(memo(['Rt FNB SNB 건초내주사'], RX1, lumbar)).toBe('◈[부위 확인] 건초내주사 시행(triam)')
    expect(tsChoices(['Rt FNB SNB 건초내주사'], RX1, lumbar)).toEqual([])
  })
})

describe('REQ-9420 [부위 확인] 후보', () => {
  const lines = ['Rt SSNB ANB 건초내주사', 'Rt FNB SNB 건초내주사']
  const RX1 = [rx('KK062'), rx('A21')]

  it('AC-9420.9: 쓸 부위(어깨·무릎)가 수량보다 많으면 [부위 확인]이고 후보는 차트 차례로 Rt shoulder·Rt knee다', () => {
    const p = example([FNB_KNEE])
    expect(memo(lines, RX1, p)).toBe('◈[부위 확인] 건초내주사 시행(triam)')
    expect(tsChoices(lines, RX1, p)).toEqual(['Rt shoulder', 'Rt knee'])
    expect(holes(lines, RX1, p)).toEqual([{ code: 'KK062', choices: ['Rt shoulder', 'Rt knee'] }])
  })

  it('AC-9420.9: 줄이 없으면 지금처럼 Rt shoulder다', () => {
    expect(memo(lines, RX1, example())).toBe('◈Rt shoulder 건초내주사 시행(triam)')
    expect(tsChoices(lines, RX1, example())).toEqual([])
  })

  it("AC-9420.9: 줄에 메모에 쓸 글이 있으면 후보 글도 그 글이다('무릎' → 'Rt 무릎')", () => {
    expect(tsChoices(lines, RX1, example([{ ...FNB_KNEE, text: '무릎' }]))).toEqual(['Rt shoulder', 'Rt 무릎'])
  })

  it('AC-9420.9: IA·{부위} 처방코드 줄의 후보도 같은 줄을 쓴다', () => {
    const ia = example([{ codes: ['KK090'], word: 'FNB', site: 'knee' }])
    expect(holes(['Rt shoulder IA, Lt FNB IA'], [rx('KK090')], ia)).toEqual([{ code: 'KK090', choices: ['Rt shoulder', 'Lt knee'] }])
    const code = withSiteCode([{ codes: ['X9001'], word: 'FNB', site: 'knee', text: '무릎' }])
    expect(holes(['Rt shoulder block, Lt FNB block'], [rx('X9001')], code)).toEqual([{ code: 'X9001', choices: ['Rt shoulder', 'Lt 무릎'] }])
  })
})

describe('REQ-9420 줄 정보와 코드 없이 부위를 보는 곳', () => {
  it('AC-9420.10: tsEach 켬 두 줄의 줄 정보는 어깨 줄 KK062·어깨, 무릎 줄 KK062·무릎이다', () => {
    const got = facts(OWNER, OWNER_RX, example([FNB_KNEE], true))
    expect(got.map((fact) => fact.line)).toEqual(OWNER_TWO.split('\n').filter((line) => line.trim()))
    expect(got.slice(0, 3)).toEqual([
      { line: '◈MBB L4,5,S1 both', codes: ['LA358'], regions: ['lumbar'] },
      { line: '◈Rt shoulder 건초내주사 시행(triam)', codes: ['KK062'], regions: ['shoulder'] },
      { line: '◈Rt knee 건초내주사 시행(triam)', codes: ['KK062'], regions: ['knee'] },
    ])
  })

  it('AC-9420.10: tsEach가 없으면 그 한 줄은 KK062·어깨·무릎이다', () => {
    expect(facts(OWNER, OWNER_RX, example([FNB_KNEE])).slice(0, 2)).toEqual([
      { line: '◈MBB L4,5,S1 both', codes: ['LA358'], regions: ['lumbar'] },
      { line: '◈Rt shoulder, knee 건초내주사 시행(triam)', codes: ['KK062'], regions: ['shoulder', 'knee'] },
    ])
  })

  it('AC-9420.10: 코드 없이 부위를 보는 곳(차트 줄 부위 items[].rg·부위별 메모 줄 memos[].rg)은 줄이 없을 때와 같다', () => {
    const before = prepareVisit(visit(OWNER, OWNER_RX), example(), NO_TABLES)
    for (const p of [example([FNB_KNEE], true), example([FNB_KNEE, SNB_KNEE])]) {
      const after = prepareVisit(visit(OWNER, OWNER_RX), p, NO_TABLES)
      expect(after.items.map((item) => item.rg)).toEqual(['shoulder', null, 'lumbar'])
      expect(after.items).toEqual(before.items)
      expect(after.memos.map((m) => m.rg)).toEqual(['lumbar'])
      expect(after.memos).toEqual(before.memos)
      expect(after.segAll).toEqual(before.segAll)
    }
  })
})

describe('REQ-9420 설정 바뀜', () => {
  const bundle = (TPL: Record<string, unknown> = {}): SettingsBundle => {
    const phrases = ourClinicPhrases()
    return { rules: { schema: 1, off: [], on: [], grade: [] }, phrases: { ...phrases, TPL: { ...phrases.TPL, ...TPL } }, dxLinks: [], templates: [] }
  }

  it('AC-9420.15: TPL.siteWords만 바뀌면 settingsChanged가 참이고 learningChanged는 거짓이다', () => {
    expect(settingsChanged(bundle(), bundle({ siteWords: [FNB_KNEE] }))).toBe(true)
    expect(learningChanged(bundle(), bundle({ siteWords: [FNB_KNEE] }))).toBe(false)
    expect(settingsChanged(bundle({ siteWords: [FNB_KNEE] }), bundle({ siteWords: [FNB_KNEE, SNB_KNEE] }))).toBe(true)
  })

  it('AC-9420.15: TPL.tsEach만 바뀌면 settingsChanged가 참이고 learningChanged는 거짓이다', () => {
    expect(settingsChanged(bundle(), bundle({ tsEach: true }))).toBe(true)
    expect(learningChanged(bundle(), bundle({ tsEach: true }))).toBe(false)
    expect(settingsChanged(bundle({ tsEach: false }), bundle({ tsEach: true }))).toBe(true)
  })
})

describe('REQ-9420 기본 문구', () => {
  it('AC-9420.16: 기본 문구(defaultPhrases·ourClinicPhrases·neutralPhrases)에는 siteWords·tsEach 칸이 없다(모든 병원이 빈 채로 시작)', () => {
    for (const p of [defaultPhrases(), ourClinicPhrases(), neutralPhrases()]) {
      expect(Object.hasOwn(p.TPL, 'siteWords')).toBe(false)
      expect(Object.hasOwn(p.TPL, 'tsEach')).toBe(false)
    }
  })
})
