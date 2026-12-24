import type { SupabaseClient } from '@supabase/supabase-js'
import { diffDays, isYmd, todayInKorea } from '@/lib/analytics/dates'
import { LEARN_KIND_KEY_MAX, LEARN_WAIT_MAX, neutralPhrases, validatePhrases } from '@/lib/precheck/memo'
import { overLearnLimit, personalHit, styleValue, type AutoRule, type StyleChange } from '@/lib/precheck/memo/learn'
import type { DrugChoice, LearnRule, LearnWait, LearnWhen, Phrases } from '@/lib/precheck/memo/types'
import type { ClaimHospitalSettingsRow, ClaimRuleSettingRow } from '@/types/db'
import type { ErrorCode } from '@/types/errors'
import type { HandVia } from '@/types/memoAuto'
import type { DxLink, SavedRuleSettings } from '@/types/precheck'
import { noteHandSave } from './memoAuto'

// 청구 설정 읽기·쓰기(precheck REQ-012, design.md 8절). 브라우저 → Supabase, 서버 코드가 아니다(ADR-004·021). 환자 자료는 여기 오지 않는다.
// 권한은 RLS가 막는다. hospital_id·updated_at은 DB가 정해 보내지 않는다(supabase/precheck.rls.test.ts가 증명).
// 실패는 SettingsError 하나로 던진다. 오류 번호만 싣고 원래 오류 글은 옮기지 않는다 → 화면은 정해 둔 오류 카드만 보인다.
// 문자 문구(message_templates)는 TASK-25가 이 파일에 더한다
// 사람이 병원 문구를 바꾸는 저장은 쓰기가 성공한 뒤 그 칸을 '사람이 정함'으로 적는다(specs/memo-auto design.md 8-3, AC-10708.6 — noteHandSave 하나).
// 적기 실패는 삼키고(원래 저장은 성공), 셈 저장(tickLearned · noteLearnDone · dropLearnWaits · addLearnKinds)은 적지 않는다

const FAILED: ErrorCode = 'E-SETTINGS-FAILED'

export class SettingsError extends Error {
  readonly code = FAILED
  constructor() {
    super(FAILED)
    this.name = 'SettingsError'
  }
}

/** 규칙 하나의 고른 값(표 한 줄에서 보내는 칸). 줄이 없는 규칙은 규칙표 기본값이다 */
export type RuleChoice = Pick<ClaimRuleSettingRow, 'rule_id' | 'enabled' | 'grade'>
export type RuleDiff = { upserts: RuleChoice[]; deletes: string[] }

type RuleRowPick = RuleChoice & Pick<ClaimRuleSettingRow, 'updated_at'>
const RULE_TABLE = 'claim_rule_settings'
const HOSPITAL_TABLE = 'claim_hospital_settings'

/** 줄들 → 원본 저장 모양. enabled false = off, true = on. 정렬은 원본 snapshot과 같다 */
export function toRuleSettings(rows: readonly RuleChoice[]): SavedRuleSettings {
  return {
    schema: 1,
    off: rows.filter((r) => !r.enabled).map((r) => r.rule_id).sort(),
    on: rows.filter((r) => r.enabled).map((r) => r.rule_id).sort(),
    grade: rows
      .flatMap((r): SavedRuleSettings['grade'] =>(r.grade === null ? [] : [[r.rule_id, r.grade]]))
      .sort((a, b) => a[0].localeCompare(b[0])),
  }
}

/**
 * 원본 저장 모양 → 줄들. 둘 다에 있으면 원본처럼 off가 이긴다.
 * 등급만 있고 켜기·끄기가 없는 규칙은 던진다: 표의 enabled는 비울 수 없는데 규칙표 기본값을 여기서는 몰라,
 * 켠 것으로 적으면 기본으로 꺼진 규칙이 몰래 켜진다(설정 화면은 등급을 고르면 늘 off·on에 함께 둔다)
 */
export function toRuleChoices(settings: SavedRuleSettings): RuleChoice[] {
  const enabled = new Map<string, boolean>()
  for (const id of settings.on) enabled.set(id, true)
  for (const id of settings.off) enabled.set(id, false)
  const grades = new Map(settings.grade)
  for (const id of grades.keys()) if (!enabled.has(id)) throw new SettingsError()
  return [...enabled].map(([rule_id, on]) => ({ rule_id, enabled: on, grade: grades.get(rule_id) ?? null }))
}

/** 두 설정의 다른 점: 새로 넣거나 고칠 줄, 지울 줄(after에 없는 규칙) */
export function diffRuleSettings(before: SavedRuleSettings, after: SavedRuleSettings): RuleDiff {
  const was = new Map(toRuleChoices(before).map((r) => [r.rule_id, r]))
  const now = toRuleChoices(after)
  const kept = new Set(now.map((r) => r.rule_id))
  return {
    upserts: now.filter((r) => {
      const old = was.get(r.rule_id)
      return old === undefined || old.enabled !== r.enabled || old.grade !== r.grade
    }),
    deletes: [...was.keys()].filter((id) => !kept.has(id)),
  }
}

/** 두 설정에서 값이 다른 규칙 ID */
export function changedRuleIds(before: SavedRuleSettings, after: SavedRuleSettings): Set<string> {
  const { upserts, deletes } = diffRuleSettings(before, after)
  return new Set([...upserts.map((r) => r.rule_id), ...deletes])
}

/** base에서 ids의 규칙만 from 값으로 바꾼 설정. from에 줄이 없으면 그 줄을 뺀다 */
export function withRulesFrom(base: SavedRuleSettings, from: SavedRuleSettings, ids: ReadonlySet<string>): SavedRuleSettings {
  return toRuleSettings([
    ...toRuleChoices(base).filter((r) => !ids.has(r.rule_id)),
    ...toRuleChoices(from).filter((r) => ids.has(r.rule_id)),
  ])
}

/** 사람이 정한 칸 적기(AC-10708.6). 던지지 않는다 — 실패는 삼킨다 */
async function noteHand(sb: SupabaseClient, before: object | null, after: object, via: HandVia): Promise<void> {
  try {
    await noteHandSave(sb, before, after, via)
  } catch {
    // 원래 저장은 성공이다. 화면에 알리지 않는다
  }
}

/** 사람 적기 재료: before = 저장 전 병원 문구(줄이 없었으면 null — 기본 문구와 견줌). 주지 않으면 적지 않는다(지금 부르는 곳 그대로) */
export type HandNote = { before?: object | null }

// DB 부름 하나: 약속이 거절되거나(네트워크) 오류로 답하면 SettingsError. 원래 오류는 버린다
async function run<T>(call: () => PromiseLike<{ data: T | null; error: unknown }>): Promise<T | null> {
  let result: { data: T | null; error: unknown }
  try {
    result = await call()
  } catch {
    throw new SettingsError()
  }
  if (result.error) throw new SettingsError()
  return result.data
}

/** 내 병원 규칙 줄들(바꾼 날 포함). 표 타입을 만들어 두지 않은 클라이언트라 줄 모양은 손으로 맞춘다(types/db.ts) */
export async function readRuleRows(sb: SupabaseClient): Promise<RuleRowPick[]> {
  const rows = await run<RuleRowPick[]>(() => sb.from(RULE_TABLE).select('rule_id, enabled, grade, updated_at'))
  return rows ?? []
}

export async function readRuleSettings(sb: SupabaseClient): Promise<SavedRuleSettings> {
  return toRuleSettings(await readRuleRows(sb))
}

/**
 * 바뀐 줄만 보낸다. 고친 줄은 upsert, 사라진 줄([기본값으로])은 delete. 바뀐 것이 없으면 아무것도 보내지 않는다.
 * 두 번 부르는 일이라 뒤쪽만 실패할 수 있고, 들어갔는데 답만 못 받을 수도 있다. 그러면 던지지만 서버가 before 그대로라는 보장은 없다.
 * 그래서 실패 뒤에 다시 쓸 때는 부르는 쪽이 readRuleSettings로 서버 값을 먼저 읽어 before로 주고, after는 그 값에 사용자가 건드린 규칙만 바꿔 준다(RuleSettings.tsx의 save).
 * 화면 값을 통째로 after로 주면 그동안 다른 탭이 고친 규칙까지 덮어쓴다
 */
export async function writeRuleSettings(sb: SupabaseClient, before: SavedRuleSettings, after: SavedRuleSettings): Promise<void> {
  const { upserts, deletes } = diffRuleSettings(before, after)
  if (upserts.length > 0) await run(() => sb.from(RULE_TABLE).upsert(upserts, { onConflict: 'hospital_id,rule_id' }))
  if (deletes.length > 0) await run(() => sb.from(RULE_TABLE).delete().in('rule_id', deletes))
}

export type HospitalSettings = { phrases: object; dxLinks: DxLink[] }

/** 병원 문구·상병 연결표. 아직 줄이 없으면 null */
export async function readHospitalSettings(sb: SupabaseClient): Promise<HospitalSettings | null> {
  const row = await run<Pick<ClaimHospitalSettingsRow, 'phrases' | 'dx_links'>>(() =>
    sb.from(HOSPITAL_TABLE).select('phrases, dx_links').maybeSingle(),
  )
  return row === null ? null : { phrases: row.phrases, dxLinks: row.dx_links }
}

/** 병원 문구 · 상병 연결표 저장. note.before를 주면(설정 [저장]) 저장 뒤 via 'settings'로 사람이 정한 칸을 적는다(AC-10708.6) */
export async function writeHospitalSettings(sb: SupabaseClient, value: HospitalSettings, note?: HandNote): Promise<void> {
  await run(() => sb.from(HOSPITAL_TABLE).upsert({ phrases: value.phrases, dx_links: value.dxLinks }, { onConflict: 'hospital_id' }))
  if (note?.before !== undefined) await noteHand(sb, note.before, value.phrases, 'settings')
}

/**
 * 관리자가 보는 중인 의원의 병원 문구(phrases)만 저장한다(specs/memo-book design.md 6-2, AC-10505.2). 정의자 함수 하나 — 관리자 · 보기 확인 ·
 * 인자 검사(42501 · 22023)는 함수가 하고 상병 연결표 · 입력 방식은 그대로다(supabase/memoBook.rls.test.ts가 증명). 실패는 SettingsError(E-SETTINGS-FAILED).
 * note.before를 주면 저장 뒤 via 'admin'으로 사람이 정한 칸을 적는다(정의자 함수 admin_save_memo_auto, AC-10708.6)
 */
export async function adminSavePhrases(sb: SupabaseClient, phrases: object, note?: HandNote): Promise<void> {
  await run(() => sb.rpc('admin_save_hospital_phrases', { p_phrases: phrases }))
  if (note?.before !== undefined) await noteHand(sb, note.before, phrases, 'admin')
}

// ── 병원 문구 시작·입력 방식 (spec clinic-profile design.md 9절·12절) ─────────────────────
// 아래 셋은 던지지 않고 값으로 답한다(부르는 화면이 오류 칸·조용한 무시를 고른다). hospital_id는 몸통에 넣지 않는다 — 읽은 내 줄을 고를 때만 쓴다

const DUPLICATE_ROW = '23505' // hospital_id 기본 키: 다른 창이 먼저 줄을 만들었다

const hospitalIdOf = (data: unknown): string | null => {
  if (typeof data !== 'object' || data === null) return null
  const id = (data as Record<string, unknown>).hospital_id
  return typeof id === 'string' && id !== '' ? id : null
}

/**
 * [기본 문구로 바로 시작](AC-6607.2): 병원 문구 줄이 없으면 문구만 넣고(상병 연결표는 DB 기본값 []), 있으면 문구만 바꾼다(상병 연결표 그대로).
 * 다른 창이 먼저 줄을 만들었으면(23505) 덮어쓰지 않고 다시 읽어 그 줄이 있으면 'ok' — 부르는 쪽이 다시 읽어 그 줄을 쓴다.
 * 'ok'면 via 'first-run'으로 사람이 정한 칸을 적는다(저장 전 설정은 읽지 않으므로 기본 문구와 견줌, AC-10708.6)
 */
export async function startHospitalSettings(sb: SupabaseClient, phrases: object): Promise<'ok' | 'failed'> {
  const result = await startRow(sb, phrases)
  if (result === 'ok') await noteHand(sb, null, phrases, 'first-run')
  return result
}

/** 병원 문구 줄 넣기 · 바꾸기(사람 적기 없음 — 학습 저장이 줄을 처음 만들 때도 쓴다) */
async function startRow(sb: SupabaseClient, phrases: object): Promise<'ok' | 'failed'> {
  try {
    const found = await sb.from(HOSPITAL_TABLE).select('hospital_id').maybeSingle()
    if (found.error) return 'failed'
    const id = hospitalIdOf(found.data)
    if (id !== null) {
      const changed = await sb.from(HOSPITAL_TABLE).update({ phrases }).eq('hospital_id', id)
      return changed.error ? 'failed' : 'ok'
    }
    if (found.data !== null) return 'failed' // 줄은 있는데 모양이 틀림
    const made = await sb.from(HOSPITAL_TABLE).insert({ phrases })
    if (!made.error) return 'ok'
    if (made.error.code !== DUPLICATE_ROW) return 'failed'
    const again = await sb.from(HOSPITAL_TABLE).select('hospital_id').maybeSingle()
    return !again.error && hospitalIdOf(again.data) !== null ? 'ok' : 'failed'
  } catch {
    return 'failed'
  }
}

/** 비트 입력 방식(AC-6610.1): 'code' = 처방코드별, 'date' = 날짜별 */
export type SavedInputMode = 'code' | 'date'

/** 저장된 입력 방식과 내 줄의 병원 id. 모르는 값은 mode null(지금처럼 날짜별). 줄이 없거나 읽지 못하면 null. readHospitalSettings와 따로 읽는다(설정 바뀜 띠와 상관없게) */
export async function readInputMode(sb: SupabaseClient): Promise<{ hospitalId: string; mode: SavedInputMode | null } | null> {
  try {
    const { data, error } = await sb.from(HOSPITAL_TABLE).select('hospital_id, input_mode').maybeSingle()
    if (error) return null
    const hospitalId = hospitalIdOf(data)
    if (hospitalId === null) return null
    const mode = (data as Record<string, unknown>).input_mode
    return { hospitalId, mode: mode === 'code' || mode === 'date' ? mode : null }
  } catch {
    return null
  }
}

/** 고른 입력 방식만 내 병원 줄에 적는다(AC-6610.2, 병원 문구는 보내지 않는다). 실패해도 던지지 않고 알리지 않는다(고른 방식은 화면에서 그대로 쓴다) */
export async function saveInputMode(sb: SupabaseClient, hospitalId: string, mode: SavedInputMode): Promise<void> {
  if (typeof hospitalId !== 'string' || hospitalId === '' || (mode !== 'code' && mode !== 'date')) return
  try {
    await sb.from(HOSPITAL_TABLE).update({ input_mode: mode }).eq('hospital_id', hospitalId)
  } catch {
    // 알리지 않는다
  }
}

// ── 청구 메모 학습 저장(spec claim-learn design.md 2절·5-1절·6절·7절, claim-memo-tune design.md 5절) ─────────────────────
// 병원 문구(phrases)의 학습 쪽 칸(learned·learnWait·learnKinds)과, 모양 고침·약 고름이 고른 칸 하나만 바꾼다. 늘 서버 값을 다시 읽어 그 위에 고쳐 쓴다(다른 창·다른 칸을 덮지 않게).
// 학습·후보 모양은 design.md 2절뿐이다: 환자 이름·차트번호·내원번호·진료 날짜·차트 원문·메모 글은 여기 오지 않는다(guardrails.test.ts AC-9316.2·AC-9414.2·AC-9416.7이 증명).
// 모두 던지지 않고 값으로 답한다. 한 번에 하나씩 차례로 한다(앞 것이 쓴 뒤 다음 것이 다시 읽는다). 모양 고침 [모든 메모에](applyStyleChange)·약 [앞으로도](saveDrugChoice)도 같은 줄에 선다

const LEARN_SAVE = 'E-LEARN-SAVE' as const
const LEARN_PERSONAL = 'E-LEARN-PERSONAL' as const
const LEARN_ID = /^l[0-9a-f]{8}$/
const MADE_DAY = /^\d{4}-\d{2}-\d{2}$/
const FRESH_LEFT = 3
/** 후보는 처음 본 날부터 90일까지 둔다(AC-9403.5) */
const WAIT_DAYS = 90
/** 마지막 쓴 날(없으면 만든 날)이 90일 넘게 전인 학습은 쉰다(AC-9406.4, learn.ts 덧씌우기와 같은 셈) */
const REST_DAYS = 90
const restingRule = (rule: LearnRule, today: string) => {
  const last = rule.used ?? rule.made
  return typeof last === 'string' && isYmd(last) && diffDays(last, today) > REST_DAYS
}

/** 저장할 학습: 번호·만든 날은 비면 여기서 붙인다 */
export type LearnedDraft = Omit<LearnRule, 'id' | 'made'> & { id?: string; made?: string }
/** 학습 하나 바꾸기. 남은 확인(left)을 주지 않으면 3으로 돌린다 */
export type LearnedPatch = { id: string } & Partial<Omit<LearnRule, 'id'>>
export type LearnedChange = { add?: readonly LearnedDraft[]; update?: readonly LearnedPatch[]; remove?: readonly string[] }
/** 저장 결과. added = 새로 더한 학습 번호, before = 바꾸기 전 학습(되돌리기 재료). limit = 한도(학습 300·종류 2000·글자 200만)를 넘어 쓰지 않았다 */
export type LearnedResult = { ok: true; phrases: Phrases; added: string[]; before: LearnRule[] } | { ok: false; code: 'E-LEARN-SAVE' | 'E-LEARN-PERSONAL'; limit: boolean }

let learnQueue: Promise<unknown> = Promise.resolve()
/** 학습 저장은 한 번에 하나씩(AC-9301.1) */
function oneAtATime<T>(job: () => Promise<T>): Promise<T> {
  const run = learnQueue.then(job, job)
  learnQueue = run.catch(() => undefined)
  return run
}

type Changed = { kind: 'write'; next: Phrases } | { kind: 'same' }
type ChangeResult = { kind: 'ok'; next: Phrases } | { kind: 'same'; next: Phrases } | { kind: 'failed'; limit: boolean }
/** 쓰기가 성공하면 이 via로 사람이 정한 칸을 적는다(없으면 적지 않음 — 셈 저장) */
type NoteVia = HandVia | null

/** 후보 목록 정리(AC-9403.5): 처음 본 날이 오늘보다 90일 넘게 전인 것을 빼고, 100개가 넘으면 처음 본 날이 오래된 것(같으면 목록 앞의 것)부터 뺀다 */
function tidyWaitList(waits: readonly LearnWait[], today: string): { kept: LearnWait[]; dropped: LearnWait[] } {
  const stale = (wait: LearnWait) => typeof wait?.made === 'string' && isYmd(wait.made) && diffDays(wait.made, today) > WAIT_DAYS
  const dropped = waits.filter(stale)
  let kept = waits.filter((wait) => !stale(wait))
  const over = kept.length - LEARN_WAIT_MAX
  if (over > 0) {
    const oldest = kept
      .map((wait, index) => ({ made: String(wait?.made ?? ''), index }))
      .sort((a, b) => (a.made < b.made ? -1 : a.made > b.made ? 1 : a.index - b.index))
      .slice(0, over)
      .map(({ index }) => index)
    const drop = new Set(oldest)
    dropped.push(...kept.filter((_wait, index) => drop.has(index)))
    kept = kept.filter((_wait, index) => !drop.has(index))
  }
  return { kept, dropped }
}

/** 쓰기 전 후보 정리(AC-9403.5 '병원 문구를 저장할 때 지운다'). 후보 칸이 없거나 지울 것이 없으면 그대로 */
function tidyWaits(phrases: Phrases, today: string): Phrases {
  if (!Array.isArray(phrases.learnWait)) return phrases
  const { kept, dropped } = tidyWaitList(phrases.learnWait, today)
  return dropped.length ? { ...phrases, learnWait: kept } : phrases
}

/**
 * 내 줄의 phrases를 다시 읽어 change로 고쳐 phrases 한 칸만 쓴다. 줄이 없으면 기본 문구(neutralPhrases)에서 시작해 처음 만든다(AC-9310.3).
 * 쓰기 전에 오래된 후보를 지운다(AC-9403.5). 고친 문구가 한도를 넘거나 병원 문구 검사를 지나지 못하면 쓰지 않는다(병원 전체 메모가 잠기지 않게).
 * 썼고 via가 있으면 읽은 값(줄이 없었으면 null) → 쓴 값으로 사람이 정한 칸을 적는다(AC-10708.6, 실패는 삼킴)
 */
async function changePhrases(sb: SupabaseClient, change: (phrases: Phrases) => Changed, via: NoteVia): Promise<ChangeResult> {
  const result = await writeChange(sb, change)
  if (result.kind === 'ok' && via !== null) await noteHand(sb, result.before, result.next, via)
  return result.kind === 'ok' ? { kind: 'ok', next: result.next } : result
}

async function writeChange(sb: SupabaseClient, change: (phrases: Phrases) => Changed): Promise<{ kind: 'ok'; next: Phrases; before: Phrases | null } | Exclude<ChangeResult, { kind: 'ok' }>> {
  try {
    const found = await sb.from(HOSPITAL_TABLE).select('hospital_id, phrases').maybeSingle()
    if (found.error) return { kind: 'failed', limit: false }
    const id = hospitalIdOf(found.data)
    const raw = found.data === null ? null : (found.data as Record<string, unknown>).phrases
    if (found.data !== null && id === null) return { kind: 'failed', limit: false }
    if (raw !== null && (typeof raw !== 'object' || Array.isArray(raw))) return { kind: 'failed', limit: false }
    const base: Phrases = raw === null ? neutralPhrases() : (structuredClone(raw) as Phrases)
    const changed = change(base)
    if (changed.kind === 'same') return { kind: 'same', next: base }
    const next = tidyWaits(changed.next, todayInKorea())
    if (overLearnLimit(next)) return { kind: 'failed', limit: true }
    if (!validatePhrases(next).ok) return { kind: 'failed', limit: false }
    if (id !== null && raw !== null) {
      const written = await sb.from(HOSPITAL_TABLE).update({ phrases: next }).eq('hospital_id', id)
      return written.error ? { kind: 'failed', limit: false } : { kind: 'ok', next, before: structuredClone(raw) as Phrases }
    }
    return (await startRow(sb, next)) === 'ok' ? { kind: 'ok', next, before: null } : { kind: 'failed', limit: false }
  } catch {
    return { kind: 'failed', limit: false }
  }
}

/** 학습의 글 칸에 전화·주민번호·메일 모양이 있나(AC-9301.5). 서버에 가기 전에 본다 */
function learnedPersonal(rule: Partial<LearnRule>): boolean {
  const texts = [rule.name, rule.from, rule.to, rule.after, ...(rule.when?.chartWords ?? [])]
  return texts.some((text) => typeof text === 'string' && personalHit(text, []))
}

/** 새 번호: 학습은 'l', 후보는 'w' + 소문자 16진수 8자(겹치지 않게) */
function newId(head: 'l' | 'w', taken: ReadonlySet<string>): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(4))
    const id = `${head}${[...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')}`
    if (!taken.has(id)) return id
  }
}

/** 조건 칸만 골라 담는다. 그 줄에서 보기(line)는 있을 때만(claim-memo-tune design.md 2절) */
const whenOf = (when: LearnWhen): LearnWhen => ({
  codes: [...when.codes],
  regions: [...when.regions],
  chartWords: [...when.chartWords],
  withCodes: [...when.withCodes],
  doctors: [...when.doctors],
  ...(when.line === true ? { line: true as const } : {}),
})

/** 학습 모양 칸만 골라 담는다(design.md '학습 모양'). 마지막 쓴 날·잇달아 고침·꺼진 까닭은 있을 때만(claim-memo-tune design.md 2절) */
const ruleOf = (rule: LearnRule): LearnRule => ({
  id: rule.id,
  name: rule.name,
  kind: rule.kind,
  from: rule.from,
  to: rule.to,
  after: rule.after,
  when: whenOf(rule.when),
  on: rule.on,
  left: rule.left,
  made: rule.made,
  ...(rule.used !== undefined ? { used: rule.used } : {}),
  ...(rule.miss !== undefined ? { miss: rule.miss } : {}),
  ...(rule.off !== undefined ? { off: rule.off } : {}),
})

/** 후보 모양 칸만 골라 담는다(claim-memo-tune design.md 2절) */
const waitOf = (wait: LearnWait): LearnWait => ({ id: wait.id, name: wait.name, kind: wait.kind, from: wait.from, to: wait.to, after: wait.after, when: whenOf(wait.when), made: wait.made })

/** 새 학습 하나(번호·만든 날을 붙인다). 마지막 쓴 날·잇달아 고침·꺼진 까닭은 없다 */
const freshRule = (item: Omit<LearnRule, 'id' | 'made'>, id: string, made: string): LearnRule => ({
  id,
  name: item.name,
  kind: item.kind,
  from: item.from,
  to: item.to,
  after: item.after,
  when: whenOf(item.when),
  on: item.on,
  left: item.left,
  made,
})

/** 조건이 하나라도 켜져 있나. 그 줄에서 보기(line)만으로는 조건이 아니다(병원 문구 검사가 거절한다) */
const hasWhen = (when: LearnWhen | undefined): boolean =>
  !!when && [when.codes, when.regions, when.chartWords, when.withCodes, when.doctors].some((list) => Array.isArray(list) && list.length > 0)

/** 조건 열쇠: 칸마다 같은 글 모음(차례·겹침 무시, 처방 코드는 대소문자 무시 — learn.ts sameWhen과 같은 정렬) + 그 줄에서 보는가 */
function whenKey(when: LearnWhen): string {
  const set = (list: readonly string[], fold = false) => [...new Set(list.map((item) => (fold ? item.toUpperCase() : item)))].sort()
  return JSON.stringify([set(when.codes, true), set(when.withCodes, true), set(when.regions), set(when.chartWords), set(when.doctors), when.line === true])
}

type LearnSlot = Pick<LearnWait, 'kind' | 'from' | 'after' | 'when'>
/** 학습 자리: 할 일·줄 틀·앞 줄 틀·조건이 같으면 같은 자리다. 한 자리에 학습은 하나(AC-9301.1·AC-9403.2·AC-9403.7) */
const slotKey = (rule: LearnSlot): string => JSON.stringify([rule.kind, rule.from, rule.after, whenKey(rule.when)])

/**
 * 같은 고침 열쇠(AC-9403.2·AC-9403.3): 학습 자리 + 새 문장 틀. 같은 열쇠의 후보가 있으면 같은 고침이다.
 * 같은 진료가 만든 후보를 가릴 때(saveLearnEdit의 sameVisit)도 이 열쇠다
 */
export const waitKey = (rule: LearnSlot & Pick<LearnWait, 'to'>): string => JSON.stringify([slotKey(rule), rule.to])

/** 같은 자리 학습의 문장을 바꾼다: 남은 확인 3·켜짐, 꺼진 까닭·잇달아 고침은 지운다(AC-9403.2·AC-9403.7) */
function relearn(rule: LearnRule, to: string): void {
  rule.to = to
  rule.left = FRESH_LEFT
  rule.on = true
  delete rule.off
  delete rule.miss
}

/**
 * 학습 저장(AC-9301.1·AC-9301.5·AC-9301.6·AC-9304.2): 서버 값을 다시 읽어 학습만 더하고·바꾸고·지운다.
 * 할 일·줄 틀·앞 줄 틀·조건이 같은 학습이 이미 있으면 더하지 않고 그 학습의 문장을 바꾼다(다시 켜고 꺼진 까닭·잇달아 고침을 지운다). 바꾼 학습은 남은 확인을 3으로 돌린다(주면 그 값).
 * 다시 가르치거나(같은 자리 더하기) 켜는 바꾸기(on 참)는 마지막 쓴 날을 오늘로 둔다: 90일 쉬던 학습도 깨어난다(saveLearnEdit 승격과 같음, claim-memo-tune AC-9403.7).
 * 학습 창·처음 학습 [고치기]의 바로 학습이라, 더하거나 바꾼 학습과 같은 자리의 후보는 함께 지운다(claim-memo-tune AC-9403.7). 조건이 하나도 없는 더하기는 저장하지 않는다.
 * 개인정보 모양이 있으면 읽지도 쓰지도 않고 E-LEARN-PERSONAL, 한도·검사·네트워크 실패는 E-LEARN-SAVE
 */
export async function saveLearned(sb: SupabaseClient, change: LearnedChange): Promise<LearnedResult> {
  const add = (change.add ?? []).filter((item) => hasWhen(item.when) || learnedPersonal(item))
  const update = change.update ?? []
  const remove = new Set(change.remove ?? [])
  if (add.some(learnedPersonal) || update.some(learnedPersonal)) return { ok: false, code: LEARN_PERSONAL, limit: false }
  return oneAtATime(async () => {
    const today = todayInKorea()
    let added: string[] = []
    let before: LearnRule[] = []
    const result = await changePhrases(sb, (phrases) => {
      added = []
      before = []
      const learned = (Array.isArray(phrases.learned) ? phrases.learned : []).map(ruleOf)
      const slots = new Set<string>()
      const touch = (rule: LearnRule) => {
        if (!added.includes(rule.id) && !before.some((seen) => seen.id === rule.id)) before.push(ruleOf(rule))
      }
      for (const patch of update) {
        const rule = learned.find((item) => item.id === patch.id)
        if (!rule) continue
        touch(rule)
        for (const key of ['name', 'kind', 'from', 'to', 'after', 'on'] as const) if (patch[key] !== undefined) Object.assign(rule, { [key]: patch[key] })
        if (patch.when !== undefined) rule.when = patch.when
        rule.left = typeof patch.left === 'number' ? patch.left : FRESH_LEFT
        // 되돌리기 칸: patch에 칸이 있으면(값이 비었어도) 그 값으로, 비었으면 지운다(학습 창 [저장]이 고르지 않은 학습을 바꾸기 전으로, 11-29 두 번째 검토)
        for (const key of ['used', 'off', 'miss'] as const) {
          if (!(key in patch)) continue
          if (patch[key] === undefined) delete rule[key]
          else Object.assign(rule, { [key]: patch[key] })
        }
        slots.add(slotKey(rule))
      }
      const kept = learned.filter((rule) => !remove.has(rule.id))
      const taken = new Set(kept.map((rule) => rule.id))
      for (const item of add) {
        const slot = slotKey(item)
        slots.add(slot)
        const same = kept.find((rule) => slotKey(rule) === slot)
        if (same) {
          touch(same)
          relearn(same, item.to)
          same.used = today
          continue
        }
        const id = item.id && LEARN_ID.test(item.id) && !taken.has(item.id) ? item.id : newId('l', taken)
        taken.add(id)
        kept.push(freshRule(item, id, item.made && MADE_DAY.test(item.made) ? item.made : today))
        added.push(id)
      }
      const next: Phrases = { ...phrases, learned: kept.map(ruleOf) }
      const waits = Array.isArray(phrases.learnWait) ? phrases.learnWait : []
      if (waits.some((wait) => slots.has(slotKey(wait)))) next.learnWait = waits.filter((wait) => !slots.has(slotKey(wait))).map(waitOf)
      return { kind: 'write', next }
    }, 'learn')
    if (result.kind === 'failed') return { ok: false, code: LEARN_SAVE, limit: result.limit }
    return { ok: true, phrases: result.next, added, before }
  })
}

/**
 * 고침 한 번의 학습 쪽 재료(Worker learnAuto, claim-memo-tune design.md 5-1·11-5): 후보로 볼 줄 고침 · 잇달아 고침이 느는 학습 번호 · 이 진료가 이미 만든 후보의 열쇠(waitKey)
 * · 원래 글로 되돌려 바로 끌 학습 번호(reverted, 없어도 됨)
 */
export type LearnEdit = { seen: readonly AutoRule[]; misses: readonly string[]; sameVisit: readonly string[]; reverted?: readonly string[] }
/** 고침 한 번을 되돌릴 재료: 손댄 학습의 그 전 값 · 새로 더한 학습 번호 · 지운 후보 · 더한 후보 번호 */
export type LearnUndo = { rules: LearnRule[]; added: string[]; waits: LearnWait[]; waitAdded: string[] }
/**
 * waited = 새로 둔 후보 수, learned = 후보에서 학습이 된(더했거나 문장을 바꾼) 학습 번호, off = 잇달아 고침으로 끈 학습 번호,
 * reverted = 원래 글로 되돌려 끈 학습 번호(비면 칸 없음). off·reverted에는 같은 고침에서 다시 학습이 된 번호가 없다
 */
export type LearnEditResult =
  | { ok: true; phrases: Phrases; waited: number; learned: string[]; off: string[]; reverted?: string[]; undo: LearnUndo }
  | { ok: false; code: 'E-LEARN-SAVE' | 'E-LEARN-PERSONAL'; limit: boolean }

/** 학습·후보 번호 목록: 빈 글·글 아닌 것을 빼고 겹침을 뺀다(차례 그대로) */
const idList = (ids: readonly unknown[] | undefined): string[] =>
  [...new Set((Array.isArray(ids) ? ids : []).filter((id): id is string => typeof id === 'string' && id !== ''))]

/**
 * 고침 한 번 = 쓰기 한 번(claim-memo-tune AC-9403.1~.3·AC-9403.5·AC-9403.6·AC-9406.1·AC-9406.3·AC-9416.3·AC-9416.4, design.md 5-1·11-5). 서버 값을 다시 읽어 한 번에 차례로:
 * 0. reverted: 켜진 학습만 바로 끈다(on 거짓·꺼진 까닭 reverted·잇달아 고침 칸 지움). 잇달아 고침 두 번을 기다리지 않는다.
 * 1. misses: 켜진 학습의 잇달아 고침을 하나 올리고, 2가 되면 끈다(on 거짓·꺼진 까닭 edited·잇달아 고침 칸 지움). 0에서 끈 학습은 세지 않는다.
 * 2. seen마다: 같은 고침의 후보가 있고 이 진료가 만든 것(sameVisit)이 아니면 그 후보를 지우고 학습으로 — 같은 자리 학습이 있으면 그 문장을 바꾸고(남은 확인 3·켜짐·꺼진 까닭·잇달아 고침 지움·마지막 쓴 날 오늘),
 *    없으면 새 학습(켜짐·남은 확인 3·만든 날 오늘). 이 진료가 만든 후보면 그대로. 후보가 없으면 새 후보(처음 본 날 오늘). 조건이 하나도 없는 줄은 건너뛴다.
 * 3. 후보 정리: 90일 넘은 것·100개 넘는 오래된 것을 지운다.
 * 바뀌는 것이 없으면 쓰지 않는다. 개인정보 모양이 있으면 읽지도 쓰지도 않고 E-LEARN-PERSONAL, 한도·검사·네트워크 실패는 E-LEARN-SAVE.
 * 0·1에서 끈 학습도 손댄 학습이라 undoLearnEdit이 고치기 전 값으로 돌린다(AC-9416.4).
 * opts.now = 처음 학습 [고치기]의 바로 학습 길(useLearned runNow)에서 부름 → 쓴 뒤 via 'first-learn'으로 사람이 정한 칸을 적는다. 그 밖(후보 → 학습, 끈 병원)은 적지 않는다(AC-10708.6)
 */
export async function saveLearnEdit(sb: SupabaseClient, edit: LearnEdit, opts?: { now?: boolean }): Promise<LearnEditResult> {
  const seen = (edit?.seen ?? []).filter((rule) => hasWhen(rule?.when) || learnedPersonal(rule))
  const misses = [...new Set(edit?.misses ?? [])]
  const sameVisit = new Set(edit?.sameVisit ?? [])
  const reverted = idList(edit?.reverted)
  if (seen.some(learnedPersonal)) return { ok: false, code: LEARN_PERSONAL, limit: false }
  return oneAtATime(async () => {
    const today = todayInKorea()
    let out: Omit<Extract<LearnEditResult, { ok: true }>, 'ok' | 'phrases'> = { waited: 0, learned: [], off: [], undo: { rules: [], added: [], waits: [], waitAdded: [] } }
    const result = await changePhrases(sb, (phrases) => {
      const undo: LearnUndo = { rules: [], added: [], waits: [], waitAdded: [] }
      const learned = (Array.isArray(phrases.learned) ? phrases.learned : []).map(ruleOf)
      let waits = (Array.isArray(phrases.learnWait) ? phrases.learnWait : []).map(waitOf)
      const made: string[] = []
      const off: string[] = []
      const back: string[] = []
      let waited = 0
      let moved = false
      const touch = (rule: LearnRule) => {
        if (!undo.added.includes(rule.id) && !undo.rules.some((old) => old.id === rule.id)) undo.rules.push(ruleOf(rule))
      }

      for (const id of reverted) {
        const rule = learned.find((item) => item.id === id)
        if (!rule || !rule.on) continue
        touch(rule)
        moved = true
        rule.on = false
        rule.off = 'reverted'
        delete rule.miss
        back.push(rule.id)
      }

      for (const id of misses) {
        const rule = learned.find((item) => item.id === id)
        if (!rule || !rule.on) continue
        touch(rule)
        moved = true
        if (rule.miss === 1) {
          rule.on = false
          rule.off = 'edited'
          delete rule.miss
          off.push(rule.id)
        } else {
          rule.miss = 1
        }
      }

      const ruleIds = new Set(learned.map((rule) => rule.id))
      const waitIds = new Set(waits.map((wait) => wait.id))
      const done = new Set<string>()
      for (const item of seen) {
        const key = waitKey(item)
        if (done.has(key)) continue
        done.add(key)
        const owner = learned.find((rule) => slotKey(rule) === slotKey(item))
        if (owner && owner.on && owner.to === item.to && !restingRule(owner, today)) continue // 이미 그렇게 쓰는 학습(이 PC가 아직 받지 못했을 때)
        const at = waits.findIndex((wait) => waitKey(wait) === key)
        if (at < 0) {
          const id = newId('w', waitIds)
          waitIds.add(id)
          waits.push({ id, name: item.name, kind: item.kind, from: item.from, to: item.to, after: item.after, when: whenOf(item.when), made: today })
          undo.waitAdded.push(id)
          waited++
          moved = true
          continue
        }
        if (sameVisit.has(key)) continue
        undo.waits.push(waits[at])
        waits = waits.filter((_wait, index) => index !== at)
        moved = true
        if (owner) {
          touch(owner)
          relearn(owner, item.to)
          owner.used = today
          if (!made.includes(owner.id)) made.push(owner.id)
          continue
        }
        const id = newId('l', ruleIds)
        ruleIds.add(id)
        learned.push(freshRule({ ...item, on: true, left: FRESH_LEFT }, id, today))
        undo.added.push(id)
        made.push(id)
      }

      if (!moved) return { kind: 'same' }
      const tidy = tidyWaitList(waits, today)
      undo.waits.push(...tidy.dropped)
      // 끈 뒤 같은 고침에서 다시 학습이 됐으면 꺼짐이 아니다
      const backOff = back.filter((id) => !made.includes(id))
      out = { waited, learned: made, off: off.filter((id) => !made.includes(id)), ...(backOff.length ? { reverted: backOff } : {}), undo }
      const next: Phrases = { ...phrases }
      if (Array.isArray(phrases.learned) || learned.length) next.learned = learned
      if (Array.isArray(phrases.learnWait) || tidy.kept.length) next.learnWait = tidy.kept
      return { kind: 'write', next }
    }, opts?.now === true ? 'first-learn' : null)
    if (result.kind === 'failed') return { ok: false, code: LEARN_SAVE, limit: result.limit }
    return { ok: true, phrases: result.next, ...out }
  })
}

/**
 * [이번만 고친 거예요] 되돌리기(claim-memo-tune AC-9403.4·AC-9407.3): 손댄 학습은 그 전 값(문장·남은 확인·켜짐·꺼진 까닭·잇달아 고침·마지막 쓴 날)으로,
 * 새로 더한 학습·후보는 지우고, 지운 후보는 다시 둔다(같은 번호·같은 고침의 후보가 이미 있으면 두지 않는다). 그새 서버에서 사라진 학습은 되살리지 않는다.
 * 되돌릴 것이 없으면 쓰지 않는다. 실패는 E-LEARN-SAVE. 고친 메모 글은 여기서 건드리지 않는다
 */
export async function undoLearnEdit(sb: SupabaseClient, undo: LearnUndo): Promise<LearnedResult> {
  const before = undo?.rules ?? []
  const dropRules = new Set(undo?.added ?? [])
  const dropWaits = new Set(undo?.waitAdded ?? [])
  const back = undo?.waits ?? []
  return oneAtATime(async () => {
    const result = await changePhrases(sb, (phrases) => {
      const learned = Array.isArray(phrases.learned) ? phrases.learned : []
      const waits = Array.isArray(phrases.learnWait) ? phrases.learnWait : []
      const stay = waits.filter((wait) => !dropWaits.has(wait.id))
      const ids = new Set(stay.map((wait) => wait.id))
      const keys = new Set(stay.map(waitKey))
      const restore: LearnWait[] = []
      for (const wait of back) {
        if (ids.has(wait.id) || keys.has(waitKey(wait))) continue
        ids.add(wait.id)
        keys.add(waitKey(wait))
        restore.push(wait)
      }
      const touched = learned.some((rule) => dropRules.has(rule.id) || before.some((old) => old.id === rule.id))
      if (!touched && stay.length === waits.length && !restore.length) return { kind: 'same' }
      const next: Phrases = { ...phrases }
      if (Array.isArray(phrases.learned)) next.learned = learned.filter((rule) => !dropRules.has(rule.id)).map((rule) => ruleOf(before.find((old) => old.id === rule.id) ?? rule))
      if (Array.isArray(phrases.learnWait) || restore.length) next.learnWait = [...stay, ...restore].map(waitOf)
      return { kind: 'write', next }
    }, 'revert-learn')
    if (result.kind === 'failed') return { ok: false, code: LEARN_SAVE, limit: result.limit }
    return { ok: true, phrases: result.next, added: [], before: [] }
  })
}

/** [이번만 고친 거예요](AC-9301.2): 방금 더한 학습은 지우고, 바꾼 학습은 바꾸기 전으로 되돌린다. 다른 학습은 그대로다 */
export async function revertLearned(sb: SupabaseClient, saved: { added: readonly string[]; before: readonly LearnRule[] }): Promise<LearnedResult> {
  const drop = new Set(saved.added)
  return oneAtATime(async () => {
    const result = await changePhrases(sb, (phrases) => {
      const learned = Array.isArray(phrases.learned) ? phrases.learned : []
      if (!learned.some((rule) => drop.has(rule.id) || saved.before.some((old) => old.id === rule.id))) return { kind: 'same' }
      const next = learned.filter((rule) => !drop.has(rule.id)).map((rule) => ruleOf(saved.before.find((old) => old.id === rule.id) ?? rule))
      return { kind: 'write', next: { ...phrases, learned: next } }
    }, 'revert-learn')
    if (result.kind === 'failed') return { ok: false, code: LEARN_SAVE, limit: result.limit }
    return { ok: true, phrases: result.next, added: [], before: [] }
  })
}

/**
 * 남은 확인 바꾸기(AC-9302.7): done = 학습이 쓰인 메모를 고치지 않고 끝냄 → 쓰인 수만큼 하나씩 줄임(0 아래로 가지 않음), edited = 고침 → 3.
 * 바뀌는 것이 없으면 쓰지 않는다. 실패는 'failed'(메모 일은 막지 않는다)
 */
export async function tickLearned(sb: SupabaseClient, ids: readonly string[], how: 'done' | 'edited'): Promise<'ok' | 'failed'> {
  if (!ids.length || (how !== 'done' && how !== 'edited')) return 'ok'
  return oneAtATime(async () => {
    const result = await changePhrases(sb, (phrases) => {
      const learned = Array.isArray(phrases.learned) ? phrases.learned : []
      let moved = false
      const next = learned.map((rule) => {
        const times = ids.filter((id) => id === rule.id).length
        if (!times) return rule
        const left = how === 'edited' ? FRESH_LEFT : Math.max(0, rule.left - times)
        if (left === rule.left) return rule
        moved = true
        return { ...rule, left }
      })
      return moved ? { kind: 'write', next: { ...phrases, learned: next } } : { kind: 'same' }
    }, null)
    return result.kind === 'failed' ? 'failed' : 'ok'
  })
}

/**
 * 끝냄 기록(claim-memo-tune AC-9406.2·AC-9406.6·AC-9407.1, design.md 5-2. tickLearned 대신): 끝냄 한 번(묶음 입력 하나도)에 지킨 학습을 모아 한 번 쓴다.
 * 학습마다 한 번만(겹친 번호는 한 번): 남은 확인 하나 줄임(0 아래로 가지 않음)·잇달아 고침 지움·마지막 쓴 날 = today(한국 날짜, 저장한 날).
 * 바뀐 학습이 없으면(모두 이미 오늘·0·잇달아 고침 없음) 쓰지 않는다 — 학습마다 하루 한 번까지. 번호가 비면 읽지도 않는다.
 * 날짜 모양이 틀리거나 실패하면 'failed'(메모 일은 막지 않는다)
 */
export async function noteLearnDone(sb: SupabaseClient, ids: readonly string[], today: string): Promise<'ok' | 'failed'> {
  const wanted = new Set((Array.isArray(ids) ? ids : []).filter((id): id is string => typeof id === 'string' && id !== ''))
  if (!wanted.size) return 'ok'
  if (typeof today !== 'string' || !MADE_DAY.test(today) || !isYmd(today)) return 'failed'
  return oneAtATime(async () => {
    const result = await changePhrases(sb, (phrases) => {
      const learned = Array.isArray(phrases.learned) ? phrases.learned : []
      let moved = false
      const next = learned.map((rule) => {
        if (!wanted.has(rule.id)) return rule
        const left = Math.max(0, rule.left - 1)
        if (left === rule.left && rule.miss === undefined && rule.used === today) return rule
        moved = true
        const kept: LearnRule = { ...rule, left, used: today }
        delete kept.miss
        return kept
      })
      return moved ? { kind: 'write', next: { ...phrases, learned: next } } : { kind: 'same' }
    }, null)
    return result.kind === 'failed' ? 'failed' : 'ok'
  })
}

/**
 * 반대 증거로 후보 지우기(claim-memo-tune AC-9416.1·AC-9416.2, design.md 11-5): 끝냄 한 번(Worker learnUsed의 dropWaits)에 지울 후보 번호를 모아 한 번 쓴다.
 * 서버 값을 다시 읽어 그 번호의 후보만 지운다. 학습·다른 후보·다른 칸은 서버 값 그대로, 학습 저장과 같은 줄에 선다.
 * 번호가 비면 읽지도 않고, 지울 것이 없으면(서버에 그 번호가 없을 때 포함) 쓰지 않는다. 실패는 'failed'(메모 일은 막지 않는다, noteLearnDone과 같음)
 */
export async function dropLearnWaits(sb: SupabaseClient, ids: readonly string[]): Promise<'ok' | 'failed'> {
  const drop = new Set(idList(ids))
  if (!drop.size) return 'ok'
  return oneAtATime(async () => {
    const result = await changePhrases(sb, (phrases) => {
      const waits = Array.isArray(phrases.learnWait) ? phrases.learnWait : []
      if (!waits.some((wait) => drop.has(wait?.id))) return { kind: 'same' }
      return { kind: 'write', next: { ...phrases, learnWait: waits.filter((wait) => !drop.has(wait?.id)).map(waitOf) } }
    }, null)
    return result.kind === 'failed' ? 'failed' : 'ok'
  })
}

/** 처음 학습에서 확인한 종류(AC-9305.3): 종류 열쇠를 더한다(겹침·빈 열쇠는 빼고 열쇠마다 120자까지). 더할 것이 없으면 쓰지 않는다 */
export async function addLearnKinds(sb: SupabaseClient, keys: readonly string[]): Promise<'ok' | 'failed'> {
  const fresh = [...new Set(keys.filter((key): key is string => typeof key === 'string').map((key) => key.trim().slice(0, LEARN_KIND_KEY_MAX)).filter(Boolean))]
  if (!fresh.length) return 'ok'
  return oneAtATime(async () => {
    const result = await changePhrases(sb, (phrases) => {
      const known = Array.isArray(phrases.learnKinds) ? phrases.learnKinds : []
      const more = fresh.filter((key) => !known.includes(key))
      return more.length ? { kind: 'write', next: { ...phrases, learnKinds: [...known, ...more] } } : { kind: 'same' }
    }, null)
    return result.kind === 'failed' ? 'failed' : 'ok'
  })
}

/**
 * 모양 고침이 바꿀 수 있는 설정 칸(claim-learn design.md 5절 '알아보는 모양 고침' 넷 + claim-memo-tune 4-5의 레벨 글자 붙여 쓰기).
 * 글자 모음으로 둔다: 'levelTight'은 StyleField(learn.ts)에 claim-memo-tune TASK-3이 더한다
 */
const STYLE_FIELDS: ReadonlySet<string> = new Set<string>(['sideStyle', 'siteNames', 'fixedPhrases', 'levelSep', 'levelTight'])

/**
 * 모양 고침 [모든 메모에](AC-9303.2): 서버 병원 문구를 다시 읽어 그 TPL 칸 하나만 바꿔 쓴다. 학습 저장과 같은 줄에 서서 그 사이 바뀐 학습·다른 칸을 덮지 않는다.
 * patch의 다른 칸(고친 그때의 TPL)은 쓰지 않는다. 부위 표기 · 고정 문구는 목록이라 고친 한 줄만 서버 목록에 얹는다(styleValue, style-keep REQ-20301). 상병 연결표는 보내지 않는다. 줄이 없으면 기본 문구에 그 칸을 얹어 처음 만든다(AC-9310.3).
 * 이미 그 값이면 쓰지 않는다. 바꿀 값이 없거나 STYLE_FIELDS 밖의 칸이거나 고친 줄이 서버에 없거나 병원 문구 검사를 못 지나거나 실패하면 'failed'(던지지 않는다)
 */
export async function applyStyleChange(sb: SupabaseClient, change: StyleChange): Promise<'ok' | 'failed'> {
  // 바뀐 글이 전화 · 주민번호 · 메일 모양이면 서버에 가기 전에 멈춘다(memo-style-private AC-18001.2)
  if (typeof change?.to === 'string' && personalHit(change.to, [])) return 'failed'
  const field = change?.field
  const tpl = change?.patch?.TPL as Record<string, unknown> | undefined
  if (typeof field !== 'string' || !STYLE_FIELDS.has(field) || tpl?.[field] === undefined) return 'failed'
  return oneAtATime(async () => {
    let lost = false
    const result = await changePhrases(sb, (phrases) => {
      const now = phrases.TPL ?? {}
      const value = styleValue(change, now)
      lost = value === undefined
      if (lost || JSON.stringify(now[field]) === JSON.stringify(value)) return { kind: 'same' }
      return { kind: 'write', next: { ...phrases, TPL: { ...phrases.TPL, [field]: structuredClone(value) } } }
    }, 'style')
    return lost || result.kind === 'failed' ? 'failed' : 'ok'
  })
}

/** 약 [앞으로도] 하나: 시술 키(대문자로 맞춤)·약 이름·넣기 또는 빼기 */
export type DrugPick = { proc: string; drug: string; use: 'include' | 'exclude' }

const sameChoice = (a: DrugChoice | undefined, b: DrugChoice) =>
  !!a && a.use === b.use && a.place === b.place && a.label === b.label && Object.keys(a).length === Object.keys(b).length

/**
 * 약 [앞으로도](claim-memo-tune AC-9413.4, design.md 5-3): 서버 병원 문구를 다시 읽어 시술별 약 procedureDrugs[시술][약] 칸만 바꿔 쓴다.
 * 넣기는 자리 시술 뒤(afterProc), 빼기는 자리 없음. 그 칸의 약 표기(label)는 그대로 둔다. 다른 시술·약·칸은 서버 값 그대로, 학습 저장과 같은 줄에 선다.
 * 이미 그 값이면 쓰지 않고, 고른 것이 없으면 읽지도 않는다. 넣기·빼기 밖의 값·빈 이름이거나 병원 문구 검사를 못 지나거나 실패하면 'failed'(던지지 않는다, 화면이 E-SETTINGS-FAILED)
 */
export async function saveDrugChoice(sb: SupabaseClient, picks: readonly DrugPick[]): Promise<'ok' | 'failed'> {
  const list = Array.isArray(picks) ? picks : []
  if (!list.length) return 'ok'
  const clean = list.map((pick) => ({
    proc: typeof pick?.proc === 'string' ? pick.proc.trim().toUpperCase() : '',
    drug: typeof pick?.drug === 'string' ? pick.drug.trim() : '',
    use: pick?.use,
  }))
  if (clean.some((pick) => !pick.proc || !pick.drug || (pick.use !== 'include' && pick.use !== 'exclude'))) return 'failed'
  return oneAtATime(async () => {
    const result = await changePhrases(sb, (phrases) => {
      const all: Phrases['procedureDrugs'] = { ...(phrases.procedureDrugs && typeof phrases.procedureDrugs === 'object' ? phrases.procedureDrugs : {}) }
      let moved = false
      for (const { proc, drug, use } of clean) {
        const row = { ...(all[proc] && typeof all[proc] === 'object' ? all[proc] : {}) }
        const old = row[drug]
        const label = typeof old?.label === 'string' ? { label: old.label } : {}
        const choice: DrugChoice = use === 'include' ? { use, place: 'afterProc', ...label } : { use: 'exclude', ...label }
        if (sameChoice(old, choice)) continue
        row[drug] = choice
        all[proc] = row
        moved = true
      }
      return moved ? { kind: 'write', next: { ...phrases, procedureDrugs: all } } : { kind: 'same' }
    }, 'drug')
    return result.kind === 'failed' ? 'failed' : 'ok'
  })
}
