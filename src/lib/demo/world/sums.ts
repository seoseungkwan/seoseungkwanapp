import { addMonths, eachDay, monthOf } from '@/lib/analytics/dates'
import type { DemoDoctor, DemoOrderKind, DemoVisit, DemoWorld } from '../types'

// 묶음들이 함께 쓰는 세기. 같은 접수에서 세니 화면끼리 숫자가 맞는다(AC-14006.3)

/** a일부터 b일까지의 접수(날짜 · 시각 차례) */
export function visitsIn(w: DemoWorld, a: string, b: string): DemoVisit[] {
  const from = a < w.from ? w.from : a
  const to = b > w.today ? w.today : b
  return from > to ? [] : eachDay({ from, to }).flatMap((day) => w.visitsOn(day))
}

/** 자료가 있는 달(오래된 것부터, 마지막이 이번 달) */
export function worldMonths(w: DemoWorld): string[] {
  const months = []
  for (let month = monthOf(w.from); month <= monthOf(w.today); month = addMonths(month, 1)) months.push(month)
  return months
}

export type DemoSum = {
  visits: number
  /** 서로 다른 환자 수(달끼리 더하면 겹친다) */
  patients: number
  new: number
  first90: number
  return: number
  total: number
  claim: number
  patientPay: number
  covered: number
  noncovered: number
  cash: number
  card: number
  transfer: number
  unpaid: number
}

export function sumVisits(visits: readonly DemoVisit[]): DemoSum {
  const sum: DemoSum = { visits: visits.length, patients: new Set(visits.map((v) => v.chart)).size, new: 0, first90: 0, return: 0, total: 0, claim: 0, patientPay: 0, covered: 0, noncovered: 0, cash: 0, card: 0, transfer: 0, unpaid: 0 }
  for (const v of visits) {
    sum[v.kind]++
    sum.total += v.total
    sum.claim += v.claim
    sum.patientPay += v.patientPay
    for (const way of ['cash', 'card', 'transfer', 'unpaid'] as const) sum[way] += v.pay[way]
    for (const item of v.orders) sum[item.covered ? 'covered' : 'noncovered'] += item.amount
  }
  return sum
}

export const sumByDoctor = (w: DemoWorld, visits: readonly DemoVisit[]): { doctor: DemoDoctor; sum: DemoSum }[] =>
  w.doctors.map((doctor) => ({ doctor, sum: sumVisits(visits.filter((v) => v.doctor === doctor.id)) }))

export type DemoCodeSum = { code: string; name: string; kind: DemoOrderKind; visits: number; qty: number; amount: number }

/** 처방마다 낸 접수 수 · 횟수 · 금액(금액이 큰 것부터) */
export function sumByCode(visits: readonly DemoVisit[]): DemoCodeSum[] {
  const map = new Map<string, DemoCodeSum>()
  for (const v of visits) {
    for (const item of v.orders) {
      const row = map.get(item.code) ?? { code: item.code, name: item.name, kind: item.kind, visits: 0, qty: 0, amount: 0 }
      row.visits++
      row.qty += item.qty * item.days
      row.amount += item.amount
      map.set(item.code, row)
    }
  }
  return [...map.values()].sort((a, b) => b.amount - a.amount || b.visits - a.visits || a.code.localeCompare(b.code))
}
