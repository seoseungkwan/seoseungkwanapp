import { describe, expect, it } from 'vitest'
import type { AnySpan } from '@/components/admin/compare/stats/period'
import { modelOf } from '@/components/admin/compare/stats/rows'
import { compareTab, testClinic, type FakeClinic } from '@/components/admin/compare/stats/testParts'
import { itemById } from '@/components/stats/board/registry'
import type { CardModel, ItemId, TableModel } from '@/types/statsBoard'
import { lookOf, strangerOf, type Names } from './match'
import { dimText } from './tell'
import type { Look } from './types'

// 질문에 남은 말 → 표 줄 · 원장님 · 처방(spec mediai-stats AC-13503.3 · AC-13501.9, design.md 6절).
// 못 맞춘 말을 말없이 빼면 전체 숫자로 답하게 되므로, 하나라도 못 맞추면 늘 글이다

const itemOf = (id: ItemId) => itemById(id)!
const tableOf = (head: string[], rows: TableModel['rows'], lefts = [0]): CardModel => ({ kind: 'ok', num: null, delta: null, phrase: null, compare: null, tags: [], viz: null, table: { head, rows, lefts } }) as unknown as CardModel
const EMPTY = { kind: 'empty', note: { title: '', text: '이 기간에 신환이 없어요' } } as unknown as CardModel

const PT = { key: 'g-pt', name: '물리치료', codes: ['PT010'] }
const MT = { key: 'g-mt', name: '도수치료', codes: ['MT200', 'MT210'] }
const INJ = { key: 'g-inj', name: '주사', codes: ['INJ10'] }
const DA = { code: 'DA', name: '나래봄' }
const DB = { code: 'DB', name: '도담결' }
const CODES = { 'code:MT200': '도수치료 30분', 'code:MT210': '도수치료 20분', 'code:INJ10': '관절 주사', 'code:EW300': '체외충격파', 'code:INJ20': '연골 주사' }
const namesOf = (more: { doctors?: Names['clinic']['doctors']; groups?: { key: string; name: string; codes: string[] }[]; codes?: Record<string, string> } = {}): Names => ({
  clinic: { doctors: more.doctors ?? [DA, DB], groups: (more.groups ?? [PT, MT, INJ]) as Names['clinic']['groups'] },
  slices: { rx: { names: more.codes ?? CODES } },
})
const NAMES = namesOf()

const DAYS = tableOf(['요일', '매출', '내원'], [['월', '156만 원', '27건'], ['화', '137만 원', '18건'], ['목', '91만 원', '12건']])
const BY_CODE = tableOf(['처방', '신환 (명)'], [['관절 주사', 8], ['도수치료 30분', 8], ['도수치료 20분', 5]])
const PLAIN = tableOf(['날', '신환'], [['11/2', 3]])

const look = (more: Partial<Look>): Look => ({ rows: [], doc: null, rx: null, heard: [], ...more })
const group = ({ key, name }: { key: string; name: string }) => ({ pick: { kind: 'group', key }, name })
const codeOf = (code: string, name: string) => ({ pick: { kind: 'code', code }, name })
const none = (word: string, josa = '은') => ({ kind: 'say', text: `‘${word}’${josa} 이 병원 통계에 없어요. 처방이나 원장님 이름이면 통계 탭에 적힌 이름으로 다시 물어봐 주세요.` })
const several = (word: string, names: string[]) => ({ kind: 'say', text: [`‘${word}’에 맞는 것이 여럿이에요. 이 가운데 하나로 다시 물어봐 주세요.`, ...names.map((one) => `· ${one}`)].join('\n') })
const dim = (id: ItemId, why: 'rx' | 'doc') => ({ kind: 'say', text: dimText(itemOf(id), why) })

describe('AC-13503.3 없는 말 다음 줄에 고른 통계를 알린다', () => {
  const again = (word: string, josa: string, how: string) => ({ kind: 'say', text: `${none(word, josa).text}\n그 말을 빼고 이렇게 물어보시면 돼요: ${how}` })
  const own = (words: string[], model: CardModel, id: ItemId, names = NAMES) => lookOf(words, model, itemOf(id), names, true, true)

  it('AC-13503.3: 자기 병원 하나를 물었으면 다음 줄에 그 통계 이름을 적고, 아니면 적지 않는다', () => {
    expect(own(['신화'], PLAIN, 'c18')).toEqual(again('신화', '는', '신환 수'))
    expect(own(['화요일', '신화'], DAYS, 'c8')).toEqual(again('신화', '는', '무슨 요일에 매출이 많나요?'))
    expect(own(['대한약풍'], PLAIN, 'c18', namesOf({ codes: { 'code:X': '대한약품 포도당' } }))).toEqual(again('대한약풍', '은', '신환 수'))
    expect(lookOf(['신화'], PLAIN, itemOf('c18'), NAMES)).toEqual(none('신화', '는'))
  })

  it('AC-13503.3: 총매출·하루 평균만 날짜를 함께 적는다(날짜가 없으면 언제인지 되묻는다)', () => {
    expect(own(['신화'], PLAIN, 'c1')).toEqual(again('신화', '는', '지난달 총매출·하루 평균'))
  })

  it('AC-13503.3: 병원 이름 꼴이면 자기 병원을 물은 글이라도 적지 않는다', () => {
    for (const word of ['노원의원', '하늘병원', '한빛클리닉', '가람정형외과', '마루통증의학과', '노원의원점']) {
      const found = own([word], PLAIN, 'c18')
      expect([word, found]).toEqual([word, { kind: 'say', text: expect.stringMatching(/이 병원 통계에 없어요\.[^\n]*$/) }])
      expect([word, strangerOf([word])]).toEqual([word, found])
    }
  })

  it('AC-13503.3: 여럿에 맞는 말 · 나눌 수 없는 통계의 글에는 적지 않는다', () => {
    expect(own(['도수'], BY_CODE, 'c22')).toEqual(several('도수', ['도수치료 30분', '도수치료 20분']))
    expect(own(['나래봄'], PLAIN, 'c102')).toEqual(dim('c102', 'doc'))
    expect(own(['도수'], PLAIN, 'c102')).toEqual(dim('c102', 'rx'))
  })
})

describe('AC-13503.3 표의 줄 이름', () => {
  it('AC-13503.3: 맞출 말이 없으면 카드 통째다', () => {
    expect(lookOf([], DAYS, itemOf('c8'), NAMES)).toEqual(look({}))
  })

  it('AC-13503.3: 요일 · 나이대 · 시각 · 며칠은 그 줄이다', () => {
    expect(lookOf(['화요일'], DAYS, itemOf('c8'), NAMES)).toEqual(look({ rows: ['화'] }))
    const ages = tableOf(['나눈 기준', '항목', '비율'], [['연령대', '20대 이하', '46.6%'], ['연령대', '60대', '50.0%'], ['연령대', '70대 이상', '52.0%']], [0, 1])
    expect(lookOf(['60대'], ages, itemOf('c80'), NAMES)).toEqual(look({ rows: ['60대'] }))
    expect(lookOf(['20대'], ages, itemOf('c80'), NAMES)).toEqual(look({ rows: ['20대 이하'] }))
    expect(lookOf(['70대'], ages, itemOf('c80'), NAMES)).toEqual(look({ rows: ['70대 이상'] }))
    const hours = tableOf(['접수한 시각', '매출'], [['15시', '30만 원'], ['16시', '20만 원']])
    expect(lookOf(['15시'], hours, itemOf('c74'), NAMES)).toEqual(look({ rows: ['15시'] }))
    expect(lookOf(['5시'], hours, itemOf('c74'), NAMES)).toEqual(none('5시', '는')) // 15시가 아니다
    const days = tableOf(['며칠 안에', '비율'], [['7일 안', '25.0%'], ['30일 안', '50.0%']])
    expect(lookOf(['7일'], days, itemOf('c40'), NAMES)).toEqual(look({ rows: ['7일 안'] }))
    expect(lookOf(['3일'], days, itemOf('c40'), NAMES)).toEqual(none('3일'))
  })

  it('AC-13503.3: 요일은 요일 표에서만 첫 글자로 본다(아픈 부위 ‘목’이 목요일이 되지 않는다)', () => {
    const parts = tableOf(['부위', '환자'], [['허리', '17명'], ['목', '9명'], ['발목·발', '4명']])
    expect(lookOf(['목요일'], parts, itemOf('c48'), NAMES)).toEqual(none('목요일'))
    expect(lookOf(['목'], parts, itemOf('c48'), NAMES)).toEqual(look({ rows: ['목'] }))
    expect(lookOf(['발목'], parts, itemOf('c48'), NAMES)).toEqual(look({ rows: ['발목·발'] }))
  })

  it('AC-13503.3: 띄어쓰기 · 토씨 · 같은 뜻의 다른 글자는 같은 이름이다', () => {
    expect(lookOf(['관절주사'], BY_CODE, itemOf('c22'), NAMES)).toEqual(look({ rows: ['관절 주사'] }))
    expect(lookOf(['도수치료 30분'], BY_CODE, itemOf('c22'), NAMES)).toEqual(look({ rows: ['도수치료 30분'] }))
    const blocks = tableOf(['치료 묶음', '건수'], [['Block', '9건'], ['체외충격파', '4건'], ['주사', '2건']])
    for (const word of ['블록', '블럭', 'block', 'BLOCK', '블록치료']) expect(lookOf([word], blocks, itemOf('c45'), NAMES), word).toEqual(look({ rows: ['Block'] }))
    expect(lookOf(['충격파'], blocks, itemOf('c45'), NAMES)).toEqual(look({ rows: ['체외충격파'] }))
    expect(lookOf(['주사치료'], blocks, itemOf('c45'), NAMES)).toEqual(look({ rows: ['주사'] }))
  })

  it('AC-13503.3: 앞부분만 적어도 하나뿐이면 그 줄이고, 똑같은 줄이 있으면 그것만이다', () => {
    const groups = tableOf(['치료 묶음', '건수'], [['도수치료', '44건'], ['주사', '38건'], ['주사 특수', '3건']])
    expect(lookOf(['도수'], groups, itemOf('c45'), NAMES)).toEqual(look({ rows: ['도수치료'] }))
    expect(lookOf(['주사'], groups, itemOf('c45'), NAMES)).toEqual(look({ rows: ['주사'] }))
    expect(lookOf(['도수', '주사'], groups, itemOf('c45'), NAMES)).toEqual(look({ rows: ['도수치료', '주사'] }))
  })

  it('AC-13503.3: 글자 칸이 둘인 표(처방 골라 보기)는 코드로도 이름으로도 찾는다', () => {
    const picks = tableOf(['코드', '이름', '건수'], [['INJ10', '관절 주사', '29건'], ['MT200', '도수치료 30분', '28건']], [0, 1])
    expect(lookOf(['mt200'], picks, itemOf('c43'), NAMES)).toEqual(look({ rows: ['MT200'] }))
    expect(lookOf(['관절 주사'], picks, itemOf('c43'), NAMES)).toEqual(look({ rows: ['관절 주사'] }))
  })
})

describe('AC-13503.3 원장님', () => {
  it('AC-13503.3: 원장님으로 나뉘는 통계면 그 원장님이고, 성만 적었으면 성이 같은 한 분이다', () => {
    expect(lookOf(['나래봄'], PLAIN, itemOf('c18'), NAMES)).toEqual(look({ doc: DA }))
    expect(lookOf(['도원장'], PLAIN, itemOf('c18'), NAMES)).toEqual(look({ doc: DB }))
    const kims = namesOf({ doctors: [{ code: '1', name: '김하나' }, { code: '2', name: '김두리' }, { code: '3', name: '남궁솔 원장' }] })
    expect(lookOf(['김원장'], PLAIN, itemOf('c18'), kims)).toEqual(several('김원장', ['김하나', '김두리']))
    expect(lookOf(['남궁원장'], PLAIN, itemOf('c18'), kims)).toEqual(look({ doc: { code: '3', name: '남궁솔 원장' } }))
    expect(lookOf(['남궁솔'], PLAIN, itemOf('c18'), kims)).toEqual(look({ doc: { code: '3', name: '남궁솔 원장' } }))
    expect(lookOf(['박원장'], PLAIN, itemOf('c18'), kims)).toEqual(none('박원장'))
  })

  it('AC-13503.3: 원장님 이름의 앞부분만으로는 원장님으로 보지 않는다(병원 이름일 수 있다)', () => {
    expect(lookOf(['나래'], PLAIN, itemOf('c18'), NAMES)).toEqual(none('나래', '는'))
    // 원장님이 줄인 표에서도 같다. 원장님 줄과 치료 줄이 섞인 표(c39)의 치료는 앞부분만 적어도 된다
    const doctors = tableOf(['원장님', '신환'], [['나래봄', '9명'], ['도담결', '10명']])
    for (const id of ['c24', 'c50', 'c59'] as const) expect(lookOf(['나래'], doctors, itemOf(id), NAMES), id).toEqual(none('나래', '는'))
    const kept = tableOf(['누구 · 무엇', '비율'], [['나래봄', '100%'], ['도수치료', '100%']])
    expect(lookOf(['나래'], kept, itemOf('c39'), NAMES)).toEqual(none('나래', '는'))
    expect(lookOf(['도수'], kept, itemOf('c39'), NAMES)).toEqual(look({ rows: ['도수치료'] }))
  })

  it('AC-13503.3: 원장님이 줄인 표는 거르지 않고 그 줄이다. 표에 줄이 없으면 그 이름으로 자료가 없다고 하게 넘긴다', () => {
    const table = tableOf(['원장님', '신환'], [['나래봄', '9명'], ['합계', '31명']])
    for (const id of ['c24', 'c50', 'c52', 'c56', 'c59', 'c51', 'c53a', 'c53b', 'c53d', 'c55', 'c57', 'c58'] as const) {
      expect(lookOf(['나래봄'], table, itemOf(id), NAMES), id).toEqual(look({ rows: ['나래봄'] }))
      expect(lookOf(['도담결'], table, itemOf(id), NAMES), id).toEqual(look({ rows: ['도담결'] }))
    }
    const goals = tableOf(['목표', '채운 비율'], [['나래봄 내원', '95.0%'], ['나래봄 신환', '75.0%'], ['도담결 내원', '80.4%']])
    expect(lookOf(['나래봄'], goals, itemOf('c60'), NAMES)).toEqual(look({ rows: ['나래봄 내원', '나래봄 신환'] }))
    expect(lookOf(['도원장'], goals, itemOf('c60'), NAMES)).toEqual(look({ rows: ['도담결 내원'] }))
    expect(lookOf(['나래봄'], tableOf(['누구 신환', '신환 수'], [['전체', '292명'], ['나래봄 신환', '99명']]), itemOf('c34'), NAMES)).toEqual(look({ rows: ['나래봄 신환'] }))
  })

  it('AC-13503.3: 원장님이 한 분뿐인 병원의 원장님별 카드는 카드 통째가 그 원장님 것이다', () => {
    const one = namesOf({ doctors: [DA] })
    expect(lookOf(['나래봄'], tableOf([], []), itemOf('c24'), one)).toEqual(look({ doc: DA }))
    expect(lookOf(['도담결'], tableOf([], []), itemOf('c24'), one)).toEqual(none('도담결'))
  })

  it('AC-13503.2: 원장님으로 나눌 수 없는 통계면 나눌 수 없다는 글이다', () => {
    expect(lookOf(['나래봄'], tableOf(['환자', '건수'], [['전체', 82]]), itemOf('c102'), NAMES)).toEqual(dim('c102', 'doc'))
    for (const id of ['c53c', 'c54'] as const) expect(lookOf(['나래봄'], tableOf(['치료 묶음', '나래봄'], [['주사', '10%']]), itemOf(id), NAMES), id).toEqual(dim(id, 'doc'))
  })

  it('AC-13503.3: 원장님 두 분을 한 카드로 거를 수 없으면 한 분만 빼놓고 답하지 않고 고르게 한다', () => {
    expect(lookOf(['나래봄', '도담결'], PLAIN, itemOf('c18'), NAMES)).toEqual(several('나래봄 · 도담결', ['나래봄', '도담결']))
    expect(lookOf(['나래봄과', '도담결'], tableOf(['원장님', '신환'], [['나래봄', '9명'], ['도담결', '10명']]), itemOf('c24'), NAMES)).toEqual(look({ rows: ['나래봄', '도담결'] }))
  })
})

describe('AC-13503.3 처방', () => {
  it('AC-13503.3: 처방 묶음이 먼저이고, 없으면 처방 이름 · 코드다', () => {
    expect(lookOf(['도수'], PLAIN, itemOf('c18'), NAMES)).toEqual(look({ rx: group(MT) as Look['rx'] }))
    expect(lookOf(['도수치료 30분'], PLAIN, itemOf('c18'), NAMES)).toEqual(look({ rx: codeOf('MT200', '도수치료 30분') as Look['rx'] }))
    for (const word of ['MT200', 'mt200']) expect(lookOf([word], PLAIN, itemOf('c18'), NAMES), word).toEqual(look({ rx: codeOf('MT200', '도수치료 30분') as Look['rx'] }))
    expect(lookOf(['충격파'], PLAIN, itemOf('c18'), NAMES)).toEqual(look({ rx: codeOf('EW300', '체외충격파') as Look['rx'] }))
  })

  it('AC-13503.3: 처방마다 줄이 있는 표라도 묶음 이름을 그대로 적었으면 그 묶음이고, 앞부분만 적어 줄 여럿에 맞으면 고르게 한다', () => {
    expect(lookOf(['도수치료'], BY_CODE, itemOf('c22'), NAMES)).toEqual(look({ rx: group(MT) as Look['rx'] }))
    expect(lookOf(['도수'], BY_CODE, itemOf('c22'), NAMES)).toEqual(several('도수', ['도수치료 30분', '도수치료 20분']))
  })

  it('AC-13503.3: 둘 이상에 똑같이 맞으면 여섯까지 보이고, 이름이 같은 처방은 코드를 함께 적는다', () => {
    const codes = Object.fromEntries(Array.from({ length: 8 }, (_, i) => [`code:MT${i}00`, `도수치료 ${i + 1}0분`]))
    expect(lookOf(['도수'], PLAIN, itemOf('c18'), namesOf({ groups: [], codes }))).toEqual(several('도수', ['도수치료 10분', '도수치료 20분', '도수치료 30분', '도수치료 40분', '도수치료 50분', '도수치료 60분']))
    const twins = { 'code:MX100': '증식치료', 'code:MX200': '증식치료' }
    expect(lookOf(['증식치료'], PLAIN, itemOf('c18'), namesOf({ codes: twins }))).toEqual(several('증식치료', ['증식치료 (MX100)', '증식치료 (MX200)']))
  })

  it('AC-13503.2: 처방으로 나눌 수 없는 통계와, 코드로는 통계 탭과 같은 숫자를 낼 수 없는 둘(c88 · c52)은 나눌 수 없다는 글이다', () => {
    expect(lookOf(['도수'], PLAIN, itemOf('c102'), NAMES)).toEqual(dim('c102', 'rx'))
    for (const id of ['c88', 'c52'] as const) {
      expect(lookOf(['MT200'], PLAIN, itemOf(id), NAMES), id).toEqual(dim(id, 'rx'))
      expect(lookOf(['도수치료'], PLAIN, itemOf(id), NAMES), id).toEqual(look({ rx: group(MT) as Look['rx'] }))
    }
  })

  it('AC-13503.3: 처방 둘을 한 카드로 거를 수 없으면 하나만 골라 답하지 않고 고르게 한다', () => {
    expect(lookOf(['도수', '주사'], PLAIN, itemOf('c18'), NAMES)).toEqual(several('도수 · 주사', ['도수치료', '주사']))
    const groups = tableOf(['치료 묶음', '건수'], [['도수치료', '44건'], ['주사', '38건']])
    expect(lookOf(['도수치료', 'MT200'], groups, itemOf('c45'), NAMES)).toEqual(several('도수치료 · MT200', ['도수치료', '도수치료 30분']))
  })

  it('AC-13503.3: 줄 · 원장님 · 처방을 함께 적으면 모두 남는다', () => {
    expect(lookOf(['화요일', '나래봄', '도수'], DAYS, itemOf('c8'), NAMES)).toEqual(look({ rows: ['화'], doc: DA, rx: group(MT) as Look['rx'] }))
  })
})

describe('AC-13503.3 처방 이름의 앞부분만 적음', () => {
  /** 묶음이 없고 처방이 이것 하나뿐인 병원(앞부분이 맞으면 하나로 정해진다) */
  const only = (name: string) => namesOf({ groups: [], codes: { 'code:XX100': name } })
  const NAMESAKES = ['대한', '하나', '한국', '현대', '신일', '동아', '제일', '우리', '명문', '유한', '연세', '튼튼', '노을']

  it.each(NAMESAKES)('AC-13503.3: 병원 이름일 수 있는 말(%s)이 약 · 처방 · 묶음 이름의 앞글자와 같아도 그 처방으로 거른 자기 병원 숫자로 답하지 않는다', (word) => {
    for (const tail of ['포도당주사액', '로정', '주사', ' 주사', ' 주사 20ml', '주사용수', ' 포도당 5%', '(5ml)', '치료', ' 치료 1부위', '도수치료', ' 100mg']) {
      const name = `${word}${tail}`
      const no = { kind: 'say', text: expect.stringMatching(new RegExp(`^‘${word}’[은는] 이 병원 통계에 없어요\\.`)) }
      expect(lookOf([word], PLAIN, itemOf('c18'), only(name)), name).toEqual(no)
      expect(lookOf([word], PLAIN, itemOf('c18'), namesOf({ groups: [{ key: 'g', name, codes: [] }], codes: {} })), `묶음 ${name}`).toEqual(no)
      expect(lookOf([word], tableOf(['처방', '건수'], [[name, 8], ['관절 주사', 5]]), itemOf('c22'), only(name)), `줄 ${name}`).toEqual(no)
      // 처방 이름표를 읽기 전에도 줄로 정하지 않는다
      expect(lookOf([word], tableOf(['코드', '이름', '건수'], [['XX100', name, 8]], [0, 1]), itemOf('c43'), namesOf({ doctors: [], groups: [], codes: {} }), false), `먼저 ${name}`).toBeNull()
      // 이름을 다 적으면 그 처방이다
      expect(lookOf([name], PLAIN, itemOf('c18'), only(name)), name).toEqual(look({ rx: codeOf('XX100', name) as Look['rx'] }))
    }
  })

  it('AC-13503.3: 흔히 줄여 부르는 치료 이름은 앞부분만 적어도 그 처방이다', () => {
    const called: [string, string][] = [
      ['도수', '도수치료 30분'],
      ['도수', '도수 30분'],
      ['도수치료', '도수치료30분'],
      ['충격파', '충격파치료 1부위'],
      ['충격파', '체외충격파치료(근골격계)'],
      ['체외충격파', '충격파 1부위'],
      ['충격파치료', '충격파 1부위'],
      ['주사', '주사 특수'],
      ['블록', 'Block(경추)'],
      ['프롤로', '프롤로주사 1부위'],
      ['증식', '증식치료(사지관절)'],
      ['증식치료', '증식치료 2부위'],
      ['연골', '연골 주사'],
      ['연골주사', '연골 주사 1회용'],
      ['신경차단', '신경차단술 1부위'],
      ['물리', '물리치료 기본'],
      ['운동', '운동치료 20분'],
      ['엑스레이', '엑스레이 무릎 2매'],
      ['ESWT', 'ESWT(2부위)'],
      ['tpi', 'TPI 2부위'],
    ]
    for (const [word, name] of called) expect([word, name, lookOf([word], PLAIN, itemOf('c18'), only(name))]).toEqual([word, name, look({ rx: codeOf('XX100', name) as Look['rx'] })])
    expect(lookOf(['충격파'], PLAIN, itemOf('c18'), namesOf({ groups: [{ key: 'g-ew', name: '충격파치료 1부위', codes: [] }] }))).toEqual(look({ rx: { pick: { kind: 'group', key: 'g-ew' }, name: '충격파치료 1부위' } }))
  })

  it('AC-13503.3: 치료 이름이라도 다른 낱말로 이어지면 그 처방인지 알 수 없어 없는 말이라고 한다', () => {
    const others: [string, string][] = [
      ['주사', '주사약 가'],
      ['주사', '주사기'],
      ['도수', '도수실 이용료'],
      ['비타민', '비타민D 주사'],
      ['관절', '관절강내주사'],
      ['허리', '허리 보조기'],
      ['물리', '물리학'],
      ['JW', 'JW 포도당'],
      ['eswt', 'ESWTX 1부위'],
    ]
    for (const [word, name] of others) expect([word, name, lookOf([word], PLAIN, itemOf('c18'), only(name))]).toEqual([word, name, { kind: 'say', text: expect.stringContaining('이 병원 통계에 없어요.') }])
  })

  it('AC-13503.3: 치료가 아닌 줄도 통계 말(발목 · 의료급여 · 20대)일 때만 앞부분으로 본다. 동네 이름은 병원 이름일 수 있다', () => {
    const groups = tableOf(['나눈 기준', '항목', '환자'], [['보험', '의료급여 1종', 3], ['동네', '중앙동', 9], ['동네', '물금읍', 4]], [0, 1])
    expect(lookOf(['의료급여'], groups, itemOf('c21'), NAMES)).toEqual(look({ rows: ['의료급여 1종'] }))
    expect(lookOf(['중앙동'], groups, itemOf('c21'), NAMES)).toEqual(look({ rows: ['중앙동'] }))
    expect(lookOf(['중앙'], groups, itemOf('c21'), NAMES)).toEqual(none('중앙'))
    expect(lookOf(['물금'], groups, itemOf('c21'), NAMES)).toEqual(none('물금'))
  })

  it('AC-13501.9: 오타를 고친 말이 이름의 앞부분뿐이면 빈 목록으로 고르라고 하지 않고 없는 말이라고 한다', () => {
    expect(lookOf(['대한약풍'], PLAIN, itemOf('c18'), only('대한약품 포도당'))).toEqual(none('대한약풍'))
    expect(lookOf(['도수치로'], PLAIN, itemOf('c18'), only('도수치료 30분'))).toEqual(look({ rx: codeOf('XX100', '도수치료 30분') as Look['rx'], heard: [{ from: '도수치로', to: '도수치료' }] }))
  })
})

describe('AC-13503.3 없는 말', () => {
  it('AC-13503.3: 하나라도 못 맞추면 맞은 것이 있어도 없는 말이라는 글이다', () => {
    expect(lookOf(['연골'], PLAIN, itemOf('c18'), namesOf({ codes: {} }))).toEqual(none('연골'))
    expect(lookOf(['화요일', '신화'], DAYS, itemOf('c8'), NAMES)).toEqual(none('신화', '는'))
    expect(lookOf(['나래봄', '드문치료'], PLAIN, itemOf('c18'), NAMES)).toEqual(none('드문치료', '는'))
  })

  it('AC-13503.3: 모르는 병원 이름 속 글자를 처방 · 원장님 · 줄로 보지 않는다', () => {
    for (const word of ['주사랑의원', '주사랑', '도수의원', '노원의원', '노원', '신화', '신화정형외과', '나래봄의원', '화요', '우리들 병원', '물리치료의원 2호점'.replace(' 2호점', '점')]) {
      expect(lookOf([word], PLAIN, itemOf('c18'), NAMES), word).toEqual({ kind: 'say', text: expect.stringContaining(`‘${word}’`) })
      expect(lookOf([word], PLAIN, itemOf('c18'), NAMES), word).toEqual({ kind: 'say', text: expect.stringContaining('이 병원 통계에 없어요.') })
    }
  })

  it('AC-13503.3: 병원 · 의원 · 진료과로 끝난 말은 자료를 읽기 전에 안다', () => {
    for (const word of ['노원의원', '신화정형외과', '우리들 병원', '노원의원점']) expect(strangerOf(['화요일', word]), word).toEqual({ kind: 'say', text: expect.stringContaining(`‘${word}’`) })
    expect(strangerOf(['화요일', '나래봄', 'MT200', '신화'])).toBeNull()
    expect(strangerOf([])).toBeNull()
  })

  it('AC-13503.3: 더 읽을 자료가 있으면 글을 정하지 않고 null이다. 다 맞았거나 나눌 수 없는 것은 바로 정한다', () => {
    const before = namesOf({ doctors: [], codes: {} })
    expect(lookOf(['나래봄'], PLAIN, itemOf('c18'), before, false)).toBeNull()
    expect(lookOf(['도수'], BY_CODE, itemOf('c22'), before, false)).toBeNull()
    expect(lookOf(['화요일'], DAYS, itemOf('c8'), before, false)).toEqual(look({ rows: ['화'] }))
    expect(lookOf(['도수'], PLAIN, itemOf('c18'), before, false)).toEqual(look({ rx: group(MT) as Look['rx'] }))
    expect(lookOf(['도수'], PLAIN, itemOf('c102'), before, false)).toEqual(dim('c102', 'rx'))
  })

  it('AC-13503.3: 빈 카드면 요일 · 나이대 같은 통계 말은 빈 까닭으로 답하게 두고, 모르는 말은 그래도 없는 말이다', () => {
    expect(lookOf(['60대'], EMPTY, itemOf('c80'), NAMES)).toEqual(look({}))
    expect(lookOf(['화요일'], EMPTY, itemOf('c25'), NAMES)).toEqual(look({}))
    expect(lookOf(['허리'], EMPTY, itemOf('c48'), NAMES)).toEqual(look({}))
    expect(lookOf(['7일'], EMPTY, itemOf('c40'), NAMES)).toEqual(look({}))
    expect(lookOf(['신화'], EMPTY, itemOf('c25'), NAMES)).toEqual(none('신화', '는'))
    expect(lookOf(['나래봄'], EMPTY, itemOf('c50'), NAMES)).toEqual(look({ doc: DA }))
    expect(lookOf(['도수'], EMPTY, itemOf('c91'), NAMES)).toEqual(look({}))
    expect(lookOf(['도수'], EMPTY, itemOf('c30'), NAMES)).toEqual(look({ rx: group(MT) as Look['rx'] }))
    // 지키지 못한 말이 있으면 나머지로 거른 숫자도 답하지 않는다(골라 둔 처방이 없는 c43은 처방으로 거르면 숫자가 생긴다)
    expect(lookOf(['60대', 'MT200'], EMPTY, itemOf('c43'), NAMES)).toEqual(look({}))
    expect(lookOf(['나래봄', '도수'], EMPTY, itemOf('c9'), NAMES)).toEqual(look({}))
  })
})

describe('AC-13501.9 이름의 오타', () => {
  it('AC-13501.9: 그대로 맞는 것이 없을 때만 자모 하나 다른 이름으로 보고, 무엇으로 보았는지 남긴다', () => {
    expect(lookOf(['나래봉'], PLAIN, itemOf('c18'), NAMES)).toEqual(look({ doc: DA, heard: [{ from: '나래봉', to: '나래봄' }] }))
    expect(lookOf(['물리치로'], PLAIN, itemOf('c18'), NAMES)).toEqual(look({ rx: group(PT) as Look['rx'], heard: [{ from: '물리치로', to: '물리치료' }] }))
    expect(lookOf(['도담걸'], tableOf(['원장님', '신환'], [['나래봄', '9명'], ['도담결', '10명']]), itemOf('c24'), NAMES)).toEqual(look({ rows: ['도담결'], heard: [{ from: '도담걸', to: '도담결' }] }))
    expect(lookOf(['관졀주사'], BY_CODE, itemOf('c22'), NAMES)).toEqual(look({ rows: ['관절 주사'], heard: [{ from: '관졀주사', to: '관절 주사' }] }))
    const both = namesOf({ doctors: [{ code: '1', name: '나래봄' }, { code: '2', name: '나래봉' }] })
    expect(lookOf(['나래봉'], PLAIN, itemOf('c18'), both)).toEqual(look({ doc: { code: '2', name: '나래봉' } }))
  })

  it('AC-13501.9: 자모 하나 다른 이름이 둘이면 고르게 한다', () => {
    const two = namesOf({ doctors: [{ code: '1', name: '나래봄' }, { code: '2', name: '나래볼' }] })
    expect(lookOf(['나래봉'], PLAIN, itemOf('c18'), two)).toEqual(several('나래봉', ['나래봄', '나래볼']))
  })

  it('AC-13501.9: 처방 코드와 두 글자 말은 고쳐 읽지 않는다(신화 · 주산 · 노원은 병원 이름일 수 있다)', () => {
    const who = tableOf(['환자', '건수'], [['전체', 82], ['신환', 31], ['재진', 40]])
    expect(lookOf(['신화'], who, itemOf('c102'), NAMES)).toEqual(none('신화', '는'))
    expect(lookOf(['주산'], PLAIN, itemOf('c18'), NAMES)).toEqual(none('주산'))
    expect(lookOf(['MT201'], PLAIN, itemOf('c18'), NAMES)).toEqual(none('MT201'))
    expect(lookOf(['MT20'], PLAIN, itemOf('c18'), NAMES)).toEqual(none('MT20'))
    expect(lookOf(['도수치료 3'], PLAIN, itemOf('c18'), NAMES)).toEqual(none('도수치료 3'))
  })
})

describe('AC-13503.3 지어낸 의원의 실제 표', () => {
  const NOV: AnySpan = { kind: 'month', month: '2026-11' }
  const Q12: AnySpan = { kind: 'q12m' }
  const many = testClinic('many')
  const real = (clinic: FakeClinic, id: ItemId, words: string[], span = NOV) => {
    const item = itemOf(id)
    const state = compareTab(clinic, item.tab, span)
    return lookOf(words, modelOf(id, state), item, state.data)
  }

  it('AC-13503.3: 통계마다 남는 말이 그 줄을 찾는다', () => {
    const rows: [ItemId, string, string[]][] = [
      ['c8', '화요일', ['화']],
      ['c69', '토요일', ['토']],
      ['c74', '15시', ['15시']],
      ['c76', '9시', ['9시']],
      ['c21', '건강보험', ['건강보험']],
      ['c83', '60대', ['60대']],
      ['c81', '건강보험', ['건강보험']],
      ['c48', '허리', ['허리']],
      ['c10', '카드', ['카드']],
      ['c3', '비급여', ['비급여']],
      ['c28', '7일', ['7일']],
      ['c40', '7일', ['7일 안']],
      ['c75', '닫기 30분 전', ['닫기 30분 전·닫은 뒤']],
      ['c75', '점심시간', ['점심시간']],
      ['c96', '당일', ['당일']],
      ['c97', '예약 없이 옴', ['예약 없이 옴']],
      ['c102', '신환', ['신환']],
      ['c45', '충격파', ['충격파']],
      ['c42', '도수', ['도수치료']],
      ['c39', '나래봄', ['나래봄']],
      ['c50', '나래봄', ['나래봄']],
      ['c50', '나원장', ['나래봄']],
      ['c60', '나래봄', ['나래봄 내원', '나래봄 신환', '나래봄 매출']],
      ['c94', '진료', ['진료']],
    ]
    for (const [id, word, expected] of rows) expect([id, word, real(many, id, [word])]).toEqual([id, word, look({ rows: expected })])
  })

  it('AC-13503.3: 원장님이 줄인 표는 모두 그 줄로 본다(거르면 나눌 수 없다고 하게 된다)', () => {
    const found: ItemId[] = []
    for (const id of ['c24', 'c34', 'c50', 'c51', 'c52', 'c53a', 'c53b', 'c53d', 'c55', 'c56', 'c57', 'c58', 'c59', 'c60'] as const) {
      const item = itemOf(id)
      expect(item.doc, id).toBe(false)
      const state = compareTab(many, item.tab, Q12)
      const names: Names = { ...state.data, clinic: { ...state.data.clinic, doctors: [DA, DB] } }
      const got = lookOf(['나래봄'], modelOf(id, state), item, names)
      expect(got, id).toEqual(look({ rows: expect.arrayContaining([expect.stringMatching(/^나래봄/)]) as unknown as string[] }))
      found.push(id)
    }
    expect(found).toHaveLength(14)
  })
}, 300_000)
