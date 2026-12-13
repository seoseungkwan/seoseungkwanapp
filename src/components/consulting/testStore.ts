import { makeFacts } from '@/lib/consulting/fixtures'
import type { ConsultRead } from '@/lib/storage/consulting'
import type { Clinic, ClinicFacts, ClinicSeries, ConsultNotes, ConsultTask, MonthBoard, Visit } from '@/types/consulting'
import type { ConsultingStore } from './store'

// 시험과 화면 확인 하네스가 쓰는 가짜 저장소(앱 코드에서 부르지 않는다). 숫자는 모두 지어낸 것이다

export const NO_NOTES: ConsultNotes = { infos: [], costs: [], visits: [], tasks: [], logs: [], savings: [], files: [], scenarios: [], reports: [] }

export type FakeStore = {
  clinics: Clinic[]
  today: string
  series: (id: string, from: string, to: string) => ClinicSeries
  facts?: (id: string) => ClinicFacts
  months?: (id: string) => MonthBoard[]
  notes?: ConsultNotes
  /** 못 읽는 의원 */
  broken?: readonly string[]
  /** 못 읽는 까닭이 '함수 없음' */
  missing?: boolean
  /** 끝나지 않는 읽기 */
  hold?: boolean
  over?: Partial<ConsultingStore>
}

const no = () => Promise.reject(new Error('시험에서 부르지 않는 저장소 함수'))

export function fakeStore({ clinics, series, facts = (id) => makeFacts({ id }), months = () => [], notes = NO_NOTES, broken = [], missing = false, hold = false, over = {} }: FakeStore): ConsultingStore {
  const many = async <T>(ids: readonly string[], make: (id: string) => T): Promise<ConsultRead<T>> => {
    if (hold) await new Promise(() => undefined)
    const failed = ids.filter((id) => broken.includes(id))
    return { ok: Object.fromEntries(ids.filter((id) => !failed.includes(id)).map((id) => [id, make(id)])), failed, code: failed.length ? 'E-CONSULT-READ' : null, missing: failed.length > 0 && missing }
  }
  return {
    clinics: async () => clinics,
    series: (ids, from, to) => many(ids, (id) => series(id, from, to)),
    facts: (ids) => many(ids, facts),
    months: (ids) => many(ids, months),
    notes: async () => notes,
    board: async () => [], inj: async () => [], slots: async () => [], report: no,
    cards: { admin: no, compare: no, snapshot: no },
    saveInfo: no, saveCost: no, deleteCost: no, saveVisit: no, deleteVisit: no, saveTask: no, deleteTask: no, addTaskNote: no, saveSaving: no, deleteSaving: no,
    saveScenario: no, deleteScenario: no, saveReport: no, deleteReport: no, uploadFile: no, deleteFile: no, downloadFile: no, openImage: no,
    ...over,
  }
}

export const makeTask = (over: Partial<ConsultTask> = {}): ConsultTask => ({
  id: 't1', clinicId: 'a', visitId: null, kind: 'task', category: 'other', title: '과제', detail: null, owner: null, priority: 'mid', due: null, status: 'open', doneOn: null,
  metric: null, target: null, startedOn: null, verdict: null, verdictNote: null, shared: false, createdAt: '2026-12-01T00:00:00Z', updatedAt: '2026-12-01T00:00:00Z', ...over,
})

export const makeVisit = (over: Partial<Visit> = {}): Visit => ({
  id: 'v1', clinicId: 'a', kind: 'visit', status: 'done', day: '2026-12-01', nextDay: null, title: '방문', attendee: null, summary: null, requests: null, state: null, createdAt: '2026-12-01T00:00:00Z', ...over,
})
