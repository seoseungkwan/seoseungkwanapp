import { describe, expect, it } from 'vitest'
import type { AgainWindow } from '@/types/payload'
import { toDeepDays } from '../days'
import { madeYears } from '../fixture'
import { againPair, againShown, freshIn, makeAgain, monthIn } from './book'
import { madeCame, madeDayRows } from './fixture'
import { monthsView, stepsOf, weekdayView } from './fresh'
import { againGrid, againItems, rxView } from './rx'
import { talkAgain } from './talk'

// 다시 세기(spec stats-deep-again AC-21509.1): 이 폴더의 셈도 날마다 저장된 줄도 쓰지 않고, 사람마다 온 날 · 받은 처방에서 바로 다시 센 값과 여섯 칸 숫자가 모두 같다.
// 실제 비트 값으로 하는 같은 견줌은 배포 전에 저장소 밖에서 한다(숫자는 저장소에 넣지 않는다)

const LAST = '2026-12-24'
const YEARS = madeYears({ from: '2024-08-01' }) // 가장 옛 달(2024-10)의 앞 30일까지
const CAME = madeCame(YEARS)
const BOOK = makeAgain(toDeepDays(YEARS, []), LAST, madeDayRows(CAME, LAST))
const ITEMS = againItems(BOOK, null)
const WINDOWS: readonly AgainWindow[] = [7, 14, 30]
const NAMES = ['월요일', '화요일', '수요일', '목요일', '금요일', '토요일', '일요일']

const stamp = (day: string) => Date.parse(`${day}T00:00:00Z`) / 86_400_000
const tenth = (n: number) => Math.floor(Math.abs(n) * 10 + 1e-9) / 10
const percent = (part: number, whole: number) => (whole < 10 ? null : (part / whole) * 100)
const shown = (n: number | null) => (n === null ? null : tenth(n))
const gap = (a: number | null, b: number | null) => (a === null || b === null ? null : Math.round((tenth(a) - tenth(b)) * 10) / 10)
const back = (month: string, n: number) => {
  const at = Number(month.slice(0, 4)) * 12 + Number(month.slice(5)) - 1 - n
  return `${Math.floor(at / 12)}-${String((at % 12) + 1).padStart(2, '0')}`
}

/** 1명 아래를 버리고 남는 수는 더 큰 몫에 */
function split(exact: readonly number[], diff: number): number[] {
  const kept = exact.map((n) => Math.trunc(Math.round(n * 1e9) / 1e9) + 0)
  const at = Math.abs(exact[0]!) >= Math.abs(exact[1]!) ? 0 : 1
  return kept.map((n, i) => (i === at ? n + diff - kept[0]! - kept[1]! : n))
}

/** 사람마다 온 날, 사람 · 처방마다 받은 날(날 번호) */
const visits = new Map<number, number[]>()
const taken = new Map<string, number[]>()
for (const { id, day, codes } of CAME) {
  visits.set(id, [...(visits.get(id) ?? []), stamp(day)])
  for (const code of codes) taken.set(`${code}|${id}`, [...(taken.get(`${code}|${id}`) ?? []), stamp(day)])
}
const within = (days: readonly number[], from: number, win: number) => days.filter((day) => day > from && day <= from + win).length

const newcomers = CAME.filter(({ fresh }) => fresh)
type Group = { fresh: number; back: number }
function returned(list: readonly { id: number; day: string }[], win: number): Group {
  return { fresh: list.length, back: list.filter(({ id, day }) => within(visits.get(id)!, stamp(day), win) > 0).length }
}
const inMonth = (month: string) => newcomers.filter(({ day }) => day.startsWith(month))

type Start = { starts: number; back: number; more: number }
const starts = new Map<string, { month: string; code: string; more: Record<AgainWindow, number> }[]>()
for (const [key, days] of taken)
  for (const day of days) {
    if (days.some((one) => one < day && one >= day - 30)) continue
    const [code, month] = [key.split('|')[0]!, new Date(day * 86_400_000).toISOString().slice(0, 7)]
    starts.set(`${month}|${code}`, [...(starts.get(`${month}|${code}`) ?? []), { month, code, more: { 7: within(days, day, 7), 14: within(days, day, 14), 30: within(days, day, 30) } }])
  }
function started(month: string, code: string, win: AgainWindow): Start {
  const list = starts.get(`${month}|${code}`) ?? []
  return { starts: list.length, back: list.filter(({ more }) => more[win] > 0).length, more: list.reduce((sum, { more }) => sum + more[win], 0) }
}

describe.each(WINDOWS)('AC-21509.1 %i일 안에', (win) => {
  const months = againShown(BOOK).flatMap(({ month }) => (freshIn(monthIn(BOOK, month), win) === null ? [] : [month]))

  it('AC-21509.1 13달 표 · 며칠 만에', () => {
    expect(months).toHaveLength(win === 30 ? 12 : 13)
    for (const [against, n] of [['year', 12], ['month', 1]] as const) {
      const { rows } = monthsView(BOOK, against, win)
      for (const month of months) {
        const row = rows.find((one) => one.month === month)!
        const [now, ago] = [returned(inMonth(month), win), returned(inMonth(back(month, n)), win)]
        const [rate, agoRate] = [percent(now.back, now.fresh), percent(ago.back, ago.fresh)]
        expect([row.fresh, row.back, shown(row.rate), shown(row.agoRate), row.gap, row.diff], `${month} ${against}`).toEqual([now.fresh, now.back, shown(rate), shown(agoRate), gap(rate, agoRate), now.back - ago.back])
        // 두 요인을 바꾸는 차례 둘을 하나하나 해 보고 평균 낸 몫
        const [r1, r0] = [now.back / now.fresh, ago.back / ago.fresh]
        const exact = [((now.fresh - ago.fresh) * r0 + (now.fresh - ago.fresh) * r1) / 2, (now.fresh * (r1 - r0) + ago.fresh * (r1 - r0)) / 2]
        expect(row.parts, `${month} ${against}`).toEqual(split(exact, now.back - ago.back))
      }
      const marks = (list: readonly string[]) => list.map((month) => shown(rows.find((one) => one.month === month)!.rate))
      const rates = months.map((month) => shown(percent(returned(inMonth(month), win).back, returned(inMonth(month), win).fresh))!)
      expect(new Set(marks(monthsView(BOOK, against, win).high))).toEqual(new Set([Math.max(...rates)]))
      expect(new Set(marks(monthsView(BOOK, against, win).low))).toEqual(new Set([Math.min(...rates)]))
    }
    for (const month of months) {
      const list = inMonth(month)
      const by = WINDOWS.filter((one) => one <= win).map((one) => returned(list, one).back)
      expect(stepsOf(freshIn(monthIn(BOOK, month), win), win)!.map(({ people }) => people)).toEqual([...by.map((n, i) => n - (by[i - 1] ?? 0)), list.length - by.at(-1)!])
    }
  })

  it('AC-21509.1 처음 온 요일마다', () => {
    const view = weekdayView(BOOK, win)
    const first = win === 30 ? '2026-10' : '2026-11'
    const [now, ago] = [0, 12].map((n) => {
      const span = new Set(Array.from({ length: 12 }, (_, i) => back(first, i + n)))
      return newcomers.filter(({ day }) => span.has(day.slice(0, 7)))
    }) as [typeof newcomers, typeof newcomers]
    const on = (list: typeof newcomers, i: number) => list.filter(({ day }) => (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7 === i)
    const lines = [[now, ago] as const, ...NAMES.map((_, i) => [on(now, i), on(ago, i)] as const)].map(([a, b]) => {
      const [x, y] = [returned(a, win), returned(b, win)]
      const [rate, agoRate] = [percent(x.back, x.fresh), percent(y.back, y.fresh)]
      return [x.fresh, x.back, shown(rate), shown(agoRate), gap(rate, agoRate)]
    })
    expect([view.head, ...view.rows].map((row) => [row.fresh, row.back, shown(row.rate), shown(row.agoRate), row.gap])).toEqual(lines.filter(([fresh]) => fresh! > 0))
  })

  it('AC-21509.1 처방마다 시작 · 또 받음과 성적표', () => {
    const figures = (month: string, code: string) => {
      const line = started(month, code, win)
      return { starts: line.starts, back: line.back, rate: shown(percent(line.back, line.starts)), each: line.starts < 10 ? null : tenth(line.more / line.starts) }
    }
    const codes = [...new Set([...taken.keys()].map((key) => key.split('|')[0]!))]
    expect(ITEMS.map(({ key }) => key)).toEqual([...codes].sort())
    let seen = 0
    for (const month of months)
      for (const [against, n] of [['year', 12], ['month', 1]] as const) {
        const { rows, more } = rxView(ITEMS, againPair(BOOK, month, against, win))
        const want = codes.filter((code) => figures(month, code).starts > 0 || figures(back(month, n), code).starts > 0)
        expect([...rows, ...more].map(({ key }) => key).sort()).toEqual([...want].sort())
        for (const { key, now, ago, gap: moved } of [...rows, ...more]) {
          const [a, b] = [figures(month, key), figures(back(month, n), key)]
          const look = ({ starts, back: again, rate, each }: typeof now) => ({ starts, back: again, rate: shown(rate), each: shown(each) })
          expect([look(now), look(ago), moved], `${month} ${key}`).toEqual([a, b, gap(a.rate, b.rate)])
          seen++
        }
      }
    expect(seen).toBeGreaterThan(300)
    for (const measure of ['rate', 'starts', 'each'] as const) {
      const { rows, more, months: columns } = againGrid(BOOK, ITEMS, measure, win)
      for (const { key, values } of [...rows, ...more])
        expect(values.map(shown), `${measure} ${key}`).toEqual(columns.map(({ month }) => (months.includes(month) ? figures(month, key)[measure] : null)))
    }
  })

  it('AC-21509.1 글에 든 숫자를 달마다 · 견줄 때마다 다시 센다', () => {
    const comma = (n: number) => n.toLocaleString('ko-KR')
    const share = (part: number, whole: number) => (percent(part, whole) === null ? '' : `(${tenth(percent(part, whole)!).toFixed(1)}%)`)
    const signed = (n: number) => `${n > 0 ? '+' : n < 0 ? '−' : ''}${comma(Math.abs(n))}명`
    const newest = win === 30 ? '2026-10' : '2026-11'
    const year = new Set(Array.from({ length: 12 }, (_, i) => back(newest, i)))
    const days = NAMES.map((name, i) => {
      const { fresh, back: again } = returned(newcomers.filter(({ day }) => year.has(day.slice(0, 7)) && (new Date(`${day}T00:00:00Z`).getUTCDay() + 6) % 7 === i), win)
      return { name, rate: shown(percent(again, fresh)) }
    }).filter((one): one is { name: string; rate: number } => one.rate !== null)
    const edge = (rate: number) => `${days.filter((one) => one.rate === rate).map(({ name }) => name).join(' · ')}(${rate.toFixed(1)}%)`
    const [top, low] = [Math.max(...days.map(({ rate }) => rate)), Math.min(...days.map(({ rate }) => rate))]
    for (const month of months)
      for (const [against, n, when] of [['year', 12, '작년 같은 달'], ['month', 1, '앞 달']] as const) {
        const lines = talkAgain(BOOK, ITEMS, againPair(BOOK, month, against, win))
        const [now, ago] = [returned(inMonth(month), win), returned(inMonth(back(month, n)), win)]
        const diff = now.back - ago.back
        const [r1, r0] = [now.back / now.fresh, ago.back / ago.fresh]
        const parts = split([((now.fresh - ago.fresh) * (r0 + r1)) / 2, ((r1 - r0) * (now.fresh + ago.fresh)) / 2], diff)
        const soon = returned(inMonth(month), 7)
        const want = [
          `${month.slice(0, 4)}년 ${Number(month.slice(5))}월 신환 ${comma(now.fresh)}명 가운데 ${comma(now.back)}명${share(now.back, now.fresh)}이 ${win}일 안에 다시 왔어요. ${when}은 ${comma(ago.fresh)}명 가운데 ${comma(ago.back)}명${share(ago.back, ago.fresh)}이에요.`,
          diff === 0
            ? `다시 온 신환은 ${when}과 같은 ${comma(now.back)}명이에요.`
            : `다시 온 신환은 ${when} ${comma(ago.back)}명에서 ${comma(now.back)}명으로 ${comma(Math.abs(diff))}명 ${diff > 0 ? '늘었어요' : '줄었어요'}. 나눠 보면 신환 수 때문에 ${signed(parts[0]!)}, 다시 온 비율 때문에 ${signed(parts[1]!)}이에요.`,
          ...(win === 7 ? [] : [`7일 안에 다시 온 분은 ${comma(soon.back)}명${share(soon.back, soon.fresh)}이에요.`]),
          `처음 온 요일로 보면, ${win === 30 ? '2025년 11월 ~ 2026년 10월' : '2025년 12월 ~ 2026년 11월'}에 처음 온 분이 다시 온 비율은 ${edge(top)}이 가장 높고 ${edge(low)}이 가장 낮아요.`,
        ]
        expect(lines.slice(0, want.length), `${month} ${against}`).toEqual(want)
        // 또 받은 비율이 가장 많이 오르고 내린 처방
        const moved = ITEMS.flatMap(({ key, name }) => {
          const [a, b] = [started(month, key, win), started(back(month, n), key, win)].map(({ starts: s, back: r }) => shown(percent(r, s))) as [number | null, number | null]
          return a === null || b === null ? [] : [{ name, a, b, gap: Math.round((a - b) * 10) / 10 }]
        })
        const [up, down] = [Math.max(0, ...moved.map((one) => one.gap)), Math.min(0, ...moved.map((one) => one.gap))]
        const rest = lines.slice(want.length)
        expect(rest).toHaveLength((up > 0 ? 1 : 0) + (down < 0 ? 1 : 0))
        for (const [value, word] of [[up, '오른'], [down, '내린']] as const) {
          if (value === 0) continue
          const line = rest.find((one) => one.startsWith(`또 받은 비율이 ${when}보다 가장 많이 ${word} 처방: `))!
          const list = moved.filter((one) => one.gap === value).map(({ name, a, b }) => `${name} ${b.toFixed(1)}% → ${a.toFixed(1)}%`)
          expect(line.split('처방: ')[1]!.split('%, ').join('%|').split('|').sort(), `${month} ${against} ${word}`).toEqual(list.sort())
        }
      }
  })
})
