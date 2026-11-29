import {
  DEFAULT_INTERVAL_CODES,
  DEFAULT_MAIN_CENTRAL_CODES,
  DEFAULT_TWO_SITE_RULES,
  diffPhrases,
  TS_WORDS_FALLBACK,
  type DrugChoice,
  type LearnKind,
  type LearnRule,
  type LearnWait,
  type LearnWhen,
  type MemoCode,
  type PhraseDiffRow,
  type Phrases,
  type PhraseTemplates,
  type ProcedureDrugs,
} from '@/lib/precheck/memo'
import { resting } from '@/lib/precheck/memo/learn'
import { fixedOf, kindKo, PLACE_LABELS, regionKo, REGIONS, SITE_FALLBACK } from './constants'

// 저장 전 비교 표의 줄(memo-settings AC-3007.5). diffPhrases(원본 이름표·memoRules 이름표) 위에서
// 코드 칸(CODEMAP.<코드>.<칸>)·지운 코드·시술별 약·부위 칸·고정 멘트를 쉬운 이름표로 바꾼다.
// 코드 칸 이름표는 AC-3006.2가 diffPhrases에 두라고 했지만 골든 phrases-engine '코드 줄'이 원본 이름표를 보아 화면에서 바꾼다(조정자 합의). 순수 함수다.
// 약 역할 깃발 셋은 '코드 · 역할' 한 줄로(clinic-profile AC-6608.5), 두 사유가 겹칠 때는 고르기 이름으로, 비운 코드 칸은 엔진 기본값으로 보인다(AC-6613.3)
// claim-memo-tune(AC-9402.5·AC-9403.8·AC-9406.4): 레벨 글자 붙여 쓰기는 끔·켬(칸 없음 = 끔), 후보는 '후보: {이름}' 줄, 오늘을 주면 90일 쉰 학습은 꺼짐으로 보인다
// claim-memo-tune(AC-9420.14): 부위로 알아볼 차트 말은 한 줄(줄마다 '{코드들} · {말} → {부위}'), 건초내주사 부위마다 한 줄은 끔·켬(칸 없음 = 끔)

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const compareText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)
const keysOf = (...maps: (Readonly<Record<string, unknown>> | undefined)[]) => [...new Set(maps.flatMap((map) => Object.keys(map ?? {})))].sort(compareText)

/** 약 역할 고르기(clinic-profile AC-6608.5): 'auto' = 세 깃발 없음(보험코드 성분으로), 'none' = 세 깃발 모두 false */
export type RoleChoice = 'auto' | 'steroid' | 'localAnesthetic' | 'cartilage' | 'none'
/** CODEMAP 줄의 역할 깃발(검사 CODE_KEYS에 있다). 둘 넘게 켜져 있으면 이 차례로 앞의 것이다 */
export const ROLE_FLAGS = ['steroid', 'localAnesthetic', 'cartilage'] as const
export const ROLE_OPTIONS: readonly { value: RoleChoice; label: string }[] = [
  { value: 'auto', label: '자동' },
  { value: 'steroid', label: '스테로이드' },
  { value: 'localAnesthetic', label: '마취약' },
  { value: 'cartilage', label: '연골주사' },
  { value: 'none', label: '아님' },
]
/** 코드 줄의 고른 역할: 켜진 깃발 → 그 역할, 셋 다 false → 아님, 그 밖(깃발 없음) → 자동 */
export function roleOf(entry: Partial<Record<(typeof ROLE_FLAGS)[number], unknown>> | undefined): RoleChoice {
  if (!entry) return 'auto'
  const on = ROLE_FLAGS.find((flag) => entry[flag] === true)
  if (on) return on
  return ROLE_FLAGS.every((flag) => entry[flag] === false) ? 'none' : 'auto'
}
/** 역할을 고른 코드 줄: 자동은 세 깃발을 지우고, 아님은 셋 다 false, 그 밖은 그 깃발만 true(나머지는 지운다) */
export function withRole(entry: MemoCode, role: RoleChoice): MemoCode {
  const next: MemoCode = { ...entry }
  for (const flag of ROLE_FLAGS) {
    if (role === 'none') next[flag] = false
    else if (role === flag) next[flag] = true
    else delete next[flag]
  }
  return next
}
const roleLabel = (role: RoleChoice) => ROLE_OPTIONS.find((option) => option.value === role)?.label ?? role
const isRoleFlag = (field: string) => (ROLE_FLAGS as readonly string[]).includes(field)

/** 두 사유가 겹칠 때(TPL.reasonPriority): 값 없음과 원본 기본값 'twoSite'는 같은 '2부위 사유 먼저'다(엔진이 같게 읽는다) */
export const REASON_PRIORITY_OPTIONS: readonly { value: string; label: string }[] = [
  { value: '', label: '2부위 사유 먼저' },
  { value: 'interval', label: '주사 간격 사유 먼저' },
  { value: 'both', label: '둘 다' },
]
const priorityShown = (value: unknown) => (value === undefined || value === 'twoSite' ? REASON_PRIORITY_OPTIONS[0].label : (REASON_PRIORITY_OPTIONS.find((option) => option.value === value)?.label ?? plainShown(value)))

/** 칸이 없으면 엔진이 쓰는 기본값(engineDefaults.ts): 비운 칸은 이 값으로 메모를 만든다 */
const ENGINE_DEFAULTS: Readonly<Record<string, string>> = {
  'TPL.mainCentralCodes': DEFAULT_MAIN_CENTRAL_CODES,
  'TPL.intervalCodes': DEFAULT_INTERVAL_CODES,
  'TPL.twoSiteRules': DEFAULT_TWO_SITE_RULES,
  'TPL.tsWords': TS_WORDS_FALLBACK, // 건초내주사로 알아볼 차트 말(claim-learn AC-9308.4)
}
const tplOf = (tpl: PhraseTemplates, path: string): unknown => (tpl as Record<string, unknown>)[path.slice('TPL.'.length)]

const CODE_FIELDS: Readonly<Record<string, string>> = {
  n: '메모 이름',
  k: '구분',
  rg: '부위',
  memo: '메모 문구',
  add: '빠진 항목 자동 보충',
  cartilage: '연골주사 약',
  cartilageMemo: '연골주사 메모 문구',
  displayName: '비트 등록 이름',
  bitName: '비트 이름',
  bitKind: '비트 종류',
  bitActive: '비트에서 쓰는 코드',
  standardCode: '보험 코드',
  steroid: '스테로이드',
  localAnesthetic: '국소마취제',
  carm: 'C-arm 투시',
  injectionDrug: '주사약',
  pendingReview: '분류 확인 대기',
  templateKey: '시술 이름별 문구 이름',
}

function plainShown(value: unknown): string {
  if (value === undefined) return '(없음)'
  if (value === true) return '켬'
  if (value === false) return '끔'
  if (value === '') return '(빈 칸)'
  return typeof value === 'string' ? value : JSON.stringify(value)
}

function codeShown(field: string, value: unknown): string {
  if (value === undefined) return '(없음)'
  if (field === 'k') return kindKo(value)
  if (field === 'rg') return value === null || value === '' ? '자동' : regionKo(value)
  return plainShown(value)
}

function codeRows(before: Readonly<Record<string, MemoCode>>, after: Readonly<Record<string, MemoCode>>): PhraseDiffRow[] {
  const rows: PhraseDiffRow[] = []
  for (const code of keysOf(before, after)) {
    const a = before[code] as Record<string, unknown> | undefined
    const b = after[code] as Record<string, unknown> | undefined
    if (same(a, b)) continue
    let roleDone = false
    for (const field of keysOf(a, b)) {
      if (same(a?.[field], b?.[field])) continue
      if (isRoleFlag(field)) {
        if (roleDone) continue
        roleDone = true
        const [was, now] = [roleOf(a), roleOf(b)]
        if (was !== now) rows.push({ path: `CODEMAP.${code}.role`, label: `${code} · 역할`, before: roleLabel(was), after: roleLabel(now) })
        continue
      }
      rows.push({ path: `CODEMAP.${code}.${field}`, label: `${code} · ${CODE_FIELDS[field] ?? field}`, before: codeShown(field, a?.[field]), after: codeShown(field, b?.[field]) })
    }
  }
  return rows
}

function choiceShown(choice: DrugChoice | undefined): string {
  if (!choice) return '(안 정함)'
  if (choice.use === 'exclude') return '빼기'
  return ['넣기', choice.place ? (PLACE_LABELS[choice.place] ?? choice.place) : null, choice.label ? `표기 ${choice.label}` : null].filter(Boolean).join(' · ')
}

function drugRows(before: ProcedureDrugs, after: ProcedureDrugs): PhraseDiffRow[] {
  const rows: PhraseDiffRow[] = []
  for (const proc of keysOf(before, after)) {
    for (const drug of keysOf(before[proc], after[proc])) {
      const a = before[proc]?.[drug]
      const b = after[proc]?.[drug]
      if (!same(a, b)) rows.push({ path: `procedureDrugs.${proc}.${drug}`, label: `${proc} · ${drug}`, before: choiceShown(a), after: choiceShown(b) })
    }
  }
  return rows
}

/** 메모가 실제로 쓰는 부위 영어 표기: 칸이 있으면 그 표(없는 부위는 빈 칸), 없으면 처음 값 */
const siteOf = (tpl: PhraseTemplates, key: string) => (tpl.siteNames && typeof tpl.siteNames === 'object' ? (tpl.siteNames[key] ?? '') : SITE_FALLBACK[key])

function siteRows(before: PhraseTemplates, after: PhraseTemplates): PhraseDiffRow[] {
  return REGIONS.filter(({ key }) => siteOf(before, key) !== siteOf(after, key)).map(({ key, ko }) => ({ path: `TPL.siteNames.${key}`, label: `부위 영어 표기 · ${ko}`, before: plainShown(siteOf(before, key)), after: plainShown(siteOf(after, key)) }))
}

const fixedShown = (tpl: PhraseTemplates) =>
  fixedOf(tpl)
    .map((row) => `{${row.token}} ${row.text}${row.on === false ? ' (끔)' : ''}`)
    .join(' · ') || '(없음)'

function mapRows(path: string, labelOf: (key: string) => string, before: Readonly<Record<string, string>> | undefined, after: Readonly<Record<string, string>> | undefined): PhraseDiffRow[] {
  return keysOf(before, after)
    .filter((key) => before?.[key] !== after?.[key])
    .map((key) => ({ path: `${path}.${key}`, label: labelOf(key), before: plainShown(before?.[key]), after: plainShown(after?.[key]) }))
}

// ── 학습(claim-learn AC-9304.1·AC-9304.2, notes '설정 › 병원 문구 › 학습 탭'). 학습 탭 표와 비교 표가 같은 글을 쓴다 ─────────────

/** 할 일 값(notes 그대로) */
export const LEARN_KIND_LABELS: Readonly<Record<LearnKind, string>> = { replace: '줄 바꿈', add: '줄 더함', remove: '줄 뺌' }
/** 줄 뺌 학습의 문장 칸(시안 ?s=list) */
export const REMOVED_LINE = '(빼는 줄)'
/** 부위 짧은 이름: '허리(요추)' → '허리'(시안 '부위 허리', 학습 이름 'LA358 · 허리'와 같게) */
export const regionShort = (key: string): string => regionKo(key).replace(/\(.*\)$/, '')
/** 조건 글: '처방 LA358 · 부위 허리 · 차트 말 ‘C-arm’'(시안 ?s=list). 함께 한 다른 시술·진료한 원장님은 학습 창의 조건 이름으로 */
export function learnWhenText(when: LearnWhen): string {
  return [
    when.codes.length ? `처방 ${when.codes.join(', ')}` : '',
    when.regions.length ? `부위 ${when.regions.map(regionShort).join(', ')}` : '',
    when.chartWords.length ? `차트 말 ${when.chartWords.map((word) => `‘${word}’`).join(', ')}` : '',
    when.withCodes.length ? `함께 한 다른 시술 ${when.withCodes.join(', ')}` : '',
    when.doctors.length ? `진료한 원장님 ${when.doctors.join(', ')}` : '',
  ]
    .filter(Boolean)
    .join(' · ')
}
/**
 * 학습이 메모에 쓰이는가(학습 탭 [켜짐/꺼짐]과 같은 값): 켜져 있고, 오늘을 주면 90일 쉬지 않은 것(claim-memo-tune AC-9406.4, 시안 notes 7).
 * 오늘이 없으면 쉼을 보지 않는다(옛 부름 그대로)
 */
export const learnAwake = (rule: Pick<LearnRule, 'on' | 'made' | 'used'>, today?: string): boolean => rule.on && !(today && resting(rule, today))
/** 학습·후보 한 칸의 앞 글: 할 일 · 조건 · 문장(시안 ?s=learn '바뀐 부분' 후보 줄과 같은 모양) */
const ruleParts = (rule: LearnRule | LearnWait): string[] => [LEARN_KIND_LABELS[rule.kind] ?? rule.kind, learnWhenText(rule.when), rule.kind === 'remove' ? REMOVED_LINE : rule.to]
/** 비교 표의 학습 한 칸: 할 일 · 조건 · 문장 · 켜짐/꺼짐(이름이 바뀌면 앞에 이름). 남은 확인·마지막 쓴 날·잇달아 고침은 보이지 않는다(청구 화면이 세는 값) */
function learnShown(rule: LearnRule | undefined, named: boolean, today: string | undefined): string {
  if (!rule) return '(없음)'
  const parts = [...ruleParts(rule), learnAwake(rule, today) ? '켜짐' : '꺼짐']
  return (named ? [`이름 ${rule.name}`, ...parts] : parts).filter(Boolean).join(' · ')
}
/** 바뀐 학습마다 '학습: {이름}' 한 줄: 고친·더한 학습(고친 차례) 다음에 지운 학습. 보이는 글이 같으면 줄을 내지 않는다 */
function learnRows(before: readonly LearnRule[], after: readonly LearnRule[], today: string | undefined): PhraseDiffRow[] {
  const was = new Map(before.map((rule) => [rule.id, rule]))
  const now = new Set(after.map((rule) => rule.id))
  const row = (a: LearnRule | undefined, b: LearnRule | undefined): PhraseDiffRow[] => {
    const named = Boolean(a && b && a.name !== b.name)
    const shown = { before: learnShown(a, named, today), after: learnShown(b, named, today) }
    return shown.before === shown.after ? [] : [{ path: `learned.${(b ?? a)!.id}`, label: `학습: ${(b ?? a)!.name}`, ...shown }]
  }
  return [...after.flatMap((rule) => row(was.get(rule.id), rule)), ...before.filter((rule) => !now.has(rule.id)).flatMap((rule) => row(rule, undefined))]
}
/** 바뀐 후보마다 '후보: {이름}' 한 줄(AC-9403.8): 할 일 · 조건 · 문장(켜짐 없음)과 (없음). 더한 후보 다음에 지운 후보 */
function waitRows(before: readonly LearnWait[], after: readonly LearnWait[]): PhraseDiffRow[] {
  const was = new Map(before.map((wait) => [wait.id, wait]))
  const now = new Set(after.map((wait) => wait.id))
  const shown = (wait: LearnWait | undefined) => (wait ? ruleParts(wait).filter(Boolean).join(' · ') : '(없음)')
  const row = (a: LearnWait | undefined, b: LearnWait | undefined): PhraseDiffRow[] => {
    const text = { before: shown(a), after: shown(b) }
    return text.before === text.after ? [] : [{ path: `learnWait.${(b ?? a)!.id}`, label: `후보: ${(b ?? a)!.name}`, ...text }]
  }
  return [...after.flatMap((wait) => row(was.get(wait.id), wait)), ...before.filter((wait) => !now.has(wait.id)).flatMap((wait) => row(wait, undefined))]
}
/** 레벨 글자 붙여 쓰기(TPL.levelTight, AC-9402.5)·건초내주사 부위마다 한 줄(TPL.tsEach, AC-9420.14): 칸이 없으면 끔 */
const tightShown = (value: unknown) => (value === true ? '켬' : value === undefined || value === false ? '끔' : plainShown(value))

/**
 * 부위로 알아볼 차트 말(TPL.siteWords, claim-memo-tune AC-9420.14): 줄마다 '{처방코드들} · {차트 말} → {부위 한글 이름}', 메모에 쓸 글이 있으면 뒤에 ' ({글})',
 * 줄 사이 ' / ', 줄이 없으면(칸 없음·빈 목록) (없음)
 */
function siteWordsShown(tpl: PhraseTemplates): string {
  const rows = Array.isArray(tpl.siteWords) ? tpl.siteWords : []
  return rows.map((row) => `${row.codes.join(', ')} · ${row.word} → ${regionKo(row.site)}${row.text === undefined ? '' : ` (${row.text})`}`).join(' / ') || '(없음)'
}

const BY_REGION = (key: string) => `부위별 문구 · ${regionKo(key)}`
const BY_PROC = (key: string) => `시술 이름별 문구 · ${key}`

/** 비교 표 줄: 바뀐 칸마다 이름·전·후. 바뀐 것이 없으면 빈 목록이다. 오늘(today)을 주면 학습의 켜짐/꺼짐에 90일 쉼을 본다(AC-9406.4) */
export function saveDiffRows(before: Phrases, after: Phrases, today?: string): PhraseDiffRow[] {
  const out: PhraseDiffRow[] = []
  const done = new Set<string>()
  const once = (group: string, rows: () => PhraseDiffRow[]) => {
    if (done.has(group)) return
    done.add(group)
    out.push(...rows())
  }
  for (const row of diffPhrases(before, after)) {
    const { path } = row
    if (path === 'CODEMAP' || path.startsWith('CODEMAP.')) once('codes', () => codeRows(before.CODEMAP, after.CODEMAP))
    else if (path === 'CODEMAP_DEL') out.push({ ...row, label: '지운 코드', before: before.CODEMAP_DEL.join(', ') || '(없음)', after: after.CODEMAP_DEL.join(', ') || '(없음)' })
    else if (path === 'procedureDrugs' || path.startsWith('procedureDrugs.')) once('drugs', () => drugRows(before.procedureDrugs, after.procedureDrugs))
    else if (path === 'TPL.siteNames' || path.startsWith('TPL.siteNames.')) once('sites', () => siteRows(before.TPL, after.TPL))
    else if (path === 'TPL.fixedPhrases' || path.startsWith('TPL.fixedPhrases.')) once('fixed', () => (fixedShown(before.TPL) === fixedShown(after.TPL) ? [] : [{ path: 'TPL.fixedPhrases', label: '고정 멘트', before: fixedShown(before.TPL), after: fixedShown(after.TPL) }]))
    else if (path === 'TPL.byRegion' || path.startsWith('TPL.byRegion.')) once('byRegion', () => mapRows('TPL.byRegion', BY_REGION, before.TPL.byRegion, after.TPL.byRegion))
    else if (path === 'TPL.byProc' || path.startsWith('TPL.byProc.')) once('byProc', () => mapRows('TPL.byProc', BY_PROC, before.TPL.byProc, after.TPL.byProc))
    else if (path === 'learned' || path.startsWith('learned.')) once('learned', () => learnRows(before.learned ?? [], after.learned ?? [], today))
    else if (path === 'learnWait' || path.startsWith('learnWait.')) once('learnWait', () => waitRows(before.learnWait ?? [], after.learnWait ?? []))
    else if (path === 'TPL.siteWords' || path.startsWith('TPL.siteWords.')) {
      // 보이는 값이 같으면(칸 없음 ↔ 빈 목록) 줄을 내지 않는다(AC-9420.14)
      once('siteWords', () => {
        const shown = { before: siteWordsShown(before.TPL), after: siteWordsShown(after.TPL) }
        return shown.before === shown.after ? [] : [{ path: 'TPL.siteWords', label: '부위로 알아볼 차트 말', ...shown }]
      })
    } else if (path === 'TPL.reasonPriority' || path === 'TPL.levelTight' || path === 'TPL.tsEach') {
      // 보이는 값이 같으면(값 없음 ↔ 처음 값) 줄을 내지 않는다
      const show = path === 'TPL.reasonPriority' ? priorityShown : tightShown
      const shown = { before: show(tplOf(before.TPL, path)), after: show(tplOf(after.TPL, path)) }
      if (shown.before !== shown.after) out.push({ ...row, ...shown })
    } else if (Object.hasOwn(ENGINE_DEFAULTS, path)) {
      const shown = (value: unknown) => (value === undefined ? `기본값: ${ENGINE_DEFAULTS[path]}` : plainShown(value))
      out.push({ ...row, before: shown(tplOf(before.TPL, path)), after: shown(tplOf(after.TPL, path)) })
    } else out.push(row)
  }
  return out
}
