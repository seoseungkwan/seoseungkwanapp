import { groupKey } from '@/components/stats/treatmentView'
import { compareYmd } from '@/lib/analytics/dates'
import type { InjGroup, InjWeekAskFn, InjWeekPage, InjWeekSaved, InjWeekSaveRow, InjWeekView } from '@/types/injWeek'
import type { StatsRxGroup } from '@/types/rxGroups'

// 치료 현황 저장본 공용 순수 함수(spec inj-save REQ-8202 AC-8202.5~8202.7, design.md §2 · treat-week AC-1906.1). React·저장소 없음.
// 모으기 둘(통계 탭 불러오기·저절로 올리기)이 같은 묶음·같은 장 모으기·같은 줄 모양을 쓰고, 저장본 카드는 savedAsk로 지금 카드 흐름에 답한다.
// 저장본은 묶음마다 따로다(ADR-064): 통계 탭 · 저절로 올리기 모두 저장 묶음 + otherInjGroups(통계 탭은 가장 새 13달, 저절로 올리기는 최근 3달 — tab-save-all)

export const INJ_SAVE_MAX_BYTES = 65_536 // 표 check와 같은 한도(jsonbBytes로 잼)
export const TAB_SAVE_MONTHS = 13 // 통계 탭 한 번에 저장하는 가장 새 달 수

// 저장 묶음 줄(inj-group AC-8302.3): 처방이 든 묶음 가운데 id === chosen, 없으면(null·지워짐·처방 빔) 기본 규칙
// (inj-week AC-8402.2와 같음 — 이름에 '주사'가 든 첫 묶음, 없으면 처방이 든 첫 묶음), 없으면 null
export function injGroupChoice(groups: readonly StatsRxGroup[], chosen: string | null): StatsRxGroup | null {
  const choices = groups.filter((group) => group.codes.length > 0)
  const picked = chosen === null ? undefined : choices.find((group) => group.id === chosen)
  return picked ?? choices.find((group) => group.name.includes('주사')) ?? choices[0] ?? null
}

// 저장 묶음의 { key: groupKey(codes, 묶음), name }, 없으면 null
export function saveInjGroup(groups: readonly StatsRxGroup[], chosen: string | null): InjGroup | null {
  const group = injGroupChoice(groups, chosen)
  return group === null ? null : { key: groupKey(group.codes, group), name: group.name }
}

// 기본 주사 묶음 = 고른 묶음이 없을 때의 저장 묶음(inj-save 동작 그대로)
export function defaultInjGroup(groups: readonly StatsRxGroup[]): InjGroup | null {
  return saveInjGroup(groups, null)
}

/** 저장 묶음 밖 처방 든 묶음의 { key: groupKey(codes, 묶음), name } — 목록 차례, 열쇠가 같은 묶음은 처음 것만, 저장 묶음 열쇠는 뺌. 저장 묶음이 없으면 [] */
export function otherInjGroups(groups: readonly StatsRxGroup[], chosen: string | null): InjGroup[] {
  const saved = saveInjGroup(groups, chosen)
  if (saved === null) return []
  const seen = new Set([saved.key])
  const others: InjGroup[] = []
  for (const group of groups) {
    if (group.codes.length === 0) continue
    const key = groupKey(group.codes, group)
    if (seen.has(key)) continue
    seen.add(key)
    others.push({ key, name: group.name })
  }
  return others
}

// 장마다 보낼 줄(몸 = 장 + 판 번호 + 묶음 이름). 끝 날 = 그 달 안 불러온 끝 날
export function saveRowsOf(pages: readonly InjWeekPage[], group: InjGroup): InjWeekSaveRow[] {
  return pages.map((page) => ({ month: page.month.month, grp: group.key, loaded_to: page.month.to, page: { v: 1, group: group.name, ...page } }))
}

// 장 모으기(AC-8202.6): newest = 달 목록 없이 한 번 물어 고를 수 있는 달을 받고 가장 새 N달을 새것부터, months = 그 달들.
// 한 달씩 묻고 ready 답의 장만 모은다. alive()가 거짓이면(묻기 앞·답을 받은 뒤) 더 묻지 않고 그 답도 버리고 빈 목록. 묻기 실패는 그대로 던진다
export async function collectInjPages(
  ask: InjWeekAskFn,
  group: string,
  pick: { newest: number } | { months: readonly string[] },
  alive?: () => boolean,
): Promise<InjWeekPage[]> {
  const dead = () => alive?.() === false
  const asked = async (months: readonly string[]): Promise<InjWeekView | null> => {
    if (dead()) return null
    const view = await ask({ months, group })
    return dead() ? null : view
  }

  let months = 'months' in pick ? pick.months : []
  if ('newest' in pick) {
    const first = await asked([])
    if (first === null || first.kind !== 'ready') return []
    months = pick.newest > 0 ? first.available.slice(-pick.newest).reverse() : []
  }

  const pages: InjWeekPage[] = []
  for (const month of months) {
    const view = await asked([month])
    if (view === null) return []
    if (view.kind === 'ready') pages.push(...view.pages)
  }
  return pages
}

// 저장본으로 답하는 묻기(AC-8202.7). 묶음 열쇠는 보지 않는다 — 부르는 쪽이 한 묶음(grp)의 줄만 넘긴다(저장본은 묶음마다, treat-week AC-1907.2).
// available = 저장된 달(오래된 차례), range = 첫 달 1일 ~ 가장 늦은 끝 날, 장 = 묻은 달 가운데 저장된 달(묻은 차례).
// 달 목록이 비면 기본 달 하나 = 말일까지 저장된 가장 새 달, 없으면 가장 새 달. 줄이 없으면 none(카드는 줄 0이면 묻지 않는다)
export function savedAsk(rows: readonly InjWeekSaved[]): InjWeekAskFn {
  const sorted = [...rows].sort((a, b) => compareYmd(a.month, b.month))
  const byMonth = new Map(sorted.map((row) => [row.month, row.page]))
  const oldest = sorted[0]
  const newest = sorted[sorted.length - 1]
  if (oldest === undefined || newest === undefined) return async () => ({ kind: 'none' })
  const range = { from: `${oldest.month}-01`, to: sorted.map((row) => row.page.month.to).reduce((a, b) => (compareYmd(b, a) > 0 ? b : a)) }
  const fallback = sorted.findLast((row) => row.page.month.to === row.page.month.last) ?? newest
  return async ({ months }) => {
    const wanted = months.length > 0 ? months : [fallback.month]
    return { kind: 'ready', range: { ...range }, available: [...byMonth.keys()], pages: wanted.flatMap((month) => byMonth.get(month) ?? []) }
  }
}
