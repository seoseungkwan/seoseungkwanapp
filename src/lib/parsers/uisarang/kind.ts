import type { Grid } from '@/types/parse'
import type { UisKind } from '@/types/uisarang'
import { squash } from './cells'
import { CODES_HEAD } from './codes'
import { PAID_HEAD } from './paid'
import { RXLOG_HEAD } from './rxlog'

// 엑셀 종류 알아보기(specs/uisarang-upload design.md §3-1) [환자 자료 구역]. 머리 줄 칸 이름으로만 정한다 — 파일 이름은 보지 않는다.
// 합치기 모드(specs/uis-merge design.md §2-1 · §2-2)는 종류 표가 따로다: 지금 여섯(일일수입통계는 차트번호 칸이 있으면 아님) + 새 셋(처방 기록 · 환자별 수납 · 처방 목록)

/** 머리 줄을 찾는 위쪽 줄 수 */
export const HEADER_SCAN_ROWS = 30

/** 줄을 읽는 종류(예약환자통계 둘은 건너뛴다) */
export type ReadKind = Exclude<UisKind, 'rsv' | 'rsvPatients'>

const KINDS: ReadonlyArray<{ kind: UisKind; need: readonly string[]; not: readonly string[] }> = [
  { kind: 'income', need: ['보험구분', '진료수납액'], not: [] },
  { kind: 'rx', need: ['코드', '처방명칭', '총액'], not: [] },
  { kind: 'visits', need: ['내원일', '인원수', '신규환자'], not: ['차트번호'] },
  { kind: 'visitPatients', need: ['차트번호', '신규환자'], not: ['예약일'] },
  { kind: 'rsv', need: ['예약일', '예약건수'], not: ['차트번호'] },
  { kind: 'rsvPatients', need: ['예약일', '차트번호', '방문여부'], not: [] },
]

/** 종류마다 읽는 칸(design.md §4). 이 칸이 머리 줄에 없거나 둘이면 E-UIS-COLUMN. 그 밖 칸(이름·전화·주소 …)은 읽지 않는다 */
export const READ_COLUMNS: Readonly<Record<ReadKind, readonly string[]>> = {
  income: ['보험구분', '총진료비', '급여총액', '청구액', '진료수납액', '본인부담금', '비급여', '인원계', '현금수납액', '카드수납액'],
  rx: ['코드', '처방명칭', '총투여량', '총액'],
  visits: ['내원일', '인원수', '신규환자'],
  visitPatients: ['차트번호', '주민등록번호', '신규환자'],
}

/** at = 머리 줄 차례(0부터) · header = 칸마다 빈칸을 뺀 이름(이름 없는 칸은 '') */
export type HeaderHit = { kind: UisKind; at: number; header: string[] }

/** 종류 규칙: need = 역할마다 이름 후보(하나라도 있으면 그 역할이 있음, 빈칸을 뺀 이름) · not = 있으면 그 종류가 아닌 칸 */
type KindRule<K extends string> = { kind: K; need: ReadonlyArray<readonly string[]>; not: readonly string[] }

const ruleOf = <K extends string>(kind: K, need: ReadonlyArray<readonly string[]>, not: readonly string[]): KindRule<K> => ({
  kind,
  need: need.map((names) => names.map((name) => squash(name))),
  not: not.map((name) => squash(name)),
})

/** 머리 칸 표(역할 → 후보) → 종류 규칙 */
const headRule = <K extends string, R extends string>(
  kind: K,
  head: { readonly roles: Readonly<Record<R, readonly string[]>>; readonly need: readonly R[]; readonly not: readonly string[] },
): KindRule<K> => ruleOf(kind, head.need.map((role) => head.roles[role]), head.not)

/** 옛 모드 종류 표: 칸 이름 하나가 역할 하나 */
const CLASSIC_RULES: ReadonlyArray<KindRule<UisKind>> = KINDS.map((k) => ruleOf(k.kind, k.need.map((name) => [name]), k.not))

/** 합치기 모드에서 더 알아보는 종류: 처방 기록 · 환자별 수납 · 처방 목록 */
export type MergeKind = UisKind | 'rxlog' | 'paid' | 'codes'
export type MergeHit = { kind: MergeKind; at: number; header: string[] }

/**
 * 합치기 모드 종류 표(design.md §2-2). 지금 여섯은 그대로이고 일일수입통계만 `차트번호` 칸이 있으면 아니다(환자별 수납, AC-11104.1).
 * 새 셋은 TASK-3·4·5의 머리 칸 표 — 처방 기록은 차트 · 코드 역할로 알아보고 날 칸은 읽기가 본다(없으면 E-UIS-RXLOG-SHAPE)
 */
const MERGE_RULES: ReadonlyArray<KindRule<MergeKind>> = [
  ...CLASSIC_RULES.map((rule) => (rule.kind === 'income' ? { ...rule, not: [...rule.not, '차트번호'] } : rule)),
  headRule('rxlog', RXLOG_HEAD),
  headRule('paid', PAID_HEAD),
  headRule('codes', CODES_HEAD),
]

/**
 * 위 30줄 안에서 어느 종류의 꼭 있는 역할을 모두 갖고 없어야 하는 칸은 없는 첫 줄.
 * 한 줄이 두 종류에 맞거나 서로 다른 줄에서 두 종류가 맞으면 null(모름). 같은 종류의 머리 줄이 되풀이되면 첫 줄
 */
function scanHeader<K extends string>(grid: Grid, rules: ReadonlyArray<KindRule<K>>): { kind: K; at: number; header: string[] } | null {
  let hit: { kind: K; at: number; header: string[] } | null = null
  const end = Math.min(grid.length, HEADER_SCAN_ROWS)
  for (let at = 0; at < end; at++) {
    const header = grid[at].map(squash)
    const names = new Set(header)
    const kinds = rules.filter((k) => k.need.every((role) => role.some((name) => names.has(name))) && !k.not.some((name) => names.has(name)))
    if (kinds.length === 0) continue
    if (kinds.length > 1) return null
    if (hit === null) hit = { kind: kinds[0].kind, at, header }
    else if (hit.kind !== kinds[0].kind) return null
  }
  return hit
}

/** 옛 모드(대시보드 칸) 머리 줄 찾기 — 새 종류를 모른다(AC-11105.4) */
export function findHeader(grid: Grid): HeaderHit | null {
  return scanHeader(grid, CLASSIC_RULES)
}

/** 합치기 모드 머리 줄 찾기(AC-11106.1). 합본은 여기서 보지 않는다(Worker가 isHapbon을 먼저 부름) */
export function findMergeHeader(grid: Grid): MergeHit | null {
  return scanHeader(grid, MERGE_RULES)
}

/** 읽는 칸의 자리. 없거나 둘인 칸은 읽는 칸 차례로 columns에(머리 칸 이름만 — 환자 글자가 아니다) */
export function columnIndex(
  header: readonly string[],
  names: readonly string[],
): { ok: true; index: Record<string, number> } | { ok: false; columns: string[] } {
  const index: Record<string, number> = {}
  const columns: string[] = []
  for (const name of names) {
    const at = header.indexOf(name)
    if (at === -1 || header.indexOf(name, at + 1) !== -1) columns.push(name)
    else index[name] = at
  }
  return columns.length > 0 ? { ok: false, columns } : { ok: true, index }
}

/**
 * 합치기 모드 역할 칸(design.md §2-2): 역할 → 칸 자리(없는 역할은 뺌, 이름은 빈칸을 빼고 견줌).
 * 한 역할에 칸이 둘 이상(후보 둘이 함께 · 같은 이름 두 칸)이면 그런 역할 후보에 든 머리 칸 이름(머리 줄 차례, 같은 이름은 한 번)
 */
export function roleIndex<R extends string>(
  header: readonly string[],
  roles: Readonly<Record<R, readonly string[]>>,
): { ok: true; index: Partial<Record<R, number>> } | { ok: false; columns: string[] } {
  const names = header.map((name) => squash(name))
  const index: Partial<Record<R, number>> = {}
  const twice = new Set<string>()
  for (const role of Object.keys(roles) as R[]) {
    const wanted = new Set(roles[role].map((name) => squash(name)))
    const at = names.flatMap((name, i) => (wanted.has(name) ? [i] : []))
    if (at.length === 1) index[role] = at[0]
    else if (at.length > 1) for (const name of wanted) twice.add(name)
  }
  if (twice.size === 0) return { ok: true, index }
  return { ok: false, columns: [...new Set(names.filter((name) => twice.has(name)))] }
}
