import { describe, expect, it } from 'vitest'
import type { Viz } from '@/types/statsBoard'
import { daySlots, matchNames, pairViz, type PairView } from './pairViz'

// 그림 짝짓기(spec stats-compare REQ-12609, design.md §8): 이름 맞추기 · 날마다 막대를 요일 · 7일씩 · 하루로 묶기. 숫자는 모두 지어낸 값이다

type Of<K extends Viz['kind']> = Extract<Viz, { kind: K }>
const as = <K extends Viz['kind']>(viz: Viz | null, kind: K): Of<K> => {
  if (viz?.kind !== kind) throw new Error(`${kind}이 아님: ${JSON.stringify(viz)}`)
  return viz as Of<K>
}
const sum = (values: readonly (number | null)[]) => values.reduce<number>((all, one) => all + (one ?? 0), 0)

const MONTHS: PairView = {
  span: 'month',
  name: '10월',
  nowName: '11월',
  now: { from: '2026-11-01', to: '2026-11-30' },
  was: { from: '2026-10-01', to: '2026-10-31' },
  total: null,
}
const WEEKS: PairView = {
  span: 'week',
  name: '10/19 주',
  nowName: '11/30 주',
  now: { from: '2026-11-30', to: '2026-12-06' },
  was: { from: '2026-10-19', to: '2026-10-25' },
  total: null,
}
const DAYS: PairView = {
  span: 'day',
  name: '12/4 (금)',
  nowName: '12/11 (금)',
  now: { from: '2026-12-11', to: '2026-12-11' },
  was: { from: '2026-12-04', to: '2026-12-04' },
  total: 40,
}

const bars = (labels: string[], values: (number | null)[], over: Partial<Of<'bars'>> = {}): Of<'bars'> => ({ kind: 'bars', labels, values, unit: '건', partialLast: false, ...over })
const hbars = (rows: [string, number, number?][], over: Partial<Of<'hbars'>> = {}): Of<'hbars'> => ({
  kind: 'hbars',
  rows: rows.map(([label, value, max]) => ({ label, value, text: `${value}건`, ...(max === undefined ? {} : { max }) })),
  ...over,
})
const md = (month: number, days: number) => Array.from({ length: days }, (_, i) => `${month}/${i + 1}`)

describe('AC-12609.2 이름 맞추기', () => {
  it('AC-12609.2: 지금 차례를 지키고 그쪽에만 있는 이름을 뒤에 더한다', () => {
    expect(matchNames(['주사', '도수'], ['도수', '물리', '주사'])).toEqual([
      { label: '주사', now: 0, was: 2 },
      { label: '도수', now: 1, was: 0 },
      { label: '물리', now: null, was: 1 },
    ])
  })

  it('AC-12609.2: 모두 요일 이름이면 월~일, 모두 시각 이름이면 이른 시각부터 놓는다', () => {
    expect(matchNames(['토', '월'], ['일', '화']).map((one) => one.label)).toEqual(['월', '화', '토', '일'])
    expect(matchNames(['9시', '11시'], ['8시', '10시', '18시']).map((one) => one.label)).toEqual(['8시', '9시', '10시', '11시', '18시'])
  })

  it('AC-12609.2: 같은 이름이 둘이면 차례대로 짝짓고 하나도 잃지 않는다', () => {
    expect(matchNames(['김하늘', '김하늘'], ['김하늘'])).toEqual([
      { label: '김하늘', now: 0, was: 0 },
      { label: '김하늘', now: 1, was: null },
    ])
  })

  it('AC-12609.2: 막대 그림은 이름이 같은 자리에 그쪽 값이 서고 한쪽에 없으면 null이다(색 · 단위 그대로)', () => {
    const viz = pairViz('c8', bars(['월', '화', '토'], [12, 9, 4], { color: 'st-ret' }), bars(['월', '토', '일'], [10, 3, 1]), MONTHS)
    expect(viz).toEqual(bars(['월', '화', '토', '일'], [12, 9, 4, null], { color: 'st-ret', prev: { name: '10월', nowName: '11월', values: [10, null, 3, 1] } }))
  })

  it('AC-12609.2: 하루 · 한 주는 두 쪽 날짜에 없는 요일을 그리지 않는다(안 온 요일이 0으로 보이지 않게)', () => {
    const six = ['월', '화', '수', '목', '금', '토']
    const now = bars(six, [7, 6, 0, 0, 0, 0])
    const was = bars(six, [8, 5, 0, 0, 0, 0])
    const cut: PairView = { ...WEEKS, now: { from: '2026-11-30', to: '2026-12-01' }, was: { from: '2026-10-19', to: '2026-10-20' } }
    expect(pairViz('c8', now, was, cut)).toEqual(bars(['월', '화'], [7, 6], { prev: { name: '10/19 주', nowName: '11/30 주', values: [8, 5] } }))
    expect(as(pairViz('c8', bars(six, [0, 0, 0, 0, 6, 0]), bars(six, [0, 0, 0, 0, 5, 0]), DAYS), 'bars').labels).toEqual(['금'])
    // 요일이 다른 두 날이면 두 요일 모두, 온 주의 쉰 날은 0 그대로
    const other: PairView = { ...DAYS, was: { from: '2026-12-01', to: '2026-12-01' } }
    expect(as(pairViz('c8', bars(six, [0, 0, 0, 0, 6, 0]), bars(six, [0, 5, 0, 0, 0, 0]), other), 'bars').labels).toEqual(['화', '금'])
    expect(as(pairViz('c8', now, was, WEEKS), 'bars').labels).toEqual(six)
    expect(as(pairViz('c8', now, was, { ...cut, span: undefined }), 'bars').labels).toEqual(six)
  })

  it('AC-12609.2: 집계 중 표시는 마지막 칸이 그대로 지금 쪽 마지막 칸일 때만 남는다', () => {
    const now = bars(['9시', '10시'], [3, 4], { partialLast: true })
    expect(as(pairViz('c74', now, bars(['9시', '10시'], [1, 2]), MONTHS), 'bars').partialLast).toBe(true)
    expect(as(pairViz('c74', now, bars(['9시', '11시'], [1, 2]), MONTHS), 'bars').partialLast).toBe(false)
  })

  it('AC-12609.2: 가로 막대는 줄마다 그쪽 값 · 글을 갖고, 그쪽에만 있는 이름은 지금 값 글이 –인 줄로 뒤에 붙는다', () => {
    const viz = as(pairViz('c45', hbars([['주사', 46], ['도수', 44]], { keepNames: true }), hbars([['도수', 51], ['물리', 41]]), MONTHS), 'hbars')
    expect(viz.keepNames).toBe(true)
    expect(viz.pairNames).toEqual(['10월', '11월'])
    expect(viz.rows).toEqual([
      { label: '주사', value: 46, text: '46건', prev: null },
      { label: '도수', value: 44, text: '44건', prev: { value: 51, text: '51건' } },
      { label: '물리', value: 0, text: '–', prev: { value: 41, text: '41건' } },
    ])
  })

  it('AC-12609.2: 막대 기준(max)이 있으면 두 쪽 가운데 큰 기준 하나로 모든 줄을 잰다', () => {
    const viz = as(pairViz('c24', hbars([['가', 5, 12]]), hbars([['가', 8, 20], ['나', 20, 20]]), MONTHS), 'hbars')
    expect(viz.rows.map((row) => row.max)).toEqual([20, 20])
    expect(as(pairViz('c45', hbars([['가', 5]]), hbars([['가', 8]]), MONTHS), 'hbars').rows[0]).not.toHaveProperty('max')
  })

  it('AC-12609.2: 카드 안 탭은 이름이 같은 탭끼리 짝짓고, 그쪽에 없는 탭 · 탭 아래 글은 그대로다', () => {
    const now: Viz = { kind: 'tabs', tabs: [{ name: '주사', viz: hbars([['2번 이상', 60, 100]]), note: '주사 신환 5명' }, { name: '도수', viz: hbars([['2번 이상', 40, 100]]) }] }
    const was: Viz = { kind: 'tabs', tabs: [{ name: '주사', viz: hbars([['2번 이상', 70, 100]]), note: '주사 신환 9명' }] }
    const viz = as(pairViz('c31', now, was, MONTHS), 'tabs')
    expect(viz.tabs[0]).toEqual({ name: '주사', note: '주사 신환 5명', viz: pairViz('c31', hbars([['2번 이상', 60, 100]]), hbars([['2번 이상', 70, 100]]), MONTHS) })
    expect(viz.tabs[1]).toEqual(now.tabs[1])
  })

  it('AC-12609.2: 그쪽이 없거나 그림 종류 · 단위가 다르거나 표 · 시간표 같은 그림이면 지금 그림 그대로다', () => {
    const now = bars(['월'], [1])
    expect(pairViz('c8', now, null, MONTHS)).toBe(now)
    expect(pairViz('c8', now, hbars([['월', 1]]), MONTHS)).toBe(now)
    expect(pairViz('c8', now, bars(['월'], [1], { unit: '%' }), MONTHS)).toBe(now)
    const heat: Viz = { kind: 'heat', rows: ['월'], cols: ['9시'], cells: [[1]], unit: '건' }
    expect(pairViz('c70', heat, heat, MONTHS)).toBe(heat)
    const sexes: Viz = { kind: 'stack', labels: ['전체', '신환'], series: [{ name: '여성', values: [58.3, 45.1] }] }
    expect(pairViz('c79', sexes, sexes, MONTHS)).toBe(sexes)
    expect(pairViz('c16', null, now, MONTHS)).toBeNull()
  })
})

describe('AC-12609.3 날마다 막대 묶기', () => {
  it('AC-12609.3: 한 달은 7일씩 — 긴 달까지 보이고 마지막 칸이 하루면 하루 이름이며, 합은 날 값의 합과 같다', () => {
    const a = Array.from({ length: 28 }, (_, i) => i + 1)
    const b: (number | null)[] = Array.from({ length: 29 }, () => 2)
    const got = daySlots('month', '2026-02-01', a, b)
    expect(got.labels).toEqual(['1–7일', '8–14일', '15–21일', '22–28일', '29일'])
    expect(got.values).toEqual([28, 77, 126, 175, null])
    expect(got.prev).toEqual([14, 14, 14, 14, 2])
    expect(sum(got.values)).toBe(sum(a))
    expect(sum(got.prev)).toBe(sum(b))
    expect(daySlots('month', '2026-11-01', Array.from({ length: 30 }, () => 1), []).labels.at(-1)).toBe('29–30일')
    expect(daySlots('month', '2026-11-01', [1, 1, 1], [1, 1, 1]).labels).toEqual(['1–3일'])
  })

  it('AC-12609.3: 한 주는 첫날부터 요일마다, 두 쪽 모두 비었거나 쉰 일요일은 빼고 한쪽이라도 있으면 둔다', () => {
    const closed = daySlots('week', '2026-11-30', [5, 4, 3, 2, 1, 6, 0], [1, 1, 1, 1, 1, 1, null])
    expect(closed.labels).toEqual(['월', '화', '수', '목', '금', '토'])
    expect(closed.values).toEqual([5, 4, 3, 2, 1, 6])
    const open = daySlots('week', '2026-11-30', [5, 4, 3, 2, 1, 6, 0], [1, 1, 1, 1, 1, 1, 7])
    expect(open.labels.at(-1)).toBe('일')
    expect(open.values.at(-1)).toBe(0)
    expect(open.prev.at(-1)).toBe(7)
    // 쉰 평일은 빼지 않는다
    expect(daySlots('week', '2026-11-30', [null, 4], [0, 1]).labels).toEqual(['월', '화'])
  })

  it('AC-12609.3: 하루는 이름 없는 칸 하나, 모든 날이 null이면 0이 아니라 null이다', () => {
    expect(daySlots('day', '2026-12-11', [31], [26])).toMatchObject({ labels: [''], values: [31], prev: [26] })
    expect(daySlots('day', '2026-12-11', [31], [null])).toMatchObject({ labels: [''], values: [31], prev: [null] })
  })

  it('AC-12609.3: c2는 쉰 날 막대가 빠져 있어도 날짜 이름으로 제자리를 찾아 묶고, 합이 막대 합과 같다', () => {
    const work = md(11, 30).filter((_, i) => i % 7 !== 0)
    const values = work.map((_, i) => 20 + i)
    const viz = as(pairViz('c2', bars(work, values, { unit: '만원' }), bars(md(10, 31), Array.from({ length: 31 }, () => 10), { unit: '만원' }), MONTHS), 'bars')
    expect(viz.labels).toEqual(['1–7일', '8–14일', '15–21일', '22–28일', '29–31일'])
    expect(sum(viz.values)).toBe(sum(values))
    expect(viz.values[0]).toBe(20 + 21 + 22 + 23 + 24 + 25)
    expect(viz.prev).toEqual({ name: '10월', nowName: '11월', values: [70, 70, 70, 70, 30] })
    expect(viz.unit).toBe('만원')
  })

  it('AC-12609.3: 그쪽이 없어도 묶고 그쪽 값은 모두 null이다', () => {
    const viz = as(pairViz('c2', bars(md(11, 30), Array.from({ length: 30 }, () => 1)), null, MONTHS), 'bars')
    expect(viz.values).toEqual([7, 7, 7, 7, 2])
    expect(viz.prev?.values).toEqual([null, null, null, null, null])
  })

  it('AC-12609.3: 날짜가 아닌 막대(주 · 달 칸)나 그 기간 밖 날짜가 섞이면 묶지 않고 지금 그림 그대로다', () => {
    const months = bars(['10월', '11월'], [1, 2])
    expect(pairViz('c2', months, months, MONTHS)).toBe(months)
    const outside = bars(['12/1'], [1])
    expect(pairViz('c2', outside, null, MONTHS)).toBe(outside)
    const days = bars(md(11, 30), Array.from({ length: 30 }, () => 1))
    expect(pairViz('c2', days, months, MONTHS)).toBe(days)
  })

  it('AC-12609.3: 안 끝난 달(1일 ~ 어제)과 온 달 — 지금 쪽에 아직 없는 칸은 null이고 집계 중 표시는 마지막 칸이 지금 쪽일 때만이다', () => {
    const view = { ...MONTHS, now: { from: '2026-12-01', to: '2026-12-10' } }
    const viz = as(pairViz('c2', bars(md(12, 10), Array.from({ length: 10 }, () => 1), { partialLast: true }), bars(md(10, 31), Array.from({ length: 31 }, () => 1)), view), 'bars')
    expect(viz.values).toEqual([7, 3, null, null, null])
    expect(viz.partialLast).toBe(false)
    const same = { ...view, was: { from: '2026-11-01', to: '2026-11-10' } }
    expect(as(pairViz('c2', bars(md(12, 10), Array.from({ length: 10 }, () => 1), { partialLast: true }), bars(md(11, 10), Array.from({ length: 10 }, () => 1)), same), 'bars').partialLast).toBe(true)
  })
})

const stack = (labels: string[], fresh: number[], f90: number[], back: number[]): Of<'stack'> => ({
  kind: 'stack',
  labels,
  series: [{ name: '신환', values: fresh }, { name: '90일초진', values: f90 }, { name: '재진', values: back }],
})
const WEEK_NOW = ['11/30', '12/1', '12/2', '12/3', '12/4', '12/5', '12/6']
const WEEK_WAS = ['10/19', '10/20', '10/21', '10/22', '10/23', '10/24', '10/25']

describe('AC-12609.4 c19 세 색과 회색 하나', () => {
  it('AC-12609.4: 한 주는 요일마다 세 종류를 묶고 그쪽은 세 종류 합 하나다', () => {
    const now = stack(WEEK_NOW, [1, 2, 3, 4, 5, 6, 0], [1, 0, 1, 0, 1, 0, 0], [9, 8, 7, 6, 5, 4, 0])
    const was = stack(WEEK_WAS, [1, 1, 1, 1, 1, 1, 0], [0, 0, 0, 0, 0, 1, 0], [5, 5, 5, 5, 5, 5, 0])
    expect(pairViz('c19', now, was, WEEKS)).toEqual({
      kind: 'stack',
      labels: ['월', '화', '수', '목', '금', '토'],
      series: [{ name: '신환', values: [1, 2, 3, 4, 5, 6] }, { name: '90일초진', values: [1, 0, 1, 0, 1, 0] }, { name: '재진', values: [9, 8, 7, 6, 5, 4] }],
      prev: { name: '10/19 주', values: [6, 6, 6, 6, 6, 7] },
    })
  })

  it('AC-12609.4: 하루는 카드 폭 두 줄 — 그쪽은 회색 하나(합), 지금은 세 종류 몫이다', () => {
    const now = stack(['12/11'], [5], [3], [42])
    expect(pairViz('c19', now, stack(['12/4'], [4], [2], [34]), DAYS)).toEqual({
      kind: 'pair',
      wide: true,
      legend: ['신환', '90일초진', '재진'],
      rows: [{ name: '12/4 (금)', value: 40, text: '40건' }, { name: '12/11 (금)', value: 50, text: '50건', parts: [5, 3, 42] }],
    })
    expect(as(pairViz('c19', now, null, { ...DAYS, total: null }), 'pair').rows[0]).toEqual({ name: '12/4 (금)', value: null, text: '–' })
  })

  it('AC-12609.4: 그쪽이 없으면 회색 값은 모두 null이다', () => {
    const now = stack(WEEK_NOW, [1, 2, 3, 4, 5, 6, 0], [1, 0, 1, 0, 1, 0, 0], [9, 8, 7, 6, 5, 4, 0])
    expect(as(pairViz('c19', now, null, WEEKS), 'stack').prev).toEqual({ name: '10/19 주', values: [null, null, null, null, null, null] })
  })
})

describe('AC-12609.5 c25 하루', () => {
  const tabs = (week: Of<'bars'>, hours: Of<'bars'>): Viz => ({ kind: 'tabs', tabs: [{ name: '요일별', viz: week }, { name: '시간별', viz: hours }] })
  const now = tabs(bars(['금'], [5]), bars(['9시', '10시'], [2, 3]))
  const was = tabs(bars(['금'], [4]), bars(['9시', '11시'], [1, 3]))

  it('AC-12609.5: 하루면 탭 없이 시간별 그림만 짝짓는다(그쪽이 없으면 시간별 지금 그림)', () => {
    expect(pairViz('c25', now, was, DAYS)).toEqual(bars(['9시', '10시', '11시'], [2, 3, null], { prev: { name: '12/4 (금)', nowName: '12/11 (금)', values: [1, null, 3] } }))
    expect(pairViz('c25', now, null, DAYS)).toEqual(bars(['9시', '10시'], [2, 3]))
  })

  it('AC-12609.5: 한 주 · 한 달이면 요일별 · 시간별 탭이 모두 있다', () => {
    const viz = as(pairViz('c25', now, was, WEEKS), 'tabs')
    expect(viz.tabs.map((tab) => tab.name)).toEqual(['요일별', '시간별'])
    expect(viz.tabs.every((tab) => tab.viz.kind === 'bars' && tab.viz.prev !== undefined)).toBe(true)
  })
})

// stats-restore AC-17704.6: 한 달 보기에서 고른 그래프 칸(일별 · 주별)이 매출 추이(c2) 칸이다 — 짝짓기는 그 칸을 다시 7일씩 묶지 않는다
describe('AC-17704.6 고른 그래프 칸으로 나눈 2 매출 막대는 다시 묶지 않는다', () => {
  // 2026년 9월(보는 쪽) · 8월(비교): 주별 칸 이름은 그 주 첫날(기간 첫날에서 자름) — 9/1(화) · 9/7 · 9/14 · 9/21 · 9/28, 8/1(토) · 8/3 · … · 8/31
  const SEP: PairView = { span: 'month', grain: 'week', name: '8월', nowName: '9월', now: { from: '2026-09-01', to: '2026-09-30' }, was: { from: '2026-08-01', to: '2026-08-31' }, total: null }
  const SEP_WEEKS = ['9/1', '9/7', '9/14', '9/21', '9/28']
  const AUG_WEEKS = ['8/1', '8/3', '8/10', '8/17', '8/24', '8/31']

  it('AC-17704.6: 주별이면 막대 이름 · 금액은 그 주 그대로이고(9/1 · 9/7 두 주가 한 칸에 들지 않음) 회색 막대는 같은 차례 주다', () => {
    const now = bars(SEP_WEEKS, [100, 200, 300, 400, 150], { unit: '만원' })
    const was = bars(AUG_WEEKS, [10, 20, 30, 40, 50, 60], { unit: '만원' })
    const viz = as(pairViz('c2', now, was, SEP), 'bars')
    expect(viz.labels).toEqual(SEP_WEEKS)
    expect(viz.values).toEqual([100, 200, 300, 400, 150])
    expect(viz.prev).toEqual({ name: '8월', nowName: '9월', values: [10, 20, 30, 40, 50] })
    expect(viz.unit).toBe('만원')
  })

  it('AC-17704.6: 일별이면 막대는 날마다 그대로이고 회색 막대는 첫날부터 같은 차례 날이다(쉰 날 막대가 없어도 제자리)', () => {
    // 9월 일요일(6 · 13 · 20 · 27일)은 막대가 없다
    const work = md(9, 30).filter((_, i) => (i + 2) % 7 !== 0)
    const now = bars(work, work.map((_, i) => i + 1))
    const was = bars(md(8, 31), Array.from({ length: 31 }, (_, i) => 100 + i))
    const viz = as(pairViz('c2', now, was, { ...SEP, grain: 'day' }), 'bars')
    expect(viz.labels).toEqual(work)
    expect(viz.values).toEqual(work.map((_, i) => i + 1))
    expect(viz.prev?.values).toEqual(work.map((label) => 100 + Number(label.slice(2)) - 1))
  })

  it('AC-17704.6: 비교할 쪽 그림이 없어도 막대는 그대로이고 회색 막대 값은 모두 null이다', () => {
    const viz = as(pairViz('c2', bars(SEP_WEEKS, [1, 2, 3, 4, 5]), null, SEP), 'bars')
    expect(viz.labels).toEqual(SEP_WEEKS)
    expect(viz.prev?.values).toEqual([null, null, null, null, null])
  })

  it('AC-12609.3 · AC-17704.6: 칸을 고르지 않은 한 달(grain 없음 — 의원 비교 등)은 지금처럼 7일씩 묶는다', () => {
    const viz = as(pairViz('c2', bars(md(11, 30), Array.from({ length: 30 }, () => 1)), null, MONTHS), 'bars')
    expect(viz.labels).toEqual(['1–7일', '8–14일', '15–21일', '22–28일', '29–30일'])
  })
})
