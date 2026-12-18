import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { BOARD_ITEMS, BOARD_TABS, itemById } from '@/components/stats/board/registry'
import { readNumbers } from '@/lib/mediai/numbers/read'
import type { AskHospital } from '@/lib/mediai/numbers/types'
import type { ItemId } from '@/types/statsBoard'
import { ALSO, COMMON, MANUAL_TOO, NO_SUCH, NOT_STATS, SPOKEN } from './fixtures/common'
import { greets, readStats } from './read'
import type { StatsAsk, StatsRead } from './types'
import { IDEAS, RECIPES, SURNAMES } from './words'

// 질문 → 통계 89개 가운데 하나(spec mediai-stats REQ-13501, design.md 3절). 병원 · 원장님 이름은 모두 지어낸 것이다. 오늘은 2026-12-13 일요일

const TODAY = '2026-12-13'
const A: AskHospital = { id: 'a', name: '하이튼튼정형외과의원', mine: true }
const B: AskHospital = { id: 'b', name: '물금바른정형외과의원', mine: false }
const C: AskHospital = { id: 'c', name: '서면주사랑의원', mine: false }
const ALL = [A, B, C]

type Read = StatsRead | 'numbers'
/** 화면과 같은 차례: 다섯 숫자 읽기가 답하면 'numbers', 아니면 그 까닭을 들고 통계 읽기 */
function read(text: string, { hospitals = ALL, isAdmin = true, today = TODAY }: { hospitals?: AskHospital[]; isAdmin?: boolean; today?: string } = {}): Read {
  const first = readNumbers(text, { today, hospitals })
  return first?.kind === 'ask' ? 'numbers' : readStats(text, { today, hospitals, isAdmin, why: first?.why ?? null })
}
/** 통계 읽기만 바로 부른다(제목으로 물을 때) */
const direct = (text: string) => readStats(text, { today: TODAY, hospitals: ALL, isAdmin: true, why: null })
const owner = (text: string) => read(text, { hospitals: [{ id: null, name: A.name, mine: true }], isAdmin: false })
const cardOf = (one: Read) => (one === null ? '메뉴얼' : one === 'numbers' ? '다섯 숫자' : one.kind === 'say' ? `글: ${one.text.split('\n').slice(0, 3).join(' / ')}` : one.card)
const asked = (text: string, who?: Parameters<typeof read>[1]): StatsAsk => {
  const one = read(text, who)
  if (one === null || one === 'numbers' || one.kind === 'say') throw new Error(`통계로 읽지 않음: ${text} → ${cardOf(one)}`)
  return one
}
const textOf = (one: Read) => (one !== null && one !== 'numbers' && one.kind === 'say' ? one.text : cardOf(one))
const name = (id: string) => itemById(id)!.title

const UNCLEAR = '어떤 통계인지 알아듣지 못했어요. 이 가운데 하나로 다시 물어봐 주세요.'
const ADMIN_ONLY = '이 통계는 아직 관리자만 물어볼 수 있어요. 통계 탭에서 봐 주세요.'

describe('AC-13501.1: 통계 이름을 그대로 적으면 89개 모두 그 통계다', () => {
  const SHAPES: [string, (title: string) => string][] = [
    ['이름 그대로', (title) => title],
    ['띄어쓰기 · 물음표 · 가운뎃점 없이', (title) => title.replace(/[^\p{L}\p{N}]/gu, '')],
    ['가운뎃점을 빈칸으로', (title) => title.replace(/[·,()?%]/g, ' ')],
    ['알려줘를 붙여', (title) => `${title.replace(/\?$/, '')} 알려줘`],
    ['날짜를 붙여', (title) => `10월 ${title}`],
    ['병원을 붙여', (title) => `물금바른 ${title}`],
  ]
  it.each(SHAPES)('AC-13501.1: %s', (_shape, shape) => {
    const wrong = BOARD_ITEMS.map(({ id, title }) => ({ id, text: shape(title), got: cardOf(direct(shape(title))) })).filter(({ id, got }) => got !== id)
    expect(wrong).toEqual([])
  })
  it('AC-13501.1: 이름에 맞출 말이 남지 않고, 이름 속 날짜는 적은 날짜가 아니다', () => {
    const left = BOARD_ITEMS.filter(({ title }) => {
      const one = direct(title)
      return one?.kind !== 'stats' || one.words.length > 0 || one.days !== null || one.heard.length > 0
    })
    expect(left.map(({ title }) => title)).toEqual([])
    expect(direct('10월 성별')).toMatchObject({ card: 'c79', days: { from: '2026-10-01', to: '2026-10-31' } })
    expect(direct('물금바른 성별')).toMatchObject({ card: 'c79', hospitals: [B] })
  })
})

describe('AC-13501.2: 흔히 묻는 말', () => {
  const PAIRS = Object.entries(COMMON).flatMap(([id, texts]) => texts.map((text) => ({ id, text })))
  it('AC-13501.2: 통계마다 흔한 말을 셋 이상 둔다', () => {
    expect(BOARD_ITEMS.filter(({ id }) => (COMMON[id]?.length ?? 0) < 3).map(({ id }) => id)).toEqual([])
    expect(Object.keys(COMMON).filter((id) => itemById(id) === undefined)).toEqual([])
  })
  it('AC-13501.2: 모두 그 통계로 읽는다', () => {
    expect(PAIRS.map(({ id, text }) => ({ text, id, got: cardOf(direct(text)) })).filter(({ id, got }) => got !== id)).toEqual([])
  })
  it('AC-13501.2 · AC-13501.5: 화면의 차례대로 읽어도 그 통계다. 다섯 숫자만 물은 글은 지금 답이 먼저다', () => {
    const others = PAIRS.map(({ id, text }) => ({ id, text, got: cardOf(read(text)) })).filter(({ id, got }) => got !== id)
    expect(others.map(({ text, got }) => `${text} → ${got}`)).toEqual([
      '올해 매출 합계 → 다섯 숫자',
      '올해 매출 총 얼마야 → 다섯 숫자',
      '지난달 총매출이랑 하루 평균 → 다섯 숫자',
      '지난달 일평균 매출 → 다섯 숫자',
      '하루 평균 매출 알려줘 → 메뉴얼', // 지금처럼 언제인지 되묻는다
      '지난달 신환 초진 재진 나눠서 → 다섯 숫자',
    ])
    expect(readNumbers('하루 평균 매출 알려줘', { today: TODAY, hospitals: ALL })).toMatchObject({ why: 'when' })
  })

  it.each<[string, string, string[]]>([
    ['지난달 도수 매출 얼마', 'c4', ['도수']],
    ['지난달 도수 몇 건', 'c45', ['도수']],
    ['지난달 MT200 몇 건', 'c43', ['MT200']],
    ['지난달 MT200 매출', 'c1', ['MT200']],
    ['지난달 도수치료 30분 몇 건', 'c45', ['도수치료 30분']],
    ['지난달 관절주사 몇 건', 'c45', ['관절주사']],
    ['지난달 화요일 매출', 'c8', ['화요일']],
    ['지난달 토욜 환자 몇 명 왔어', 'c69', ['토요일']],
    ['지난달 60대 환자 몇 명', 'c21', ['60대']],
    ['지난달 나래봄 원장님 매출', 'c50', ['나래봄']],
    ['지난달 김원장님 신환 몇 명', 'c24', ['김원장']],
    ['지난달 나래봄 매출 얼마야', 'c1', ['나래봄']],
    ['지난달 나래봄 원장님 요일별 매출', 'c8', ['나래봄']],
    ['지난달 도수 요일별 내원', 'c69', ['도수']],
    ['지난달 건강보험 매출', 'c81', ['건강보험']],
    ['지난달 카드 매출', 'c10', ['카드']],
    ['지난달 비급여 매출 얼마야', 'c3', ['비급여']],
    ['지난달 원장님별 비급여 비율', 'c59', []],
    ['지난달 허리 환자 몇 명', 'c48', ['허리']],
    ['지난달 여자 환자 몇 명', 'c79', []],
    ['지난달 도수 예약 몇 건', 'c94', ['도수']],
    ['지난달 오후 3시 매출', 'c74', ['15시']],
    ['지난달 충격파 재방문율', 'c30', ['충격파']],
    ['지난달 점심시간에 접수 몇 건', 'c75', ['점심시간']],
    ['지난달 원장님별 블록', 'c51', []],
    ['주마다 도수 받은 비율', 'c54', []],
  ])('AC-13501.2: 자료에 맞출 말을 남긴다 — %s', (text, card, words) => {
    expect(asked(text)).toMatchObject({ card, words, heard: [] })
  })

  it('AC-13501.2: 맞출 말에서 토씨는 떼고 이름의 끝 글자는 남긴다', () => {
    const wordsIn = (text: string) => asked(text).words
    for (const one of ['김가은', '박지은', '이은', '하나', '한가을', '나래봄', '정하이', '서은에']) expect(wordsIn(`지난달 ${one} 원장님 신환 몇 명`), one).toEqual([one])
    expect(wordsIn('지난달 김가은 도수 몇 건')).toEqual(['김가은', '도수'])
    expect(wordsIn('지난달 이은 도수 몇 건')).toEqual(['이은', '도수'])
    expect(wordsIn('지난달 나래봄은 도수 몇 건')).toEqual(['나래봄', '도수'])
    expect(wordsIn('지난달 나래봄이 도수 몇 건')).toEqual(['나래봄', '도수'])
    expect(wordsIn('지난달 MT200은 몇 건')).toEqual(['MT200'])
    expect(wordsIn('원장님별 매출 지난달에 양산에서')).toEqual(['양산'])
  })
  it('AC-13501.2: 꾸미는 말은 맞출 말로 남기지 않는다', () => {
    expect(asked('어느 요일이 매출이 제일 좋아').words).toEqual([])
    expect(asked('신환 제일 많이 보는 원장님').words).toEqual([])
    expect(asked('매출이 왜 이렇게 늘었지').words).toEqual([])
    expect(asked('허리 아픈 환자 몇 명').words).toEqual(['허리'])
  })
  it('AC-13501.2: 짧은 제목이 든 글에 원장님 이름이 함께 있으면 원장님별 통계를 먼저 본다', () => {
    expect(asked('나래봄 원장님 지난달 신환 수')).toMatchObject({ card: 'c24', words: ['나래봄'] })
    expect(asked('신환 수')).toMatchObject({ card: 'c18', words: [] })
  })
  it('AC-13501.2: 날마다 물었을 때만 날마다 줄을 보인다', () => {
    for (const text of ['지난달 날짜별 매출', '지난달 일별 매출', '지난달 날마다 매출', '지난달 일자별 신환']) expect(asked(text), text).toMatchObject({ daily: true })
    expect(asked('지난달 매출 흐름')).toMatchObject({ card: 'c2', daily: false })
  })
  it('AC-13501.2: 보는 기간 통계를 달마다 물으면 최근 12달이다', () => {
    expect(asked('월별 매출')).toMatchObject({ card: 'c2', days: { from: '2025-12-13', to: '2026-12-12' }, recent: { n: 12, unit: 'month' } })
    expect(asked('달마다 신환 수')).toMatchObject({ card: 'c18', recent: { n: 12, unit: 'month' } })
    expect(asked('올해 월별 매출')).toMatchObject({ card: 'c2', days: { from: '2026-01-01', to: TODAY }, recent: null })
    expect(asked('월별 내원')).toMatchObject({ card: 'c88', days: null, recent: null })
  })
  it('AC-13501.2: 조리법과 낱말 표가 서로 맞는다', () => {
    const known = new Set(IDEAS.flatMap(({ ideas }) => ideas))
    for (const { id } of BOARD_ITEMS) expect(RECIPES[id]?.length ?? 0, id).toBeGreaterThan(0)
    for (const [id, list] of Object.entries(RECIPES)) {
      expect(itemById(id), id).toBeDefined()
      for (const { need, may } of list) expect([...need, ...may].filter((idea) => !known.has(idea)), id).toEqual([])
    }
  })
})

describe('AC-13501.3: 하나로 고를 수 없으면 숫자를 말하지 않고 되묻는다', () => {
  it.each<[string, string[]]>([
    ['지난달 연령대별 매출', ['c80']],
    ['지난달 성별 매출', ['c79']],
    ['지난달 요일별 매출이랑 시간대별 매출', ['c8', 'c74']],
    ['지난달 급여 비율', ['c3', 'c17']],
    ['지난달 단골 환자 몇 명', ['c58', 'c84']],
    ['지난달 원장님별 노쇼', ['c39']],
    ['지난달 연도별 매출', ['c77']],
    ['미수금 얼마 남았어', ['c11']],
    ['지난달 신환 연령대별', ['c21']],
    ['지난달 60대 여자 환자 몇 명', ['c21', 'c79']],
    ['지난달 요일별', ['c8', 'c69']],
  ])('AC-13501.3: %s', (text, near) => {
    const lines = textOf(read(text)).split('\n')
    expect(lines[0]).toBe(UNCLEAR)
    const names = lines.slice(1)
    expect(names.length).toBeGreaterThan(0)
    expect(names.length).toBeLessThanOrEqual(6)
    for (const line of names) expect(BOARD_ITEMS.map(({ title }) => `· ${title}`)).toContain(line)
    for (const id of near) expect(names).toContain(`· ${name(id)}`)
  })
  it.each([
    ['2월 30일 요일별 매출', '그런 날짜는 없어요. 날짜를 확인해 다시 물어봐 주세요.'],
    ['내년 요일별 매출', '아직 오지 않은 날이에요. 지난 날짜로 다시 물어봐 주세요.'],
    ['최근 3년 요일별 매출', '한 번에 1년까지 물어볼 수 있어요.'],
    ['10월이랑 11월 요일별 매출', '한 번에 하루나 한 기간만 물어봐 주세요.'],
    ['한 달 전 요일별 매출', '언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?'],
  ])('AC-13501.3: 날짜가 이상하면 정해 둔 글이다 — %s', (text, want) => {
    expect(textOf(read(text))).toBe(want)
  })
})

// 눈가림 시험에서 틀린 까닭별로 본다. 시험지의 문장은 blind.test.ts가 보고, 여기는 같은 까닭에 든 다른 말이다
describe('AC-13501.2 · AC-13501.3: 말로 풀어 쓴 글', () => {
  it('AC-13501.2: 통계 이름 없이 풀어 물어도 그 통계다. 다섯 숫자가 먼저 답하는 글은 그대로다', () => {
    const wrong = Object.entries(SPOKEN).flatMap(([id, texts]) => texts.map((text) => ({ id, text, got: cardOf(read(text)) })).filter(({ got }) => got !== id && got !== ALSO[id] && got !== '다섯 숫자'))
    expect(wrong.map(({ id, text, got }) => `${text} → ${got} (맞는 것 ${id})`)).toEqual([])
  }, 120_000) // 글이 많아 바쁜 PC에서는 5초를 넘는다
  it('AC-13501.3: 통계 탭에 없는 것에는 숫자로 답하지 않는다', () => {
    const answered = NO_SUCH.filter((text) => {
      const one = read(text)
      return one === 'numbers' || one?.kind === 'stats'
    })
    expect(answered.map((text) => `${text} → ${cardOf(read(text))}`)).toEqual([])
  })
  // 모르는 낱말이 섞였다고 메뉴얼로 보내지 않는다. 통계 말이 넉넉하면 가까운 통계를 맞을 법한 차례로 보여 준다
  it.each([
    ['그 지점 매출 그래프가 꺾인 게 언제쯤이야', 'c2'],
    ['이대로 굴러가면 말일에 목표 되겠나', 'c85'],
    ['남은 날 동안 하루 얼마씩 벌어야 목표 맞춰', 'c85'],
    ['우리 환자들 나이대가 대충 어디에 몰려있어', 'c21'],
    ['저번달보다 더 벌었는데 사람이 늘어서야 비싼 걸 해서야', 'c7'],
  ])('AC-13501.3: 모르는 낱말이 섞여도 통계 뜻이 분명하면 되묻고 첫째가 맞는 통계다 — %s', (text, want) => {
    const lines = textOf(read(text)).split('\n')
    expect(lines.slice(0, 2)).toEqual([UNCLEAR, `· ${name(want as ItemId)}`])
  })
  it('AC-13503.3: 이름일 수 없는 군말 · 풀이말 · 아는 말의 부스러기는 병원 자료에서 찾지 않는다', () => {
    const texts: [string, ItemId, string?][] = [
      ['예약 없이 오는 사람이 더 많지 않아?', 'c97', '예약 없이 옴'],
      ['지난달 끊긴환자 달마다 몇명', 'c36'],
      ['지난달 노쇼 손해금액', 'c98'],
      ['70대 일인당 매출', 'c80', '70대'],
      ['문닫기 30분전에 밀려드는 환자 몇건이야', 'c75', '닫기 30분 전'],
      ['월급으로 매출의 몇퍼센트가 나가?', 'c17'],
      ['큰손 몇명한테 매출이 너무 쏠려있는거 아닌지', 'c13'],
      ['원장님별 약 투약량 다 더하면', 'c53d'],
    ]
    const found = texts.map(([text, card]) => ({ text, card, words: (read(text) as StatsAsk).words }))
    expect(found).toEqual(texts.map(([text, card, word]) => ({ text, card, words: word === undefined ? [] : [word] })))
  })
  // 셀 것을 좁히는 말이 군말로 빠지면 병원 전체 숫자가 그 말의 숫자처럼 나온다(독립 검토 2차)
  it.each([
    '지난달 깎아준 매출 얼마', '지난달 매출에서 깎아준 거 얼마', '지난달 깎인 매출', '지난달 깎은 환자 몇 명', '깎아준 환자 몇 명 지난달', '지난달 깎아준 도수 건수', '지난달 나래봄 원장님이 깎아준 매출', '지난달 공단에서 깎인 매출',
    '지난달 접수만 하고 돌아간 환자 몇 명', '지난달 끝나는 환자 몇 명', '지난달 벗어난 환자 몇 명', '지난달 넣어준 도수 건수', '지난달 달라신 주사 몇 건', '지난달 나가사키 환자 몇 명', '끝내병원 지난달 객단가',
    '지난달 신환 말일에 몇 명 왔어', '작년 신환 연말에 몇 명 왔어', '지난달 매출은 말일에 얼마 나왔어', '지난달 도수 월말에 몇 건 했어', '지난달 노쇼 월말에 몇 건', '지난달 쌓인 예약 몇 건',
    '지난달 요일별 내원 낮에 어때', '낮에 요일별 매출 지난달', '지난달 낮에 신환 많은 요일', '지난달 낮에 시간대별 매출',
    '노쇼가 지난 겨울보다 늘었나', '겨울보다 노쇼 늘었나', '여름부터 노쇼 몇 건',
    '지난달 그냥 간 환자 몇 명', '지난달 접수만 하고 간 환자 몇 명', '지난달 접수만 한 환자 몇 명', '지난달 나간 환자 몇 명', '지난달 나가는 신환 몇 명', '지난달 많이 낸 환자 몇 명', '지난달 순매출 얼마',
    '지난달 매출 월말에 얼마 나왔어', '지난달 돌아간 환자 매출', '지난달 끝내기 도수 건수', '지난달 들어가람 환자 몇 명',
  ])('AC-13503.3: 셀 것을 좁히는 말은 말없이 빼지 않는다 — %s', (text) => {
    const one = read(text)
    if (one === 'numbers') throw new Error('다섯 숫자가 답함')
    const left = one?.kind === 'stats' ? one.words.filter((word) => !/^(?:나래봄|도수|주사)$/.test(word)) : ['되물음']
    expect(left).not.toEqual([])
  })
  it.each(['바로 지난달 요일별 매출', '지난달 바로 요일별 매출', '지난달 신화 요일별 매출', '지난달 히알루론 환자 몇 명'])('AC-13503.3: 이름일 수 있는 말은 남긴다 — %s', (text) => {
    expect((read(text) as StatsAsk).words).toEqual([expect.stringMatching(/^(?:바로|신화|히알루론)$/)])
  })
  it('AC-13503.3: 성만 적은 원장님은 붙여 쓰나 띄어 쓰나 이름이 남는다', () => {
    const names = Array.from('김이박최정강조윤장임한오서신권황안송전홍유고문양손배백허남심노하곽성차주우구민류나진지엄채원천방공현함변염여추도소석선설마길연위표명기반라왕금옥육인맹제모탁국어은편용예경봉사부가복태목형피두감호음빈동온시범좌팽승간상갈단견')
    const lost = names.flatMap((name) => [`지난달 ${name}원장님 신환 몇 명`, `지난달 ${name}원장 신환 몇 명`, `${name}원장님 지난달 매출`].filter((text) => (read(text) as StatsAsk).words?.join() !== `${name}원장`))
    expect(lost).toEqual([])
    const apart = names.filter((name) => SURNAMES.includes(name)).map((name) => `지난달 ${name} 원장님 신환 몇 명`)
    expect(apart.length).toBeGreaterThan(90)
    expect(apart.filter((text) => (read(text) as StatsAsk).words?.join() !== `${text.split(' ')[1]}원장`)).toEqual([])
    // 누구인지 모르는 말이면 모든 원장님의 숫자로 답하지 않는다
    for (const text of ['지난달 이 원장님 신환 몇 명', '지난달 그 원장님 신환 몇 명']) expect(textOf(read(text)).split('\n')[0]).toBe(UNCLEAR)
    expect(read('지난달 각 원장님 신환')).toMatchObject({ card: 'c24', words: [] })
  })
  it('AC-13502.4: 최근 30일은 기간이고, 철 이름만으로는 언제인지 모른다', () => {
    expect(read('최근 30일 재방문율')).toMatchObject({ card: 'c28', days: { from: '2026-11-13', to: '2026-12-12' }, words: [] })
    expect(read('최근 30일 재방문율 작년 같은 때랑 비교')).toMatchObject({ card: 'c28', days: { from: '2026-11-13', to: '2026-12-12' }, cmp: 'yoy', words: [] })
    expect(read('지난달 30일 재방문율')).toMatchObject({ card: 'c28', days: { from: '2026-11-01', to: '2026-11-30' }, words: ['30일'] })
    for (const text of ['가을 노쇼 몇 건', '여름 신환 추이', '겨울 예약 취소율']) expect(textOf(read(text)).split('\n')[0]).toBe(UNCLEAR)
  })
  it.each(['어깨 환자 엑스레이 몇 장 찍어', '연휴 다음날 일찍 출근하나', '목표 안 채우면 어떻게 돼요', '부위별 물리치료 시간', '환자 많은 날 접수는 누가 봐'])('AC-13501.4: 통계 말이 있어도 하는 일을 물으면 되묻지 않고 메뉴얼이다 — %s', (text) => {
    expect(cardOf(read(text))).toBe('메뉴얼')
  })
  it('AC-13501.4: 통계 말이 들었어도 병원 일을 묻는 글은 메뉴얼이다', () => {
    expect(MANUAL_TOO.map((text) => `${text} → ${cardOf(read(text))}`).filter((line) => !line.endsWith('메뉴얼'))).toEqual([])
  })
})

describe('AC-13501.4: 메뉴얼을 묻는 글은 통계가 아니다', () => {
  /** 숫자 묻기의 메뉴얼 글 목록(numbers/read.test.ts의 MANUAL). 거기 더하면 여기서도 본다 */
  const MANUAL = (() => {
    const source = readFileSync(join(process.cwd(), 'src/lib/mediai/numbers/read.test.ts'), 'utf8')
    const list = /const MANUAL = \[([\s\S]*?)\n {2}\]/.exec(source)![1]!
    return Array.from(list.matchAll(/'([^']+)'/g), (m) => m[1]!)
  })()
  /** 일부러 통계로 바꾼 글: 흔한 말(요일별 내원)이기도 하다. '토요일 환자 몇 명까지 받아요'는 그대로 메뉴얼이다 */
  const ON_PURPOSE: Record<string, string> = { '토요일 환자 몇 명': 'c69' }

  it('AC-13501.4: 흔한 메뉴얼 글', () => {
    expect(NOT_STATS.map((text) => `${text} → ${cardOf(read(text))}`).filter((line) => !line.endsWith('메뉴얼'))).toEqual([])
    expect(NOT_STATS.filter((text) => owner(text) !== null)).toEqual([])
  })
  it('AC-13501.4: 숫자 묻기가 가로채지 않는 글은 통계도 가로채지 않는다', () => {
    expect(MANUAL.length).toBeGreaterThan(60)
    expect(MANUAL.map((text) => `${text} → ${cardOf(read(text))}`).filter((line) => !line.endsWith('메뉴얼'))).toEqual(Object.entries(ON_PURPOSE).map(([text, id]) => `${text} → ${id}`))
  })
  it('AC-13501.4: 정확도 시험에 쓴 메뉴얼 질문 40개', () => {
    const rows = readFileSync(join(process.cwd(), 'specs/mediai/accuracy.md'), 'utf8').matchAll(/^\| [a-z]\d{2} \| [^|]+ \| ([^|]+) \|/gm)
    const questions = Array.from(rows, (row) => row[1]!)
    expect(questions).toHaveLength(40)
    expect(questions.filter((text) => read(text) !== null)).toEqual([])
  })
  it.each([
    '지난달 도수 얼마예요', // 날짜가 있어도 값을 묻는 글이다
    '어제 접수비 얼마예요',
    '오늘 진료비 얼마예요',
    '비급여 얼마예요',
    '도수치료 몇 분 걸려요',
    '도수 얼마나 걸려요',
    '예약 취소',
    '도수',
    '주사 맞고 다시 와야 해요?',
    '연휴에 진료해요?',
    '무슨 요일에 쉬어요',
    '자보 환자 본인부담금 얼마예요',
    '신환 예약 잡을 때 뭐 물어봐요',
    '환자가 안 오면 전화해요?',
    '원장님별 진료실 위치',
    '급여 비급여 차이가 뭐예요',
    '직원 월급날 언제예요',
    '주사랑 도수 같이 받아도 돼요',
    '충격파 며칠 간격으로 받아야 해요',
    '교통사고 환자 접수할 때 뭐 받아요',
    '카드 단말기 안 되면 어떻게 해요',
    '시간대별 예약 가능 인원',
    '재방문 환자 접수 방법',
    '통계 프로그램 어떻게 켜요',
    '단골 환자 할인 있어요?',
    // 얼마나 자주 받아야 하나 · 간격만 적은 글은 치료 안내를 묻는 말이다
    '도수 주 몇 회 받아',
    '충격파 일주일에 몇 번 받아',
    '도수 간격',
    '주사 간격',
    // 세거나 견주는 말 없이 있었던 일을 알리는 글
    '성별 잘못 입력했어요',
    '환자 보험 바뀌었어요',
    '주사 맞은 부위가 부었어요',
    '도수 예약 취소 전화 왔어요',
    '결제 수단 뭐 돼요',
    '목 디스크 환자 응대',
    '추이 관찰 환자',
    '다른 병원 처방전',
    '다른 병원에서 찍은 사진 가져왔어요',
    '비급여 동의서 어디 있어',
    '이가 빠진 환자',
    // 낱말만 짧게 적은 메뉴얼 글
    '도수 부위',
    '충격파 횟수',
    '도수 예약',
    '도수 당일 취소',
    '신환 접수',
    '본인부담 몇 퍼센트',
    '비급여 주사 종류',
    '처방별 주의사항',
    '치료별 소요 시간',
    '원장님별 진료 요일',
    '원장님별 진료 시간',
    '요일별 진료시간',
    '요일별 근무표',
    '시간대별 업무',
    '환자 이탈 방지',
    '단골 혜택',
  ])('AC-13501.4: %s', (text) => {
    expect(read(text)).toBeNull()
  })
})

describe('AC-13501.5: 다섯 숫자만 물은 글은 지금 그대로다', () => {
  it.each(['환자 몇 명 왔어?', '매출 얼마야', '매출', '신환 몇 명이었어', '한 달 전 신환 몇 명 왔어요', '일주일 전 매출', '요즘 매출 얼마야', '12월 5일까지 환자 몇 명 왔어', '하루에 환자 몇 명 왔어', '하이튼튼 환자 몇 명이야', '얼마 벌었어'])(
    'AC-13501.5: 언제인지 되묻는 글을 이어받지 않는다 — %s',
    (text) => {
      expect(readNumbers(text, { today: TODAY, hospitals: ALL })).toMatchObject({ kind: 'say', why: 'when' })
      expect(read(text)).toBeNull()
    },
  )
  it.each(['12월 32일 환자 몇 명', '내일 환자 몇 명이야', '최근 3년 매출', '12월 3일이랑 4일 환자 몇 명', '어제랑 그제 매출 각각 얼마'])('AC-13501.5: 날짜를 되묻는 글을 이어받지 않는다 — %s', (text) => {
    expect(readNumbers(text, { today: TODAY, hospitals: ALL })).toMatchObject({ kind: 'say', why: 'day' })
    expect(read(text)).toBeNull()
  })
  it('AC-13501.5: 어느 병원인지 되묻는 글을 이어받지 않는다', () => {
    expect(readNumbers('어제 환자 몇 명', { today: TODAY, hospitals: [B] })).toMatchObject({ why: 'which' })
    expect(read('어제 환자 몇 명', { hospitals: [B] })).toBeNull()
  })
  it('AC-13501.5: 다른 통계 말이 들었으면 날짜 글도 이어받는다', () => {
    expect(read('토요일 환자 몇 명 왔어')).toMatchObject({ card: 'c69', words: ['토요일'] })
    expect(read('지난달이랑 이번 달 매출 비교')).toMatchObject({ kind: 'stats', card: 'c1' })
  })
  it('AC-13501.5: 원장 계정의 ‘아직 답하지 못해요’는 다른 통계 말이 들었을 때만 이어받는다', () => {
    for (const text of ['물금 어제 환자 몇 명 왔어', '가나다 어제 매출 얼마야', '어제 문자 몇 건 보냈어']) {
      expect(readNumbers(text, { today: TODAY, hospitals: [{ id: null, name: A.name, mine: true }] }), text).toMatchObject({ why: 'cannot' })
      expect(owner(text), text).toBeNull()
    }
    // 관리자면 자료에서 찾아볼 말로 남는다(없으면 없는 말이라고 한다)
    expect(read('가나다 어제 환자 몇 명 왔어')).toMatchObject({ kind: 'stats', card: 'c19', words: ['가나다'], hospitals: [A] })
  })
})

describe('AC-13501.6: 물어볼 수 있는 통계 목록', () => {
  it.each(['통계 뭐 볼 수 있어', '통계 뭐 있어?', '무슨 통계 있어', '어떤 통계 물어볼 수 있어요?', '통계 목록 보여줘', '통계 종류 알려줘', '지난달 통계 알려줘'])('AC-13501.6: 탭을 적지 않으면 탭 이름과 개수다 — %s', (text) => {
    const lines = textOf(read(text)).split('\n')
    expect(lines[0]).toBe('통계 탭에 있는 89가지를 물어보실 수 있어요. ‘매출 통계 뭐 있어’처럼 물어보시면 이름을 보여 드려요.')
    expect(lines.slice(1)).toEqual(BOARD_TABS.map((tab) => `· ${tab.name} ${BOARD_ITEMS.filter((item) => item.tab === tab.id).length}가지`))
  })
  it.each([
    ['매출 통계 뭐 있어', 'revenue', '매출에서 물어볼 수 있는 통계예요.'],
    ['환자 통계 뭐 있어', 'patients', '환자에서 물어볼 수 있는 통계예요.'],
    ['예약 통계 종류', 'ops', '운영·예약에서 물어볼 수 있는 통계예요.'],
    ['원장님 통계 뭐 볼 수 있어', 'people', '원장님에서 물어볼 수 있는 통계예요.'],
    ['재방문 통계 목록', 'retention', '재방문·끊김에서 물어볼 수 있는 통계예요.'],
    ['처방 통계 뭐 있어요', 'rx', '진료·처방에서 물어볼 수 있는 통계예요.'],
    ['요약 통계는 뭐가 있어', 'summary', '요약에서 물어볼 수 있는 통계예요.'],
  ])('AC-13501.6: %s', (text, tab, first) => {
    expect(textOf(read(text)).split('\n')).toEqual([first, ...BOARD_ITEMS.filter((item) => item.tab === tab).map(({ title }) => `· ${title}`)])
  })
})

// 같은 글자를 길게 누른 글 하나에 탭이 멈추지 않게 본다(되풀이 안의 되풀이)
describe('AC-13501.8 · AC-13501.2: 긴 글', () => {
  const LONG = ['~', '.', '!', '?', 'ㅋ', 'ㅎ', ' ', '  ', '~ ', '. ', 'ㅋ ', '.ㅋ', '^', ',', '1', '3 ', '하이 ', '안녕 ', '안녕', 'ㅎㅇ', '병원가나', '병원가나 ', '통증가나', '의원', '내과 ', '정형외과 ', '환자 ', '다음', '다음에도 ', '제일 ', '10월 ', '원장님 ', '도수', '받은 ']
  const timeOf = (run: () => unknown) => {
    const at = performance.now()
    run()
    return performance.now() - at
  }
  it('AC-13501.8: 같은 글자를 300자까지 되풀이해도 인사인지 0.2초 안에 가른다', () => {
    const slow = LONG.flatMap((unit) => ['안녕', '안녕하세요', 'ㅎㅇ'].flatMap((head) => ['', ' 지난달 매출', '가'].map((tail) => `${head}${unit.repeat(300).slice(0, 300)}${tail}`))).filter((text) => timeOf(() => greets(text)) > 200)
    expect(slow.map((text) => text.slice(0, 12))).toEqual([])
    expect(greets(`안녕하세요${'~'.repeat(300)}`)).toBe(true)
    expect(greets(`안녕 ${'ㅋ'.repeat(300)} 하이`)).toBe(true)
    expect(greets(`안녕하세요${'~'.repeat(300)} 지난달 매출`)).toBe(false)
  })
  it('AC-13501.2: 어떤 글을 되풀이해도 질문 읽기가 1초를 넘지 않는다', () => {
    const slow = LONG.flatMap((unit) => ['', ' 지난달 신환 몇 명'].map((tail) => `${unit.repeat(300).slice(0, 300)}${tail}`)).filter((text) => timeOf(() => read(text)) > 1000)
    expect(slow.map((text) => text.slice(0, 12))).toEqual([])
  })
})

describe('AC-13501.8: 인사', () => {
  it.each(['ㅎㅇ', 'ㅎㅇㅎㅇ', '안녕', '안녕!', '안녕하세요', '안녕하세요~', '안녕하세요 ㅎㅎ', '안녕하십니까', '하이', '하이요', '안뇽', 'hi', 'Hello', '헬로', '반갑습니다', '안녕하세요 반갑습니다', ' 안녕하세요. '])('AC-13501.8: 인사만 적은 글이다 — %s', (text) => {
    expect(greets(text)).toBe(true)
  })
  it.each(['안녕하세요 어제 신환 몇 명이에요', '하이튼튼', '하이튼튼 어제 매출', 'ㅋㅋ', '어제', '안녕하세요 도수 얼마예요', '히스토리', 'high', ''])('AC-13501.8: 인사만은 아니다 — %s', (text) => {
    expect(greets(text)).toBe(false)
  })
  it('AC-13501.8: 인사 뒤에 질문이 이어지면 그 질문을 읽는다', () => {
    for (const text of ['안녕하세요 지난달 요일별 매출', '안녕 지난달 요일별 매출', 'ㅎㅇ 지난달 요일별 매출', '안녕하세요! 지난달 요일별 매출']) expect(asked(text), text).toMatchObject({ card: 'c8', words: [], hospitals: [A] })
    expect(read('안녕하세요 도수 얼마예요')).toBeNull()
  })
})

describe('AC-13501.9: 오타를 고쳐 읽고 무엇으로 보았는지 남긴다', () => {
  it.each<[string, string, string[], [string, string][]]>([
    ['요일뵬 매출', 'c8', [], [['요일뵬', '요일별']]],
    ['도슈 몇 건', 'c45', ['도수'], [['도슈', '도수']]],
    ['지난달 도슈 몇 건', 'c45', ['도수'], [['도슈', '도수']]],
    ['지난달 시간때별 접수', 'c70', [], [['시간때별', '시간대별']]],
    ['지난달 원잔님별 매출', 'c50', [], [['원잔님별', '원장님별']]],
    ['지난달 비금여 매출', 'c3', ['비급여'], [['비금여', '비급여']]],
    ['지난달 층격파 매출', 'c4', ['충격파'], [['층격파', '충격파']]],
    ['지난댤 요일별 매출', 'c8', [], [['지난댤', '지난달']]],
    ['지난달 요일별 매충', 'c8', [], [['매충', '매출']]],
    ['물금바룬 지난달 요일별 매출', 'c8', [], [['물금바룬', '물금바른']]],
  ])('AC-13501.9: %s', (text, card, words, heard) => {
    expect(asked(text)).toMatchObject({ card, words, heard: heard.map(([from, to]) => ({ from, to })) })
  })
  it('AC-13501.9: 병원 이름의 오타도 그 병원이다', () => {
    expect(asked('물금바룬 지난달 요일별 매출').hospitals).toEqual([B])
  })
  it('AC-13501.9: 한/영을 바꾸지 않고 친 글', () => {
    expect(asked('dydlfquf aocnf')).toMatchObject({ card: 'c8', words: [], heard: [{ from: '', to: '요일별 매출' }] })
  })
  it('AC-13501.9: 그대로 알아들은 글과 처방 코드는 고쳐 읽지 않는다', () => {
    const texts = [...Object.values(COMMON).flat(), ...BOARD_ITEMS.map(({ title }) => title)]
    expect(
      texts.filter((text) => {
        const one = direct(text)
        return one?.kind === 'stats' && one.heard.length > 0
      }),
    ).toEqual([])
    expect(asked('지난달 MT200 몇 건')).toMatchObject({ words: ['MT200'], heard: [] })
    expect(asked('지난달 INJ10 몇 건')).toMatchObject({ words: ['INJ10'], heard: [] })
  })
  it('AC-13501.9: 고쳐 읽어도 메뉴얼 글을 빼앗지 않는다', () => {
    for (const text of ['주차 몇 대까지 돼요', '주차 몇 건', '주소 변경 어떻게 해요', '계약 몇 건', '목포 환자 안내', '시간 때문에 못 와요', '예야 환자']) expect(read(text), text).toBeNull()
  })
})

// 목록에 없는 병원 이름으로 물은 글에 자기 병원 숫자를 답하지 않는다. 남은 말(words)로 두면 자료를 읽은 뒤 없는 말이라고 한다
describe('AC-14702.1: 임신한 환자를 신환으로 읽지 않는다', () => {
  it.each(['임신한 환자 요일별 몇 명', '지난달 임신한 환자 요일별 몇 명', '지난달 임신한 환자 몇 명', '지난달 임신한환자 몇 명'])('AC-14702.1: %s', (text) => {
    // 모르는 말로 들고 간다. 처방 · 원장님 이름에 없으면 답하지 않고 되묻는다(AC-13503.3)
    expect(asked(text)).toMatchObject({ words: ['임신한'], heard: [] })
  })
})

describe('AC-14702.1: 붙여 쓴 임신환자도 신환이 아니다', () => {
  it.each(['지난달 임신환자 몇 명', '임신환자 요일별 몇 명', '임신환자들 요일별 몇 명'])('AC-14702.1: %s', (text) => {
    expect(asked(text)).toMatchObject({ words: [expect.stringMatching(/^임신/)], heard: [] })
  })
  it('AC-14702.1: 신환은 지금처럼 읽는다', () => {
    expect(asked('신환환자 요일별 몇 명')).toMatchObject({ card: 'c25', words: [] })
    expect(asked('지난달신환 요일별 몇 명')).toMatchObject({ card: 'c25', words: [] })
  })
})

describe('AC-13501.9: 모르는 병원 이름을 통계 말로 보지 않는다', () => {
  /** 이름이 사라졌나: 그 글자가 words에 남지 않고 자기 병원 통계로 읽음 */
  const lost = (text: string, clinic: string) => {
    const one = read(text)
    return one !== null && one !== 'numbers' && one.kind === 'stats' && !one.words.some((word) => word.includes(clinic))
  }
  it.each([
    ['주사랑의원 지난달 매출', '주사랑의원'],
    ['주사랑 의원 지난달 요일별 매출', '주사랑'],
    ['도수의원 지난달 환자 몇 명', '도수의원'],
    ['여성병원 지난달 환자 몇 명', '여성병원'],
    ['예약의원 지난달 매출', '예약의원'],
    ['목포 지난달 매출', '목포'],
    ['목포의원 지난달 요일별 매출', '목포의원'],
    ['노원 지난달 요일별 매출', '노원'],
    ['노원의원 지난달 노쇼 몇 건', '노원의원'],
    ['신화 지난달 요일별 매출', '신화'],
    ['우리들병원 지난달 요일별 매출', '우리들병원'],
    ['도순 지난달 매출', '도순'],
    ['주산 지난달 요일별 내원', '주산'],
    ['도순 정형외과 지난달 몇 건', '도순'],
    ['지난달 노소 몇 건', '노소'],
    ['가나다병원 비급여 비율', '가나다병원'],
    ['바른허리 지난달 환자 몇 명', '바른'],
  ])('AC-13501.9: %s', (text, clinic) => {
    // 서면주사랑의원이 목록에 없는 관리자로 본다
    const one = read(text, { hospitals: [A, B] })
    expect(lost(text, clinic) && one !== null && one !== 'numbers' && one.kind === 'stats' && !one.words.some((word) => word.includes(clinic)) ? cardOf(one) : '지킴').toBe('지킴')
  })
  it('AC-13501.9: 등록된 병원 이름에 통계 말이 들어 있어도 그 병원이다', () => {
    expect(asked('서면주사랑 지난달 요일별 매출')).toMatchObject({ card: 'c8', hospitals: [C], words: [] })
    expect(asked('서면주사랑의원 지난달 도수 몇 건')).toMatchObject({ card: 'c45', hospitals: [C], words: ['도수'] })
    expect(asked('주사랑의원 지난달 요일별 매출')).toMatchObject({ card: 'c8', hospitals: [C], words: [] })
  })

  const FIRST = 'ᄀᄁᄂᄃᄄᄅᄆᄇᄈᄉᄊᄋᄌᄍᄎᄏᄐᄑᄒ'
  const LAST = ['', ...Array.from('ᆨᆫᆮᆯᆷᆸᆺᆼᆽᆾᆿᇀᇁᇂ')]
  const VOWELS = Array.from({ length: 21 }, (_, i) => String.fromCharCode(0x1161 + i))
  const near = (word: string) =>
    new Set(
      Array.from(word).flatMap((letter, at) => {
        const [a, b, c = ''] = Array.from(letter.normalize('NFD'))
        const others = [...Array.from(FIRST, (x) => x + b + c), ...VOWELS.map((x) => a! + x + c), ...LAST.map((x) => a! + b + x)]
        return others.map((one) => word.slice(0, at) + one.normalize('NFC') + word.slice(at + 1)).filter((one) => one !== word)
      }),
    )
  const changed = (text: string) => {
    const one = direct(text)
    return one?.kind === 'stats' && one.heard.length > 0
  }
  it('AC-13501.9: 통계 말과 자모 하나 다른 어떤 이름도 병원 자리에 있으면 고쳐 읽지 않는다', () => {
    const words = '도수 주사 블록 예약 취소 노쇼 접수 성별 목표 연휴 단골 비율 흐름 추이 요일별 원장님 원장님별 시간대별 비급여 재방문 충격파 물리치료 미수금 광고비 치료별 부위별 신환 환자 매출 지난달'.split(' ')
    const stolen = words.flatMap((word) => [...near(word)].flatMap((one) => [`${one}의원 10월 요일별 매출`, `${one} 정형외과 10월 노쇼 몇 건`, `${one}병원 10월 도수 몇 건`].filter(changed)))
    expect(stolen).toEqual([])
  }, 120_000)
  it('AC-13501.9: 두 글자 이름은 바로 뒤에 세는 말이 없으면 어디에 있어도 고쳐 읽지 않는다', () => {
    const words = '도수 주사 블록 예약 취소 노쇼 접수 성별 목표 연휴 단골 비율 흐름 추이 보험 동네 부위'.split(' ')
    // '목요이랑'은 이름이 아니라 목요일을 적다 만 글이다
    const stolen = words.flatMap((word) =>
      [...near(word)].filter((one) => one !== '목요').flatMap((one) => ['', '은', '이랑'].flatMap((tail) => [`${one}${tail} 10월 요일별 매출`, `${one}${tail} 10월 환자 몇 명`, `${one}${tail} 매출 얼마야`, `10월 ${one}${tail} 매출 얼마야`].filter(changed))),
    )
    expect(stolen).toEqual([])
  }, 120_000)
})

// 이름이 깎이거나(주사랑 → 주사) 군말로 빠지면(하나) 물은 병원이 아닌 병원의 숫자로 답하게 된다
describe('AC-13503.3: 모르는 이름은 말없이 사라지지 않는다', () => {
  const OWN: AskHospital = { id: 'x', name: '가람솔정형외과의원', mine: true }
  const OTHER: AskHospital = { id: 'y', name: '새터말재활의학과의원', mine: false }
  const hospitals = [OWN, OTHER]
  const NAMES = (
    '하나 본 온 참 큰 한 좋은 조은 나은 더나은 다나은 바른 올바른 참바른 세바른 바로 바로선 늘 늘봄 늘푸른 새봄 봄날 빛 한빛 밝은빛 맑은 밝은 푸른 편한 편안한 튼튼 튼튼한 든든한 건강한 행복한 다정한 착한 ' +
    '주사랑 도수랑 손사랑 몸사랑 뼈사랑 참사랑 큰사랑 한사랑 온사랑 사랑 사랑의 미래 세란 연세 서울 부산 강남 대구 대전 광주 일산 목포 노원 신화 제일 모두 모두의 함께 같이 한결같이 다온 가온 온유 온담 온누리 누리 ' +
    '이음 이지 이룸 나라 나눔 나온 희망 소망 열린 으뜸 한마음 한가람 한걸음 두손 두발 세움 큰나무 큰힘 힘찬 본브릿지 본플러스 본사랑 예손 예본 손 발 뼈 마디 척추 관절 통증없는 도수하는 잘보는 잘낫는 다시봄 다시뛰는 ' +
    '걷는 웃는 별 별이 달 달빛 해맑은 햇살 하늘 바다 들꽃 나무 명가 명인 정다운 성모 성심 삼성 현대 중앙 시민 대한 한국 동네 우리들 이웃 친구 효도 자생 가나 보고 수 원 오른 오른쪽 하루 실버 시니어 활기찬 강남주사랑'
  ).split(' ')
  /** 물은 이름이 남지 않은 채 숫자로 이어지는 글 */
  const lost = (name: string, text: string) => {
    const first = readNumbers(text, { today: TODAY, hospitals })
    if (first?.kind === 'ask') return [`${text} → ${first.hospitals.map((one) => one.name).join()} 숫자`]
    const one = readStats(text, { today: TODAY, hospitals, isAdmin: true, why: first?.why ?? null })
    if (one?.kind !== 'stats' || one.words.some((word) => word.replace(/\s/g, '').includes(name.replace(/[의는]$/, '')))) return []
    if (text === '도수하는 신환 재방문율') return [] // 도수를 받는 신환을 묻는 말이다
    return [`${text} → ${one.card} [${one.words.join()}]`]
  }
  const missing = (frames: readonly string[], names = NAMES) => names.flatMap((name) => frames.flatMap((frame) => lost(name, frame.replace('N', name))))

  it('AC-13503.3: 이름 백여 개를 글 앞에 적어도 남는다', () => {
    expect(NAMES.length).toBeGreaterThanOrEqual(100)
    expect(
      missing(
        ['N 성별 비율', 'N 지난달 요일별 매출', 'N 요일별 매출', 'N 지난달 환자 몇 명', 'N 어제 매출 얼마야', 'N 노쇼율', 'N 원장님별 매출', 'N 지난달 도수 몇 건', 'N 신환 재방문율', 'N 객단가'],
        NAMES.filter((name) => name !== '동네'), // 동네별 통계가 따로 있는 말이다
      ),
    ).toEqual([])
  }, 120_000)
  it('AC-13503.3: 날짜 뒤에 적어도 남는다', () => {
    // '어제 하루'는 날짜를 꾸미는 말이다
    expect(missing(['지난달 N 요일별 매출', '지난달 N 성별 비율', '어제 N 노쇼율'], NAMES.filter((name) => name !== '동네' && name !== '하루'))).toEqual([])
  }, 120_000)
  it('AC-13503.3: 병원 · 의원 · 진료과를 붙이거나 띄어 적으면 한 덩어리로 남는다', () => {
    const frames = ['', ' '].flatMap((gap) => ['의원', '병원', '정형외과'].flatMap((kind) => [`N${gap}${kind} 지난달 요일별 매출`, `N${gap}${kind} 지난달 환자 몇 명`, `N${gap}${kind} 성별 비율`, `지난달 N${gap}${kind} 매출`, `N${gap}${kind}에서 지난달 노쇼 몇 건`]))
    expect(missing([...frames, '지난달 요일별 매출 N의원', '지난달 매출 N 정형외과'], [...NAMES, '더', '최고', '원장', '여성', '남성', '어르신', '허리', '무릎', '어깨'])).toEqual([])
    // 날짜 말로 시작하는 이름은 붙여 적었을 때만 안다(오늘 병원 매출은 오늘을 묻는 말이다)
    expect(missing(['N의원 지난달 요일별 매출', 'N정형외과 성별 비율', 'N정형외과 매출', 'N의원 지난달 환자 몇 명'], ['오늘', '내일', '매일'])).toEqual([])
  }, 120_000)
  it('AC-13503.3: 글 끝에 적거나 토씨를 붙인 이름도 남는다', () => {
    expect(missing(['N은 지난달 요일별 매출', 'N에서 지난달 노쇼 몇 건', 'N이랑 요일별 매출'], ['주사랑', '도수랑', '제일', '이음', '하나', '본', '온', '큰', '미래', '연세', '별', '달'])).toEqual([])
    expect(missing(['요일별 매출 N', '지난달 노쇼율 N', '지난달 매출 N'], ['하나', '본', '온', '제일', '명가', '별이', '좋은', '이음', '이지', '대한', '큰', '주사랑', '미래', '연세', '참', '바른', '나온'])).toEqual([])
  })
  it('AC-13503.3: 자기 병원을 뜻하는 말은 그대로 자기 병원이다', () => {
    for (const ours of ['우리 병원', '우리병원', '우리 의원', '저희 병원', '본원', '우리', '저희']) {
      expect(read(`${ours} 성별 비율`, { hospitals }), ours).toMatchObject({ card: 'c79', hospitals: [OWN], words: [] })
      expect(read(`${ours} 지난달 요일별 매출`, { hospitals }), ours).toMatchObject({ card: 'c8', hospitals: [OWN], words: [] })
    }
    expect(read('우리 정형외과 지난달 요일별 매출', { hospitals })).toMatchObject({ card: 'c8', hospitals: [OWN], words: [] })
    for (const text of ['환자들 병원에 머무는 시간', '지난달 병원 매출 요일별로', '요일별 병원 매출']) expect(read(text, { hospitals }), text).toMatchObject({ hospitals: [OWN], words: [] })
  })
  it('AC-13503.3: 같은 말이라도 꾸미는 말로 쓴 글은 그대로 읽는다', () => {
    const plain: [string, ItemId, string[]][] = [
      ['주사랑 도수 같이 받은 환자', 'c44', ['주사', '도수']],
      ['주사랑 충격파 매출 비교', 'c4', ['주사', '충격파']],
      ['주사랑 같이 하는 치료', 'c44', ['주사']],
      ['제일 매출 높은 요일', 'c8', []],
      ['제일 많이 한 치료', 'c45', []],
      ['하루 평균 환자 요일별로', 'c69', []],
      ['하루 중 제일 바쁜 시간', 'c70', []],
      ['매출이 오른 이유', 'c7', []],
      ['지난달 많이 오른 치료', 'c42', []],
      ['진료만 보고 간 환자 비율', 'c46', []],
      ['같이 받은 치료', 'c44', []],
      ['어느 원장님이 도수 많이 하나', 'c53c', ['도수']],
      ['이 병원 요일별 매출', 'c8', []],
    ]
    for (const [text, card, words] of plain) expect(read(text, { hospitals }), text).toMatchObject({ card, words })
  })
  it('AC-13503.3 · AC-13501.3: 통계가 세지 않는 지난 일 낱말도 버리지 않고, 다른 숫자로 답하는 대신 되묻는다', () => {
    for (const text of ['지난달 수술했던 환자 몇 명', '지난달 입원했던 환자 몇 명', '소개받았던 환자 몇 명 지난달']) {
      expect({ text, read: read(text) }).toMatchObject({ read: { kind: 'say', text: expect.stringContaining('알아듣지 못했어요') } })
    }
    expect(asked('지난달 도수 받았던 환자 몇 명')).toMatchObject({ card: 'cRX', words: ['도수'] })
  })
})

describe('AC-13503.3: 그 통계로 나눌 수 없는 말은 말없이 빼지 않고 되묻는다', () => {
  it.each<[string, ItemId]>([
    ['지난달 15시 접수', 'c70'],
    ['지난달 오후 3시 접수 몇 건', 'c70'],
    ['15시 환자 많아?', 'c70'],
    ['신환 15시에 많이 와?', 'c25'],
    ['지난달 주말 매출', 'c8'],
    ['주말 환자 몇 명', 'c69'],
    ['지난달 평일 매출', 'c8'],
    ['지난달 오전 환자 몇 명', 'c70'],
    ['지난달 오후 매출', 'c74'],
    ['원장님별 오전 환자', 'c57'],
    ['60대 이상 환자 몇 명', 'c21'],
    ['30대 미만 재방문율', 'c80'],
    ['도수 60일 재방문율', 'c30'],
    ['원장님별 7일 안 치료 재방문', 'c53a'],
    ['60대 3일 재방문율', 'c80'],
    ['초진 대기시간', 'c102'],
  ])('AC-13503.3: %s', (text, card) => {
    const [first, near] = textOf(read(text)).split('\n')
    expect([first, near]).toEqual([UNCLEAR, `· ${name(card)}`])
  })
  it.each<[string, ItemId, string[]]>([
    ['지난달 15시 매출', 'c74', ['15시']],
    ['지난달 토요일 시간대별 환자', 'c70', ['토요일']],
    ['주말이랑 평일 매출 비교', 'c8', []],
    ['주말에 환자 많아?', 'c69', []],
    ['평일 시간대별 환자', 'c70', []],
    ['오전에 환자 많아 오후에 많아?', 'c70', []],
    ['도수 14일 재방문율', 'c30', ['도수']],
    ['원장님별 신환 30일 재방문율', 'c53b', []],
    ['60대 한 달 재방문율', 'c80', ['60대']],
    ['70대 이상 재방문율', 'c80', ['70대 이상']],
    ['신환 대기시간', 'c102', ['신환']],
  ])('AC-13503.3: 나눌 수 있거나 모두를 묻는 글은 그대로다 — %s', (text, card, words) => {
    expect(read(text)).toMatchObject({ card, words })
  })
})

describe('AC-13501.2: 처방 코드와 영상 검사는 처방 골라 보기로 센다', () => {
  it.each<[string, ItemId, string[]]>([
    ['MT200 몇 건', 'c43', ['MT200']],
    ['지난달 INJ10 건수', 'c43', ['INJ10']],
    ['MT200 INJ10 건수 비교', 'c43', ['MT200', 'INJ10']],
    ['엑스레이 건수', 'c43', ['엑스레이']],
    ['지난달 엑스레이 몇 장 찍었어', 'c43', ['엑스레이']],
    ['지난달 초음파 몇 건', 'c43', ['초음파']],
    ['도수 몇 건', 'c45', ['도수']],
    ['지난달 관절강 몇 건', 'c45', ['관절강']],
    ['원장님별 주사 처방 스타일', 'c53c', ['주사']],
    ['예약 안 지킨 환자 비율', 'c93', []],
    ['환자 수 작년 같은 달이랑 비교', 'c77', []],
  ])('AC-13501.2: %s', (text, card, words) => {
    expect(read(text)).toMatchObject({ card, words })
  })
  it.each(['엑스레이 몇 장 찍어요', '초음파 얼마예요', '골밀도 몇 살부터 보험 돼요', '엑스레이 순서'])('AC-13501.4: %s', (text) => {
    expect(read(text)).toBeNull()
  })
  it('AC-13501.3: 환자가 많은 까닭을 보는 통계는 없어 되묻는다', () => {
    expect(textOf(read('왜 이렇게 환자가 많아')).split('\n')[0]).toBe(UNCLEAR)
  })
  it('AC-13503.3: 원장님 여럿을 이어 적어도 통계로 읽는다', () => {
    expect(read('나래봄이랑 도담결 원장님 신환')).toMatchObject({ card: 'c24', words: ['나래봄', '도담결'] })
    expect(read('지난달 나래봄이랑 도담결 원장님 신환')).toMatchObject({ card: 'c24', words: ['나래봄', '도담결'] })
    expect(read('도담결 원장님 환자')).toMatchObject({ card: 'c50', words: ['도담결'] })
    expect(read('나래봄 원장님 신환 받아요?')).toBeNull()
  })
})

describe('AC-13502.2: 기간 없이 누적한 숫자를 물으면 언제부터인지 되묻는다', () => {
  const WHEN = '언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?'

  it.each(['누적 신환 몇 명', '누계 신환 몇 명', '통산 신환 몇 명', '누적 재진 몇 명'])('AC-13502.2: 지난달 숫자로 바꾸지 않는다 — %s', (text) => {
    expect(read(text)).toEqual({ kind: 'say', text: WHEN })
  })

  it.each<[string, StatsAsk['days']]>([
    ['올해 누적 신환 몇 명', { from: '2026-01-01', to: TODAY }],
    ['지난달 누적 신환 몇 명', { from: '2026-11-01', to: '2026-11-30' }],
    ['11월 누적 신환 몇 명', { from: '2026-11-01', to: '2026-11-30' }],
  ])('AC-13502.2: 적은 누적 기간은 그대로 넘긴다 — %s', (text, days) => {
    expect(asked(text)).toMatchObject({ card: 'c18', days, words: [] })
  })

  it('AC-13502.2: 누적을 묻지 않은 신환 통계는 기존 기본 기간을 쓴다', () => {
    expect(asked('신환 수')).toMatchObject({ card: 'c18', days: null, recent: null })
  })

  it.each(['11월 1일부터 11월 30일까지', '올해 11월 1일부터 11월 30일까지'])(
    'AC-13502.1: 11월을 연초로 바꾸지 않고 적은 누적 기간을 쓴다 — %s',
    (period) => {
      expect(asked(`${period} 누적 신환 몇 명`)).toMatchObject({ card: 'c18', days: { from: '2026-11-01', to: '2026-11-30' }, words: [] })
    },
  )

  it('AC-13502.1: 연초부터 현재까지라는 표현은 계속 올해로 읽는다', () => {
    expect(asked('연초부터 현재까지 누적 신환 몇 명')).toMatchObject({ card: 'c18', days: { from: '2026-01-01', to: TODAY } })
    expect(asked('올해 1월 1일부터 현재까지 누적 신환 몇 명')).toMatchObject({ card: 'c18', days: { from: '2026-01-01', to: TODAY } })
  })

  it('AC-13502.2: 기간이 올해로 정해진 누적 매출은 그대로 답한다', () => {
    expect(asked('누적 매출')).toMatchObject({ card: 'c89', days: null, recent: null })
    expect(asked('올해 누적 매출')).toMatchObject({ card: 'c89', days: { from: '2026-01-01', to: TODAY } })
  })

  it('AC-13502.2 · AC-13503.4: 원장 계정의 통계 접근은 넓히지 않는다', () => {
    expect(owner('누적 신환 몇 명')).toEqual({ kind: 'say', text: ADMIN_ONLY })
    expect(owner('올해 누적 신환 몇 명')).toEqual({ kind: 'say', text: ADMIN_ONLY })
    expect(owner('어제 신환 몇 명')).toBe('numbers')
  })
})

describe('AC-13502.4: 견주는 말은 날짜와 따로 둔다', () => {
  const NOV = { from: '2026-11-01', to: '2026-11-30' }
  const OCT = { from: '2026-10-01', to: '2026-10-31' }
  const day = (value: string) => ({ from: value, to: value })
  it.each<[string, Partial<StatsAsk>]>([
    ['지난달보다 신환 늘었어?', { card: 'c18', days: null, cmp: 'prev', than: NOV }],
    ['이번 달 신환 지난달보다 늘었어?', { card: 'c18', days: { from: '2026-12-01', to: TODAY }, cmp: 'prev', than: NOV }],
    ['11월 요일별 매출 10월보다 어때', { card: 'c8', days: NOV, cmp: 'prev', than: OCT }],
    ['전월 대비 매출', { card: 'c1', days: null, cmp: 'prev', than: 'month' }],
    ['지난주 매출 전주 대비', { card: 'c1', cmp: 'prev', than: 'week' }],
    ['어제 매출 전일 대비 어때', { card: 'c1', days: day('2026-12-12'), cmp: 'prev', than: 'day' }],
    ['지난달 매출 앞 기간보다 늘었어?', { card: 'c1', days: NOV, cmp: 'prev', than: 'before' }],
    ['작년보다 매출 늘었어?', { card: 'c1', days: null, cmp: 'yoy', than: null }],
    ['지난달 매출 작년 같은 때보다 늘었어?', { card: 'c1', days: NOV, cmp: 'yoy', than: null }],
    ['11월 신환 작년 11월보다 늘었어', { card: 'c18', days: NOV, cmp: 'yoy', than: { from: '2025-11-01', to: '2025-11-30' } }],
    ['지난달 매출 전년 대비', { card: 'c1', days: NOV, cmp: 'yoy', than: null }],
    ['지난달이랑 이번 달 매출 비교', { card: 'c1', days: { from: '2026-12-01', to: TODAY }, cmp: 'prev', than: NOV }],
    ['10월이랑 11월 신환 비교해줘', { card: 'c18', days: NOV, cmp: 'prev', than: OCT }],
    ['지난달 매출', { card: 'c1', days: NOV, cmp: 'prev', than: null }],
  ])('AC-13502.4: %s', (text, want) => {
    expect(direct(text)).toMatchObject({ kind: 'stats', words: [], ...want })
  })
  it('AC-13502.4: 최근으로 적은 길이는 그대로 넘긴다', () => {
    expect(asked('최근 30일 요일별 매출')).toMatchObject({ recent: { n: 30, unit: 'day' }, days: { from: '2026-11-13', to: '2026-12-12' } })
    expect(asked('11월 요일별 매출')).toMatchObject({ recent: null })
  })
})

describe('AC-13503.4: 원장 계정', () => {
  it.each(['지난달 요일별 매출', '지난달 도수 몇 건', '지난달보다 신환 늘었어?', '지난달 요일별 매출이랑 시간대별 매출', '통계 뭐 볼 수 있어', '내년 요일별 매출'])('AC-13503.4: 관리자만 된다는 글이다 — %s', (text) => {
    expect(owner(text)).toEqual({ kind: 'say', text: ADMIN_ONLY })
  })
  it('AC-13503.4: 다섯 숫자와 메뉴얼은 지금 그대로다', () => {
    expect(owner('어제 신환 몇 명')).toBe('numbers')
    expect(owner('도수 얼마예요')).toBeNull()
  })
})

describe('AC-13501.2: 어느 병원인가', () => {
  it('AC-13501.2: 이름이 없으면 자기 병원, 이름이 있으면 그 병원, 각 병원이면 모두다', () => {
    expect(asked('지난달 요일별 매출').hospitals).toEqual([A])
    expect(asked('우리 병원 지난달 요일별 매출').hospitals).toEqual([A])
    expect(asked('물금바른 지난달 요일별 매출').hospitals).toEqual([B])
    expect(asked('물금 지난달 요일별 매출')).toMatchObject({ hospitals: [B], words: [] })
    expect(asked('물금바른이랑 우리 병원 지난달 요일별 매출').hospitals).toEqual([A, B])
    for (const text of ['각 병원 지난달 요일별 매출', '병원별 지난달 요일별 매출', '모든 병원 지난달 요일별 매출']) expect(asked(text), text).toMatchObject({ hospitals: ALL, words: [], card: 'c8' })
  })
  it('AC-13501.2: 열 곳을 넘거나 자기 병원이 없으면 되묻는다', () => {
    const many = (n: number) => Array.from({ length: n }, (_, i): AskHospital => ({ id: `h${i}`, name: `지어낸${i}의원`, mine: i === 0 }))
    expect(asked('각 병원 지난달 요일별 매출', { hospitals: many(10) }).hospitals).toHaveLength(10)
    expect(textOf(read('각 병원 지난달 요일별 매출', { hospitals: many(11) }))).toBe('통계는 한 번에 열 병원까지 물어볼 수 있어요. 병원 이름을 적어 다시 물어봐 주세요.')
    expect(textOf(read('지난달 요일별 매출', { hospitals: [B] }))).toBe('어느 병원인지 함께 적어 다시 물어봐 주세요.')
  })
})

describe('AC-13501.2: 화면과 함께 받는 가벼운 코드다', () => {
  it('AC-13501.2: read.ts와 words.ts는 기간 · 카드 모델 · 읽기를 부르지 않는다', () => {
    for (const file of ['read.ts', 'words.ts']) {
      const source = readFileSync(join(process.cwd(), 'src/components/mediai/stats', file), 'utf8')
      const froms = [...source.matchAll(/^(import|export)\s+(type\s)?[^;]*?from '([^']+)'/gm)].filter((m) => m[2] === undefined).map((m) => m[3]!)
      const light = ['./words', '@/components/stats/board/registry', '@/lib/mediai/numbers/read', '@/lib/mediai/numbers/days', '@/lib/mediai/numbers/typos']
      expect(froms.filter((from) => !light.includes(from)), file).toEqual([])
    }
  })
})

// 대화로 물을 때 걸리던 읽기(spec mediai-chat REQ-13903, design.md 4-2절). 관리자 · 원장 모두 본다
describe('AC-13903.4: 규칙을 묻는 말로 끝난 메뉴얼 질문은 통계가 아니다', () => {
  it.each(['충격파 며칠 간격으로 해', '한 부위에 최대 몇번?', '주사 며칠 간격으로 해요', '도수 최대 몇 회?', '충격파 몇 번까지 가능해'])('AC-13903.4: 메뉴얼 찾기로 보낸다 — %s', (text) => {
    expect(read(text)).toBeNull()
    expect(owner(text)).toBeNull()
  })
  it.each(['같은 치료 사이 며칠 걸려', '충격파 다시 오기까지 며칠'])('AC-13903.4: 자료를 묻는 말은 지금처럼 통계다 — %s', (text) => {
    expect(asked(text)).toMatchObject({ card: 'c41' })
    expect(owner(text)).toEqual({ kind: 'say', text: ADMIN_ONLY })
  })
})

describe('AC-13903.5: 오타를 고쳐 읽은 누적 질문도 오타 없는 글과 같다', () => {
  const WHEN = '언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?'
  it.each(['누적 신한 몇 명', '누적 환쟈 몇 명'])('AC-13903.5: %s', (text) => {
    expect(read(text)).toEqual({ kind: 'say', text: WHEN })
    expect(read(text)).toEqual(read('누적 신환 몇 명'))
    expect(owner(text)).toEqual({ kind: 'say', text: ADMIN_ONLY })
    expect(owner(text)).toEqual(owner('누적 신환 몇 명'))
  })
})

describe('AC-13903.6: 누적에 견주는 말이나 기간을 정하는 말이 있으면 되묻지 않는다', () => {
  const NOV = { from: '2026-11-01', to: '2026-11-30' }
  it.each<[string, string, Partial<StatsAsk>]>([
    ['누적 신환 작년보다 늘었어?', '신환 작년보다 늘었어?', { card: 'c18', days: null, cmp: 'yoy', than: null }],
    ['누적 신환 지난달보다 늘었어?', '신환 지난달보다 늘었어?', { card: 'c18', days: null, cmp: 'prev', than: NOV }],
    ['달마다 누적 신환', '달마다 신환', { card: 'c18', days: { from: '2025-12-13', to: '2026-12-12' }, recent: { n: 12, unit: 'month' } }],
  ])('AC-13903.6: %s', (text, plain, want) => {
    expect(read(text)).toEqual(read(plain))
    expect(asked(text)).toMatchObject({ kind: 'stats', words: [], ...want })
    expect(owner(text)).toEqual({ kind: 'say', text: ADMIN_ONLY })
  })
  it('AC-13903.6: 날짜도 그런 말도 없으면 지금처럼 되묻는다', () => {
    expect(read('누적 신환 몇 명')).toEqual({ kind: 'say', text: '언제인지 함께 적어 다시 물어봐 주세요. 예: 12월 3일 환자 몇 명 왔어?' })
  })
})

describe('AC-13903.7: 1월 1일부터 끝 날짜까지 적은 기간은 올해로 바꾸지 않는다', () => {
  it.each<[string, ItemId, StatsAsk['days']]>([
    ['1월 1일부터 3월 31일까지 누적 신환', 'c18', { from: '2026-01-01', to: '2026-03-31' }],
    ['1월 1일부터 11월 30일까지 요일별 매출', 'c8', { from: '2026-01-01', to: '2026-11-30' }],
    ['연초부터 3월 31일까지 누적 신환', 'c18', { from: '2026-01-01', to: '2026-03-31' }],
    ['1월 1일부터 지금까지 누적 신환', 'c18', { from: '2026-01-01', to: TODAY }],
    ['1월 1일부터 어제까지 누적 신환', 'c18', { from: '2026-01-01', to: TODAY }],
    ['1월 1일부터 누적 신환', 'c18', { from: '2026-01-01', to: TODAY }],
    ['연초부터 현재까지 누적 신환 몇 명', 'c18', { from: '2026-01-01', to: TODAY }],
    ['올해 1월 1일부터 현재까지 누적 신환 몇 명', 'c18', { from: '2026-01-01', to: TODAY }],
  ])('AC-13903.7: %s', (text, card, days) => {
    expect(asked(text)).toMatchObject({ card, days, words: [] })
    expect(owner(text)).toEqual({ kind: 'say', text: ADMIN_ONLY })
  })
})
