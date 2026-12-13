import { describe, expect, it } from 'vitest'
import type { IndexedSection, Section } from '@/types/mediai'
import { FEED_LIMIT, findByWords, pick, wordRank } from './rank'
import { packVec, unpackVec } from './vec'

// 찾기: 뜻(bge-m3) + 글자 겹침 (spec mediai design.md 5절). 메뉴얼은 모두 지어낸 글이다

const BOOK: [string, string, string][] = [
  ['s1', '신분증을 안 가져온 경우', '신분증이 없으면 모바일 건강보험증으로 확인한다. 둘 다 없으면 일반 수가로 수납한다.'],
  ['s2', '예약 취소와 변경', '예약 취소는 하루 전 오후 6시까지 받는다. 당일 취소가 3번이면 현장 접수만 한다.'],
  ['s3', '충격파 치료 안내', '충격파는 10분쯤 걸린다. 치료 전에 임신 여부와 심장박동기를 묻는다.'],
  ['s4', '주차', '건물 지하 2층에 댄다. 진료받은 환자는 2시간 무료다.'],
  ['s5', '환불', '카드로 냈으면 같은 카드로 취소한다. 현금은 실장 확인을 받는다.'],
  ['s6', '직원 연차 신청', '연차는 2주 전까지 실장에게 신청한다.'],
]
const sections: Section[] = BOOK.map(([id, title, body]) => ({ id, docId: 'd', docName: '데스크 메뉴얼', title, body }))
const axis = (...on: number[]) => unpackVec(packVec(Array.from({ length: 8 }, (_, i) => (on.includes(i) ? 1 : 0))))
const indexed = (vecs: Record<string, Int8Array | null> = {}): IndexedSection[] =>
  BOOK.map(([id, title, body]) => ({ id, title, body, vec: vecs[id] ?? null }))

describe('AC-13003.1 wordRank: 글자 겹침 차례', () => {
  it('AC-13003.1: 맞는 꼭지가 맨 앞이고 점수는 0과 1 사이에서 작아진다', () => {
    const got = wordRank('당일취소 세번 하면 예약 되나요', sections)
    expect(got[0].id).toBe('s2')
    for (const [i, r] of got.entries()) {
      expect(r.score).toBeGreaterThan(0)
      expect(r.score).toBeLessThanOrEqual(1)
      if (i > 0) expect(r.score).toBeLessThanOrEqual(got[i - 1].score)
    }
  })

  it('AC-13003.1: 제목에 있는 말이 본문에만 있는 말보다 앞선다', () => {
    const two = [
      { id: 'body', title: '마감 순서', body: '주차 장부를 정리한다.' },
      { id: 'title', title: '주차 장부', body: '마감 때 정리한다.' },
    ]
    expect(wordRank('주차', two)[0].id).toBe('title')
  })

  it('AC-13003.1: 겹치는 글자가 없거나 물음말뿐이면 빈 목록이다', () => {
    expect(wordRank('뮤지컬 좌석', sections)).toEqual([])
    expect(wordRank('어떻게 해요?', sections)).toEqual([])
    expect(wordRank('', sections)).toEqual([])
    expect(wordRank('주차', [])).toEqual([])
  })
})

describe('AC-13003.5 findByWords: AI가 꺼졌을 때 원문 찾기', () => {
  it('AC-13003.5: 맞는 꼭지를 차례로 3개까지 준다(꼭지 그대로)', () => {
    const got = findByWords('신분증 안 가져온 환자', sections)
    expect(got[0]).toBe(sections[0])
    expect(got.length).toBeLessThanOrEqual(3)
    expect(findByWords('주차 몇시간 무료예요', sections)[0].id).toBe('s4')
  })

  it('AC-13003.5: 겹침이 적으면 없음이다', () => {
    expect(findByWords('엠알아이 촬영 비용', sections)).toEqual([])
    expect(findByWords('원장님 생신 선물은 무엇으로 준비해요', sections)).toEqual([])
  })
})

describe('AC-13003.1 pick: AI에게 줄 꼭지 고르기', () => {
  it('AC-13003.1: 글자가 하나도 안 겹쳐도 뜻이 가까우면 고른다', () => {
    const got = pick('차 어디에 대요', axis(3), indexed({ s1: axis(0), s2: axis(1), s3: axis(2), s4: axis(3), s5: axis(4), s6: axis(5) }))
    expect(got[0].id).toBe('s4')
  })

  it('AC-13003.1: 뜻도 글자도 멀면 빈 목록이다', () => {
    const far = indexed({ s1: axis(0), s2: axis(1), s3: axis(2), s4: axis(3), s5: axis(4), s6: axis(5) })
    expect(pick('뮤지컬 좌석', axis(7), far)).toEqual([])
    expect(pick('뮤지컬 좌석', null, far)).toEqual([])
    expect(pick('주차', axis(3), [])).toEqual([])
  })

  it('AC-13003.1: 찾기 값을 아직 못 만든 꼭지와, 물은 글의 값이 없을 때는 글자로 찾는다', () => {
    expect(pick('충격파 치료 전에 뭐 물어봐요', axis(7), indexed({ s1: axis(0) }))[0].id).toBe('s3')
    expect(pick('충격파 치료 전에 뭐 물어봐요', null, indexed())[0].id).toBe('s3')
  })

  it('AC-13003.1: 4꼭지까지, 글은 모두 합쳐 1,000자 안이다', () => {
    const many = Array.from({ length: 9 }, (_, i) => ({ id: `m${i}`, title: `충격파 안내 ${i}`, body: '충격파 치료 안내 글이다.', vec: axis(1) }))
    expect(pick('충격파 치료 안내', axis(1), many)).toHaveLength(4)
    const long = many.map((s) => ({ ...s, body: '충격파 치료 안내 글이다. '.repeat(30) }))
    const got = pick('충격파 치료 안내', axis(1), long)
    const size = got.reduce((sum, s) => sum + s.title.length + s.body.length, 0)
    expect(got.length).toBeGreaterThanOrEqual(1)
    expect(size).toBeLessThanOrEqual(FEED_LIMIT)
    expect(FEED_LIMIT).toBe(1000)
  })

  // 첫 축과 이만큼 가까운 벡터
  const close = (cos: number) => unpackVec(packVec([cos, Math.sqrt(1 - cos * cos), 0, 0, 0, 0, 0, 0]))
  const bone: IndexedSection = { id: 'bone', title: '골밀도 검사', body: '골밀도 검사는 15분쯤 걸린다. 굶지 않아도 된다.', vec: close(1) }
  const price: IndexedSection = {
    id: 'price',
    title: '가격표',
    body: '항목: 목발 한 쌍, 가격: 2만 원\n항목: 골밀도 검사, 가격: 4만 5천 원\n항목: 팔걸이, 가격: 8천 원',
    vec: close(0.5),
  }
  const others = indexed().map((s) => ({ ...s, vec: axis(7) }))

  it('AC-13003.1: 맨 앞만큼 가깝지 않아도 물은 말이 그대로 있는 줄은 그 줄만 원문 그대로 준다', () => {
    const got = pick('골밀도 검사 얼마나 걸리고 얼마예요', axis(0), [...others, price, bone])
    expect(got.map((s) => s.id)).toEqual(['bone', 'price'])
    expect(got[0]).toBe(bone)
    expect(got[1]).toEqual({ ...price, body: '항목: 골밀도 검사, 가격: 4만 5천 원' })
  })

  it('AC-13003.1: 맨 앞과 비슷하게 가까운 꼭지는 통째로 주고, 멀고 겹치는 줄도 없는 꼭지는 주지 않는다', () => {
    const near: IndexedSection = { id: 'near', title: '골밀도 검사 준비', body: '골밀도 검사 전에는 단추가 있는 옷을 갈아입는다. 주머니를 비운다.', vec: close(0.95) }
    const far: IndexedSection = { id: 'far', title: '유니폼', body: '유니폼은 두 벌을 준다.', vec: close(0.6) }
    const got = pick('골밀도 검사 얼마나 걸려요', axis(0), [...others, far, near, bone])
    expect(got).toEqual([bone, near])
  })

  it('AC-13003.1: 첫 꼭지는 1,000자를 넘어도 통째로 준다', () => {
    const body = '충격파 치료 안내 글이다. '.repeat(80).slice(0, 1000)
    const got = pick('충격파 치료 안내', null, [
      { id: 'big', title: '충격파 치료 안내', body, vec: null },
      { id: 'small', title: '충격파', body: '짧다.', vec: null },
    ])
    expect(got.map((s) => s.id)).toEqual(['big'])
    expect(got[0].body).toBe(body)
  })

  it('AC-13003.1: 뜻이 또렷하게 가까운 꼭지가 없으면(바꿔 말한 질문) 뜻이 가까운 차례로 더 준다', () => {
    const at = (id: string, cos: number): IndexedSection => ({ id, title: `${id} 안내`, body: `${id} 글이다.`, vec: close(cos) })
    const asked = '페이스메이커 넣었는데 해도 되나요'
    const book = [at('a', 0.31), at('b', 0.43), at('c', 0.36), at('d', 0.2), at('e', 0.4), at('f', 0.34)]
    expect(pick(asked, axis(0), book).map((s) => s.id)).toEqual(['b', 'e', 'c', 'f'])
    expect(pick(asked, axis(0), [at('d', 0.2)])).toEqual([])
    expect(pick(asked, axis(0), [at('z', 0.8), ...book]).map((s) => s.id)).toEqual(['z'])
  })

  it('AC-13003.1: 더 줄 때도 1,000자를 넘기지 않는다', () => {
    const at = (id: string, cos: number, size: number): IndexedSection => ({ id, title: id, body: '가'.repeat(size), vec: close(cos) })
    expect(pick('페이스메이커', axis(0), [at('a', 0.5, 600), at('b', 0.45, 500), at('c', 0.4, 300)]).map((s) => s.id)).toEqual(['a', 'c'])
  })
})
