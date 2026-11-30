import { describe, expect, it } from 'vitest'
import type { RevisitCounts, RevisitPlan, RevisitRun } from '@/types/revisit'
import { REVISIT_SCHEDULE_DEFAULTS, WINDOW_MAX_DAYS, dueKind, isEveningTime, windowFor } from './schedule'

// 언제 넣나(spec revisit-sync design.md 3-2 schedule.ts · 5절). 서버(revisit_claim)가 다시 보므로 여기는 '통로를 열 만한가'만 고른다.
// 오늘은 서버 계획의 today(한국 날짜), 저녁 시각은 now의 한국 시각으로 본다. 값은 모두 지어낸 값이다.

const TODAY = '2026-12-01'
const PC = '0123456789abcdef'

const plan = (over: Partial<RevisitPlan> = {}): RevisitPlan => ({
  enabled: true,
  autoOn: true,
  firstOpenOn: true,
  eveningOn: true,
  eveningAt: '19:30',
  pcTag: PC,
  revisitHospital: 123,
  testedAt: '2026-11-28T03:40:00+00:00',
  stopError: null,
  stopAt: null,
  throughDay: '2026-11-29',
  firstFrom: '2025-11-29',
  firstTo: '2026-11-28',
  firstState: 'done',
  firstPausedOn: null,
  firstFinishedAt: '2026-11-28T04:10:00+00:00',
  today: TODAY,
  tags: [],
  ...over,
})

const ZERO: RevisitCounts = { picked: 0, created: 0, updated: 0, same: 0, noPhone: 0, rejected: 0, duplicate: 0, tagOnly: 0 }

/** 한국 시각 'HH:MM'에 시작해 2분 뒤 끝난 기록 */
const run = (kind: RevisitRun['kind'], hm: string, over: Partial<RevisitRun> = {}, day = TODAY): RevisitRun => {
  const started = `${day}T${hm}:00+09:00`
  const finished = new Date(Date.parse(started) + 120_000).toISOString()
  return {
    id: `run-${kind}-${hm}`,
    kind,
    from: '2026-11-30',
    to: '2026-11-30',
    startedAt: started,
    beatAt: finished,
    finishedAt: finished,
    stopped: false,
    error: null,
    planned: null,
    plannedVisit: null,
    plannedTagOnly: null,
    batchesTotal: null,
    batchesDone: 1,
    counts: ZERO,
    tagCounts: {},
    ...over,
  }
}

/** 오늘 한국 시각 */
const at = (hm: string, day = TODAY) => new Date(`${day}T${hm}:00+09:00`)

describe('AC-9710.2 할 일 고르기(dueKind) 차례: 처음 1년 → 그날 처음 열 때 → 저녁', () => {
  it('AC-9710.2 처음 1년이 끝나지 않았으면(none · running) 다른 일보다 먼저 first다', () => {
    expect(dueKind(plan({ firstState: 'none', firstFrom: null, firstTo: null, throughDay: null }), at('08:00'), [])).toBe('first')
    expect(dueKind(plan({ firstState: 'running' }), at('20:00'), [])).toBe('first')
  })

  it('AC-9710.2 처음 1년을 오늘 멈췄으면 저절로 이어 넣지 않고(다른 일도 없음) 어제 멈췄으면 이어 넣는다', () => {
    expect(dueKind(plan({ firstState: 'running', firstPausedOn: TODAY }), at('20:00'), [])).toBeNull()
    expect(dueKind(plan({ firstState: 'running', firstPausedOn: '2026-11-30' }), at('08:00'), [])).toBe('first')
  })

  it('AC-9710.2 처음 1년이 오류로 끝난 지 30분이 안 됐으면 쉬고, 30분이 지나면 다시 한다(서버와 같은 규칙)', () => {
    const failed = run('first', '08:00', { error: 'E-REVISIT-NET' })
    expect(dueKind(plan({ firstState: 'running' }), at('08:20'), [failed])).toBeNull()
    expect(dueKind(plan({ firstState: 'running' }), at('08:33'), [failed])).toBe('first')
  })

  it('AC-9710.2 처음 1년이 끝났고 오늘 성공한 open이 없으면 open이다(아침이든 저녁이든)', () => {
    expect(dueKind(plan(), at('08:00'), [])).toBe('open')
    expect(dueKind(plan(), at('21:00'), [])).toBe('open')
  })

  it('AC-9710.2 오늘 open이 성공했으면 저녁 시각 전에는 없고, 저녁 시각부터 evening이다', () => {
    const runs = [run('open', '08:47')]
    expect(dueKind(plan(), at('12:00'), runs)).toBeNull()
    expect(dueKind(plan(), at('19:29'), runs)).toBeNull()
    expect(dueKind(plan(), at('19:30'), runs)).toBe('evening')
    expect(dueKind(plan(), at('23:59'), runs)).toBe('evening')
  })

  it('AC-9710.2 저녁 시각은 PC 시간대와 상관없이 한국 시각으로 본다', () => {
    const runs = [run('open', '08:47')]
    expect(dueKind(plan(), new Date('2026-12-01T10:30:00Z'), runs)).toBe('evening')
    expect(dueKind(plan(), new Date('2026-12-01T10:29:00Z'), runs)).toBeNull()
  })

  it('AC-9710.2 오늘 evening도 성공했으면 할 일이 없다', () => {
    expect(dueKind(plan(), at('21:00'), [run('open', '08:47'), run('evening', '19:30')])).toBeNull()
  })

  it('AC-9710.2 어제 성공한 open은 오늘 것이 아니다(시작한 때의 한국 날짜로 본다)', () => {
    expect(dueKind(plan(), at('08:00'), [run('open', '08:47', {}, '2026-11-30'), run('evening', '19:30', {}, '2026-11-30')])).toBe('open')
    // 11월 30일 23:59(한국) 시작 = UTC로는 11월 30일 14:59 — 한국 날짜로 어제다
    expect(dueKind(plan(), at('08:00'), [run('open', '23:59', {}, '2026-11-30')])).toBe('open')
  })

  it('AC-9710.2 오류·멈춤으로 끝난 open은 성공이 아니다 — 30분 뒤 다시, 오늘 3번 실패면 그날 open은 없다', () => {
    const failed = run('open', '08:40', { error: 'E-REVISIT-NET' })
    expect(dueKind(plan(), at('09:00'), [failed])).toBeNull()
    expect(dueKind(plan(), at('09:13'), [failed])).toBe('open')
    const stopped = run('open', '08:40', { stopped: true })
    expect(dueKind(plan(), at('09:13'), [stopped])).toBe('open')
    const three = [run('open', '08:00', { error: 'E-REVISIT-NET' }), run('open', '08:40', { stopped: true }), run('open', '09:20', { error: 'E-REVISIT-BUSY' })]
    expect(dueKind(plan(), at('12:00'), three)).toBeNull()
    expect(dueKind(plan(), at('19:30'), three)).toBe('evening')
  })

  it('AC-9710.2 어제 실패는 오늘 실패 수에 들지 않는다', () => {
    const yesterday = ['08:00', '08:40', '09:20'].map((hm) => run('open', hm, { error: 'E-REVISIT-NET' }, '2026-11-30'))
    expect(dueKind(plan(), at('08:00'), yesterday)).toBe('open')
  })

  it('AC-9710.2 끝나지 않은 기록(넣는 중)은 성공도 실패도 아니다(서버가 잡기에서 막음)', () => {
    expect(dueKind(plan(), at('09:00'), [run('open', '08:58', { finishedAt: null })])).toBe('open')
  })

  it('AC-9710.2 그날 처음 열 때가 꺼졌으면 open이 없고 저녁만, 저녁이 꺼졌으면 저녁이 없다', () => {
    expect(dueKind(plan({ firstOpenOn: false }), at('08:00'), [])).toBeNull()
    expect(dueKind(plan({ firstOpenOn: false }), at('19:30'), [])).toBe('evening')
    expect(dueKind(plan({ eveningOn: false }), at('20:00'), [run('open', '08:47')])).toBeNull()
  })

  it('AC-9710.2 저녁 시각 꼴이 틀리면 저녁 넣기를 하지 않는다', () => {
    expect(dueKind(plan({ eveningAt: '7:30' }), at('20:00'), [run('open', '08:47')])).toBeNull()
  })

  it('AC-9710.1 꺼짐 · 넣는 PC 없음 · 저절로 넣기 꺼짐 · 멈춤 오류면 아무 일도 없다(처음 1년 포함)', () => {
    for (const over of [
      { enabled: false },
      { pcTag: null },
      { autoOn: false },
      { stopError: 'E-REVISIT-KEY' as const },
      { stopError: 'E-REVISIT-IP' as const },
      { stopError: 'E-REVISIT-HOSPITAL' as const },
    ]) {
      expect(dueKind(plan(over), at('20:00'), [])).toBeNull()
      expect(dueKind(plan({ ...over, firstState: 'running' }), at('08:00'), [])).toBeNull()
    }
  })
})

describe('AC-9710.2 · AC-9706.1 넣을 기간(windowFor)', () => {
  it('AC-9706.1 처음 1년은 서버에 정한 firstFrom~firstTo가 있으면 그대로다(이어 넣을 때도 같은 기간)', () => {
    expect(windowFor('first', plan({ firstFrom: '2025-11-29', firstTo: '2026-11-28' }), TODAY)).toEqual({ from: '2025-11-29', to: '2026-11-28' })
  })

  it('AC-9706.1 처음 1년 기간이 아직 없으면 T − 1년 + 1일 ~ T다', () => {
    const none = { firstFrom: null, firstTo: null }
    expect(windowFor('first', plan(none), '2026-12-01')).toEqual({ from: '2025-12-02', to: '2026-12-01' })
    expect(windowFor('first', plan({ firstFrom: '2025-11-29', firstTo: null }), '2026-12-01')).toEqual({ from: '2025-12-02', to: '2026-12-01' })
  })

  it('AC-9706.1 윤년 2월 29일: 1년 전 같은 날이 없으면 2월 28일 다음 날부터다', () => {
    const none = { firstFrom: null, firstTo: null }
    expect(windowFor('first', plan(none), '2028-02-29')).toEqual({ from: '2027-03-01', to: '2028-02-29' })
    expect(windowFor('first', plan(none), '2029-02-28')).toEqual({ from: '2028-02-29', to: '2029-02-28' })
    expect(windowFor('first', plan(none), '2025-03-01')).toEqual({ from: '2024-03-02', to: '2025-03-01' })
  })

  it('AC-9706.1 연말·연초도 해를 넘겨 센다', () => {
    const none = { firstFrom: null, firstTo: null }
    expect(windowFor('first', plan(none), '2026-12-31')).toEqual({ from: '2026-01-01', to: '2026-12-31' })
    expect(windowFor('first', plan(none), '2027-01-01')).toEqual({ from: '2026-01-02', to: '2027-01-01' })
  })

  it('AC-9710.2 open은 through + 1 ~ T − 1이다', () => {
    expect(windowFor('open', plan({ throughDay: '2026-11-29' }), TODAY)).toEqual({ from: '2026-11-30', to: '2026-11-30' })
    expect(windowFor('open', plan({ throughDay: '2026-11-25' }), TODAY)).toEqual({ from: '2026-11-26', to: '2026-11-30' })
    expect(windowFor('open', plan({ throughDay: '2026-12-31' }), '2027-01-02')).toEqual({ from: '2027-01-01', to: '2027-01-01' })
  })

  it('AC-9710.2 open은 어제까지 이미 넣었으면 빈 기간 null(꼬리표가 바뀐 분만)이다', () => {
    expect(windowFor('open', plan({ throughDay: '2026-11-30' }), TODAY)).toBeNull()
    expect(windowFor('open', plan({ throughDay: TODAY }), TODAY)).toBeNull()
  })

  it('AC-9710.2 evening · manual은 min(through + 1, T) ~ T다', () => {
    for (const kind of ['evening', 'manual'] as const) {
      expect(windowFor(kind, plan({ throughDay: '2026-11-29' }), TODAY)).toEqual({ from: '2026-11-30', to: TODAY })
      expect(windowFor(kind, plan({ throughDay: '2026-11-30' }), TODAY)).toEqual({ from: TODAY, to: TODAY })
      expect(windowFor(kind, plan({ throughDay: TODAY }), TODAY)).toEqual({ from: TODAY, to: TODAY })
    }
  })

  it('AC-9710.2 through가 없으면 open은 어제 하루, evening · manual은 오늘 하루다', () => {
    expect(windowFor('open', plan({ throughDay: null }), TODAY)).toEqual({ from: '2026-11-30', to: '2026-11-30' })
    expect(windowFor('evening', plan({ throughDay: null }), TODAY)).toEqual({ from: TODAY, to: TODAY })
    expect(windowFor('manual', plan({ throughDay: null }), TODAY)).toEqual({ from: TODAY, to: TODAY })
  })

  it('AC-9710.2 400일보다 길면 끝에서 400일(양 끝 포함)이다', () => {
    expect(WINDOW_MAX_DAYS).toBe(400)
    // 2025-10-28 ~ 2026-12-01이 딱 400일
    expect(windowFor('manual', plan({ throughDay: '2025-10-27' }), TODAY)).toEqual({ from: '2025-10-28', to: TODAY })
    expect(windowFor('manual', plan({ throughDay: '2025-10-26' }), TODAY)).toEqual({ from: '2025-10-28', to: TODAY })
    expect(windowFor('evening', plan({ throughDay: '2024-01-01' }), TODAY)).toEqual({ from: '2025-10-28', to: TODAY })
    expect(windowFor('open', plan({ throughDay: '2024-01-01' }), TODAY)).toEqual({ from: '2025-10-27', to: '2026-11-30' })
  })
})

describe('AC-9707.3 저녁 시각 · 처음 값', () => {
  it('AC-9707.3 시각은 HH:MM(00:00~23:59)만 받는다', () => {
    for (const ok of ['00:00', '07:05', '19:30', '23:59']) expect(isEveningTime(ok)).toBe(true)
    for (const bad of ['24:00', '7:30', '19:60', '1930', '', ' 19:30', '19:30 ', '19:3', '１９:３０']) expect(isEveningTime(bad)).toBe(false)
    expect(isEveningTime(null)).toBe(false)
    expect(isEveningTime(1930)).toBe(false)
  })

  it('AC-9707.3 처음 값은 모두 켜짐 · 19:30이다', () => {
    expect(REVISIT_SCHEDULE_DEFAULTS).toEqual({ autoOn: true, firstOpenOn: true, eveningOn: true, eveningAt: '19:30' })
    expect(Object.isFrozen(REVISIT_SCHEDULE_DEFAULTS)).toBe(true)
  })
})
