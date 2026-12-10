import { describe, expect, it } from 'vitest'
import type { ClaimMonth, RxLine, Visit } from '@/types/precheck'
import { setAt } from './autoFields'
import {
  SAMPLE_VALUES,
  SHAPE_LABELS,
  SHAPE_SAMPLES,
  codeName,
  fillSample,
  hasDate,
  siteKeyOf,
  siteText,
  templateFieldOf,
  toEngineTemplate,
  visitDrugNames,
} from './autoTemplate'
import { createMemoEngine, neutralPhrases, type Phrases } from './index'
import { CARM_CHOICES, ENDING_CHOICES, KLG_TEMPLATES, LEVEL_SEPS, MARK_CHOICES, SIDE_STYLES, SONO_CHOICES } from './onboarding/answers'
import { READ_KEYS } from './onboarding/readMemo'

// 엔진 칸 찾기 · 틀 만들기 · 보기 값(specs/memo-auto design.md 4-1절). 진료 · 차트 · 메모는 모두 지어낸 것이다

const rx = (code: string, name = code, qty: number | null = 1): RxLine => ({ code, name, qty, benefit: true, pay: '급여' })
function visit(key: string, lines: string[], rows: RxLine[], chart = '900001'): Visit {
  return { key, chart, date: '2026-11-12', month: '2026-11', name: '가상환자', lines, hints: lines.map(() => null), rx: rows, dx: [], memosInBit: [] }
}
function monthOf(visits: Visit[]): ClaimMonth {
  const rxByDay: ClaimMonth['rxByDay'] = new Map()
  for (const v of visits) {
    const days = rxByDay.get(v.chart) ?? new Map<string, RxLine[]>()
    days.set(v.date, v.rx)
    rxByDay.set(v.chart, days)
  }
  return { visits, rxByDay } as unknown as ClaimMonth
}
/** 진짜 엔진 글: 진료 번호 → 메모 글 */
function render(p: Phrases, visits: Visit[]): Map<string, string> {
  const engine = createMemoEngine(p, {})
  return new Map(engine.analyzeMonth(monthOf(visits)).map((v) => [v.key, engine.fullText(v)]))
}

/** 약 줄이 빈칸 없이 그려지는 지어낸 병원(약 세 줄 · 시술별 약) */
function clinic(): Phrases {
  let p = neutralPhrases()
  p = setAt(p, '/CODEMAP/X19', { n: '덱사', k: 'drug', rg: null })
  p = setAt(p, '/CODEMAP/X21', { n: '트리암', k: 'drug', rg: null })
  p = setAt(p, '/CODEMAP/X88', { n: '하이알', k: 'drug', rg: 'knee', cartilage: true })
  return setAt(p, '/procedureDrugs', {
    KK090: { 덱사: { use: 'include', place: 'afterProc' }, 하이알: { use: 'include', place: 'afterProc' } },
    KK062: { 트리암: { use: 'include', place: 'afterProc' } },
  })
}

describe('templateFieldOf — 그 코드 줄을 그리는 엔진 칸', () => {
  const cases: { name: string; code: string; visit: Visit; prep?: (p: Phrases) => Phrases; path: string; next: string; touches: string[] | 'all' }[] = [
    { name: '참고 줄 memo', code: 'C8140010', visit: visit('a', ['Rt shoulder pain', 'Rt shoulder aspiration'], [rx('C8140010')]), path: '/CODEMAP/C8140010/memo', next: 'NEW {부위} 천자', touches: ['C8140010'] },
    {
      name: '시술 줄 memo',
      code: 'LA247',
      visit: visit('b', ['Rt shoulder pain', 'Rt SSNB'], [rx('LA247')]),
      prep: (p) => setAt(p, '/CODEMAP/LA247/memo', 'SSNB {좌우} 메모'),
      path: '/CODEMAP/LA247/memo',
      next: 'NEW SSNB {좌우}',
      touches: ['LA247'],
    },
    { name: '새 byProc 열쇠(이름)', code: 'LA358', visit: visit('c', ['LBP', 'MBB L4,5 Rt'], [rx('LA358')]), path: '/TPL/byProc/MBB', next: 'NEW MBB L{레벨} {좌우}', touches: ['LA358'] },
    {
      name: '새 byProc 열쇠(templateKey)',
      code: 'LA358',
      visit: visit('d', ['LBP', 'MBB L4,5 Rt'], [rx('LA358')]),
      prep: (p) => setAt(p, '/CODEMAP/LA358/templateKey', 'MBB틀'),
      path: '/TPL/byProc/MBB틀',
      next: 'NEW {시술}',
      touches: ['LA358'],
    },
    {
      name: '이미 있는 byProc 열쇠',
      code: 'LA247',
      visit: visit('e', ['Rt shoulder pain', 'Rt SSNB'], [rx('LA247')]),
      prep: (p) => setAt(p, '/TPL/byProc/SSNB', 'SSNB {좌우} 시행'),
      path: '/TPL/byProc/SSNB',
      next: 'NEW SSNB {좌우}',
      touches: ['LA247'],
    },
    { name: '이름 없는 byProc(신경간내주사)', code: 'KK061', visit: visit('f', ['Lt elbow pain', 'Lt elbow 신경간내주사'], [rx('KK061')]), path: '/TPL/byProc/신경간내주사', next: 'NEW {부위}', touches: ['KK061'] },
    { name: '연골주사 아닌 IA', code: 'KK090', visit: visit('g', ['Rt knee pain', 'Rt knee IA'], [rx('KK090'), rx('X19', '덱사주')]), path: '/TPL/iaEtc', next: 'NEW {부위}{약제}', touches: 'all' },
    { name: '연골주사(병원 틀)', code: 'KK090', visit: visit('h', ['Rt knee pain', 'Rt knee 하이알 2차'], [rx('KK090'), rx('X88', '하이알주')]), path: '/TPL/ara', next: '{좌우} NEW {회차}회차', touches: 'all' },
    {
      name: '연골주사(약 틀)',
      code: 'KK090',
      visit: visit('i', ['Rt knee pain', 'Rt knee 하이알 2차'], [rx('KK090'), rx('X88', '하이알주')]),
      prep: (p) => setAt(p, '/CODEMAP/X88/cartilageMemo', '{좌우} 무릎 {약제} {회차}차'),
      path: '/CODEMAP/X88/cartilageMemo',
      next: '{좌우} NEW {약제} {회차}차',
      touches: ['KK090', 'X88'],
    },
    { name: '건초내주사', code: 'KK062', visit: visit('j', ['Rt wrist pain', 'Rt wrist TS'], [rx('KK062'), rx('X21', '트리암주')]), path: '/TPL/ts', next: 'NEW {부위} 건초{약제}', touches: 'all' },
  ]

  it.each(cases)('AC-10704.3 진짜 엔진: $name 칸에 쓰면 그 코드 줄이 바뀐다', ({ code, visit: v, prep, path, next, touches }) => {
    const base = prep ? prep(clinic()) : clinic()
    const field = templateFieldOf(base, code, v.rx.map((row) => row.code))
    expect(field?.path).toBe(path)
    expect(field?.touches).toEqual(touches)
    const before = render(base, [v]).get(v.key)!
    const after = render(setAt(base, path, next), [v]).get(v.key)!
    expect(before).not.toContain('NEW')
    expect(after).not.toBe(before)
    expect(after).toContain('NEW')
  })

  it('AC-10704.3 template은 지금 엔진이 쓰는 틀이다(새 byProc 열쇠는 TPL.main)', () => {
    const base = clinic()
    expect(templateFieldOf(base, 'LA358')?.template).toBe(base.TPL.main)
    expect(templateFieldOf(base, 'KK090', ['KK090', 'X88'])?.template).toBe(base.TPL.ara)
    expect(templateFieldOf(setAt(base, '/TPL/byProc/MBB', 'MBB 시행'), 'la358')?.template).toBe('MBB 시행')
  })

  it('AC-10704.3 CODEMAP 줄이 없거나 확인 전(pendingReview) 코드는 null', () => {
    const base = clinic()
    expect(templateFieldOf(base, 'ZZ999')).toBeNull()
    expect(templateFieldOf(setAt(base, '/CODEMAP/LA358/pendingReview', true), 'LA358')).toBeNull()
    expect(templateFieldOf(setAt(base, '/CODEMAP/LA358/k', 'skip'), 'LA358')).toBeNull()
  })
})

describe('toEngineTemplate — 비트 줄 → 엔진 틀', () => {
  const p = clinic()
  const ctx = { phrases: p, drugNames: ['하이알', '덱'] }

  it('AC-10704.3 좌우 · 레벨 · 부위 값은 토큰, 줄 앞 표시는 뗀다. 척추 글자는 엔진 {레벨}처럼 앞에 남긴다', () => {
    expect(toEngineTemplate('◈MBB L4,5 Rt 시행함', ctx, '/TPL/byProc/MBB')).toBe('MBB L{레벨} {좌우} 시행함')
    expect(toEngineTemplate('Lt knee IA 시행', ctx, '/TPL/iaEtc')).toBe('{좌우} {부위} IA 시행')
  })

  it('AC-10704.3 그 진료 약 이름(2자 이상, 괄호째)은 {약제}', () => {
    expect(toEngineTemplate('IA injection of - knee(덱사)', { phrases: p, drugNames: ['덱사'] }, '/TPL/iaEtc')).toBe('IA injection of - {부위}{약제}')
    expect(toEngineTemplate('Rt knee 하이알 주사', ctx, '/TPL/iaEtc')).toBe('{좌우} {부위} {약제} 주사')
    expect(toEngineTemplate('Rt knee 덱스 주사', ctx, '/TPL/iaEtc')).toBe('{좌우} {부위} 덱스 주사')
  })

  it('AC-10704.11 {회차}는 ara · cartilageMemo 칸에서만 토큰이 되고, byProc · memo 칸에서는 글자 그대로 남는다', () => {
    expect(toEngineTemplate('Rt knee 하이알 2차', ctx, '/TPL/ara')).toBe('{좌우} {부위} {약제} {회차}차')
    expect(toEngineTemplate('Rt knee 하이알 3회차', ctx, '/CODEMAP/X88/cartilageMemo')).toBe('{좌우} {부위} {약제} {회차}회차')
    expect(toEngineTemplate('Rt knee 하이알 2차', ctx, '/TPL/byProc/IA')).toBe('{좌우} {부위} {약제} 2차')
    expect(toEngineTemplate('Rt knee 하이알 2차', ctx, '/CODEMAP/LA247/memo')).toBe('{좌우} {부위} {약제} 2차')
    expect(toEngineTemplate('Rt knee 3회 시행', ctx, '/TPL/ara')).toBe('{좌우} {부위} {회차}회 시행')
  })

  it('AC-10704.11 그 칸이 모르는 {…}가 남은 틀은 null', () => {
    expect(toEngineTemplate('MBB {기타} Rt', ctx, '/TPL/byProc/MBB')).toBeNull()
    expect(toEngineTemplate('MBB {회차} Rt', ctx, '/TPL/byProc/MBB')).toBeNull()
    expect(toEngineTemplate('MBB } Rt', ctx, '/TPL/byProc/MBB')).toBeNull()
    expect(toEngineTemplate('{좌우} {회차}회차', ctx, '/TPL/ara')).toBe('{좌우} {회차}회차')
  })

  it('AC-10704.9 날짜 모양이 든 줄은 null — L4/5 · C5/6 같은 레벨은 날짜가 아니다', () => {
    expect(hasDate('IA 12/05 Rt')).toBe(true)
    expect(hasDate('2026-12-05 MBB')).toBe(true)
    expect(hasDate('26.12.5 MBB')).toBe(true)
    expect(hasDate('12월 5일 시행')).toBe(true)
    expect(hasDate('MBB L4/5 Rt')).toBe(false)
    expect(hasDate('CPB C5/6')).toBe(false)
    expect(hasDate('하이알 2차')).toBe(false)
    expect(toEngineTemplate('Rt knee IA 12/05', ctx, '/TPL/iaEtc')).toBeNull()
    expect(toEngineTemplate('하이알 2차 2026-12-05', ctx, '/TPL/ara')).toBeNull()
    expect(toEngineTemplate('MBB L4/5 Rt', ctx, '/TPL/byProc/MBB')).toBe('MBB L{레벨} {좌우}')
  })
})

describe('보기 값', () => {
  it('AC-10704.10 fillSample은 정해 둔 보기 값만 쓰고 그 밖 토큰은 그대로 둔다', () => {
    expect(SAMPLE_VALUES).toMatchObject({ 좌우: 'Rt', 부위: 'knee', 레벨: 'L4,5', 회차: '2', 약제: '하이알' })
    expect(fillSample('{좌우} {부위} {레벨} {회차}차 {약제} {투여량} {KLG}', 'MBB')).toBe('Rt knee L4,5 2차 하이알 1 {KLG}')
    expect(fillSample('{시술} 시행', 'MBB')).toBe('MBB 시행')
    expect(fillSample('MBB L{레벨} {좌우}')).toBe('MBB L4,5 Rt')
    expect(fillSample('x'.repeat(400)).length).toBe(300)
  })

  it('AC-10704.10 모양 보기 글은 항목 값마다 빈 글이 아니고 서로 다르다', () => {
    const values: Record<(typeof READ_KEYS)[number], unknown[]> = {
      sideStyle: [...SIDE_STYLES],
      carm: [...CARM_CHOICES, null],
      sono: [...SONO_CHOICES, null],
      ending: [...ENDING_CHOICES, null],
      levelSep: [...LEVEL_SEPS],
      klg: Object.keys(KLG_TEMPLATES),
      mark: [...MARK_CHOICES, ''],
      lineJoin: ['lines', 'oneLine'],
    }
    for (const key of READ_KEYS) {
      const texts = values[key].map((value) => (SHAPE_SAMPLES[key] as (v: unknown) => string)(value))
      expect(texts.every((text) => text.trim() !== '')).toBe(true)
      expect(new Set(texts).size).toBe(texts.length)
      expect(SHAPE_LABELS[key]).toBeTruthy()
    }
    expect(SHAPE_SAMPLES.sideStyle('Rt')).toBe('Rt knee')
    expect(SHAPE_SAMPLES.sideStyle('ko')).toBe('우측 무릎')
    expect(SHAPE_SAMPLES.ending('시행함')).toBe('시행함')
    expect(SHAPE_SAMPLES.levelSep('dash')).toBe('L4-5')
    expect(SHAPE_SAMPLES.klg('plain')).toBe('K-L grade 1/2')
    expect(SHAPE_LABELS.sideStyle).toBe('좌우 표기')
    expect(SHAPE_LABELS.lineJoin).toBe('줄 잇기')
  })
})

describe('도움 함수', () => {
  it('AC-10704.3 visitDrugNames는 약 줄(k drug)의 이름 · 처방 이름 · 시술별 표기만 모은다', () => {
    let p = clinic()
    p = setAt(p, '/procedureDrugs/KK090/덱사/label', '덱사메타손')
    const names = visitDrugNames({ rx: [rx('KK090', '관절강내주사'), rx('X19', '덱사주사')] }, p)
    expect(names).toEqual(expect.arrayContaining(['덱사', '덱사주사', '덱사메타손']))
    expect(names).not.toContain('관절강내주사')
  })

  it('AC-10704.5 부위 글자 → 부위 열쇠, 부위 글은 한글(영문)', () => {
    const p = clinic()
    expect(siteKeyOf('wrist', p)).toBe('wrist')
    expect(siteKeyOf('Knee', p)).toBe('knee')
    expect(siteKeyOf('슬관절', p)).toBe('knee')
    expect(siteKeyOf('없는말', p)).toBeNull()
    expect(siteText('wrist')).toBe('손목(wrist)')
    expect(codeName(p, 'la358')).toBe('MBB')
    expect(codeName(p, 'ZZ1')).toBe('ZZ1')
  })
})

describe('날짜 모양 예외 (AC-10704.12)', () => {
  it('AC-10704.12 1씩 늘어나는 레벨 목록 · K-L 줄의 괄호 등급은 날짜가 아니다', () => {
    expect(hasDate('C-arm guide 하에 Both C-MBB 4/5/6 , CPB , 신경간내주사 시행함')).toBe(false)
    expect(hasDate('Lt T-MBB 4/5/6 , PDNB')).toBe(false)
    expect(hasDate('K-L Grade (2/2)')).toBe(false)
    expect(hasDate('KL grade (3/4)')).toBe(false)
    expect(hasDate('K-L Grade (II/II)')).toBe(false)
    expect(hasDate('양측 슬관절 연골주사 1회차 , FNB, SNB 시행함\nK-L Grade (2/2)')).toBe(false)
  })
  it('AC-10704.12 날짜는 그대로 날짜다', () => {
    expect(hasDate('4/5')).toBe(true)
    expect(hasDate('IA 12/05')).toBe(true)
    expect(hasDate('(12/5) 시행')).toBe(true)
    expect(hasDate('MBB 4/6/8')).toBe(true)
    expect(hasDate('K-L grade 2 · 12/5')).toBe(true)
    expect(hasDate('IA (2/2)')).toBe(true)
    expect(hasDate('양측 IA (2/2)\nK-L Grade (2/2)')).toBe(true)
  })
})
