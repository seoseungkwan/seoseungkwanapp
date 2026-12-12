import { describe, expect, it } from 'vitest'
import type { IndexedSection } from '@/types/mediai'
import { citesOf, strayNumbers } from './check'

// 답 검사: 메뉴얼에 없는 숫자 막기 · 근거 문장 고르기 (spec mediai design.md 5절)

const sec = (body: string, id = 's1', title = '안내'): IndexedSection => ({ id, title, body, vec: null })
const stray = (answer: string, body: string, question = '물음') => strayNumbers(answer, question, [sec(body)])

describe('AC-13003.3 strayNumbers: 꼭지에도 질문에도 없는 숫자', () => {
  it('AC-13003.3: 꼭지에 없는 숫자를 잡아 준다', () => {
    expect(stray('진단서는 3만 원이에요.', '진단서는 2만 원이다.')).toEqual(['3만'])
    expect(stray('전화는 02-555-0199예요.', '전화는 02-555-0100이다.')).toEqual(['0199'])
    expect(stray('체온이 38.5도면 알려요.', '체온이 37.5도면 알린다.')).toEqual(['38.5'])
  })

  it('AC-13003.3: 쉼표·전각·한글 수·띄어 쓴 수를 같은 수로 본다', () => {
    for (const [answer, body] of [
      ['3,000원이에요.', '3천 원이다.'],
      ['3천 원이에요.', '3,000원이다.'],
      ['70000원이에요.', '７만 원이다.'],
      ['5 만 원이에요.', '50,000원이다.'],
      ['1만 5천 원이에요.', '15,000원이다.'],
      ['12,500원이에요.', '1만2500원이다.'],
      ['10,000원이에요.', '만 원이다.'],
      ['3,000원이에요.', '삼천 원이다.'],
      ['150만 원이에요.', '1,500,000원이다.'],
    ])
      expect(stray(answer, body)).toEqual([])
    expect(stray('1만 5천 원이에요.', '1만 원이고 따로 5천 원이다.')).toEqual(['1만 5천'])
  })

  it('AC-13003.3: 우리말 수와 시각도 같은 수로 본다', () => {
    expect(stray('2명까지 쉬어요.', '두 명 이상 쉴 수 없다.')).toEqual([])
    expect(stray('세 번이면 안 돼요.', '3번이면 받지 않는다.')).toEqual([])
    expect(stray('2일 동안 쉬어요.', '이틀 동안 쉰다.')).toEqual([])
    expect(stray('오후 6시 30분까지예요.', '18:30까지 받는다.')).toEqual([])
    expect(stray('6시 30분까지예요.', '오후 6시 반까지 받는다.')).toEqual([])
    expect(stray('네 번이면 안 돼요.', '3번이면 받지 않는다.')).toEqual(['네 번'])
  })

  it('AC-13003.3: 질문에 있는 숫자와 줄 앞 차례 번호는 괜찮다', () => {
    expect(strayNumbers('7만 원은 실장 확인이 필요해요.', '7만원 환불해도 돼요?', [sec('5만 원이 넘으면 실장 확인을 받는다.')])).toEqual([])
    expect(stray('1. 문을 잠가요.\n2. 불을 꺼요.', '문을 잠근다. 불을 끈다.')).toEqual([])
    expect(stray('한 번 더 확인해요.', '다시 확인한다.')).toEqual([])
    expect(stray('만 65세부터예요.', '만 65세 이상이다.')).toEqual([])
  })

  it('AC-13003.3: 제목에 있는 숫자도 원문으로 본다', () => {
    expect(strayNumbers('3층이에요.', '물음', [sec('엘리베이터를 탄다.', 's1', '3층 검사실')])).toEqual([])
  })
})

describe('AC-13003.4 citesOf: 근거 꼭지와 문장', () => {
  const desk = sec('신분증이 없으면 모바일 건강보험증으로 확인한다. 둘 다 없으면 일반 수가로 수납하고, 14일 안에 신분증을 가져오면 차액을 돌려준다. 의자를 닦는다.', 'id-card', '신분증을 안 가져온 경우')
  const park = sec('건물 지하 2층에 댄다. 진료받은 환자는 2시간 무료다.', 'park', '주차')

  it('AC-13003.4: 답과 가장 겹치는 꼭지와 그 안의 문장을 그대로 준다', () => {
    const got = citesOf('모바일 건강보험증으로 확인하고, 없으면 일반 수가로 받은 뒤 14일 안에 가져오면 차액을 돌려줘요.', [park, desk])
    expect(got).toHaveLength(1)
    expect(got[0].id).toBe('id-card')
    expect(got[0].quotes.length).toBeGreaterThan(0)
    for (const q of got[0].quotes) expect(desk.body).toContain(q)
    expect(got[0].quotes.join(' ')).toContain('14일')
    expect(got[0].quotes).not.toContain('의자를 닦는다.')
  })

  it('AC-13003.4: 답이 여러 문장이면 문장마다 맞는 원문을 빠뜨리지 않는다', () => {
    const body = '도수치료를 당일에 취소하면 처음 한 번은 받지 않는다. 두 번째부터는 치료비의 절반을 받는다. 연락 없이 안 온 환자는 치료비를 모두 받는다.'
    const got = citesOf('처음 한 번은 받지 않아요. 두 번째부터는 치료비의 절반을 받아요.', [sec(body)])
    expect(got[0].quotes).toEqual(['도수치료를 당일에 취소하면 처음 한 번은 받지 않는다.', '두 번째부터는 치료비의 절반을 받는다.'])
  })

  it('AC-13003.4: 답이 두 꼭지에서 왔으면 둘을 준다', () => {
    const got = citesOf('모바일 건강보험증으로 확인해요. 주차는 건물 지하 2층이고 진료받은 환자는 2시간 무료예요.', [desk, park])
    expect(got.map((c) => c.id).sort()).toEqual(['id-card', 'park'])
  })

  it('AC-13003.4: 겹침이 없어도 맨 앞 꼭지는 준다(칠할 문장 없이), 꼭지가 없으면 빈 목록이다', () => {
    expect(citesOf('zzz', [park, desk])).toEqual([{ id: 'park', quotes: [] }])
    expect(citesOf('아무 답', [])).toEqual([])
  })
})
