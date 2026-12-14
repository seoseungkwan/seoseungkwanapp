import { makeWorld } from '../../world'
import type { DemoWorld } from '../../types'

// 시험용 작은 의원: 같은 세계에서 환자를 여섯에 한 명만 남긴다. 24달 저장본을 통째로 만드는 시험 · 화면 시험이 빨리 끝난다
export function thinWorld(today: string, one = 6): DemoWorld {
  const w = makeWorld(today)
  const kept = (chart: string) => Number(chart) % one === 0
  const visits = new Map<string, ReturnType<DemoWorld['visitsOn']>>()
  return {
    ...w,
    patients: w.patients.filter((patient) => kept(patient.chart)),
    patient: (chart) => (kept(chart) ? w.patient(chart) : null),
    visitsOn(date) {
      const known = visits.get(date) ?? w.visitsOn(date).filter((visit) => kept(visit.chart))
      visits.set(date, known)
      return known
    },
    apptsOn: (date) => w.apptsOn(date).filter((appt) => kept(appt.chart)),
  }
}
