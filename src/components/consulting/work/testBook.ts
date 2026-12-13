import { vi } from 'vitest'
import { addDays } from '@/lib/analytics/dates'
import { makeSeries } from '@/lib/consulting/fixtures'
import type { Clinic, ClinicInfo, ConsultFile, ConsultNotes, ConsultTask, CostRow, TaskDraft, TaskLog, Visit, VisitDraft } from '@/types/consulting'
import type { ConsultingStore } from '../store'
import { fakeStore, makeTask, makeVisit, NO_NOTES } from '../testStore'

// 업무관리 시험이 쓰는 저장소: 저장 · 지우기가 정말 남아 다시 읽어도 보인다(서버 흉내). 앱 코드에서 부르지 않는다

export const TODAY = '2026-12-13'
export const A: Clinic = { id: 'a', name: '가나정형외과', own: true, region: '부산' }
export const B: Clinic = { id: 'b', name: '다라통증의학과', own: false, region: '경남' }

export function workBook(start: Partial<ConsultNotes> = {}, over: Partial<ConsultingStore> = {}, clinics: Clinic[] = [A, B]) {
  let book: ConsultNotes = { ...NO_NOTES, ...start }
  let count = 0
  const put = <T,>(list: T[], row: T, same: (one: T) => boolean): T[] => (list.some(same) ? list.map((one) => (same(one) ? row : one)) : [row, ...list])
  const saves = {
    saveVisit: vi.fn(async (draft: VisitDraft): Promise<Visit> => {
      const row = makeVisit({ ...draft, id: draft.id ?? `new-v${++count}` })
      book = { ...book, visits: put(book.visits, row, (o) => o.id === row.id) }
      return row
    }),
    saveTask: vi.fn(async (draft: TaskDraft): Promise<ConsultTask> => {
      const row = makeTask({ ...draft, id: draft.id ?? `new-t${++count}` })
      book = { ...book, tasks: put(book.tasks, row, (o) => o.id === row.id) }
      return row
    }),
    addTaskNote: vi.fn(async ({ clinicId, taskId, note }: { clinicId: string; taskId: string; note: string }): Promise<TaskLog> => {
      const row: TaskLog = { id: 900 + ++count, clinicId, taskId, kind: 'note', before: null, after: null, note, at: `${TODAY}T03:00:00Z` }
      book = { ...book, logs: [...book.logs, row] }
      return row
    }),
    uploadFile: vi.fn(async ({ clinicId, taskId, visitId, file }: { clinicId: string; taskId: string | null; visitId: string | null; file: File }): Promise<ConsultFile> => {
      const row: ConsultFile = { id: `new-f${++count}`, clinicId, taskId, visitId, name: file.name, mime: file.type, size: file.size, createdAt: `${TODAY}T03:00:00Z` }
      book = { ...book, files: [row, ...book.files] }
      return row
    }),
    saveInfo: vi.fn(async (info: ClinicInfo) => {
      book = { ...book, infos: put(book.infos, info, (o) => o.id === info.id) }
      return info
    }),
    saveCost: vi.fn(async (cost: CostRow) => {
      book = { ...book, costs: put(book.costs, cost, (o) => o.id === cost.id && o.month === cost.month) }
      return cost
    }),
    deleteVisit: vi.fn(async (id: string) => {
      book = { ...book, visits: book.visits.filter((o) => o.id !== id) }
    }),
    deleteTask: vi.fn(async (id: string) => {
      book = { ...book, tasks: book.tasks.filter((o) => o.id !== id) }
    }),
    deleteFile: vi.fn(async ({ id }: { id: string }) => {
      book = { ...book, files: book.files.filter((o) => o.id !== id) }
    }),
    deleteCost: vi.fn(async (clinicId: string, month: string) => {
      book = { ...book, costs: book.costs.filter((o) => !(o.id === clinicId && o.month === month)) }
    }),
    downloadFile: vi.fn(async () => undefined),
    openImage: vi.fn(async () => 'blob:picture'),
  }
  const store = fakeStore({
    clinics,
    today: TODAY,
    series: (id, from) => makeSeries({ id, from, to: addDays(TODAY, -1), day: () => ({ visits: 100, fresh: 10, revenue: 5_000_000 }) }),
    over: { ...saves, notes: async () => book, ...over },
  })
  return { store, ...saves }
}
