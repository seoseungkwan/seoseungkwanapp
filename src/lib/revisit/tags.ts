import type {
  FuParams,
  LapsedParams,
  RecallParams,
  RevisitRxGroup,
  RevisitTagDraft,
  RevisitTagKind,
  RevisitTagRule,
  RxParams,
} from '@/types/revisit'

// 꼬리표 규칙 순수 계산(spec revisit-sync design.md 3-2 tags.ts · AC-9708.2·9708.4·9708.5). 환자 정보 아님 — 이름 · 조건 숫자뿐.
// 서버 검사(revisit_tags_ok: 이름 1~20자 · 빈칸 없음 · kind 넷 · sort 0~99)와 같은 범위를 화면에서 먼저 본다.
// 화면 글은 시안(docs/mockups/revisit-sync) 글 그대로다.

export const TAG_MAX = 10
export const TAG_NAME_MAX = 20
export const TAG_SORT_MAX = 99
const FU_DAYS_MAX = 90
const RECALL_DAYS_MAX = 180
const GROUP_ID_MAX = 64

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/
const SPACE = /\s/

/** 처음 꼬리표 셋 — 서버가 '리비짓 사용'을 처음 켤 때 넣는 값과 같다(design.md 6절 revisit_seed_tags) */
export type RevisitTagSeed = Omit<RevisitTagDraft, 'id'> & { sort: number }

function deepFreeze<T>(value: T): T {
  if (typeof value === 'object' && value !== null) {
    for (const inner of Object.values(value)) deepFreeze(inner)
    Object.freeze(value)
  }
  return value
}

export const DEFAULT_TAGS: readonly RevisitTagSeed[] = deepFreeze<RevisitTagSeed[]>([
  { name: 'F/U', enabled: true, kind: 'fu', params: { split: 'all', days: 30, cond: false }, sort: 0 },
  { name: '정기주사', enabled: true, kind: 'recall', params: { rule: 'all', days: 30, past: false }, sort: 1 },
  { name: '장기미방문', enabled: true, kind: 'lapsed', params: { months: 6 }, sort: 2 },
])

/** 새 꼬리표 처음 값: F/U 예정 · 전체 · 30일 · 조건부 빼기 · 켜짐(AC-9708.5). 이름은 비어 있다(줄에는 '새 꼬리표'로 보임) */
export const NEW_TAG_DRAFT: Readonly<RevisitTagDraft> = deepFreeze<RevisitTagDraft>({
  id: null,
  name: '',
  enabled: true,
  kind: 'fu',
  params: { split: 'all', days: 30, cond: false },
})

/** 편집기 조건 고르기 넷(AC-9708.5, 시안 KINDS) */
export const TAG_KINDS: readonly { kind: RevisitTagKind; title: string; desc: string }[] = deepFreeze<{ kind: RevisitTagKind; title: string; desc: string }[]>([
  { kind: 'fu', title: 'F/U 예정', desc: '원장님이 차트에 쓴 다음 날짜가 다가온 분 · 환자 탭 F/U 명단과 같은 계산' },
  { kind: 'recall', title: '정기 주사', desc: '연골주사 · 비타민D처럼 때마다 맞는 주사의 다음 날이 다가온 분 · 정기 주사 문자 명단과 같은 계산' },
  { kind: 'lapsed', title: '장기 미방문', desc: '마지막 내원 뒤 오래 안 오신 분 · 장기 미방문 명단과 같은 계산(2년이 넘으면 빠져요)' },
  { kind: 'rx', title: '마지막 진료', desc: '마지막 내원 때 고른 처방 묶음(통계 탭 처방 추세 묶음)의 처방이 있었던 분' },
])

/** 세부 고르기 값과 보이는 글(편집기 · 조건 글이 같이 쓴다) */
export const FU_SPLITS: readonly (readonly [FuParams['split'], string])[] = deepFreeze<[FuParams['split'], string][]>([
  ['all', '전체'],
  ['주사', '주사'],
  ['F/U', 'F/U'],
])
export const RECALL_RULES: readonly (readonly [RecallParams['rule'], string])[] = deepFreeze<[RecallParams['rule'], string][]>([
  ['all', '전체'],
  ['cartilage', '연골주사'],
  ['vitamin-d', '비타민D'],
])
export const LAPSED_MONTHS: readonly (readonly [LapsedParams['months'], string])[] = deepFreeze<[LapsedParams['months'], string][]>([
  [1, '1달'],
  [3, '3달'],
  [6, '6달'],
  [12, '1년'],
])

const NAME_TEXT = {
  empty: '꼬리표 이름을 넣어 주세요.',
  space: '띄어쓰기를 넣을 수 없어요. 붙여 써 주세요(예: 장기미방문).',
  long: (n: number) => `${TAG_NAME_MAX}자까지 넣을 수 있어요. 지금 ${n}자예요.`,
  same: '같은 이름의 꼬리표가 이미 있어요.',
} as const

/** 막는 글이 있을 때 [저장] 옆 글(AC-9708.4) */
export const NAME_FIX_HINT = '이름을 고치면 저장할 수 있어요'

const PARAMS_TEXT = {
  fuDays: `1~${FU_DAYS_MAX}일로 넣어 주세요.`,
  recallDays: `1~${RECALL_DAYS_MAX}일로 넣어 주세요.`,
  noGroup: '통계 탭 처방 추세에서 묶음을 먼저 만들어 주세요',
  // 화면 고르기로는 생기지 않는 모양(모르는 구분 · 주사 · 달 · 조건) — 시안에 글이 없어 정함
  again: '조건을 다시 골라 주세요.',
} as const

/** 글자 수(코드 포인트) */
const nameLength = (name: string) => Array.from(name).length
const sameKey = (name: string) => name.trim().toLowerCase()

/**
 * 꼬리표 이름 막는 글(AC-9708.4). 차례: 빈 이름 → 빈칸 글자 → 길이 → 같은 이름(시안 nameErrors 그대로 — 여럿이 함께 나온다).
 * 같은 이름은 앞뒤 빈칸을 뺀 소문자로 견주고, 고치는 자기 줄(selfId)은 뺀다. 막는 글이 없으면 빈 목록
 */
export function nameErrors(name: string, others: readonly Pick<RevisitTagRule, 'id' | 'name'>[], selfId: string | null): string[] {
  const errors: string[] = []
  const key = sameKey(name)
  if (key === '') errors.push(NAME_TEXT.empty)
  if (SPACE.test(name)) errors.push(NAME_TEXT.space)
  const length = nameLength(name)
  if (length > TAG_NAME_MAX) errors.push(NAME_TEXT.long(length))
  if (key !== '' && others.some((t) => t.id !== selfId && sameKey(t.name) === key)) errors.push(NAME_TEXT.same)
  return errors
}

/** 이름 칸 아래 세는 글(AC-9708.4) */
export function nameCountText(name: string): string {
  return `${nameLength(name)} / ${TAG_NAME_MAX}자 · 띄어쓰기 없이 · 리비짓에 이 이름 그대로 생겨요`
}

type Rec = Record<string, unknown>
const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const isDays = (x: unknown, max: number): x is number => Number.isInteger(x) && (x as number) >= 1 && (x as number) <= max
const isOneOf = <T>(list: readonly (readonly [T, string])[], x: unknown): x is T => list.some(([value]) => value === x)
const isGroupId = (x: unknown): x is string => typeof x === 'string' && x.length >= 1 && x.length <= GROUP_ID_MAX

/** 그 조건의 params를 정한 칸만 골라 새로 만든다. 모양이 틀리면 null */
function readParams(kind: unknown, params: unknown): RevisitTagDraft['params'] | null {
  if (!isRecord(params)) return null
  switch (kind) {
    case 'fu': {
      const { split, days, cond } = params
      return isOneOf(FU_SPLITS, split) && isDays(days, FU_DAYS_MAX) && typeof cond === 'boolean' ? { split, days, cond } : null
    }
    case 'recall': {
      const { rule, days, past } = params
      return isOneOf(RECALL_RULES, rule) && isDays(days, RECALL_DAYS_MAX) && typeof past === 'boolean' ? { rule, days, past } : null
    }
    case 'lapsed':
      return isOneOf(LAPSED_MONTHS, params.months) ? { months: params.months } : null
    case 'rx':
      return isGroupId(params.group) ? { group: params.group } : null
    default:
      return null
  }
}

/**
 * 조건 세부 막는 글(편집기 [저장] 막기). 날 수 범위(F/U 1~90 · 정기 주사 1~180) · 처방 묶음 있음.
 * 화면으로는 생기지 않는 틀린 모양(구분 · 주사 · 달 · 참거짓 · 모르는 조건)은 '조건을 다시 골라 주세요.' 하나
 */
export function paramsErrors(kind: RevisitTagKind, params: unknown): string[] {
  if (readParams(kind, params) !== null) return []
  const p = isRecord(params) ? params : {}
  if (kind === 'fu' && isOneOf(FU_SPLITS, p.split) && typeof p.cond === 'boolean') return [PARAMS_TEXT.fuDays]
  if (kind === 'recall' && isOneOf(RECALL_RULES, p.rule) && typeof p.past === 'boolean') return [PARAMS_TEXT.recallDays]
  if (kind === 'rx' && (p.group === undefined || p.group === '')) return [PARAMS_TEXT.noGroup]
  return [PARAMS_TEXT.again]
}

/** 조건을 고를 때의 처음 값(처음 셋과 같은 값, 마지막 진료는 첫 묶음 · 묶음이 없으면 빈 글자) */
export function defaultParams(kind: 'fu', groups: readonly Pick<RevisitRxGroup, 'id'>[]): FuParams
export function defaultParams(kind: 'recall', groups: readonly Pick<RevisitRxGroup, 'id'>[]): RecallParams
export function defaultParams(kind: 'lapsed', groups: readonly Pick<RevisitRxGroup, 'id'>[]): LapsedParams
export function defaultParams(kind: 'rx', groups: readonly Pick<RevisitRxGroup, 'id'>[]): RxParams
export function defaultParams(kind: RevisitTagKind, groups: readonly Pick<RevisitRxGroup, 'id'>[]): RevisitTagDraft['params']
export function defaultParams(kind: RevisitTagKind, groups: readonly Pick<RevisitRxGroup, 'id'>[]): RevisitTagDraft['params'] {
  switch (kind) {
    case 'fu':
      return { split: 'all', days: 30, cond: false }
    case 'recall':
      return { rule: 'all', days: 30, past: false }
    case 'lapsed':
      return { months: 6 }
    case 'rx':
      return { group: groups[0]?.id ?? '' }
  }
}

const isSort = (x: unknown): x is number => Number.isInteger(x) && (x as number) >= 0 && (x as number) <= TAG_SORT_MAX
const isRuleName = (x: unknown): x is string => typeof x === 'string' && x.length > 0 && nameLength(x) <= TAG_NAME_MAX && !SPACE.test(x)

/**
 * 서버 줄(revisit_plan의 tags 한 줄 · revisit_tags 줄) → 꼬리표 규칙. 정한 칸만 골라 새로 만든다.
 * 모르는 kind · 범위 밖 params · id(uuid) · 이름 · 켜기 · sort가 틀리면 null(그 규칙은 빼고 쓴다)
 */
export function readRule(row: unknown): RevisitTagRule | null {
  if (!isRecord(row)) return null
  const { id, name, enabled, sort, kind } = row
  if (typeof id !== 'string' || !UUID.test(id) || !isRuleName(name) || typeof enabled !== 'boolean' || !isSort(sort)) return null
  const params = readParams(kind, row.params)
  if (params === null) return null
  return { id, name, enabled, sort, kind, params } as RevisitTagRule
}

const labelOf = <T>(list: readonly (readonly [T, string])[], value: T): string => list.find(([v]) => v === value)?.[1] ?? String(value)

/** 지운 묶음(못 찾은 묶음) 이름 자리 글(design.md 9절) */
const GONE_GROUP = '(지운 묶음)'

/** 표의 조건 글(시안 condText 그대로 · 9절). 규칙과 편집 중 꼬리표 모두 받는다 */
export function condText(rule: Pick<RevisitTagDraft, 'kind' | 'params'>, groups: readonly Pick<RevisitRxGroup, 'id' | 'name'>[]): string {
  switch (rule.kind) {
    case 'fu': {
      const p = rule.params as FuParams
      return `F/U 예정 · 구분 ${labelOf(FU_SPLITS, p.split)} · 다음 날짜가 ${p.days}일 안${p.cond ? ' · 조건부 포함' : ''}`
    }
    case 'recall': {
      const p = rule.params as RecallParams
      const shot = p.rule === 'all' ? '연골주사 · 비타민D' : labelOf(RECALL_RULES, p.rule)
      return `정기 주사 · ${shot} · 다음 예정일이 ${p.days}일 안${p.past ? ' · 지난 예정 포함' : ''}`
    }
    case 'lapsed':
      return `장기 미방문 · 마지막 내원 뒤 ${labelOf(LAPSED_MONTHS, (rule.params as LapsedParams).months)} 넘음`
    case 'rx': {
      const group = groups.find((g) => g.id === (rule.params as RxParams).group)
      return `마지막 진료 · 처방 묶음 ‘${group?.name ?? GONE_GROUP}’`
    }
  }
}

/** 새 꼬리표 sort: 맨 아래(가장 큰 sort + 1, 비면 0). 서버 범위 99를 넘지 않는다 — 같은 sort는 만든 때 차례로 선다 */
export function nextSort(rules: readonly Pick<RevisitTagRule, 'sort'>[]): number {
  if (rules.length === 0) return 0
  return Math.min(Math.max(...rules.map((r) => r.sort)) + 1, TAG_SORT_MAX)
}
