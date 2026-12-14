import { beforeAll, describe, expect, it } from 'vitest'
import { HOLIDAYS } from '@/lib/analytics/holidays'
import { addDays, addMonths, addMonthsToDay, diffDays, eachDay, monthOf, monthRange, weekdayOf } from '@/lib/analytics/dates'
import { createMemoEngine, ourClinicPhrases } from '@/lib/precheck/memo'
import type { LineHint, Visit } from '@/types/precheck'
import { loadTables } from '@/workers/precheck/tables'
import type { DemoVisit, DemoWorld } from '../types'
import { DEMO_CODES, DEMO_NOW, makeWorld, sumByCode, sumByDoctor, sumVisits, visitsIn, worldMonths } from './index'

const TODAY = '2026-12-14' // 월요일
const from = '2024-12-01'

let w: DemoWorld
let all: DemoVisit[]
beforeAll(() => {
  w = makeWorld(TODAY)
  all = visitsIn(w, w.from, w.today)
})

const won = (list: readonly number[]) => list.reduce((sum, n) => sum + n, 0)

describe('AC-14006.2 오늘까지 24달', () => {
  it('AC-14006.2: 24달 전 달의 1일부터 오늘까지 있고 그 밖은 비어 있다', () => {
    expect(w.today).toBe(TODAY)
    expect(w.from).toBe(from)
    expect(worldMonths(w)).toHaveLength(25)
    expect(w.visitsOn('2024-12-02').length).toBeGreaterThan(0)
    expect(w.visitsOn(TODAY).length).toBeGreaterThan(0)
    for (const day of ['2024-11-29', addDays(TODAY, 1), addDays(TODAY, 30)]) expect(w.visitsOn(day)).toEqual([])
  })

  it('AC-14006.2: 일요일과 공휴일은 쉰다', () => {
    const closed = eachDay({ from, to: TODAY }).filter((day) => weekdayOf(day) === 7 || HOLIDAYS.includes(day) || day === '2024-12-25')
    expect(closed.length).toBeGreaterThan(110)
    for (const day of closed) {
      expect(w.isOpen(day)).toBe(false)
      expect(w.visitsOn(day)).toEqual([])
    }
    for (const day of eachDay({ from, to: addDays(TODAY, -1) })) if (!closed.includes(day)) expect([day, w.visitsOn(day).length > 0]).toEqual([day, true])
  })

  it('AC-14006.2: 같은 날 열면 늘 같고, 날을 부르는 차례가 달라도 같다', () => {
    const days = ['2025-03-12', '2026-11-28', TODAY, '2024-12-02', '2026-12-11', '2025-08-20']
    const a = makeWorld(TODAY)
    const b = makeWorld(TODAY)
    const early = Object.fromEntries(days.map((day) => [day, [a.visitsOn(day), a.apptsOn(day)]]))
    const late = Object.fromEntries([...days].reverse().map((day) => [day, [b.visitsOn(day), b.apptsOn(day)]]))
    for (const day of days) {
      expect(late[day]).toEqual(early[day])
      expect(early[day]![0]).toEqual(w.visitsOn(day)) // 모든 날을 먼저 부른 세계와도 같다
    }
    expect(b.patients).toEqual(a.patients)
    expect(a.visitsOn('2025-03-12')).toBe(a.visitsOn('2025-03-12')) // 한 번 만든 날은 다시 만들지 않는다
  })

  it('AC-14006.2: 같은 달 안에서 하루 지나도 지난 숫자는 그대로다', () => {
    const next = makeWorld(addDays(TODAY, 1))
    for (const day of ['2025-06-11', '2026-11-30', '2026-12-12']) {
      expect(sumVisits(next.visitsOn(day))).toEqual(sumVisits(w.visitsOn(day)))
    }
    const now = w.visitsOn(TODAY)
    expect(next.visitsOn(TODAY).slice(0, now.length).map((v) => v.chart)).toEqual(now.map((v) => v.chart))
  })

  it('AC-14006.2: 오늘은 낮 3시 무렵까지 온 사람만 있다', () => {
    const now = w.visitsOn(TODAY)
    expect(now.every((v) => v.time <= DEMO_NOW)).toBe(true)
    expect(now.length).toBeGreaterThan(35)
    expect(now.length).toBeLessThan(90)
    expect(w.visitsOn('2026-12-11').some((v) => v.time > '17:00')).toBe(true)
  })

  it('AC-14006.2: 일요일에 열면 오늘은 비고 토요일까지 있다', () => {
    const sunday = makeWorld('2026-12-13')
    expect(sunday.visitsOn('2026-12-13')).toEqual([])
    expect(sunday.visitsOn('2026-12-12').length).toBeGreaterThan(50)
  })

  it('AC-14006.2: 만드는 데 1초가 안 걸린다', () => {
    const times = [1, 2, 3, 4, 5].map(() => {
      const start = performance.now()
      makeWorld(TODAY)
      return performance.now() - start
    })
    expect(Math.min(...times)).toBeLessThan(1000)
  })
})

describe('AC-14006.3 한 줄기 숫자', () => {
  it('AC-14006.3: 접수마다 총진료비 = 처방 합 = 본인부담 + 청구액, 수납 넷의 합 = 본인부담', () => {
    const wrong = all.filter((v) => {
      const money = [v.total, v.patientPay, v.claim, ...Object.values(v.pay), ...v.orders.map((o) => o.amount)]
      const { insurance } = w.patient(v.chart)!
      return !(
        money.every((n) => Number.isInteger(n) && n >= 0) &&
        won(v.orders.map((o) => o.amount)) === v.total &&
        v.patientPay + v.claim === v.total &&
        won(Object.values(v.pay)) === v.patientPay &&
        // 비급여는 모두 환자가 낸다 → 청구액은 급여 안이다
        won(v.orders.filter((o) => !o.covered).map((o) => o.amount)) <= v.patientPay &&
        (v.patientPay === 0 || (insurance !== '자동차보험' && insurance !== '산재')) &&
        (v.claim === 0 || insurance !== '일반')
      )
    })
    expect(wrong).toEqual([])
  })

  it('AC-14006.3: 신환 · 90일초진 · 재진이 환자의 처음 온 날과 앞 내원에 맞는다', () => {
    const last = new Map<string, string>()
    const wrong = all.filter((v) => {
      const { firstDate } = w.patient(v.chart)!
      const before = last.get(v.chart)
      last.set(v.chart, v.date)
      const apart = before === undefined || (before < v.date && (v.kind === 'first90') === diffDays(before, v.date) > 90)
      return !(firstDate <= v.date && (v.kind === 'new') === (firstDate === v.date) && apart)
    })
    expect(wrong).toEqual([])
    expect(last.size).toBe(w.patients.length) // 온 적 없는 환자는 명단에 없다
  })

  it('AC-14006.3: 열쇠는 겹치지 않고 시각 차례다', () => {
    expect(new Set(all.map((v) => v.key)).size).toBe(all.length)
    expect(new Set(w.patients.map((p) => p.chart)).size).toBe(w.patients.length)
    for (const day of ['2026-12-11', '2025-05-07']) {
      const list = w.visitsOn(day)
      expect(list.map((v) => v.time)).toEqual(list.map((v) => v.time).sort())
      expect(list.every((v) => v.date === day && /^\d\d:\d\d$/.test(v.time))).toBe(true)
    }
  })

  it('AC-14006.3: 모으는 함수가 날 · 달 · 원장님 · 처방 어느 쪽으로 세어도 같다', () => {
    const whole = sumVisits(all)
    const months = worldMonths(w).map((month) => sumVisits(visitsIn(w, monthRange(month).from, monthRange(month).to)))
    const doctors = sumByDoctor(w, all)
    for (const key of ['visits', 'new', 'first90', 'return', 'total', 'claim', 'patientPay', 'covered', 'noncovered', 'cash', 'card', 'transfer', 'unpaid'] as const) {
      expect([key, won(months.map((m) => m[key]))]).toEqual([key, whole[key]])
      expect([key, won(doctors.map((d) => d.sum[key]))]).toEqual([key, whole[key]])
    }
    expect(whole.visits).toBe(all.length)
    expect(whole.patients).toBe(w.patients.length)
    expect(whole.new + whole.first90 + whole.return).toBe(whole.visits)
    expect(whole.covered + whole.noncovered).toBe(whole.total)
    expect(won(sumByCode(all).map((c) => c.amount))).toBe(whole.total)
  })
})

describe('AC-14006.2 그럴듯한 의원', () => {
  it('AC-14006.2: 하루 60~110명이고 토요일은 적다', () => {
    const open = eachDay({ from, to: addDays(TODAY, -1) }).filter((day) => w.isOpen(day))
    const counts = open.map((day) => w.visitsOn(day).length)
    expect(Math.min(...counts)).toBeGreaterThanOrEqual(60)
    expect(Math.max(...counts)).toBeLessThanOrEqual(110)
    const mean = (days: string[]) => won(days.map((day) => w.visitsOn(day).length)) / days.length
    const sat = mean(open.filter((day) => weekdayOf(day) === 6))
    const mon = mean(open.filter((day) => weekdayOf(day) === 1))
    const rest = mean(open.filter((day) => [2, 3, 4, 5].includes(weekdayOf(day))))
    expect(sat).toBeLessThan(rest - 10)
    expect(mon).toBeGreaterThan(rest)
  })

  it('AC-14006.2: 환자 6,000명 안팎, 신환 8~12%, 90일초진이 있다', () => {
    expect(w.patients.length).toBeGreaterThan(5000)
    expect(w.patients.length).toBeLessThan(7000)
    const s = sumVisits(all)
    expect(s.new / s.visits).toBeGreaterThan(0.08)
    expect(s.new / s.visits).toBeLessThan(0.12)
    expect(s.first90 / s.visits).toBeGreaterThan(0.02)
    expect(s.first90 / s.visits).toBeLessThan(0.1)
  })

  it('AC-14006.2: 천천히 자라고 지난달 신환이 그 전달보다 많다(어느 달에 열어도)', () => {
    const ofMonth = (world: DemoWorld, month: string) => sumVisits(visitsIn(world, monthRange(month).from, monthRange(month).to))
    const yearAgo = ofMonth(w, '2025-11')
    const last = ofMonth(w, '2026-11')
    expect(last.visits).toBeGreaterThan(yearAgo.visits)
    expect(last.total).toBeGreaterThan(yearAgo.total)
    for (const today of [TODAY, '2026-03-10', '2027-03-05', '2026-10-20']) {
      const world = today === TODAY ? w : makeWorld(today)
      const month = addMonths(monthOf(today), -1)
      expect([today, ofMonth(world, month).new > ofMonth(world, addMonths(month, -1)).new]).toEqual([today, true])
    }
  })

  it('AC-14006.2: 원장님 셋의 몫이 다르고 모두 진료한다', () => {
    expect(w.doctors.map((d) => d.id)).toEqual(['d1', 'd2', 'd3'])
    const [d1, d2, d3] = sumByDoctor(w, all).map((d) => d.sum.visits / all.length)
    expect(d1).toBeGreaterThan(d2!)
    expect(d2).toBeGreaterThan(d3!)
    expect(d3).toBeGreaterThan(0.1)
  })

  it('AC-14006.2: 신경차단 주사가 1차 → 2차 → 3차로 이어진다', () => {
    const round = (v: DemoVisit) => v.notes.map((n) => /(\d)차/.exec(n.kind === 'plan' ? n.text : '')?.[1]).find(Boolean)
    const blocks = all.filter((v) => v.orders.some((o) => o.kind === 'block'))
    const n = (k: string) => blocks.filter((v) => round(v) === k).length
    expect(n('1')).toBeGreaterThan(n('2'))
    expect(n('2')).toBeGreaterThan(n('3'))
    expect(n('3')).toBeGreaterThan(300)
  })

  it('AC-14006.2: 도수 · 체외충격파 · 물리치료 · 자동차보험이 있고, 처방과 상병은 웹앱이 아는 것이다', async () => {
    const codes = sumByCode(all)
    const known = new Map(DEMO_CODES.map((c) => [c.code, c]))
    for (const c of codes) expect([c.code, known.get(c.code)?.name]).toEqual([c.code, c.name])
    for (const code of ['AA154', 'AA254', 'MM080', 'LA358', 'LA247', 'KK090', 'KK062', 'A49', '도수', 'ESWT', 'carm1', 'sono1', 'G7202']) {
      expect([code, (codes.find((c) => c.code === code)?.visits ?? 0) > 50]).toEqual([code, true])
    }
    const auto = all.filter((v) => w.patient(v.chart)!.insurance === '자동차보험').length / all.length
    expect(auto).toBeGreaterThan(0.01)
    expect(auto).toBeLessThan(0.09)
    const tables = await loadTables()
    if (!tables.ok) throw new Error(tables.code)
    const { dxFlags } = tables.value
    const incomplete = new Set<string>(dxFlags.I)
    const notMain = new Set<string>(dxFlags.N)
    const dx = new Map(all.flatMap((v) => v.dx.map((d) => [`${d.code}${d.main}`, d] as const)))
    for (const d of dx.values()) {
      expect([d.code, incomplete.has(d.code)]).toEqual([d.code, false])
      if (d.main) expect([d.code, notMain.has(d.code)]).toEqual([d.code, false])
    }
    expect(all.every((v) => v.dx.filter((d) => d.main).length === 1)).toBe(true)
  })
})

describe('AC-14006.3 예약', () => {
  it('AC-14006.3: 다음 예약이 예약 목록에 있고, 온 예약은 그날 접수에 있다', () => {
    const start = addMonthsToDay(TODAY, -12)
    const days = eachDay({ from: start, to: addDays(TODAY, 56) })
    const appts = days.flatMap((day) => w.apptsOn(day))
    expect(new Set(appts.map((a) => a.id)).size).toBe(appts.length)
    const at = new Set(appts.map((a) => `${a.date} ${a.time} ${a.chart} ${a.kind}`))
    const lost = all.filter((v) => v.next && v.next.date >= start && !at.has(`${v.next.date} ${v.next.time} ${v.chart} ${v.next.kind}`))
    expect(lost).toEqual([])
    const wrong = appts.filter((a) => {
      const came = w.visitsOn(a.date).some((v) => v.chart === a.chart)
      const fits = { came, noshow: !came && a.date <= TODAY, planned: !came && a.date >= TODAY, cancelled: !came }[a.state]
      return !(fits && w.isOpen(a.date) && w.patient(a.chart))
    })
    expect(wrong).toEqual([])
    const states = new Set(appts.map((a) => a.state))
    expect([...states].sort()).toEqual(['came', 'cancelled', 'noshow', 'planned'])
    expect(w.apptsOn(addDays(start, -1))).toEqual([])
    expect(w.apptsOn(addDays(TODAY, 57))).toEqual([])
    expect(won(eachDay({ from: addDays(TODAY, 1), to: addDays(TODAY, 7) }).map((day) => w.apptsOn(day).length))).toBeGreaterThan(60)
  })

  it('AC-14006.3: 시행자는 직원 명단에 있고 도수 · 체외충격파 시간이 겹치지 않는다', () => {
    const names = new Set(w.staff.map((s) => s.name))
    expect(names.size).toBe(w.staff.length)
    for (const d of w.doctors) expect(names.has(d.name)).toBe(true)
    for (const day of eachDay({ from: addDays(TODAY, -30), to: addDays(TODAY, 14) })) {
      const busy = new Set<string>()
      for (const a of w.apptsOn(day)) {
        expect(names.has(a.who)).toBe(true)
        expect(a.minutes % 5).toBe(0)
        if (a.kind !== '도수' && a.kind !== '체외충격파') continue
        expect([day, busy.has(`${a.who} ${a.time}`)]).toEqual([day, false])
        busy.add(`${a.who} ${a.time}`)
      }
    }
  })
})

describe('AC-14006.2 청구 점검에 쓰는 글', () => {
  /** 묶음 일꾼이 만들 도우미 답처럼 차트 줄을 잇는다(kind가 머리말이다) */
  const HINT: Record<DemoVisit['notes'][number]['kind'], LineHint> = { subj: 'subj', exam: 'exam', img: 'exam', dx: 'dx', plan: 'plan' }
  const toVisit = (v: DemoVisit): Visit => ({
    key: v.key,
    chart: v.chart,
    date: v.date,
    month: monthOf(v.date),
    name: w.patient(v.chart)!.name,
    lines: v.notes.map((n) => n.text),
    hints: v.notes.map((n) => HINT[n.kind]),
    rx: v.orders.map((o) => ({ code: o.code, name: o.name, qty: o.qty * o.days, benefit: o.covered, pay: o.covered ? '급여' : '비급여' })),
    dx: v.dx.map((d) => ({ c: d.code, n: d.name, m: d.main, s: '', d: 'OS', t: v.date })),
    memosInBit: [],
  })

  it('AC-14006.2: 비트에 든 메모는 거의 다 웹앱이 만드는 글과 같고, 다른 것 · 빈 것이 조금 있다', () => {
    // 병원 설정처럼 메모와 상관없는 처방은 '안 씀'으로 둔다
    const phrases = ourClinicPhrases()
    for (const c of DEMO_CODES) phrases.CODEMAP[c.code] ??= { n: c.name, k: 'skip', rg: null }
    const engine = createMemoEngine(phrases, {} as never)
    const needs = visitsIn(w, '2026-11-01', TODAY).map((v) => ({ v, ours: engine.fullText(toVisit(v)) })).filter((row) => row.ours !== '')
    expect(needs.length).toBeGreaterThan(300)
    const entered = needs.filter(({ v }) => v.memo !== null)
    const same = entered.filter(({ v, ours }) => v.memo === ours).length
    expect(entered.length).toBeGreaterThan(200)
    expect(same / entered.length).toBeGreaterThan(0.85)
    expect(same).toBeLessThan(entered.length) // 메모가 다른 사람
    expect(needs.some(({ ours }) => /\[[^\]]*확인\]/.test(ours))).toBe(true) // 부위가 빠진 차트
    // 오늘 온 사람의 메모는 아직 비트에 없고, 한참 지난 날은 다 들어 있다
    expect(w.visitsOn(TODAY).every((v) => v.memo === null)).toBe(true)
    const old = needs.filter(({ v }) => v.date <= '2026-11-20')
    expect(old.filter(({ v }) => v.memo !== null).length / old.length).toBeGreaterThan(0.9)
  })
})
