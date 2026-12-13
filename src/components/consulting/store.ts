import { calendarSlotRows } from '@/components/stats/calendarCounts'
import { REGION_UNKNOWN, regionOf } from '@/lib/admin/region'
import { listViewHospitals } from '@/lib/auth/adminView'
import { readAdminRows } from '@/lib/storage/adminRows'
import { readCompareRows, readSnapshotPart } from '@/lib/storage/compareRows'
import { readClinicBoard, readFacts, readInjWeeks, readMonths, readSeries } from '@/lib/storage/consulting'
import { deleteConsultFile, downloadConsultFile, openConsultImage, uploadConsultFile } from '@/lib/storage/consultingFiles'
import * as notes from '@/lib/storage/consultingNotes'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { Clinic, ClinicInfo, ConsultFile, CostRow, Saving, TaskDraft, VisitDraft } from '@/types/consulting'
import type { SnapshotKey } from '@/types/snapshot'

// 컨설팅 화면이 서버와 주고받는 것 전부(spec consulting, design.md §16). 화면은 이 묶음만 부르고, 시험과 화면 확인 하네스는 가짜를 끼운다.
// 여기에는 셈도 검사도 없다 — lib/storage의 함수를 브라우저 client에 묶을 뿐이다

const db = supabaseBrowser

export const serverStore = {
  clinics: async (): Promise<Clinic[]> =>
    (await listViewHospitals()).map((h) => ({ id: h.hospitalId, name: h.name, own: h.mine, region: regionOf(h.address, h.regionSet ? h.region : undefined) ?? REGION_UNKNOWN })),
  series: (ids: readonly string[], from: string, to: string) => readSeries(db(), ids, from, to),
  facts: (ids: readonly string[], from: string, to: string) => readFacts(db(), ids, from, to),
  months: (ids: readonly string[]) => readMonths(db(), ids),
  notes: () => notes.readNotes(db()),
  /** 한 의원 · 기간 열쇠 하나의 통계 저장본(원장님별 · 치료별 나눔까지) */
  board: (id: string, key: SnapshotKey) => readClinicBoard(db(), id, key),
  /** 통계 카드 자료의 나머지 읽기(의원 비교와 같은 함수 셋) */
  cards: { admin: readAdminRows, compare: readCompareRows, snapshot: readSnapshotPart },
  inj: (id: string) => readInjWeeks(db(), id),
  /** 예약 한 건마다 이름 · 차트번호 없는 줄 + 다시 예약 표시 */
  slots: async (id: string, from: string, to: string) => calendarSlotRows(await readAdminRows('calendar_slots', [id], from, to)),
  report: (id: string) => notes.readReport(db(), id),

  saveInfo: (info: ClinicInfo) => notes.saveInfo(db(), info),
  saveCost: (cost: CostRow) => notes.saveCost(db(), cost),
  deleteCost: (clinicId: string, month: string) => notes.deleteCost(db(), clinicId, month),
  saveVisit: (draft: VisitDraft) => notes.saveVisit(db(), draft),
  deleteVisit: (id: string) => notes.deleteVisit(db(), id),
  saveTask: (draft: TaskDraft) => notes.saveTask(db(), draft),
  deleteTask: (id: string) => notes.deleteTask(db(), id),
  addTaskNote: (note: { clinicId: string; taskId: string; note: string }) => notes.addTaskNote(db(), note),
  saveSaving: (saving: Saving) => notes.saveSaving(db(), saving),
  deleteSaving: (taskId: string, month: string) => notes.deleteSaving(db(), taskId, month),
  saveScenario: (draft: notes.ScenarioDraft) => notes.saveScenario(db(), draft),
  deleteScenario: (id: string) => notes.deleteScenario(db(), id),
  saveReport: (draft: notes.ReportDraft) => notes.saveReport(db(), draft),
  deleteReport: (id: string) => notes.deleteReport(db(), id),

  uploadFile: (input: { clinicId: string; taskId: string | null; visitId: string | null; file: File }) => uploadConsultFile(db(), input),
  deleteFile: (file: Pick<ConsultFile, 'id'>) => deleteConsultFile(db(), file),
  downloadFile: (file: Pick<ConsultFile, 'id' | 'name'>) => downloadConsultFile(db(), file),
  /** 그림 파일 → Blob 주소. 다 쓰면 부른 쪽이 URL.revokeObjectURL */
  openImage: (file: Pick<ConsultFile, 'id' | 'mime'>) => openConsultImage(db(), file),
}
export type ConsultingStore = typeof serverStore
