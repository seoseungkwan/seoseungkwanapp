import { addDays } from '@/lib/analytics/dates'
import type { BitAnswer, DemoDb, DemoPatient, DemoVisit, DemoWorld, Row } from '../../types'
import { sunapTargets } from '../money/sunapTargets'
import { calday, calfind } from './calendar'
import { kakaoAnswer } from './kakaoData'
import { cameOf, compact, daysIn } from './share'

// 비트 흉내 contact.targets: 물음(kind)마다 답하는 함수 하나. 도우미가 주는 원본 표 모양 그대로 주고, 명단은 진짜 환자 Worker가 만든다(AC-14005.1)

type Answer = (args: Row, db: DemoDb, w: DemoWorld) => BitAnswer
type Table = string[][]

const text = (value: unknown): BitAnswer => ({ text: JSON.stringify(value) })
const span = (args: Row) => ({ from: String(args.from), to: String(args.to) })
const person = (w: DemoWorld, chart: string): DemoPatient | null => w.patient(chart)
const visitsFrom = (w: DemoWorld, from: string, to: string) => daysIn(from, to < w.today ? to : w.today).flatMap((day) => w.visitsOn(day))

// ── F/U · 정기 주사(원본 표 둘) ─────────────────────────────────

const CHART_HEAD = ['내원번호', '차트번호', '환자명', '증상', '기록날짜']
const PHONE_HEAD = ['차트번호', '휴대폰']
const SHOT_HEAD = ['처방코드', '차트번호', '처방일자', '휴대폰']
/** 주사 처방으로 칠 종류(연골주사 약은 약 처방이다) */
const SHOTS: ReadonlySet<string> = new Set(['injection', 'block', 'drug'])

const noteLines = (w: DemoWorld, visits: readonly DemoVisit[]): Table =>
  visits.flatMap(({ key, date, time, chart, notes }) => notes.map(({ text: line }) => [key, chart, person(w, chart)?.name ?? '', line, `${date} ${time}`]))

/** 최근에 온 분들의 차트 글과 휴대폰. '다음 날짜'는 환자 Worker가 글에서 읽는다 */
export function followupTables(w: DemoWorld, from: string, to: string): { chart: Table; rx: Table } {
  const visits = visitsFrom(w, from, to)
  const phones = [...new Set(visits.map(({ chart }) => chart))].map((chart) => [chart, person(w, chart)?.phone ?? ''])
  return { chart: [CHART_HEAD, ...noteLines(w, visits)], rx: [PHONE_HEAD, ...phones] }
}

/** 주사를 맞은 접수의 차트 글과 처방 줄. codes를 주면 그 처방이 든 접수만 */
export function injectionTables(w: DemoWorld, from: string, to: string, codes?: readonly string[]): { chart: Table; rx: Table } {
  const visits = visitsFrom(w, from, to).filter(({ orders }) => orders.some(({ kind, code }) => SHOTS.has(kind) && (codes?.includes(code) ?? true)))
  const shots = visits.flatMap(({ chart, date, orders }) =>
    orders.filter(({ kind }) => SHOTS.has(kind)).map(({ code }) => [code, chart, compact(date), person(w, chart)?.phone ?? '']),
  )
  return { chart: [CHART_HEAD, ...noteLines(w, visits)], rx: [SHOT_HEAD, ...shots] }
}

/** 내원마다 진료한 원장님(도우미 0.27.0의 끝 두 칸). 명단 · 예정 인원을 원장님별로 나눈다 */
export function followupDoctors(w: DemoWorld, from: string, to: string): { visitDoctors: Table; doctors: Table } {
  return {
    visitDoctors: visitsFrom(w, from, to).map(({ key, chart, date, doctor }) => [key, chart, date, doctor]),
    doctors: w.doctors.map(({ id, name }) => [id, name]),
  }
}

const followup: Answer = (args, _db, w) => {
  const { from, to } = span(args)
  return text({ v: 1, kind: 'followup', from, to, ...followupTables(w, from, to), ...followupDoctors(w, from, to) })
}
const injection: Answer = (args, _db, w) => text({ v: 1, kind: 'injection', ...span(args), ...injectionTables(w, span(args).from, span(args).to) })

// ── 예약 문자 명단 ──────────────────────────────────────────────

const hhmm = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}${String(minutes % 60).padStart(2, '0')}`

/** 비트 예약 대기. 예약 탭의 예약과 같은 분들이다(예약 탭에서 더하고 지운 것도 따라온다) */
const reservation: Answer = (args, db, w) => {
  const { from, to } = span(args)
  const rows = db
    .rows('calendar_appts')
    .filter(({ day }) => String(day) >= from && String(day) <= to)
    .sort((a, b) => String(a.day).localeCompare(String(b.day)) || Number(a.start_min) - Number(b.start_min))
    .map(({ day, start_min: start, name, chart, status, auto }) => {
      const state = status === 'auto' ? auto : status
      const [came, cancelled] = [state === 'came', state === 'cancel']
      const after = chart === null ? undefined : cameOf(w).get(String(chart))?.days.find((one) => one > String(day))
      const phone = chart === null ? '' : (person(w, String(chart))?.phone ?? '')
      return [chart, name, phone, `${compact(String(day))}${hhmm(Number(start))}`, came ? 'WN' : cancelled ? 'CR' : 'WR', cancelled ? 'OC' : null, came ? 1 : 0, after ? compact(after) : null]
    })
  return text({ v: 1, kind: 'reservation', from, to, today: w.today, rows })
}

// ── 장기 미방문 · 마지막 내원 ───────────────────────────────────

const RX_MAX = 20

const rxOf = ({ orders }: DemoVisit) => {
  const codes = new Map(orders.filter(({ kind }) => kind !== 'fee').map(({ code, name }) => [code, name]))
  return [...codes].slice(0, RX_MAX)
}

/** 마지막으로 온 날이 그 기간 안인 분과 그분이 그 기간 첫날부터 온 날 수 */
function lastIn(w: DemoWorld, from: string, to: string) {
  return [...cameOf(w).values()].flatMap(({ chart, days, last }) => (last.date >= from && last.date <= to ? [{ chart, last, count: days.filter((day) => day >= from).length }] : []))
}

const lapsed: Answer = (args, db, w) => {
  const { from, to } = span(args)
  const booked = new Set(db.rows('calendar_appts').flatMap(({ day, chart, status }) => (String(day) >= w.today && status !== 'cancel' ? [chart] : [])))
  const rows = lastIn(w, from, to)
    .filter(({ count }) => count >= 2)
    .map(({ chart, last, count }) => [chart, person(w, chart)?.name ?? null, person(w, chart)?.phone ?? '', compact(last.date), count, booked.has(chart) ? 1 : 0, rxOf(last)])
  return text({ v: 1, kind: 'lapsed', from, to, today: w.today, rows })
}

const lastvisit: Answer = (args, _db, w) => {
  const { from, to } = span(args)
  return text({ v: 1, kind: 'lastvisit', from, to, today: w.today, rows: lastIn(w, from, to).map(({ chart, last, count }) => [chart, compact(last.date), count, rxOf(last)]) })
}

// ── 물음마다 답 ─────────────────────────────────────────────────

/** sunap(수납일지 원본)은 수납일지 묶음(packs/money)이 답한다 — 한 명령은 한 묶음만 등록할 수 있어 여기서 잇는다 */
const TARGETS: Readonly<Record<string, Answer>> = {
  followup,
  injection,
  lapsed,
  reservation,
  sunap: sunapTargets,
  calfind,
  calday,
  lastvisit,
  kakao: kakaoAnswer,
}

export const contactTargets: Answer = (args, db, w) => {
  const kind = String(args.kind)
  return Object.hasOwn(TARGETS, kind) ? TARGETS[kind]!(args, db, w) : { error: 'E-DEMO-NO-ANSWER' }
}

/** 오늘 뒤 처음으로 문 여는 날(내일이 쉬는 날이면 그다음) */
export const nextOpen = (w: DemoWorld): string => {
  for (let ahead = 1; ahead <= 10; ahead++) if (w.isOpen(addDays(w.today, ahead))) return addDays(w.today, ahead)
  return addDays(w.today, 1)
}
