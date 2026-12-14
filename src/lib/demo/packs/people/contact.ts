import { DEFAULT_TEMPLATES } from '@/lib/patientMessages/defaults'
import { RECALL_DEFAULTS } from '@/lib/patients/recall'
import type { RecallHistory } from '@/types/patients'
import { buildFollowup, buildRecall, contactCounts, mergeRecall, withMarks, withRecallMarks } from '@/workers/patients/jobs'
import { followupPlan, recallPlan } from '@/workers/patients/plan'
import type { DemoPack, DemoWorld, Row } from '../../types'
import { apptRows } from './calendar'
import { CLINIC, compact, idOf, minutesOf, nowStamp, once, stampAt } from './share'
import { followupTables, injectionTables, nextOpen } from './targets'

// 환자 탭이 저장하는 것: 그 PC의 완료 표시 · 정기 주사 기록(pc_contact), 문자 문구(message_templates), 대시보드 건수(contact_counts), 정기 주사 설정(injection_settings).
// 처음 값은 진짜 환자 Worker의 계산 함수로 만든다 → 화면이 처음 다시 읽어도 숫자가 바뀌지 않는다(AC-14006.3)

const EMPTY: RecallHistory = { from: null, readThrough: null, records: [] }
/** 처음부터 '연락함' · '보냄'인 줄 수: 내일 F/U · 지난 정기 주사 · 내일 예약 */
const MARKED = { followup: 6, recall: 8, reservation: 5 }

/** 어제까지 쓰던 병원처럼: 정기 주사 기록은 다 읽혀 있고 몇 분은 이미 연락했다 */
const initial = once((w: DemoWorld) => {
  const rules = [...RECALL_DEFAULTS]
  const codes = rules.flatMap((rule) => rule.codes)
  const months = recallPlan(EMPTY, rules, w.today).map((range) => ({ range, ...injectionTables(w, range.from, range.to, codes) }))
  const recall = mergeRecall(EMPTY, months, rules, w.today)
  const followup = buildFollowup(followupPlan(w.today).map(({ from, to }) => followupTables(w, from, to)), {}, w.today)
  const shots = buildRecall(recall, rules, {}, {}, w.today, 0)
  const next = nextOpen(w)
  const tomorrow = followup.rows.filter((row) => row.key.endsWith(`|${next}`))
  const overdue = shots.rows.filter(({ due }) => due <= w.today)
  const booked = apptRows(w).filter(({ day, status }) => day === next && status === 'auto')
  const keys = [
    ...tomorrow.slice(0, MARKED.followup).map(({ key }) => key),
    ...overdue.slice(-MARKED.recall).map(({ key }) => key),
    ...booked.slice(0, MARKED.reservation).map(({ chart, start_min: start }) => `s|${String(chart)}|${compact(next)}${clock(Number(start))}`),
  ]
  const marks = Object.fromEntries(keys.map((key) => [key, w.today]))
  return { store: { v: 1, marks, recall }, counts: contactCounts(withMarks(followup, marks), withRecallMarks(shots, marks), w.today) }
})

const clock = (minutes: number) => `${String(Math.floor(minutes / 60)).padStart(2, '0')}${String(minutes % 60).padStart(2, '0')}`

const HOURS = '월~금 09:00 ~ 19:00 · 토 09:00 ~ 14:00 (점심 13:00 ~ 14:00) · 일요일 휴진'

const templateRows = (w: DemoWorld): Row[] =>
  DEFAULT_TEMPLATES.map(({ kind, name, body, sort_order }, i) => ({
    id: idOf('9', i + 1),
    kind,
    name,
    body: body.replaceAll('병원명 설정 필요', CLINIC.name).replaceAll('전화번호 설정 필요', CLINIC.tel).replaceAll('병원 진료시간 설정 필요', HOURS),
    sort_order,
    updated_at: stampAt(w.today, minutesOf('08:30')),
  }))

export const contact: DemoPack = {
  tables: (w) => ({
    get pc_contact() {
      return [{ id: 'pc', value: initial(w).store }]
    },
    get message_templates() {
      return templateRows(w)
    },
    get contact_counts() {
      return [{ ...initial(w).counts, updated_at: nowStamp() }]
    },
    // 정기 주사를 정하지 않은 병원이다(줄이 없으면 앱의 기본값)
    injection_settings: [],
  }),
  rules: {
    message_templates: { defaults: () => ({ sort_order: 0 }) },
    contact_counts: { key: ['hospital_id'], defaults: () => ({ updated_at: nowStamp() }), touch: ['updated_at'] },
    injection_settings: { key: ['hospital_id'] },
  },
}
