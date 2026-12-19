import { describe, expect, it } from 'vitest'
import { readDx } from '@/components/mediai/dx/read'
import { readStats } from '@/components/mediai/stats/read'
import { readNumbers } from '@/lib/mediai/numbers/read'
import type { AskHospital, Metric } from '@/lib/mediai/numbers/types'
import { followUp, looksFollow, priceItem, spellTimes, withoutPrice } from './follow'
import type { Frame } from './types'

// 코드가 앞 질문에 잇기 · 초성 때 (specs/mediai-chat design.md 4-1절). 병원 이름 · 메뉴얼 말은 모두 지어낸 것이다. 오늘은 2026-12-17 목요일

const TODAY = '2026-12-17'
const H1: AskHospital = { id: 'h1', name: '가나정형외과의원', mine: true }
const H2: AskHospital = { id: 'h2', name: '다라정형외과의원', mine: false }
const H3: AskHospital = { id: 'h3', name: '마바의원', mine: false }
const ADMIN = { today: TODAY, hospitals: [H1, H2, H3] }
const OWNER = { today: TODAY, hospitals: [{ id: null, name: '가나정형외과의원', mine: true }] }

const numbers = (text: string): Frame => ({ kind: 'numbers', text })
const stats = (text: string): Frame => ({ kind: 'stats', text })
const price = (text: string): Frame => ({ kind: 'price', item: priceItem(text) ?? '', text })
const manual = (text: string): Frame => ({ kind: 'manual', text })
const pending = (why: 'when' | 'which', text: string): Frame => ({ kind: 'pending', why, text })

/** 이은 글을 지금 숫자 읽기 코드가 읽은 것(병원 id · 숫자 · 기간) */
function readAs(text: string, known = ADMIN) {
  const read = readNumbers(text, known)
  if (read?.kind !== 'ask') return read
  return { hospitals: read.hospitals.map((h) => h.id), metrics: read.metrics, from: read.range.from, to: read.range.to }
}
const asked = (hospitals: string[], metrics: Metric[], from: string, to = from) => ({ hospitals, metrics, from, to })

describe('AC-13902.1: 앞 질문이 다섯 숫자일 때 때만 적으면 새 때로 잇는다', () => {
  const last = numbers('어제 신환 몇명?')

  it('AC-13902.1: `그럼 지난달은?` → `지난달 신환 몇명?`(읽기 코드로 다시 읽음)', () => {
    const followed = followUp('그럼 지난달은?', last, ADMIN)
    expect(followed).toEqual({ text: '지난달 신환 몇명?', kind: 'read' })
    expect(readAs(followed!.text)).toEqual(asked(['h1'], ['new'], '2026-11-01', '2026-11-30'))
  })

  it.each([
    ['그저께는', '그저께 신환 몇명?', '2026-12-15', '2026-12-15'],
    ['12월 3일은', '12월 3일 신환 몇명?', '2026-12-03', '2026-12-03'],
    ['지난달은', '지난달 신환 몇명?', '2026-11-01', '2026-11-30'],
    ['이번 주는?', '이번 주 신환 몇명?', '2026-12-14', '2026-12-17'],
    ['지난달', '지난달 신환 몇명?', '2026-11-01', '2026-11-30'],
  ])('AC-13902.1: `%s` → `%s`', (said, text, from, to) => {
    const followed = followUp(said, last, ADMIN)
    expect(followed).toEqual({ text, kind: 'read' })
    expect(readAs(followed!.text)).toEqual(asked(['h1'], ['new'], from, to))
  })

  it('AC-13902.1: 앞 글에 때가 없으면 앞에 붙인다', () => {
    expect(followUp('어제는?', numbers('가나 신환 몇명 왔어'), ADMIN)).toEqual({ text: '어제 가나 신환 몇명 왔어', kind: 'read' })
  })

  it('AC-13902.1: 시험지 T02 — `이번달 매출 얼마야` 뒤 `지난달은`', () => {
    const followed = followUp('지난달은', numbers('이번달 매출 얼마야'), ADMIN)
    expect(followed).toEqual({ text: '지난달 매출 얼마야', kind: 'read' })
    expect(readAs(followed!.text)).toEqual(asked(['h1'], ['revenue'], '2026-11-01', '2026-11-30'))
  })

  it('AC-13902.1: 시험지 T08 — `어제 매출` 뒤 `그저께는?`', () => {
    const followed = followUp('그저께는?', numbers('어제 매출'), ADMIN)
    expect(readAs(followed!.text)).toEqual(asked(['h1'], ['revenue'], '2026-12-15'))
  })
})

describe('AC-13902.2: 병원 이름만 적으면 그 병원으로 잇는다', () => {
  it('AC-13902.2: 시험지 T01 — `지난달 재진 몇명?` 뒤 `다라는?`(관리자)', () => {
    const followed = followUp('다라는?', numbers('지난달 재진 몇명?'), ADMIN)
    expect(followed).toEqual({ text: '다라 지난달 재진 몇명?', kind: 'read' })
    expect(readAs(followed!.text)).toEqual(asked(['h2'], ['returning'], '2026-11-01', '2026-11-30'))
  })

  it('AC-13902.2: 시험지 T02 — 앞 글에 병원이 없으면 `도`도 그 병원만(`마바도 알려줘`)', () => {
    const followed = followUp('마바도 알려줘', numbers('지난달 매출 얼마야'), ADMIN)
    expect(followed).toEqual({ text: '마바 지난달 매출 얼마야', kind: 'read' })
    expect(readAs(followed!.text)).toEqual(asked(['h3'], ['revenue'], '2026-11-01', '2026-11-30'))
  })

  it('AC-13902.2: 앞 글의 병원 이름은 바꾸고, `도`면 이어 붙인다', () => {
    const last = numbers('다라 지난달 재진 몇명?')
    const swapped = followUp('마바는?', last, ADMIN)
    expect(swapped).toEqual({ text: '마바 지난달 재진 몇명?', kind: 'read' })
    const added = followUp('마바도', last, ADMIN)
    expect(added).toEqual({ text: '다라랑 마바 지난달 재진 몇명?', kind: 'read' })
    expect(readAs(added!.text)).toEqual(asked(['h2', 'h3'], ['returning'], '2026-11-01', '2026-11-30'))
  })

  it('AC-13902.2: 통째 이름을 적은 앞 글도 바꾼다', () => {
    const followed = followUp('가나는?', numbers('다라정형외과의원 어제 매출'), ADMIN)
    expect(followed).toEqual({ text: '가나 어제 매출', kind: 'read' })
    expect(readAs(followed!.text)).toEqual(asked(['h1'], ['revenue'], '2026-12-16'))
  })

  it.each<[string, string, string[]]>([
    ['마바는?', '우리 병원이랑 다라 어제 신환', ['h3']],
    ['마바는?', '전체 병원 어제 신환 몇명', ['h3']],
    ['다라도', '우리 병원 어제 신환', ['h1', 'h2']],
    ['우리 병원은?', '다라 어제 신환', ['h1']],
    ['전체 병원은?', '다라 어제 신환', ['h1', 'h2', 'h3']],
  ])('AC-13902.2: 앞 글의 병원 범위 말(우리 병원 · 전체 병원)도 병원으로 보고 바꾸거나 잇는다 — `%s` (앞: `%s`)', (said, before, hospitals) => {
    const followed = followUp(said, numbers(before), ADMIN)
    expect(followed?.kind).toBe('read')
    const now = readAs(followed!.text)
    expect(now && 'hospitals' in now ? now.hospitals : now).toEqual(hospitals)
  })

  it('AC-13902.2: 원장 계정은 다른 병원 이름으로 잇지 않는다(자기 병원 숫자로 바꿔 답하지 않음)', () => {
    expect(followUp('다라는?', numbers('지난달 재진 몇명?'), OWNER)).toBeNull()
    expect(followUp('가나는?', numbers('지난달 재진 몇명?'), OWNER)).toEqual({ text: '가나 지난달 재진 몇명?', kind: 'read' })
  })
})

describe('AC-13902.3: 다른 숫자 이름만 적으면 바꾸고, `도`면 더한다', () => {
  it.each<[string, string, Metric[], string, string]>([
    ['재진은?', '지난달 신환 몇명?', ['returning'], '2026-11-01', '2026-11-30'],
    ['매출은', '어제 신환 몇명?', ['revenue'], '2026-12-16', '2026-12-16'],
    ['그럼 매출은?', '어제 신환 몇명?', ['revenue'], '2026-12-16', '2026-12-16'],
    ['신환은?', '이번달 매출 얼마야', ['new'], '2026-12-01', '2026-12-17'],
    ['내원은?', '어제 매출 얼마 찍혔어', ['visits'], '2026-12-16', '2026-12-16'],
  ])('AC-13902.3: `%s` (앞: `%s`)', (said, before, metrics, from, to) => {
    const followed = followUp(said, numbers(before), ADMIN)
    expect(followed?.kind).toBe('read')
    expect(readAs(followed!.text)).toEqual(asked(['h1'], metrics, from, to))
  })

  it('AC-13902.3: 시험지 T08 — `그저께 매출` 뒤 `신환도` → 둘 다', () => {
    const followed = followUp('신환도', numbers('그저께 매출'), ADMIN)
    expect(followed?.kind).toBe('read')
    expect(readAs(followed!.text)).toEqual(asked(['h1'], ['new', 'revenue'], '2026-12-15'))
  })

  it('AC-13902.3: 시험지 T08 전체 — `어제 매출` → `그저께는?` → `신환도`로 지은 글에 빈칸이 겹치지 않는다(알아들은 말로 보인다)', () => {
    const day = followUp('그저께는?', numbers('어제 매출'), ADMIN)
    const both = followUp('신환도', numbers(day!.text), ADMIN)
    expect(both!.text).not.toMatch(/\s{2}/)
    expect(both!.text).toBe(both!.text.trim())
    expect(readAs(both!.text)).toEqual(asked(['h1'], ['new', 'revenue'], '2026-12-15'))
  })

  it('AC-13902.3: 병원 · 때는 그대로 둔다', () => {
    const followed = followUp('매출은?', numbers('다라 지난달 재진 몇명?'), ADMIN)
    expect(readAs(followed!.text)).toEqual(asked(['h2'], ['revenue'], '2026-11-01', '2026-11-30'))
  })

  it.each<[string, string, string[]]>([
    ['매출은?', '전체 병원 어제 신환 몇명', ['h1', 'h2', 'h3']],
    ['매출은?', '우리 병원이랑 다라 어제 신환', ['h1', 'h2']],
    ['재진도', '각 병원 어제 신환', ['h1', 'h2', 'h3']],
  ])('AC-13902.3: 병원 범위 말(전체 · 각 · 우리 병원)도 그대로 둔다 — `%s` (앞: `%s`)', (said, before, hospitals) => {
    const was = readAs(before)
    expect(was && 'hospitals' in was ? was.hospitals : was).toEqual(hospitals)
    const followed = followUp(said, numbers(before), ADMIN)
    expect(followed?.kind).toBe('read')
    const now = readAs(followed!.text)
    expect(now && 'hospitals' in now ? now.hospitals : now).toEqual(hospitals)
  })

  it('AC-13902.3: 숫자 이름 바꾸기는 다섯 숫자 차례에서만 한다(통계 차례는 잇지 않음)', () => {
    expect(followUp('재진은?', stats('지난달 원장님별 신환'), ADMIN)).toBeNull()
  })
})

describe('AC-13902.4: 앞 질문이 통계 카드일 때 때 · 병원만 바꾼다', () => {
  const last = stats('지난달 원장님별 신환')
  const statsOf = (text: string) => {
    const read = readStats(text, { ...ADMIN, isAdmin: true, why: null })
    return read?.kind === 'stats' ? { card: read.card, days: read.days, hospitals: read.hospitals.map((h) => h.id) } : read
  }

  it('AC-13902.4: `이번 달은?` → 같은 카드 · 이번 달', () => {
    const followed = followUp('이번 달은?', last, ADMIN)
    expect(followed).toEqual({ text: '이번 달 원장님별 신환', kind: 'read' })
    expect(statsOf(followed!.text)).toEqual({ card: 'c24', days: { from: '2026-12-01', to: '2026-12-17' }, hospitals: ['h1'] })
  })

  it('AC-13902.4: `다라는?` → 같은 카드 · 다라', () => {
    const followed = followUp('다라는?', last, ADMIN)
    expect(followed).toEqual({ text: '다라 지난달 원장님별 신환', kind: 'read' })
    expect(statsOf(followed!.text)).toEqual({ card: 'c24', days: { from: '2026-11-01', to: '2026-11-30' }, hospitals: ['h2'] })
  })
})

describe('AC-13902.5: 앞 질문이 처방별 상병일 때 처방 이름만 적으면', () => {
  it('AC-13902.5: 시험지 T09 — `체외충격파는?`', () => {
    const followed = followUp('체외충격파는?', { kind: 'dx', word: 'TPI' }, ADMIN)
    expect(followed?.kind).toBe('read')
    expect(readDx(followed!.text)).toEqual({ kind: 'dx', word: '체외충격파' })
  })

  it('AC-13902.5: 처방 이름이 아닌 긴 글은 잇지 않는다', () => {
    expect(followUp('그건 언제부터 바뀐 거야', { kind: 'dx', word: 'TPI' }, ADMIN)).toBeNull()
  })
})

describe('AC-13902.6: 앞 질문이 가격일 때 다른 항목 이름만 적으면', () => {
  it.each([
    ['진단서 얼마예요', '진단서'],
    ['도수치료 60분 얼마', '도수치료 60분'],
    ['MRI 얼마예요?', 'MRI'],
    ['소견서는 얼마야', '소견서'],
    ['초음파 가격', '초음파'],
    ['진단서 3장 떼면 얼마', '진단서 3장'],
  ])('AC-13902.6: priceItem(`%s`) = `%s`', (question, item) => {
    expect(priceItem(question)).toBe(item)
  })

  it.each(['진단서 어디서 떼', '주차 돼요?', '얼마예요'])('AC-13902.6: 가격 질문이 아니면 priceItem은 null(`%s`)', (question) => {
    expect(priceItem(question)).toBeNull()
  })

  it.each([
    ['소견서는?', '진단서 얼마예요', '소견서 얼마'],
    ['영문 진단서는?', '소견서 얼마', '영문 진단서 얼마'],
    ['그럼 초음파는?', 'MRI 얼마예요', '초음파 얼마'],
  ])('AC-13902.6: `%s` (앞: `%s`) → `%s`를 AI 컴퓨터로', (said, before, text) => {
    expect(followUp(said, price(before), ADMIN)).toEqual({ text, kind: 'server' })
  })

  it.each(['60분은?', '토요일은?', '야간은?', '지난달은?', '묶음은?', '재발급은?', '어린이는?'])(
    'AC-13902.6: 항목 이름이 아닌 조건 · 때 · 일만 적으면(`%s`, 앞: `도수 40분 얼마`) 앞 항목을 빼고 잇지 않는다',
    (said) => {
      expect(followUp(said, price('도수 40분 얼마'), ADMIN)).toBeNull()
    },
  )

  it('AC-13902.6: 이름 하나만 적은 글(이어 묻기 모양이 아님)은 가격으로 잇지 않는다', () => {
    expect(followUp('주차', price('진단서 얼마예요'), ADMIN)).toBeNull()
  })
})

describe('AC-13905.4: 앞 답이 가격일 때 개수만 물으면 계산 질문으로', () => {
  it('AC-13905.4: 앞 항목에 이미 횟수가 있으면 새 횟수로 바꾼다(`5번 받으면?` 뒤 `10번 받으면?`)', () => {
    expect(followUp('10번 받으면?', price('도수 40분 5번 받으면 얼마'), ADMIN)).toEqual({ text: '도수 40분 10번 받으면 얼마', kind: 'server' })
    expect(followUp('10회 묶음은?', price('도수 40분 5번 받으면 얼마'), ADMIN)).toEqual({ text: '도수 40분 10회 묶음 얼마', kind: 'server' })
    expect(followUp('5장은?', price('진단서 3장 떼면 얼마'), ADMIN)).toEqual({ text: '진단서 5장 받으면 얼마', kind: 'server' })
  })

  it('AC-13905.4: 시험지 T12 — `도수 40분 얼마` 뒤 `5번 받으면?`', () => {
    expect(followUp('5번 받으면?', price('도수 40분 얼마'), ADMIN)).toEqual({ text: '도수 40분 5번 받으면 얼마', kind: 'server' })
  })

  it('AC-13905.4: 시험지 T10 — `초음파 얼마` 뒤 `두 곳이면?`', () => {
    expect(followUp('두 곳이면?', price('초음파 얼마'), ADMIN)).toEqual({ text: '초음파 두 곳 받으면 얼마', kind: 'server' })
  })

  it('AC-13905.4: 시험지 T05 — 개수 + 이름(`10회 묶음은?`)은 앞 항목에 붙여 가격으로', () => {
    expect(followUp('10회 묶음은?', price('도수치료 60분 얼마'), ADMIN)).toEqual({ text: '도수치료 60분 10회 묶음 얼마', kind: 'server' })
  })

  it('AC-13905.4: 앞이 메뉴얼이면 횟수 글도 잇지 않는다(시험지 T07 `조퇴 세번 하면?`)', () => {
    expect(followUp('조퇴 세번 하면?', manual('반차 언제까지 신청해'), ADMIN)).toBeNull()
  })
})

describe('AC-13902.7: 되묻기 뒤 때나 병원을 적으면 앞 질문에 넣는다', () => {
  it('AC-13902.7: 시험지 T11 — `신환 몇명왔어` 되묻기 뒤 `어제`', () => {
    const followed = followUp('어제', pending('when', '신환 몇명왔어'), ADMIN)
    expect(followed).toEqual({ text: '어제 신환 몇명왔어', kind: 'read' })
    expect(readAs(followed!.text)).toEqual(asked(['h1'], ['new'], '2026-12-16'))
  })

  it.each([
    ['오늘', '2026-12-17', '2026-12-17'],
    ['어제', '2026-12-16', '2026-12-16'],
    ['이번 주', '2026-12-14', '2026-12-17'],
    ['지난주', '2026-12-07', '2026-12-13'],
    ['이번 달', '2026-12-01', '2026-12-17'],
    ['지난달', '2026-11-01', '2026-11-30'],
  ])('AC-13902.7: 때 단추 `%s`', (word, from, to) => {
    const followed = followUp(word, pending('when', '매출 얼마야'), ADMIN)
    expect(readAs(followed!.text)).toEqual(asked(['h1'], ['revenue'], from, to))
  })

  it('AC-13902.7: `어제요`처럼 끝말이 붙어도 된다', () => {
    expect(followUp('어제요', pending('when', '신환 몇명왔어'), ADMIN)).toEqual({ text: '어제 신환 몇명왔어', kind: 'read' })
  })

  it('AC-13902.7: 어느 병원 되묻기 뒤 병원 이름', () => {
    expect(followUp('다라', pending('which', '어제 매출 얼마야'), ADMIN)).toEqual({ text: '다라 어제 매출 얼마야', kind: 'read' })
  })

  it('AC-13902.7: 언제 되묻기 뒤 때가 아닌 글은 잇지 않는다', () => {
    expect(followUp('매출은?', pending('when', '신환 몇명왔어'), ADMIN)).toBeNull()
  })
})

describe('AC-13902.8: 앞 질문과 이을 수 없으면 null', () => {
  it.each<[string, Frame | null]>([
    ['지난달은?', null],
    ['지난달은?', manual('연차 언제까지 신청해')],
    ['반차는?', manual('연차 언제까지 신청해')],
    ['주차는?', numbers('어제 신환 몇명?')],
    ['그거 가족이랑 나눠 써도 돼?', price('도수치료 60분 얼마')],
    ['10회 묶음이랑 비교하면 뭐가 싸', price('도수 40분 얼마')],
    ['지난달 다라는?', numbers('어제 신환 몇명?')],
    // 숫자 이름 · 병원 이름이 든 말은 앞 가격 항목으로 바꾸지 않는다(AC-13909.1)
    ['매출은?', price('도수 40분 얼마')],
    ['신환도', price('도수 40분 얼마')],
    ['누적 신환은?', price('도수 40분 얼마')],
    ['다라정형외과의원 매출은?', price('도수 40분 얼마')],
    ['다라정형외과의원은?', price('도수 40분 얼마')],
  ])('AC-13902.8 · AC-13909.1: `%s`', (said, last) => {
    expect(followUp(said, last, ADMIN)).toBeNull()
  })
})

describe('AC-13902.9: 온전한 새 질문은 앞 대화를 섞지 않는다', () => {
  it.each<[string, Frame]>([
    ['어제 매출 얼마', numbers('지난달 신환 몇명?')],
    ['진단서 얼마예요', price('도수 40분 얼마')],
    ['TPI 상병 뭐 넣어야 돼', { kind: 'dx', word: '체외충격파' }],
  ])('AC-13902.9: `%s`', (said, last) => {
    expect(followUp(said, last, ADMIN)).toBeNull()
  })
})

describe('AC-13903.2: 초성 때', () => {
  it.each([
    ['ㅇㅈ 신환', '어제 신환', ['new'], '2026-12-16', '2026-12-16'],
    ['ㅇㄴ 매출', '오늘 매출', ['revenue'], '2026-12-17', '2026-12-17'],
    ['ㄱㅈ 매출', '그저께 매출', ['revenue'], '2026-12-15', '2026-12-15'],
    ['ㅈㄴㄷ 재진', '지난달 재진', ['returning'], '2026-11-01', '2026-11-30'],
    ['ㅇㅈ매출', '어제 매출', ['revenue'], '2026-12-16', '2026-12-16'],
  ] as [string, string, Metric[], string, string][])('AC-13903.2: `%s` → `%s`', (said, text, metrics, from, to) => {
    expect(spellTimes(said)).toBe(text)
    expect(readAs(text)).toEqual(asked(['h1'], metrics, from, to))
  })

  it.each(['ㅇㅈ', 'ㅇㅈ 뭐해', 'ㅋㅋ 신환', '어제 신환 몇명'])('AC-13903.2: 숫자 말이 없거나 초성 때가 아니면 그대로(`%s`)', (said) => {
    expect(spellTimes(said)).toBe(said)
  })
})

describe('AC-13904.7: 이어 묻기 모양', () => {
  it.each(['소견서는?', '5번 받으면?', '그거 몇 시까지야', '그럼 지난달은?', '영문 진단서는?', '신환도?', '두 곳이면?', '그러면 토요일은'])('AC-13904.7: 이어 묻기 모양이다(`%s`)', (said) => {
    expect(looksFollow(said)).toBe(true)
  })

  it.each(['주차 어디야', '독감 주사 얼마', '10회 묶음이랑 비교하면?', '진단서 떼려면 뭐가 필요해?'])('AC-13904.7: 이어 묻기 모양이 아니다(`%s`)', (said) => {
    expect(looksFollow(said)).toBe(false)
  })
})

// ── 2차 (specs/mediai-chat-2 design.md 2-4절): 움직임 말 걷기 · 끝말 붙여 잇기 · 끝의 값 말 떼기 ──
describe('AC-16701.6: 개수와 움직임 말만 친 이어 묻기', () => {
  const server = (text: string) => ({ text, kind: 'server' })
  const dosu = price('도수 60분 얼마')

  it('AC-16701.6: 새 움직임 말(맞으면 · 사면 · 떼면 · 뽑으면 · 끊으면)은 친 말 그대로 잇는다', () => {
    expect(followUp('4번 맞으면?', price('증식주사 얼마예요'), ADMIN)).toEqual(server('증식주사 4번 맞으면 얼마'))
    expect(followUp('2개 사면?', price('무릎 보조기 얼마'), ADMIN)).toEqual(server('무릎 보조기 2개 사면 얼마'))
    expect(followUp('3장 떼면?', price('진단서 얼마'), ADMIN)).toEqual(server('진단서 3장 떼면 얼마'))
    expect(followUp('3장 뽑으면?', price('진단서 얼마'), ADMIN)).toEqual(server('진단서 3장 뽑으면 얼마'))
    expect(followUp('10번 끊으면?', dosu, ADMIN)).toEqual(server('도수 60분 10번 끊으면 얼마'))
  })

  it('AC-16701.6: 받으면 · 하면 · 이면 · 은은 1차 그대로 `받으면 얼마`로 잇는다', () => {
    expect(followUp('3번 하면?', dosu, ADMIN)).toEqual(server('도수 60분 3번 받으면 얼마'))
    expect(followUp('5번 받으면?', dosu, ADMIN)).toEqual(server('도수 60분 5번 받으면 얼마'))
    expect(followUp('5번은?', dosu, ADMIN)).toEqual(server('도수 60분 5번 받으면 얼마'))
    expect(followUp('5번이면?', dosu, ADMIN)).toEqual(server('도수 60분 5번 받으면 얼마'))
    expect(followUp('두 곳이면?', price('초음파 얼마'), ADMIN)).toEqual(server('초음파 두 곳 받으면 얼마'))
  })

  it('AC-16701.6: 새 다섯 낱말은 따로 선 낱말일 때만 걷는다(주사면 · 검사면 · 약사면의 사면은 아니다)', () => {
    expect(followUp('콜라겐 주사면?', dosu, ADMIN)).toEqual(server('콜라겐 주사 얼마'))
    expect(followUp('초음파 검사면?', dosu, ADMIN)).toEqual(server('초음파 검사 얼마'))
    expect(followUp('영양주사면?', dosu, ADMIN)).toEqual(server('영양주사 얼마'))
    expect(followUp('약사면?', dosu, ADMIN)).toEqual(server('약사 얼마'))
    expect(followUp('증식주사면?', { kind: 'dx', word: 'TPI' }, ADMIN)).toEqual({ text: '증식주사 상병 뭐 있어야 해', kind: 'read' })
    expect(followUp('주사면?', { kind: 'dx', word: 'TPI' }, ADMIN)).toEqual({ text: '주사 상병 뭐 있어야 해', kind: 'read' })
  })

  it('AC-16701.6: 개수 없이 따로 서서 끝난 `약 사면?`은 그 낱말을 걷는다', () => {
    expect(followUp('약 사면?', dosu, ADMIN)).toEqual(server('약 얼마'))
  })

  it('AC-16701.6: 이어 묻기 모양 판정은 바뀌지 않는다', () => {
    for (const said of ['4번 맞으면?', '2개 사면?', '3번 못 받으면?', '콜라겐 주사면?', '약 사면?']) expect(looksFollow(said), said).toBe(true)
    expect(looksFollow('도수 60분 3번 못 받으면?')).toBe(false)
  })
})

describe('AC-16701.7: 다른 말이 하나 더 있는 이어 묻기는 끝말을 걷지 않고 잇는다', () => {
  const server = (text: string) => ({ text, kind: 'server' })
  const dosu = price('도수 60분 얼마')

  it('AC-16701.7: 안 · 못 · 덜이 든 글은 친 글 그대로 잇는다(뜻이 다른 글이 짧은 계산 질문처럼 보이지 않게)', () => {
    expect(followUp('3번 못 받으면?', dosu, ADMIN)).toEqual(server('도수 60분 3번 못 받으면 얼마'))
    expect(followUp('3번 안 하면?', dosu, ADMIN)).toEqual(server('도수 60분 3번 안 하면 얼마'))
    expect(followUp('3번 덜 받으면?', dosu, ADMIN)).toEqual(server('도수 60분 3번 덜 받으면 얼마'))
    expect(followUp('4번 안 맞으면?', price('증식주사 얼마예요'), ADMIN)).toEqual(server('증식주사 4번 안 맞으면 얼마'))
  })

  it('AC-16701.7: 목록 밖의 …면 낱말도 잘라 내지 않는다', () => {
    expect(followUp('3번 늦으면?', dosu, ADMIN)).toEqual(server('도수 60분 3번 늦으면 얼마'))
    expect(followUp('3번 예약하면?', dosu, ADMIN)).toEqual(server('도수 60분 3번 예약하면 얼마'))
  })

  it('AC-16701.7: 이면 · 은 · 는으로 끝난 글은 1차 그대로다', () => {
    expect(followUp('토요일 3번이면?', dosu, ADMIN)).toEqual(server('도수 60분 토요일 3번 얼마'))
    expect(followUp('10회 묶음이면?', dosu, ADMIN)).toEqual(server('도수 60분 10회 묶음 얼마'))
    expect(followUp('10회 묶음은?', dosu, ADMIN)).toEqual(server('도수 60분 10회 묶음 얼마'))
  })
})

describe('AC-16704.1 · 16704.2: 끝의 값 말 떼기 (withoutPrice)', () => {
  it('AC-16704.1: 글 끝의 값 말과 끝말을 뗀다. …면 낱말은 그대로 둔다', () => {
    expect(withoutPrice('조퇴 3번 하면 얼마예요')).toBe('조퇴 3번 하면')
    expect(withoutPrice('지각하면 얼마야?')).toBe('지각하면')
    expect(withoutPrice('연차 남으면 비용은요')).toBe('연차 남으면')
    expect(withoutPrice('조퇴 세 번 하면 가격')).toBe('조퇴 세 번 하면')
  })

  it('AC-16704.2: 값 말이 글 끝에 없거나 남는 글이 없으면 null', () => {
    expect(withoutPrice('얼마나 걸려')).toBeNull()
    expect(withoutPrice('얼마예요')).toBeNull()
    expect(withoutPrice('조퇴 3번 하면')).toBeNull()
  })
})
