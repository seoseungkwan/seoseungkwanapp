import { uploadGroupsOf } from '@/components/autoUpload/runUpload'
import { pickSetOf } from '@/components/stats/pickSet'
import { linesOfSaved } from '@/components/stats/snapshot/forSave'
import { groupDefs } from '@/components/stats/treatmentView'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { loadInventory } from '@/lib/storage/inventory'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { saveSnapshots } from '@/lib/storage/snapshots'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { readStayCodes } from '@/lib/storage/stayCodes'
import { loadSunapSettings } from '@/lib/storage/sunap'
import { saveUisPlan } from '@/lib/storage/uisarang'
import { saveUisBook } from '@/lib/storage/uisBooks'
import { saveUisSpans } from '@/lib/storage/uisSpans'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { createStatsWorker } from '@/workers/statsClient'
import type { PublishDeps, PublishInputs } from './publish'

// 불러오기 · 올리기에 쓰는 병원 설정 읽기와 저장 자리(spec uis-helper AC-18108.6 · AC-18110.1). 설정과 합계만 오간다. 누를 때만 받는 파일이다

const codeOf = (code: string) => code.trim().toUpperCase()

/** 앱이 쓰는 처방 코드: 처방 묶음(Block · 물리치료 묶음도 이 안) · 고른 처방 · 원장님 만든 줄 · 재고 물품에 이은 코드. 하나라도 못 읽으면 던진다 */
export async function readPullCodes(): Promise<string[]> {
  const [groups, picks, saved, stock] = await Promise.all([listStatsRxGroups(), readRxPicks(), readDoctorLines(), loadInventory({ seed: false })])
  if (stock === 'failed') throw new Error('재고를 읽지 못함')
  const lines = linesOfSaved(saved)
  const codes = [
    ...groupDefs(groups).flatMap((group) => [...group.codes, ...(group.out ?? []), ...(group.cond ?? []).flatMap(({ code, unless }) => [code, ...unless])]),
    ...picks.map((pick) => pick.code),
    ...[...lines.fresh, ...lines.dose].flatMap((line) => line.codes),
    ...stock.items.flatMap((item) => item.bitCode ?? []),
  ]
  return [...new Set(codes.map(codeOf))].filter((code) => code !== '')
}

export async function readPublishInputs(): Promise<PublishInputs> {
  const [rows, settings, picks, lines, stay] = await Promise.all([
    listStatsRxGroups(),
    loadSunapSettings(supabaseBrowser()),
    // 고른 처방을 못 읽으면 '그 달 1회 신환' 칸만 없다(저절로 올리기와 같은 규칙)
    readRxPicks().then(pickSetOf, () => null),
    readDoctorLines(),
    readStayCodes(),
  ])
  const groups = uploadGroupsOf(rows, settings)
  const stayOf = (kind: 'view' | 'skip') => stay.filter((row) => row.kind === kind).map((row) => row.code)
  return { rx: groups.rx, sunap: groups.sunap, picks, lines: linesOfSaved(lines), stay: { view: stayOf('view'), skip: stayOf('skip') } }
}

export const publishDeps = (hospitalId: string, attach: PublishDeps['attach']): PublishDeps => ({
  makeWorker: createStatsWorker,
  attach,
  readInputs: readPublishInputs,
  savePlan: (plan) => saveUisPlan(plan),
  saveSnapshots: (rows) => saveSnapshots(rows),
  saveSpans: (rows) => saveUisSpans(supabaseBrowser(), rows),
  saveBook: (month, bytes) => saveUisBook(supabaseBrowser(), hospitalId, month, bytes),
})
