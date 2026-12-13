import { describe, expect, it } from 'vitest'
import {
  BUSY_DAYS,
  BUSY_HOURS,
  COUNT_MS,
  INJECTION_PREV_SHARE,
  NEW_PATIENTS,
  OUT_MS,
  REVENUE,
  REVENUE_SPLIT,
  REVISIT,
  REVISIT_BY_RX,
  RX,
  RX_TOTAL,
  SIX_MONTHS,
  SLIDE_MS,
  SLIDE_NAMES,
  TOTAL_PATIENTS,
  VISIT_MONTHS,
  VISITS,
  busiest,
  busyAt,
  busyLabel,
  deltaChip,
  directorReport,
  fmt,
  isClosed,
  pointChip,
  returning,
  rxShare,
  signedCount,
  signedPoint,
  signedRate,
  visitHeadline,
} from './data'

// 로그인 오른쪽 '숫자로 보는 우리 의원' 예시 자료 (login-numbers REQ-9803 AC-9803.2, design.md '파일').
// 값은 승인 시안 docs/mockups/login-numbers/index.html 그대로다. 숫자끼리 서로 맞는지를 본다(화면 글은 NumbersShow 시험이 본다)

describe('AC-9803.2: 증감 칩 — 두 달 값으로 계산해 소수 첫째 자리(반올림)', () => {
  it('AC-9803.2: 1장 내원 1,197 → 1,284는 ▲ 7.3%, 2장 신환 100 → 96은 ▼ 4.0%, 재진 1,097 → 1,188은 ▲ 8.3%, 3장 매출 8,011 → 8,420은 ▲ 5.1%', () => {
    expect(deltaChip(VISITS[11], VISITS[10])).toEqual({ text: '▲ 7.3%', up: true })
    expect(deltaChip(NEW_PATIENTS[5], NEW_PATIENTS[4])).toEqual({ text: '▼ 4.0%', up: false })
    expect([returning(4), returning(5)]).toEqual([1097, 1188])
    expect(deltaChip(returning(5), returning(4))).toEqual({ text: '▲ 8.3%', up: true })
    expect(deltaChip(REVENUE[5], REVENUE[4])).toEqual({ text: '▲ 5.1%', up: true })
  })

  it('AC-9803.2: 6장 재방문 65.9% → 68%는 차이(%p)로 ▲ 2.1%p', () => {
    expect(REVISIT).toEqual({ now: 68, prev: 65.9 })
    expect(pointChip(REVISIT.now, REVISIT.prev)).toEqual({ text: '▲ 2.1%p', up: true })
    expect(pointChip(65.9, 68)).toEqual({ text: '▼ 2.1%p', up: false })
  })

  it('AC-9803.2: 반올림은 소수 둘째 자리에서 하고(0.05 위는 올림), 늘 소수 한 자리를 적는다', () => {
    expect(deltaChip(10_006, 10_000).text).toBe('▲ 0.1%') // 0.06%
    expect(deltaChip(10_004, 10_000).text).toBe('▲ 0.0%') // 0.04%
    expect(deltaChip(9_994, 10_000).text).toBe('▼ 0.1%') // -0.06%
    expect(deltaChip(200, 100).text).toBe('▲ 100.0%')
    expect(deltaChip(100, 100)).toEqual({ text: '▲ 0.0%', up: true })
  })
})

describe('AC-9803.2: 장끼리 숫자가 맞는다', () => {
  it('AC-9803.2: 1장은 12월~11월 열두 달이고, 마지막 6달(6월~11월)이 2장 합계와 같다', () => {
    expect(VISIT_MONTHS).toEqual(['12월', '1월', '2월', '3월', '4월', '5월', '6월', '7월', '8월', '9월', '10월', '11월'])
    expect(VISITS).toEqual([1052, 1018, 1096, 1143, 1121, 1160, 1102, 1165, 1140, 1188, 1197, 1284])
    expect(SIX_MONTHS).toEqual(['6월', '7월', '8월', '9월', '10월', '11월'])
    expect(TOTAL_PATIENTS).toEqual(VISITS.slice(-6))
  })

  it('AC-9803.2: 2장 신환 + 재진 = 합계(달마다), 11월은 96 + 1,188 = 1,284', () => {
    expect(NEW_PATIENTS).toEqual([88, 94, 91, 97, 100, 96])
    TOTAL_PATIENTS.forEach((total, i) => expect(NEW_PATIENTS[i]! + returning(i), SIX_MONTHS[i]).toBe(total))
    expect([NEW_PATIENTS[5], returning(5), TOTAL_PATIENTS[5]]).toEqual([96, 1188, 1284])
  })

  it('AC-9803.2: 3장 6달 매출(만 원)의 11월 8,420 = 급여 5,940 + 비급여 2,480', () => {
    expect(REVENUE).toEqual([7650, 7980, 7720, 8150, 8011, 8420])
    expect(REVENUE_SPLIT).toEqual({ covered: 5940, uncovered: 2480 })
    expect(REVENUE_SPLIT.covered + REVENUE_SPLIT.uncovered).toBe(REVENUE[5])
  })

  it('AC-9803.2: 4장 처방 다섯은 이 차례이고, 비중(반올림 %) 합 100 · 건수 합 3,912', () => {
    expect(RX.map((r) => [r.name, r.count])).toEqual([
      ['물리치료', 1604],
      ['주사', 939],
      ['체외충격파', 587],
      ['도수치료', 469],
      ['기타', 313],
    ])
    expect(RX_TOTAL).toBe(3912)
    expect(RX.map((r) => rxShare(r.count))).toEqual([41, 24, 15, 12, 8])
    expect(RX.reduce((sum, r) => sum + rxShare(r.count), 0)).toBe(100)
    // 주사는 10월보다 3%p 늘었다(24 − 21)
    expect(rxShare(RX[1]!.count) - INJECTION_PREV_SHARE).toBe(3)
  })

  it('AC-9803.2: 5장은 월~토 × 9시~17시이고, 토요일 13시부터는 휴진(값 없음)이다', () => {
    expect(BUSY_DAYS).toEqual(['월', '화', '수', '목', '금', '토'])
    expect(BUSY_HOURS).toEqual([9, 10, 11, 12, 13, 14, 15, 16, 17])
    const closed = BUSY_DAYS.flatMap((day, d) => BUSY_HOURS.filter((hour) => isClosed(d, hour)).map((hour) => `${day} ${hour}`))
    expect(closed).toEqual(['토 13', '토 14', '토 15', '토 16', '토 17'])
    BUSY_DAYS.forEach((_, d) => BUSY_HOURS.forEach((hour, h) => expect(busyAt(d, h) === null, `${d} ${hour}`).toBe(isClosed(d, hour))))
  })

  it('AC-9803.2: 5장 가장 붐비는 칸은 월요일 10시 14명 하나뿐이고 글은 "월요일 오전 10시"다', () => {
    expect(busiest()).toEqual({ day: 0, hour: 10, value: 14 })
    const values = BUSY_DAYS.flatMap((_, d) => BUSY_HOURS.map((_, h) => busyAt(d, h))).filter((v): v is number => v !== null)
    expect(values.filter((v) => v >= 14)).toEqual([14])
    expect(busyLabel(busiest())).toBe('월요일 오전 10시')
    expect(busyLabel({ day: 4, hour: 15, value: 1 })).toBe('금요일 오후 3시')
    expect(busyLabel({ day: 2, hour: 12, value: 1 })).toBe('수요일 오후 12시')
  })

  it('AC-9803.2: 6장 처방 묶음별 재방문은 도수치료 81 · 물리치료 72 · 주사 64 · 체외충격파 58(%)이고 가장 높은 것이 처음이다', () => {
    expect(REVISIT_BY_RX.map((r) => [r.name, r.rate])).toEqual([
      ['도수치료', 81],
      ['물리치료', 72],
      ['주사', 64],
      ['체외충격파', 58],
    ])
    expect(Math.max(...REVISIT_BY_RX.map((r) => r.rate))).toBe(REVISIT_BY_RX[0]!.rate)
  })
})

describe('AC-9803.2: 장 이름·시간·숫자 글', () => {
  it('AC-9803.2: 장 이름은 여섯이고 이 차례다', () => {
    expect(SLIDE_NAMES).toEqual(['내원 환자', '신환과 재진', '매출', '처방 비중', '붐비는 시간', '재방문'])
  })

  it('AC-9803.2·AC-9805.4: (2판) 장마다 4초, 숫자 올리기 0.7초, 나간 장 정리 0.45초', () => {
    expect([SLIDE_MS, COUNT_MS, OUT_MS]).toEqual([4000, 700, 450])
  })

  it('AC-9803.2: 숫자 글은 세 자리마다 쉼표다', () => {
    expect([fmt(0), fmt(96), fmt(1284), fmt(3912), fmt(8420)]).toEqual(['0', '96', '1,284', '3,912', '8,420'])
  })
})

describe('AC-13103.3: 문장의 수와 방향 글은 같은 자료에서 나온다 (login-report)', () => {
  it('AC-13103.3: 부호 붙은 글 — +87명·−4명, +7.3%, +2.1%p (빼기는 앱과 같은 U+2212)', () => {
    expect(signedCount(VISITS[11], VISITS[10])).toBe('+87명')
    expect(signedCount(NEW_PATIENTS[5], NEW_PATIENTS[4])).toBe('\u22124명')
    expect(signedCount(3200, 1000)).toBe('+2,200명')
    expect(signedRate(VISITS[11], VISITS[10])).toBe('+7.3%')
    expect(signedRate(96, 100)).toBe('\u22124.0%')
    expect(signedPoint(REVISIT.now, REVISIT.prev)).toBe('+2.1%p')
    expect(signedPoint(65.9, 68)).toBe('\u22122.1%p')
  })

  it('AC-13103.3: 첫 장 문장 — 늘면 "더", 줄면 "덜"이고 수는 두 달의 차이다', () => {
    expect(visitHeadline(VISITS[11], VISITS[10])).toBe('이번 달, 87명이 더 찾았어요.')
    expect(visitHeadline(1100, 1197)).toBe('이번 달, 97명이 덜 찾았어요.')
  })
})

describe('AC-13104.3: 원장님 보고 예시의 글은 통계 장과 같은 예시 자료에서 계산한다 (login-report)', () => {
  it('AC-13104.1·AC-13104.3: 제목·기간·두 문장·보고 포인트', () => {
    const report = directorReport()
    expect(report.title).toBe('2026년 11월 의원 운영 보고')
    expect(report.period).toBe('2026년 11월 1일 – 11월 30일')
    expect(report.summary).toEqual([
      '11월 내원 환자는 1,284명으로 전월보다 87명 늘었습니다.',
      '한 달 내 재방문율은 68.0%로 전월보다 2.1%p 높아졌습니다.',
    ])
    expect(report.point).toBe('전체 내원은 늘었지만 신환은 4명 줄었습니다.')
  })

  it('AC-13104.2·AC-13104.3: 비교표 — 달 이름과 세 줄(이름 · 10월 · 11월 · 전월 대비 · 방향)', () => {
    const report = directorReport()
    expect(report.months).toEqual(['10월', '11월'])
    expect(report.rows).toEqual([
      { name: '내원 환자', prev: '1,197명', now: '1,284명', change: '+87명', up: true },
      { name: '신환', prev: '100명', now: '96명', change: '\u22124명', up: false },
      { name: '한 달 내 재방문율', prev: '65.9%', now: '68.0%', change: '+2.1%p', up: true },
    ])
  })

  it('AC-13104.3: 자료가 줄면 문장·표·보고 포인트의 방향이 함께 바뀐다', () => {
    const down = directorReport({ visits: { now: 1100, prev: 1197 }, newPatients: { now: 110, prev: 100 }, revisit: { now: 60, prev: 65.9 } })
    expect(down.summary).toEqual([
      '11월 내원 환자는 1,100명으로 전월보다 97명 줄었습니다.',
      '한 달 내 재방문율은 60.0%로 전월보다 5.9%p 낮아졌습니다.',
    ])
    expect(down.rows.map((r) => [r.change, r.up])).toEqual([
      ['\u221297명', false],
      ['+10명', true],
      ['\u22125.9%p', false],
    ])
    expect(down.point).toBe('전체 내원은 줄었지만 신환은 10명 늘었습니다.')
    const both = directorReport({ visits: { now: 1284, prev: 1197 }, newPatients: { now: 110, prev: 100 }, revisit: { now: 68, prev: 65.9 } })
    expect(both.point).toBe('전체 내원이 늘었고 신환도 10명 늘었습니다.')
  })

  it('AC-13104.3: 원인을 짐작하는 말이 없다', () => {
    const report = directorReport()
    const text = [report.title, report.period, ...report.summary, report.point].join(' ')
    expect(text).not.toMatch(/때문|덕분|영향|원인|것으로 보/)
  })
})
