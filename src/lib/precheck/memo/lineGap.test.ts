import { describe, expect, it } from 'vitest'
import { learnSetup, overlayVisit } from '@/workers/precheck/learnJobs'
import type { RxLine, Visit } from '@/types/precheck'
import { createMemoEngine, diffPhrases, ourClinicPhrases, validatePhrases, type LearnRule, type Phrases } from './index'
import { activeGap, gapOrder, LINE_GAP_LABELS, LINE_GAPS } from './lineGap'

// 청구메모 빈 줄 모양(specs/memo-blank-choice). 차트 글 · 문구는 지어낸 값이다

const rx = (code: string): RxLine => ({ code, name: code, qty: 1, benefit: true, pay: '급여' })
const visit = (lines: string[], rows: RxLine[]): Visit => ({ key: 't1', chart: '900001', date: '2026-10-12', month: '2026-10', name: '가상환자01', lines, hints: lines.map(() => null), rx: rows, dx: [], memosInBit: [] })
const phrases = (patch: Record<string, unknown> = {}): Phrases => {
  const value = ourClinicPhrases()
  Object.assign(value.TPL, { ia2: '사유 첫 줄.\n사유 둘째 줄.', itv: '' }, patch)
  return value
}
const CHART = ['Rt shoulder pain', 'Rt shoulder IA', 'Rt SSNB']
const ROWS = [rx('LA247'), rx('KK090'), rx('HA280')]
const draw = (patch: Record<string, unknown>, lines = CHART, rows = ROWS) => {
  const engine = createMemoEngine(phrases(patch), {})
  const v = engine.prepareVisit(visit(lines, rows))
  return { text: engine.fullText(v), facts: engine.lineFacts(v) }
}
const PLAIN = '◈SSNB\n◈관절조영 시행\n\n◈IA injection of - shoulder\n\n사유 첫 줄.\n사유 둘째 줄.'

describe('REQ-18801 빈 줄 모양', () => {
  it('AC-18801.1: 칸이 없거나 region이면 지금과 같다', () => {
    expect(draw({}).text).toBe(PLAIN)
    expect(draw({ lineGap: 'region' }).text).toBe(PLAIN)
  })

  it('AC-18801.2: reason은 사유 앞에만 빈 줄 하나다', () => {
    expect(draw({ lineGap: 'reason' }).text).toBe('◈SSNB\n◈관절조영 시행\n◈IA injection of - shoulder\n\n사유 첫 줄.\n사유 둘째 줄.')
    expect(draw({ lineGap: 'reason', ia2: '' }).text).toBe('◈SSNB\n◈관절조영 시행\n◈IA injection of - shoulder')
  })

  it('AC-18801.3: none은 빈 줄이 없다', () => {
    expect(draw({ lineGap: 'none' }).text).toBe(PLAIN.replace(/\n\n/g, '\n'))
  })

  it('AC-18801.4: all은 줄 사이마다 빈 줄 하나다', () => {
    expect(draw({ lineGap: 'all' }).text).toBe(PLAIN.replace(/\n+/g, '\n\n'))
    expect(draw({ lineGap: 'all', ia2: '' }).text).toBe('◈SSNB\n\n◈관절조영 시행\n\n◈IA injection of - shoulder')
  })

  it('AC-18801.2·AC-18801.4: 사유만 있으면 어느 모양이든 빈 줄로 시작하지 않는다', () => {
    for (const gap of LINE_GAPS) {
      const engine = createMemoEngine(phrases({ lineGap: gap, itv: '간격 사유.' }), {})
      const only = { ...engine.prepareVisit(visit(['pain'], [rx('MM010')])), shortItv: { nm: 'IA', code: 'KK090', d: 3, prev: '2026-10-09', lim: 7 } }
      expect(engine.fullText(only), gap).toBe('간격 사유.')
    }
  })

  it('AC-18801.5: 줄 정보는 모양과 상관없이 같다', () => {
    const base = draw({}).facts
    expect(base.map((fact) => fact.codes)).toEqual([['LA247'], ['HA280'], ['KK090'], [], []])
    for (const gap of LINE_GAPS) expect(draw({ lineGap: gap }).facts, gap).toEqual(base)
  })

  it('AC-18801.6: 한 줄로 이어쓰기와 한 줄 문장 틀은 lineGap과 상관없다', () => {
    for (const patch of [{ lineJoin: 'oneLine' }, { sentence: '{시술목록} 시행함' }]) {
      const now = draw(patch).text
      expect(now).not.toBe('')
      for (const gap of LINE_GAPS) expect(draw({ ...patch, lineGap: gap }).text, gap).toBe(now)
    }
  })

  it('AC-18801.6: activeGap은 칸이 꺼진 병원 · 고르지 않은 병원 · 모르는 값이면 region이다', () => {
    expect(activeGap({ lineGap: 'all' })).toBe('all')
    for (const tpl of [{}, { lineGap: 'toString' }, { lineGap: 'all', lineJoin: 'oneLine' }, { lineGap: 'all', sentence: '{시술목록}' }]) expect(activeGap(tpl), JSON.stringify(tpl)).toBe('region')
    expect(activeGap({ lineGap: 'none', lineJoin: 'lines', sentence: ' ' })).toBe('none')
  })

  it('AC-18801.7: 네 값만 받고, 없으면 칸을 더하지 않는다', () => {
    for (const gap of LINE_GAPS) {
      const result = validatePhrases(phrases({ lineGap: gap }))
      expect(result.ok && result.value.TPL.lineGap, gap).toBe(gap)
    }
    for (const bad of ['', 'toString', 1, null, ['all']]) {
      expect(validatePhrases(phrases({ lineGap: bad }))).toEqual({ ok: false, errors: [{ path: 'TPL.lineGap', message: '빈 줄은 네 가지 가운데에서 고르세요.' }] })
    }
    const none = validatePhrases(phrases())
    expect(none.ok && Object.hasOwn(none.value.TPL, 'lineGap')).toBe(false)
  })

  it("AC-18801.7: 바뀐 부분 표는 '빈 줄' 이름표와 고른 이름으로 보인다", () => {
    expect(diffPhrases(phrases(), phrases({ lineGap: 'none' }))).toEqual([{ path: 'TPL.lineGap', label: '빈 줄', before: '부위가 바뀔 때만 띄우기 (기본)', after: '모두 붙여 쓰기' }])
  })

  it('AC-18801.1: gapOrder는 모르는 값이면 받은 줄 그대로다', () => {
    expect(gapOrder(['', '가', '', '', '나'], undefined, -1)).toEqual([0, 1, 2, 3, 4])
    expect(gapOrder(['', '가', '', '', '나'], 'all', -1)).toEqual([1, -1, 4])
    expect(gapOrder(['가', '', '나'], 'reason', 2)).toEqual([0, -1, 2])
    expect(gapOrder(['가', '나'], 'reason', 0)).toEqual([0, 1])
    expect(Object.keys(LINE_GAP_LABELS)).toEqual([...LINE_GAPS])
  })
})

describe('REQ-18802 학습과 함께', () => {
  const when = { codes: ['LA247'], regions: [], chartWords: [], withCodes: [], doctors: [] }
  const rule = (patch: Partial<LearnRule>): LearnRule => ({ id: 'l00000001', name: '가상', kind: 'replace', from: '', to: '', after: '', when, on: true, left: 3, made: '2026-12-01', ...patch })
  const overlay = (gap: string, learned: LearnRule[], patch: Record<string, unknown> = {}) => {
    const p = phrases({ lineGap: gap, ia2: '사유.', ...patch })
    const engine = createMemoEngine(p, {})
    const v = engine.prepareVisit(visit(CHART, ROWS))
    const text = engine.fullText(v)
    const result = overlayVisit(v, text, learnSetup({ ...p, learned }), true, { facts: engine.lineFacts(v) })
    expect(result.origins.map((origin) => origin.line).join('\n')).toBe(result.text)
    return result.text
  }
  const add = rule({ id: 'l00000002', kind: 'add', after: 'SSNB', to: '더한 줄' })
  const tail = rule({ id: 'l00000003', kind: 'add', after: '', to: '끝 줄' })
  const drop = rule({ id: 'l00000004', kind: 'remove', from: '관절조영 시행' })
  const dropReason = rule({ id: 'l00000005', kind: 'remove', from: '사유.' })
  const swap = rule({ from: 'SSNB', to: 'SSNB 바꿈' })

  it('AC-18802.1: all이면 더한 · 뺀 · 바꾼 뒤에도 줄 사이마다 빈 줄 하나다', () => {
    expect(overlay('all', [add, tail, drop])).toBe('◈SSNB\n\n더한 줄\n\n◈IA injection of - shoulder\n\n사유.\n\n끝 줄')
    expect(overlay('all', [dropReason, swap])).toBe('◈SSNB 바꿈\n\n◈관절조영 시행\n\n◈IA injection of - shoulder')
  })

  it('AC-18802.2: none은 빈 줄이 없고 reason은 사유 앞에만 있다', () => {
    expect(overlay('none', [add, tail, drop])).toBe('◈SSNB\n더한 줄\n◈IA injection of - shoulder\n사유.\n끝 줄')
    expect(overlay('reason', [add, drop])).toBe('◈SSNB\n더한 줄\n◈IA injection of - shoulder\n\n사유.')
    expect(overlay('reason', [dropReason, swap])).toBe('◈SSNB 바꿈\n◈관절조영 시행\n◈IA injection of - shoulder')
  })

  it('AC-18802.2: reason에서 학습이 사유를 모두 빼면 끝에 줄을 더해도 빈 줄이 없다', () => {
    expect(overlay('reason', [dropReason, tail])).toBe('◈SSNB\n◈관절조영 시행\n◈IA injection of - shoulder\n끝 줄')
    const first = rule({ id: 'l00000006', kind: 'remove', from: '사유 첫 줄.' })
    expect(overlay('reason', [first, tail], { ia2: '사유 첫 줄.\n사유 둘째 줄.' })).toBe('◈SSNB\n◈관절조영 시행\n◈IA injection of - shoulder\n\n사유 둘째 줄.\n끝 줄')
  })

  it('AC-18801.6: 한 줄 문장 틀 · 한 줄로 이어쓰기 병원은 학습을 덧씌워도 lineGap과 상관없다', () => {
    const quiet = rule({ id: 'l00000007', kind: 'remove', from: '없는 줄' })
    for (const patch of [{ sentence: '{시술목록} 시행함' }, { lineJoin: 'oneLine' }]) {
      for (const learned of [[quiet], [tail], [dropReason]]) {
        const now = overlay('region', learned, patch)
        for (const gap of LINE_GAPS) expect(overlay(gap, learned, patch), gap).toBe(now)
      }
    }
  })

  it('AC-18702.4: 사유가 여러 줄이어도 부위를 보는 줄 학습은 그 부위의 줄만 뺀다', () => {
    const engine = createMemoEngine(phrases(), {})
    const v = engine.prepareVisit(visit(['Rt shoulder pain', 'Rt SSNB', 'Rt knee IA'], [rx('LA247'), rx('KK090')]))
    const text = engine.fullText(v)
    expect(text).toBe('◈SSNB\n\n◈IA injection of - knee\n\n사유 첫 줄.\n사유 둘째 줄.')
    const only = (region: string) => {
      const learned = [rule({ id: 'l00000008', kind: 'remove', from: 'IA injection of - knee', when: { ...when, codes: ['KK090'], regions: [region], line: true } })]
      return overlayVisit(v, text, learnSetup({ ...phrases(), learned }), true, { facts: engine.lineFacts(v) }).text
    }
    expect(only('shoulder')).toBe(text)
    expect(only('knee')).toBe('◈SSNB\n\n사유 첫 줄.\n사유 둘째 줄.')
  })
})
