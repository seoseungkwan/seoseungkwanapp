// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'
import { phonesOf, type KakaoPhones } from '@/lib/kakao/view'
import type { KakaoMsg } from '@/types/kakao'
import { LogRows } from './LogRows'

// 보낸 기록 표(spec kakao-alimtalk AC-11304.1 · AC-11304.3 · AC-11304.4, 시안 ?s=log, TASK-11). 이름 · 차트번호 · 번호는 모두 지어낸 것이다

const msg = (over: Partial<KakaoMsg>): KakaoMsg => ({
  id: 'm1',
  person: 'c:2541',
  chart: '2541',
  name: '윤채원',
  day: '2026-12-15',
  stage: 'ok',
  start: 600,
  kinds: '도수',
  template: 'ok',
  dueAt: '2026-12-14T05:05:00+00:00',
  state: 'rec',
  why: null,
  type: null,
  code: null,
  doneAt: '2026-12-14T05:05:00+00:00',
  apptId: null,
  ...over,
})
const PHONES = phonesOf([{ chart: '2541', name: '윤채원', mask: '010-****-2541', kind: 'm' }], [])
const draw = (rows: KakaoMsg[], phones: KakaoPhones | null = PHONES, test: string | null = '010-****-0000') => render(<LogRows rows={rows} phones={phones} testMask={test} />)
const texts = (at = 0) => [...screen.getAllByRole('row')[at + 1]!.querySelectorAll('td')].map((td) => td.textContent)

afterEach(cleanup)

describe('AC-11304.1 · AC-11304.3 보낸 기록 표', () => {
  it('AC-11304.1: 칸은 때 · 받는 분 · 휴대폰 · 문구 · 결과 · 설명이고 받은 차례 그대로 그린다', () => {
    draw([msg({}), msg({ id: 'm2', stage: 'day', doneAt: '2026-12-13T23:00:00+00:00' })])
    expect(screen.getAllByRole('columnheader').map((th) => th.textContent)).toEqual(['때', '받는 분', '휴대폰', '문구', '결과', '설명'])
    expect(texts(0)).toEqual(['12월 14일 14:05', '윤채원차트 2541', '010-****-2541', '확정 안내', '기록만', '시험 중이라 보내지 않았어요'])
    expect(texts(1).slice(0, 4)).toEqual(['12월 14일 08:00', '윤채원차트 2541', '010-****-2541', '당일 안내'])
  })

  it('AC-11304.3: 취소 · 확인 못 함 · 실패의 결과와 설명은 명세 글이다', () => {
    draw([
      msg({ state: 'cancel', why: 'cancel' }),
      msg({ id: 'm2', state: 'unsure' }),
      msg({ id: 'm3', state: 'fail', code: 'E-KAKAO-MONEY' }),
    ])
    expect(texts(0).slice(4)).toEqual(['취소함', '예약을 취소해서 같이 취소했어요'])
    expect(texts(1).slice(4)).toEqual(['확인 못 함', '보냈는지 확인하지 못했어요. 다시 보내지 않았어요'])
    expect(texts(2).slice(4)).toEqual(['실패', '솔라피에 남은 돈이 없어요. 충전한 뒤 다시 보내 주세요'])
  })
})

describe('AC-11304.4 시험 문자 줄', () => {
  const SENT = msg({ state: 'arrived', type: 'LMS', stage: 'day' })

  it('AC-11304.4: 받는 분은 시험 번호 · 내 휴대폰, 휴대폰은 가린 시험 번호다(환자 이름 · 번호가 아니다)', () => {
    draw([SENT])
    expect(texts()).toEqual(['12월 14일 14:05', '시험 번호내 휴대폰', '010-****-0000', '당일 안내', '문자 도착', '시험 문자 · 45원'])
  })

  it('AC-11326.3: 카톡으로 간 줄은 카톡 도착 | 카톡 보냄과 시험 카톡 · 13원이고 받는 분은 시험 번호다', () => {
    draw([
      { ...SENT, type: 'ATA' },
      { ...SENT, id: 'm2', type: 'ATA', state: 'sent', stage: 'test', chart: null, name: null },
    ])
    expect(texts(0)).toEqual(['12월 14일 14:05', '시험 번호내 휴대폰', '010-****-0000', '당일 안내', '카톡 도착', '시험 카톡 · 13원'])
    expect(texts(1).slice(1)).toEqual(['시험 번호내 휴대폰', '010-****-0000', '시험', '카톡 보냄', '시험 카톡 · 13원'])
  })

  it('AC-11304.4: 이 PC 도우미에 시험 번호가 없으면(다른 PC) —다', () => {
    draw([SENT], null, null)
    expect(texts()[2]).toBe('—')
  })

  it('AC-11302.6: 비트 PC가 아니면 환자 줄의 휴대폰은 비트 PC에서 보여요다', () => {
    draw([msg({})], null, null)
    expect(texts()[2]).toBe('비트 PC에서 보여요')
  })
})
