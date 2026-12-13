import { todayInKorea } from '@/lib/analytics/dates'
import { SAM_CODE, SAM_DX } from '@/lib/storage/samSettings'
import type { Grade } from '@/types/precheck'
import type { SamFolderView, SamFound, SamGroup, SamHit, SamKind, SamPair, SamResult } from '@/types/sam'
import { GRADES, topGrade } from '../rows/grade'
import type { LaneWhy } from './samLane'

// SAM점검 화면의 셈(specs/sam-check REQ-13005). 화면 메모리에서만 거르고 센다

export type SamFilter = { kind: SamKind | null; name: string }
export const ALL: SamFilter = { kind: null, name: '' }

/** 고른 보험 · 이름만 남긴 묶음. 수 · 금액 · 등급 · 차례를 남은 명세서로 다시 정한다 */
export function shownGroups(result: SamResult, { kind, name }: SamFilter): SamGroup[] {
  const query = name.trim()
  const rank = (grade: Grade) => GRADES.indexOf(grade)
  return result.groups
    .flatMap((group) => {
      const hits = group.hits.filter((hit) => {
        const claim = result.claims[hit.claim]
        return (!kind || claim.kind === kind) && claim.name.includes(query)
      })
      const grade = GRADES.find((item) => hits.some((hit) => hit.grade === item))
      return grade ? [{ ...group, hits, grade, amt: hits.reduce((sum, hit) => sum + hit.amt, 0) }] : []
    })
    .sort((a, b) => rank(a.grade) - rank(b.grade) || b.amt - a.amt)
}

/** 위 숫자 넷. 명세서는 가장 높은 등급으로 한 번만, 한 처방 줄이 여러 까닭에 걸려도 금액은 한 번만 센다. 명세서 수는 이름으로 거르지 않는다(안 걸린 명세서의 이름은 화면에 없다) */
export function summaryOf(result: SamResult, filter: SamFilter) {
  const hits = shownGroups(result, filter).flatMap((group) => group.hits)
  const byClaim = new Map<string, SamHit[]>()
  for (const hit of hits) byClaim.set(hit.claim, [...(byClaim.get(hit.claim) ?? []), hit])
  const having = (grade: Grade) => [...byClaim.values()].filter((list) => topGrade(list) === grade).length
  const stuck = (claim: string, list: SamHit[]) => result.claims[claim].items.filter((item) => list.some((hit) => hit.codes.includes(item.code))).reduce((sum, item) => sum + item.amt, 0)
  return {
    claims: result.kinds.filter((item) => !filter.kind || item.kind === filter.kind).reduce((sum, item) => sum + item.claims, 0),
    check: having('확인필요'),
    note: having('알림'),
    amt: [...byClaim].reduce((sum, [claim, list]) => sum + stuck(claim, list), 0),
  }
}

/** 사람이 적은 글 → 짝. 점 · 빈칸 · 작은 글자는 고쳐 주고, 모양이 틀린 칸의 이름을 돌려준다 */
export function readPair(code: string, dx: string, mode: SamPair['mode']): SamPair | 'code' | 'dx' {
  const item = code.trim().toUpperCase()
  if (!SAM_CODE.test(item)) return 'code'
  const list = [...new Set(dx.toUpperCase().replaceAll('.', '').split(/[\s,·]+/).filter(Boolean))]
  return list.length && list.every((one) => SAM_DX.test(one)) ? { code: item, dx: list, mode } : 'dx'
}

// ── 이 컴퓨터의 청구 파일(REQ-13007) ─────────────
/** 목록을 못 보이는 까닭 */
export type NoList = LaneWhy | 'nofolder' | 'empty' | 'error'
/** 파일 놓는 자리에 붙이는 한 줄(AC-13007.7) */
export const NO_LIST: Record<NoList, string> = {
  none: '청구 도우미가 켜진 컴퓨터에서는 청구 파일을 저절로 찾아 드려요. 지금은 도우미에 닿지 않아요.',
  old: '청구 도우미가 새 판으로 바뀌면 청구 파일을 저절로 찾아 드려요. 지금은 파일을 직접 골라 주세요.',
  busy: '다른 창에서 청구 도우미를 쓰고 있어 파일을 찾지 못했어요. 그 창을 닫고 다시 찾아 주세요.',
  nofolder: '이 컴퓨터에는 심평원 송신 프로그램 폴더가 없어요. 청구를 보내는 컴퓨터에서 열면 저절로 찾아 드려요.',
  empty: '송신 프로그램 폴더에 청구 파일이 아직 없어요. 청구 프로그램에서 파일을 만든 뒤 다시 찾아 주세요.',
  error: '청구 파일을 찾다가 멈췄어요. 다시 찾거나 파일을 직접 골라 주세요.',
}

/** file이 null이면 잠긴 파일만 남은 줄 */
export type FolderRow = { at: string; file: SamFound | null }
export type FolderGroup = { place: SamFound['place']; title: string; status: string; rows: FolderRow[] }
const PLACES = [
  { place: 'new', title: '아직 안 보낸 파일', status: '보내기 전' },
  { place: 'sent', title: '보낸 파일', status: '보냄' },
  { place: 'kept', title: '보관된 파일', status: '보관됨' },
] as const

/** 자리마다 새것부터. 잠긴 파일은 보낸 파일 사이에 때 차례로 */
export function folderGroups({ files, locked }: SamFolderView): FolderGroup[] {
  return PLACES.map(({ place, title, status }) => {
    const rows: FolderRow[] = files.filter((file) => file.place === place).map((file) => ({ at: file.at, file }))
    if (place === 'sent') rows.push(...locked.map((at) => ({ at, file: null })))
    return { place, title, status, rows: rows.sort((a, b) => b.at.localeCompare(a.at)) }
  }).filter((group) => group.rows.length > 0)
}

/** 만든 때(YYYY-MM-DDTHH:mm) → '오늘 09:41' · '12월 2일 09:52' · 해가 다르면 연도까지 */
export function madeAt(at: string, today = todayInKorea()): string {
  const [day, time] = at.split('T')
  if (day === today) return `오늘 ${time}`
  const [year, month, date] = day.split('-')
  return `${today.startsWith(year) ? '' : `${year}년 `}${Number(month)}월 ${Number(date)}일 ${time}`
}
export const monthName = (month: string | null) => (month ? `${month.slice(0, 4)}년 ${Number(month.slice(4))}월` : '-')
