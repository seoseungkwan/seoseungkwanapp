import { describe, expect, it } from 'vitest'
import type { IndexedSection } from '@/types/mediai'
import { citesOf, flippedNot, missedLines, mixedRows, strayNumbers } from './check'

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

  it('AC-13003.4: 표에서 온 답은 되풀이되는 머리글 때문에 다른 꼭지로 밀리지 않는다', () => {
    const table = sec('경조사: 본인 결혼, 휴가: 5일, 축하금: 30만 원\n경조사: 조부모 돌아가심, 휴가: 2일, 위로금: 10만 원\n경조사: 부모 환갑, 휴가: 1일, 축하금: 10만 원', 'table', '경조사 휴가')
    const leave = sec('들어온 지 1년이 안 된 직원은 하루가 생긴다. 1년이 지나면 15일이 생기고 해마다 하루씩 는다. 이어서 쉬려면 허락을 받는다.', 'leave', '연차')
    const got = citesOf('할아버지가 돌아가시면 휴가가 2일 생기고 위로금을 받아요.', [leave, table])
    expect(got[0]).toEqual({ id: 'table', quotes: ['경조사: 조부모 돌아가심, 휴가: 2일, 위로금: 10만 원'] })
  })

  it('AC-13003.4: 겹침이 없어도 맨 앞 꼭지는 준다(칠할 문장 없이), 꼭지가 없으면 빈 목록이다', () => {
    expect(citesOf('zzz', [park, desk])).toEqual([{ id: 'park', quotes: [] }])
    expect(citesOf('아무 답', [])).toEqual([])
  })
})

describe('AC-13003.3 mixedRows: 표의 다른 줄을 한 이야기로 섞은 답', () => {
  const leave = sec(
    '경조사: 본인 결혼, 휴가: 5일, 축하금: 30만 원\n경조사: 자녀 결혼, 휴가: 1일, 축하금: 20만 원\n경조사: 조부모 돌아가심, 휴가: 2일, 위로금: 10만 원\n경조사: 부모 환갑, 휴가: 1일, 축하금: 10만 원\n증명서를 실장에게 낸다.',
    'leave',
    '경조사 휴가',
  )
  const price = sec('항목: 손목 보조기, 가격: 2만 5천 원\n항목: 발목 보조기, 가격: 3만 원\n항목: 목발, 가격: 2만 원', 'price', '가격표')

  it('AC-13003.3: 다른 줄의 숫자나 다른 줄에만 있는 머리글을 섞으면 잡는다', () => {
    const asked = '할아버지 돌아가셨는데 며칠 쉬어요'
    expect(mixedRows('2일 쉬어요. 30만 원의 위로금을 받아요.', asked, [leave])).toBe(true)
    expect(mixedRows('휴가는 2일이에요. 축하금은 10만 원이에요.', asked, [leave])).toBe(true)
    expect(mixedRows('휴가는 5일이고 축하금은 20만 원이에요.', '저 결혼해요', [leave])).toBe(true)
  })

  it('AC-13003.3: 한 줄에서 왔거나, 이름을 부른 줄들에서 왔으면 괜찮다', () => {
    expect(mixedRows('휴가는 2일이고 위로금은 10만 원이에요.', '할아버지 돌아가셨는데 며칠 쉬어요', [leave])).toBe(false)
    expect(mixedRows('본인 결혼은 5일, 자녀 결혼은 1일이에요.', '결혼하면 며칠 쉬어요', [leave])).toBe(false)
    expect(mixedRows('손목은 2만 5천 원이고 발목은 3만 원이에요.', '손목 보조기랑 발목 보조기 얼마예요', [price])).toBe(false)
  })

  it('AC-13003.3: 표가 아닌 글이나 질문에서 온 숫자는 보지 않는다', () => {
    const text = sec('골밀도 검사는 15분쯤 걸린다.', 'bone', '골밀도 검사')
    expect(mixedRows('15분쯤 걸리고 손목 보조기는 2만 5천 원이에요.', '손목 보조기 얼마예요', [text, price])).toBe(false)
    expect(mixedRows('두 시간은 무료예요.', '주차 얼마예요', [sec('2시간은 무료다. 넘으면 10분에 500원이다.')])).toBe(false)
  })
})

describe('AC-13003.3 flippedNot: 하지 말라는 일을 하라고 뒤집은 답', () => {
  const angry = sec('물건을 던지면 환자를 막아서지 말고 다른 환자를 먼저 옮긴 뒤 112에 전화한다. 녹음하겠다고 하면 막지 않는다.', 'angry', '항의')
  const chair = sec('병원 안에서만 쓰고 밖으로 빌려주지 않는다.', 'chair', '휠체어')

  it('AC-13003.3: 원문에 하지 말라고만 적힌 말을 하라고 쓰면 잡는다', () => {
    expect(flippedNot('환자를 막아서 다른 환자를 먼저 옮기고 112에 전화해요.', [angry])).toBe(true)
    expect(flippedNot('네, 밖으로 빌려줘요.', [chair])).toBe(true)
  })

  it('AC-13003.3: 하지 말라는 뜻을 지켰거나, 원문의 다른 줄이 그 일을 하라고 하면 괜찮다', () => {
    expect(flippedNot('환자를 막아서지 말고 다른 환자를 먼저 옮겨요.', [angry])).toBe(false)
    expect(flippedNot('환자를 막아서는 안 되고 다른 환자를 먼저 옮겨요.', [angry])).toBe(false)
    expect(flippedNot('아니요, 밖으로 빌려주지 않아요.', [chair])).toBe(false)
    expect(flippedNot('네, 우산은 빌려줘요.', [chair, sec('비 오는 날에는 우산을 빌려준다.')])).toBe(false)
    expect(flippedNot('원장님이 본 뒤에 보내요.', [sec('그냥 보내지 않고 원장님이 본 뒤에 보낸다.')])).toBe(false)
  })
})

describe('AC-13003.3 missedLines: 답이 빠뜨린 원문 문장', () => {
  const id = sec('신분증이 없으면 모바일 신분증으로 확인한다. 둘 다 없으면 일반 수가로 수납한다. 14일 안에 신분증을 가져오면 차액을 돌려준다. 의자를 닦는다.', 'id', '신분증이 없을 때')
  const wave = sec('충격파는 일주일에 한 번 하고 적어도 5일은 띄운다. 처음에는 5회를 한 묶음으로 한다.', 'wave', '충격파 간격')

  it('AC-13003.3: 답이 기댄 문장에 있는 횟수·기간을 답이 빠뜨렸으면 그 문장을 그대로 준다', () => {
    expect(missedLines('충격파는 적어도 5일은 띄워요. 처음에는 5회를 한 묶음으로 해요.', '충격파 며칠마다 맞아요', [wave], [wave])).toEqual(['충격파는 일주일에 한 번 하고 적어도 5일은 띄운다.'])
    expect(missedLines('적어도 5일을 띄우고, 처음에는 5회를 한 묶음으로 해요.', '충격파 며칠마다 맞아요', [wave], [wave])).toEqual(['충격파는 일주일에 한 번 하고 적어도 5일은 띄운다.'])
    expect(missedLines('충격파는 일주일에 한 번 하고 적어도 5일은 띄워요. 처음에는 5회를 한 묶음으로 해요.', '충격파 며칠마다 맞아요', [wave], [wave])).toEqual([])
  })

  it('AC-13003.3: 답이 기댄 문장 바로 옆에서 이어지는 조건·기한을 빠뜨렸으면 준다', () => {
    const question = '신분증 없이 온 환자 어떻게 해요'
    expect(missedLines('모바일 신분증으로 확인해요. 둘 다 없으면 일반 수가로 수납해요.', question, [id], [id])).toEqual(['14일 안에 신분증을 가져오면 차액을 돌려준다.'])
    expect(missedLines('모바일 신분증으로 확인해요. 둘 다 없으면 일반 수가로 수납해요. 14일 안에 신분증을 가져오면 차액을 돌려줘요.', question, [id], [id])).toEqual([])
  })

  it('AC-13003.3: 바로 뒤 문장에 며칠 안이라는 기한이 있으면 질문과 겹치지 않아도 준다', () => {
    const lend = sec('비 오는 날에는 우산을 빌려준다. 이름을 적고 일주일 안에 돌려 달라고 말한다. 10분 안에 닦는다.', 'lend', '우산')
    expect(missedLines('네, 비 오는 날에는 우산을 빌려줘요.', '우산 빌려드려도 돼요', [lend], [lend])).toEqual(['이름을 적고 일주일 안에 돌려 달라고 말한다.'])
  })

  it('AC-13003.3: 질문과 거의 겹치지 않는 옆 문장은 덧붙이지 않는다', () => {
    const found = sec('지갑은 상자에 넣지 않고 실장에게 준다. 찾으러 오면 물건 모양을 먼저 물어본다.', 'lost', '분실물')
    const all = [found, id, wave, ...['먼저 본다.', '먼저 묻는다.', '먼저 적는다.', '먼저 켠다.'].map((body, i) => sec(body, `s${i}`))]
    expect(missedLines('지갑은 상자에 넣지 않고 실장에게 줘요.', '지갑을 주웠는데 먼저 상자에 넣어요?', [found], all)).toEqual([])
  })

  it('AC-13003.3: 한 치료에만 맞는 문장을 그 말 없이 썼으면 그 문장을 그대로 준다', () => {
    const late = sec('15분을 넘겨 온 환자는 온 차례대로 본다. 도수치료는 20분 넘게 늦으면 하지 않고 다시 예약한다.', 'late', '예약 시간에 늦은 환자')
    const question = '30분 늦게 온 환자 먼저 봐드려요'
    expect(missedLines('20분 넘게 늦으면 하지 않고 다시 예약해요.', question, [late], [late])).toContain('도수치료는 20분 넘게 늦으면 하지 않고 다시 예약한다.')
    expect(missedLines('도수치료는 20분 넘게 늦으면 하지 않고 다시 예약해요.', question, [late], [late])).toEqual([])
  })

  it('AC-13003.3: 표이거나 기댄 문장이 없으면 아무것도 주지 않는다', () => {
    expect(missedLines('손목은 2만 원이에요.', '손목 보조기 얼마예요', [sec('항목: 손목 보조기, 가격: 2만 원\n항목: 목발, 가격: 3만 원')], [])).toEqual([])
    expect(missedLines('zzz', '물음', [id], [id])).toEqual([])
    expect(missedLines('아무 답', '물음', [], [])).toEqual([])
  })
})
