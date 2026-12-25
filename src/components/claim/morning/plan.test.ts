// 저절로 점검의 순수한 셈(specs/claim-morning): 점검할 기간 · 제목의 날짜 · 고칠 환자 고르기. 이름 · 번호는 모두 지어낸 것이다
import { describe, expect, it } from 'vitest'
import type { ClaimVisitView, Finding } from '@/types/precheck'
import type { DateRow } from '../dateList'
import { DX_GROUP_ID } from '../resultFilter'
import { daysText, fixVisits, morningPeriod } from './plan'

const TODAY = '2026-12-25' // 금

const row = (date: string, done = false): DateRow => ({ date, visits: 10, memoInBit: 0, needMemo: null, entered: null, left: null, done, updatedAt: null, closedAt: null })

describe('AC-20701.1 저절로 점검할 기간', () => {
  it('AC-20701.1: 어제만 덜 끝났으면 어제 하루다', () => {
    expect(morningPeriod([row('2026-12-24'), row('2026-12-23', true)], TODAY)).toEqual({ from: '2026-12-24', to: '2026-12-24' })
  })
  it('AC-20701.1: 오늘 앞 7일 안의 덜 끝난 첫날부터 끝날까지다. 오늘과 그보다 앞의 날은 넣지 않는다', () => {
    const rows = [row('2026-12-10'), row('2026-12-18'), row('2026-12-22'), row('2026-12-25'), row('2026-12-23', true)]
    expect(morningPeriod(rows, TODAY)).toEqual({ from: '2026-12-18', to: '2026-12-22' })
    expect(morningPeriod([row('2026-12-17')], TODAY)).toBeNull()
  })
  it('AC-20701.1: 덜 끝난 날이 오늘뿐이거나 없으면 점검하지 않는다', () => {
    expect(morningPeriod([row('2026-12-25'), row('2026-12-24', true)], TODAY)).toBeNull()
    expect(morningPeriod([], TODAY)).toBeNull()
  })
})

describe('AC-20702.1 제목의 날짜', () => {
  it('AC-20702.1: 어제 하루면 어제, 아니면 그 날짜 · 기간으로 적는다', () => {
    expect(daysText({ from: '2026-12-24', to: '2026-12-24' }, TODAY)).toBe('어제')
    expect(daysText({ from: '2026-12-19', to: '2026-12-19' }, TODAY)).toBe('12/19 (토)')
    expect(daysText({ from: '2026-12-18', to: '2026-12-19' }, TODAY)).toBe('12/18 (금) ~ 12/19 (토)')
    expect(daysText({ from: '2026-12-23', to: '2026-12-24' }, TODAY)).toBe('12/23 (수) ~ 12/24 (목)')
  })
})

const finding = (ruleId: string, grade: Finding['grade'], extra: Partial<Finding> = {}): Finding => ({ visitKey: '1', ruleId, grade, message: `${ruleId} 글`, detail: '', basis: [], ...extra })
const NEED = { codes: ['CELE200'], dx: ['M17'], name: '세레콕시브' }
const visit = (key: string, findings: Finding[] = [], dx: Partial<ClaimVisitView['dx']> = {}, date = '2026-12-24'): ClaimVisitView => ({
  key,
  chart: `9001${key}`,
  date,
  name: `가상환자${key}`,
  findings,
  skippedNoHistory: 0,
  skippedNoDx: 0,
  checked: 10,
  memo: null,
  rx: [],
  dxNow: [],
  dx: { visitKey: key, missingDx: false, needsCheck: false, issues: [], recommendations: [], ...dx },
})
const keys = (list: readonly { visit: ClaimVisitView }[]) => list.map(({ visit: { key } }) => key)

describe('AC-20702.3 고칠 환자 고르기', () => {
  it("AC-20702.3: '확인 필요' 경고가 있거나, 있어야 할 상병이 없는 경고('참고' 제외)가 있거나, 진료에 상병이 없는 사람이다", () => {
    const visits = [
      visit('01', [finding('MN-01', '확인필요')]),
      visit('02', [finding('상병:celecoxib', '알림', { dxNeed: NEED })]),
      visit('03', [finding('상병:celecoxib', '참고', { dxNeed: NEED })]),
      visit('04', [finding('RX-02', '알림')]),
      visit('05', [], { missingDx: true, needsCheck: true }),
      visit('06', [], { onlyRuledOut: true, needsCheck: true }),
      visit('07'),
    ]
    const got = fixVisits(visits, [])
    expect(keys(got.fix)).toEqual(['01', '02', '05', '06'])
    expect(got.rest).toBe(2)
    expect(got.clean).toBe(1)
    expect(got.fix.length + got.rest + got.clean).toBe(visits.length)
    expect(got.fix.map(({ noDx }) => noDx)).toEqual([null, null, 'none', 'ruledOut'])
  })
  it('AC-20702.3: 그 사람의 고칠 것에는 고칠 경고만 들어간다(알림 · 참고는 빠진다)', () => {
    const [one] = fixVisits([visit('01', [finding('MN-01', '확인필요'), finding('RX-02', '알림'), finding('상병:x', '알림', { dxNeed: NEED })])], []).fix
    expect(one.finds.map(({ ruleId }) => ruleId)).toEqual(['MN-01', '상병:x'])
  })
  it("AC-20702.3: 안 보기로 한 규칙은 빼고, '추천 상병 확인'을 안 보면 상병이 없는 진료도 뺀다", () => {
    const visits = [visit('01', [finding('MN-01', '확인필요')]), visit('02', [], { missingDx: true, needsCheck: true }), visit('03', [finding('MN-01', '확인필요'), finding('MN-02', '확인필요')])]
    const got = fixVisits(visits, ['MN-01', DX_GROUP_ID])
    expect(keys(got.fix)).toEqual(['03'])
    expect(got.fix[0].finds.map(({ ruleId }) => ruleId)).toEqual(['MN-02'])
    expect(got).toMatchObject({ rest: 2, clean: 0 })
  })
  it('AC-20702.3: 우리 병원 평소 기록과만 다른 추천 상병은 고칠 것이 아니다', () => {
    const issue = { code: 'A1', name: '가짜약', gosi: false, record: true, rec: [] }
    expect(fixVisits([visit('01', [], { needsCheck: true, issues: [issue] })], [])).toEqual({ fix: [], rest: 1, clean: 0 })
  })
  it('AC-20705.2: 기간을 주면 그 기간의 진료만 센다', () => {
    const visits = [visit('01', [finding('MN-01', '확인필요')]), visit('02', [finding('MN-01', '확인필요')], {}, '2026-12-25')]
    expect(keys(fixVisits(visits, [], { from: '2026-12-24', to: '2026-12-24' }).fix)).toEqual(['01'])
  })
})
