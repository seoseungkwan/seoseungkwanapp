import type { SupabaseClient } from '@supabase/supabase-js'
import { uploadGroupsOf } from '@/components/autoUpload/runUpload'
import { pickSetOf } from '@/components/stats/pickSet'
import { linesOfSaved } from '@/components/stats/snapshot/forSave'
import { groupDefs } from '@/components/stats/treatmentView'
import { INJECTION_DEFAULTS } from '@/lib/patients/injections'
import { readDoctorLines } from '@/lib/storage/doctorLines'
import { loadInjectionSettings } from '@/lib/storage/injectionSettings'
import { loadInventory } from '@/lib/storage/inventory'
import { readRxPicks } from '@/lib/storage/rxPicks'
import { saveSnapshots } from '@/lib/storage/snapshots'
import { listStatsRxGroups } from '@/lib/storage/statsRxGroups'
import { readStayCodes } from '@/lib/storage/stayCodes'
import { loadSunapSettings } from '@/lib/storage/sunap'
import { saveUisPlan } from '@/lib/storage/uisarang'
import { saveUisBook } from '@/lib/storage/uisBooks'
import type { UisKeyClient } from '@/lib/storage/uisKeyClient'
import { saveUisSpans } from '@/lib/storage/uisSpans'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { createStatsWorker } from '@/workers/statsClient'
import type { InjectionItem } from '@/types/patients'
import type { PublishDeps, PublishInputs } from './publish'

// 불러오기 · 올리기에 쓰는 병원 설정 읽기와 저장 자리(spec uis-helper AC-18108.6 · AC-18110.1). 설정과 합계만 오간다. 누를 때만 받는 파일이다

const codeOf = (code: string) => code.trim().toUpperCase()

async function stockCodes(): Promise<string[]> {
  const stock = await loadInventory({ seed: false })
  if (stock === 'failed') throw new Error('재고를 읽지 못함')
  return stock.items.flatMap((item) => item.bitCode ?? [])
}

// 꺼 둔 주사도 넣는다: 켜면 앞 기록부터 보여야 한다
const shotsOf = (items: readonly InjectionItem[]) => items.flatMap((item) => item.codes.map(({ code }) => code))
/** 정기 주사 설정의 코드. 저장한 적이 없으면 환자 탭이 쓰는 기본 주사다(열쇠 답은 줄 없음이 null) */
const injectionCodes = async (client: UisKeyClient | undefined) =>
  client === undefined ? shotsOf(await loadInjectionSettings(supabaseBrowser())) : ((await client.settings()).injectionCodes ?? shotsOf(INJECTION_DEFAULTS))

/** 앱이 쓰는 처방 코드: 처방 묶음(Block · 물리치료 묶음도 이 안) · 고른 처방 · 원장님 만든 줄 · 재고 물품에 이은 코드 · 정기 주사 설정의 코드. 하나라도 못 읽으면 던진다.
 * from = 조용한 쪽(로그인 없음): 열쇠 저장소와 그 설정에 든 재고 코드 */
export async function readPullCodes(from?: { client: UisKeyClient; stockCodes: readonly string[] }): Promise<string[]> {
  const deps = from === undefined ? undefined : { client: from.client }
  const [groups, picks, saved, stock, shots] = await Promise.all([
    listStatsRxGroups(deps),
    readRxPicks(deps),
    readDoctorLines(deps),
    from?.stockCodes ?? stockCodes(),
    injectionCodes(from?.client),
  ])
  const lines = linesOfSaved(saved)
  const codes = [
    ...groupDefs(groups).flatMap((group) => [...group.codes, ...(group.out ?? []), ...(group.cond ?? []).flatMap(({ code, unless }) => [code, ...unless])]),
    ...picks.map((pick) => pick.code),
    ...[...lines.fresh, ...lines.dose].flatMap((line) => line.codes),
    ...stock,
    ...shots,
  ]
  return [...new Set(codes.map(codeOf))].filter((code) => code !== '')
}

export async function readPublishInputs(client: SupabaseClient = supabaseBrowser()): Promise<PublishInputs> {
  const [rows, settings, picks, lines, stay] = await Promise.all([
    listStatsRxGroups({ client }),
    loadSunapSettings(client),
    // 고른 처방을 못 읽으면 '그 달 1회 신환' 칸만 없다(저절로 올리기와 같은 규칙)
    readRxPicks({ client }).then(pickSetOf, () => null),
    readDoctorLines({ client }),
    readStayCodes({ client }),
  ])
  const groups = uploadGroupsOf(rows, settings)
  const stayOf = (kind: 'view' | 'skip') => stay.filter((row) => row.kind === kind).map((row) => row.code)
  return { rx: groups.rx, sunap: groups.sunap, picks, lines: linesOfSaved(lines), stay: { view: stayOf('view'), skip: stayOf('skip') } }
}

/** 같은 브라우저의 다른 탭에서 다른 의원으로 로그인하면 이 탭의 로그인도 바뀐다. 저장하기 바로 앞에 지금 로그인한 의원을 묻고, 처음 의원이 아니면 보내지 않는다 */
async function asClinic<T>(hospitalId: string, save: () => Promise<T>): Promise<T> {
  const { data, error } = await supabaseBrowser().rpc('my_hospital_id')
  if (error !== null || data !== hospitalId) throw new Error('로그인한 의원이 처음과 다름')
  return save()
}

export const publishDeps = (hospitalId: string, attach: PublishDeps['attach']): PublishDeps => ({
  makeWorker: createStatsWorker,
  attach,
  readInputs: () => readPublishInputs(),
  savePlan: (plan) => asClinic(hospitalId, () => saveUisPlan(plan)),
  saveSnapshots: (rows) => asClinic(hospitalId, () => saveSnapshots(rows)),
  saveSpans: (rows) => asClinic(hospitalId, () => saveUisSpans(rows)),
  saveBook: (month, bytes) => asClinic(hospitalId, () => saveUisBook(supabaseBrowser(), hospitalId, month, bytes)),
})

const refused = () => Promise.reject(new Error('열쇠로는 올리지 않음'))
/** 조용한 쪽(로그인 없음): 합계만 열쇠 함수로. 새 엑셀과 고른 기간 저장본은 올리지 않는다(AC-18118.6) */
export const keyPublishDeps = (client: UisKeyClient, attach: PublishDeps['attach']): PublishDeps => ({
  makeWorker: createStatsWorker,
  attach,
  readInputs: () => readPublishInputs(client),
  savePlan: (plan) => saveUisPlan(plan, { client }),
  saveSnapshots: (rows) => saveSnapshots(rows, undefined, { client }),
  saveSpans: refused,
  saveBook: refused,
})
