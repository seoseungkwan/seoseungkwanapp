import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'
import { blankSources, collectAll, type BoardData, type BoardSources } from '@/components/stats/board/collect'
import { opsData } from '@/components/stats/board/fixtures/ops'
import { ptPeriod, ptSources } from '@/components/stats/board/fixtures/patients'
import { PEOPLE_DOCTORS, peopleSources } from '@/components/stats/board/fixtures/people'
import { OCT_PERIOD, Q12, Q30 as RETENTION_Q30, retentionSources } from '@/components/stats/board/fixtures/retention'
import { revenueSources } from '@/components/stats/board/fixtures/revenue'
import { RX_TOTALS, boardTotalsOf, rxSources } from '@/components/stats/board/fixtures/rx'
import { M11, Q30, boardTotals, summarySources } from '@/components/stats/board/fixtures/summary'
import { cardModel } from '@/components/stats/board/models'
import { BOARD_ITEMS, itemById } from '@/components/stats/board/registry'
import { ERRORS } from '@/lib/errors'
import type { BoardCtx, BoardNote, CardModel, ItemId } from '@/types/statsBoard'
import { WHY_LONG, noteWhy, whyOf } from './reasons'
import type { CardSpec, CellOut, SavedState, Why } from './types'

// 의원 비교 빈칸 까닭(spec compare-all design.md §8). 자료는 모두 통계 탭 시험의 지어낸 숫자다
const CTX: BoardCtx = { doc: null, rx: { kind: 'all' }, cmp: 'prev' }
const spec = (over: Partial<CardSpec> = {}): CardSpec => ({
  id: 'c18', shape: 'num', dir: 1, note: () => '', fmt: String, snap: false, old: 'month', uis: true, cell: () => null, ...over,
})
const SNAP = spec({ id: 'c14', snap: true, old: 'no', uis: false })
const DAY = spec()
const DAY_BIT_ONLY = spec({ id: 'c11', uis: false })
const TODAY_CARD = spec({ id: 'c32', months: true, old: 'today', uis: false })
const APPT_KIND = spec({ id: 'c94', shape: 'text', old: 'no' })

const ok = (over: Partial<Extract<CardModel, { kind: 'ok' }>> = {}): CardModel => ({
  kind: 'ok', num: null, phrase: null, delta: null, viz: null, alt: null, compare: null, table: { head: [], rows: [], lefts: [] }, tags: [], ...over,
})
const emptyOf = (text: string, title = ''): CardModel => ({ kind: 'empty', note: { title, text } })
const VALUE: CellOut = { kind: 'num', value: 3 }
const why = (over: Partial<Parameters<typeof whyOf>[0]> = {}) => whyOf({ spec: DAY, saved: 'ready', hasDays: true, out: null, model: ok(), ...over })

describe('AC-12510.1 까닭의 차례: 저장 안 됨 → 의사랑 → 옛 달 → 카드가 낸 까닭 → 모델 글', () => {
  it('AC-12510.1: 값이 나온 칸은 까닭이 없다', () => {
    expect(why({ out: VALUE })).toBeNull()
    expect(why({ spec: SNAP, out: { kind: 'text', big: '도수치료' } })).toBeNull()
  })

  it('AC-12510.1: 고른 기간 저장본이 없으면 저장본이 필요한 카드만 저장 안 됨이다', () => {
    expect(why({ spec: SNAP, saved: 'none', out: VALUE })).toEqual({ why: '저장 안 됨', long: WHY_LONG['저장 안 됨'] })
    expect(why({ spec: DAY, saved: 'none', out: VALUE })).toBeNull()
    expect(why({ spec: TODAY_CARD, saved: 'none', out: VALUE })).toBeNull()
  })

  it('AC-12510.1: 그 기간 날 줄이 하나도 없으면 날 숫자 카드는 저장 안 됨이고, 오늘 기준 카드와 저장본 카드는 그 검사에 안 걸린다', () => {
    expect(why({ spec: DAY, hasDays: false, out: { kind: 'num', value: 0 } })?.why).toBe('저장 안 됨')
    expect(why({ spec: APPT_KIND, hasDays: false, out: VALUE })?.why).toBe('저장 안 됨')
    expect(why({ spec: TODAY_CARD, hasDays: false, out: VALUE })).toBeNull()
    expect(why({ spec: SNAP, hasDays: false, out: VALUE })).toBeNull()
  })

  it('AC-12510.1: 의사랑 의원은 저장본이 없다는 까닭 대신 22개 밖 카드가 의사랑이다(날 줄도 없으면 날 숫자 카드는 저장 안 됨)', () => {
    expect(why({ spec: SNAP, saved: 'uisarang' })).toEqual({ why: '의사랑', long: WHY_LONG['의사랑'] })
    expect(why({ spec: DAY_BIT_ONLY, saved: 'uisarang', out: VALUE })?.why).toBe('의사랑')
    expect(why({ spec: DAY, saved: 'uisarang', out: VALUE })).toBeNull()
    expect(why({ spec: DAY, saved: 'uisarang', hasDays: false, out: VALUE })?.why).toBe('저장 안 됨')
    expect(why({ spec: DAY_BIT_ONLY, saved: 'uisarang', hasDays: false })?.why).toBe('저장 안 됨')
  })

  it('AC-12510.1: 옛 달이면 옛 달에 안 되는 카드가 옛 달이다(값이 나와도)', () => {
    expect(why({ spec: SNAP, saved: 'old', out: VALUE })).toEqual({ why: '옛 달', long: WHY_LONG['옛 달'] })
    expect(why({ spec: APPT_KIND, saved: 'old', out: VALUE })?.why).toBe('옛 달')
    expect(why({ spec: DAY, saved: 'old', out: VALUE })).toBeNull()
    expect(why({ spec: TODAY_CARD, saved: 'old', out: VALUE })).toBeNull()
  })

  it('AC-12510.1: 의사랑 의원을 옛 달로 봐도 의사랑이 먼저이고, 의사랑에서 되는 카드는 옛 달을 따른다(oldMonth 칸)', () => {
    expect(why({ spec: SNAP, saved: 'uisarang', oldMonth: true })?.why).toBe('의사랑')
    expect(why({ spec: APPT_KIND, saved: 'uisarang', oldMonth: true, out: VALUE })?.why).toBe('옛 달')
    expect(why({ spec: APPT_KIND, saved: 'uisarang', out: VALUE })).toBeNull()
    expect(why({ spec: DAY, saved: 'uisarang', oldMonth: true, out: VALUE })).toBeNull()
  })

  it('AC-12510.1: 앞 까닭이 없으면 카드가 낸 까닭을 쓴다. 긴 글은 카드 글, 없으면 짧은 풀이이고 시안 여섯은 늘 시안 글이다', () => {
    expect(why({ out: { kind: 'why', why: '목표 없음' }, model: emptyOf('의사랑 의원은 셀 수 없어요') })).toEqual({ why: '목표 없음', long: WHY_LONG['목표 없음'] })
    expect(why({ out: { kind: 'why', why: '셀 것 없음', long: '자보 환자가 없어요' } })).toEqual({ why: '셀 것 없음', long: '자보 환자가 없어요' })
    expect(why({ out: { kind: 'why', why: '도우미 옛 판', long: '다른 글' } })).toEqual({ why: '도우미 옛 판', long: WHY_LONG['도우미 옛 판'] })
    expect(why({ spec: SNAP, saved: 'none', out: { kind: 'why', why: '목표 없음' } })?.why).toBe('저장 안 됨')
  })

  it('AC-12510.1: 값이 없고 모델이 빈 글을 냈으면 그 글로 까닭을 찾는다(긴 글 = 제목. 글)', () => {
    expect(why({ model: emptyOf('근무표에 기본 근무를 넣으면 보여요.', '근무표가 없어요') })).toEqual({ why: '근무표 없음', long: '근무표가 없어요. 근무표에 기본 근무를 넣으면 보여요.' })
    expect(why({ model: emptyOf('설정에 달마다 광고비를 적으면 보여요') })).toEqual({ why: '광고비 없음', long: '설정에 달마다 광고비를 적으면 보여요' })
    expect(why({ model: emptyOf('저장된 숫자가 아직 없어요', '자료 없음') })).toEqual({ why: '저장 안 됨', long: WHY_LONG['저장 안 됨'] })
  })

  it('AC-12510.1: 원장님 한 분 글은 그 까닭이고, 펼쳐 보기 카드는 모델이 그려졌으면 까닭이 없다', () => {
    const single = ok({ phrase: '원장님 한 분' })
    const open = spec({ id: 'c53d', shape: 'open', snap: true, old: 'no', uis: false, single: 'blank' })
    expect(why({ spec: spec({ id: 'c50', shape: 'text', snap: true, old: 'no', uis: false, single: 'blank' }), model: single })).toEqual({ why: '원장님 한 분', long: WHY_LONG['원장님 한 분'] })
    expect(why({ spec: open, model: single })?.why).toBe('원장님 한 분')
    expect(why({ spec: open, model: ok() })).toBeNull()
    expect(why({ spec: open, model: emptyOf('도우미를 업데이트하면 보여요') })?.why).toBe('도우미 옛 판')
  })

  it('AC-12510.1: 모델은 그려졌는데 큰 값이 없으면 셀 것 없음이고, 문장이 빈 상태 글이면 그 글을 긴 글로 쓴다', () => {
    expect(why({ model: ok() })).toEqual({ why: '셀 것 없음', long: WHY_LONG['셀 것 없음'] })
    expect(why({ model: ok({ phrase: '이 기간에 신환이 없어요' }) })).toEqual({ why: '셀 것 없음', long: '이 기간에 신환이 없어요' })
    expect(why({ model: ok({ phrase: '월요일 10시에 신환이 가장 많아요 (3명)' }) })).toEqual({ why: '셀 것 없음', long: WHY_LONG['셀 것 없음'] })
  })

  it('AC-12510.5: 모르는 글이면 셀 것 없음 + 그 글이다', () => {
    expect(noteWhy({ title: '', text: '처음 보는 글이에요' })).toBeNull()
    expect(why({ model: emptyOf('처음 보는 글이에요') })).toEqual({ why: '셀 것 없음', long: '처음 보는 글이에요' })
  })
})

describe('AC-12510.1 긴 글', () => {
  it('AC-12510.1: 시안 여섯의 긴 글은 시안 index.html의 WHY_LONG과 한 글자도 다르지 않다', () => {
    const html = readFileSync(fileURLToPath(new URL('../../../../../docs/mockups/compare-all/index.html', import.meta.url)), 'utf8')
    const block = /const WHY_LONG = \{([\s\S]*?)\n {2}\};/.exec(html)?.[1] ?? ''
    const mock = Object.fromEntries([...block.matchAll(/'([^']+)':\s*'([^']+)'/g)].map((m) => [m[1], m[2]]))
    expect(Object.keys(mock).sort()).toEqual(['90일 뒤 셈', '도우미 옛 판', '옛 달', '원장님 한 분', '의사랑', '저장 안 됨'])
    for (const [key, text] of Object.entries(mock)) expect(WHY_LONG[key as Why], key).toBe(text)
  })

  it('AC-12510.1: 더한 아홉의 짧은 풀이는 통계 탭이 그 빈 상태에서 적는 글 그대로다', () => {
    const board = ['models/summary.ts', 'models/revenue.ts', 'models/patients.ts', 'models/ops.ts', 'custom/summary.tsx']
      .map((file) => readFileSync(fileURLToPath(new URL(`../../../stats/board/${file}`, import.meta.url)), 'utf8'))
      .join('\n')
    const added: Why[] = ['목표 없음', '광고비 없음', '진료시간 없음', '근무표 없음', '재고 단가 없음', '예약 없음', '수납일지 없음', '묶음 없음', '셀 것 없음']
    for (const key of added) {
      expect(WHY_LONG[key], key).not.toBe('')
      // 제목과 글이 따로인 카드는 둘을 마침표로 끊어 이은 글이다
      const whole = board.includes(`'${WHY_LONG[key]}'`)
      const joined = [...board.matchAll(/title: '([^']+)', text: '([^']+)'/g)].some((m) => `${m[1]}. ${m[2]}` === WHY_LONG[key])
      expect(whole || joined, `${key}: ${WHY_LONG[key]}`).toBe(true)
    }
  })
})

// ── 일곱 모델의 빈 상태 ──────────────────────────────────

const OLD = { version: '0.17.0', board: false }
const uisarang = (src: BoardSources): BoardSources => ({ ...src, clinic: { ...src.clinic, emr: 'uisarang' } })
const oneDoctor = (src: BoardSources): BoardSources => ({
  ...src,
  doctors: [PEOPLE_DOCTORS[0]!],
  bit: src.bit === null ? null : { ...src.bit, doctors: { kind: 'single' } },
})
const NO_SERVER: BoardSources['server'] = { adCosts: [], doctorGoals: [], groupGoals: [], peers: null }
const FULL: Record<string, BoardSources> = {
  요약: summarySources(Q30),
  '요약(한 달)': summarySources(M11),
  매출: revenueSources('q30d'),
  '매출(12달)': revenueSources('q12m'),
  환자: ptSources(ptPeriod('q30d')),
  '환자(한 달)': ptSources(ptPeriod('m11')),
  재방문: retentionSources(RETENTION_Q30),
  '재방문(한 달)': retentionSources(OCT_PERIOD),
  '재방문(12달)': retentionSources(Q12),
  처방: rxSources(),
  원장님: peopleSources(),
}
const CHANGES: Record<string, (src: BoardSources) => BoardSources> = {
  그대로: (src) => src,
  '자료 없음': (src) => blankSources(src.period),
  '저장본 없음(날 · 매출 · 예약만)': (src) => ({ ...src, totals: null, months: {}, bit: null, split: null, doctorRx: null, wide: null, report: null }),
  '저장본만 있음': (src) => ({ ...src, days: null, revenue: null, calendar: null, goals: null, sunap: null }),
  '저장본의 board만 없음': (src) => ({ ...src, totals: null, months: {} }),
  '칸마다 빈 board': (src) => ({ ...src, totals: boardTotals(null), months: {} }),
  '옛 도우미': (src) => ({ ...src, totals: null, months: {}, helper: OLD }),
  '옛 도우미 · 자료 없음': (src) => ({ ...blankSources(src.period), helper: OLD }),
  의사랑: (src) => uisarang({ ...src, totals: null, months: {}, bit: null, split: null, doctorRx: null, wide: null, report: null }),
  '의사랑 · 자료 없음': (src) => uisarang(blankSources(src.period)),
  '원장님 한 분': oneDoctor,
  '원장님 없음': (src) => ({ ...src, doctors: [] }),
  '묶음 없음': (src) => ({ ...src, rxGroups: [] }),
  '목표 · 광고비 없음': (src) => ({ ...src, goals: null, server: NO_SERVER }),
  '목표 줄은 있고 칸이 빔': (src) => ({
    ...src,
    goals: src.goals === null ? null : { ...src.goals, goal: { visits: null, newPatients: null, revenue: null } },
    server: { ...NO_SERVER, doctorGoals: src.server.doctorGoals.map((one) => ({ ...one, visits: null, newPatients: null, revenue: null })) },
  }),
  '진료시간 · 근무표 · 재고 없음': (src) => ({ ...src, clinic: { ...src.clinic, hours: null }, schedule: null, staff: null, inventory: null }),
  '예약 없음': (src) => ({ ...src, calendar: null }),
  '수납일지 없음': (src) => ({ ...src, sunap: null }),
  '수납일지 묶음 안 고름': (src) => ({ ...src, sunap: { closed: [], groups: 'none', onReread: () => {} } as unknown as BoardSources['sunap'] }),
  '마감한 날 없음': (src) => ({ ...src, sunap: { closed: [], groups: 'chosen', onReread: () => {} } }),
  '날 줄이 비어 있음': (src) => ({ ...src, days: [] }),
}
const NO_BOARD = { board: false, heat: null, week: null, visits: null, prevVisits: null, perStaff: null, appts: null, prevAppts: null, lostMonths: null, stay: null } as const
const OPS_STATES: Record<string, BoardData> = {
  그대로: opsData(),
  '저장본 없음': opsData(NO_BOARD),
  '조각은 있고 칸이 빔': opsData({ ...NO_BOARD, board: true }),
  '옛 도우미': opsData({ ...NO_BOARD, board: true }, { notes: { helperOld: true, uisarang: false } }),
  의사랑: opsData(NO_BOARD, { notes: { helperOld: false, uisarang: true } }),
  '진료시간 · 근무표 없음': opsData({ clinicHours: null, perStaff: 'no-schedule' }),
  '예약 읽는 중': opsData({ calendar: 'reading' }),
  '예약 못 읽음': opsData({ calendar: 'failed' }),
  '예약 · 해 · 연휴 없음': opsData({ calendar: null, season: null, holiday: null }),
}

const modelOf = (id: ItemId, data: BoardData) => cardModel(itemById(id)!, data, CTX)
const textOf = (note: BoardNote) => [note.title, note.text].filter((one) => one !== '').join(' | ')
/** 카드 하나의 까닭(저장본 · 날 줄이 있다고 치고 모델 글로만 찾는다) */
const modelWhy = (id: ItemId, data: BoardData) => whyOf({ spec: spec({ id, snap: false, old: 'today' }), saved: 'ready', hasDays: true, out: null, model: modelOf(id, data) })?.why ?? null

describe('AC-12510.5 일곱 모델이 내는 빈 글은 모두 까닭 표에 있다', () => {
  const unknownsOf = (data: BoardData, where: string): string[] =>
    BOARD_ITEMS.flatMap((item) => {
      const model = cardModel(item, data, CTX)
      return model.kind === 'empty' && noteWhy(model.note) === null ? [`${where} ${item.id}: ${textOf(model.note)}`] : []
    })

  for (const [tab, src] of Object.entries(FULL)) {
    it(`AC-12510.5: ${tab} 자료를 빈 상태마다 만들어도 모르는 글이 없다`, () => {
      const unknown = Object.entries(CHANGES).flatMap(([name, change]) => unknownsOf(collectAll(change(src)), `${tab} · ${name}`))
      expect(unknown).toEqual([])
    })
  }

  it('AC-12510.5: 운영 · 예약 조각의 빈 상태에도 모르는 글이 없다', () => {
    expect(Object.entries(OPS_STATES).flatMap(([name, data]) => unknownsOf(data, name))).toEqual([])
  })

  it('AC-12510.5: 자료가 하나도 없으면 저장본 · 날 숫자 카드는 저장 안 됨이다', () => {
    const data = collectAll(blankSources(Q30))
    for (const id of ['c88', 'c1', 'c14', 'c18', 'c21', 'c28', 'c34', 'c35', 'cRX', 'c44', 'c50', 'c59', 'c70', 'c97'] as ItemId[]) expect(modelWhy(id, data), id).toBe('저장 안 됨')
  })

  it('AC-12510.5: 옛 도우미 저장본이면 board가 필요한 카드는 도우미 옛 판이다', () => {
    const data = collectAll({ ...summarySources(Q30), totals: null, months: {}, helper: OLD })
    for (const id of ['c14', 'c74', 'c44', 'c59'] as ItemId[]) expect(modelWhy(id, data), id).toBe('도우미 옛 판')
  })

  it('AC-12510.5: 의사랑 의원이면 비트로만 세는 카드는 의사랑이다', () => {
    const data = collectAll(uisarang(blankSources(Q30)))
    for (const id of ['c14', 'c21', 'c30', 'cRX', 'c50', 'c70'] as ItemId[]) expect(modelWhy(id, data), id).toBe('의사랑')
  })

  it('AC-12510.5: 원장님이 한 분이면 원장님끼리 견주는 카드는 원장님 한 분이다', () => {
    const data = collectAll(oneDoctor(peopleSources()))
    for (const id of ['c34', 'c50', 'c59', 'c53a', 'c53b', 'c53c', 'c53d', 'c57'] as ItemId[]) expect(modelWhy(id, data), id).toBe('원장님 한 분')
  })

  it('AC-12510.5: 안 적은 설정은 그 이름의 까닭이다(광고비 · 진료시간 · 근무표 · 재고 단가 · 예약 · 목표 · 묶음)', () => {
    const revenue = collectAll({ ...revenueSources('q30d'), clinic: { name: '샘플정형외과의원', emr: 'bit', hours: null }, inventory: [], server: NO_SERVER })
    expect(modelWhy('c16', revenue)).toBe('재고 단가 없음')
    expect(modelWhy('c27', collectAll({ ...ptSources(ptPeriod('q30d')), server: NO_SERVER }))).toBe('광고비 없음')
    expect(modelWhy('c75', opsData({ clinicHours: null }))).toBe('진료시간 없음')
    expect(modelWhy('c76', opsData({ perStaff: 'no-schedule' }))).toBe('근무표 없음')
    expect(modelWhy('c93', collectAll({ ...summarySources(Q30), calendar: null }))).toBe('예약 없음')
    expect(modelWhy('c91', collectAll({ ...summarySources(Q30), server: NO_SERVER }))).toBe('목표 없음')
    expect(modelWhy('c60', collectAll({ ...peopleSources(), server: NO_SERVER }))).toBe('목표 없음')
    expect(modelWhy('c83', collectAll({ ...ptSources(ptPeriod('q30d')), rxGroups: [] }))).toBe('묶음 없음')
  })
})

describe('AC-12510.5 모델 파일의 글을 글자로 모아도 모두 까닭 표에 있다(새 글이 생기면 여기서 걸린다)', () => {
  const FILES = ['summary', 'revenue', 'patients', 'retention', 'rx', 'people', 'ops'] as const
  /** 모델 파일 하나의 빈 글: { title, text } 글자 객체와 note(…) · none(…) 부름 */
  function notesOf(file: string): BoardNote[] {
    const path = fileURLToPath(new URL(`../../../stats/board/models/${file}.ts`, import.meta.url))
    const source = ts.createSourceFile(path, readFileSync(path, 'utf8'), ts.ScriptTarget.Latest, true)
    const consts = new Map<string, ts.Expression>()
    for (const one of source.statements) {
      if (ts.isVariableStatement(one)) for (const d of one.declarationList.declarations) if (ts.isIdentifier(d.name) && d.initializer !== undefined) consts.set(d.name.text, d.initializer)
    }
    const textsOf = (node: ts.Expression): string[] => {
      if (ts.isStringLiteralLike(node)) return [node.text]
      if (ts.isTemplateExpression(node)) return [node.head.text + node.templateSpans.map((span) => `11월${span.literal.text}`).join('')]
      if (ts.isConditionalExpression(node)) return [...textsOf(node.whenTrue), ...textsOf(node.whenFalse)]
      if (ts.isIdentifier(node)) return consts.has(node.text) ? textsOf(consts.get(node.text)!) : []
      if (node.getText(source) === "ERRORS['E-STATS-READ-FAILED'].what") return [ERRORS['E-STATS-READ-FAILED'].what]
      if (node.getText(source) === "ERRORS['E-STATS-READ-FAILED'].fix") return [ERRORS['E-STATS-READ-FAILED'].fix]
      return []
    }
    const found: BoardNote[] = []
    const pairs = (titles: string[], texts: string[]) => titles.forEach((title) => texts.forEach((text) => found.push({ title, text })))
    const visit = (node: ts.Node): void => {
      if (ts.isObjectLiteralExpression(node)) {
        const value = (name: string) => node.properties.find((p): p is ts.PropertyAssignment => ts.isPropertyAssignment(p) && p.name.getText(source) === name)?.initializer
        const [title, text] = [value('title'), value('text')]
        if (title !== undefined && text !== undefined) pairs(textsOf(title), textsOf(text))
      }
      if (ts.isCallExpression(node) && ts.isIdentifier(node.expression) && ['note', 'none'].includes(node.expression.text)) {
        const [a, b] = node.arguments
        if (a !== undefined) pairs(b === undefined ? [''] : textsOf(a), textsOf(b ?? a))
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    return found
  }

  for (const file of FILES) {
    it(`AC-12510.5: models/${file}.ts의 빈 글마다 까닭이 있다`, () => {
      const notes = notesOf(file)
      expect(notes.length, '글을 하나도 못 모았다').toBeGreaterThanOrEqual(5)
      expect(notes.filter((note) => noteWhy(note) === null).map(textOf)).toEqual([])
    })
  }

  it('AC-12510.5: 이름이 있는 빈 상태는 그 이름의 까닭으로 나뉜다', () => {
    const table: [string, Why][] = [
      ['도우미 프로그램이 옛날 판이라 90일초진을 따로 세지 못해요. 지금은 재진 숫자에 들어 있어요.', '도우미 옛 판'],
      ['도우미를 업데이트하면 보여요', '도우미 옛 판'],
      ['의사랑 의원은 셀 수 없어요', '의사랑'],
      ['이 기간에 마지막으로 온 뒤 90일 넘게 안 온 환자가 없어요 · 최근 30일·90일은 늘 비어요. 더 긴 기간을 골라 주세요', '90일 뒤 셈'],
      ['11월에 적은 목표가 없어요', '목표 없음'],
      ['설정에서 치료마다 주 목표를 적으면 이번 주(월–토) 얼마나 채웠는지 보여요.', '목표 없음'],
      ['설정에서 원장님마다 달 목표를 적으면 채운 만큼 보여요.', '목표 없음'],
      ['재고 탭에 단가와 비트 코드를 적은 물품이 없어요', '재고 단가 없음'],
      ['이 기간에 셀 예약이 없어요', '예약 없음'],
      ['이 기간에 안 온 예약이 없어요', '예약 없음'],
      ['수납일지를 읽으면 보여요', '수납일지 없음'],
      ['보는 기간에 수납일지를 마감한 날이 없어요', '수납일지 없음'],
      ['수납일지 설정에서 Block·물리치료 묶음을 고르면 보여요', '수납일지 없음'],
      ['통계 탭에서 처방 묶음을 만들면 보여요', '묶음 없음'],
      ['처방 묶음이 아직 없어요. 처방 묶음을 만든 뒤 다시 불러오면 보여요.', '묶음 없음'],
      ['다니는 환자 숫자가 아직 저장되지 않았어요', '저장 안 됨'],
      ['최근 6달을 불러오면 셀 수 있어요.', '저장 안 됨'],
      ['이 기간에 신환이 없어요', '셀 것 없음'],
      ['마감한 날에 신환이 없어요', '셀 것 없음'],
      ['비교할 자료가 없어요', '셀 것 없음'],
    ]
    for (const [text, expected] of table) expect(noteWhy({ title: '', text }), text).toBe(expected)
  })

  it('AC-12510.5: 제목이 자료 없음이어도 글이 셀 것이 없다는 뜻이면 셀 것 없음이다(저장하라고 잘못 안내하지 않는다)', () => {
    expect(noteWhy({ title: '자료 없음', text: '이 기간에 저장된 처방 숫자가 없어요.' })).toBe('저장 안 됨')
    expect(noteWhy({ title: '자료 없음', text: '이 기간에 다음 내원에서 치료를 바꾼 신환이 없어요.' })).toBe('셀 것 없음')
    expect(noteWhy({ title: '자료 없음', text: '이 기간에 주상병이 있는 내원이 없어요.' })).toBe('셀 것 없음')
  })
})

describe('AC-12510.1 통계 탭 자료로 이어 본 까닭', () => {
  it('AC-12510.1: 저장본 처방 숫자가 있는 의원은 까닭 없이 값이 나올 수 있고, 저장본이 없으면 저장 안 됨이다', () => {
    const model = modelOf('c44', collectAll(rxSources({ totals: boardTotalsOf(RX_TOTALS) })))
    expect(model.kind).toBe('ok')
    const states: [SavedState, Why | null][] = [['ready', null], ['none', '저장 안 됨'], ['uisarang', '의사랑'], ['old', '옛 달']]
    for (const [saved, expected] of states) {
      expect(whyOf({ spec: spec({ id: 'c44', shape: 'text', snap: true, old: 'no', uis: false }), saved, hasDays: true, out: { kind: 'text', big: 'x' }, model })?.why ?? null, saved).toBe(expected)
    }
  })
})
