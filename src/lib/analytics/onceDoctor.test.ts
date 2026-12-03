import { describe, expect, it } from 'vitest'
import { NO_DOCTOR } from './doctorStats'
import { onceDoctorOf } from './onceDoctor'

// 접수 줄·원장님 이름·진료의 코드는 모두 지어낸 값이다. p = 메모리 번호(차트번호 없으면 -1), h = 접수 시(모르면 null)
const DAY = '2026-11-03'
const NEXT = '2026-11-04'
const at = (p: number, d: string, h: number | null, doc: string | null) => ({ p, d, h, doc })
const DOCTORS = new Map<string, string | null>([
  ['D1', '김가상'],
  ['D2', '이가상'],
  ['D3', '박가상'],
  ['D8', ''], // 이름이 빈 글
  ['D9', null], // 이름 없음
])

describe('AC-2301.5 onceDoctorOf — (환자, 날) → 그날 접수 줄의 원장님 몫', () => {
  it('AC-2301.5: 접수 줄 하나면 그 줄 진료의 이름', () => {
    const of = onceDoctorOf([at(1, DAY, 9, 'D1')], DOCTORS)
    expect(of(1, DAY)).toBe('김가상')
  })

  it('AC-2301.5: 두 줄의 접수 시가 다르면 이른 시의 줄(줄 차례와 상관없음)', () => {
    const of = onceDoctorOf([at(1, DAY, 14, 'D2'), at(1, DAY, 9, 'D1')], DOCTORS)
    expect(of(1, DAY)).toBe('김가상')
  })

  it('AC-2301.5: 접수 시를 모르는 줄은 아는 줄 뒤다', () => {
    expect(onceDoctorOf([at(1, DAY, null, 'D1'), at(1, DAY, 17, 'D2')], DOCTORS)(1, DAY)).toBe('이가상')
    expect(onceDoctorOf([at(1, DAY, 17, 'D2'), at(1, DAY, null, 'D1')], DOCTORS)(1, DAY)).toBe('이가상')
  })

  it('AC-2301.5: 접수 시가 같으면(모름끼리도) 줄 차례로 앞 줄', () => {
    expect(onceDoctorOf([at(1, DAY, 10, 'D2'), at(1, DAY, 10, 'D1')], DOCTORS)(1, DAY)).toBe('이가상')
    expect(onceDoctorOf([at(1, DAY, null, 'D3'), at(1, DAY, null, 'D1')], DOCTORS)(1, DAY)).toBe('박가상')
  })

  it.each([
    ['진료의 없음(null)', null],
    ['이름이 빈 글', 'D8'],
    ['이름 없음(표에 null)', 'D9'],
    ['표에 없는 코드', 'D7'],
  ])('AC-2301.5: 첫 줄이 %s이면 이름이 있는 다음 줄의 이름', (_name, doc) => {
    const of = onceDoctorOf([at(1, DAY, 9, doc), at(1, DAY, 11, 'D3'), at(1, DAY, 15, 'D1')], DOCTORS)
    expect(of(1, DAY)).toBe('박가상')
  })

  it('AC-2301.5: 이름이 있는 진료의가 하나도 없으면 "진료의 미지정"', () => {
    const of = onceDoctorOf([at(1, DAY, 9, null), at(1, DAY, 10, 'D8'), at(1, DAY, null, 'D9'), at(1, DAY, 11, 'D7')], DOCTORS)
    expect(of(1, DAY)).toBe(NO_DOCTOR)
    expect(NO_DOCTOR).toBe('진료의 미지정')
  })

  it('AC-2301.5: 그 (환자, 날) 접수 줄이 없으면 "진료의 미지정"', () => {
    const of = onceDoctorOf([at(1, DAY, 9, 'D1')], DOCTORS)
    expect(of(2, DAY)).toBe(NO_DOCTOR)
    expect(of(1, NEXT)).toBe(NO_DOCTOR)
    expect(onceDoctorOf([], new Map())(1, DAY)).toBe(NO_DOCTOR)
  })

  it('AC-2301.5: 차트번호 없는 접수 줄(p < 0)은 보지 않는다', () => {
    const of = onceDoctorOf([at(-1, DAY, 8, 'D2'), at(1, DAY, 9, 'D1')], DOCTORS)
    expect(of(-1, DAY)).toBe(NO_DOCTOR)
    expect(of(1, DAY)).toBe('김가상')
  })

  it('AC-2301.5: 다른 날·다른 환자 줄과 섞이지 않는다', () => {
    const of = onceDoctorOf(
      [at(1, NEXT, 8, 'D2'), at(2, DAY, 8, 'D3'), at(1, DAY, 12, 'D1'), at(1, NEXT, 9, 'D1'), at(2, NEXT, null, null)],
      DOCTORS,
    )
    expect([of(1, DAY), of(1, NEXT), of(2, DAY), of(2, NEXT)]).toEqual(['김가상', '이가상', '박가상', NO_DOCTOR])
  })

  it('AC-2301.5: 같은 함수를 여러 번 불러도 같은 답이고 넘긴 줄·표를 바꾸지 않는다', () => {
    const visits = [at(1, DAY, 14, 'D2'), at(1, DAY, 9, 'D1')]
    const copy = structuredClone(visits)
    const of = onceDoctorOf(visits, DOCTORS)
    expect([of(1, DAY), of(1, DAY)]).toEqual(['김가상', '김가상'])
    expect(visits).toEqual(copy)
    expect(DOCTORS.size).toBe(5)
  })
})
