import { beforeAll, describe, expect, it } from 'vitest'
import { addDays, addMonthsToDay, eachDay } from '@/lib/analytics/dates'
import type { DemoWorld } from '../types'
import { DEMO_CODES, makeWorld, visitsIn } from './index'

// 저장소가 공개라 지어낸 세계 전체를 글자로 훑는다(AC-14006.1)
const TODAY = '2026-12-14'

let w: DemoWorld
let text: string
beforeAll(() => {
  w = makeWorld(TODAY)
  const appts = eachDay({ from: addMonthsToDay(TODAY, -12), to: addDays(TODAY, 56) }).flatMap((day) => w.apptsOn(day))
  text = JSON.stringify([w.doctors, w.staff, w.patients, DEMO_CODES, visitsIn(w, w.from, w.today), appts])
})

describe('AC-14006.1 지어낸 자료', () => {
  it('AC-14006.1: 환자 · 원장님 · 직원 이름은 모두 가운데가 ○다', () => {
    expect(w.patients.length).toBeGreaterThan(5000)
    for (const { name } of [...w.patients, ...w.doctors, ...w.staff]) expect(name).toMatch(/^[가-힣]○[가-힣]$/)
  })

  it('AC-14006.1: 전화는 모두 010-0000-으로 시작한다', () => {
    expect(w.patients.length).toBeGreaterThan(5000)
    for (const { phone } of w.patients) expect(phone).toMatch(/^010-0000-\d{4}$/)
    const phones = text.match(/(?<!\d)0\d{1,2}[-. ]?\d{3,4}[-. ]?\d{4}(?!\d)/g) ?? []
    expect(phones.length).toBeGreaterThan(5000)
    expect(phones.filter((phone) => !phone.startsWith('010-0000-'))).toEqual([])
  })

  it('AC-14006.1: 주민번호 · 메일 · 주소 링크 모양이 없다', () => {
    expect(text.length).toBeGreaterThan(1_000_000)
    expect(text.match(/(?<!\d)\d{6}[-\s]?[1-8]\d{6}(?!\d)/g)).toBeNull()
    expect(text.match(/[\w.+-]+@[\w-]+\.\w+/g)).toBeNull()
    expect(text.match(/https?:|www\./g)).toBeNull()
  })

  it('AC-14006.1: 병원 이름이 없고 동네는 지어낸 이름이다', () => {
    expect(w.patients.length).toBeGreaterThan(5000)
    expect(text.match(/[가-힣]+(정형외과|통증의학과|의원|병원|한의원)/g)).toBeNull()
    const real = /서울|부산|대구|인천|광주|대전|울산|세종|경기|강원|충청|전라|경상|제주|창원|수원|성남|고양|용인/
    for (const { city, town } of w.patients) {
      expect(city).toMatch(/^[가-힣]+(시|군)$/)
      expect(town).toMatch(/^[가-힣]+(동|읍|면)$/)
      expect(real.test(city + town)).toBe(false)
    }
  })
})
