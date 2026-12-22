import { uploadGroupsOf, type UploadAccess, type UploadGroups } from '@/components/autoUpload/runUpload'
import { pickSetOf } from '@/components/stats/pickSet'
import { withDeskQty } from '@/lib/storage/autoUpload'
import { deskClaimUpload, deskReportUpload, readDeskCoverage, readDeskSalesMarks, readDeskStatsMarks, readDeskUploadPlan } from '@/lib/storage/deskUpload'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { readInjGroupChoice } from '@/lib/storage/injGroup'
import { readInjWeekMarks, saveInjWeeks } from '@/lib/storage/injWeeks'
import type { KeyClient } from '@/lib/storage/keyClient'
import { createRevenueStore } from '@/lib/storage/revenue'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { readSnapshotMarks, saveSnapshots } from '@/lib/storage/snapshots'
import { saveStats } from '@/lib/storage/stats'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { readStayCodes } from '@/lib/storage/stayCodes'
import { loadSunapSettings } from '@/lib/storage/sunap'

// 조용한 쪽의 올리기 길 (specs/quiet-upload REQ-18205). AutoUpload의 데스크 길과 같은 함수를 열쇠 클라이언트로 돌린다.
// 예약은 읽지 않는다(열쇠로 환자 차트번호를 꺼내지 않는다): 예약 탭을 안 쓰는 병원은 예약 없이 센 값이 그대로 맞고,
// 쓰는 병원은 통째 저장 칸을 비워 그 일을 로그인한 PC의 저절로 올리기에 남긴다(AC-18205.6)

export async function keyAccess(client: KeyClient): Promise<{ access: UploadAccess; readGroups: () => Promise<UploadGroups> }> {
  const { hasAppts } = await client.flags()
  const access: UploadAccess = {
    readPlan: () => readDeskUploadPlan(client),
    claim: (tab, mark) => deskClaimUpload(tab, mark, client),
    report: (tab, report) => deskReportUpload(tab, report, client),
    readSalesMarks: withDeskQty((from, to) => readDeskSalesMarks(from, to, client), client),
    readCoverage: (range) => readDeskCoverage(range, client),
    readStatsMarks: (from, to) => readDeskStatsMarks(from, to, client),
    saveRevenue: (range, result) => createRevenueStore(client, { desk: true }).saveRange(range, result),
    saveStats: (input) => saveStats(input, { desk: true, client }),
    readInjMarks: (from, to) => readInjWeekMarks(from, to, { desk: true, client }),
    saveInjWeeks: (rows) => saveInjWeeks(rows, { desk: true, client }),
    readStayCodes: () => readStayCodes({ client }),
    readAppts: () => Promise.resolve([]),
    ...(hasAppts
      ? {}
      : {
          readSnapshotMarks: () => readSnapshotMarks({ desk: true }, { client }),
          readDoctorLines: () => readDoctorLines({ client }),
          saveSnapshots: (rows) => saveSnapshots(rows, { desk: true }, { client }),
        }),
  }
  const readGroups = async (): Promise<UploadGroups> => {
    const [rows, settings, inj, picks] = await Promise.all([listStatsRxGroups({ client }), loadSunapSettings(client), readInjGroupChoice({ client }), readRxPicks({ client })])
    return { ...uploadGroupsOf(rows, settings, inj), picks: pickSetOf(picks) }
  }
  return { access, readGroups }
}
