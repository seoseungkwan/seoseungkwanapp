import { describe, expect, it } from 'vitest'
import type { OwnItem } from '@/types/auditOwn'
import { caseProblem, cleanOwn, EMPTY_OWN, itemProblem, keepId, MAX_CASES, MAX_ITEMS, NEW_CASE, NEW_ITEM, OWN_KINDS, OWN_PREFIX, ownSentence, splitWords } from './own'

// 처방 이름은 수가표의 이름이고 나머지 글은 지어낸 것이다
const MM131 = { code: 'MM131', name: '근막동통유발점 주사자극치료' }
const LA355 = { code: 'LA355', name: '척추후근신경절 차단' }
const DRUG = { code: '621400091', name: '가상조영 30' }
const item = (more: Partial<OwnItem>): OwnItem => ({ ...NEW_ITEM, id: 'own-a1', codes: [MM131], name: '이름', ...more })

describe('찾는 것을 한 문장으로', () => {
  it('AC-15601.1: 조건 여섯 가지가 시안의 차례와 글로 있다', () => {
    expect(OWN_KINDS.map(({ name }) => name)).toEqual([
      '이 처방을 청구한 날 모두',
      '두 처방을 같은 날 함께 청구',
      '이 처방은 있는데 다른 처방이 없음',
      '이 처방은 있는데 상병이 없음',
      '이 처방은 있는데 차트에 말이 없음',
      '한 사람에게 한 달에 몇 번 넘음',
    ])
  })

  it('AC-15601.1: 조건마다 무엇을 찾는지 받침에 맞춰 적는다', () => {
    const text = (more: Partial<OwnItem>) => ownSentence(item(more))
    expect(text({ kind: 'code' })).toBe('근막동통유발점 주사자극치료(MM131)를 청구한 날')
    expect(text({ kind: 'pair', codes: [LA355], more: [MM131] })).toBe('척추후근신경절 차단(LA355)과 근막동통유발점 주사자극치료(MM131)를 같은 날 함께 청구한 날')
    expect(text({ kind: 'without', codes: [LA355], more: [{ code: 'HA1', name: '조영제' }] })).toBe('척추후근신경절 차단(LA355)을 청구했는데 같은 날 조영제(HA1)가 없는 날')
    expect(text({ kind: 'dx', dx: [{ code: 'M791', name: '근통' }] })).toBe('근막동통유발점 주사자극치료(MM131)를 청구했는데 근통(M791) 상병이 없는 날')
    expect(text({ kind: 'word', words: ['스트레치', '스트레칭'] })).toBe("근막동통유발점 주사자극치료(MM131)를 청구했는데 차트에 '스트레치'나 '스트레칭'이 없는 날")
    expect(text({ kind: 'many', codes: [{ code: 'MM102', name: '복합운동치료' }], max: 10 })).toBe('한 사람에게 한 달에 복합운동치료(MM102)를 10번 넘게 청구한 것')
  })

  it('AC-15601.1: 여러 개이거나 한글로 끝나지 않으면 조사를 어림하지 않는다', () => {
    const text = (more: Partial<OwnItem>) => ownSentence(item(more))
    expect(text({ kind: 'code', codes: [MM131, { code: 'MM132', name: '' }] })).toBe('근막동통유발점 주사자극치료(MM131) · MM132 중 하나를 청구한 날')
    expect(text({ kind: 'code', codes: [DRUG] })).toBe('가상조영 30(621400091) 처방을 청구한 날')
    expect(text({ kind: 'pair', codes: [DRUG], more: [MM131, LA355] })).toBe('가상조영 30(621400091) 처방과 근막동통유발점 주사자극치료(MM131) · 척추후근신경절 차단(LA355) 중 하나를 같은 날 함께 청구한 날')
    expect(text({ kind: 'without', more: [DRUG, LA355] })).toBe('근막동통유발점 주사자극치료(MM131)를 청구했는데 같은 날 가상조영 30(621400091) · 척추후근신경절 차단(LA355) 중 하나도 없는 날')
    expect(text({ kind: 'dx', dx: [{ code: 'M17', name: '' }, { code: 'M16', name: '' }] })).toBe('근막동통유발점 주사자극치료(MM131)를 청구했는데 M17 · M16 상병이 하나도 없는 날')
    expect(text({ kind: 'word', words: ['C-arm', '투시'] })).toBe("근막동통유발점 주사자극치료(MM131)를 청구했는데 차트에 'C-arm' · '투시' 글이 없는 날")
    expect(text({ kind: 'word', words: ['투시'] })).toBe("근막동통유발점 주사자극치료(MM131)를 청구했는데 차트에 '투시'가 없는 날")
  })
})

describe('덜 적은 것 알리기', () => {
  it('AC-15601.3: 처방 · 조건 칸이 비었으면 무엇이 모자란지 알린다', () => {
    expect(itemProblem(item({ codes: [] }))).toBe('처방을 하나 이상 넣어 주세요.')
    expect(itemProblem(item({ kind: 'pair' }))).toBe('함께 청구한 처방을 하나 이상 넣어 주세요.')
    expect(itemProblem(item({ kind: 'without' }))).toBe('없는 처방을 하나 이상 넣어 주세요.')
    expect(itemProblem(item({ kind: 'without', more: [MM131] }))).toBe('두 칸에 같은 처방이 있어요. 하나를 빼 주세요.')
    expect(itemProblem(item({ kind: 'dx' }))).toBe('없는 상병을 하나 이상 넣어 주세요.')
    expect(itemProblem(item({ kind: 'word' }))).toBe('차트에서 찾을 말을 적어 주세요.')
    expect(itemProblem(item({ kind: 'many', max: 0 }))).toBe('한 달에 몇 번인지 1부터 30 사이 숫자로 적어 주세요.')
    expect(itemProblem(item({ kind: 'many', max: 10 }))).toBeNull()
    expect(itemProblem(item({ kind: 'code' }))).toBeNull()
  })

  it('AC-15605.1: 사례는 제목과 무슨 일을 꼭 적는다', () => {
    expect(caseProblem({ ...NEW_CASE, text: '글' })).toBe('제목을 적어 주세요.')
    expect(caseProblem({ ...NEW_CASE, title: '제목', text: ' ' })).toBe('무슨 일이었는지 적어 주세요.')
    expect(caseProblem({ ...NEW_CASE, title: '제목', text: '글' })).toBeNull()
  })

  it('AC-15606.2: 전화 · 주민번호 · 메일 모양이 든 글은 막는다', () => {
    const bad = '전화번호 · 주민번호 · 메일은 적을 수 없어요. 빼면 저장돼요.'
    for (const more of [{ name: '010-1234-5678' }, { memo: 'a@b.co.kr' }, { kind: 'word' as const, words: ['900101-1234567'] }]) expect(itemProblem(item(more))).toBe(bad)
    expect(caseProblem({ ...NEW_CASE, title: '제목', text: '010-1234-5678로 들음' })).toBe(bad)
    expect(caseProblem({ ...NEW_CASE, title: '제목', text: '글', where: 'a@b.co.kr' })).toBe(bad)
  })

  it('AC-15606.2: 처방 칸에 넣은 전화 · 주민번호 모양도 막고 저장하지 않는다. 보험코드와 약 표준코드는 그대로 둔다', () => {
    const of = (code: string) => [{ code, name: '' }]
    for (const code of ['010-1234-5678', '01012345678', '900101-1234567']) {
      expect(itemProblem(item({ codes: of(code) }))).toBe('전화번호 · 주민번호 · 메일은 적을 수 없어요. 빼면 저장돼요.')
      expect(itemProblem(item({ kind: 'pair', more: of(code) }))).toBe('전화번호 · 주민번호 · 메일은 적을 수 없어요. 빼면 저장돼요.')
      expect(cleanOwn({ items: [item({ codes: [MM131, ...of(code)] })] }).items[0].codes).toEqual([MM131])
    }
    for (const code of ['MM131', 'MM131010', '621400091', '8806451029588', '8801011234567']) expect(cleanOwn({ items: [item({ codes: of(code) })] }).items[0].codes).toEqual(of(code))
  })

  it('AC-15602.1: 찾을 말은 쉼표로 나누고 앞뒤 빈칸과 겹친 말을 지운다', () => {
    expect(splitWords(' 스트레치, 스트레칭 ,,스트레치, C arm ')).toEqual(['스트레치', '스트레칭', 'C arm'])
  })
})

describe('번호', () => {
  it('AC-15601.4: 이름 · 메모만 바꾸면 번호가 그대로고 조건을 바꾸면 새 번호다', () => {
    const was = item({ kind: 'word', words: ['스트레치'] })
    expect(keepId(was, { ...was, name: '새 이름', memo: '새 메모', codes: [{ ...MM131, name: '다른 이름' }] }).id).toBe('own-a1')
    for (const more of [{ words: ['스트레칭'] }, { codes: [LA355] }, { kind: 'code' as const, words: [] }]) {
      const next = keepId(was, { ...was, ...more })
      expect(next.id).not.toBe('own-a1')
      expect(next.id).toMatch(/^own-[0-9a-z]{6,20}$/)
    }
    expect(keepId(null, was).id).not.toBe('own-a1')
    expect(OWN_PREFIX).toBe('own-')
  })
})

describe('저장할 것만 남기기', () => {
  const word = item({ kind: 'word', words: ['스트레치'], memo: '메모' })
  it('AC-15606.2: 아는 칸만 남기고 환자 줄 · 건수 같은 다른 값은 버린다', () => {
    const dirty = { items: [{ ...word, rows: [{ chart: '900001', name: '가상환자' }], total: 3, codes: [{ ...MM131, chart: '900001' }] }], cases: [{ ...NEW_CASE, id: 'case-a1', title: '제목', text: '글', extra: 1 }], marks: ['x'] }
    expect(cleanOwn(dirty)).toEqual({ items: [word], cases: [{ ...NEW_CASE, id: 'case-a1', title: '제목', text: '글' }] })
  })

  it('AC-15606.2: 개인정보 모양 글은 비우고 길이를 자른다', () => {
    const [kept] = cleanOwn({ items: [{ ...word, name: '가'.repeat(80), memo: '010-1234-5678', words: ['스트레치', 'a@b.co.kr', '나'.repeat(40)] }] }).items
    expect(kept).toMatchObject({ name: '가'.repeat(60), memo: '', words: ['스트레치', '나'.repeat(30)] })
  })

  it('AC-15606.2: 모양이 틀린 항목 · 사례는 버리고, 조건이 쓰지 않는 칸은 비운다', () => {
    const value = { items: [word, { ...word, id: 'own-a1' }, { ...word, id: 'IJ-08' }, { ...word, id: 'own-b|1' }, { ...word, id: 'own-c1', kind: 'other' }, { ...word, id: 'own-d1', codes: [{ code: '나쁜 코드 |', name: '' }] }, { ...word, id: 'own-e1', more: [MM131], dx: [{ code: 'M17', name: '' }], max: 3 }, 1], cases: [{ ...NEW_CASE, id: 'case-a1', title: '', text: '글' }, { ...NEW_CASE, id: 'case-b1', group: 'x', title: '제목', text: '글' }] }
    const { items, cases } = cleanOwn(value)
    expect(items).toEqual([word, { ...word, id: 'own-e1' }])
    expect(cases).toEqual([])
    for (const bad of [null, [], 'x', { items: {}, cases: 1 }]) expect(cleanOwn(bad)).toEqual(EMPTY_OWN)
  })

  it('AC-15601.5 · AC-15605.2: 항목은 30개, 사례는 50개까지만 남는다', () => {
    const items = Array.from({ length: 40 }, (_, i) => ({ ...word, id: `own-n${i}` }))
    const cases = Array.from({ length: 60 }, (_, i) => ({ ...NEW_CASE, id: `case-n${i}`, title: '제목', text: '글' }))
    const kept = cleanOwn({ items, cases })
    expect([kept.items.length, kept.cases.length]).toEqual([MAX_ITEMS, MAX_CASES])
    expect([MAX_ITEMS, MAX_CASES]).toEqual([30, 50])
  })
})
