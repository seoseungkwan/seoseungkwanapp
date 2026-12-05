import { describe, expect, it } from 'vitest'
import { CHART, fakeInput, GROUPS, INJ, OCT, PT, retentionPatients, SEP, DS, toDropoffInput, toInjMoreInput, END } from '@/components/stats/board/fixtures/retention'
import { codesByDay, dropoffLines } from '@/lib/analytics/dropoff'
import { injWeekMore } from '@/lib/analytics/injWeekMore'
import { validateBoardTotals } from '@/lib/payload/board'
import { checkRetentionTotals } from '@/lib/payload/board/retention'
import { codeRxKey, computeRetention, docKey, sameRxAgain, type RetentionTotals } from './retention'

// 재방문·이탈 탭 합계 셈(stats-board REQ-10013, 환자 자료 구역 — Worker 안). 시험 자료는 fixtures/retention.ts의 지어낸 환자 열두 명
// (10월이 보는 기간, 9월이 비교 기간, 자료 끝 12/4, 오늘 12/5). 숫자는 손으로 센 값이고, 지금 셈(dropoff · injWeekMore)과도 견준다

const D1 = docKey('D1')
const D2 = docKey('D2')
const DS060 = codeRxKey('ds060')
const PT01 = codeRxKey('PT01')
const INJ1 = codeRxKey('INJ1')

function totals(): RetentionTotals {
  const t = computeRetention(fakeInput(retentionPatients(), { range: OCT, prev: SEP }))
  if (t === null) throw new Error('합계 없음')
  return t
}

describe('AC-10013.1 28·29 신환 재방문: 30일이 지난 같은 신환 무리로 7·14·30일 · 30일 넘어', () => {
  it('AC-10013.1: 10월 신환 다섯(첫날 + 30일 ≤ 자료 끝)의 다음 내원까지 날수로 센다 — 7·14·30일은 같은 무리라 늘 커진다', () => {
    const t = totals()
    expect(t.fresh.cur.all).toEqual({ n: 5, d7: 1, d14: 2, d30: 3, later: 1 })
    expect(t.fresh.prev?.all).toEqual({ n: 1, d7: 1, d14: 1, d30: 1, later: 0 })
  })

  it('AC-10013.1: 처방(묶음 · 코드)은 첫날 받은 처방, 원장님은 첫날 접수 원장님으로 나눈다(둘 다도)', () => {
    const { cur } = totals().fresh
    expect(cur.byRx[DS]).toEqual({ n: 2, d7: 1, d14: 1, d30: 1, later: 1 })
    expect(cur.byRx[PT]).toEqual({ n: 2, d7: 1, d14: 1, d30: 2, later: 0 })
    expect(cur.byRx[INJ]).toEqual({ n: 1, d7: 0, d14: 1, d30: 1, later: 0 })
    expect(cur.byRx[DS060]).toEqual(cur.byRx[DS])
    expect(cur.byRx[INJ1]).toEqual(cur.byRx[INJ])
    expect(cur.byRx[codeRxKey('INJ2')]).toBeUndefined()
    expect(cur.byDoc[D1]).toEqual({ n: 3, d7: 1, d14: 1, d30: 2, later: 1 })
    expect(cur.byDoc[D2]).toEqual({ n: 2, d7: 0, d14: 1, d30: 1, later: 0 })
    expect(cur.byDocRx[D1]?.[PT]).toEqual({ n: 2, d7: 1, d14: 1, d30: 2, later: 0 })
    expect(cur.byDocRx[D2]?.[INJ]).toEqual({ n: 1, d7: 0, d14: 1, d30: 1, later: 0 })
    expect(cur.byDocRx[D2]?.[DS]).toBeUndefined()
  })

  it('AC-10013.1: 첫날 + 30일이 자료 끝을 넘는 신환은 아직 세지 않는다(11월 20일 신환)', () => {
    const t = computeRetention(fakeInput(retentionPatients(), { range: { from: '2026-11-01', to: '2026-11-30' }, prev: null }))
    // 11월 신환 둘: 11/10(+30 = 12/10 > 12/4) · 11/20 → 둘 다 아직
    expect(t?.fresh.cur.all.n).toBe(0)
    expect(t?.fresh.prev).toBeNull()
  })
})

describe('AC-10013.1 30 같은 처방 재방문: 그 처방 신환이 그 처방을 다시 받은 몫(같은 무리) — 처방별 한눈에(TASK-15)와 같은 정의', () => {
  it('AC-10013.1: 묶음 · 코드마다 신환 · 7·14·30일 · 한 번만 받은 수', () => {
    const { again } = totals()
    expect(again.cur.all[DS]).toEqual({ n: 2, d7: 1, d14: 1, d30: 1, once: 0 })
    expect(again.cur.all[PT]).toEqual({ n: 2, d7: 0, d14: 0, d30: 1, once: 1 })
    expect(again.cur.all[INJ]).toEqual({ n: 1, d7: 0, d14: 1, d30: 1, once: 0 })
    expect(again.cur.all[DS060]).toEqual(again.cur.all[DS])
    expect(again.cur.all[PT01]).toEqual(again.cur.all[PT])
    expect(again.cur.byDoc[D1]?.[PT]).toEqual({ n: 2, d7: 0, d14: 0, d30: 1, once: 1 })
    expect(again.cur.byDoc[D2]?.[INJ]).toEqual({ n: 1, d7: 0, d14: 1, d30: 1, once: 0 })
    expect(again.cur.byDoc[D2]?.[DS]).toBeUndefined()
  })

  it('AC-10013.1: 내보낸 셈 함수 sameRxAgain은 합계의 30 값과 같다(TASK-15는 같은 정의로 시험한다)', () => {
    const input = fakeInput(retentionPatients(), { range: OCT, prev: SEP })
    expect(sameRxAgain(input)).toEqual(totals().again.cur)
  })
})

describe('AC-10013.2 41 회차 사이 간격: 묶음마다 같은 묶음을 다시 받기까지 날수의 가운데값', () => {
  it('AC-10013.2: 기간 안에 그 묶음을 새로 시작한 환자(앞 30일 안 받음)의 1→2 · 2→3 · 3→4 · 4→5회 간격과 모든 간격의 가운데값', () => {
    const { gaps } = totals()
    // 도수: 시작 넷(A 3일 · B 간격 없음 · D 49일 · L 3·7·14·11일) → 1→2회 [3, 3, 49]의 가운데 3, 모든 간격 [3,3,7,11,14,49] → 9
    expect(gaps.all[DS]).toEqual({ n: 4, steps: [3, 7, 14, 11], median: 9, gaps: 6 })
    expect(gaps.all[PT]).toEqual({ n: 3, steps: [18, null, null, null], median: 18, gaps: 1 })
    expect(gaps.all[INJ]).toEqual({ n: 1, steps: [10, null, null, null], median: 10, gaps: 1 })
    expect(gaps.all[DS060]).toEqual(gaps.all[DS])
    // 원장님 = 시작한 날 접수 원장님. 짝수 개 가운데값은 가운데 둘의 평균
    expect(gaps.byDoc[D1]?.[DS]).toEqual({ n: 2, steps: [26, null, null, null], median: 26, gaps: 2 })
    expect(gaps.byDoc[D2]?.[DS]).toEqual({ n: 2, steps: [3, 7, 14, 11], median: 9, gaps: 4 })
    expect(gaps.byDoc[D2]?.[PT]).toEqual({ n: 1, steps: [null, null, null, null], median: null, gaps: 0 })
  })
})

describe('AC-10013.1 31 몇 번까지 받나: 지금 셈(dropoff)과 같은 줄을 묶음 · 코드 · 원장님으로', () => {
  it('AC-10013.1: 묶음 줄은 dropoffLines(codesByDay(…))와 같고 코드 줄은 코드 하나짜리 묶음으로 센 것과 같다', () => {
    const { rows, first, range, asOf } = toDropoffInput(retentionPatients(), OCT)
    const codeDefs = ['DS060', 'INJ1', 'INJ2', 'PT01'].map((code) => ({ id: codeRxKey(code), codes: [code] }))
    const want = dropoffLines(codesByDay({ rows, first, range }).values(), [...GROUPS, ...codeDefs], asOf)
    expect(totals().dropoff.all).toEqual(want)
    expect(want.find((line) => line.group === DS)?.n).toBeGreaterThan(0)
  })

  it('AC-10013.1: 원장님 줄은 그 원장님이 첫날 접수한 신환만 센다', () => {
    const { dropoff } = totals()
    const sum = (key: string) => (dropoff.byDoc[D1]?.find((l) => l.group === key)?.n ?? 0) + (dropoff.byDoc[D2]?.find((l) => l.group === key)?.n ?? 0)
    for (const line of dropoff.all) expect(sum(line.group), line.group).toBe(line.n)
  })
})

describe('AC-10013.1 32·33 신환 따라가기 · 1회 신환: 지금 셈(injWeekMore 신환 따라가기)과 같은 칸', () => {
  it('AC-10013.1: 10월 신환을 다음 달 말까지 — 신환 · 다시 온 · 내원 · 날수 합이 injWeekMore 병원 전체 칸과 같다', () => {
    const t = totals()
    const cell = t.follow['2026-10']
    const want = injWeekMore(toInjMoreInput(retentionPatients(), '2026-10')).cohort
    expect(cell?.all).toMatchObject({ fresh: want.total.fresh, back: want.total.back, visits: want.total.visits, span: want.total.span })
    expect(cell?.all).toEqual({ fresh: 5, back: 4, visits: 10, span: 99, switched: 1, partial: false })
    expect(want.to).toBe('2026-11-30')
    expect(cell?.byDoc[D1]).toEqual({ fresh: 3, back: 3, visits: 7, span: 89, switched: 0, partial: false })
    expect(cell?.byDoc[D2]).toEqual({ fresh: 2, back: 1, visits: 3, span: 10, switched: 1, partial: false })
    expect(cell?.byRx[INJ]).toEqual({ fresh: 1, back: 1, visits: 2, span: 10, switched: 1, partial: false })
  })

  it('AC-10013.1: 다음 달 말이 자료 끝보다 뒤면 집계 중(partial)이다', () => {
    const t = computeRetention(fakeInput(retentionPatients(), { range: { from: '2026-11-01', to: '2026-11-30' }, prev: null }))
    expect(t?.follow['2026-11']?.all).toMatchObject({ fresh: 2, partial: true })
  })
})

describe('AC-10013.1 34 신환 행방: 지금 셈(injWeekMore 신환 행방)과 같은 줄', () => {
  it('AC-10013.1: 원장님(이름)마다 30일 안 다음 내원이 같은 원장님 · 다른 원장님 · 안 옴', () => {
    const { fates } = totals()
    const want = injWeekMore(toInjMoreInput(retentionPatients(), '2026-10')).fates
    const strip = (rows: readonly { name: string; cohort: number; same: number; other: number; none: number }[]) =>
      rows.map(({ name, cohort, same, other, none }) => ({ name, cohort, same, other, none })).sort((a, b) => a.name.localeCompare(b.name))
    expect(strip(fates.cur.all)).toEqual(strip(want))
    expect(strip(fates.cur.all)).toEqual([
      { name: '원장 A', cohort: 3, same: 1, other: 1, none: 1 },
      { name: '원장 B', cohort: 2, same: 1, other: 0, none: 1 },
    ])
    expect(strip(fates.cur.byRx[DS] ?? [])).toEqual([{ name: '원장 A', cohort: 2, same: 0, other: 1, none: 1 }])
  })
})

describe('AC-10013.3 35·36 다니는 환자 · 환자 흐름: 달마다 그 달 합계', () => {
  it('AC-10013.3: 35 = 그 달 말일 기준 최근 90일 안에 온 환자 수, 36 = 새로 온 · 돌아온 · 계속 다니는 · 끊긴(마지막 내원 뒤 90일 넘음)', () => {
    expect(totals().flow['2026-10']).toEqual({ active: 8, fresh: 5, back: 2, stay: 1, lost: 1, partial: false })
  })

  it('AC-10013.3: 이번 달처럼 덜 끝난 달은 자료 끝 날까지 세고 partial이다', () => {
    const t = computeRetention(fakeInput(retentionPatients(), { range: { from: '2026-12-01', to: '2026-12-04' }, prev: null }))
    expect(t?.flow['2026-12']).toMatchObject({ partial: true })
  })
})

describe('AC-10013.4 37 신환 달별 남은 비율표: 1·2·3·6달 뒤 달에 한 번이라도 온 사람', () => {
  it('AC-10013.4: 10월 신환 5명 중 11월에 온 2명, 아직 다 지나지 않은 12월 · 1월 · 4월은 값 없음(null)', () => {
    expect(totals().cohort['2026-10']).toEqual({ n: 5, after: [2, null, null, null] })
  })
})

describe('AC-10013.5 38 끊긴 환자의 마지막 치료', () => {
  it('AC-10013.5: 보는 기간에 마지막으로 온 뒤 오늘까지 90일 넘게 안 온 환자의 마지막 내원 묶음(없으면 none)', () => {
    const t = computeRetention(fakeInput(retentionPatients(), { range: { from: '2026-07-01', to: '2026-08-31' }, prev: null }))
    expect(t?.lost.all).toEqual({ [INJ]: 1, [DS]: 1 })
    expect(t?.lost.byDoc[D1]).toEqual({ [INJ]: 1 })
    expect(t?.lost.byDoc[D2]).toEqual({ [DS]: 1 })
    // 10월에 마지막으로 온 환자는 아직 90일이 지나지 않았다
    expect(totals().lost.all).toEqual({})
  })
})

describe('AC-10013.6 39·40 예약 지킴 · 안 온 예약 뒤 다시 옴(예약 탭 예약 appts)', () => {
  it('AC-10013.6: 39 = 예약 날 ±3일 안 그 환자 내원 몫(취소·변경 뺌, ±3일이 다 지난 예약만), 원장님 = 예약 전 마지막 내원의 접수 원장님', () => {
    const { keep } = totals()
    // 10월 예약: L 10/12 옴(그날 옴 · 원장 B 도수) · E 10/24 옴(원장 B 주사) · C 10/13 안 옴(±3일 안 안 옴 · 원장 A 물리) · D 10/24 안 옴(원장 A 도수).
    // A 취소 · B 변경은 세지 않는다
    expect(keep.cur.all).toEqual({ n: 4, kept: 2 })
    expect(keep.cur.byDoc[D2]).toEqual({ n: 2, kept: 2 })
    expect(keep.cur.byDoc[D1]).toEqual({ n: 2, kept: 0 })
    expect(keep.cur.byGrp[DS]).toEqual({ n: 2, kept: 1 })
    expect(keep.cur.byGrp[INJ]).toEqual({ n: 1, kept: 1 })
    expect(keep.cur.byGrp[PT]).toEqual({ n: 1, kept: 0 })
    expect(keep.prev?.all).toEqual({ n: 1, kept: 1 })
  })

  it('AC-10013.6: 40 = 안 옴 예약마다 다음 날부터 7·14·30일 안 그 환자 내원 몫(그 날수가 다 지난 예약만)', () => {
    const { comeBack } = totals()
    expect(comeBack.cur).toEqual({ n7: 2, k7: 0, n14: 2, k14: 1, n30: 2, k30: 1 })
    expect(comeBack.prev).toEqual({ n7: 0, k7: 0, n14: 0, k14: 0, n30: 0, k30: 0 })
  })
})

describe('AC-10024.1 합계만: 차트번호 · 환자별 날짜 줄이 없고 board 검사를 지난다', () => {
  it('AC-10024.1: 글 어디에도 시험 차트번호 · YYYY-MM-DD 날짜가 없고 checkRetentionTotals가 받는다', () => {
    const t = totals()
    const text = JSON.stringify(t)
    for (const chart of Object.values(CHART)) expect(text).not.toContain(chart)
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}/)
    expect(checkRetentionTotals(t)).toBe(true)
    expect(END).toBe('2026-12-04')
  })

  it('AC-10024.1: 진료 줄이 하나도 없어도 던지지 않고 0인 합계를 낸다', () => {
    const t = computeRetention(fakeInput([], { range: OCT, prev: SEP }))
    expect(t?.fresh.cur.all).toEqual({ n: 0, d7: 0, d14: 0, d30: 0, later: 0 })
    expect(t?.dropoff.all).toEqual([])
    expect(checkRetentionTotals(t)).toBe(true)
  })
})

describe('AC-10026.1 원장님 열쇠: 숫자만 5자리 넘는 원장님 코드도 빠지지 않는다', () => {
  // 원장님 코드 D1 → 123456 · D2 → 234567(차례 그대로). 이름 표에는 옛 코드만 있어 이름 줄(34 행방)은 코드를 이름 대신 쓴다
  const recoded = () =>
    retentionPatients().map((p) => ({ ...p, visits: p.visits.map((v) => ({ ...v, doc: v.doc === 'D1' ? '123456' : v.doc === 'D2' ? '234567' : v.doc })) }))

  it("AC-10026.1: byDoc 열쇠는 'd:' + 코드이고 값은 옛 코드일 때와 같으며 저장본 검사가 board 줄을 버리지 않는다", () => {
    const t = computeRetention(fakeInput(recoded(), { range: OCT, prev: SEP }))!
    const before = totals()
    expect(Object.keys(t.fresh.cur.byDoc).sort()).toEqual(['d:123456', 'd:234567'])
    expect(t.fresh.cur.byDoc['d:123456']).toEqual(before.fresh.cur.byDoc[D1])
    expect(t.fresh.cur.byDoc['d:234567']).toEqual(before.fresh.cur.byDoc[D2])
    expect(t.keep.cur.byDoc['d:234567']).toEqual(before.keep.cur.byDoc[D2])
    expect(checkRetentionTotals(t)).toBe(true)
    const board = validateBoardTotals(JSON.parse(JSON.stringify({ v: 1, summary: null, revenue: null, patients: null, retention: t, rx: null, people: null, ops: null })))
    expect(board?.retention?.fresh.cur.byDoc['d:123456']).toEqual(before.fresh.cur.byDoc[D1])
  })

  it('AC-10026.1: 이름 없는 원장님 이름 줄은 코드에 앞말을 붙여 차트번호 모양이 아니다', () => {
    const t = computeRetention(fakeInput(recoded(), { range: OCT, prev: SEP }))!
    const names = t.fates.cur.all.map((row) => row.name)
    expect(names).toContain('원장님 123456')
    for (const name of names) expect(name).not.toMatch(/^\d{5,}$/)
  })

  it("AC-10026.1: 옛 꼴(맨 코드 열쇠)의 byDoc는 저장본 검사가 받지 않는다", () => {
    const t = totals()
    const raw = { ...t, keep: { ...t.keep, cur: { ...t.keep.cur, byDoc: { D2: t.keep.cur.byDoc[D2]! } } } }
    expect(checkRetentionTotals(raw)).toBe(false)
  })
})
