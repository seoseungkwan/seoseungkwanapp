import { afterEach, describe, expect, it, vi } from 'vitest'
import { CARD_SPECS } from '@/components/admin/compare/stats/cells'
import type { AnySpan } from '@/components/admin/compare/stats/period'
import type { ReadStep } from '@/components/admin/compare/stats/plan'
import { WHY_LONG } from '@/components/admin/compare/stats/reasons'
import { modelOf } from '@/components/admin/compare/stats/rows'
import { compareTab, exceptionsOf, serve, tabBoard, TEST_TODAY, testClinic, type FakeClinic } from '@/components/admin/compare/stats/testParts'
import { cellText, fmtValue } from '@/components/stats/board/format'
import { cardModel } from '@/components/stats/board/models'
import { BOARD_ITEMS, itemById } from '@/components/stats/board/registry'
import { readNumbers } from '@/lib/mediai/numbers/read'
import type { AskHospital } from '@/lib/mediai/numbers/types'
import type { SavedSnapshotRow } from '@/types/snapshot'
import type { BoardCtx, ItemId } from '@/types/statsBoard'
import { readDx } from '../dx/read'
import { createAnswer } from './answer'
import type { LoadReads } from './load'
import { readStats } from './read'
import { dimText, tellPart } from './tell'
import type { Look, StatsAsk, Told } from './types'
import { whenOf } from './when'

// 질문 글 → 답 글(spec mediai-stats TASK-5). 지어낸 의원의 줄로 답하는 가짜 읽기를 끼워 읽기 · 불러오기 · 맞추기 · 글을 이어서 돌려 본다.
// 견주는 쪽은 늘 같은 줄로 통계 탭이 그리는 카드(tabBoard)다

const server = vi.hoisted(() => ({ client: null as unknown }))
vi.mock('@/lib/supabase/browser', () => ({ supabaseBrowser: () => server.client }))

const SLOW = 300_000
const NOV: AnySpan = { kind: 'month', month: '2026-11' }
const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T
const many = testClinic('many')
const single = testClinic('single')
const uis = testClinic('uis')
/** 같은 자료로 이름만 다른 의원 */
const twin = (id: string, name: string, change: Partial<FakeClinic> = {}): FakeClinic => ({ ...many, hospital: { ...many.hospital, id, name, own: false }, ...change })
const bare = twin('h-bare', '지어낸 마루의원', { snapshots: [] })
const hospitalOf = ({ hospital }: FakeClinic): AskHospital => ({ id: hospital.id, name: hospital.name, mine: hospital.own })

/** 가짜 읽기: 무엇을 불렀는지 '의원|읽기'로 적는다. stop이 약속을 주면 그것을 기다린다(멈춤 · 실패) */
function fake(clinics: readonly FakeClinic[], stop: (call: string) => Promise<void> | undefined = () => undefined) {
  const calls: string[] = []
  const of = (id: string) => clinics.find(({ hospital }) => hospital.id === id)!
  async function give<T>(call: string, rows: () => T[]): Promise<T[]> {
    calls.push(call)
    await stop(call)
    return rows()
  }
  const step = (id: string, one: object, name: string) => give(`${id}|${name}`, () => serve(of(id), { id: name, ...one } as ReadStep))
  const reads: LoadReads = {
    admin: async (kind, ids, from, to) => {
      const fn = kind === 'clinic_emr' ? 'admin_uis_rows' : 'admin_rows'
      return (await step(ids.join(), { fn, kind, from, to }, `${fn}|${kind}`)).map((row) => ({ hospitalId: ids[0]!, row: row as Record<string, unknown> }))
    },
    compare: (kind, id, from, to) => step(id, { fn: 'compare', kind, from, to }, `compare|${kind}`),
    snapshot: async (id, key, part) => (await step(id, { fn: 'snapshot', key, part }, `snapshot|${key}|${part}`)) as SavedSnapshotRow[],
    board: (id, key) => give(`${id}|board|${key}`, () => copy(of(id).snapshots.filter((row) => row.part === 'board' && row.key === key))),
    peers: (key) => give(`peers|${key}`, () => [{ metric: 'visits' as const, median: 120, n: 5 }]),
  }
  return { reads, calls, taken: () => calls.splice(0) }
}

/** 질문 글 → 답. 화면이 하는 차례 그대로: 다섯 숫자 읽기 → 통계 읽기 → 답. 모두 실패면 null */
async function tell(question: string, clinics: readonly FakeClinic[] = [many], reads = fake(clinics).reads): Promise<Told | null> {
  const hospitals = clinics.map(hospitalOf)
  const first = readNumbers(question, { today: TEST_TODAY, hospitals })
  if (first?.kind === 'ask') throw new Error(`다섯 숫자로 답하는 글: ${question}`)
  const read = readStats(question, { today: TEST_TODAY, hospitals, isAdmin: true, why: first?.why ?? null })
  if (read === null) throw new Error(`통계 질문이 아님: ${question}`)
  return read.kind === 'say' ? { text: read.text, found: null } : createAnswer(reads)(read, TEST_TODAY)
}
const linesOf = async (question: string, clinics: readonly FakeClinic[] = [many]) => (await tell(question, clinics))!.text.split('\n')
const askOf = (card: ItemId, more: Partial<StatsAsk> = {}): StatsAsk => ({
  kind: 'stats',
  hospitals: [hospitalOf(many)],
  card,
  days: { from: '2026-11-01', to: '2026-11-30' },
  recent: null,
  cmp: 'prev',
  than: null,
  words: [],
  daily: false,
  heard: [],
  ...more,
})
const none = (word: string, josa = '은') => `‘${word}’${josa} 이 병원 통계에 없어요. 처방이나 원장님 이름이면 통계 탭에 적힌 이름으로 다시 물어봐 주세요.`
/** 자기 병원 하나를 물었으면 없는 말 다음 줄에 고른 통계를 알린다 */
const again = (word: string, josa: string, how: string) => `${none(word, josa)}\n그 말을 빼고 이렇게 물어보시면 돼요: ${how}`
const FAILED = '숫자를 불러오지 못했어요. 잠시 뒤 다시 물어봐 주세요.'
const NO_DATES = '날짜를 적지 않아 지난달로 답했어요.'
const ON_DATES = '하루나 한 주처럼 고른 날짜로는 원장님 한 분이나 처방 하나만 따로 셀 수 없어요. 지난달이나 최근 30일처럼 다시 물어봐 주세요.'
const COUNTED = /\d+(명|건|원|%|분|만)/

afterEach(() => {
  vi.useRealTimers()
})

// ── 89개 모두 ────────────────────────────────────────────────

describe('AC-13501.1 · AC-13504.1 통계 이름으로 물으면 그 카드의 숫자', () => {
  it('AC-13501.1 · AC-13504.1: 89개 모두 제목을 그대로 적으면 그 통계이고, 글의 숫자가 통계 탭 카드의 숫자다', async () => {
    const answer = createAnswer(fake([many]).reads)
    const empty: ItemId[] = []
    for (const item of BOARD_ITEMS) {
      const read = readStats(item.title, { today: TEST_TODAY, hospitals: [hospitalOf(many)], isAdmin: true, why: null })
      if (read?.kind !== 'stats') throw new Error(`못 고른 제목 ${item.id}`)
      expect(read.card).toBe(item.id)
      const told = (await answer(read, TEST_TODAY))!
      expect([item.id, told.found]).toEqual([item.id, `통계 탭 ‘${item.title}’`])
      const lines = told.text.split('\n')
      expect([item.id, lines[0]?.startsWith('지어낸 가온의원 · '), lines[1], lines.length > 2]).toEqual([item.id, true, item.title, true])

      const when = whenOf(read, item, CARD_SPECS.find(({ id }) => id === item.id)!, TEST_TODAY)
      if ('kind' in when) throw new Error(`기간 없음 ${item.id}`)
      const hows = exceptionsOf(item.id, when.span).map(({ how }) => how)
      if (hows.includes('other')) continue // 의원 비교가 값이 다르다고 정한 것(tell.test.ts가 따로 본다). c92는 아래 시험
      const tab = cardModel(item, tabBoard(many, when.span, { same: hows.includes('same-data') }).data, { doc: null, rx: { kind: 'all' }, cmp: 'prev' })
      if (tab.kind !== 'ok') {
        empty.push(item.id)
        continue
      }
      if (tab.num !== null) expect([item.id, lines[2]]).toEqual([item.id, expect.stringContaining(fmtValue(tab.num.value, tab.num.unit, tab.num.digits))])
      // 줄 이름이 다르거나 날마다 표면 줄을 견주지 않는다. c43은 그 의원이 골라 둔 처방의 줄만 보인다(모두 tell.test.ts가 따로 본다)
      if (hows.includes('names') || hows.includes('lines') || tab.table.head[0] === '날' || item.id === 'c43') continue
      for (const row of tab.table.rows.slice(0, 12)) {
        const label = cellText(row[tab.table.lefts.at(-1) ?? 0])
        const digits = row.flatMap((cell, i) => (tab.table.lefts.includes(i) ? [] : (cellText(cell).match(/[\d,.]*\d/g) ?? []))).filter((one) => Number(one.replace(/,/g, '')) !== 0)
        const line = lines.find((one) => one.includes(label) && digits.every((digit) => one.includes(digit)))
        if (digits.length > 0) expect([item.id, label, digits, line !== undefined]).toEqual([item.id, label, digits, true])
      }
    }
    // 지난달이면 셀 것이 없는 카드(까닭 글이 나온다)
    expect(empty).toEqual(['c30', 'c34', 'c38'])
  }, SLOW)

  it('AC-13504.1: 날짜를 적지 않은 답은 끝에 지난달로 답했다고 적고, 적었으면 적지 않는다', async () => {
    const lines = await linesOf('무슨 요일에 매출이 많나요')
    expect(lines.slice(0, 2)).toEqual(['지어낸 가온의원 · 11월 1일 ~ 11월 30일', '무슨 요일에 매출이 많나요?'])
    expect(lines.at(-1)).toBe(NO_DATES)
    expect(await linesOf('지난달 요일별 매출')).not.toContain(NO_DATES)
  }, SLOW)
})

// ── 이어서 ───────────────────────────────────────────────────

describe('AC-13503.3 질문 글 → 답 글', () => {
  it('AC-13503.3: 표의 줄을 짚으면 그 줄만이고 전체의 큰 숫자가 없다', async () => {
    const lines = await linesOf('지난달 화요일 매출')
    expect(lines.slice(0, 3)).toEqual(['지어낸 가온의원 · 11월 1일 ~ 11월 30일', '무슨 요일에 매출이 많나요?', '화: 매출 137만 원 · 내원 18건 · 한 번 평균 진료비 76,172원'])
    expect(lines.filter((line) => /^[월수목금토]: /.test(line))).toEqual([])
  }, SLOW)

  it('AC-13503.3: 원장님 이름은 원장님별 표에서 그 줄이고, 원장님으로 나뉘는 통계에서는 그 원장님만의 숫자다', async () => {
    const line = '나래봄: 환자 22명 · 신환 9명 · 내원 38건 · 매출 275만원 · 한 번 평균 진료비 72,563원 · 매출 중 비율 36.7%'
    expect((await linesOf('지난달 나래봄 원장님 매출')).slice(1, 3)).toEqual(['원장님별 환자·매출', line])
    const alone = await createAnswer(fake([many]).reads)(askOf('c18', { words: ['나래봄'] }), TEST_TODAY)
    expect(alone!.text.split('\n').slice(1, 3)).toEqual(['신환 수 (나래봄 원장님)', expect.stringMatching(/^9명/)])
  }, SLOW)

  it('AC-13503.3: 이씨 원장님은 그분만의 숫자이고, 이씨가 없는 병원이면 없는 말이다. 모든 원장님 합계로 답하지 않는다', async () => {
    const lee = JSON.parse(JSON.stringify(many).replaceAll('나래봄', '이나래')) as FakeClinic
    const lines = await linesOf('지난달 이원장님 신환 몇 명', [lee])
    expect(lines.slice(1, 2)).toEqual(['원장님별 신환'])
    expect(lines.filter((line) => /^이나래: .*9명/.test(line))).toHaveLength(1)
    expect(lines.filter((line) => /^도담결/.test(line))).toEqual([])
    expect(await tell('지난달 이원장님 신환 몇 명')).toEqual({ text: again('이원장', '은', '원장님별 신환'), found: null })
  }, SLOW)

  it('AC-13503.3: 치료 이름은 그 줄이거나 그 처방만의 숫자다', async () => {
    expect((await linesOf('지난달 충격파 몇 건')).slice(1)).toEqual(['치료 건수', '충격파: 건수 9건 · 10월보다 ▼ −10.0%'])
    const answer = createAnswer(fake([many]).reads)
    const headOf = async (word: string) => (await answer(askOf('c18', { words: [word] }), TEST_TODAY))!.text.split('\n').slice(1, 3)
    expect(await headOf('MT200')).toEqual(['신환 수 (도수치료 30분)', expect.stringMatching(/^8명/)])
    expect(await headOf('도수')).toEqual(['신환 수 (도수치료)', expect.stringMatching(/^13명/)])
  }, SLOW)

  it('AC-13503.3: 어디에도 없는 말이면 숫자 없이 없는 말이라는 글 하나이고 찾은 곳이 없다', async () => {
    // 뒤 글은 질문 읽기가 '신환'의 오타로 보는 글이다. 병원 이름일 수 있어 신환 줄로 답하지 않는다
    for (const [question, how] of [['지난달 신화 요일별 매출', '무슨 요일에 매출이 많나요?'], ['지난달 신화 환자가 머문 시간', '환자가 머문 시간']] as const) expect([question, await tell(question)]).toEqual([question, { text: again('신화', '는', how), found: null }])
    expect(await tell('지난달 나래 원장님별 매출')).toEqual({ text: again('나래', '는', '원장님별 환자·매출'), found: null })
    const answer = createAnswer(fake([many]).reads)
    for (const { id, title } of BOARD_ITEMS.filter((item) => item.id !== 'c92')) {
      expect([id, await answer(askOf(id, { days: null, words: ['신화'] }), TEST_TODAY)]).toEqual([id, { text: again('신화', '는', id === 'c1' ? `지난달 ${title}` : title), found: null }])
    }
  }, SLOW)

  it('AC-13503.3: 안내한 글을 그대로 다시 물으면 89개 모두 답이 나온다(그 통계이거나 다섯 숫자)', async () => {
    const others = [twin('h-noon', '지어낸 노을의원'), twin('h-duna', '지어낸 두나의원')].map(hospitalOf)
    const answer = createAnswer(fake([many]).reads)
    const seen: ItemId[] = []
    for (const { id } of BOARD_ITEMS) {
      const told = await answer(askOf(id, { days: null, words: ['신화'] }), TEST_TODAY)
      const how = told!.text.split('\n그 말을 빼고 이렇게 물어보시면 돼요: ')[1]!
      for (const hospitals of [[hospitalOf(many)], [...others, hospitalOf(many)]]) {
        const known = { today: TEST_TODAY, hospitals }
        const first = readNumbers(how, known)
        if (first?.kind === 'ask') {
          expect([id, first.hospitals.map((one) => one.id)]).toEqual([id, [many.hospital.id]])
          continue
        }
        expect([id, readDx(how)]).toEqual([id, null])
        const read = readStats(how, { ...known, isAdmin: true, why: first?.why ?? null })
        expect([id, read]).toEqual([id, expect.objectContaining({ kind: 'stats', card: id, hospitals: [hospitalOf(many)], words: [] })])
        if (read?.kind === 'stats') expect([id, (await answer(read, TEST_TODAY))!.found]).toEqual([id, `통계 탭 ‘${itemById(id)!.title}’`])
      }
      seen.push(id)
    }
    expect(seen).toHaveLength(89)
  }, SLOW)

  it('AC-13503.3: 다른 병원이나 여러 병원을 물었으면 자기 병원 통계를 권하지 않는다', async () => {
    const other = twin('h-noon', '지어낸 노을의원')
    const answer = createAnswer(fake([many, other]).reads)
    for (const clinics of [[other], [many, other]]) {
      expect(await answer(askOf('c18', { hospitals: clinics.map(hospitalOf), words: ['신화'] }), TEST_TODAY)).toEqual({ text: none('신화', '는'), found: null })
    }
    expect(await tell('노을의원 지난달 신화 요일별 매출', [many, other])).toEqual({ text: none('신화', '는'), found: null })
  }, SLOW)

  it('AC-13503.3: 모르는 병원 이름이면 자료를 읽지도 않고 없는 말이다. 다른 병원이나 자기 병원 숫자로 답하지 않는다', async () => {
    const other = twin('h-noon', '지어낸 노을의원')
    for (const question of ['노원의원 지난달 요일별 매출', '신화정형외과 지난달 성별 비율', '주사랑의원 지난달 치료별 매출', '도수의원 지난달 치료별 매출']) {
      const { reads, calls } = fake([many, other])
      const told = await tell(question, [many, other], reads)
      expect([question, told, calls]).toEqual([question, { text: none(question.split(' ')[0]!, question.startsWith('신화') ? '는' : '은'), found: null }, []])
    }
  }, SLOW)

  it('AC-13503.3: 남은 말이 여럿에 맞으면 고르게 한다', async () => {
    const told = await createAnswer(fake([many]).reads)(askOf('c22', { words: ['도수'] }), TEST_TODAY)
    expect(told).toEqual({ text: '‘도수’에 맞는 것이 여럿이에요. 이 가운데 하나로 다시 물어봐 주세요.\n· 도수치료 30분\n· 도수치료 20분', found: null })
  }, SLOW)

  it('AC-13501.9: 이름의 오타를 고쳐 읽었으면 답 맨 끝에 무엇으로 보았는지 적는다', async () => {
    const told = await createAnswer(fake([many]).reads)(askOf('c18', { days: null, words: ['나래봉'], heard: [{ from: '신한', to: '신환' }] }), TEST_TODAY)
    expect(told!.text.split('\n')[1]).toBe('신환 수 (나래봄 원장님)')
    expect(told!.text.split('\n').slice(-2)).toEqual([NO_DATES, '‘신한’을 ‘신환’으로, ‘나래봉’을 ‘나래봄’으로 보고 답했어요.'])
    expect((await linesOf('지난달 요일뵬 매출')).at(-1)).toBe('‘요일뵬’을 ‘요일별’로 보고 답했어요.')
    expect((await linesOf('지난달 도슈 몇 건')).slice(1)).toEqual(['치료 건수', '도수치료: 건수 44건 · 10월보다 ▼ −13.7%', '‘도슈’를 ‘도수’로 보고 답했어요.'])
    expect((await linesOf('지난달 물리치로 매출')).at(-1)).toBe('‘물리치로’를 ‘물리치료’로 보고 답했어요.')
  }, SLOW)

  it('AC-13503.3: 달이 칸인 표에서 달과 원장님을 함께 짚으면 둘 다 지킨다', async () => {
    const told = await createAnswer(fake([many]).reads)(askOf('c52', { days: { from: '2026-09-01', to: '2026-09-30' }, words: ['나래봄'] }), TEST_TODAY)
    const lines = told!.text.split('\n')
    expect(lines[0]).toBe('지어낸 가온의원 · 9월 1일 ~ 9월 30일')
    expect(lines.filter((line) => /^(나래봄|도담결|마루솔)/.test(line))).toEqual([expect.stringMatching(/^나래봄: \d/)])
  }, SLOW)
})

// ── 나누기 ───────────────────────────────────────────────────

describe('AC-13503.2 원장님 · 처방으로 나눈 숫자', () => {
  const LOOK: Look = { rows: [], doc: null, rx: null, heard: [] }
  const real = tabBoard(many, NOV).data
  const same = tabBoard(many, NOV, { same: true }).data
  const doc = { code: 'DA', name: '나래봄' }
  const groupKey = real.clinic.groups.find(({ name }) => name === '도수치료')!.key
  /** 통계 탭에서 그 원장님 · 처방을 골랐을 때의 카드로 지은 글 */
  function fromTab(id: ItemId, look: Partial<Look>): string {
    const item = itemById(id)!
    const spec = CARD_SPECS.find((one) => one.id === id)!
    const when = whenOf({ days: null, recent: null, cmp: 'prev', than: null }, item, spec, TEST_TODAY)
    if ('kind' in when) throw new Error(id)
    const isNov = JSON.stringify(when.span) === JSON.stringify(NOV)
    const data = !isNov ? tabBoard(many, when.span).data : exceptionsOf(id, NOV).some(({ how }) => how === 'same-data') ? same : real
    const state = { ...compareTab(many, item.tab, when.span), data }
    const ctx: BoardCtx = { doc: look.doc?.code ?? null, rx: look.rx?.pick ?? { kind: 'all' }, cmp: 'prev' }
    const part = tellPart({ hospital: many.hospital, item, spec, when, look: { ...LOOK, ...look }, model: modelOf(id, state, ctx), state, today: TEST_TODAY, cmp: 'prev', daily: false })
    return when.note === 'lastMonth' ? `${part}\n${NO_DATES}` : part
  }
  const answer = createAnswer(fake([many]).reads)
  const toldOf = async (card: ItemId, words: string[]) => (await answer(askOf(card, { days: null, words }), TEST_TODAY))!
  /** 머리 두 줄과 끝 글을 뺀 줄 가운데, 짚은 이름이 없는데 숫자를 말하는 줄(전체 숫자로 답한 것) */
  const wholeLines = (text: string, name: string) =>
    text
      .split('\n')
      .slice(2)
      .filter((line) => line !== NO_DATES && /^[^:]+: /.test(line) && !line.includes(name) && COUNTED.test(line))

  it('AC-13503.2: 원장님으로 나뉘는 통계 모두 통계 탭에서 그 원장님을 골랐을 때와 같은 글이고, 나머지는 나눌 수 없다는 글이거나 그 원장님 줄뿐이다', async () => {
    const [split, rows, dim]: ItemId[][] = [[], [], []]
    for (const item of BOARD_ITEMS.filter(({ id }) => id !== 'c92')) {
      const { text, found } = await toldOf(item.id, ['나래봄'])
      if (text === dimText(item, 'doc')) {
        expect([item.id, !item.doc || fromTab(item.id, { doc }).includes(text), found]).toEqual([item.id, true, null])
        dim!.push(item.id)
      } else if (item.doc && item.id !== 'c39') {
        expect([item.id, text]).toEqual([item.id, fromTab(item.id, { doc })])
        split!.push(item.id)
      } else {
        expect([item.id, wholeLines(text, '나래봄')]).toEqual([item.id, []])
        rows!.push(item.id)
      }
    }
    expect(split).toHaveLength(BOARD_ITEMS.filter((item) => item.doc).length - 1 - dim!.filter((id) => itemById(id)!.doc).length)
    expect(dim!.filter((id) => itemById(id)!.doc)).toEqual(['c4', 'c10', 'c23'])
    expect(rows).toEqual(expect.arrayContaining(['c39', 'c24', 'c50', 'c51', 'c52', 'c53a', 'c53b', 'c53d', 'c55', 'c56', 'c57', 'c58', 'c59', 'c60']))
    expect(dim).toEqual(expect.arrayContaining(['c53c', 'c54', 'c102', 'c10']))
  }, SLOW)

  it.each([['묶음', '도수치료', { kind: 'group', key: groupKey }, '도수치료'], ['코드', 'MT200', { kind: 'code', code: 'MT200' }, '도수치료 30분']] as const)(
    'AC-13503.2: 처방 %s으로 나뉘는 통계도 통계 탭과 같은 글이고, 같은 숫자를 낼 수 없으면 나눌 수 없다는 글이다',
    async (_kind, word, pick, name) => {
      const [split, rows, dim]: ItemId[][] = [[], [], []]
      for (const item of BOARD_ITEMS.filter(({ id }) => id !== 'c92')) {
        const { text, found } = await toldOf(item.id, [word])
        if (text === dimText(item, 'rx')) {
          const cannot = !item.rx || (pick.kind === 'code' && ['c88', 'c52'].includes(item.id)) || fromTab(item.id, { rx: { pick, name } }).includes(text)
          expect([item.id, cannot, found]).toEqual([item.id, true, null])
          dim!.push(item.id)
        } else if (item.rx && text.split('\n')[1] === `${item.title} (${name})`) {
          expect([item.id, text]).toEqual([item.id, fromTab(item.id, { rx: { pick, name } })])
          split!.push(item.id)
        } else {
          expect([item.id, wholeLines(text, '도수')]).toEqual([item.id, []]) // 도수치료가 그 표의 줄이거나, 여럿이거나, 빈 까닭이다
          rows!.push(item.id)
        }
      }
      expect(split!.length).toBeGreaterThan(25)
      expect(split).toEqual(expect.arrayContaining(['c1', 'c18', 'c19', 'c69', 'c32', 'c50', ...(pick.kind === 'group' ? ['c88', 'c52'] : [])]))
      expect(dim!.length).toBeGreaterThan(15)
      expect(rows!.length).toBeGreaterThan(0)
    },
    SLOW,
  )

  it('AC-13503.2: 원장님과 처방 묶음을 함께 골라도 통계 탭과 같은 글이다', async () => {
    const rx = { pick: { kind: 'group', key: groupKey }, name: '도수치료' } as const
    const [split, rows, dim]: ItemId[][] = [[], [], []]
    for (const item of BOARD_ITEMS.filter((one) => one.doc && one.rx)) {
      const { text } = await toldOf(item.id, ['나래봄', '도수치료'])
      const title = text.split('\n')[1]
      if (title === `${item.title} (나래봄 원장님 · 도수치료)`) {
        expect([item.id, text]).toEqual([item.id, fromTab(item.id, { doc, rx })])
        split!.push(item.id)
      } else if (title === `${item.title} (나래봄 원장님)`) {
        expect([item.id, wholeLines(text, '도수치료')]).toEqual([item.id, []]) // 도수치료가 그 원장님 표의 줄이다
        rows!.push(item.id)
      } else {
        expect([item.id, fromTab(item.id, { doc, rx }).includes(text) || fromTab(item.id, { doc }).includes(text)]).toEqual([item.id, true])
        dim!.push(item.id)
      }
    }
    expect(split).toEqual(expect.arrayContaining(['c1', 'c18', 'c8', 'c69', 'c77']))
    expect(rows).toEqual(expect.arrayContaining(['c45', 'c42', 'cRX']))
    expect(dim).toEqual(['c89', 'c88', 'c4'])
  }, SLOW)

  it('AC-13503.2: 자르지 않은 저장본은 이름이 남았을 때만 부르고, 처방 이름표는 그래도 남았을 때만 부른다', async () => {
    const { reads, taken } = fake([many])
    const called = async (card: ItemId, words: string[]) => {
      await createAnswer(reads)(askOf(card, { words }), TEST_TODAY)
      const calls = taken()
      return [calls.some((call) => call.includes('|board|')), calls.some((call) => call.includes('rx_codes'))]
    }
    expect(await called('c8', [])).toEqual([false, false])
    expect(await called('c8', ['화요일'])).toEqual([false, false])
    expect(await called('c8', ['나래봄'])).toEqual([true, false])
    expect(await called('c18', ['도수'])).toEqual([true, false])
    expect(await called('c18', ['MT200'])).toEqual([true, true])
    expect(await called('c102', ['도수'])).toEqual([false, false])
  }, SLOW)

  it('AC-13503.2: 고른 날짜면 원장님 · 처방으로 나눌 수 없다고 하고, 나눌 수 없는 통계와 없는 말은 그 글이다. 표의 줄은 답한다', async () => {
    const week = (card: ItemId, word: string) => answer(askOf(card, { days: { from: '2026-11-03', to: '2026-11-12' }, words: [word] }), TEST_TODAY)
    for (const word of ['나래봄', '도수', 'MT200', '도수치료 30분']) expect([word, await week('c8', word)]).toEqual([word, { text: ON_DATES, found: null }])
    // 달로 다시 물어도 나눌 수 없는 통계면 다시 묻게 하지 않는다
    for (const id of ['c11', 'c10', 'c4'] as const) expect([id, await week(id, '나래봄')]).toEqual([id, { text: dimText(itemById(id)!, 'doc'), found: null }])
    for (const word of ['도수', 'MT200']) expect([word, await week('c3', word)]).toEqual([word, { text: dimText(itemById('c3')!, 'rx'), found: null }])
    expect(await week('c8', '신화')).toEqual({ text: again('신화', '는', '무슨 요일에 매출이 많나요?'), found: null })
    expect((await week('c8', '화요일'))!.text.split('\n').slice(0, 3)).toEqual(['지어낸 가온의원 · 11월 3일 ~ 11월 12일', '무슨 요일에 매출이 많나요?', expect.stringMatching(/^화: 매출 /)])
  }, SLOW)

  it('AC-13503.3: 원장님이 한 분인 병원에 그 원장님을 물으면 병원 숫자가 그 원장님 것이다', async () => {
    const told = await createAnswer(fake([single]).reads)(askOf('c24', { hospitals: [hospitalOf(single)], words: ['나래봄'] }), TEST_TODAY)
    expect(told!.text.split('\n').slice(0, 2)).toEqual(['지어낸 나루의원 · 11월 1일 ~ 11월 30일', '원장님별 신환 (나래봄 원장님)'])
    expect(told!.text).toContain('35명')
    expect(told!.text).not.toContain('자료가 없어요')
  }, SLOW)
})

// ── 작년 · 견주기 ────────────────────────────────────────────

describe('AC-13502.4 · AC-13503.5 견주기', () => {
  it('AC-13502.4: 작년과 견주면 작년 같은 때 값이 있고, 견줄 수 없는 통계는 읽지 않고 글이다', async () => {
    const told = await createAnswer(fake([many]).reads)(askOf('c18', { cmp: 'yoy', than: { from: '2025-11-01', to: '2025-11-30' } }), TEST_TODAY)
    expect(told!.text.split('\n').slice(1, 3)).toEqual(['신환 수', '31명 · 작년 같은 때보다 ▼ 13.8%'])
    const { reads, calls } = fake([many])
    expect(await tell('지난달 요일별 매출 작년보다 늘었어', [many], reads)).toEqual({ text: '‘무슨 요일에 매출이 많나요?’는 작년과 견줄 수 없어요. 그 말을 빼고 다시 물어봐 주세요.', found: null })
    expect(calls).toEqual([])
  }, SLOW)

  it('AC-13502.4: 앞 기간과 견준 값은 그 기간 이름으로 적는다', async () => {
    expect((await linesOf('지난달 신환 10월보다 늘었어')).slice(1, 3)).toEqual(['신환 수', '31명 · 10월보다 ▲ 19.2%'])
  }, SLOW)

  it('AC-13502.4: 원장님 한 분으로 나누면 작년 값이 없으니 없다고 적고 0으로 말하지 않는다', async () => {
    const told = await createAnswer(fake([many]).reads)(askOf('c18', { cmp: 'yoy', than: { from: '2025-11-01', to: '2025-11-30' }, words: ['나래봄'] }), TEST_TODAY)
    expect(told!.text).toContain('작년 같은 때와 견줄 수 없어요')
    expect(told!.text).not.toMatch(/작년[^\n]*\b0(명|건|원)/)
  }, SLOW)

  it('AC-13503.5: 다른 정형외과와 견주기는 자기 병원이면 가운데값까지 읽어 답하고, 다른 병원이면 읽지 않고 글이다', async () => {
    const title = '다른 정형외과와 견주면?'
    const ONLY = `‘${title}’은 자기 병원만 볼 수 있어요.`
    const own = fake([many])
    const told = await createAnswer(own.reads)(askOf('c92'), TEST_TODAY)
    expect(told!.found).toBe(`통계 탭 ‘${title}’`)
    expect(told!.text).toMatch(/112[\s\S]*120|120[\s\S]*112/)
    expect(own.taken().filter((call) => call.startsWith('peers|'))).toHaveLength(1)
    await createAnswer(own.reads)(askOf('c18'), TEST_TODAY) // 다른 카드에서는 읽지 않는다
    expect(own.taken().filter((call) => call.startsWith('peers|'))).toEqual([])

    const other = fake([single])
    expect(await createAnswer(other.reads)(askOf('c92', { hospitals: [{ ...hospitalOf(single), mine: false }] }), TEST_TODAY)).toEqual({ text: ONLY, found: null })
    expect(other.calls).toEqual([])
    const both = await createAnswer(fake([many, single]).reads)(askOf('c92', { hospitals: [hospitalOf(many), { ...hospitalOf(single), mine: false }] }), TEST_TODAY)
    expect(both!.text.split('\n\n')).toEqual([told!.text, `지어낸 나루의원\n${ONLY}`])
  }, SLOW)
})

// ── 자료 없음 · 실패 ─────────────────────────────────────────

describe('AC-13503.3 · AC-13504.4 자료가 없거나 못 읽은 병원', () => {
  it('AC-13504.4: 저장본이 없거나 의사랑이라 셀 수 없으면 그 까닭이다. 줄 · 원장님을 짚어도 같다', async () => {
    for (const [clinic, why] of [[bare, '저장 안 됨'], [uis, '의사랑']] as const) {
      for (const words of [[], ['나래봄'], ['60대']]) {
        const told = await createAnswer(fake([clinic]).reads)(askOf('c80', { hospitals: [hospitalOf(clinic)], words }), TEST_TODAY)
        expect([clinic.hospital.name, words, told!.text.split('\n').slice(1)]).toEqual([clinic.hospital.name, words, [itemById('c80')!.title, WHY_LONG[why]]])
      }
    }
  }, SLOW)

  it('AC-13503.3: 날 숫자로 세는 통계라도 저장본이 없어 원장님 · 처방을 찾지 못하면 없는 말이라고 하지 않고 저장되지 않았다고 한다', async () => {
    for (const word of ['나래봄', 'MT999']) {
      const told = await createAnswer(fake([bare]).reads)(askOf('c18', { hospitals: [hospitalOf(bare)], words: [word] }), TEST_TODAY)
      expect([word, told]).toEqual([word, { text: WHY_LONG['저장 안 됨'], found: null }])
    }
    expect(await createAnswer(fake([uis]).reads)(askOf('c18', { hospitals: [hospitalOf(uis)], words: ['나래봄'] }), TEST_TODAY)).toEqual({ text: none('나래봄'), found: null })
  }, SLOW)

  it('AC-13504.4: 병원 하나를 물었는데 못 읽었으면 null이다(화면이 실패 글을 보인다). 던지지 않는다', async () => {
    const down = fake([many], () => Promise.reject(new Error('가짜 실패(안쪽 글)')))
    expect(await createAnswer(down.reads)(askOf('c18'), TEST_TODAY)).toBeNull()
  })

  it('AC-13503.3: 원장 계정(병원 id 없음)이면 아무것도 읽지 않고 null이다', async () => {
    const { reads, calls } = fake([many])
    expect(await createAnswer(reads)(askOf('c18', { hospitals: [{ id: null, name: '지어낸 가온의원', mine: true }] }), TEST_TODAY)).toBeNull()
    expect(calls).toEqual([])
  })
})

describe('AC-13504.4 병원 여럿', () => {
  const clinics = ['하나', '두나', '세나', '네나', '다나'].map((name, i) => twin(`h-${i}`, `지어낸 ${name}의원`))
  const hospitals = clinics.map(hospitalOf)
  const idOf = (call: string) => call.split('|')[0]!

  it('AC-13504.4: 병원마다 빈 줄로 나누고, 날짜 · 오타 글은 맨 끝에 한 번이고, 한 병원에 자료가 없어도 나머지는 그대로다', async () => {
    const told = await createAnswer(fake([many, bare, single]).reads)(askOf('c21', { days: null, hospitals: [many, bare, single].map(hospitalOf), heard: [{ from: '연련', to: '연령' }] }), TEST_TODAY)
    const parts = told!.text.split('\n\n')
    expect(parts.map((part) => part.split('\n')[0])).toEqual(['지어낸 가온의원 · 11월 1일 ~ 11월 30일', '지어낸 마루의원 · 11월 1일 ~ 11월 30일', '지어낸 나루의원 · 11월 1일 ~ 11월 30일', NO_DATES])
    expect(parts[1]).toContain(WHY_LONG['저장 안 됨'])
    expect(parts[3]).toBe(`${NO_DATES}\n‘연련’을 ‘연령’으로 보고 답했어요.`)
    expect(parts[0]).toBe((await createAnswer(fake([many]).reads)(askOf('c21'), TEST_TODAY))!.text)
    expect(told!.found).toBe('통계 탭 ‘연령·보험·동네’')
  }, SLOW)

  it('AC-13504.4: 어느 병원에만 없는 말이면 그 병원 자리에 적고, 모든 병원에 없으면 한 번만 적는다', async () => {
    const told = await createAnswer(fake([many, uis]).reads)(askOf('c18', { hospitals: [many, uis].map(hospitalOf), words: ['나래봄'] }), TEST_TODAY)
    const [first, second] = told!.text.split('\n\n')
    expect(first!.split('\n')[1]).toBe('신환 수 (나래봄 원장님)')
    expect(second).toBe(`지어낸 다온의원\n${none('나래봄')}`)
    expect(told!.found).toBe('통계 탭 ‘신환 수’')
    expect(await createAnswer(fake(clinics).reads)(askOf('c18', { hospitals, words: ['신화'] }), TEST_TODAY)).toEqual({ text: none('신화', '는'), found: null })
  }, SLOW)

  it('AC-13504.4: 병원이 넷 이상이면 표 줄은 앞 세 줄까지, 달마다 적힌 표는 최근 세 달, 짚은 줄은 그 줄이다', async () => {
    const partOf = async (card: ItemId, count: number, more: Partial<StatsAsk> = {}) =>
      (await createAnswer(fake(clinics).reads)(askOf(card, { hospitals: hospitals.slice(0, count), ...more }), TEST_TODAY))!.text.split('\n\n')[0]!.split('\n')
    const rowsOf = (lines: string[]) => lines.flatMap((line) => /^(물리치료|도수치료|주사|충격파|\d+월)(?=: )/.exec(line)?.[0] ?? [])
    const four = await partOf('c45', 4)
    expect(rowsOf(four)).toEqual(['물리치료', '도수치료', '주사'])
    expect(four).toContain('나머지 1줄은 통계 탭에서 볼 수 있어요.')
    expect(rowsOf(await partOf('c45', 3))).toEqual(['물리치료', '도수치료', '주사', '충격파'])
    expect(rowsOf(await partOf('c45', 4, { words: ['충격파'] }))).toEqual(['충격파'])
    expect(rowsOf(await partOf('c93', 4, { days: null }))).toEqual(['10월', '11월', '12월'])
    expect(rowsOf(await partOf('c77', 4, { days: null }))).toEqual(['9월', '10월', '11월'])
  }, SLOW)

  it('AC-13504.4: 병원을 셋씩 나눠 읽는다', async () => {
    const waits = new Map<string, () => void>()
    const { reads, calls } = fake(clinics, (call) => (call.includes('clinic_emr') ? new Promise<void>((resolve) => waits.set(idOf(call), resolve)) : undefined))
    const told = createAnswer(reads)(askOf('c45', { hospitals }), TEST_TODAY)
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(calls.map(idOf)).toEqual(['h-0', 'h-1', 'h-2'])
    for (const resolve of waits.values()) resolve()
    await vi.waitFor(() => expect(waits.size).toBe(5), { timeout: 60_000 })
    for (const resolve of waits.values()) resolve()
    expect((await told)!.text.split('\n\n')).toHaveLength(5)
  }, SLOW)

  it('AC-13504.4: 한 곳을 못 읽어도 나머지는 답하고 그 병원 자리에는 못 불러왔다고 적는다. 모두 못 읽었으면 null이다', async () => {
    const down = fake(clinics, (call) => (idOf(call) === 'h-1' ? Promise.reject(new Error('가짜 실패(안쪽 글)')) : undefined))
    const told = await createAnswer(down.reads)(askOf('c45', { hospitals: hospitals.slice(0, 3) }), TEST_TODAY)
    const parts = told!.text.split('\n\n')
    expect(parts).toEqual([expect.stringMatching(/^지어낸 하나의원 · /), `지어낸 두나의원\n${FAILED}`, expect.stringMatching(/^지어낸 세나의원 · /)])
    expect(told!.text).not.toContain('안쪽 글')
    const all = fake(clinics, () => Promise.reject(new Error('가짜 실패')))
    expect(await createAnswer(all.reads)(askOf('c45', { hospitals }), TEST_TODAY)).toBeNull()
  }, SLOW)

  it('AC-13504.4: 30초가 지나도 안 오는 병원은 못 읽은 것으로 보고, 다음에는 멈춘 읽기를 기다리지 않고 새로 읽는다', async () => {
    vi.useFakeTimers()
    let stuck = true
    const { reads, taken } = fake(clinics, (call) => (stuck && idOf(call) === 'h-1' ? new Promise<void>(() => {}) : undefined))
    const answer = createAnswer(reads)
    const ask = askOf('c45', { hospitals: hospitals.slice(0, 2) })
    const told: (Told | null)[] = []
    void answer(ask, TEST_TODAY).then((value) => told.push(value))
    await vi.advanceTimersByTimeAsync(29_000)
    expect(told).toEqual([])
    await vi.advanceTimersByTimeAsync(1_000)
    expect(told[0]!.text.split('\n\n')).toEqual([expect.stringContaining('물리치료: 건수 51건'), `지어낸 두나의원\n${FAILED}`])
    taken()
    stuck = false
    const again = await answer(ask, TEST_TODAY)
    expect(again!.text.split('\n\n')[1]).toContain('물리치료: 건수 51건')
    expect(taken().some((call) => idOf(call) === 'h-1')).toBe(true)
    expect(vi.getTimerCount()).toBe(0)
  }, SLOW)

  it('AC-13504.4: 이미 읽은 것은 다시 물을 때 다시 읽지 않는다', async () => {
    const { reads, taken } = fake(clinics)
    const answer = createAnswer(reads)
    const ask = askOf('c45', { hospitals: hospitals.slice(0, 3) })
    const first = await answer(ask, TEST_TODAY)
    expect(taken().length).toBeGreaterThan(0)
    expect(await answer(ask, TEST_TODAY)).toEqual(first)
    expect(taken()).toEqual([])
  }, SLOW)
})
