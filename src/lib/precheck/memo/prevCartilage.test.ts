import { describe, expect, it } from 'vitest'
import type { History, RxLine, Visit } from '@/types/precheck'
import { IA_REGIONS } from './engine'
import { createMemoEngine, ourClinicPhrases, type MemoCode, type Phrases } from './index'

// 연골주사 — 같은 환자 30일 안 지난 비트 메모로 빈칸 채우기(claim-memo-tune REQ-9410, design.md 3-4). 차트·메모 글·날짜는 지어낸 값이다

const NO_TABLES = {}
const CHART = '900001'
const rx = (code: string, qty: number | null = 1): RxLine => ({ code, name: code, qty, benefit: true, pay: '급여' })
const visit = (lines: string[], rows: RxLine[], date = '2026-11-20', chart = CHART): Visit => ({ key: `v-${date}`, chart, date, month: date.slice(0, 7), name: '가상환자01', lines, hints: lines.map(() => null), rx: rows, dx: [], memosInBit: [] })
/** 차트번호 → 날짜 → 비트 메모(처방은 연골주사 날 것) */
const historyOf = (days: Record<string, string>, chart = CHART): History => new Map([[chart, new Map(Object.entries(days).map(([date, memo]) => [date, { codes: ['KK090', 'A49'], memo }]))]])
const ARA = [rx('KK090'), rx('A49')]
/** 처방 연골주사 약이 둘이고 차트가 어느 약도 말하지 않는 날: 엔진이 좌우·부위·회차를 모두 빈칸으로 남긴다 */
const twoDrugs = (ara?: string, lang?: string) => {
  const p = ourClinicPhrases()
  p.CODEMAP.A50 = { n: '히알주', k: 'drug', rg: 'knee', cartilage: true } as MemoCode
  p.procedureDrugs.KK090 = { ...p.procedureDrugs.KK090, 히알주: { use: 'include', place: 'afterProc' } }
  if (ara) p.TPL.ara = ara
  if (lang) p.TPL.cartilageSideLang = lang
  return p
}
const TWO = [rx('KK090'), rx('A49'), rx('A50')]
/** 한 달 분석(이력 함께) 뒤 그 진료의 메모 글·지난 메모로 채운 줄 */
function run(lines: string[], rows: RxLine[], history: History | undefined, p: Phrases = ourClinicPhrases(), date = '2026-11-20') {
  const engine = createMemoEngine(p, NO_TABLES)
  const [v] = engine.analyzeMonth({ visits: [visit(lines, rows, date)], rxByDay: new Map(), ...(history ? { history } : {}) })
  return { text: engine.fullText(v), fills: engine.prevFills(v), prev: v.prevCartilage }
}

describe('REQ-9410 연골주사 — 지난 메모로 빈칸 채우기', () => {
  it("AC-9410.1: 회차가 없는 연골주사 날(11-20), 11-13 비트 메모 '우측 슬관절 강내 연골주사 2회차'면 회차는 3이다", () => {
    const got = run(['Rt knee OA', 'Rt knee 아라간'], ARA, historyOf({ '2026-11-13': '◈우측 슬관절 강내 연골주사 2회차' }))
    expect(got.text).toBe('◈우측 슬관절 강내 연골주사 3회차')
    expect(got.fills).toEqual([{ line: '◈우측 슬관절 강내 연골주사 3회차', date: '2026-11-13', fields: ['회차'] }])
    expect(got.prev).toEqual({ date: '2026-11-13', side: '우측', site: 'knee', round: 2 })
  })

  it('AC-9410.1: 지난 메모가 여러 줄이어도 연골주사 줄을 찾는다', () => {
    const got = run(['Rt knee OA', 'Rt knee 아라간'], ARA, historyOf({ '2026-11-13': '◈MBB L 4,5 Rt\n◈우측 슬관절 강내 연골주사 2회차\n\n환자 증상 호소 심함' }))
    expect(got.text).toBe('◈우측 슬관절 강내 연골주사 3회차')
  })

  it('AC-9410.2: 엔진이 연골주사 줄에 [좌우 확인]·[부위 확인]을 남기면 지난 메모 연골주사 줄의 좌우·부위로 채운다', () => {
    const p = twoDrugs('{좌우} {부위} 관절강내 연골주사 {회차}회차')
    expect(run(['f/u'], TWO, undefined, p).text).toBe('◈[좌우 확인] [부위 확인] 관절강내 연골주사 [회차 확인]')
    const got = run(['f/u'], TWO, historyOf({ '2026-11-13': '◈우측 knee 관절강내 연골주사 2회차' }), p)
    expect(got.text).toBe('◈우측 knee 관절강내 연골주사 3회차')
    expect(got.fills).toEqual([{ line: '◈우측 knee 관절강내 연골주사 3회차', date: '2026-11-13', fields: ['좌우', '부위', '회차'] }])
  })

  it('AC-9410.2: 기본 연골주사 틀에서 부위를 채우면 그 부위로 틀을 고른다(무릎이면 슬관절 강내)', () => {
    const got = run(['f/u'], TWO, historyOf({ '2026-11-13': '◈우측 슬관절 강내 연골주사 2회차' }), twoDrugs())
    expect(got.text).toBe('◈우측 슬관절 강내 연골주사 3회차')
    expect(got.fills[0].fields).toEqual(['좌우', '부위', '회차'])
  })

  it("AC-9410.2: 틀과 맞지 않는 지난 줄도 '회차'와 연골주사 말이 함께 들면 그 줄에서 읽는다", () => {
    const got = run(['f/u'], TWO, historyOf({ '2026-11-13': '◈Rt shoulder 관절강내 연골주사 2회차' }), twoDrugs())
    expect(got.prev).toEqual({ date: '2026-11-13', side: '우측', site: 'shoulder', round: 2 })
    expect(got.text).toBe('◈우측 shoulder 관절강내 연골주사 3회차')
  })

  it('AC-9410.2: 연골주사 좌우 글이 영문(cartilageSideLang en)이면 채우는 좌우도 영문이다', () => {
    const got = run(['f/u'], TWO, historyOf({ '2026-11-13': '◈우측 knee 관절강내 연골주사 2회차' }), twoDrugs('{좌우} {부위} 관절강내 연골주사 {회차}회차', 'en'))
    expect(got.text).toBe('◈Rt knee 관절강내 연골주사 3회차')
  })

  it("AC-9410.3: 이번 차트로 엔진이 이미 채운 칸(차트 'Lt')은 지난 메모가 '우측'이어도 바꾸지 않는다", () => {
    const got = run(['Lt knee OA', 'Lt knee 아라간'], ARA, historyOf({ '2026-11-13': '◈우측 슬관절 강내 연골주사 2회차' }))
    expect(got.text).toBe('◈좌측 슬관절 강내 연골주사 3회차')
    expect(got.fills).toEqual([{ line: '◈좌측 슬관절 강내 연골주사 3회차', date: '2026-11-13', fields: ['회차'] }])
  })

  it('AC-9410.3: 차트에 회차가 있으면 회차도 바꾸지 않고 채운 줄이 없다', () => {
    const got = run(['Rt knee 아라간 1차'], ARA, historyOf({ '2026-11-13': '◈우측 슬관절 강내 연골주사 2회차' }))
    expect(got.text).toBe('◈우측 슬관절 강내 연골주사 1회차')
    expect(got.fills).toEqual([])
  })

  it('AC-9410.4: 지난 메모가 30일보다 전이면 지금처럼 빈칸이다(30일째는 본다)', () => {
    const lines = ['Rt knee OA', 'Rt knee 아라간']
    expect(run(lines, ARA, historyOf({ '2026-10-20': '◈우측 슬관절 강내 연골주사 2회차' })).text).toBe('◈우측 슬관절 강내 연골주사 [회차 확인]')
    expect(run(lines, ARA, historyOf({ '2026-10-21': '◈우측 슬관절 강내 연골주사 2회차' })).text).toBe('◈우측 슬관절 강내 연골주사 3회차')
  })

  it('AC-9410.4: 연골주사 줄이 없거나 회차 숫자를 읽을 수 없으면 지금처럼 빈칸이다', () => {
    const lines = ['Rt knee OA', 'Rt knee 아라간']
    const none = run(lines, ARA, historyOf({ '2026-11-13': '◈MBB L 4,5 Rt' }))
    expect(none.text).toBe('◈우측 슬관절 강내 연골주사 [회차 확인]')
    expect(none.prev).toBeNull()
    expect(none.fills).toEqual([])
    const unread = run(lines, ARA, historyOf({ '2026-11-13': '◈우측 슬관절 강내 연골주사 몇회차' }))
    expect(unread.prev).toEqual({ date: '2026-11-13', side: '우측', site: 'knee', round: null })
    expect(unread.text).toBe('◈우측 슬관절 강내 연골주사 [회차 확인]')
  })

  it('AC-9410.4: 30일 안에 연골주사 줄이 있는 날이 여럿이면 가장 가까운 날 것 하나만 본다', () => {
    const lines = ['Rt knee OA', 'Rt knee 아라간']
    expect(run(lines, ARA, historyOf({ '2026-11-01': '◈우측 슬관절 강내 연골주사 1회차', '2026-11-13': '◈우측 슬관절 강내 연골주사 2회차' })).text).toBe('◈우측 슬관절 강내 연골주사 3회차')
  })

  it('AC-9410.4: 더 가까운 날 메모에 연골주사 줄이 없으면 건너뛰고, 30일 안 그 앞 날의 연골주사 줄로 채운다', () => {
    const lines = ['Rt knee OA', 'Rt knee 아라간']
    const got = run(lines, ARA, historyOf({ '2026-11-01': '◈우측 슬관절 강내 연골주사 1회차', '2026-11-13': '◈우측 슬관절 강내 연골주사 2회차', '2026-11-18': '◈MBB L 4,5 Rt' }))
    expect(got.text).toBe('◈우측 슬관절 강내 연골주사 3회차')
    expect(got.prev).toEqual({ date: '2026-11-13', side: '우측', site: 'knee', round: 2 })
    expect(got.fills).toEqual([{ line: '◈우측 슬관절 강내 연골주사 3회차', date: '2026-11-13', fields: ['회차'] }])
  })

  it('AC-9410.4: 30일 안 메모 어디에도 연골주사 줄이 없으면 지금처럼 빈칸이다(30일보다 전 연골주사 줄은 보지 않는다)', () => {
    const lines = ['Rt knee OA', 'Rt knee 아라간']
    const got = run(lines, ARA, historyOf({ '2026-10-10': '◈우측 슬관절 강내 연골주사 2회차', '2026-11-06': '◈SNB L5 Rt', '2026-11-18': '◈MBB L 4,5 Rt' }))
    expect(got.text).toBe('◈우측 슬관절 강내 연골주사 [회차 확인]')
    expect(got.prev).toBeNull()
    expect(got.fills).toEqual([])
  })

  it('AC-9410.4: 메모가 빈 날·이번 날·뒤 날·다른 환자의 메모는 지난 메모로 보지 않는다', () => {
    const lines = ['Rt knee OA', 'Rt knee 아라간']
    expect(run(lines, ARA, historyOf({ '2026-11-13': '◈우측 슬관절 강내 연골주사 2회차', '2026-11-18': '  ' })).text).toBe('◈우측 슬관절 강내 연골주사 3회차')
    expect(run(lines, ARA, historyOf({ '2026-11-20': '◈우측 슬관절 강내 연골주사 2회차', '2026-11-25': '◈우측 슬관절 강내 연골주사 3회차' })).text).toBe('◈우측 슬관절 강내 연골주사 [회차 확인]')
    expect(run(lines, ARA, historyOf({ '2026-11-13': '◈우측 슬관절 강내 연골주사 2회차' }, '900002')).text).toBe('◈우측 슬관절 강내 연골주사 [회차 확인]')
  })

  it('AC-9410.4: 이력을 넘기지 않으면 지금 글 그대로이고 지난 메모 칸이 없다', () => {
    const got = run(['Rt knee OA', 'Rt knee 아라간'], ARA, undefined)
    expect(got.text).toBe('◈우측 슬관절 강내 연골주사 [회차 확인]')
    expect(got.prev).toBeUndefined()
    expect(got.fills).toEqual([])
  })

  it('AC-9410.1: 이력이 있어도 연골주사 아닌 줄은 바뀌지 않는다', () => {
    const got = run(['Rt knee IA'], [rx('KK090')], historyOf({ '2026-11-13': '◈우측 슬관절 강내 연골주사 2회차' }))
    expect(got.text).toBe('◈IA injection of - knee')
    expect(got.fills).toEqual([])
  })
})

describe('AC-9411.3 재료: IA 관절 부위 내보내기', () => {
  it('AC-9411.3: IA_REGIONS는 KK090·KK062가 받는 관절·손·발이다', () => {
    expect(IA_REGIONS).toEqual(['shoulder', 'knee', 'ankle', 'elbow', 'wrist', 'hip', 'hand', 'foot'])
  })
})
