import { describe, expect, it } from 'vitest'
import type { KakaoTalkLink, KakaoTemplate, SolapiTemplate } from '@/types/kakao'
import { autoMap, blanksOf, solapiHint, talkValues, talkVars, templateMark, toBody } from './talk'
import { checkTemplate, fillTemplate, templateValues } from './template'

// 통과한 솔라피 문구와 우리 문구 잇기(spec kakao-alimtalk REQ-11324 · AC-11326.2, design.md 3-8 talk.ts). 글 · 이름 · 번호는 모두 지어낸 값이다

const CONTENT = '안녕하세요 #{이름}님, ○○의원입니다.\n\n▶ 예정일: #{예약일시}\n\n#{이름}님, 문의는 031-000-0000으로 주세요.'
const LINK: KakaoTalkLink = { channelId: 'KA01PF_fake', vars: { 이름: '환자명', 예약일시: '예약일시' }, title: null, sub: null }
const TEMPLATE: KakaoTemplate = { id: 'fu', name: '진료 예정일 안내', body: '{환자명}님', solapiId: null, talk: null, builtin: true, sort: 4 }
const solapi = (over: Partial<SolapiTemplate> = {}): SolapiTemplate => ({ id: 'KA01TP_fake', channelId: 'KA01PF_fake', name: '진료 예정일 안내', state: 'wait', content: CONTENT, title: null, sub: null, ...over })
const VALUES = templateValues({ name: '김하늘', hospital: '○○의원', tel: '0310000000', day: '2026-12-15', start: null, kinds: '도수' })

describe('AC-11324.2 빈칸 찾기와 짝', () => {
  it('AC-11324.2: 빈칸 이름을 나온 차례로 한 번씩 준다. 우리 칸 모양 · 빈칸 없는 글은 세지 않는다', () => {
    expect(blanksOf(CONTENT)).toEqual(['이름', '예약일시'])
    expect(blanksOf('{환자명}님 # {이름} #이름')).toEqual([])
    expect(blanksOf('')).toEqual([])
  })

  it('AC-11324.5: 제목에만 있는 빈칸도 함께 찾는다(없는 제목은 건너뜀)', () => {
    expect(blanksOf(CONTENT, '#{예약일시} #{병원}', null)).toEqual(['이름', '예약일시', '병원'])
  })

  it('AC-11324.2: 이름이 똑같은 빈칸만 저절로 맞추고 나머지는 비워 둔다(고르세요)', () => {
    expect(autoMap(['환자명', '이름', '예약일시', '병원 전화', 'toString'])).toEqual({ 환자명: '환자명', 예약일시: '예약일시' })
    expect(autoMap([])).toEqual({})
  })
})

describe('AC-11324.6 우리 칸으로 바꾼 글', () => {
  it('AC-11324.6: 짝지은 빈칸을 모두 우리 칸으로 바꾼다 — 지금 채우기 · 검사 코드가 그대로 된다', () => {
    const body = toBody(CONTENT, LINK.vars)
    expect(body).toBe('안녕하세요 {환자명}님, ○○의원입니다.\n\n▶ 예정일: {예약일시}\n\n{환자명}님, 문의는 031-000-0000으로 주세요.')
    expect(checkTemplate({ name: '이름', body })).toBeNull()
    expect(fillTemplate(body, VALUES).filter((part) => part.filled).map((part) => part.text)).toEqual(['김하늘', '12월 15일 (화)', '김하늘'])
  })

  it('AC-11324.6: 짝이 덜 맞은 빈칸은 그대로 남아 문구 검사에 걸린다(저장되지 않는다)', () => {
    const body = toBody(CONTENT, { 이름: '환자명' })
    expect(body).toContain('#{예약일시}')
    expect(toBody('#{toString} #{이름들}', { 이름: '환자명' })).toBe('#{toString} #{이름들}')
    expect(checkTemplate({ name: '이름', body: toBody('#{생일}', {}) })).toBe('쓸 수 없는 칸이 있어요: {생일}')
  })
})

describe('AC-11324.4 문구 목록 표시', () => {
  const linked = (vars: KakaoTalkLink['vars']): KakaoTemplate => ({ ...TEMPLATE, solapiId: 'KA01TP_fake', talk: { ...LINK, vars } })

  it('AC-11324.4: 이은 문구는 카톡 가능(ok), 빈칸이 없으면 빈칸 없음(noblank)이다 — 솔라피 목록을 못 읽어도 같다', () => {
    expect(templateMark(linked(LINK.vars), [])).toBe('ok')
    expect(templateMark(linked({}), [])).toBe('noblank')
    expect(templateMark(linked(LINK.vars), [solapi()])).toBe('ok')
  })

  it('AC-11324.4: 안 이은 문구는 같은 이름의 솔라피 문구가 심사 중이면 wait, 그 밖은 none이다', () => {
    expect(templateMark(TEMPLATE, [solapi({ name: '다른 안내' }), solapi({ name: ' 진료 예정일 안내 ' })])).toBe('wait')
    expect(templateMark(TEMPLATE, [])).toBe('none')
    for (const state of ['ok', 'reject', 'off'] as const) expect(templateMark(TEMPLATE, [solapi({ state })]), state).toBe('none')
    expect(templateMark(TEMPLATE, [solapi({ name: '다른 안내' })])).toBe('none')
  })
})

describe('AC-11324.1 이름이 같은 솔라피 문구 가르기', () => {
  const visit = solapi({ id: 'A', name: '진료 예정', content: '안녕하세요 #{환자명}님, ○○의원입니다.\n\n진료 예정일을 알려 드립니다.\n\n▶ 예정일: #{예약일시}' })
  const appt = solapi({ id: 'B', name: ' 진료 예정 ', content: '안녕하세요 #{환자명} 님,\n○○의원입니다.\n\n내원 예정일을 알려 드립니다.\n\n▶ 예약 일시: #{예약일시}' })

  it('AC-11324.1: 이름이 같은 문구가 있으면 서로 다른 첫 줄을 준다. 띄어쓰기 · 줄 바꿈만 다른 인사말은 같은 줄로 본다', () => {
    const all = [visit, appt, solapi({ id: 'C', name: '다른 안내' })]
    expect(solapiHint(visit, all)).toBe('진료 예정일을 알려 드립니다.')
    expect(solapiHint(appt, all)).toBe('내원 예정일을 알려 드립니다.')
  })

  it('AC-11324.1: 이름이 하나뿐이면 빈 글이다', () => {
    expect(solapiHint(visit, [visit, solapi({ id: 'C', name: '다른 안내' })])).toBe('')
    expect(solapiHint(visit, [])).toBe('')
  })

  it('AC-11324.1: 글이 같으면 제목으로 가르고, 그것도 같으면 빈 글이다. 긴 줄은 30자에서 줄인다', () => {
    const titled = { ...visit, id: 'D', title: '내원 예정일 안내', sub: '○○의원' }
    expect(solapiHint(titled, [visit, titled])).toBe('내원 예정일 안내')
    expect(solapiHint(visit, [visit, titled])).toBe('')
    const long = { ...visit, id: 'E', content: '가'.repeat(31) }
    expect(solapiHint(long, [visit, long])).toBe(`${'가'.repeat(30)}…`)
    expect(solapiHint({ ...long, content: '나'.repeat(30) }, [visit])).toBe('나'.repeat(30))
  })

  it('AC-11324.1: 줄 바꿈 없이 이어 쓴 글도 문장으로 나눠 서로 다른 문장을 준다(인사말이 길어도 잘린 글이 같아지지 않는다)', () => {
    const flat = (id: string, day: string) => solapi({ id, name: '진료 예정', content: `안녕하세요 #{환자명}님, 이름이 아주 긴 가나다라정형외과의원입니다. ${day} 예정일을 알려 드립니다. 문의는 031-000-0000` })
    const [a, b] = [flat('A', '진료'), flat('B', '내원')]
    expect(solapiHint(a, [a, b])).toBe('진료 예정일을 알려 드립니다.')
    expect(solapiHint(b, [a, b])).toBe('내원 예정일을 알려 드립니다.')
  })

  it('AC-11324.1: 셋이 겹치면 나머지 모두와 다른 줄을 준다', () => {
    const third = { ...visit, id: 'F', content: '내원 예정일을 알려 드립니다.\n진료 예정일을 알려 드립니다.\n주차장은 뒤쪽이에요.' }
    expect(solapiHint(third, [visit, appt, third])).toBe('주차장은 뒤쪽이에요.')
  })
})

describe('AC-11326.2 도우미에 줄 빈칸 값', () => {
  it('AC-11326.2: 빈칸마다 짝지은 칸의 값이고, 환자 이름 자리는 {환자명}으로 남긴다(이름은 도우미가 채우고 가운데를 가린다)', () => {
    expect(talkVars({ talk: LINK }, VALUES)).toEqual([
      ['이름', '{환자명}'],
      ['예약일시', '12월 15일 (화)'],
    ])
    expect(talkVars({ talk: { ...LINK, vars: { 전화: '병원전화', 병원: '병원명', 항목: '진료항목' } } }, VALUES)).toEqual([
      ['전화', '031-000-0000'],
      ['병원', '○○의원'],
      ['항목', '도수'],
    ])
    expect(JSON.stringify(talkVars({ talk: LINK }, VALUES))).not.toContain('김하늘')
  })

  it('AC-11326.2: 종류 · 병원 전화를 모르면 빈 글 대신 정한 글로 채운다(카카오는 빈 빈칸을 받지 않는다). 미리 보기도 같은 값이다', () => {
    const none = templateValues({ name: null, hospital: '○○의원', tel: null, day: '2026-12-15', start: null, kinds: ' ' })
    expect(talkVars({ talk: { ...LINK, vars: { 전화: '병원전화', 항목: '진료항목' } } }, none)).toEqual([
      ['전화', '병원 전화'],
      ['항목', '진료'],
    ])
    expect(talkValues(none)).toMatchObject({ 병원전화: '병원 전화', 진료항목: '진료', 병원명: '○○의원' })
    expect(talkValues(VALUES)).toEqual(VALUES)
  })

  it('AC-11326.2: 빈칸이 없거나 안 이은 문구는 빈 목록이다', () => {
    expect(talkVars({ talk: { ...LINK, vars: {} } }, VALUES)).toEqual([])
    expect(talkVars({ talk: null }, VALUES)).toEqual([])
  })
})
