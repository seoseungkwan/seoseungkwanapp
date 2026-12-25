import { addDays, compareYmd, diffDays, isMonth, isYmd, monthOf, monthRange, todayInKorea } from '@/lib/analytics/dates'
import { dayCounts } from '@/lib/precheck/counts'
import { dxContext, visitDxView } from '@/lib/precheck/dx/recommend'
import { inputTargets, isPlainExclusion, isWriteStuck, MAX_BATCH, NOT_ACCEPTED, NOT_DONE, reasonKind, sentCode } from '@/lib/precheck/inputTargets'
import { createMemoEngine, neutralPhrases, unfinished, validatePhrases, type MemoEngine, type PhraseCheck, type Phrases } from '@/lib/precheck/memo'
import { RG_EN, SIDE_STYLES } from '@/lib/precheck/memo/chart'
import { IA_REGIONS, type SiteChoice } from '@/lib/precheck/memo/engine'
import { autoLearn, autoLines, counterWaits, HOLE, holeCount, keptLearned, revertedLearned, waitKey, type LineOrigin } from '@/lib/precheck/memo/learn'
import type { DrugChoice, MemoVisit } from '@/lib/precheck/memo/types'
import { buildMemoBook } from '@/lib/precheck/memoBook'
import { bitMemoOf, compareMemo, dayMemoCounts, inputPlan, isBlankMemo, isBlankTyped, joinedMemo, readBitMemos, replacesOf, sameTyped, trimMemoEnd, visitMemos } from '@/lib/precheck/memoCompare'
import { withRuleUpdates } from '@/lib/precheck/ruleUpdates'
import { needFindings, type NeedResult } from '@/lib/precheck/needFindings'
import { ownRules, readPairs } from '@/lib/precheck/ownDx'
import { isExtraKey, readNoteCodes, type ExtraNoteItem as ItemNote } from '@/lib/precheck/extras'
import { runRules } from '@/lib/precheck/rules/engine'
import { PrecheckError, shapeClaimMonth } from '@/lib/precheck/shape'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { Outcome } from '@/types/parse'
import type { BitMemos, ChartLine, ChartLineKind, CheckGroup, CheckSettings, CheckView, ClaimMonth, ClaimView, ClaimVisitView, DxLink, ExtraResult, Finding, Grade, InputResultLine, InputResultView, InputSelection, InputTargets, InputWhat, LeftReason, MemoInput, MemoScreenView, MemoState, MemoStateOptions, MemoViews, PhoneSealWhat, PrecheckToPort, PrecheckToScreen, RuleSettings, RuleSummary, RxRow, SavedRuleSettings, StuckPerson, StuckView, TargetRow, TargetVisit, Tables, Visit, VisitDxView, VisitMemo, HoleChoice, DrugHoleUse, PrevFill } from '@/types/precheck'
import type { SamPair } from '@/types/sam'
import { createAssembler } from './assemble'
import { loadForbidden, runBuild, runTune, type AutoClock } from './autoJobs'
import { createExtras, extraStoreOf, readExtraResults, takeExtra, type ExtraStores } from './extras'
import { createShare, type SharedMark, type SharedTake } from './share'
import { levelHoleChoices, levelHoleHead, mainRegions, memoLineRegions, PREV_MEMO_DAYS, prevMemoOf, prevRoundOf, roundHoleChoices, siteHoleChoices } from './holeChoices'
import { draftLines, drugTablesOf, firstLearnKinds, forbiddenOf, learnContext, learnEligible, learnedTags, learnInput, learnSetup, needsFacts, overlayVisit, usesLearning, valueKindsOf, visitCodes, visitDrugs, visitRegions, type DrugTables, type LearnSetup, type VisitLearn } from './learnJobs'
import { loadTables as defaultLoadTables } from './tables'
import { itemId, openSealed, seal } from '@/lib/phoneMemo/crypto'
import { isShareMark, ownerOf, putState, syncKey, wasKey } from '@/lib/precheck/share/state'
import { phoneItems, type PhoneSource } from '@/lib/phoneMemo/list'
import { CHUNK, mergeEnds } from '@/lib/phoneMemo/merge'
import { isPhoneCode, MAX_ITEMS, readPcSay, readPhoneAsk, readPhoneItem } from '@/lib/phoneMemo/messages'
import { isSelected, spanOf, spanSelection } from '@/lib/phoneMemo/span'
import type { PcSay, PhoneSealed, PhoneSpan } from '@/types/phoneMemo'
import { pairOfItem, PHONE_CHANGED, phoneReason, privateSource, safeCodes } from './phone'

// 청구 Worker가 하는 일(design.md 6-2) [환자 자료 구역]. 시험은 이 파일을 바로 부른다(입구 precheck.worker.ts는 메시지만 잇는다).
// 통로 포트: chunk·end·abort → assemble로 모은다. sent → 설정 사본·달 칸 저장·입력 묶음의 답. 화면: loadStart(번호 load로 새 불러오기 시작, 옛 달을 버림) · month(그 불러오기의 id를 점검용 모양으로) · loadPart(claim.memos·store.load의 id를 받아 둠) · memoReloadStart(비트 메모 다시 불러오기 번호 run) · ruleList(설정 화면용 규칙 목록) · check(점검) · excel(엑셀 바이트) · memoView·editMemo·memoApprove·memoSaveRetry·storeBlock·buildInputBatch·inputExcel(메모 칸, TASK-18) · memoCopied·memoUndone(복사로 완료·완료 풀기, REQ-3104). 화면이 지킬 약속은 types/precheck.ts.
// 화면으로 보내는 것은 진료 수·진료 달·오류 번호·규칙 목록·loadPart의 성패·날짜별 건수(날짜와 정수)와, check·memoView의 보기 모양·입력 결과·엑셀의 바이트뿐이다. 조각 글자·풀린 자료·도우미에 보낼 글자(묶음·저장 글자)는 Worker 밖으로 화면에 내보내지 않는다(design.md 5절, AC-004.11)

const PARTIAL = { ok: false, code: 'E-CLAIM-PARTIAL' } as const
const GRADE_ORDER: readonly Grade[] = ['확인필요', '알림', '참고']
/** 메모 목록 열린 줄에 이름표가 붙는 증상 줄 종류(AC-2601.1)와 처방내역 차례(AC-2601.2) */
const LINE_KINDS: ReadonlySet<string> = new Set<ChartLineKind>(['subj', 'exam', 'dx', 'img', 'proc', 'rx', 'plan'])
const RX_ORDER: Record<RxRow['kind'], number> = { proc: 0, drug: 1, other: 2 }
/** 메모 글의 빈칸(learn.ts holeCount와 같은 모양, [약 확인: 이름] 포함)과 단추가 있는 빈칸(claim-learn AC-9307.2·claim-memo-tune REQ-9411~9413) */
const HOLES = new RegExp(HOLE.source, 'g')
const MISS_SIDE = '[좌우 확인]'
const MISS_SITE = '[부위 확인]'
const MISS_ROUND = '[회차 확인]'
const MISS_LEVEL = '[레벨 확인]'
const DRUG_HOLE = /^\[약 확인: (.+)\]$/
/** 받는 부위가 관절·손·발인 처방(AC-9411.3) */
const JOINT_CODES: ReadonlySet<string> = new Set(['KK090', 'KK062'])
/** 좌우 표기를 고르지 않았을 때의 좌우 글(엔진이 바꾸지 않는 글) */
const PLAIN_SIDES: Readonly<Record<string, string>> = { rt: 'Rt', lt: 'Lt', both: 'both' }

/** 다 모은 claim.month 글자 → ClaimMonth. JSON은 여기서 한 번만 푼다. 틀리면(잘린 글자·모양·줄 수) E-CLAIM-PARTIAL */
export function loadMonth(text: string): Outcome<ClaimMonth> {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return PARTIAL
  }
  try {
    return { ok: true, value: shapeClaimMonth(raw) }
  } catch (error) {
    // 원래 오류 글은 싣지 않는다. 모양 만들기의 뜻밖의 오류도 반쪽 자료로 점검하지 않게 같은 번호로 멈춘다
    return error instanceof PrecheckError ? { ok: false, code: error.code } : PARTIAL
  }
}

/** 다 모은 claim.memos 글자 → 비교 재료(AC-016.1·AC-016.6). JSON은 여기서 한 번만 푼다 */
export function loadMemos(text: string): Outcome<BitMemos> {
  try {
    return readBitMemos(JSON.parse(text))
  } catch {
    return PARTIAL
  }
}

type Rec = Record<string, unknown>
const isRecord = (x: unknown): x is Rec => typeof x === 'object' && x !== null && !Array.isArray(x)
const allStrings = (x: Rec) => Object.values(x).every((value) => typeof value === 'string')

/** 달 파일 하나의 칸. store.save가 칸 전체를 바꾸므로 받은 그대로(이번 기간 밖 진료 것까지) 들고 있다가 함께 보낸다 */
type MonthWork = { drafts: Map<string, string>; done: Map<string, string | boolean> }
/**
 * 붙임 기록(clinic-profile AC-6611.3)의 done 칸 키 머리: 키는 머리 + 내원번호, 값은 붙일 때 본 앞 글(끝 공백 뺌)이다. 그 달 완료 표시와 함께 도우미가 암호화해 그 PC에 둔다.
 * 내원번호는 앞뒤 공백을 뗀 글이라(shape.ts) 공백으로 시작하는 이 키와 겹치지 않는다. 값은 글자라 옛 판 웹도 거절하지 않는다(done 값은 글자·참거짓):
 * 옛 판은 이 키를 없는 진료의 완료 표시로 읽고 지나가며, 달 칸을 받은 그대로 다시 보내 기록이 남는다
 */
const APPEND_RECORD = ' appendedFrom:'
const recordKey = (visitKey: string) => APPEND_RECORD + visitKey
/**
 * 부위 메모가 없는 진료에 사람이 직접 썼다는 표시(memo-write-own AC-19202.2)의 drafts 칸 키 머리: 키는 머리 + 내원번호, 값은 '1'. 붙임 기록과 같은 까닭으로 겹치지 않고 옛 판 웹도 거절하지 않는다.
 * 표시가 없는 글(메모가 있던 때 고쳐 둔 글)은 메모가 필요 없어진 뒤 모르는 사이에 비트에 들어가지 않게 지금처럼 '메모 없음'으로 둔다
 */
const HAND_RECORD = ' hand:'
const handKey = (visitKey: string) => HAND_RECORD + visitKey
/**
 * 비트에 다른 메모가 있는 사람에게 고른 것(account-share REQ-20904)의 drafts 칸 키 머리: 키는 머리 + 내원번호, 값은 [바꾸지 않기]면 'keep', [뒤에 붙이기]면 'append' + 줄바꿈 + 고를 때 본 비트 메모.
 * 붙임 기록과 같은 까닭으로 겹치지 않고 옛 판 웹도 거절하지 않는다. 다른 컴퓨터와는 메모와 따로 한 묶음으로 맞춘다(lib/precheck/share/state.ts groupOf)
 */
const PICK = ' pick:'
const PICK_KEEP = 'keep'
const PICK_APPEND = 'append\n'
const pickKey = (visitKey: string) => PICK + visitKey
/** store.save visits의 한도(lib/bridge/commands.json) */
const MAX_SAVE_VISITS = 10_000
const MAX_VISIT_KEY = 64
/** 다른 쪽(폰 넣기)이 작업 파일을 쥐고 있어(E-BRIDGE-BUSY) 저장하지 못하면 이만큼 뒤 스스로 다시 저장한다(specs/phone-always AC-19705.1) */
const SAVE_AGAIN_MS = 3000
/** 이만큼은 알리지 않고 다시 해 본다(도우미가 저마다 5초까지 기다렸다 답한다: 40초쯤) */
const QUIET_SAVES = 5
/** 붙이기가 끝난 줄의 이유(helper InputRunner.Appended) */
const APPENDED_REASON = '붙임(기존 메모 뒤에)'
/**
 * 받아 둔 작업 저장: 고친·완료한 메모(내원번호 → 글) · 입력 기록(내원번호 → 마지막 상태) · 완료 표시(글 없는 표시 포함, AC-018.3) · 달 파일별 칸 · 입력 기록의 달 · 붙임 기록(내원번호 → 앞 글, AC-6611.3).
 * saved는 메모를 얼리는 글이다: 글 없는 완료 표시는 얼리지 않는다(AC-014.11). journal은 도우미가 쓰고 Worker에는 사본이다(design.md 19-6).
 * released는 done 값이 false인 사람, 곧 완료한 뒤 고쳐 완료를 푼 사람이다(AC-2202.1·AC-2202.5). 웹은 journal을 지울 수 없으므로 이것이 journal의 done보다 앞선다
 * extras는 특정내역 · 상병의 적은 것 · 넣은 것(specs/dx-input): 고친 메모 · 완료 표시가 아니라 따로 둔다
 */
type StoredWork = { extras: ExtraStores; saved: Map<string, string>; byHand: Set<string>; journal: Map<string, string>; done: Set<string>; released: Set<string>; months: Map<string, MonthWork>; journalMonths: Map<string, string>; appendedFrom: Map<string, string> }
const noWork = (): StoredWork => ({ extras: new Map(), saved: new Map(), byHand: new Set(), journal: new Map(), done: new Set(), released: new Set(), months: new Map(), journalMonths: new Map(), appendedFrom: new Map() })

const isStrings = (x: unknown) => Array.isArray(x) && x.every((value) => typeof value === 'string')

/**
 * 설정 묶음 모양 검사(AC-013.9). 안쪽(연결표 줄)은 dxViews가, 병원 문구는 validatePhrases가 본다. 틀리면 null.
 * 고시로 바뀐 규칙 판(ruleUpdates)은 없거나 배열이어야 하고 칸을 그대로 둔다(AC-7804.1) — 사본에 함께 저장되고, 판 하나하나는 claimView의 withRuleUpdates가 거른다
 */
export function readCheckSettings(x: unknown): CheckSettings | null {
  if (!isRecord(x) || !Array.isArray(x.dxLinks) || !(x.phrases === null || isRecord(x.phrases))) return null
  if (x.ruleUpdates !== undefined && !Array.isArray(x.ruleUpdates)) return null
  // 처방별 필요 상병(claim-own-dx)은 없거나 배열이다. 짝 하나하나는 claimView의 readPairs가 거른다
  if (x.pairs !== undefined && !Array.isArray(x.pairs)) return null
  const { rules } = x
  if (!isRecord(rules) || !isStrings(rules.off) || !isStrings(rules.on) || !Array.isArray(rules.grade)) return null
  return x as CheckSettings
}

/**
 * 다 모은 store.load 글자 → 메모 재료·입력 기록과 설정 사본(AC-016.5·AC-013.9). 모양은 types/precheck.ts의 StoreMonthJson. 틀리면 E-CLAIM-PARTIAL:
 * 고친 메모를 못 읽었는데 빈 것으로 보면 사람이 고친 글 대신 자동 메모가 나간다. 같은 진료면 고친 글이 완료 때 글보다 앞선다.
 * 달을 묻지 않은 답(설정 사본만 등)의 work는 null이다: 달 내용을 알려 주지 않으므로 받아 둔 고친 메모를 지우지 않는다.
 * settings는 사본을 물은 답에서만 칸이 있다(없거나 모양이 틀린 사본은 null, 그러면 사본 없음이다)
 */
export function loadStore(text: string): Outcome<{ work: StoredWork | null; settings?: CheckSettings | null }> {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return PARTIAL
  }
  if (!isRecord(raw)) return PARTIAL
  const settings = raw.settings === undefined ? {} : { settings: readCheckSettings(raw.settings) }
  const { months } = raw
  if (months === undefined) return { ok: true, value: { work: null, ...settings } }
  if (!isRecord(months)) return PARTIAL
  const work = noWork()
  for (const [month, file] of Object.entries(months)) {
    if (!isMonth(month) || !isRecord(file)) return PARTIAL
    const { drafts, done, journal } = file
    if (!isRecord(drafts) || !isRecord(done) || !isRecord(journal) || !allStrings(drafts) || !allStrings(journal)) return PARTIAL
    if (!Object.values(done).every((value) => typeof value === 'string' || typeof value === 'boolean')) return PARTIAL
    takeCells(work, month, Object.entries(drafts) as [string, string][], Object.entries(done) as [string, string | boolean][])
    for (const [key, value] of Object.entries(journal)) {
      work.journal.set(key, value as string)
      work.journalMonths.set(key, month)
    }
    work.months.set(month, { drafts: new Map(Object.entries(drafts) as [string, string][]), done: new Map(Object.entries(done) as [string, string | boolean][]) })
  }
  return { ok: true, value: { work, ...settings } }
}

/** 달 칸의 done · drafts를 뜻에 따라 나눠 담는다. 달 칸 자체는 부르는 쪽이 그대로 둔다 */
function takeCells(work: StoredWork, month: string, drafts: Iterable<[string, string]>, done: Iterable<[string, string | boolean]>) {
  const extraStore = extraStoreOf(work.extras, month)
  for (const [key, value] of done) {
    // 붙임 기록은 완료 표시·고친 메모가 아니다(AC-6611.3). 달 칸에는 그대로 두어 다시 보낼 때 남는다. 글자가 아닌 값은 기록으로 보지 않는다
    if (key.startsWith(APPEND_RECORD)) {
      if (typeof value === 'string') work.appendedFrom.set(key.slice(APPEND_RECORD.length), value)
      continue
    }
    // 특정내역 · 상병을 넣은 표시도 메모 완료가 아니다(specs/dx-input AC-18509.2). 달 칸에는 그대로 둔다
    if (takeExtra(extraStore.done, key, value)) continue
    // false는 완료 표시가 아니다: 완료한 뒤 고쳐 푼 사람이다(AC-2202.5). 달 칸에는 그대로 두어 다시 보낼 때 남는다
    if (value === false) work.released.add(key)
    else work.done.add(key)
    if (typeof value === 'string') work.saved.set(key, value)
  }
  for (const [key, value] of drafts) {
    // 맞춘 표시 · 진 글(specs/claim-share AC-20603.6)과 고른 것(account-share AC-20904.5)도 고친 메모가 아니다
    if (isShareMark(key) || key.startsWith(PICK) || takeExtra(extraStore.drafts, key, value)) continue
    if (!key.startsWith(HAND_RECORD)) work.saved.set(key, value)
    else if (value === '1') work.byHand.add(key.slice(HAND_RECORD.length))
  }
}

/** 설정 화면 '점검 규칙' 칸에 보일 것만(TASK-12). 환자 자료가 아니다 */
export function ruleList(tables: Tables): RuleSummary[] {
  return tables.rules.rules.map(({ id, title, domain, grade, basis, enabled_default }) => ({
    id,
    title,
    domain,
    grade,
    basis,
    enabled_default,
  }))
}

/**
 * 진료마다 메모(TASK-14). 설정이 검사를 지나지 못하면 메모를 만들지 않는다. 기본값으로 대신 만들지 않는다(AC-014.8).
 * 설정 줄이 없으면(phrases null) 잠그지 않고 기본 문구(neutralPhrases, 설정 화면 [기본 문구로 바로 시작]과 같은 값)로 만들고 defaultPhrases를 싣는다(claim-learn AC-9310.1).
 * 사람이 고쳤거나 완료한 메모는 그대로 두고 빠진 문장만 알린다(AC-014.4). 손대지 않은 메모는 저장하지 않으므로 늘 지금 설정으로 새로 만든다(AC-014.11, 원본 protectWork).
 * 병원 문구의 학습은 엔진 글 위에 덧씌운다. 완료(input.finished)했거나 비트 메모가 이미 있는 진료에는 쓰지 않는다(claim-learn AC-9302.5)
 */
export function memoViews(month: ClaimMonth, tables: Tables, input: MemoInput, kinds?: Map<string, readonly string[]>): MemoViews {
  const { checked, fallback } = phraseCheckOf(input.phrases)
  return memoViewsOf(month, tables, checked, input.saved, kinds, undefined, { finished: input.finished, byHand: input.byHand, fallback })
}

/** 병원 문구 검사. 설정 줄이 없으면(null) 기본 문구로 본다(claim-learn AC-9310.1). 줄이 있는데 검사를 지나지 못하면 지금처럼 ok 거짓이다 */
function phraseCheckOf(phrases: unknown): { checked: PhraseCheck; fallback: boolean } {
  return phrases === null ? { checked: { ok: true, value: neutralPhrases() }, fallback: true } : { checked: validatePhrases(phrases), fallback: false }
}

/** memoViewsOf의 곁 재료: 완료한 진료(학습을 쓰지 않음), 기본 문구로 만듦, 진료마다 덧씌우기 결과를 받을 곳(Worker 메모리) */
type MemoExtra = {
  finished?: ReadonlySet<string>
  fallback?: boolean
  /** 부위 메모가 없는 진료에 직접 썼다는 표시(memo-write-own) */
  byHand?: ReadonlySet<string>
  learnOut?: Map<string, VisitLearn>
  setupOut?: (setup: LearnSetup) => void
  engineOut?: (engine: MemoEngine) => void
  /** 오늘(한국 날짜): 90일 쉬는 학습을 쓰지 않는다(claim-memo-tune AC-9406.4) */
  today?: string
  /** 지난 메모로 채운 연골주사 줄(claim-memo-tune REQ-9410)을 받을 곳과 그 달의 연골주사 약 이름을 받을 곳 */
  fillOut?: Map<string, PrevFill[]>
  cartilageOut?: (names: string[]) => void
}

/** memoViews의 몸. 점검은 병원 문구 검사와 약 역할 표를 규칙과 나눠 쓴다(checkMonth) */
function memoViewsOf(month: ClaimMonth, tables: Tables, checked: PhraseCheck, savedMemos: ReadonlyMap<string, string> | undefined, kinds?: Map<string, readonly string[]>, drugs?: DrugTables, extra: MemoExtra = {}): MemoViews {
  if (!checked.ok) return { memoBlocked: 'E-MEMO-NO-SETTINGS', memos: [] }
  const { roles, cartilageNames } = drugs ?? drugTablesOf(month, tables, checked.value)
  const engine = createMemoEngine(checked.value, { ...tables, roles, cartilageNames })
  const setup = learnSetup(checked.value)
  extra.setupOut?.(setup)
  extra.engineOut?.(engine)
  extra.cartilageOut?.(cartilageNames)
  // 줄 조건 학습이 없으면 줄 정보를 셈하지 않는다(엔진 글을 진료마다 한 번 더 만들지 않게)
  const lineRules = needsFacts(setup)
  return {
    memoBlocked: null,
    memos: engine.analyzeMonth(month).map((visit) => {
      // 증상 줄마다 메모 분석이 본 종류(AC-2601.1). 메모 목록의 열린 줄에 보인다
      kinds?.set(visit.key, visit.items.map((item) => item.k))
      const saved = savedMemos?.get(visit.key)
      // 학습은 엔진 글 위에 덧씌운다(claim-learn design.md 4절, claim-memo-tune 6-2: 줄 정보·오늘). 쓰지 않는 진료도 셈은 해 둔다(학습 글로 완료했는지 알려고)
      const engineText = engine.fullText(visit)
      const learn = overlayVisit(visit, engineText, setup, learnEligible(visit, extra.finished), { ...(lineRules ? { facts: engine.lineFacts(visit) } : {}), ...(extra.today ? { today: extra.today } : {}) })
      extra.learnOut?.set(visit.key, learn)
      // 지난 메모로 채운 줄은 연골주사 지난 메모가 있는 진료만 셈한다(REQ-9410)
      if (extra.fillOut && visit.prevCartilage) {
        const fills = engine.prevFills(visit)
        if (fills.length) extra.fillOut.set(visit.key, fills)
      }
      const text = saved ?? (learn.eligible ? learn.text : learn.engine)
      const typed = visit.memos.length === 0 && saved !== undefined && !isBlankTyped(saved) && extra.byHand?.has(visit.key) === true
      return { visitKey: visit.key, text, edited: saved !== undefined, missing: engine.savedMemoMissing(saved, visit), hasMemo: typed || visit.memos.length > 0, unfinished: unfinished(text), ...(typed ? { typed: true as const } : {}) }
    }),
    ...(extra.fallback ? { defaultPhrases: true as const } : {}),
  }
}

/**
 * 진료마다 추천 상병과 상병 확인 경고(TASK-11). 점검 결과 보기 모양에 규칙 결과와 함께 넣는다(jobs.check, TASK-10). 진료 자료를 바꾸지 않는다.
 * 메모 결과를 넘기면 상병 확인이 부위 메모를 본다(AC-014.13). 사람이 직접 쓴 글(typed)은 부위 메모가 아니다(memo-write-own AC-19203.2). 메모를 만들지 않는 병원은 메모가 없다. 화면까지 잇는 것은 claimView다(AC-013.14)
 */
export function dxViews(month: ClaimMonth, links: readonly DxLink[], memos?: MemoViews): VisitDxView[] {
  const withMemo = new Set(memos?.memos.filter((memo) => memo.hasMemo && !memo.typed).map((memo) => memo.visitKey))
  const ctx = dxContext({ trend: month.dxTrend, links, visits: month.visits, hasDx: month.hasDx, hasMemo: (visit) => withMemo.has(visit.key) })
  return month.visits.map((visit) => visitDxView(visit, ctx))
}

/**
 * 규칙 엔진을 돌려 보기 모양으로 바꾼다(TASK-10). 메모 재료를 함께 받아 진료마다 메모를 싣는다(TASK-14). 메모를 못 만들어도 규칙 결과는 그대로다(AC-014.8). 화면으로 보내는 모양은 claimView다.
 * 약 역할 표는 달마다 한 번 만들어 규칙과 메모가 함께 쓴다(clinic-profile AC-6608.2·AC-6608.3·AC-6609.1).
 * pairs = 처방별 필요 상병(SAM점검 병원 짝, specs/claim-own-dx). 그 규칙이 맡은 처방은 그 규칙만 따른다
 */
export function checkMonth(month: ClaimMonth, tables: Tables, settings: RuleSettings, memo: MemoInput = { phrases: null }, links: readonly DxLink[] = [], pairs: readonly SamPair[] = []): CheckView {
  return checkParts(month, tables, settings, memo, links, pairs).view
}

/** checkMonth와 claimView가 함께 쓴다. need = 상병 표 · 처방별 필요 상병 결과(claimView가 추천 상병 · 상병 확인 칸에 대어 본다) */
function checkParts(month: ClaimMonth, tables: Tables, settings: RuleSettings, memo: MemoInput, links: readonly DxLink[], pairs: readonly SamPair[]): { view: CheckView; need: NeedResult } {
  const { checked, fallback } = phraseCheckOf(memo.phrases)
  const drugs = drugTablesOf(month, tables, checked.ok ? checked.value : null)
  const { perVisit, groups, rows, totals } = runRules(month, tables, settings, drugs.roles)
  // 처방마다 있어야 할 상병(specs/claim-need-dx)과 병원이 정한 처방별 필요 상병(claim-own-dx)을 규칙 결과에 더한다. 같은 등급이면 규칙이 먼저다(안정 정렬)
  const need = needFindings(month, tables, rows, links, drugs.roles, ownRules(pairs))
  const keep = (finding: Finding): Finding[] => {
    const next = need.changed.get(finding)
    return next === undefined ? [finding] : next ? [next] : []
  }
  const byGrade = (a: Finding, b: Finding) => GRADE_ORDER.indexOf(a.grade) - GRADE_ORDER.indexOf(b.grade)
  const memos = memoViewsOf(month, tables, checked, memo.saved, undefined, drugs, { finished: memo.finished, byHand: memo.byHand, fallback })
  const memoOf = new Map(memos.memos.map((view) => [view.visitKey, view]))
  const visits = month.visits.map(({ key, chart, date, name }) => {
    const { hits, skippedNoHistory, skippedNoDx, checked } = perVisit.get(key)!
    const findings = [...hits.flatMap(keep), ...(need.findings.get(key) ?? [])].sort(byGrade)
    return { key, chart, date, name, findings, skippedNoHistory, skippedNoDx, checked, memo: memoOf.get(key) ?? null }
  })
  // 뺀 규칙 결과는 묶음 · 합계에서도 빠진다(AC-15202.6). 빼지 않았으면 규칙 엔진의 수와 같다
  const findings = visits.flatMap((visit) => visit.findings)
  const count = (grade: Grade) => findings.filter((finding) => finding.grade === grade).length
  const left = new Set(findings.map((finding) => `${finding.ruleId}\u0000${finding.visitKey}`))
  const ruleGroups = groups
    .map(({ ruleId, rule, grade, visits: hitRows }) => ({ ruleId, title: rule.title, domain: rule.domain, grade, visitKeys: hitRows.map((row) => row.visitKey).filter((key) => left.has(`${ruleId}\u0000${key}`)), basis: rule.basis }))
    .filter((group) => group.visitKeys.length > 0)
  return {
    view: {
      visits,
      groups: [...ruleGroups, ...need.groups],
      totals: { ...totals, hi: count('확인필요'), mid: count('알림'), lo: count('참고'), patients: visits.filter((visit) => visit.findings.some((finding) => finding.grade === '확인필요')).length },
      memoBlocked: memos.memoBlocked,
      ...(memos.defaultPhrases ? { defaultPhrases: true as const } : {}),
    },
    need,
  }
}

/** 처방별 필요 상병이 맡은 처방의 '상병 없음'은 빼고, 등급 '추천'인 규칙의 '상병 없음'을 더한다(AC-15202.1·AC-15202.2). [확인필요]도 그 결과로 다시 정한다 */
function withOwnDx(view: VisitDxView, need: NeedResult): VisitDxView {
  const covered = need.covered.get(view.visitKey)
  const added = need.issues.get(view.visitKey) ?? []
  if (!covered && !added.length) return view
  const issues = [...view.issues.filter((issue) => !covered?.has(issue.code)), ...added]
  return { ...view, issues, needsCheck: view.missingDx || view.onlyRuledOut === true || issues.length > 0 }
}

/** 켜진 규칙 수. 엔진과 같은 판단이다: off가 on보다 앞서고 어디에도 없으면 규칙표 기본값 */
function enabledRules(tables: Tables, rules: SavedRuleSettings): number {
  const off = new Set(rules.off)
  const on = new Set(rules.on)
  return tables.rules.rules.filter((rule) => (off.has(rule.id) ? false : on.has(rule.id) || rule.enabled_default !== false)).length
}

/** 원본 collect 차례: 등급 차례, 같은 등급이면 건수 많은 차례 */
const byGradeThenCount = (a: CheckGroup, b: CheckGroup) => GRADE_ORDER.indexOf(a.grade) - GRADE_ORDER.indexOf(b.grade) || b.visitKeys.length - a.visitKeys.length

/** 원래 표 → 마지막으로 합친 표와 그때 쓴 판(applied, 쉼표 이음). 엔진의 규칙 준비(compiled·statusesOf)가 표마다 한 번이라 같은 판들이면 다시 쓴다(rule-auto design 5절) */
const lastMerged = new WeakMap<Tables, { applied: string; tables: Tables }>()

/**
 * 고시로 바뀐 판을 합친 점검 표(AC-7804.2). 쓸 판이 없으면 받은 표 그대로다.
 * 판 줄(changeId)은 넣은 뒤 내용이 바뀌지 않으므로 쓴 판의 changeId가 같으면 같은 표다
 */
function mergedTables(tables: Tables, updates: CheckSettings['ruleUpdates']): Tables {
  const merged = withRuleUpdates(tables, updates ?? [])
  if (merged.tables === tables) return tables
  const applied = merged.applied.join(',')
  const last = lastMerged.get(tables)
  if (last?.applied === applied) return last.tables
  lastMerged.set(tables, { applied, tables: merged.tables })
  return merged.tables
}

/**
 * 화면으로 보내는 점검 결과(AC-013.3·AC-013.13·AC-013.14). 계산은 읽은 달 전체로 하고(내원 간격, AC-014.6) 보기 모양은 고른 기간으로 자른다(design.md 19-9).
 * dxViews에는 메모 결과를 넘긴다(AC-014.13). 틀린 연결표로 던지면 상병 경고만 빠진 결과가 '문제 없음'처럼 보이지 않게 결과 없이 E-SETTINGS-FAILED다.
 * 규칙은 고시로 바뀐 판을 합친 표로 돌리고(진료일에 맞는 판이 걸린다), 켜진 규칙 수는 원래 표로 센다 — 판 줄 때문에 늘지 않게(AC-7804.2)
 */
export function claimView(month: ClaimMonth, tables: Tables, settings: CheckSettings, saved: ReadonlyMap<string, string>, visible: DateRange, finished?: ReadonlySet<string>, byHand?: ReadonlySet<string>): Outcome<ClaimView> {
  const { view: checked, need } = checkParts(month, mergedTables(tables, settings.ruleUpdates), settings.rules, { phrases: settings.phrases, saved, finished, byHand }, settings.dxLinks, readPairs(settings.pairs))
  const memos: MemoViews = { memoBlocked: checked.memoBlocked, memos: checked.visits.flatMap((visit) => (visit.memo ? [visit.memo] : [])) }
  let dx: VisitDxView[]
  try {
    dx = dxViews(month, settings.dxLinks, memos)
  } catch {
    return { ok: false, code: 'E-SETTINGS-FAILED' }
  }
  const dxOf = new Map(dx.map((view) => [view.visitKey, withOwnDx(view, need)]))
  const sourceOf = new Map(month.visits.map((visit) => [visit.key, visit]))
  const visits: ClaimVisitView[] = checked.visits
    .filter((visit) => compareYmd(visit.date, visible.from) >= 0 && compareYmd(visit.date, visible.to) <= 0)
    .map((visit) => {
      const source = sourceOf.get(visit.key)!
      return { ...visit, rx: [...new Set(source.rx.map((line) => line.name))], dxNow: source.dx, dx: dxOf.get(visit.key)! }
    })
  const inside = new Set(visits.map((visit) => visit.key))
  const findings = visits.flatMap((visit) => visit.findings)
  const count = (grade: Grade) => findings.filter((finding) => finding.grade === grade).length
  /** '상병:' 묶음은 진료마다 등급이 다를 수 있어 보이는 진료의 경고 가운데 가장 높은 것이다(claim-need-dx). 규칙 묶음은 그대로다 */
  const gradeOf = (group: CheckGroup) =>
    (group.ruleId.startsWith('상병:') && GRADE_ORDER.find((grade) => findings.some((finding) => finding.ruleId === group.ruleId && finding.grade === grade))) || group.grade
  return {
    ok: true,
    value: {
      period: visible,
      hasDx: month.hasDx,
      enabledRules: enabledRules(tables, settings.rules),
      memoBlocked: checked.memoBlocked,
      ...(checked.defaultPhrases ? { defaultPhrases: true as const } : {}),
      rxNames: Object.fromEntries(need.rxNames),
      visits,
      groups: checked.groups
        .map((group) => ({ ...group, grade: gradeOf(group), visitKeys: group.visitKeys.filter((key) => inside.has(key)) }))
        .filter((group) => group.visitKeys.length > 0)
        .sort(byGradeThenCount),
      totals: {
        checked: visits.filter((visit) => visit.checked > 0).length,
        hi: count('확인필요'),
        mid: count('알림'),
        lo: count('참고'),
        patients: visits.filter((visit) => visit.findings.some((finding) => finding.grade === '확인필요')).length,
        historySkips: checked.totals.historySkips,
      },
    },
  }
}

const isId = (x: unknown): x is string => typeof x === 'string' && x.length >= 1 && x.length <= 128
const isLoad = (x: unknown): x is number => Number.isSafeInteger(x)
const isCryptoKey = (x: unknown): x is CryptoKey => typeof CryptoKey !== 'undefined' && x instanceof CryptoKey
const isSealed = (x: unknown): x is PhoneSealed => isRecord(x) && typeof x.iv === 'string' && typeof x.body === 'string'
const isMonthText = (x: unknown): x is string => typeof x === 'string' && isMonth(x)
const isRange = (x: unknown): x is DateRange => isRecord(x) && typeof x.from === 'string' && typeof x.to === 'string' && isYmd(x.from) && isYmd(x.to)

/** 진료 달(YYYY-MM)들, 이른 달부터 */
const monthsOf = (month: ClaimMonth) => [...new Set(month.visits.map((v) => v.month))].sort()

const inRange = (date: string, { from, to }: DateRange) => compareYmd(date, from) >= 0 && compareYmd(date, to) <= 0
/** 폰이 부른 날(하루 · 기간, REQ-19120)의 시작 ~ 끝 */
const rangeOf = ({ day, to = day }: PhoneSpan): DateRange => ({ from: day, to })
/** 쓰다 멈춘 기록(AC-017.7·AC-035.4) */
const isStuckState = (state: string | undefined) => state === 'writing' || state === 'writeUnconfirmed'
/** AC-035.8의 빠지는 사람 글. 화면이 스스로 알면 [이어서 입력] 아래에 먼저 보인다(AC-018.16) */
const CANNOT_CONTINUE = '이 환자는 입력에서 빠지는 사람이라 이어서 입력할 수 없습니다. 비트에서 메모 칸을 확인한 뒤 [직접 확인했어요]를 눌러 주세요.'
const NO_MEMO_NOTE = '넣을 메모가 없어 [이어서 입력]은 누를 수 없어요.'
/** 화면에서 미리 뺀 사람의 결과 이유(AC-018.4). 완료·메모 없음은 세지 않는다 */
const PRE_LEFT_REASON: Partial<Record<LeftReason, string>> = {
  diff: '이미 있음: 비트에 다른 메모가 있고 바꾸지 않기로 했어요',
  manual: '직접 입력: 같은 날 진료가 여럿이에요',
  mark: '확인 표시가 남아 입력하지 않았습니다',
  unread: '비트 메모를 읽지 못해 넣지 않았어요',
  held: '지난번에 건너뛴 뒤 메모가 그대로예요',
}

/** 묶음 한 사람(명령 표 bit.input의 items). 화면을 지나지 않는다. replaces와 appends는 함께 싣지 않는다(도우미가 묶음을 거절한다, AC-6611.2) */
type MemoItem = { visitKey: string; chart: string; name: string; date: string; memo: string; replaces?: string; appends?: string; checkedByHand?: true; notes?: ItemNote[]; dx?: string[]; extraOnly?: undefined }
/** 메모는 넣지 않고 특정내역 · 상병만 넣는 사람(specs/dx-input AC-18505.2). 메모 글 · replaces · appends를 싣지 않는다(도우미가 묶음을 거절한다) */
type ExtraItem = { visitKey: string; chart: string; name: string; date: string; extraOnly: true; notes?: ItemNote[]; dx?: string[]; memo?: undefined; checkedByHand?: undefined }
type InputItem = MemoItem | ExtraItem

/** 원본 MemoApproval.Matches처럼 윈도우 줄바꿈만 맞춰 같은 글인가 */
const sameText = (a: string, b: string) => a.replaceAll('\r\n', '\n') === b.replaceAll('\r\n', '\n')
type EndLine = { visitKey: string; result: string; reason: string; previousMemo?: string; extras?: ExtraResult[] }
type InputEnd = { status: 'finished' | 'cancelled' | 'stopped'; code: string | null; reason: string | null; fields: string[]; results: EndLine[]; unconfirmed?: { visitKey: string; date: string }[]; noAsk: boolean }
/** 폰 입력(specs/phone-memo design.md 4-3): 5명씩 나눈 묶음 · 다음 차례 · 보낸 수 · 받은 끝 답 · 폰 멈춤 · 서명 · 바뀌어 뺀 사람 */
/** 보낸 입력 하나(비트에 입력 · 폰 입력) */
type InputRun = { run: number; ticket: number; items: InputItem[]; code: string | null; lines: InputResultLine[]; uncounted: number; placeholders: Map<string, { date: string | null; month: string }>; phone?: PhoneRun }
/**
 * 폰 입력(specs/phone-memo design.md 4-3). queue는 아직 보내지 않은 사람(5명씩 앞에서 꺼낸다), of는 처음 승인해 넣기로 한 수(remote.of, 바뀐 사람을 빼도 그대로),
 * sent는 지금까지 보낸 수(다음 묶음의 remote.from), changed는 폰에서 본 뒤 PC에서 바뀌어 뺀 사람.
 * reread는 늘 연결의 넣기다(specs/phone-always AC-19705.2): 둘째 묶음부터 보내기 앞에 저장된 작업을 다시 읽는다. wait = 그 답을 기다림(lost = 그사이 통로가 바뀜),
 * learned = 묶음이 끝날 때마다 모은 지킨 학습(다시 읽으면 그 사람들이 완료라 끝에서는 셀 수 없다). end = 다 넣고 적기만 남은 끝 답(적기 직전에도 다시 읽는다)
 */
type PhoneRun = { span: PhoneSpan; queue: InputItem[]; of: number; sent: number; ends: InputEnd[]; stop: boolean; remote: { link: string; at: string; nonce: string; sig: string; all: string[] }; changed: string[]; reread?: { wait: boolean; lost: boolean; learned: Learned; end?: InputEnd } }
/** 끝낸 메모에 쓰인(지킨) 학습과 반대 증거로 지울 후보 */
type Learned = { used: string[]; drops: string[] }
type BuiltBatch = { items: InputItem[]; code: string | null; placeholders: Map<string, { date: string | null; month: string }>; preLeft: { reason: LeftReason; row: { key: string; date: string; month: string; name: string; chart: string; text: string; inBit?: string } }[]; uncounted: number }

/** 도우미 끝 JSON(helper InputOutcome.ToJson)을 읽는다. 모양이 틀리면 null: 결과를 지어내지 않는다(AC-018.21) */
export function readInputEnd(text: string): InputEnd | null {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return null
  }
  if (!isRecord(raw) || (raw.status !== 'finished' && raw.status !== 'cancelled' && raw.status !== 'stopped') || typeof raw.noAsk !== 'boolean' || !isStrings(raw.fields) || !Array.isArray(raw.results)) return null
  const optionalText = (x: unknown) => x === null || x === undefined || typeof x === 'string'
  if (!optionalText(raw.code) || !optionalText(raw.reason)) return null
  const results: EndLine[] = []
  for (const row of raw.results as unknown[]) {
    if (!isRecord(row) || typeof row.visitKey !== 'string' || typeof row.result !== 'string' || typeof row.reason !== 'string') return null
    if (row.previousMemo !== undefined && typeof row.previousMemo !== 'string') return null
    const extras = readExtraResults(row.extras)
    if (extras === null) return null
    results.push({ visitKey: row.visitKey, result: row.result, reason: row.reason, ...(row.previousMemo === undefined ? {} : { previousMemo: row.previousMemo }), ...(extras ? { extras } : {}) })
  }
  let unconfirmed: InputEnd['unconfirmed']
  if (raw.unconfirmed !== undefined) {
    if (!Array.isArray(raw.unconfirmed)) return null
    unconfirmed = []
    for (const row of raw.unconfirmed as unknown[]) {
      if (!isRecord(row) || typeof row.visitKey !== 'string' || typeof row.date !== 'string' || !isYmd(row.date)) return null
      unconfirmed.push({ visitKey: row.visitKey, date: row.date })
    }
  }
  return { status: raw.status, code: (raw.code as string | null | undefined) ?? null, reason: (raw.reason as string | null | undefined) ?? null, fields: raw.fields as string[], results, ...(unconfirmed ? { unconfirmed } : {}), noAsk: raw.noAsk }
}

export function createPrecheckJobs(deps: {
  post(message: PrecheckToScreen): void
  loadTables?: () => Promise<Outcome<Tables>>
  /** 통로 포트로 보낸다(도우미에 보낼 글자, 화면을 지나지 않는다). 포트가 없으면 보내지 않는다 */
  toPort?(message: PrecheckToPort): void
  /** 오늘(한국 날짜, YYYY-MM-DD). 학습 90일 쉼(claim-memo-tune AC-9406.4)이 본다. 시험만 날을 박는다 */
  today?: () => string
  /** store.save 한 번에 싣는 진료 수. 시험만 작게 준다 */
  saveLimit?: number
  /** 지금 시각(ms). 저절로 맞추기 시간 재기(specs/memo-auto AC-10707.1 · .2)가 본다. 시험만 가짜 시계를 넣는다 */
  now?: () => number
}) {
  const assembler = createAssembler()
  const loadTables = deps.loadTables ?? defaultLoadTables
  const today = deps.today ?? todayInKorea
  const now = deps.now ?? (() => Date.now())
  /**
   * 마지막으로 불러온 한 달 자료(점검·메모는 이것으로 한다). 화면의 loadStart·month로만 바뀐다.
   * 포트로 온 실패로는 비우지 않는다: 통로는 claim.memos·store.load·sam.latest·bit.input의 실패도 같은 abort로 보내고
   * Worker는 어느 명령의 id인지 모른다(AC-013.2: memos 실패에도 점검을 계속한다)
   */
  let current: ClaimMonth | null = null
  /** 화면이 마지막으로 시작한 불러오기 번호. null이면 어떤 month도 쓰지 않는다(아직 loadStart가 없거나 번호가 틀렸다) */
  let latestLoad: number | null = null
  /** 지난 메모 한 장을 보낸(만들기를 시작한) 불러오기 번호(specs/memo-book AC-10502.1). 불러오기마다 한 번이다: 다시 점검에는 다시 만들지 않는다 */
  let bookSentFor: number | null = null
  /** 마지막 [자료 불러오기]에서 받은 비트 메모. 여기서 못 읽은 진료는 다시 불러오기가 성공해도 못 읽은 채다(AC-016.7) */
  let memosAtLoad: BitMemos | null = null
  /** 지금 비트 메모. 마지막 번호의 성공한 loadPart로만 통째로 바뀐다. 실패로는 바뀌지 않는다(AC-016.8) */
  let bitMemos: BitMemos | null = null
  /** 받아 둔 store.load. 없으면 빈 내용이다(AC-013.2) */
  let work = noWork()
  /** 이 불러오기에서 memoReloadStart를 받았나, 그 마지막 번호. 새 loadStart가 지운다(AC-016.7) */
  let reloadStarted = false
  let latestRun: number | null = null
  /**
   * 이 불러오기에서 store.load {settings}로 받았거나 저장이 됐다는 답을 받은 설정 사본(AC-013.9). 새 loadStart가 지운다: 불러올 때마다 다시 묻고,
   * 다른 병원의 settings.dat면 거절되어 답이 없으므로 옛 사본을 남기면 '사본 없음'이어야 할 때 그것으로 점검한다
   */
  let settingsCopy: CheckSettings | null = null
  /** 저장 답을 기다리는 사본: 표(ticket) → 설정 */
  const savingCopies = new Map<number, CheckSettings>()
  let nextTicket = 1
  /** 마지막으로 답한 점검 결과(엑셀 재료). 새 loadStart·실패한 점검이 버린다 */
  let lastCheck: { check: number; view: ClaimView } | null = null
  /** 점검에 쓴 표·설정·고른 기간(메모 칸 재료)과 그 설정의 코드 사전(병원 문구가 검사를 지나지 못하면 null). 새 loadStart가 버린다 */
  let memoContext: { tables: Tables; settings: CheckSettings; visible: DateRange; codes: Pick<Phrases, 'CODEMAP' | 'CODEMAP_DEL'> | null } | null = null
  /** 메모 결과 캐시: 고를 때마다 메모를 다시 만들지 않게. 고친 글이나 설정이 바뀌면 지운다 */
  let viewsCache: MemoViews | null = null
  let kindsCache: Map<string, readonly string[]> = new Map()
  /** 메모 보기와 함께 만드는 진료마다의 학습 덧씌우기 결과와 그때의 학습 재료(claim-learn design.md 4절). 메모 보기와 함께 버린다 */
  let learnCache: Map<string, VisitLearn> = new Map()
  /** 학습을 쓰지 않은 진료(완료했거나 비트 메모가 있음)에 학습을 썼다면 나왔을 글(memo-same-pc). 메모 보기와 함께 만들고 버린다 */
  let unusedLearned: Map<string, { text: string; unfinished: boolean }> = new Map()
  let learnNow: LearnSetup | null = null
  /** 그 메모 보기를 만든 엔진(빈칸 후보 siteChoices, claim-learn AC-9307.2). 메모 보기와 함께 버린다 */
  let engineNow: MemoEngine | null = null
  /** 메모 보기와 함께 만드는 지난 메모로 채운 줄(claim-memo-tune REQ-9410)과 그 달 연골주사 약 이름([회차 확인] 단추, AC-9412.1). 메모 보기와 함께 버린다 */
  let fillCache: Map<string, PrevFill[]> = new Map()
  let cartilageNow: string[] = []
  /**
   * 같은 진료 가리기(claim-memo-tune design.md 6-2, 이 불러오기 메모리). waitFrom: 보낸 후보 열쇠(waitKey) → 그 후보를 만든 진료(AC-9403.3).
   * missFrom: 학습 번호 → 그 학습의 잇달아 고침을 보낸 진료들(같은 진료는 한 번, AC-9406.1). 새 loadStart가 지운다
   */
  const waitFrom = new Map<string, string>()
  const missFrom = new Map<string, Set<string>>()
  /** 진료마다 마지막 저절로 학습의 보이던 글·고친 글(학습 창 [조건 바꾸기]의 줄 차이, AC-9301.2). 새 loadStart가 지운다 */
  const lastLearn = new Map<string, { shown: string; edited: string; origins: LineOrigin[] }>()
  /**
   * 메모 설정 저절로 맞추기(specs/memo-auto design.md 7절). autoOn = 이 불러오기에서 받은 memoAutoOn(켜면 editMemo가 후보 대신 고친 자리 물음 ask를 싣는다, AC-10707.3).
   * loadGen = loadStart마다 하나 는다(진행 중 처음 만들기 · 다듬기를 멈춘다). checkedLoad = 첫 점검이 성공한 불러오기 번호(다듬기는 그 뒤에만, AC-10707.2). 새 loadStart가 지운다
   */
  let autoOn = false
  let loadGen = 0
  let checkedLoad: number | null = null

  // ── 메모 칸(TASK-18). 모두 Worker 메모리에만 있다 ──
  /** 직접 확인 기록이 남은 사람의 승인: 내원번호 → 승인한 비트 글(AC-018.14). 풀 때는 지운다: visitMemos는 글이 같으면 다시 승인으로 치므로 남기면 X→Y→X에 되살아난다 */
  const approved = new Map<string, string>()
  /** [바꾸지 않기]를 누른 사람과 [직접 확인했어요]로 보낸 사람(AC-018.14·AC-016.3). 글이 달라져도 풀지 않고, 달 작업 파일에 남아 다시 불러와도 그대로다(account-share AC-20904.1) */
  const declined = new Set<string>()
  /**
   * [뒤에 붙이기]를 고른 사람: 내원번호 → 그때 화면에서 본 비트 메모(AC-6611.1·AC-6611.2). 묶음 항목의 appends가 된다. 사람이 고를 때만 생기고 저절로 생기지 않는다.
   * [바꾸지 않기]·[이 메모로 바꾸기]·[직접 확인했어요]·완료가 지우고, 다시 불러온 비트 메모가 그 글이 아니면 지우고 [바꾸지 않기]로 둔다. 달 작업 파일에 남는다(account-share AC-20904.2)
   */
  const appended = new Map<string, string>()
  /** 고른 것(declined · appended)이 바뀌었는데 저장 답을 아직 못 받은 사람: 내원번호 → 달. 저장된 것 · 다른 컴퓨터의 것보다 앞선다(account-share AC-20904.6) */
  const unsavedPicks = new Map<string, string>()
  /** 이 도우미가 붙이기(appends)를 안다: 화면이 [뒤에 붙이기] 단추를 보여 한 번 눌렀다. 진료마다 저장을 아는 도우미(savesVisits)도 안다. 모르면 되살린 붙이기를 싣지 않는다(withAppend) */
  let appendSeen = false
  /** 묻지 않기(AC-018.22): PC 창만 생략하고 묶음은 이 값과 상관없다. 끝 JSON으로만 바뀌고 오류 봉투로는 바뀌지 않는다. 새 통로에서 거짓으로 돌아간다 */
  let noAsk = false
  /** 지난번 건너뛴 사람: 내원번호 → 그때 글(AC-018.20). 원본 nmAutoHeld처럼 메모리에만 둔다 */
  const held = new Map<string, string>()
  /** 도우미가 같은 날 내원이 여럿이라 돌려준 사람(AC-018.13). 새 [자료 불러오기] 전까지 */
  const foundByPc = new Set<string>()
  /**
   * 비트 메모를 받은 뒤 입력을 마친 사람: 내원번호 → 그때 넣은 글(보낸 묶음에 없던 줄이면 null, AC-018.25). 성공한 다시 불러오기가 지운다.
   * 받은 사본은 입력 전 값이라, 이 사람을 고쳐 완료를 풀면 이 글과 견준다(AC-2202.3)
   */
  const afterEntry = new Map<string, string | null>()
  /** 다른 컴퓨터가 비트의 다른 메모를 보고 골랐는데 이 화면이 받은 사본에는 메모가 없는 사람(account-share AC-20904.3): 비트를 다시 읽을 때까지 '조회 못함'이다(withUnread) */
  const behind = new Set<string>()
  /** 이번 입력 결과가 완료가 아닌 사람: 내원번호 → 결과(날짜별 건수의 재료, AC-019.3). 새 [자료 불러오기]부터는 입력 기록이 대신한다 */
  const inputOutcomes = new Map<string, string>()
  /** 이 불러오기에서 복사로 새로 완료한 사람(AC-3104.4). 메모 보기에서만 완료 전 묶음·차례를 지키고 입력 묶음에는 들지 않는다. 새 loadStart가 비운다 */
  const copiedNow = new Set<string>()
  /**
   * 마지막 답의 unconfirmed(AC-035.4). 날짜를 아는 유일한 자리라 [자료 불러오기]로 지우지 않는다: 띠가 그 날을 불러오라고 한 뒤에도 날짜가 있어야 한다(AC-018.16).
   * keepEdits 없는 loadStart(떠날 때, 사람이나 기관기호가 다를 때)는 지운다: 다른 의원의 사람을 띠에 보이지 않는다
   */
  let lastUnconfirmed: { visitKey: string; date: string }[] = []
  /** 달 칸 저장이 막혔다(AC-018.17). 달 칸 store.load가 성공해야 풀린다 */
  let storeBlocked = false
  /** 아직 PC에 저장되었다는 답을 못 받은 고친 글: 내원번호 → 글과 달. release는 그 고치기가 완료를 풀었다는 뜻이다(AC-2202.7) */
  let unsaved = new Map<string, { text: string; month: string; release?: true; hand?: true }>()
  /** 저장해야 할 달과 그 달의 바뀐 차례. 답이 오면 그 차례까지 저장된 것이다 */
  const dirtyMonths = new Set<string>()
  const monthVersions = new Map<string, number>()
  const savingMonths = new Map<number, { month: string; version: number; /** 이 저장에 실은 진료. 없으면 달 전체다(옛 도우미) */ visits?: readonly string[] }>()
  /** 달마다 아직 저장 답을 못 받은 바뀐 진료: 내원번호 → 바뀐 차례(specs/phone-always AC-19705.1) */
  const dirtyVisits = new Map<string, Map<string, number>>()
  /** 저장 답을 아직 못 받은 완료 표시 · 완료 풀림: 내원번호 → 달. 고친 글은 unsaved에 있다(AC-19705.4) */
  const doneChanged = new Map<string, string>()
  /** 이 화면에서 글을 고쳤고 아직 그 글을 보내지 않은 사람: 내원번호 → 달. 저장된 뒤에도 남긴다: 그새 다른 쪽이 넣었는지 다시 읽을 때 본다(releaseEdited) */
  const editedHere = new Map<string, string>()
  /** 달 칸을 받은 불러오기 번호: 같은 번호로 또 오면 저장된 작업만 다시 읽은 것이다 */
  let storeLoad: number | null = null
  /** 도우미가 진료마다 저장(visits)을 아는가. 화면이 알리고 새 통로에서 거짓으로 돌아간다(AC-19705.3) */
  let savesVisits = false
  let busySaves = 0
  let saveTimer: ReturnType<typeof setTimeout> | null = null
  /** 보낸 입력 묶음. 답을 기다리는 동안 다음 묶음을 보내지 않는다 */
  let inputRun: InputRun | null = null
  /** 화면에서 본 대로 보낼 것(inputPlan, specs/phone-always AC-19705.4) */
  let seenPlan: string | null = null
  /** 폰 넣기를 준비하는(해시를 셈하는) 중: 다른 기기의 고치기가 끼면 고치기 전 글이 들어간다(AC-19120.5) */
  let phoneStarting = false
  /** 짝마다 폰이 서명해 보낸 승인(specs/phone-memo design.md 4-1). 한 번 넣으면 버린다. 다른 기기의 승인과 섞지 않는다(AC-19118.4) */
  const phoneApprovals = new Map<string, { span: PhoneSpan; at: string; nonce: string; sig: string; all: string[] }>()
  /** 짝마다 마지막 목록의 id → 내원 열쇠. 고치기는 그 기기가 받은 목록에 있던 사람만(AC-19118.5) */
  const phoneIds = new Map<string, Map<string, string>>()
  /** 마지막 폰 입력의 차례 id · 모두 수, 끝 글 */
  let phoneOrder: { order: string[]; total: number } | null = null
  let phoneDone: Extract<PcSay, { k: 'done' }> | null = null
  /** 저장 답을 기다리는 폰 고치기: 물음 번호 → 그날(기간) · 남은 저장 표 · 먼저 온 실패 번호(fix-round1 K8) */
  const phoneEdits = new Map<number, { span: PhoneSpan; tickets: Set<number>; code: string | null }>()
  /** 마지막 결과: [이어서 하기]·[다시 하기]·[엑셀로 저장]의 재료 */
  /** 마지막 입력 결과에서 left로 센 사람(결과 줄이 없는 사람 + 미처리) — 폰 끝 글이 줄과 겹치지 않게 센다 */
  let lastLeft: ReadonlySet<string> = new Set()
  let lastInput: { items: InputItem[]; code: string | null; resume: string[]; retry: string[]; placeholders: Map<string, { date: string | null; month: string }>; rows: import('@/lib/precheck/excel').InputExcelRow[] } | null = null

  /** 특정내역 문구를 채우는 재료(specs/dx-input REQ-18511): 메모 보기가 분석해 둔 진료를 다시 쓴다 */
  function memoOf(visitKey: string) {
    currentViews()
    const visit = learnCache.get(visitKey)?.visit
    return engineNow && visit ? { engine: engineNow, visit } : null
  }
  /** 청구메모와 함께 넣을 특정내역 · 상병(specs/dx-input). 메모 완료 · 고친 글 · 입력 기록과 섞이지 않는다 */
  const extras = createExtras({ month: () => current, view: () => lastCheck?.view ?? null, store: (month) => extraStoreOf(work.extras, month), file: (month) => work.months.get(month), isStuck: (key) => isStuckNow(key), memo: memoOf })
  /** 특정내역 · 상병이 바뀐 달을 저장한다 */
  const saveExtras = (visitKey: string, month: string | null) => {
    if (month === null) return
    markVisit(month, visitKey)
    saveMonth(month)
  }

  /** 컴퓨터끼리 맞추기(specs/claim-share, ADR-111) */
  const share = createShare({
    post: deps.post,
    take: async (id) => {
      const taken = await assembler.take(id)
      return taken.ok ? { ok: true, value: taken.text } : PARTIAL
    },
    // 늘 연결의 넣기가 묶음 사이에 다시 읽는 때는 넣는 중이 아니다(specs/phone-always AC-19705.2)
    ready: (load) => load === latestLoad && current !== null && !storeBlocked && (inputRun === null || inputRun.phone?.reread?.wait === true),
    visits: ({ from, to }) => (current?.visits ?? []).filter((visit) => compareYmd(visit.date, from) >= 0 && compareYmd(visit.date, to) <= 0),
    visit: (key) => current?.visits.find((visit) => visit.key === key),
    file: (month) => work.months.get(month),
    finished: (key) => work.journal.get(key) === 'done' && !work.released.has(key),
    entered: (key) => work.journal.get(key) === 'done',
    touched: (key) => unsaved.has(key) || editedHere.has(key) || doneChanged.has(key) || unsavedPicks.has(key) || extras.isUnsaved(key),
    apply: applyShared,
  })

  /** 조각이 다 오지 않았다(AC-009.2): 그 id의 조각은 assemble이 버렸다. 화면에 알리기만 한다 */
  const postPartial = (id: string) => deps.post({ type: 'partial', id, code: 'E-CLAIM-PARTIAL' })

  /**
   * 서버에서 읽은 설정을 도우미 사본으로 저장한다(AC-013.9). 글자는 포트로 바로 간다. 칸은 settings 하나뿐이다: 달 칸과 한 호출에 섞으면 파일 하나만 막혀도 호출 전체가 같은 번호로 거절된다.
   * 도우미가 거절해도(Phase 3 전 E-HELPER-UNKNOWN-COMMAND, 다른 병원의 settings.dat E-BIT-HOSPITAL-MISMATCH) 파일은 그대로이고 점검도 그대로다. 그 거절이 '건너뜀'이다
   */
  function saveCopy(settings: CheckSettings) {
    if (!deps.toPort) return
    const ticket = nextTicket++
    savingCopies.set(ticket, settings)
    deps.toPort({ type: 'send', ticket, cmd: 'store.save', payload: JSON.stringify({ settings }) })
  }

  /** 화면의 check(AC-013.5·AC-013.9·AC-013.14). 어떤 경우에도 답한다: 답이 없으면 화면이 기다리다 멈춘다. 오류 답에는 번호만 싣는다 */
  async function runCheck(check: number, load: number, visible: DateRange, fromScreen: unknown): Promise<void> {
    const fail = (code: ErrorCode) => {
      lastCheck = null
      deps.post({ type: 'check', check, load, ok: false, code })
    }
    const tables = await loadTables()
    if (!tables.ok) return fail(tables.code)
    // 번호는 표를 기다린 뒤에 본다(month와 같음): 기다리는 사이에 온 새 불러오기를 놓치지 않는다
    if (load !== latestLoad || !current) return fail('E-CLAIM-PARTIAL')
    const fromServer = fromScreen !== null
    const settings = fromServer ? readCheckSettings(fromScreen) : settingsCopy
    if (!settings) return fail('E-SETTINGS-FAILED')
    let view: Outcome<ClaimView>
    try {
      view = claimView(current, tables.value, settings, work.saved, visible, finishedKeys(), work.byHand)
    } catch {
      return fail('E-RULES-LOAD-FAILED') // 엔진의 뜻밖의 오류. 원래 글은 환자 글자를 담을 수 있어 싣지 않는다
    }
    if (!view.ok) return fail(view.code)
    // 승인은 사람이 나란히 본 글에만 친다: 자동 메모 글이 달라졌으면 푼다(AC-018.14). 실패한 점검은 여기 오지 않아 풀지 않는다
    const textOf = () => new Map(currentViews().memos.map((memo) => [memo.visitKey, memo.text]))
    const shownBefore = approved.size > 0 ? textOf() : null
    lastCheck = { check, view: view.value }
    // 병원 문구 검사는 점검 때 한 번이다: 코드 칸·코드 단추는 사람마다 코드마다 사전을 찾는다(AC-018.10·AC-018.11)
    const phrases = phraseCheckOf(settings.phrases).checked
    memoContext = { tables: tables.value, settings, visible, codes: phrases.ok ? phrases.value : null }
    viewsCache = null
    if (shownBefore) {
      const shownNow = textOf()
      for (const key of approved.keys()) if (shownNow.get(key) !== shownBefore.get(key)) approved.delete(key)
    }
    postDayCounts()
    checkedLoad = load
    deps.post({ type: 'check', check, load, ok: true, view: view.value, usedCopy: fromServer ? null : settings })
    if (fromServer) saveCopy(settings)
    saveDirtyMonths() // 막힌 동안 남긴 고친 글이 있으면 달 칸이 다시 읽힌 지금 저장한다(AC-018.17)
    postMemoBook() // 점검 답 · 도우미 저장을 늦추지 않게 맨 뒤에(specs/memo-book AC-10502.1)
  }

  /**
   * 그 의원 지난 메모 한 장(specs/memo-book design.md 2절, AC-10502.1). 첫 점검 성공 뒤 불러오기마다 한 번 보낸다(화면이 서버에 올린다, useMemoBookUpload).
   * 금지어는 불러온 기간 진료의 이름(2자 이상) · 차트번호(6자 이상, 앞 0을 뗀 글도): 짧은 차트번호 '30'이 '도수치료 30분'을 지우지 않게.
   * 장이 null이면 보내지 않는다. 곁일이다: 만들다 난 오류는 버리고(원래 글은 환자 글자를 담을 수 있어 어디에도 싣지 않는다) 다음 불러오기에 다시 만든다
   */
  function postMemoBook() {
    if (!current || latestLoad === null || bookSentFor === latestLoad) return
    const load = latestLoad
    bookSentFor = load
    try {
      const book = buildMemoBook({ history: current.history, catalog: current.catalog, range: current.historyRange, focus: current.period, forbidden: loadForbidden(current.visits) })
      if (book) deps.post({ type: 'memoBook', load, book })
    } catch {
      // 원래 글은 환자 글자를 담을 수 있어 어디에도 싣지 않는다. 장은 곁일이라 점검 · 메모 칸은 그대로다
    }
  }

  // ── 달 칸 저장(AC-018.2·AC-018.17) ──

  /** 고친·완료한 글이 바뀐 진료와 그 달을 적어 둔다 */
  function markVisit(month: string, visitKey: string) {
    monthVersions.set(month, (monthVersions.get(month) ?? 0) + 1)
    keepDirty(month, visitKey)
  }
  /** 저장해야 할 진료로 둔다(차례는 그대로) */
  function keepDirty(month: string, visitKey: string) {
    dirtyMonths.add(month)
    const visits = dirtyVisits.get(month) ?? new Map<string, number>()
    dirtyVisits.set(month, visits.set(visitKey, monthVersions.get(month) ?? 0))
  }
  /** 실은 진료(sent, 없으면 모두)가 그 차례까지 저장됐다: 싣지 않았거나 그 뒤 또 바뀐 진료만 남긴다 */
  function settleVisits(month: string, version: number, sent?: readonly string[]) {
    const visits = dirtyVisits.get(month) ?? new Map<string, number>()
    const settled: string[] = []
    for (const key of sent ?? [...visits.keys()]) {
      const at = visits.get(key)
      if (at === undefined || at > version) continue
      visits.delete(key)
      doneChanged.delete(key)
      unsaved.delete(key)
      unsavedPicks.delete(key)
      extras.saved(key)
      settled.push(key)
    }
    share.saved(settled) // 다른 컴퓨터에도 보이게 올린다(specs/claim-share AC-20603.2)
    if (visits.size === 0) dirtyMonths.delete(month)
  }
  /** 새 도우미에 실을 수 없는 진료(명령 표 한도보다 긴 번호)가 저장을 기다린다: 달 전체로 보내 다른 쪽 글을 덮지 않고, 저장하지 못했다고 알린다(AC-19705.6) */
  const tooLong = (key: string) => savesVisits && key.length > MAX_VISIT_KEY
  const cannotSave = () => [...dirtyVisits.values()].some((visits) => [...visits.keys()].some(tooLong))
  const postSaveFailed = () => deps.post({ type: 'memoSave', ok: false, code: 'E-STORE-FAILED', blocked: storeBlocked })

  /**
   * 그 달의 store.save. 칸은 month·drafts·done뿐이다: settings·contact와 한 호출에 섞으면 파일 하나만 막혀도 호출 전체가 같은 번호로 거절된다.
   * 웹이 보내는 journal은 도우미가 저장하지 않으므로 보내지 않는다. store.load로 그 달을 받지 못했으면 보내지 않는다: 칸 전체를 바꾸므로 받지 못한 고친 메모를 덮는다(AC-018.17).
   * 새 도우미에는 바뀐 진료 목록(visits)을 더해 그 진료만 바꾸게 한다: 청구 탭과 늘 연결이 같은 달을 함께 고쳐도 서로 덮지 않는다(specs/phone-always AC-19705.1).
   * 목록이 한도를 넘으면 앞에서부터 나눠 잇달아 보낸다. 새 도우미에는 어떤 때도 달 전체를 보내지 않는다(AC-19705.6)
   */
  function saveMonth(month: string) {
    const file = work.months.get(month)
    if (!deps.toPort || storeBlocked || !file) return
    const send = (visits?: readonly string[]) => {
      const ticket = nextTicket++
      savingMonths.set(ticket, { month, version: monthVersions.get(month) ?? 0, visits })
      deps.toPort!({ type: 'send', ticket, cmd: 'store.save', payload: JSON.stringify({ month, drafts: Object.fromEntries(file.drafts), done: Object.fromEntries(file.done), visits }) })
    }
    if (!savesVisits) return send()
    const changed = [...(dirtyVisits.get(month)?.keys() ?? [])]
    const visits = changed.filter((key) => !tooLong(key))
    const limit = deps.saveLimit ?? MAX_SAVE_VISITS
    for (let from = 0; from < visits.length; from += limit) send(visits.slice(from, from + limit))
    if (visits.length < changed.length) postSaveFailed()
  }
  function saveDirtyMonths() {
    for (const month of dirtyMonths) saveMonth(month)
  }
  /** 잠시 뒤 남은 달을 다시 저장한다 */
  function saveSoon() {
    saveTimer ??= setTimeout(() => {
      saveTimer = null
      saveDirtyMonths()
    }, SAVE_AGAIN_MS)
  }

  /**
   * 저장된 작업만 다시 읽었을 때(specs/phone-always AC-19705.4): 저장 답을 아직 못 받은 완료 표시와 완료 풀림(글을 고치지 않은 것)을 앞서 쥐고 있던 것에서 다시 얹는다.
   * 새 [자료 불러오기]는 loadStart가 비워 지금과 같다
   */
  function keepDone(before: StoredWork) {
    for (const [key, month] of doneChanged) {
      const file = work.months.get(month)
      const old = before.months.get(month)
      const mark = old?.done.get(key)
      if (!file || mark === undefined) continue
      if (mark === false) {
        releaseDone(key, month)
        continue
      }
      work.done.add(key)
      work.released.delete(key)
      if (typeof mark === 'string') work.saved.set(key, work.saved.get(key) ?? mark)
      file.done.set(key, mark)
      const from = old?.done.get(recordKey(key))
      if (typeof from !== 'string') continue
      work.appendedFrom.set(key, from)
      file.done.set(recordKey(key), from)
    }
  }

  /** 받아 둔 칸에 남은 고친 글과 완료 풀림을 다시 얹는다(막힌 채 새 [자료 불러오기]를 해도 고친 메모가 남는다, AC-018.17·AC-2202.7) */
  function applyUnsaved() {
    for (const [key, { text, month, release, hand }] of unsaved) {
      putDraft(key, month, text, hand === true)
      if (release) releaseDone(key, month)
      keepDirty(month, key)
    }
    for (const [key, month] of unsavedPicks) {
      putPick(key, month)
      keepDirty(month, key)
    }
    for (const { month, visitKey } of extras.apply()) keepDirty(month, visitKey)
    viewsCache = null
  }

  // ── 고른 것([바꾸지 않기] · [뒤에 붙이기])을 달 작업 파일에 둔다(specs/account-share REQ-20904) ──

  const pickOf = (key: string): string | undefined => {
    const seen = appended.get(key)
    return declined.has(key) ? PICK_KEEP : seen === undefined ? undefined : PICK_APPEND + seen
  }
  function putPick(key: string, month: string) {
    const drafts = work.months.get(month)?.drafts
    const cell = pickOf(key)
    if (cell === undefined) drafts?.delete(pickKey(key))
    else drafts?.set(pickKey(key), cell)
  }
  /** 고른 것이 바뀐 사람을 저장할 진료로 둔다. 그대로면 아무것도 하지 않는다. save가 거짓이면 바로 보내지 않는다(뒤에 saveDirtyMonths가 보내는 곳). month는 불러온 자료에 없는 사람의 달이다 */
  function keepPick(key: string, save = true, month = current?.visits.find((visit) => visit.key === key)?.month) {
    if (month === undefined || pickOf(key) === work.months.get(month)?.drafts.get(pickKey(key))) return
    putPick(key, month)
    unsavedPicks.set(key, month)
    markVisit(month, key)
    if (save) saveMonth(month)
  }
  /** 저장된 칸 하나 → 고른 것. 이 화면에서 고르고 아직 저장하지 못한 것이 앞선다 */
  function takePick(key: string, cell: string | undefined) {
    if (unsavedPicks.has(key)) return
    declined.delete(key)
    appended.delete(key)
    if (cell === undefined) return
    approved.delete(key)
    if (cell.startsWith(PICK_APPEND)) appended.set(key, cell.slice(PICK_APPEND.length))
    else declined.add(key) // 모르는 값도 비트 글을 바꾸지 않는 쪽으로 본다
  }
  /** 저장된 작업을 읽었다: 고른 것을 그 칸대로 되살린다. 넣는 사이 탭을 닫아 도우미 기록에만 완료가 남은 사람의 [뒤에 붙이기]는 지운다(AC-20904.4) */
  function takePicks() {
    const cells = new Map<string, { month: string; value: string }>()
    for (const [month, file] of work.months) for (const [key, value] of file.drafts) if (key.startsWith(PICK)) cells.set(key.slice(PICK.length), { month, value })
    for (const key of new Set([...declined, ...appended.keys(), ...cells.keys()])) takePick(key, cells.get(key)?.value)
    const finished = finishedKeys()
    for (const key of [...appended.keys()]) {
      if (!finished.has(key)) continue
      appended.delete(key)
      keepPick(key, false, cells.get(key)?.month)
    }
  }

  /**
   * 고친 글을 메모리와 달 칸 drafts에 둔다. hand = 부위 메모가 없는 진료에 직접 쓴 글(memo-write-own): 표시를 함께 두고, 모두 지웠으면 글과 표시를 함께 지워 '메모 없음'으로 되돌린다(AC-19202.4)
   */
  function putDraft(key: string, month: string, text: string, hand: boolean) {
    const drafts = work.months.get(month)?.drafts
    const erased = hand && isBlankTyped(text)
    if (erased) {
      work.saved.delete(key)
      drafts?.delete(key)
    } else {
      work.saved.set(key, text)
      drafts?.set(key, text)
    }
    if (hand && !erased) {
      work.byHand.add(key)
      drafts?.set(handKey(key), '1')
    } else {
      work.byHand.delete(key)
      drafts?.delete(handKey(key))
    }
  }

  /**
   * 폰(다른 쪽 Worker)이 이미 넣은 사람을 이 화면이 모르고 고쳤다(specs/phone-always AC-19705.4): 다시 읽어 새로 완료가 됐는데 완료로 적힌 글이 고친 글과 다르거나 무엇이었는지 모르면
   * 완료를 풀어 '메모 바꿈'으로 다시 묶음에 들게 하고 저장한다. 같은 글이면 완료 그대로다(두 번 넣지 않게).
   * 비트에 든 글은 받은 사본과 달라졌다: 적힌 글을 알면 그 글, 모르면 비트 메모를 다시 읽을 때까지 '조회 못함'이다(withUnread). 그 사람을 넣으려는 누름은 막히고(startInput) 화면이 비트 메모를 다시 읽는다.
   * 새 [자료 불러오기](again 거짓)는 비트 메모도 함께 받아 그것과 견준다
   */
  function releaseEdited(before: StoredWork, wasDone: ReadonlySet<string>, again: boolean) {
    for (const [key, month] of editedHere) {
      const file = work.months.get(month)
      const draft = file?.drafts.get(key)
      if (!file || draft === undefined || wasDone.has(key)) continue
      const mark = file.done.get(key)
      if (mark === false) {
        // 이어 주는 쪽이 완료로 굳히지 않은 사람: 이미 풀려 있고, 비트 글이 바뀐 것만 새로 안다
        if (work.journal.get(key) !== 'done' || before.journal.get(key) === 'done') continue
      } else {
        if (!finishedKeys().has(key) || (typeof mark === 'string' && sameTyped(mark, draft))) continue
        releaseDone(key, month)
        const kept = unsaved.get(key)
        if (kept) unsaved.set(key, { ...kept, release: true })
        doneChanged.set(key, month)
        markVisit(month, key)
        saveMonth(month)
      }
      if (!again) continue
      const from = work.appendedFrom.get(key)
      afterEntry.set(key, typeof mark !== 'string' ? null : from === undefined ? mark : joinedMemo(from, mark))
    }
    viewsCache = null
  }

  /**
   * 다른 컴퓨터에서 온 것을 받아 둔 작업에 두고 도우미에 저장한다(specs/claim-share AC-20603.1 · AC-20603.6): 그 진료 칸을 통째로 바꾸고 다시 읽는다.
   * 이미 점검한 화면이 모르던 완료가 온 사람(news)은 비트에 든 글이 받은 사본과 달라졌다: 완료가 풀려 있거나 여기서 풀면 비트 메모를 다시 읽을 때까지 '조회 못함'이다(withUnread, AC-20604.4)
   */
  function applyShared(taken: readonly SharedTake[], marks: readonly SharedMark[]) {
    const months = new Set<string>()
    const mark = (key: string, month: string, print: string) => {
      work.months.get(month)?.drafts.set(syncKey(key), print)
      markVisit(month, key)
      months.add(month)
    }
    for (const { visit, state, print, memo, news, lost } of taken) {
      const { key, month } = visit
      const file = work.months.get(month)
      if (!file) continue
      putState(file, key, state)
      if (lost !== undefined) file.drafts.set(wasKey(key), lost)
      for (const cells of [work.saved, work.byHand, work.done, work.released, work.appendedFrom]) cells.delete(key)
      // 특정내역 · 상병만 받았으면 여기서 고치던 메모의 저장 기다림 · 승인은 그대로다
      if (memo) for (const kept of [approved, editedHere, unsaved, doneChanged]) kept.delete(key)
      if (news && checkedLoad === latestLoad) afterEntry.set(key, null)
      extras.saved(key)
      const store = extraStoreOf(work.extras, month)
      for (const cells of [store.drafts, store.done]) for (const cell of cells.keys()) if (ownerOf(cell) === key) cells.delete(cell)
      takeCells(work, month, Object.entries(state.d), Object.entries(state.x))
      const cell = state.d[pickKey(key)]
      if (unsavedPicks.has(key)) putPick(key, month) // 아직 저장하지 못한 것이 앞선다: 파일에도 다시 두어 함께 저장되고 다음에 올라가게(AC-20904.6)
      else {
        takePick(key, cell)
        const mine = current?.visits.find((one) => one.key === key)
        // 막 불러온 때(점검 전)의 사본은 새것이다
        if (cell !== undefined && checkedLoad === latestLoad && mine && bitMemoOf(bitMemos, mine) === '') behind.add(key)
      }
      mark(key, month, print)
    }
    for (const { visit, print } of marks) if (work.months.has(visit.month)) mark(visit.key, visit.month, print)
    if (taken.length > 0) viewsCache = null
    for (const month of months) saveMonth(month)
    if (taken.length > 0) postDayCounts()
  }

  /** 완료를 푼다(AC-2202.1): 완료 표시를 지우고 달 칸 done에 false를 둔다. journal의 done은 도우미 것이라 그대로이고 released가 앞선다 */
  function releaseDone(key: string, month: string) {
    work.done.delete(key)
    work.released.add(key)
    work.months.get(month)?.done.set(key, false)
  }

  // ── 메모 칸 보기 모양 ──

  function currentViews(): MemoViews {
    if (!current || !memoContext) return { memoBlocked: null, memos: [] }
    if (!viewsCache) {
      kindsCache = new Map()
      learnCache = new Map()
      learnNow = null
      engineNow = null
      fillCache = new Map()
      cartilageNow = []
      const { checked, fallback } = phraseCheckOf(memoContext.settings.phrases)
      viewsCache = memoViewsOf(current, memoContext.tables, checked, work.saved, kindsCache, undefined, {
        finished: finishedKeys(),
        byHand: work.byHand,
        fallback,
        learnOut: learnCache,
        setupOut: (setup) => (learnNow = setup),
        engineOut: (engine) => (engineNow = engine),
        today: today(),
        fillOut: fillCache,
        cartilageOut: (names) => (cartilageNow = names),
      })
      unusedLearned = new Map([...learnCache].flatMap(([key, { eligible, used, text }]) => (eligible || !used.length ? [] : [[key, { text, unfinished: unfinished(text) }] as const])))
    }
    return viewsCache
  }

  /** 자동 메모가 없는 진료에 사람이 직접 쓴 글인가(memo-write-own). 메모 보기를 먼저 만든다 */
  const typedNow = (key: string): boolean => currentViews().memos.some((memo) => memo.visitKey === key && memo.typed === true)

  /** 사람이 고친 글이 있는 진료(달 칸 drafts·저장 답을 못 받은 고친 글, claim-learn AC-9318.1) */
  function draftedKeys(): ReadonlySet<string> {
    const keys = new Set(unsaved.keys())
    for (const file of work.months.values()) for (const key of file.drafts.keys()) if (!isExtraKey(key) && !key.startsWith(HAND_RECORD) && !key.startsWith(PICK) && !isShareMark(key)) keys.add(key)
    return keys
  }

  /**
   * 끝낸 글에서 지킨 학습(claim-memo-tune design.md 6-2·4-4, AC-9406.2·AC-9407.2): 그 진료에 덧씌운 학습(학습을 쓰는 진료일 때만) 가운데 끝낸 글에 그 틀이 남은 것.
   * 사람이 고친 글이어도 본다. 자동 메모가 없는 진료에 직접 쓴 글(typed)은 지킨 것이 아니라 보지 않는다(memo-write-own AC-19203.1). 메모 보기를 먼저 만든다
   */
  function keptNow(key: string, text: string | undefined): string[] {
    if (typedNow(key)) return []
    const learn = learnCache.get(key)
    const setup = learnNow
    if (text === undefined || !learn?.eligible || !learn.used.length || !setup) return []
    return keptLearned({ used: learn.used, rules: setup.rules, text, words: setup.words })
  }

  /**
   * 끝낸 글의 반대 증거(claim-memo-tune design.md 11-3, AC-9416.1·AC-9416.2): 저절로 학습 켬이고 학습을 쓰는 진료(eligible)면 쓰인 학습이 없어도,
   * 병원 문구 후보 가운데 그 진료 엔진 글에서 줄 틀·조건(줄 정보)과 맞는 엔진 줄이 끝낸 글에 그대로(앞뒤 빈칸 무시) 남은 후보 번호. keptNow와 같은 때에 부른다
   */
  function counterNow(key: string, text: string | undefined): string[] {
    if (typedNow(key)) return []
    const learn = learnCache.get(key)
    const setup = learnNow
    const waits = Array.isArray(setup?.phrases.learnWait) ? setup.phrases.learnWait : []
    if (text === undefined || !learn?.eligible || !setup?.autoLearn || !waits.length) return []
    const facts = waits.some((wait) => wait.when?.line) ? (engineNow?.lineFacts(learn.visit) ?? []) : []
    return counterWaits({ waits, engine: learn.engine, text, ctx: learnContext(learn.visit, setup, { facts }), lineJoin: setup.lineJoin })
  }

  /** 끝냄 한 번(복사 완료 하나·묶음 입력 하나)의 learnUsed: 지킨 학습과 지울 후보를 각각 겹침 없이. 둘 다 비면 보내지 않는다(design.md 11-3·11-4) */
  function postLearnUsed(used: readonly string[], drops: readonly string[]) {
    const ids = [...new Set(used)]
    const dropWaits = [...new Set(drops)]
    if (ids.length || dropWaits.length) deps.post({ type: 'learnUsed', ids, ...(dropWaits.length ? { dropWaits } : {}) })
  }

  /** 증상 줄 종류는 메모 보기와 함께 만들고 함께 버린다(AC-2601.1) */
  function lineKinds(): ReadonlyMap<string, readonly string[]> {
    currentViews()
    return kindsCache
  }

  /** 코드 사전 찾기(원본 cm: 글자 그대로 → 대문자 → 소문자). 병원 문구의 CODEMAP을 쓰고, 지운 코드는 없는 코드다 */
  function codeInfo(code: string) {
    const codes = memoContext?.codes
    if (!codes) return null
    const { CODEMAP, CODEMAP_DEL } = codes
    for (const key of [code, code.toUpperCase(), code.toLowerCase()]) if (Object.hasOwn(CODEMAP, key) && !CODEMAP_DEL.includes(key)) return CODEMAP[key]
    return null
  }

  /** 고른 기간의 진료 + 비교 상태 */
  function memoRows(): { rows: VisitMemo[]; visitOf: Map<string, Visit>; views: MemoViews } {
    const views = currentViews()
    const visible = memoContext?.visible
    const inside = visible ? (current?.visits ?? []).filter((visit) => inRange(visit.date, visible)) : []
    const sameDay = new Map<string, number>()
    for (const visit of inside) sameDay.set(`${visit.chart}|${visit.date}`, (sameDay.get(`${visit.chart}|${visit.date}`) ?? 0) + 1)
    const visitOf = new Map(inside.map((visit) => [visit.key, visit]))
    const drafted = draftedKeys()
    const rows = visitMemos(inside, views.memos, { atLoad: memosAtLoad, latest: bitMemos, journal: work.journal, approved, declined, entered: enteredReleased(), appendedFrom: work.appendedFrom, learned: unusedLearned })
      .map(withUnread)
      .map(withAppend)
      .map((row) => withLearnMarks(row, visitOf.get(row.key)!, sameDay, drafted))
    dropStaleRecords(rows)
    return { views, rows, visitOf }
  }

  /**
   * 메모 줄 표시(claim-learn): 쓰인 학습 꼬리표(AC-9302.6)·빈칸 수(AC-9307.1)·하루 두 번(AC-9309.1). 뜻이 있을 때만 칸을 싣는다.
   * 메모 글·비교·입력 대상 규칙은 바꾸지 않는다
   */
  function withLearnMarks(row: VisitMemo, visit: Visit, sameDay: ReadonlyMap<string, number>, drafted: ReadonlySet<string>): VisitMemo {
    const learn = learnCache.get(row.key)
    const tags = usesLearning(learn, row.text, drafted.has(row.key)) ? learnedTags(learn.used, learnNow?.rules ?? []) : []
    const holes = holeCount(row.text)
    const count = sameDay.get(`${visit.chart}|${visit.date}`) ?? 1
    // 지난 메모로 채운 줄은 그 줄이 지금 글에 그대로 있을 때만 싣는다(claim-memo-tune AC-9410.5)
    const shownLines = new Set(row.text.split('\n').map((line) => line.trim()))
    const fills = (fillCache.get(row.key) ?? []).filter((fill) => shownLines.has(fill.line.trim()))
    if (!tags.length && !holes && count < 2 && !fills.length) return row
    return {
      ...row,
      ...(tags.length ? { learned: tags } : {}),
      ...(holes ? { holes, holeChoices: holeChoicesOf(row.text, learn, visit, drafted.has(row.key)) } : {}),
      ...(count > 1 ? { sameDay: count } : {}),
      ...(fills.length ? { prevFill: fills } : {}),
    }
  }

  /**
   * 빈칸마다 단추 재료(claim-learn AC-9307.2, claim-memo-tune design.md 6-3). 글의 빈칸 차례로 holeCount와 같은 수다. 꼬리표(hints)는 하나라도 있을 때만 싣는다.
   * [좌우 확인] → 병원 좌우 표기 셋(표기를 고르지 않았으면 Rt·Lt·both). [부위 확인] → 엔진 siteChoices의 그 줄 후보: 엔진 글에서 [부위 확인]이 있는 줄과
   * siteChoices가 줄 차례로 하나씩이라 수가 같을 때만 줄 글로 잇는다(엔진 글의 다른 [부위 확인]과 헷갈리지 않게). 못 이으면 그 진료 부위. 차례·꼬리표는 주상병·60일 안 지난 메모(REQ-9411).
   * [회차 확인] → 지난 메모 다음 회차 + 1~5(REQ-9412.1). [레벨 확인] → 그날 차트 줄의 레벨(REQ-9412.2). [약 확인: 이름] → 고치지 않은 글이면 약 이름과 그날 시술(REQ-9413.1).
   * 지난 메모는 불러온 12개월 이력만 보고 꼬리표의 날짜로만 화면에 간다(AC-9410.6)
   */
  function holeChoicesOf(text: string, learn: VisitLearn | undefined, visit: Visit, drafted: boolean): HoleChoice[] {
    const setup = learnNow
    const style = setup?.phrases.TPL.sideStyle
    const sides = typeof style === 'string' && Object.hasOwn(SIDE_STYLES, style) ? SIDE_STYLES[style] : PLAIN_SIDES
    const sideChoices = [sides.rt, sides.lt, sides.both]
    const byLine = new Map<string, SiteChoice>()
    let regions: string[] = []
    if (learn) {
      regions = visitRegions(learn.visit).map((key) => RG_EN[key] ?? key)
      const holeLines = learn.engine
        .split('\n')
        .map((line) => line.trim())
        .filter((line) => line.includes(MISS_SITE))
      const entries = engineNow?.siteChoices(learn.visit) ?? []
      if (entries.length === holeLines.length) holeLines.forEach((line, at) => byLine.set(line, entries[at]))
    }
    const history = current?.history
    const main = mainRegions(visit.dx ?? [])
    const withHints = (hole: string, made: { choices: string[]; hints: (string | null)[] }): HoleChoice =>
      made.hints.some((hint) => hint !== null) ? { hole, choices: made.choices, hints: made.hints } : { hole, choices: made.choices }
    const siteHole = (hole: string, line: string): HoleChoice => {
      const entry = byLine.get(line)
      const code = entry?.code
      const info = code ? codeInfo(code) : null
      const past = code && history ? prevMemoOf(history, visit.chart, visit.date, PREV_MEMO_DAYS, code) : null
      const names = [info?.n, info?.displayName, info?.bitName].filter((name): name is string => typeof name === 'string' && name.trim() !== '')
      const joint = !!code && JOINT_CODES.has(String(info?.standardCode || code).toUpperCase())
      return withHints(
        hole,
        siteHoleChoices({
          choices: entry ? entry.choices : regions,
          ...(code ? { code } : {}),
          main,
          prev: past ? { date: past.date, regions: memoLineRegions(past.memo, names) } : null,
          siteName: (key) => RG_EN[key] ?? key,
          only: joint ? IA_REGIONS : null,
        }),
      )
    }
    const roundHole = (hole: string): HoleChoice => {
      const templates = [setup?.phrases.TPL.ara, ...Object.values(setup?.phrases.CODEMAP ?? {}).map((row) => row.cartilageMemo)]
      const folded = templates.some((value) => typeof value === 'string' && /\{회차\}\s*회차/.test(value))
      const past = history ? prevRoundOf(history, visit.chart, visit.date, PREV_MEMO_DAYS, cartilageNow) : null
      return withHints(hole, roundHoleChoices(past, folded))
    }
    const drugHole = (hole: string, name: string): HoleChoice => {
      if (drafted || !learn || !engineNow) return { hole, choices: [] }
      return { hole, choices: [], drug: { name, procs: procsOf(learn.visit, engineNow) } }
    }
    return [...text.matchAll(HOLES)].map((found) => {
      const hole = found[0]
      const start = text.lastIndexOf('\n', found.index) + 1
      if (hole === MISS_SIDE) return { hole, choices: sideChoices }
      if (hole === MISS_SITE) {
        const end = text.indexOf('\n', found.index)
        return siteHole(hole, text.slice(start, end < 0 ? undefined : end).trim())
      }
      if (hole === MISS_ROUND) return roundHole(hole)
      if (hole === MISS_LEVEL) {
        // 빈칸 앞에 척추 글자가 있으면(사이가 빈칸뿐이어도) 틀이 그 글자를 이미 쓴다(L[레벨 확인]·L [레벨 확인] → 숫자 쪽만)
        return { hole, choices: levelHoleChoices(learn?.visit.lines ?? [], levelHoleHead(text.slice(start, found.index))) }
      }
      const drug = DRUG_HOLE.exec(hole)
      return drug ? drugHole(hole, drug[1]) : { hole, choices: [] }
    })
  }

  /** 그날 시술(엔진 procKeys 차례, 약 넣기·빼기의 키)과 그 이름(코드 사전 n, 없으면 코드) */
  function procsOf(visit: MemoVisit, engine: MemoEngine): { key: string; name: string }[] {
    const names = new Map<string, string>()
    for (const line of visit.rx) {
      const info = codeInfo(line.code)
      if (info?.k !== 'proc') continue
      const key = String(info.standardCode || line.code).toUpperCase()
      if (!names.has(key) && info.n) names.set(key, info.n)
    }
    return [...engine.procKeys(visit)].map((key) => ({ key, name: names.get(key) ?? key }))
  }

  /**
   * 붙임 기록을 지운다(AC-6611.3). 기록이 없으면 아무것도 하지 않는다. 기록은 그 진료의 달 칸에 있지만 어느 달이든 찾아 지우고 저장할 달로 적는다.
   * save가 거짓이면 바로 보내지 않는다(뒤에 saveDirtyMonths가 보내는 곳)
   */
  function dropRecord(key: string, save = true) {
    if (!work.appendedFrom.delete(key)) return
    for (const [month, file] of work.months) {
      if (!file.done.delete(recordKey(key))) continue
      markVisit(month, key)
      if (save) saveMonth(month)
    }
  }

  /**
   * 비트 글이 붙임 기록의 합친 글(앞 글 + 줄바꿈 + 우리 메모)이 아니게 된 사람의 기록을 지운다(AC-6611.3): 글이 돌아와도 되살아나지 않는다.
   * 읽지 못한 사람과 이 화면에서 입력을 마친 뒤 비트 메모를 다시 읽지 않은 사람(afterEntry)은 보지 않는다: 받은 사본은 입력 전 글이다
   */
  function dropStaleRecords(rows: readonly VisitMemo[]) {
    for (const row of rows) {
      const before = work.appendedFrom.get(row.key)
      if (before === undefined || row.compare === '조회 못함' || afterEntry.has(row.key)) continue
      if (row.inBit !== undefined && sameText(row.inBit, joinedMemo(before, row.text))) continue
      dropRecord(row.key)
    }
  }

  /**
   * [뒤에 붙이기]를 고른 사람(AC-6611.1): 비교가 다름이고 지금 비트 메모가 그때 본 글이면 appended를 싣는다. 입력할 사람에 들게 직접 확인 기록이 있으면 그 글을 승인으로도 친다(replacesOf).
   * 본 글이 아니면 [바꾸지 않기]로 본다: 붙이려던 사람의 다른 메모를 저절로 바꾸지 않는다
   */
  function withAppend(row: VisitMemo): VisitMemo {
    const seen = appended.get(row.key)
    if (seen === undefined || row.compare !== '다름' || row.inBit === undefined) return row
    // 되살린 붙이기인데 이 도우미가 붙이기를 아는지 모른다: 모르는 도우미는 묶음 전체를 거절한다
    if (!sameText(seen, row.inBit) || !(savesVisits || appendSeen)) return { ...row, declined: true }
    return row.lastJournal === 'skippedByHand' ? { ...row, appended: seen, approved: seen } : { ...row, appended: seen }
  }

  /** 완료를 푼 사람 가운데 비트 메모를 읽은 뒤 무엇인가 들어갔는데 그 글을 모르는 사람(afterEntry가 null, releaseEdited)과 behind: 받은 사본은 옛 글이라 다시 읽을 때까지 읽지 못한 것이다 */
  const isUnread = (key: string) => behind.has(key) || (afterEntry.get(key) === null && work.released.has(key))
  function withUnread(row: VisitMemo): VisitMemo {
    if (!isUnread(row.key)) return row
    const unread: VisitMemo = { ...row, compare: '조회 못함' }
    delete unread.inBit
    return unread
  }

  /** 완료를 푼 사람 가운데 이 화면에서 비트 메모를 읽은 뒤 넣은 사람: 내원번호 → 넣은 글(AC-2202.3). 고치지 않은 완료 줄은 지금처럼 받은 사본으로 견준다 */
  function enteredReleased(): Map<string, string> {
    const entered = new Map<string, string>()
    for (const [key, text] of afterEntry) if (text !== null && work.released.has(key)) entered.set(key, text)
    return entered
  }

  const rxNamesOf = (visit: Visit) => [...new Set(visit.rx.map((line) => line.name))]

  /** 열린 줄의 증상 줄(AC-2601.1): 원문 그대로, 종류는 메모 분석의 것. 모르는 종류는 null */
  const chartLinesOf = (visit: Visit, kinds: readonly string[] | undefined): ChartLine[] =>
    visit.lines.map((text, index) => {
      const kind = kinds?.[index]
      return { kind: kind !== undefined && LINE_KINDS.has(kind) ? (kind as ChartLineKind) : null, text }
    })

  /** 열린 줄의 처방내역(AC-2601.2·AC-2601.3): 합치지 않고 시술 → 약제 → 기타. sort는 안정 정렬이라 같은 종류 안은 47 표 차례 그대로다 */
  function rxRowsOf(visit: Visit): RxRow[] {
    const rows = visit.rx.map((line): RxRow => {
      const info = codeInfo(line.code)
      const kind = info?.k === 'proc' ? 'proc' : info?.k === 'drug' ? 'drug' : 'other'
      return { kind, code: line.code, name: line.name, short: info?.n ?? '', qty: line.qty, benefit: line.benefit }
    })
    return rows.sort((a, b) => RX_ORDER[a.kind] - RX_ORDER[b.kind])
  }

  function targetVisits(rows: readonly VisitMemo[], visitOf: ReadonlyMap<string, Visit>): TargetVisit[] {
    const warned = new Set(lastCheck?.view.visits.filter((visit) => visit.findings.length > 0).map((visit) => visit.key))
    const kinds = lineKinds()
    const hasDx = current?.hasDx === true
    return rows.map((row) => {
      const visit = visitOf.get(row.key)!
      const extra = extras.of(visit)
      return {
        ...row,
        ...(extra ? { extra } : {}),
        chart: visit.chart,
        name: visit.name,
        rx: visit.rx.map((line) => line.code),
        rxNames: rxNamesOf(visit),
        warned: warned.has(row.key),
        chartLines: chartLinesOf(visit, kinds.get(row.key)),
        rxRows: rxRowsOf(visit),
        ...(hasDx ? { dxLines: visit.dx.map(({ c, n, m }) => ({ c, n, m })) } : {}),
      }
    })
  }

  /**
   * 끝난 사람(AC-018.3): 완료 표시와 입력 기록의 마지막이 done인 사람. 입력 중에 떠나면 도우미는 journal에만 적어 done 칸에 글이 없다(helper WorkStoreJournal).
   * 고쳐 완료를 푼 사람(released)은 journal이 done이어도 끝나지 않았다(AC-2202.1)
   */
  function finishedKeys(): ReadonlySet<string> {
    const keys = new Set(work.done)
    for (const [key, state] of work.journal) if (state === 'done' && !work.released.has(key)) keys.add(key)
    return keys
  }

  /** keep은 메모 보기에만 넘긴다(복사로 완료한 사람의 자리, AC-3104.4). 입력 묶음은 keep 없이 불러 완료한 사람이 '이미 입력됨'으로 빠진다(AC-3104.5) */
  function targetsFor(selection: InputSelection, rows: readonly VisitMemo[], visitOf: ReadonlyMap<string, Visit>, visible: DateRange, keep?: ReadonlySet<string>): InputTargets {
    const asks = new Map<string, { notes: boolean; dx: boolean } | null>()
    const askOf = (key: string) => {
      if (!asks.has(key)) {
        const ask = extras.pending(key)
        asks.set(key, ask && { notes: ask.notes.length > 0, dx: ask.dx.length > 0 })
      }
      return asks.get(key) ?? null
    }
    const targets = inputTargets(targetVisits(rows, visitOf), selection, { visible, done: finishedKeys(), held, foundByPc, codeInfo, keep, ...(extras.on() ? { extras: askOf } : {}) })
    if (!targets.batch.some((row) => row.appended !== undefined)) return targets
    // 붙이는 사람(AC-6611.1)은 다른 메모를 바꾸지 않는다: inputTargets는 비교가 다름이면 바꾸는 사람으로 보므로 replaces를 떼고 바꾸는 수에서 뺀다
    const batch = targets.batch.map((row) => {
      if (row.appended === undefined) return row
      const copy: TargetRow = { ...row }
      delete copy.replaces
      return copy
    })
    return { ...targets, batch, replacing: targets.replacing - batch.filter((row) => !row.done && row.appended !== undefined).length }
  }

  /** 지금 쓰다 멈춘 사람인가(AC-018.16): 입력 기록 사본의 writing·writeUnconfirmed이거나 마지막 답의 unconfirmed·이번 답의 줄로 안 사람 */
  const isStuckNow = (key: string) => isStuckState(work.journal.get(key)) || lastUnconfirmed.some((person) => person.visitKey === key)

  /**
   * 쓰다 멈춘 사람(AC-018.16): 입력 기록 사본의 writing·writeUnconfirmed와 마지막 답의 unconfirmed. 날짜를 모르면(store.load의 journal로만 안다) 달만 안다.
   * 고른 기간 밖이면 그 날·달을 불러오게 한다. 다 드는 가장 짧은 기간이 35일을 넘으면 가장 이른 날부터 35일이고, 그 기간을 불러온 뒤에도 밖인 사람은 자료에 없는 진료처럼 친다
   */
  function stuckView(rows: readonly VisitMemo[], visitOf: ReadonlyMap<string, Visit>, visible: DateRange): StuckView | null {
    const found = new Map<string, { date: string | null; month: string }>()
    for (const [key, state] of work.journal) if (isStuckState(state)) found.set(key, { date: null, month: work.journalMonths.get(key) ?? monthOf(visible.from) })
    for (const { visitKey, date } of lastUnconfirmed) found.set(visitKey, { date, month: monthOf(date) })
    if (found.size === 0) return null
    const spans = [...found.values()].map(({ date, month }) => (date ? { from: date, to: date } : monthRange(month)))
    const from = spans.map((span) => span.from).sort(compareYmd)[0]
    const last = spans.map((span) => span.to).sort(compareYmd).at(-1)!
    const target: DateRange = { from, to: diffDays(from, last) > 34 ? addDays(from, 34) : last }
    const targetLoaded = compareYmd(visible.from, target.from) <= 0 && compareYmd(visible.to, target.to) >= 0
    const rowOf = new Map(rows.map((row) => [row.key, row]))
    const sameDay = new Map<string, number>()
    for (const visit of current?.visits ?? []) sameDay.set(`${visit.chart}|${visit.date}`, (sameDay.get(`${visit.chart}|${visit.date}`) ?? 0) + 1)
    const people: StuckPerson[] = [...found].map(([key, { date, month }]) => {
      const row = rowOf.get(key)
      const visit = visitOf.get(key)
      if (row && visit) {
        const count = sameDay.get(`${visit.chart}|${visit.date}`) ?? 1
        const reason: LeftReason | null = !row.hasMemo || isBlankMemo(row.text) ? 'nomemo' : count > 1 || foundByPc.has(key) ? 'manual' : row.unfinished ? 'mark' : null
        return { key, state: 'known', date: visit.date, month: visit.month, name: visit.name, chart: visit.chart, rxNames: rxNamesOf(visit), reason, text: row.text, sameDay: count }
      }
      const covered = date ? inRange(date, visible) : compareYmd(visible.from, monthRange(month).from) <= 0 && compareYmd(visible.to, monthRange(month).to) >= 0
      return { key, state: covered || targetLoaded ? 'noData' : 'outside', date, month, name: null, chart: null, rxNames: [], reason: null, text: '', sameDay: 1 }
    })
    const outside = people.some((person) => person.state === 'outside')
    const canContinue = people.every((person) => person.state === 'known' && person.reason === null)
    const onlyNoMemo = people.every((person) => person.state === 'noData' || person.reason === 'nomemo' || person.reason === null)
    return {
      people,
      canContinue,
      canByHand: !outside,
      big: people.some((person) => person.state === 'known'),
      loadRange: outside ? target : null,
      note: canContinue || outside ? null : onlyNoMemo ? NO_MEMO_NOTE : CANNOT_CONTINUE,
    }
  }

  function memoScreenView(selection: InputSelection): MemoScreenView | null {
    if (!memoContext || !current) return null
    const { visible } = memoContext
    const { rows, visitOf, views } = memoRows()
    const blocked = views.memoBlocked
    const bit = { has: bitMemos !== null, count: bitMemos?.rows.size ?? 0, period: bitMemos?.period ?? null }
    const targets = targetsFor(selection, rows, visitOf, visible, copiedNow)
    const viewOf = new Map(views.memos.map((view) => [view.visitKey, view]))
    const finished = finishedKeys()
    // 손 간 정도(claim-learn AC-9318.1): 메모가 필요한 진료 가운데 학습이 쓰인 메모·사람이 고친 글이 있는 진료
    const drafted = draftedKeys()
    const need = rows.filter((row) => row.hasMemo)
    const handStats = { need: need.length, learned: need.filter((row) => (row.learned?.length ?? 0) > 0).length, edited: need.filter((row) => drafted.has(row.key)).length }
    return {
      period: visible,
      memoBlocked: blocked,
      ...(views.defaultPhrases ? { defaultPhrases: true as const } : {}),
      handStats,
      noAsk,
      targets,
      table: rows.map((row) => {
        const visit = visitOf.get(row.key)!
        const memo = viewOf.get(row.key)
        return { ...row, chart: visit.chart, name: visit.name, rxNames: rxNamesOf(visit), edited: memo?.edited ?? false, missing: memo?.missing ?? [], done: finished.has(row.key) || row.compare === '같음', unsaved: unsaved.has(row.key) || extras.isUnsaved(row.key), afterEntry: afterEntry.has(row.key) }
      }),
      stuck: blocked ? null : stuckView(rows, visitOf, visible),
      bit,
      ...(extras.on() ? { noteSuggest: extras.suggest() } : {}),
      ...(lastInput?.retry.length ? { retry: retryKeys().length } : {}),
    }
  }

  /**
   * 날짜별 건수를 화면에 보낸다(AC-019.3·AC-019.4). 불러오기(점검)·성공한 비트 메모 다시 불러오기·입력이 끝날 때 그 답 바로 앞에 부른다. 실패한 쪽에서는 부르지 않는다(AC-016.8).
   * 믿을 수 없는 수는 보내지 않는다: 메모를 만들지 않는 병원, 불러올 때 비트 메모를 받지 못한 때(뒤에 다시 불러와도 그 불러오기의 비교는 모두 조회 못함이다), 달 칸이 막힌 때(완료 표시가 없어 입력 수가 떨어진다).
   * 진료가 없는 기간이면 빈 줄과 기간을 보낸다: 사라진 날을 화면이 덮을 수 있게. 건수는 곁일이다: 여기서 난 오류로 점검·입력 답이 막히지 않는다
   */
  function postDayCounts() {
    if (!memoContext || latestLoad === null || !memosAtLoad || !bitMemos || storeBlocked) return
    try {
      const { rows, views } = memoRows()
      if (views.memoBlocked) return
      deps.post({ type: 'dayCounts', load: latestLoad, rows: dayCounts({ rows, finished: finishedKeys(), results: inputOutcomes }), range: memoContext.visible })
    } catch {
      // 원래 글은 환자 글자를 담을 수 있어 어디에도 싣지 않는다. 다음 불러오기에 다시 만든다
    }
  }

  // ── 입력 묶음(AC-018.3·AC-018.16·AC-018.20·AC-018.21) ──

  /** replaces 없는 줄: 쓰다 멈춘 사람의 [이어서 입력](AC-018.16). 도우미는 그 사람의 칸이 다르면 replaces와 상관없이 쓰지 않고 멈춘다(AC-017.7) */
  const bareItem = (row: VisitMemo, visit: Visit): MemoItem => ({ visitKey: row.key, chart: visit.chart, name: visit.name, date: visit.date, memo: row.text })

  /**
   * 도우미가 칸 글과 견줄 글: [뒤에 붙이기]를 고른 사람이면 그때 본 비트 글을 appends로(AC-6611.2), 아니면 비교가 다름일 때 지금 쥔 비트 글을 replaces로(AC-016.3·AC-037.1).
   * 둘을 함께 싣지 않는다. 확인 표시가 남은 메모에는 어느 것도 없다(replacesOf와 같다)
   */
  function seenOf(row: VisitMemo): Pick<MemoItem, 'replaces' | 'appends'> {
    if (row.appended !== undefined && !row.unfinished) return { appends: row.appended }
    // 빈 줄만 다르거나 학습을 쓴 글과 같아 비트 글을 보이는 사람이 다시 보내는 묶음에 들면 본 글을 싣는다: 그새 바뀐 비트 글을 덮지 않는다(memo-blank-choice AC-18803.4 · memo-same-pc AC-20502.4)
    if ((row.gapOnly || row.learnedInBit) && row.inBit !== undefined && !row.unfinished) return { replaces: row.inBit }
    const replaces = replacesOf(row)
    return replaces === undefined ? {} : { replaces }
  }

  /** 메모가 있는 보통 줄 */
  const itemOf = (row: VisitMemo, visit: Visit): MemoItem => ({ ...bareItem(row, visit), ...seenOf(row) })

  /** 지금 남은 특정내역 · 상병(specs/dx-input AC-18505.1). 남은 것이 없으면 칸을 싣지 않는다 */
  function extraFields(key: string): { notes?: ItemNote[]; dx?: string[] } | null {
    const ask = extras.pending(key)
    return ask && { ...(ask.notes.length ? { notes: ask.notes } : {}), ...(ask.dx.length ? { dx: ask.dx } : {}) }
  }
  /** 메모 줄에 함께 싣는다. 쓰다 멈춘 사람에게는 없다 */
  const withExtras = (item: MemoItem): MemoItem => ({ ...item, ...extraFields(item.visitKey) })
  /** 메모 없이 그것만 넣는 줄. 남은 것이 없으면 빈 목록이다 */
  function extraItems(key: string): ExtraItem[] {
    const visit = current?.visits.find((row) => row.key === key)
    const fields = visit ? extraFields(key) : null
    return visit && fields ? [{ visitKey: key, chart: visit.chart, name: visit.name, date: visit.date, extraOnly: true, ...fields }] : []
  }

  /** look이면 무엇을 보낼지 보기만 한다: [다시 하기] · [직접 확인했어요]가 고른 것을 바꾸지 않는다 */
  function buildBatch(what: InputWhat, selection: InputSelection, look = false): BuiltBatch | null {
    if (!memoContext || !current || storeBlocked) return null
    const { visible } = memoContext
    const { rows, visitOf, views } = memoRows()
    if (views.memoBlocked) return null
    const targets = targetsFor(selection, rows, visitOf, visible)
    const none = new Map<string, { date: string | null; month: string }>()
    const rowOf = new Map(rows.map((row) => [row.key, row]))
    // [바꾸지 않기]를 누른 사람은 보내지 않는다: replaces 없이 보내면 켜진 묻지 않기의 도우미가 바꾼다(AC-018.14·AC-037.6)
    const plain = (keys: readonly string[]) => keys.flatMap((key) => {
      const row = rowOf.get(key)
      const visit = visitOf.get(key)
      return row && visit && !row.declined ? [withExtras(itemOf(row, visit))] : []
    })
    if (what === 'selection') {
      // 완료 줄은 보내지 않는다. keep 없이 불러 batch에 완료 줄이 없지만 겹으로 지킨다(AC-3104.5)
      const sendable = targets.batch.filter((row) => !row.done)
      const only = targets.extras?.only ?? []
      if (stuckView(rows, visitOf, visible) || sendable.length + only.length === 0) return null
      const preLeft = targets.left.flatMap((group) => (group.reason === 'done' || group.reason === 'nomemo' ? [] : group.rows.map((row) => ({ reason: group.reason, row: { key: row.key, date: row.date, month: visitOf.get(row.key)!.month, name: row.name, chart: row.chart, text: row.text, ...(row.inBit === undefined ? {} : { inBit: row.inBit }) } }))))
      // 특정내역 · 상병만 넣으러 보내는 사람은 '세지 않은 사람'이 아니다. 메모를 넣지 않는 까닭 줄(preLeft)은 그대로 남는다
      const uncounted = targets.left.reduce((sum, group) => sum + (group.reason === 'done' || group.reason === 'nomemo' ? group.rows.filter((row) => !only.includes(row.key)).length : 0), 0)
      return { items: [...plain(sendable.map((row) => row.key)), ...only.flatMap(extraItems)], code: targets.code, placeholders: none, preLeft, uncounted }
    }
    if (what === 'held') {
      const keys = targets.left.find((group) => group.reason === 'held')?.rows.map((row) => row.key) ?? []
      if (keys.length === 0) return null
      if (!look) for (const key of keys) held.delete(key)
      return { items: plain(keys), code: targets.code, placeholders: none, preLeft: [], uncounted: 0 }
    }
    if (what === 'retry') {
      const keys = retryKeys()
      if (!lastInput || keys.length === 0) return null
      if (!look) for (const key of keys) held.delete(key)
      return { items: plain(keys), code: lastInput.code, placeholders: none, preLeft: [], uncounted: 0 }
    }
    if (what === 'resume') {
      if (!lastInput || lastInput.resume.length === 0) return null
      // [이어서 하기]에는 checkedByHand를 싣지 않는다: 다시 실으면 쓰다 멈춘 사람으로 보지 않아 저장 안 된 글이 새 확인 없이 넘어갈 수 있다(AC-018.21).
      // 글과 replaces는 지금 값이다: 그새 [다시 점검]·다시 불러오기를 했으면 표에 보이는 글이 들어가야 하고(AC-014.11·AC-016.7), [바꾸지 않기]를 누른 사람은 뺀다(AC-018.21). 빈 메모·자리 채움 값은 보낸 그대로다
      // 쓰다 멈춘 사람은 [바꾸지 않기]여도 replaces 없이 남긴다: 빼면 도우미가 아무도 열지 않고 멈추고(AC-035.4), 칸이 다르면 replaces와 상관없이 쓰지 않고 멈춘다(AC-017.7)
      const resume = new Set(lastInput.resume)
      const finished = finishedKeys()
      // 특정내역 · 상병만 넣던 사람은 지금 남은 것으로 다시 그렇게 보낸다(specs/dx-input). 메모 글을 싣지 않는다
      const extraOnly = lastInput.items.flatMap((item) => (item.extraOnly && resume.has(item.visitKey) ? extraItems(item.visitKey) : []))
      const items = lastInput.items
        .filter((item): item is MemoItem => {
          if (item.extraOnly || !resume.has(item.visitKey)) return false
          if (finished.has(item.visitKey) && !isStuckNow(item.visitKey)) return false // 그새 다른 컴퓨터에서 넣었다(claim-share AC-20604.8)
          const row = rowOf.get(item.visitKey)
          // 줄이 없으면(고른 기간이 바뀜) 비교를 모른다. 옛 replaces·appends를 실은 사람이 [바꾸지 않기]였으면 빼는 쪽으로 틀린다
          const out = row ? row.declined === true : (item.replaces !== undefined || item.appends !== undefined) && declined.has(item.visitKey)
          return !out || isStuckNow(item.visitKey)
        })
        .map((item) => {
          const row = rowOf.get(item.visitKey)
          const stuckNow = isStuckNow(item.visitKey)
          const next: MemoItem = { visitKey: item.visitKey, chart: item.chart, name: item.name, date: item.date, memo: item.memo }
          // 쓰다 멈춘 사람에게는 appends도 싣지 않는다: 도우미가 칸 글을 '마지막 원본 + 줄바꿈 + 우리 메모'로 확인한다(AC-6611.2)
          if (row && !isBlankMemo(item.memo)) {
            next.memo = isBlankMemo(row.text) ? ' ' : row.text
            if (!stuckNow) Object.assign(next, seenOf(row))
          } else if (!stuckNow) {
            if (item.replaces !== undefined) next.replaces = item.replaces
            else if (item.appends !== undefined) next.appends = item.appends
          }
          return withExtras(next)
        })
      // 자리 채움 값도 보낸 그대로이므로 그 표시를 잇는다: 잃으면 결과 줄과 엑셀에 그 값이 보인다(AC-018.15)
      return { items: [...items, ...extraOnly], code: lastInput.code, placeholders: lastInput.placeholders, preLeft: [], uncounted: 0 }
    }
    const stuck = stuckView(rows, visitOf, visible)
    if (!stuck) return null
    if (what === 'continueStuck') {
      if (!stuck.canContinue) return null
      // [바꾸지 않기]를 누른 사람도 보내고 replaces는 싣지 않는다: 실으면 PC 창의 '다른 메모를 바꾸는 환자 N명'만 틀린다(AC-018.16)
      const items = stuck.people.flatMap((person) => {
        const row = rowOf.get(person.key)
        const visit = visitOf.get(person.key)
        return row && visit ? [bareItem(row, visit)] : []
      })
      return { items, code: null, placeholders: none, preLeft: [], uncounted: 0 }
    }
    if (!stuck.canByHand) return null
    // [직접 확인했어요]: 거르기를 지나지 않고 모두 보낸다(뺄지는 도우미가 정한다, AC-035.8). 빈 메모는 한 칸 공백, 자료에 없는 진료는 자리 채움 값이고 이 값은 비트에 닿지 않는다(AC-018.16)
    const placeholders = new Map<string, { date: string | null; month: string }>()
    const taken = new Set<string>()
    let order = 0
    const fill = () => String(++order).padStart(20, '0')
    const items: MemoItem[] = stuck.people.map((person) => {
      // 도우미는 replaces를 새 승인으로 본다: 남기면 손으로 다루던 메모가 바뀐다(AC-018.14·AC-037.6). 사본을 적지 못한 답 뒤에도 보내지 않게 [바꾸지 않기]로 적는다(AC-016.3). 붙이기도 푼다
      if (!look) {
        approved.delete(person.key)
        appended.delete(person.key)
        declined.add(person.key)
        keepPick(person.key, true, person.month)
      }
      const row = rowOf.get(person.key)
      const visit = visitOf.get(person.key)
      if (person.state === 'known' && row && visit) {
        // 같은 차트번호·내원일이 또 있으면 묶음 검사에 걸려 풀리지 않는다. 어차피 열지 않는 사람이라 자리 채움 번호와 한 칸 공백으로 보낸다.
        // 메모를 실으면 도우미가 '내원일 없음'으로 돌려줘 [다시 하기]에 든다. 공백이면 '넣을 메모가 없어'가 앞선다(helper InputBatch.DropReason)
        const again = taken.has(`${visit.chart}|${visit.date}`)
        taken.add(`${visit.chart}|${visit.date}`)
        const memo = again || !row.hasMemo || isBlankMemo(row.text) ? ' ' : row.text
        return { visitKey: person.key, chart: again ? fill() : visit.chart, name: visit.name, date: visit.date, memo, checkedByHand: true }
      }
      placeholders.set(person.key, { date: person.date, month: person.month })
      return { visitKey: person.key, chart: fill(), name: '-', date: person.date ?? `${person.month}-01`, memo: ' ', checkedByHand: true }
    })
    viewsCache = null
    return { items, code: null, placeholders, preLeft: [], uncounted: 0 }
  }

  /**
   * 끝 JSON을 받아 Worker 메모리와 사본에 적고 화면에 넘길 결과를 만든다(AC-018.21·AC-016.3·AC-018.13·AC-018.20·AC-018.22, design.md 19-6).
   * 완료한 메모는 글을 done에 남긴다: 표시만 남기면 다시 불러온 뒤 설정이 바뀌었을 때 글이 바뀐다(AC-014.11)
   */
  function applyInputResults(end: InputEnd, run: InputRun): InputResultView {
    const wasNoAsk = noAsk
    noAsk = end.noAsk
    // 메모를 넣으러 보낸 줄만이다. 특정내역 · 상병만 넣으러 보낸 사람(extraKeys)의 줄은 메모 완료 · 입력 기록 · 건수 · 쓰다 멈춤에 쓰지 않는다(specs/dx-input AC-18509.2)
    const itemOfKey = new Map(run.items.flatMap((item) => (item.extraOnly ? [] : [[item.visitKey, item] as const])))
    const sentOf = new Map(run.items.map((item) => [item.visitKey, item]))
    const extraKeys = new Set(run.items.flatMap((item) => (item.extraOnly ? [item.visitKey] : [])))
    const visits = new Map((current?.visits ?? []).map((visit) => [visit.key, visit]))
    const rowOf = new Map(memoRows().rows.map((row) => [row.key, row]))
    const quiet = end.code === 'E-STORE-FAILED' || (end.unconfirmed?.length ?? 0) > 0
    const noWindow = end.results.length > 0 && end.results.every((line) => isPlainExclusion(line.reason))
    const resolved = new Set<string>()
    const lines: InputResultLine[] = []
    const extraLines: InputResultLine[] = []
    for (const line of end.results) {
      const key = line.visitKey
      const item = itemOfKey.get(key)
      const visit = visits.get(key)
      const sent = sentOf.get(key)
      if (line.extras && visit && sent) {
        const month = extras.record(visit, sent, line.extras) // 넣음 · 이미 있음만 끝난 것으로 적는다(AC-18509.3)
        if (month !== null) markVisit(month, key)
      }
      if (extraKeys.has(key)) {
        if (line.result === '건너뜀' && reasonKind(line.reason) === 'manual') foundByPc.add(key)
        extraLines.push({ key, date: visit?.date ?? sent?.date ?? null, month: visit?.month ?? (sent ? monthOf(sent.date) : ''), name: visit?.name ?? null, chart: visit?.chart ?? null, result: line.result, reason: line.reason, retry: false, ...(line.extras ? { extras: line.extras } : {}) })
        continue
      }
      const byHand = item?.checkedByHand === true
      const notDone = line.result === '확인 필요' && line.reason.startsWith(NOT_DONE)
      if (line.result === '완료') {
        // 붙여 끝난 사람의 본 글: 묶음의 appends, 쓰다 멈춘 뒤 되살린 사람은(appends를 싣지 않는다) 고를 때 본 글이다(AC-6611.2·AC-6611.3)
        const before = line.reason === APPENDED_REASON ? (item?.appends ?? appended.get(key)) : undefined
        approved.delete(key)
        appended.delete(key)
        keepPick(key, false)
        held.delete(key)
        // 붙인 사람의 칸 글은 '본 글 + 줄바꿈 + 우리 메모'다: 고쳐 완료를 풀면 그 글과 견준다(AC-2202.3·AC-6611.2)
        afterEntry.set(key, item ? (before === undefined ? item.memo : joinedMemo(before, item.memo)) : null)
        resolved.add(key)
        work.done.add(key)
        work.released.delete(key) // 다시 넣었으니 다시 완료다(AC-2202.6)
        // 저장 답을 못 받은 고친 글의 완료 풀림도 지운다: 남기면 고친 메모를 남겨 다시 불러올 때 다시 풀린다(AC-2202.6)
        const kept = unsaved.get(key)
        if (kept?.release) unsaved.set(key, { text: kept.text, month: kept.month, ...(kept.hand ? { hand: true as const } : {}) })
        if (item && visit) {
          work.saved.set(key, work.saved.get(key) ?? item.memo)
          work.months.get(visit.month)?.done.set(key, item.memo)
          // 붙임 기록(AC-6611.3): 본 앞 글(끝 공백 뺌)을 완료 표시와 같은 달 칸에 남긴다. 붙이지 않고 끝났으면 칸 글이 바뀌었으니 옛 기록을 지운다
          if (before === undefined) dropRecord(key, false)
          else {
            const from = trimMemoEnd(before)
            work.appendedFrom.set(key, from)
            work.months.get(visit.month)?.done.set(recordKey(key), from)
          }
          doneChanged.set(key, visit.month)
          markVisit(visit.month, key)
          // 넣는 동안 글을 고친 사람(폰으로 넣는 동안 PC에서 고침, 다시 읽어 안 것까지)은 완료로 굳히지 않는다: 고친 글이 '메모 바꿈'으로 다시 묶음에 든다(specs/phone-always AC-19705.4)
          const now = work.saved.get(key)
          if (!byHand && !isBlankMemo(item.memo) && now !== undefined && !sameTyped(now, item.memo)) {
            releaseDone(key, visit.month)
            if (kept) unsaved.set(key, { ...kept, release: true })
          }
        }
        if (!quiet) work.journal.set(key, 'done')
      } else if (byHand && (line.result === '건너뜀' || notDone)) {
        resolved.add(key)
        if (!quiet) {
          // [확인] 없이 끝난 묶음은 도우미 기록도 skipped다. skippedByHand는 덮지 않는다
          if (!noWindow) work.journal.set(key, 'skippedByHand')
          else if (work.journal.get(key) !== 'skippedByHand') work.journal.set(key, 'skipped')
        }
      } else if (byHand && line.result === '확인 필요' && line.reason.startsWith(NOT_ACCEPTED)) {
        // 도우미 기록은 SkippedByHand로 바뀌었다(AC-035.5). 안 적으면 다시 불러오기 전까지 띠가 [비트에 입력]을 막는다(AC-016.3)
        resolved.add(key)
        if (!quiet && isStuckNow(key)) work.journal.set(key, 'skippedByHand')
      }
      if (line.result === '건너뜀') {
        const kind = reasonKind(line.reason)
        if (kind === 'manual') foundByPc.add(key)
        else if (kind !== 'nomemo' && kind !== 'already' && kind !== 'changed' && item) held.set(key, item.memo)
      }
      const place = run.placeholders.get(key)
      const row = rowOf.get(key)
      const retry = line.result === '건너뜀' && !place && visit !== undefined && !['already', 'manual', 'nomemo'].includes(reasonKind(line.reason)) && row !== undefined && !row.unfinished && row.compare !== '조회 못함' && !row.declined
      lines.push({
        key,
        date: place ? place.date : (visit?.date ?? item?.date ?? null),
        month: place ? place.month : (visit?.month ?? (item ? monthOf(item.date) : '')),
        name: place ? null : (visit?.name ?? null),
        chart: place ? null : (visit?.chart ?? null),
        result: line.result,
        reason: line.reason,
        ...(line.previousMemo === undefined ? {} : { previousMemo: line.previousMemo }),
        ...(item && !place && !isBlankMemo(item.memo) ? { memo: item.memo } : {}), // 한 칸 공백은 보내려고 채운 값이다(AC-018.15)
        retry,
        ...(line.extras ? { extras: line.extras } : {}),
      })
    }
    for (const line of run.lines) lines.push(line) // 화면에서 미리 뺀 사람(AC-018.4)
    if (end.status !== 'cancelled') {
      for (const line of lines) {
        if (line.result === '완료') inputOutcomes.delete(line.key)
        else inputOutcomes.set(line.key, line.result)
      }
    }
    // 특정내역 · 상병만 넣은 사람의 줄은 건수(inputOutcomes)를 적은 뒤에 더한다. 메모를 뺀 줄과 함께 건너뛰었으면 그 줄에 까닭만 붙인다(한 사람이 같은 칸에 두 번 보이지 않게)
    for (const line of extraLines) {
      const at = line.result === '건너뜀' ? lines.findIndex((other) => other.key === line.key && other.result === '건너뜀') : -1
      if (at < 0) lines.push(line)
      else lines[at] = { ...lines[at], ...(line.extras ? { extras: line.extras } : { reason: `${lines[at].reason} · ${line.reason}` }) }
    }

    if (end.unconfirmed) lastUnconfirmed = end.unconfirmed
    else if (!quiet) lastUnconfirmed = lastUnconfirmed.filter((person) => !resolved.has(person.visitKey))
    // 이번 입력에서 처음 쓰다 멈춘 사람은 답의 unconfirmed에도 사본에도 없고 결과 줄로만 안다(AC-018.16). 사본은 적지 않는다(도우미 기록과 같은지 모른다, design.md 19-6)
    const stuckLine = (line: EndLine) => !extraKeys.has(line.visitKey) && isWriteStuck(line.result, line.reason)
    const writeStuck = end.results.filter((line) => stuckLine(line) && !run.placeholders.has(line.visitKey))
    for (const { visitKey } of writeStuck) {
      const date = visits.get(visitKey)?.date ?? itemOfKey.get(visitKey)?.date
      if (date && !lastUnconfirmed.some((person) => person.visitKey === visitKey)) lastUnconfirmed = [...lastUnconfirmed, { visitKey, date }]
    }

    viewsCache = null
    // 묶음 사이에 통로가 바뀐 늘 연결의 넣기는 새 도우미임을 다시 들은 뒤(storeVisits) 저장한다: 지금 보내면 달 전체라 다른 쪽 글을 덮는다(AC-19705.6)
    if (!run.phone?.reread || savesVisits) saveDirtyMonths()

    // 첫 묶음 안내의 N(AC-018.22): replaces 없이 보냈는데 칸에 메모가 있던 사람, 곧 불러온 뒤에 메모가 생긴 사람뿐이다. 직접 확인 기록이 있으면 다시 눌러도 바뀌지 않아 세지 않는다(AC-037.6)
    const firstNoAsk = !wasNoAsk && end.noAsk
      ? end.results.filter((line) => {
          const item = itemOfKey.get(line.visitKey)
          return reasonKind(line.reason) === 'already' && item !== undefined && item.replaces === undefined && !item.checkedByHand && work.journal.get(line.visitKey) !== 'skippedByHand'
        }).length
      : null
    // 쓰다 멈춘 사람도 함께 보낸다: 빼면 도우미가 다른 사람을 열지 않고 멈춘다(AC-035.4). 도우미가 그 사람을 맨 앞에서 먼저 한다(AC-017.7)
    // 결과 줄이 없는 사람도 남은 사람이다: 지문이 틀리면 미리 뺀 사람의 줄만 오고, 줄이 하나도 없을 수도 있다(AC-018.21)
    // 비교가 다름인 [바꾸지 않기]는 세지 않는다(AC-018.4·AC-018.21). 이번 답에 쓰다 멈춘 줄이 있으면 [이어서 하기] 묶음에는 남고, left는 지금처럼 그 줄을 세지 않는다
    const isDeclined = (key: string) => !extraKeys.has(key) && rowOf.get(key)?.declined === true
    const answered = new Set(end.results.map((line) => line.visitKey))
    const unanswered = run.items.filter((item) => !answered.has(item.visitKey) && !isDeclined(item.visitKey)).map((item) => item.visitKey)
    const notDone = (line: EndLine) => line.result === '확인 필요' && line.reason.startsWith(NOT_DONE) && !isDeclined(line.visitKey)
    lastLeft = new Set([...unanswered, ...end.results.filter(notDone).map((line) => line.visitKey)])
    const resume = [...unanswered, ...end.results.filter((line) => notDone(line) || stuckLine(line)).map((line) => line.visitKey)]
    const retry = lines.filter((line) => line.retry).map((line) => line.key)
    lastInput = {
      items: run.items,
      code: run.code,
      resume: end.status === 'stopped' ? resume : [],
      retry,
      placeholders: run.placeholders,
      rows: lines.map((line) => ({ date: line.date ?? line.month, chart: line.chart ?? '', name: line.name ?? '', result: line.result, reason: line.reason, memo: line.memo ?? '', existing: line.previousMemo ?? rowOf.get(line.key)?.inBit ?? '' })),
    }
    return {
      status: end.status,
      code: end.code,
      reason: end.reason,
      fields: end.fields,
      done: lines.filter((line) => line.result === '완료'),
      check: lines.filter((line) => line.result === '확인 필요'),
      skipped: lines.filter((line) => line.result !== '완료' && line.result !== '확인 필요'),
      uncounted: run.uncounted,
      retry: retry.length,
      entered: end.results.filter((line) => line.result === '완료').length,
      left: unanswered.length + end.results.filter(notDone).length,
      firstNoAsk,
    }
  }

  /** 메모 칸 글 고치기(editMemo). 폰에서 고친 글도 여기를 지난다(specs/phone-memo AC-19108.2) */
  function editMemo(visitKey: string, text: string, via?: 'hole' | 'first') {
    const visit = current?.visits.find((row) => row.key === visitKey)
    if (!visit) return
    // 글이 그대로면 고친 것이 아니다: 저장하면 자동 메모가 얼어 설정을 바꿔도 다시 만들어지지 않는다(AC-014.11)
    const shownMemo = currentViews().memos.find((memo) => memo.visitKey === visit.key)
    // 견주는 글은 화면에 보인 글이다: 빈 줄만 다르거나 학습을 쓴 글과 같은 진료는 비트 글을 보인다(memo-blank-choice AC-18803.3 · memo-same-pc AC-20502.5)
    const shownText = memoRows().rows.find((row) => row.key === visit.key)?.text ?? shownMemo?.text
    if (shownText !== undefined && sameTyped(shownText, text)) return
    // 저절로 학습의 재료는 고친 글을 적기 전에 잡는다: 보이던 글(엔진 + 학습)과 그 출처(claim-learn design.md 5-1절)
    const learn = learnCache.get(visit.key)
    const setup = learnNow
    const engine = engineNow
    saveEdit(visit, text)
    // 직접 쓴 글(typed)은 견줄 자동 메모가 없어 배우지 않는다(memo-write-own AC-19203.1). 빈칸 단추로 채운 고침은 학습 셈이 없다(claim-memo-tune AC-9404.6). 처음 학습 [고치기]는 바로 학습(now, AC-9403.7)
    if (via !== 'hole' && learn && setup && shownMemo?.hasMemo && !shownMemo.typed) postLearnAuto(visit, learn, setup, engine, shownText ?? shownMemo.text, text, via === 'first')
  }

  /** [다시 하기]에 아직 남은 사람: 그새 완료가 된 사람(다른 컴퓨터에서 넣음)은 뺀다(claim-share AC-20604.8) */
  function retryKeys(): string[] {
    const finished = finishedKeys()
    return (lastInput?.retry ?? []).filter((key) => !finished.has(key))
  }

  /** 고친 글을 이 화면이 보냈다: 끝 답을 못 받아 입력 기록만 완료여도 그 글이다(releaseEdited가 두 번 넣지 않게) */
  function forgetEdited(items: readonly InputItem[]) {
    for (const item of items) if (!item.extraOnly) editedHere.delete(item.visitKey)
  }

  /** 지금 누르면 보낼 것 그대로와 저마다 완료인지(AC-19705.4): 다시 읽기 앞뒤를 견준다 */
  function planOf(what: InputWhat, selection: InputSelection): string {
    const finished = finishedKeys()
    return JSON.stringify((buildBatch(what, selection, true)?.items ?? []).map((item) => [item, finished.has(item.visitKey)]))
  }

  /** 고른 사람 가운데 다른 쪽이 넣은 글을 몰라 묶음에 못 든 사람(withUnread)이 있나 */
  function unreadIn(selection: InputSelection): boolean {
    if (!memoContext) return false
    const { rows, visitOf } = memoRows()
    const { left } = targetsFor(selection, rows, visitOf, memoContext.visible)
    return left.some((group) => group.reason === 'unread' && group.rows.some((row) => isUnread(row.key)))
  }

  /** 화면의 buildInputBatch: 묶음 글자는 여기서 만들어 포트로 바로 보낸다(AC-004.11). 답은 inputStart 하나다. planned면 적어 둔 것(inputPlan)과 같고 비트에 든 글을 모르는 사람이 없을 때만 보낸다 */
  function startInput(runNumber: number, what: InputWhat, selection: InputSelection, planned: boolean) {
    if (inputRun) return deps.post({ type: 'inputStart', run: runNumber, ok: false, code: 'E-BRIDGE-BUSY' })
    if (planned && (planOf(what, selection) !== seenPlan || (what === 'selection' && unreadIn(selection)))) return deps.post({ type: 'inputStart', run: runNumber, ok: false, code: 'E-PHONE-CHANGED' })
    const built = deps.toPort ? buildBatch(what, selection) : null
    if (!built || built.items.length === 0) {
      // 남은 사람을 모두 다른 컴퓨터에서 넣었다(claim-share AC-20604.8)
      const gone = planned && (what === 'retry' || what === 'resume') && (lastInput?.[what].length ?? 0) > 0
      return deps.post({ type: 'inputStart', run: runNumber, ok: false, code: gone ? 'E-PHONE-CHANGED' : 'E-HELPER-BAD-MESSAGE' })
    }
    const ticket = nextTicket++
    const lines: InputResultLine[] = built.preLeft.map(({ reason, row }) => ({ key: row.key, date: row.date, month: row.month, name: row.name, chart: row.chart, result: '건너뜀', reason: PRE_LEFT_REASON[reason] ?? '', memo: row.text, retry: reason === 'held' }))
    inputRun = { run: runNumber, ticket, items: built.items, code: built.code, lines, uncounted: built.uncounted, placeholders: built.placeholders }
    const handChecked = built.items.some((item) => item.checkedByHand)
    forgetEdited(built.items)
    deps.toPort!({ type: 'send', ticket, cmd: 'bit.input', payload: JSON.stringify({ ...sentCode(built.code), items: built.items }) })
    deps.post({ type: 'inputStart', run: runNumber, ok: true, count: built.items.length, askPc: !noAsk || handChecked })
  }

  /** 보낸 묶음의 답. id가 있으면 끝 JSON이 조각으로 와 있다 */
  async function finishInput(run: InputRun, answer: Rec) {
    const fail = (code: string) => {
      if (inputRun === run) inputRun = null
      deps.post({ type: 'inputDone', run: run.run, ok: false, code })
    }
    if (run.phone) return finishPhoneChunk(run, run.phone, answer, fail)
    if (answer.ok !== true) return fail(typeof answer.code === 'string' ? answer.code : 'E-BRIDGE-REJECTED')
    if (!isId(answer.id)) return fail('E-CLAIM-PARTIAL')
    const assembled = await assembler.take(answer.id)
    if (inputRun !== run) return // 그새 통로가 바뀌었다: 화면이 답을 기다리지 않는다
    const end = assembled.ok ? readInputEnd(assembled.text) : null
    if (!end) return fail('E-CLAIM-PARTIAL')
    await completeInput(run, end)
  }

  /**
   * 완료로 끝난 사람의 지킨 학습은 결과를 적기 전에 본다: 적고 나면 완료라 학습 글을 다시 셈하지 않는다(AC-9302.5). 여러 명의 같은 학습은 하나다(claim-memo-tune AC-9407.1).
   * 반대 증거로 지울 후보도 같은 때에 모은다(AC-9416.1)
   */
  function learnedIn(run: InputRun, end: InputEnd): Learned {
    const sentText = new Map(run.items.flatMap((item) => (item.extraOnly ? [] : [[item.visitKey, item.memo] as const])))
    const extraOnly = new Set(run.items.flatMap((item) => (item.extraOnly ? [item.visitKey] : [])))
    const finished = end.results.filter((line) => line.result === '완료' && !extraOnly.has(line.visitKey))
    return {
      used: finished.flatMap((line) => keptNow(line.visitKey, sentText.get(line.visitKey))),
      drops: finished.flatMap((line) => counterNow(line.visitKey, sentText.get(line.visitKey))),
    }
  }

  /** 끝 답 하나(폰이면 묶음 답을 합친 것)를 적고 화면에 알린다 */
  async function completeInput(run: InputRun, end: InputEnd) {
    inputRun = null
    const { used, drops } = run.phone?.reread?.learned ?? learnedIn(run, end)
    const result = applyInputResults(end, run)
    postDayCounts()
    if (run.phone) phoneDone = await phoneDoneOf(run, run.phone, result)
    deps.post({ type: 'inputDone', run: run.run, ok: true, result })
    postLearnUsed(used, drops)
  }

  // ── 폰으로 넣기(specs/phone-memo design.md 4-1 · 4-3) ──

  /**
   * 지금 그날(기간) 폰으로 보낼 줄(AC-19107.1 · AC-19109.3 · AC-19120.3): [비트에 입력](그날 · 기간 고르기)이 보낼 줄 그대로(바꾸기 · 붙이기까지, 2차).
   * 특정내역 · 상병만 넣는 사람은 메모가 이미 비트에 들어간(완료 · 같은 글) 사람뿐이다: 메모가 없거나 다른 까닭으로 빠진 사람에게 폰이 "청구메모는 이미 들어가 있어요"를 보이면 안 된다(AC-19107.4).
   * dropped는 그래서 빼고 아직 세지 않은 사람(메모 없음 줄)이다. 넣을 사람이 한 번 묶음 한도(500명)를 넘으면 inputTargets가 묶음을 비우고, 특정내역 · 상병만 넣는 사람은 한도에서 자르므로, 모자란 목록 대신 E-PHONE-TOO-BIG
   */
  function phoneBatch(span: PhoneSpan): { targets: InputTargets; built: BuiltBatch | null; items: InputItem[]; dropped: number } | { code: string } {
    if (!memoContext || !current || storeBlocked) return { code: 'E-CLAIM-PARTIAL' }
    const { visible } = memoContext
    const range = rangeOf(span)
    if (!inRange(range.from, visible) || !inRange(range.to, visible)) return { code: 'E-CLAIM-PARTIAL' }
    const { rows, visitOf, views } = memoRows()
    if (views.memoBlocked || stuckView(rows, visitOf, visible)) return { code: 'E-PHONE-NEED-PC' }
    const selection = spanSelection(span)
    const targets = targetsFor(selection, rows, visitOf, visible)
    // 그 기간 진료는 모두 묶음 아니면 빠지는 까닭 줄에 든다. 둘 다에 없는 사람이 있으면 한도를 넘어 묶음이 비었다
    const placed = targets.batch.length + targets.left.reduce((sum, group) => sum + group.rows.length, 0)
    if (rows.filter((row) => inRange(row.date, range)).length > placed) return { code: 'E-PHONE-TOO-BIG' }
    const built = buildBatch('selection', selection)
    const keysOf = (reason: LeftReason) => new Set(targets.left.find((group) => group.reason === reason)?.rows.map((row) => row.key))
    const done = keysOf('done')
    const nomemo = keysOf('nomemo')
    const all = built?.items ?? []
    // 특정내역 · 상병만 넣는 사람은 한도에 맞춰 잘린다: 보낼 것이 남았는데 빠진 사람이 있나
    const only = new Set(targets.extras?.only)
    const cut = (row: TargetRow) => !only.has(row.key) && row.sameDay === 1 && !row.foundByPc && extras.pending(row.key) !== null
    if (targets.batch.length + only.size === MAX_BATCH && targets.left.some((group) => group.reason === 'done' && group.rows.some(cut))) return { code: 'E-PHONE-TOO-BIG' }
    const items = all.filter((item) => !item.extraOnly || done.has(item.visitKey))
    return { targets, built, items, dropped: all.filter((item) => item.extraOnly && nomemo.has(item.visitKey)).length }
  }

  /**
   * 폰 목록(AC-19107.1 · AC-19107.6 · AC-19120.3): 지금 [비트에 입력](그날 · 기간 고르기)이 보낼 줄 그대로, 날짜 차례로.
   * 전화 · 주민번호 · 메일 모양이나 그 사람 이름 · 차트번호가 든 사람(ADR-106), 폰 글 모양 한도를 넘는 사람은 보내지 않고 확인 필요(PC에서 빼 둔 수)로 센다:
   * 한 사람 때문에 그날 목록 전체를 보내지 못하면 안 된다
   */
  async function phoneList(link: string, span: PhoneSpan): Promise<{ say: PcSay } | { code: string }> {
    const made = phoneBatch(span)
    if ('code' in made) return made
    const { targets, items: sending } = made
    const { visitOf } = memoRows()
    const rowOf = new Map([...targets.batch, ...targets.left.flatMap((group) => group.rows)].map((row) => [row.key, row]))
    const warnsOf = new Map((lastCheck?.view.visits ?? []).map((visit) => [visit.key, [...new Set(visit.findings.map((finding) => finding.message))]]))
    let check = made.dropped + targets.left.reduce((sum, group) => sum + (group.reason === 'done' || group.reason === 'nomemo' ? 0 : group.rows.length), 0)
    const sources: PhoneSource[] = []
    for (const item of sending) {
      const row = rowOf.get(item.visitKey)
      const visit = visitOf.get(item.visitKey)
      if (!row || !visit) continue
      const source: PhoneSource = { visitKey: item.visitKey, name: visit.name, date: visit.date, rx: safeCodes(row.rxRows, visit.chart), dx: row.dxLines ?? [], send: { only: item.extraOnly === true, memo: item.extraOnly ? '' : item.memo, notes: item.notes ?? [], dx: item.dx ?? [], ...(item.extraOnly ? {} : { replaces: item.replaces, appends: item.appends }) }, warns: warnsOf.get(item.visitKey) ?? [], ...(row.extra ? { extra: row.extra } : {}), today: compareYmd(visit.date, today()) >= 0, manual: row.sameDay > 1 || row.foundByPc, chart: [...row.chartLines] }
      if (privateSource(source, visit.chart)) check += 1
      else sources.push(source)
    }
    sources.sort((a, b) => compareYmd(a.date, b.date)) // 특정내역 · 상병만 넣는 사람은 묶음 끝에 있다
    const listed = await phoneItems(sources)
    const kept = listed.flatMap((item, i) => (readPhoneItem(item) ? [{ item, visitKey: sources[i].visitKey }] : []))
    check += listed.length - kept.length
    if (kept.length > MAX_ITEMS) return { code: 'E-PHONE-TOO-BIG' }
    phoneIds.set(link, new Map(kept.map(({ item, visitKey }) => [item.id, visitKey])))
    // 특정내역 · 상병만 넣으러 보내는 사람은 이미 넣음에서 뺀다(메모는 이미 들어갔다)
    const only = new Set(sending.flatMap((item) => (item.extraOnly ? [item.visitKey] : [])))
    const done = targets.left.find((group) => group.reason === 'done')?.rows.filter((row) => !only.has(row.key)).length ?? 0
    return { say: { k: 'list', ...span, items: kept.map(({ item }) => item), counts: { go: kept.length, check, done } } }
  }

  /**
   * 끝 글(AC-19109.6 · AC-19109.7): 이번에 넣으러 보냈거나 바뀌어 뺀 사람 가운데 폰에 알릴 사람(완료가 아니거나 특정내역 · 상병을 넣지 못함)만, 이름 · 날짜 · 까닭.
   * code는 멈춘(또는 다 끝났지만 번호가 있는) 까닭 번호, left는 넣지 못하고 남은 사람(PC [이어서 하기]의 사람) 가운데 lines에 없는 수다 —
   * 도우미가 묶음 가운데서 멈춰 미처리로 돌려준 사람은 lines에 한 번만 나오고 다시 세지 않는다(폰 확인 필요 = lines + left, AC-19109.7)
   */
  async function phoneDoneOf(run: InputRun, phone: PhoneRun, result: InputResultView): Promise<Extract<PcSay, { k: 'done' }>> {
    const mine = new Set([...run.items.map((item) => item.visitKey), ...phone.changed])
    const shown = [...result.check, ...result.skipped, ...result.done].flatMap((line) => {
      const reason = mine.has(line.key) ? phoneReason(line) : null
      return reason === null ? [] : [{ line, reason }]
    })
    const lines = await Promise.all(shown.map(async ({ line, reason }) => ({ id: await itemId(line.key), name: (line.name ?? '').slice(0, 40), date: line.date ?? `${line.month}-01`, reason })))
    const listed = new Set(shown.map(({ line }) => line.key))
    const left = [...lastLeft].filter((key) => !listed.has(key)).length
    return { k: 'done', entered: result.entered, lines, stopped: result.status !== 'finished', code: isPhoneCode(result.code) ? result.code : null, left }
  }

  /** 폰에서 본 뒤 PC에서 바뀐 사람의 결과 줄(AC-19109.3) */
  function changedLine(visitKey: string, memo?: string): InputResultLine | null {
    const visit = current?.visits.find((row) => row.key === visitKey)
    return visit ? { key: visitKey, date: visit.date, month: visit.month, name: visit.name, chart: visit.chart, result: '건너뜀', reason: PHONE_CHANGED, ...(memo === undefined ? {} : { memo }), retry: false } : null
  }

  /** 다음 묶음을 보낼 수 없을 때 합칠 멈춘 답 */
  const cutEnd = (phone: PhoneRun, code: string): InputEnd => ({ status: 'stopped', code, reason: null, fields: [], results: [], noAsk: phone.ends.at(-1)?.noAsk ?? noAsk })

  /**
   * 폰 입력 묶음 하나를 보낸다(AC-19109.4): 앞 묶음이 다 끝난 뒤에만 부른다. from은 지금까지 보낸 수, of는 보낸 수 + 이번 묶음 + 아직 남은 사람이다 —
   * 바뀌어 뺀 사람은 세지 않아야 마지막 묶음에서 from + 사람 수 = of가 되어 도우미가 그 승인을 닫는다(AC-19110.2 · AC-19111.3). of는 서명에 들지 않는다
   */
  function sendPhoneChunk(run: InputRun, phone: PhoneRun) {
    const items = phone.queue.splice(0, CHUNK)
    const from = phone.sent
    const ticket = nextTicket++
    run.ticket = ticket
    phone.sent += items.length
    forgetEdited(items)
    deps.toPort!({ type: 'send', ticket, cmd: 'bit.input', payload: JSON.stringify({ ...(run.code ? { code: run.code } : {}), items, remote: { ...phone.remote, from, of: from + items.length + phone.queue.length } }) })
    deps.post({ type: 'inputPart', run: run.run, from, total: run.items.length })
  }

  /**
   * 둘째 묶음부터는 보내기 직전에 지금 글과 승인한 해시를 다시 견준다(AC-19109.3): 앞 묶음을 넣는 동안 PC에서 바뀌었거나 넣을 수 없게 된 사람은
   * 보내지 않고 바뀐 사람으로 남긴다(남은 수 · 진행 차례에서도 뺀다). 남은 사람이 없으면 끝으로 합치고, 그날 묶음을 만들 수 없게 됐으면 그 번호로 멈춘다
   */
  async function nextPhoneChunk(run: InputRun, phone: PhoneRun) {
    const made = phoneBatch(phone.span)
    if ('code' in made) return completeInput(run, mergeEnds([...phone.ends, cutEnd(phone, made.code)], false))
    const fresh = new Map(made.items.map((item) => [item.visitKey, item]))
    const allowed = new Set(phone.remote.all)
    const out: InputItem[] = []
    for (const item of phone.queue) {
      const now = fresh.get(item.visitKey)
      if (!now || !allowed.has(await pairOfItem(now))) out.push(item)
    }
    const outIds = new Set(await Promise.all(out.map((item) => itemId(item.visitKey))))
    if (inputRun !== run) return // 그새 통로가 바뀌었다
    if (out.length > 0) {
      const gone = new Set(out.map((item) => item.visitKey))
      phone.queue = phone.queue.filter((item) => !gone.has(item.visitKey))
      run.items = run.items.filter((item) => !gone.has(item.visitKey))
      for (const item of out) {
        const line = changedLine(item.visitKey, item.extraOnly ? '' : item.memo)
        if (line) run.lines.push(line)
        phone.changed.push(item.visitKey)
      }
      if (phoneOrder) phoneOrder = { order: phoneOrder.order.filter((id) => !outIds.has(id)), total: run.items.length }
    }
    const unsent = phone.queue.length > 0
    if (phone.stop || !unsent) return completeInput(run, mergeEnds(phone.ends, phone.stop && unsent, unsent))
    sendPhoneChunk(run, phone)
  }

  /**
   * 폰 [넣기](AC-19109.3 · AC-19109.7): 승인 목록에 (id, c)가 그대로 있는 사람만. 그새 PC에서 바뀐 사람(c가 다름)과
   * 승인했는데 다시 만든 묶음에 없는 사람(메모를 지움 · 완료 · 확인 표시 등으로 넣을 수 없게 됨)은 까닭을 남기고 뺀다
   */
  async function startPhoneInput(runNumber: number, link: string, selection: InputSelection, reread: boolean) {
    const refuse = (code: string) => deps.post({ type: 'inputStart', run: runNumber, ok: false, code })
    if (inputRun || phoneStarting) return refuse('E-BRIDGE-BUSY')
    phoneStarting = true
    try {
      await beginPhoneInput(runNumber, link, selection, reread, refuse)
    } finally {
      phoneStarting = false
    }
  }

  async function beginPhoneInput(runNumber: number, link: string, selection: InputSelection, reread: boolean, refuse: (code: string) => void) {
    const approval = phoneApprovals.get(link)
    phoneApprovals.delete(link)
    if (!approval || !isSelected(selection, approval.span) || !deps.toPort) return refuse('E-PHONE-SIGN')
    const made = phoneBatch(approval.span)
    if ('code' in made) return refuse(made.code)
    const built = made.built
    if (!built) return refuse('E-PHONE-CHANGED')
    const allowed = new Set(approval.all)
    const approvedIds = new Set(approval.all.map((pair) => pair.slice(0, 64)))
    const met = new Set<string>()
    const items: InputItem[] = []
    const changed: { key: string; memo?: string }[] = []
    for (const item of made.items) {
      const pair = await pairOfItem(item)
      const id = pair.slice(0, 64)
      if (allowed.has(pair)) items.push(item)
      else if (approvedIds.has(id)) changed.push({ key: item.visitKey, memo: item.extraOnly ? '' : item.memo })
      if (approvedIds.has(id)) met.add(id)
    }
    for (const visit of current?.visits ?? []) {
      if (met.size === approvedIds.size) break
      if (!inRange(visit.date, rangeOf(approval.span))) continue
      const id = await itemId(visit.key)
      if (approvedIds.has(id) && !met.has(id)) {
        met.add(id)
        changed.push({ key: visit.key })
      }
    }
    if (items.length === 0) return refuse('E-PHONE-CHANGED')
    if (inputRun) return refuse('E-BRIDGE-BUSY') // 해시를 셈하는 사이에 다른 입력이 시작됐다
    // 빠지는 까닭 줄이 이미 있는 사람(확인 표시 등)은 그 줄이 폰에도 간다: 같은 사람을 두 줄로 쓰지 않는다
    const preLeft = new Set(built.preLeft.map(({ row }) => row.key))
    const lines: InputResultLine[] = [
      ...built.preLeft.map(({ reason, row }) => ({ key: row.key, date: row.date, month: row.month, name: row.name, chart: row.chart, result: '건너뜀', reason: PRE_LEFT_REASON[reason] ?? '', memo: row.text, retry: reason === 'held' })),
      ...changed.flatMap(({ key, memo }) => {
        const line = preLeft.has(key) ? null : changedLine(key, memo)
        return line ? [line] : []
      }),
    ]
    const { at, nonce, sig, all } = approval
    const phone: PhoneRun = { span: approval.span, queue: [...items], of: items.length, sent: 0, ends: [], stop: false, remote: { link, at, nonce, sig, all }, changed: changed.map(({ key }) => key), ...(reread ? { reread: { wait: false, lost: false, learned: { used: [], drops: [] } } } : {}) }
    const run: InputRun = { run: runNumber, ticket: -1, items, code: built.code, lines, uncounted: built.uncounted + made.dropped, placeholders: built.placeholders, phone }
    inputRun = run
    phoneDone = null
    phoneOrder = { order: await Promise.all(items.map((item) => itemId(item.visitKey))), total: items.length }
    if (inputRun !== run) return
    sendPhoneChunk(run, phone)
    deps.post({ type: 'inputStart', run: runNumber, ok: true, count: items.length, askPc: false })
  }

  /**
   * 폰 묶음 하나의 답(AC-19109.4 · AC-19111.1 · AC-19111.3). 다 끝났고 번호가 없고 멈추지 않았으면 다음 묶음, 아니면 합쳐 한 번의 입력으로 적는다.
   * 입력 기록 저장 실패(finished + E-STORE-FAILED)도 다음 묶음을 보내지 않는다.
   * 첫 묶음이 한 명도 시작하지 못하고 비트가 바빴으면 폰에는 E-PHONE-BUSY다: 자동 승인이 켜진 채 다음 확인에 다시 보낸다(specs/phone-always AC-19705.5)
   */
  async function finishPhoneChunk(run: InputRun, phone: PhoneRun, answer: Rec, fail: (code: string) => void) {
    const unsent = () => phone.queue.length > 0
    const cut = (code: string) => {
      if (phone.ends.length === 0) return fail(code === 'E-BRIDGE-BUSY' ? 'E-PHONE-BUSY' : code)
      return endPhone(run, phone, mergeEnds([...phone.ends, cutEnd(phone, code)], false))
    }
    if (answer.ok !== true) return cut(typeof answer.code === 'string' ? answer.code : 'E-BRIDGE-REJECTED')
    if (!isId(answer.id)) return cut('E-CLAIM-PARTIAL')
    const assembled = await assembler.take(answer.id)
    if (inputRun !== run) return
    const end = assembled.ok ? readInputEnd(assembled.text) : null
    if (!end) return cut('E-CLAIM-PARTIAL')
    phone.ends.push(end)
    if (phone.reread) {
      const { used, drops } = learnedIn(run, end)
      phone.reread.learned.used.push(...used)
      phone.reread.learned.drops.push(...drops)
    }
    if (end.status === 'finished' && end.code === null && !phone.stop && unsent()) {
      if (!phone.reread) return nextPhoneChunk(run, phone)
      phone.reread.wait = true
      return deps.post({ type: 'phoneRefresh', run: run.run })
    }
    return endPhone(run, phone, mergeEnds(phone.ends, phone.stop && unsent(), unsent()))
  }

  /**
   * 더 보낼 묶음이 없다. 늘 연결은 끝 결과를 적기 직전에도 저장된 작업을 다시 읽는다(specs/phone-always AC-19705.4): 마지막 묶음을 넣는 동안 청구 탭에서 고친 글은
   * 그 묶음이 끝나자마자 저장되므로, 모르고 적으면 진료마다 바꾸는 저장이 그 글을 덮는다
   */
  function endPhone(run: InputRun, phone: PhoneRun, end: InputEnd) {
    if (!phone.reread) return completeInput(run, end)
    phone.reread.wait = true
    phone.reread.end = end
    deps.post({ type: 'phoneRefresh', run: run.run })
  }

  /**
   * 묶음 사이에 저장된 작업을 다시 읽었다(specs/phone-always AC-19705.2): 새 글과 승인을 견줘 다음 묶음을 보낸다.
   * 읽지 못했거나 그사이 통로가 바뀌었으면 보내지 않고 앞 묶음까지로 멈춘다. [멈추기]가 먼저다. 적기만 남았으면(end) 읽지 못했어도 적는다
   */
  async function phoneReread(runNumber: number, ok: boolean) {
    const run = inputRun
    const phone = run?.phone
    if (!run || run.run !== runNumber || !phone?.reread?.wait) return
    phone.reread.wait = false
    if (phone.reread.end) return completeInput(run, phone.reread.end)
    if (phone.stop) return completeInput(run, mergeEnds(phone.ends, true, true))
    if (!ok || phone.reread.lost) return completeInput(run, mergeEnds([...phone.ends, cutEnd(phone, 'E-CLAIM-PARTIAL')], false))
    return nextPhoneChunk(run, phone)
  }

  /** 폰 글 하나를 풀어(AC-19112.5) 고치기 · 승인 · 멈춤은 여기서 하고 화면에는 날짜 · 종류 · 수만 돌려준다 */
  async function openPhone(ask: number, key: CryptoKey, link: string, sealed: PhoneSealed) {
    const msg = readPhoneAsk(await openSealed(key, link, 'phone', sealed))
    if (!msg) return deps.post({ type: 'phoneOpen', ask, ok: false, code: 'E-PHONE-BAD' })
    const answer = (cmd: Extract<PrecheckToScreen, { type: 'phoneOpen'; ok: true }>['cmd']) => deps.post({ type: 'phoneOpen', ask, ok: true, cmd })
    switch (msg.k) {
      case 'ask':
        return answer({ k: 'ask' })
      case 'list':
        return answer({ k: 'list', ...spanOf(msg), ...(msg.auto ? { auto: true as const } : {}) })
      case 'edit': {
        // 답은 그 PC에 저장했다는 답이 온 뒤에 성공이다(AC-19108.2). 고치지 못했으면 번호로 답한다
        const span = spanOf(msg)
        const range = rangeOf(msg)
        const refuse = (code: string) => answer({ k: 'edit', ...span, ok: false, code })
        // 넣는 중에는 고치지 않는다: 보내는 글이 폰이 승인한 글과 어긋난다
        if (inputRun || phoneStarting) return refuse('E-PHONE-BUSY')
        const visitKey = phoneIds.get(link)?.get(msg.id)
        const visit = visitKey ? current?.visits.find((row) => row.key === visitKey) : undefined
        // 비트 자료는 불러온 기간보다 넓게 읽어 둔다: 기간 밖의 날은 저장해도 새 목록을 못 보내 "못 했다"가 되므로 저장하지 않는다.
        // PC가 그날(기간)을 다시 읽고 같은 글을 한 번 더 연다(AC-19118.5)
        if (!visitKey || !visit || !inRange(visit.date, range) || !memoContext || !inRange(range.from, memoContext.visible) || !inRange(range.to, memoContext.visible)) return refuse('E-PHONE-GONE')
        // 저장할 수 없으면 고치지 않는다: 고친 글이 이 화면 메모리에만 남는데 폰은 저장된 줄 안다(AC-018.17)
        if (!deps.toPort || storeBlocked || !work.months.has(visit.month) || tooLong(visitKey)) return refuse('E-STORE-FAILED')
        const first = nextTicket
        if (msg.memo !== undefined) editMemo(visitKey, msg.memo)
        for (const note of msg.notes ?? []) saveExtras(visitKey, extras.editNote(visitKey, note.code, note.text))
        for (const pick of msg.picks ?? []) saveExtras(visitKey, extras.pickDx(visitKey, pick.code, pick.on))
        const tickets = new Set([...savingMonths.keys()].filter((ticket) => ticket >= first))
        if (tickets.size === 0) return answer({ k: 'edit', ...span, ok: true }) // 바뀐 것이 없다
        phoneEdits.set(ask, { span, tickets, code: null })
        return
      }
      case 'input':
        phoneApprovals.set(link, { span: spanOf(msg), at: msg.at, nonce: msg.nonce, sig: msg.sig, all: msg.all })
        return answer({ k: 'input', ...spanOf(msg), count: msg.all.length })
      case 'stop':
        stopPhone(link)
        return answer({ k: 'stop' })
      // ERP 마감(specs/phone-erp design.md 6절): 집계만 다루므로 화면의 erpRelay가 한다. 서명은 도우미가 본다
      case 'erp':
      case 'erpNums':
      case 'erpFill':
      case 'erpStop':
        return answer(msg)
      case 'erpDrop':
        // 의사랑 병원의 글(specs/phone-erp-uis): 비트 PC에는 치울 것이 없다. 답이 없으면 이어 주기가 다음 글을 받지 못하므로 모르는 글로 버린다
        return deps.post({ type: 'phoneOpen', ask, ok: false, code: 'E-PHONE-BAD' })
    }
  }

  /** 폰 고치기의 저장 답(AC-19108.2): 그 고치기가 보낸 저장이 모두 답하면 폰에 답한다. 하나라도 실패면 먼저 온 실패 번호다 */
  function settlePhoneEdits(ticket: number, code: string | null) {
    for (const [ask, edit] of phoneEdits) {
      if (!edit.tickets.delete(ticket)) continue
      if (code !== null && edit.code === null) edit.code = code
      if (edit.tickets.size > 0) continue
      phoneEdits.delete(ask)
      deps.post({ type: 'phoneOpen', ask, ok: true, cmd: edit.code === null ? { k: 'edit', ...edit.span, ok: true } : { k: 'edit', ...edit.span, ok: false, code: edit.code } })
    }
  }
  /** 저장 답을 더 기다릴 수 없다(새 불러오기 · 새 통로): 기다리던 폰 고치기에 그 번호로 답한다 */
  function dropPhoneEdits(code: string) {
    for (const [ask, edit] of phoneEdits) deps.post({ type: 'phoneOpen', ask, ok: true, cmd: { k: 'edit', ...edit.span, ok: false, code } })
    phoneEdits.clear()
  }

  /** 폰 · PC 카드 [멈추기]: 지금 묶음 뒤 멈춘다(AC-19111.1). 폰은 제가 시킨 넣기만, PC 카드(link 없음)는 누가 시켰든 멈춘다(AC-19118.4) */
  function stopPhone(link?: string) {
    if (link === undefined) phoneApprovals.clear()
    else phoneApprovals.delete(link)
    const phone = inputRun?.phone
    if (phone && (link === undefined || phone.remote.link === link)) phone.stop = true
  }

  /** 폰에 보낼 글을 잠근다. 목록 · 진행 · 끝은 여기서 채운다 */
  async function sealPhone(ask: number, key: CryptoKey, link: string, what: PhoneSealWhat) {
    const refuse = (code: string) => deps.post({ type: 'phoneSeal', ask, ok: false, code })
    let say: PcSay
    if (what.k === 'list') {
      const made = await phoneList(link, spanOf(what))
      if ('code' in made) return refuse(made.code)
      say = made.say
    } else if (what.k === 'run') {
      if (!phoneOrder) return refuse('E-CLAIM-PARTIAL')
      say = { k: 'run', order: phoneOrder.order, done: Math.min(Math.max(0, Math.trunc(what.done)), phoneOrder.total), total: phoneOrder.total }
    } else if (what.k === 'done') {
      if (!phoneDone) return refuse('E-CLAIM-PARTIAL')
      say = phoneDone
    } else {
      say = what
    }
    // 폰이 읽지 못할 글은 보내지 않는다(폰도 같은 검사로 읽는다)
    if (!readPcSay(say)) return refuse('E-PHONE-BAD')
    const sealed = await seal(key, link, 'pc', say)
    if (sealed.body.length > 2_000_000) return refuse('E-PHONE-TOO-BIG')
    deps.post({ type: 'phoneSeal', ask, ok: true, sealed })
  }

  /**
   * 학습 창 재료(claim-learn AC-9301.2·AC-9301.3, design.md 5절). 줄 차이는 그 진료의 마지막 저절로 학습이다: 그 뒤 새 학습으로 메모가 바뀌어도 그때 고친 줄이 보인다.
   * 이 불러오기에서 고친 적이 없으면 보이던 글(학습 글 또는 엔진 글)과 지금 고친 글(없으면 보이던 글)이다
   */
  function postLearnDraft(visitKey: string) {
    const visit = current?.visits.find((row) => row.key === visitKey)
    const views = currentViews()
    const learn = learnCache.get(visitKey)
    const setup = learnNow
    if (!visit || !memoContext || views.memoBlocked || !learn || !setup) return deps.post({ type: 'learnDraft', visitKey, ok: false })
    const shown = learn.eligible ? learn.text : learn.engine
    const last = lastLearn.get(visitKey) ?? { shown, edited: work.saved.get(visitKey) ?? shown, origins: null }
    const diffs = draftLines(last.origins ? { ...learn, text: last.shown, origins: last.origins } : learn, last.shown, last.edited, setup, { facts: engineNow?.lineFacts(learn.visit) ?? [], drugs: visitDrugs(visit, setup) })
    const { codes, withCodes } = visitCodes(visit, setup)
    deps.post({
      type: 'learnDraft',
      visitKey,
      ok: true,
      diffs,
      codes,
      withCodes,
      regions: visitRegions(learn.visit),
      doctors: (visit.doctors ?? []).map((code) => ({ code, name: current?.doctorNames?.get(code) ?? null })),
      forbidden: forbiddenOf(visit),
      words: setup.words,
    })
  }

  /** 처음 학습 종류(claim-learn AC-9305.1·AC-9305.3, design.md 7절). 고른 기간의 메모가 필요한 진료로 센다. 점검 전이면 total 0 */
  function postFirstLearn() {
    if (!current || !memoContext) return deps.post({ type: 'firstLearn', total: 0, kinds: [] })
    const { rows, views } = memoRows()
    const setup = learnNow
    if (views.memoBlocked || !setup) return deps.post({ type: 'firstLearn', total: 0, kinds: [] })
    const analyzed = new Map([...learnCache].map(([key, learn]) => [key, learn.visit]))
    deps.post({ type: 'firstLearn', ...firstLearnKinds(rows, analyzed, setup, finishedKeys()) })
  }

  /** 고친 글 저장(editMemo·빈칸 단추·약 넣기·빼기가 같은 길): 승인을 풀고, 완료한 사람이면 완료를 풀고, 달 칸 drafts에 두고 저장한다(AC-018.14·AC-2202.1) */
  function saveEdit(visit: Visit, text: string) {
    approved.delete(visit.key) // 우리 메모를 고치면 승인이 풀린다(AC-018.14)
    // 완료한 사람을 고치면 완료가 풀리고 다음 입력에서 '메모 바꿈'으로 든다. 같은 store.save에 drafts와 함께 간다(AC-2202.1)
    const release = finishedKeys().has(visit.key) || unsaved.get(visit.key)?.release === true
    // 고치기 전에 부위 메모가 없던 진료면 직접 쓴 글이다(memo-write-own AC-19202.1). 점검 전이라 보기가 없으면 있던 표시를 따른다
    const before = currentViews().memos.find((memo) => memo.visitKey === visit.key)
    const hand = before ? !before.hasMemo || before.typed === true : work.byHand.has(visit.key)
    if (release) releaseDone(visit.key, visit.month)
    putDraft(visit.key, visit.month, text, hand)
    unsaved.set(visit.key, { text, month: visit.month, ...(release ? { release: true as const } : {}), ...(hand ? { hand: true as const } : {}) })
    viewsCache = null
    editedHere.set(visit.key, visit.month)
    markVisit(visit.month, visit.key)
    saveMonth(visit.month)
    // 직접 쓴 글이 생기거나 없어지면 그날 메모 필요 수가 바뀐다(memo-write-own AC-19202.1)
    if (before && typedNow(visit.key) !== (before.typed === true)) postDayCounts()
  }

  /**
   * 저절로 학습 셈과 learnAuto(claim-memo-tune design.md 6-2). 줄 정보·약 이름·쓰인 학습을 넘겨 autoLearn을 부른다.
   * misses는 이 불러오기에서 같은 진료·같은 학습이면 한 번만(AC-9406.1). sameVisit = 이 진료가 이미 만든 후보 열쇠(AC-9403.3), now(처음 학습 [고치기])면 후보가 없어 적지 않는다(AC-9403.7).
   * 보낼 것이 없으면 보내지 않는다.
   * 11-29 오후(design.md 11-3·11-4): reverted = 보이던 글에 쓰인 학습 가운데 고친 글이 엔진 글로 돌아간 학습(켬·끔 모두, 비지 않을 때만 싣는다, AC-9416.3).
   * 저절로 학습 끔(setup.autoLearn 거짓)이고 처음 학습 [고치기](now)가 아니면 후보 재료(seen·lines·sameVisit)를 비우고 valueOnly·personal은 0, 같은 진료 기록에 적지 않으며,
   * 원래 seen이 있으면 autoOff(참일 때만 싣는다, AC-9415.4). misses·reverted·style은 켬과 같다(AC-9415.5)
   * 메모 설정 저절로 맞추기 켬(memoAutoOn, specs/memo-auto AC-10707.3 · .4)이고 now가 아니면: 후보 seen 대신 ask(지금 [앞으로도 이렇게]를 누르면 학습할 줄)를 싣고
   * (저절로 학습 끔이어도 묻는다: 사람이 눌러야 학습한다) 같은 진료 기록 · autoOff는 없다. 값만 고친 줄이 있으면 그 칸 종류 valueKinds를 싣는다
   */
  function postLearnAuto(visit: Visit, learn: VisitLearn, setup: LearnSetup, engine: MemoEngine | null, shown: string, edited: string, now: boolean) {
    const facts = engine?.lineFacts(learn.visit) ?? []
    const drugs = visitDrugs(visit, setup)
    const input = learnInput(learn, shown, edited, setup, { facts, drugs })
    lastLearn.set(visit.key, { shown: input.shown, edited, origins: [...input.origins] })
    const auto = autoLearn(input)
    const reverted = revertedLearned({ engine: learn.engine, origins: input.origins, used: input.used ?? [], rules: setup.rules, edited, ctx: learnContext(learn.visit, setup, { facts }), lineJoin: setup.lineJoin })
    const misses = auto.misses.filter((id) => {
      const from = missFrom.get(id) ?? new Set<string>()
      if (from.has(visit.key)) return false
      missFrom.set(id, from.add(visit.key))
      return true
    })
    const asking = autoOn && !now
    const learning = now || setup.autoLearn || asking
    const autoOff = !learning && auto.seen.length > 0
    const seen = learning && !asking ? auto.seen : []
    const ask = asking ? auto.seen : []
    const personal = learning ? auto.personal : 0
    const valueOnly = learning ? auto.valueOnly : 0
    const valueKinds = asking && valueOnly ? valueKindsOf(autoLines(input), setup.words, drugs) : []
    const sameVisit: string[] = []
    if (!now && learning && !asking) {
      for (const rule of seen) {
        const key = waitKey(rule)
        const from = waitFrom.get(key)
        if (from === visit.key) sameVisit.push(key)
        else if (from === undefined) waitFrom.set(key, visit.key)
      }
    }
    if (!seen.length && !ask.length && !misses.length && !reverted.length && !auto.style.length && !personal && !valueOnly && !autoOff) return
    const lines = learning ? auto.lines : []
    if (asking) {
      deps.post({
        type: 'learnAuto',
        visitKey: visit.key,
        now,
        ...(ask.length ? { ask } : {}),
        misses,
        style: auto.style,
        personal,
        valueOnly,
        lines,
        ...(reverted.length ? { reverted } : {}),
        ...(valueKinds.length ? { valueKinds } : {}),
      })
      return
    }
    deps.post({
      type: 'learnAuto',
      visitKey: visit.key,
      now,
      seen,
      misses,
      sameVisit,
      style: auto.style,
      personal,
      valueOnly,
      lines,
      ...(reverted.length ? { reverted } : {}),
      ...(autoOff ? { autoOff: true } : {}),
    })
  }

  /**
   * 처음 만들기 · 다듬기(specs/memo-auto design.md 7절, AC-10707.1 · .2). 어떤 경우에도 물을 때의 ask · load로 답한다: 답이 없으면 화면이 기다리다 멈춘다.
   * 표를 기다린 뒤 번호를 본다(마지막 불러오기의 달이 있어야 한다). 다듬기는 그 불러오기의 첫 점검이 성공한 뒤에만이다(점검 답 · 지난 메모가 먼저 갔다).
   * 하는 사이 새 loadStart가 오면 멈춘다. 실패 답에는 번호 · 글이 없다
   */
  async function runAuto(type: 'memoAutoBuild' | 'memoAutoTune', ask: number, load: number, m: Record<string, unknown>): Promise<void> {
    const gen = loadGen
    const fail = () => deps.post({ type, ask, load, ok: false })
    const tables = await loadTables()
    const month = current
    if (!tables.ok || load !== latestLoad || !month || gen !== loadGen) return fail()
    const clock: AutoClock = { now, replaced: () => gen !== loadGen }
    if (type === 'memoAutoBuild') {
      const answer = await runBuild({ month, tables: tables.value, phrases: m.phrases, state: m.state, since: m.since, today: m.today }, clock)
      deps.post(answer.ok ? { type, ask, load, ok: true, result: answer.result } : { type, ask, load, ok: false })
      return
    }
    if (checkedLoad !== load) return fail()
    const answer = await runTune({ month, tables: tables.value, phrases: m.phrases, state: m.state, on: m.on, today: m.today }, clock)
    deps.post(answer.ok ? { type, ask, load, ok: true, result: answer.result } : { type, ask, load, ok: false })
  }

  /**
   * [약 확인] [넣기]·[{시술}에 넣기]·[빼기](claim-memo-tune design.md 6-4, AC-9413.2·AC-9413.3): 고치지 않은 글만. 병원 문구를 복사해 그 약을 이 진료에서만
   * 고른 시술에 넣기(나머지 시술은 빼기) 또는 모든 시술에서 빼기로 둔 엔진으로 글을 다시 만들고(학습 덧씌우기 포함), 그 빈칸이 사라지면 빈칸 단추와 같은 길로 저장한다.
   * 병원 문구는 바꾸지 않는다([앞으로도]는 화면이 ask로 저장한다). 어떤 경우에도 답한다
   */
  function postDrugHole(visitKey: string, drug: string, use: DrugHoleUse, procs: readonly string[]) {
    const fail = () => deps.post({ type: 'drugHole', visitKey, ok: false })
    const visit = current?.visits.find((row) => row.key === visitKey)
    const views = currentViews()
    const shown = views.memos.find((memo) => memo.visitKey === visitKey)
    const learn = learnCache.get(visitKey)
    const setup = learnNow
    const engine = engineNow
    if (!current || !visit || !memoContext || views.memoBlocked || !shown || !learn || !setup || !engine || draftedKeys().has(visitKey)) return fail()
    const hole = `[약 확인: ${drug}]`
    if (!shown.text.includes(hole)) return fail()
    const all = procsOf(learn.visit, engine)
    const keys = all.map((proc) => proc.key)
    const wanted = new Set(procs.map((code) => code.trim().toUpperCase()))
    const picked = use === 'exclude' ? keys : wanted.size ? keys.filter((key) => wanted.has(key)) : keys.length === 1 ? keys : []
    if (!picked.length) return fail()
    const drugs: Record<string, Record<string, DrugChoice>> = Object.fromEntries(Object.entries(setup.phrases.procedureDrugs ?? {}).map(([proc, row]) => [proc, { ...row }]))
    for (const key of keys) {
      const before = drugs[key]?.[drug]
      const choice: DrugChoice = use === 'include' && picked.includes(key) ? { use: 'include', place: before?.use === 'include' ? (before.place ?? 'afterProc') : 'afterProc', ...(before?.label ? { label: before.label } : {}) } : { use: 'exclude' }
      drugs[key] = { ...(drugs[key] ?? {}), [drug]: choice }
    }
    const phrases: Phrases = { ...setup.phrases, procedureDrugs: drugs }
    const { roles, cartilageNames } = drugTablesOf(current, memoContext.tables, phrases)
    const once = createMemoEngine(phrases, { ...memoContext.tables, roles, cartilageNames })
    const engineText = once.fullText(learn.visit)
    const overlaid = overlayVisit(learn.visit, engineText, setup, learn.eligible, { ...(needsFacts(setup) ? { facts: once.lineFacts(learn.visit) } : {}), today: today() })
    const text = learn.eligible ? overlaid.text : engineText
    if (text === shown.text || text.includes(hole)) return fail()
    saveEdit(visit, text)
    deps.post({ type: 'drugHole', visitKey, ok: true, ask: { drug, use, procs: all.filter((proc) => picked.includes(proc.key)) } })
  }

  /**
   * 학습·후보만 바뀐 설정(claim-memo-tune AC-9409.1·AC-9409.3): 다시 점검하지 않고 병원 문구의 learned·learnWait만 바꿔 메모 보기를 버린다(다음 memoView부터 쓴다).
   * 모양이 틀리면 버린다. 완료했거나 비트 메모가 있는 진료는 학습을 쓰지 않아 그대로다(claim-learn AC-9302.5). 자동 메모 글이 달라진 승인은 푼다(AC-018.14).
   * 저절로 학습 칸(design.md 11-3, AC-9415.3): autoLearn이 오면 memoRules.autoLearn을 그 값으로, 없으면 지운다(지운 뒤 memoRules가 비면 memoRules째). memoRules의 다른 칸은 그대로다
   */
  function applyLearnRules(learned: unknown, learnWait: unknown, autoLearn: unknown) {
    const phrases = memoContext?.settings.phrases
    if (!memoContext || !current || !phrases || typeof phrases !== 'object') return
    const next: Rec = { ...phrases, learned, learnWait }
    const memoRules: Rec = isRecord(next.memoRules) ? { ...next.memoRules } : {}
    if (autoLearn === undefined) delete memoRules.autoLearn
    else memoRules.autoLearn = autoLearn
    if (Object.keys(memoRules).length) next.memoRules = memoRules
    else delete next.memoRules
    if (!validatePhrases(next).ok) return
    const textOf = () => new Map(currentViews().memos.map((memo) => [memo.visitKey, memo.text]))
    const shownBefore = approved.size > 0 ? textOf() : null
    memoContext = { ...memoContext, settings: { ...memoContext.settings, phrases: next } }
    viewsCache = null
    if (shownBefore) {
      const shownNow = textOf()
      for (const key of approved.keys()) if (shownNow.get(key) !== shownBefore.get(key)) approved.delete(key)
    }
  }

  /** [엑셀로 저장](AC-018.15): 누를 때만 만든다 */
  async function runInputExcel(ask: number) {
    const fail = () => deps.post({ type: 'inputExcel', ask, ok: false, code: 'E-CLAIM-PARTIAL' })
    if (!lastInput || !memoContext) return fail()
    try {
      const { buildInputExcel, inputExcelName } = await import('@/lib/precheck/excel')
      deps.post({ type: 'inputExcel', ask, ok: true, bytes: buildInputExcel(lastInput.rows), fileName: inputExcelName(memoContext.visible) })
    } catch {
      fail()
    }
  }

  /** 화면의 excel(AC-013.4). 그 점검 결과로만 만든다. xlsx는 누를 때만 불러온다(규칙표와 같이 고정 경로 import()) */
  async function runExcel(check: number): Promise<void> {
    const fail = () => deps.post({ type: 'excel', check, ok: false, code: 'E-CLAIM-PARTIAL' })
    if (lastCheck?.check !== check) return fail()
    const { view } = lastCheck
    try {
      const { buildClaimExcel, claimExcelName } = await import('@/lib/precheck/excel')
      deps.post({ type: 'excel', check, ok: true, bytes: buildClaimExcel(view), fileName: claimExcelName(view.period) })
    } catch {
      fail()
    }
  }

  return {
    /** 통로 포트로 온 메시지(design.md 6-1): chunk·end·abort, sent(설정 사본 저장 결과) */
    async fromPort(m: unknown): Promise<void> {
      if (!isRecord(m)) return
      if (m.type === 'sent' && typeof m.ticket === 'number') {
        const saved = savingCopies.get(m.ticket)
        if (saved) {
          // 사본 저장 실패는 조용히 건너뛴다(settings.dat의 같은 번호 포함, AC-018.17)
          savingCopies.delete(m.ticket)
          if (m.ok === true) settingsCopy = saved
          return
        }
        const saving = savingMonths.get(m.ticket)
        if (saving) {
          savingMonths.delete(m.ticket)
          if (m.ok === true) {
            busySaves = 0
            settleVisits(saving.month, saving.version, saving.visits)
            if (cannotSave()) postSaveFailed()
            else deps.post({ type: 'memoSave', ok: true })
            settlePhoneEdits(m.ticket, null)
          } else {
            const code = typeof m.code === 'string' ? m.code : 'E-STORE-FAILED'
            if (code === 'E-BIT-HOSPITAL-MISMATCH') storeBlocked = true
            if (code === 'E-BRIDGE-BUSY') saveSoon()
            busySaves = code === 'E-BRIDGE-BUSY' ? busySaves + 1 : 0
            if (busySaves === 0 || busySaves > QUIET_SAVES) deps.post({ type: 'memoSave', ok: false, code, blocked: storeBlocked })
            // 바빠서 못 한 저장도 원래 번호다: 고친 글이 여기 남아 곧 다시 저장되므로, 아무것도 저장하지 않은 E-PHONE-BUSY가 아니다(AC-19705.5)
            settlePhoneEdits(m.ticket, code)
          }
          return
        }
        if (inputRun?.ticket === m.ticket) await finishInput(inputRun, m)
        return
      }
      if (!isId(m.id)) return
      if (m.type === 'chunk' && typeof m.data === 'string' && typeof m.seq === 'number') {
        assembler.chunk(m.id, m.seq, m.data)
      } else if (m.type === 'end' && typeof m.count === 'number' && typeof m.bytes === 'number' && typeof m.sha256 === 'string') {
        const result = await assembler.end(m.id, m.count, m.bytes, m.sha256)
        if (!result.ok) postPartial(m.id)
      } else if (m.type === 'abort' && typeof m.code === 'string') {
        assembler.abort(m.id, m.code)
        postPartial(m.id)
      }
    },

    /** 화면에서 온 메시지 */
    async fromScreen(m: unknown): Promise<void> {
      if (!isRecord(m)) return
      if (m.type === 'loadStart') {
        // 새 불러오기 시작: 옛 달을 먼저 버린다. 통로가 문에서 거절하면(lib/bridge/client.ts request) abort도 오지 않는다
        latestLoad = isLoad(m.load) ? m.load : null
        share.reset() // 올리려고 모으던 것을 앞 자료로 내놓는다(claim-share AC-20605.2)
        current = null
        loadGen++ // 진행 중 처음 만들기 · 다듬기를 멈춘다(답은 ok: false, specs/memo-auto AC-10707.1)
        autoOn = false // 저절로 맞추기 켬은 불러오기마다 화면이 다시 알린다(AC-10711.1). 받지 않으면 지금과 같다
        checkedLoad = null
        memosAtLoad = null
        bitMemos = null
        work = noWork()
        reloadStarted = false
        latestRun = null
        lastCheck = null
        settingsCopy = null
        savingCopies.clear()
        memoContext = null
        viewsCache = null
        lastLearn.clear()
        waitFrom.clear() // 같은 진료 가리기는 이 불러오기 안에서만이다(claim-memo-tune AC-9403.3·AC-9406.1)
        missFrom.clear()
        // [바꾸지 않기] · [뒤에 붙이기]는 저장된 작업이 오면 그 칸대로 되살린다(takePicks, account-share REQ-20904). 아직 저장하지 못한 것은 고친 메모처럼 메모리의 것을 남긴다.
        // 폰이 부른 다시 읽기는 저장된 작업이 막혀도 PC에서 고른 것을 남긴다: 자동 승인이 [바꾸지 않기]를 누른 메모를 지우면 안 된다(phone-memo AC-19107.1). 비트 글이 바뀐 승인 · 붙이기는 견줄 때 풀린다(visitMemos · withAppend)
        if (m.keepEdits !== true && m.keepChoices !== true) unsavedPicks.clear()
        if (m.keepChoices !== true) {
          approved.clear()
          for (const key of [...declined, ...appended.keys()]) takePick(key, undefined)
        }
        held.clear()
        foundByPc.clear()
        afterEntry.clear()
        behind.clear()
        copiedNow.clear() // 새 불러오기에서는 복사로 한 완료도 지금 규칙대로 '이미 입력됨'에 든다(AC-3104.4)
        // 폰이 부른 다시 읽기는 앞 입력의 결과 · [이어서 하기] · [다시 하기]도 남긴다: 폰 끝 화면이 "PC 청구 탭의 입력 결과에도 그대로 남아요"라고 한다
        if (m.keepChoices !== true) {
          inputOutcomes.clear()
          lastInput = null
        }
        savingMonths.clear()
        doneChanged.clear()
        dropPhoneEdits('E-STORE-FAILED') // 새로 불러오는 중이다: 저장 답은 오지 않는다. 고친 글은 PC에 남아 있어 E-PHONE-BUSY(저장 안 함)로 답하지 않는다(AC-19117.6)
        extras.reset(m.keepEdits === true)
        // 저장하지 못한 고친 메모는 메모리에만 있다. [자료 불러오기]·[멈추기]로 지우면 옛 글이 비트에 들어가고(AC-018.2) "고친 메모는 이 화면에 그대로 있어요"가 거짓이 된다(AC-018.17)
        if (m.keepEdits === true) {
          applyUnsaved()
        } else {
          for (const key of unsaved.keys()) editedHere.delete(key) // 버리는 글이다
          unsaved = new Map()
          dirtyMonths.clear()
          dirtyVisits.clear()
          storeBlocked = false
          lastUnconfirmed = []
        }
      } else if (m.type === 'month' && isId(m.id) && isLoad(m.load)) {
        const id = m.id
        const load = m.load
        const assembled = await assembler.take(id)
        // 번호는 take가 끝난 뒤에 본다. 마지막 불러오기가 아니면 달을 넣지도 지우지도 않는다(옛 달이 새 달을 덮거나, 옛 실패가 새 달을 지우지 않게)
        const replaced = load !== latestLoad
        const loaded = assembled.ok && !replaced ? loadMonth(assembled.text) : PARTIAL
        if (!replaced) current = loaded.ok ? loaded.value : null // 반쪽 자료로 점검하지 않는다. 전에 불러온 달도 버린다
        deps.post(
          loaded.ok
            ? { type: 'month', id, load, ok: true, visits: loaded.value.visits.length, months: monthsOf(loaded.value) }
            : { type: 'month', id, load, ok: false, code: loaded.code },
        )
      } else if (m.type === 'memoReloadStart') {
        // 번호만 적는다. 달·비트 메모·점검 결과는 그대로다(AC-016.7·AC-016.8). 답은 없다
        reloadStarted = true
        latestRun = isLoad(m.run) ? m.run : null
      } else if (m.type === 'loadPart' && (m.part === 'memos' || m.part === 'store') && isId(m.id) && isLoad(m.load)) {
        const part = m.part
        const id = m.id
        const load = m.load
        const run = m.run
        const reload = isLoad(run)
        if (run !== undefined && (!reload || part !== 'memos')) return // 약속 밖의 모양. month처럼 답하지 않고 조각도 찾아 가지 않는다
        const numbers = reload ? { id, load, run } : { id, load }
        const answer = (outcome: Outcome<unknown>) =>
          deps.post(outcome.ok ? { type: 'loadPart', part, ...numbers, ok: true } : { type: 'loadPart', part, ...numbers, ok: false, code: outcome.code })
        const assembled = await assembler.take(id)
        // 번호는 take가 끝난 뒤에 본다(month와 같음): 옛 조각도 찾아 버리고, 기다리는 사이에 온 새 번호도 놓치지 않는다
        const replaced = load !== latestLoad || (reload ? run !== latestRun : part === 'memos' && reloadStarted)
        if (!assembled.ok || replaced) {
          answer(PARTIAL)
        } else if (part === 'memos') {
          const memos = loadMemos(assembled.text)
          if (memos.ok) {
            bitMemos = memos.value
            if (!reload) memosAtLoad = memos.value
            else {
              // 비트 메모 글이 승인한 글과 달라진 사람의 승인을 지운다. 지우지 않으면 글이 돌아왔을 때(X→Y→X) 되살아난다(AC-018.14)
              for (const [key, text] of approved) {
                const visit = current?.visits.find((row) => row.key === key)
                const inBit = visit ? bitMemoOf(memos.value, visit) : undefined
                if (inBit === undefined || compareMemo(text, inBit) !== '같음') approved.delete(key)
              }
              // 붙이려고 본 비트 글이 그새 바뀐 사람은 붙이기를 풀고 [바꾸지 않기]로 둔다: 글이 돌아와도 되살아나지 않고(X→Y→X) 저절로 바꾸지도 않는다(AC-6611.2).
              // 저장된 고른 것은 달 전체의 것이다: 이번에 읽지 않은 날의 사람은 바뀌었는지 모르니 그대로 둔다(account-share AC-20904.2)
              for (const [key, seen] of appended) {
                const visit = current?.visits.find((row) => row.key === key)
                if (!visit || !inRange(visit.date, memos.value.period)) continue
                const inBit = bitMemoOf(memos.value, visit)
                if (inBit === undefined || !sameText(seen, inBit)) {
                  appended.delete(key)
                  declined.add(key)
                  keepPick(key)
                }
              }
              afterEntry.clear()
              behind.clear()
              postDayCounts()
            }
          }
          answer(memos)
        } else {
          const stored = loadStore(assembled.text)
          if (stored.ok) {
            if (stored.value.work) {
              const before = work
              const wasDone = finishedKeys()
              work = stored.value.work
              storeBlocked = false // 달 칸이 읽혔다(AC-018.17)
              keepDone(before)
              applyUnsaved()
              takePicks()
              releaseEdited(before, wasDone, storeLoad === load)
              storeLoad = load
              // 그 달을 읽었는데 기록이 쓰다 멈춤이 아니면 풀린 사람이다(떠나 있는 동안 끝났을 수 있다). 읽지 않은 달은 모른다
              lastUnconfirmed = lastUnconfirmed.filter((person) => !work.months.has(monthOf(person.date)) || isStuckState(work.journal.get(person.visitKey)))
            }
            if (stored.value.settings !== undefined) settingsCopy = stored.value.settings
          }
          answer(stored)
        }
      } else if (m.type === 'storeVisits' && typeof m.on === 'boolean') {
        savesVisits = m.on
        // 통로가 바뀌기 전에 저장하지 못한 글이 남아 있으면 이어서 저장한다
        if (savesVisits && dirtyMonths.size > 0) saveSoon()
      } else if (m.type === 'memoAutoOn' && typeof m.on === 'boolean') {
        autoOn = m.on // 답은 없다. 다음 고침부터 본다(AC-10707.3)
      } else if ((m.type === 'memoAutoBuild' || m.type === 'memoAutoTune') && isLoad(m.ask) && isLoad(m.load)) {
        await runAuto(m.type, m.ask, m.load, m)
      } else if (m.type === 'ruleList') {
        const tables = await loadTables()
        deps.post(tables.ok ? { type: 'ruleList', ok: true, rules: ruleList(tables.value) } : { type: 'ruleList', ok: false, code: tables.code })
      } else if (m.type === 'check' && isLoad(m.check) && isLoad(m.load) && isRange(m.visible) && m.settings !== undefined) {
        await runCheck(m.check, m.load, m.visible, m.settings)
      } else if (m.type === 'excel' && isLoad(m.check)) {
        await runExcel(m.check)
      } else if (m.type === 'memoView' && isLoad(m.ask) && isRecord(m.selection)) {
        const view = memoScreenView(m.selection as InputSelection)
        deps.post(view ? { type: 'memoView', ask: m.ask, ok: true, view } : { type: 'memoView', ask: m.ask, ok: false, code: 'E-CLAIM-PARTIAL' })
      } else if (m.type === 'editMemo' && typeof m.visitKey === 'string' && typeof m.text === 'string') {
        editMemo(m.visitKey, m.text, m.via === 'hole' || m.via === 'first' ? m.via : undefined)
      } else if (m.type === 'memoCopied' && typeof m.visitKey === 'string' && typeof m.text === 'string') {
        // 화면이 우리 메모를 클립보드에 복사했다(AC-3104.1). 그 글이 지금 우리 메모일 때만 완료로 둔다: 다르면 엉뚱한 글이 완료로 언다.
        // 이미 완료면(다시 복사, 비교 '같음' 포함) 바꾸지 않고 보내지 않는다. 완료가 바뀌면 저장 뒤 날짜별 건수를 다시 보낸다(claim-learn AC-9312.1)
        const key = m.visitKey
        const visit = current?.visits.find((row) => row.key === key)
        const memo = visit ? currentViews().memos.find((view) => view.visitKey === key) : undefined
        if (!visit || !memo || memo.text !== m.text || !memo.hasMemo || isBlankMemo(memo.text) || memo.unfinished || finishedKeys().has(key)) return
        if (memoRows().rows.find((row) => row.key === key)?.compare === '같음') return
        // 끝낸 글의 지킨 학습(claim-memo-tune AC-9406.2·AC-9407.2): 고친 글이어도 학습 줄이 그대로면 지킴이다. 반대 증거로 지울 후보도 완료로 두기 전에 본다(AC-9416.1)
        const used = keptNow(key, memo.text)
        const drops = counterNow(key, memo.text)
        // 자동 입력이 '완료'로 끝난 사람과 같다(applyInputResults)
        work.done.add(key)
        work.released.delete(key)
        const kept = unsaved.get(key)
        if (kept?.release) unsaved.set(key, { text: kept.text, month: kept.month, ...(kept.hand ? { hand: true as const } : {}) })
        work.saved.set(key, work.saved.get(key) ?? m.text)
        work.months.get(visit.month)?.done.set(key, m.text)
        copiedNow.add(key)
        editedHere.delete(key) // 이 화면이 고친 글로 완료했다
        doneChanged.set(key, visit.month)
        viewsCache = null
        markVisit(visit.month, key)
        saveMonth(visit.month)
        postDayCounts()
        postLearnUsed(used, drops)
      } else if (m.type === 'memoUndone' && typeof m.visitKey === 'string') {
        // [완료 풀기](AC-3104.2): 완료 표시로 된 완료만 고쳐 푼 것처럼 푼다. 비교 '같음'은 풀어도 다시 완료라 그대로다(AC-3104.3)
        const key = m.visitKey
        const visit = current?.visits.find((row) => row.key === key)
        if (!visit || !finishedKeys().has(key)) return
        if (memoRows().rows.find((row) => row.key === key)?.compare === '같음') return
        releaseDone(key, visit.month)
        doneChanged.set(key, visit.month)
        copiedNow.delete(key)
        viewsCache = null // 완료가 풀리면 학습을 다시 쓸 수 있다(claim-learn AC-9302.5)
        markVisit(visit.month, key)
        saveMonth(visit.month)
      } else if (m.type === 'memoApprove' && typeof m.visitKey === 'string') {
        // [이 메모로 바꾸기]·[바꾸지 않기]는 붙임 기록을 지운다(AC-6611.3). 줄을 만들기 전에 지워 그 뒤의 비교(다름)로 고른 것을 친다
        if (m.approved !== 'append') dropRecord(m.visitKey)
        // 메모를 만들지 않은 병원은 줄이 없다
        const row = memoRows().rows.find((item) => item.key === m.visitKey)
        if (m.approved === 'append') {
          // [뒤에 붙이기](AC-6611.1): 비트에 다른 메모가 있는 사람만. 화면에서 본 비트 메모를 묶음 항목의 appends로 보낸다(AC-6611.2). 바꾸기 승인과 [바꾸지 않기]는 푼다
          if (row?.compare === '다름' && row.inBit !== undefined) {
            approved.delete(row.key)
            declined.delete(row.key)
            appended.set(row.key, row.inBit)
            appendSeen = true
          }
        } else if (m.approved !== true) {
          approved.delete(m.visitKey)
          appended.delete(m.visitKey) // [바꾸지 않기]는 붙이기도 푼다
          if (row?.compare === '다름') declined.add(m.visitKey)
        } else {
          declined.delete(m.visitKey)
          appended.delete(m.visitKey) // [이 메모로 바꾸기]는 붙이지 않고 바꾼다
          // 직접 확인 기록이 남은 사람만 승인이 있어야 든다: 보인 비트 메모를 담는다(AC-018.14)
          if (row?.compare === '다름' && row.lastJournal === 'skippedByHand' && row.inBit !== undefined) approved.set(row.key, row.inBit)
        }
        keepPick(m.visitKey)
      } else if (m.type === 'noteCodes' && typeof m.on === 'boolean') {
        extras.set({ on: m.on, codes: m.codes, hide: m.hide }) // 답은 없다. 다음 memoView · 묶음부터 쓴다(specs/dx-input AC-18501.5)
      } else if (m.type === 'noteEdit' && typeof m.visitKey === 'string' && typeof m.code === 'string' && typeof m.text === 'string') {
        saveExtras(m.visitKey, extras.editNote(m.visitKey, m.code, m.text))
      } else if (m.type === 'noteRemake' && typeof m.visitKey === 'string' && typeof m.code === 'string') {
        saveExtras(m.visitKey, extras.remake(m.visitKey, m.code))
      } else if (m.type === 'notePreview' && isLoad(m.ask)) {
        const [row] = readNoteCodes([{ code: m.code, name: m.name, tpl: m.tpl }])
        const shown = row?.tpl ? extras.preview(typeof m.visitKey === 'string' ? m.visitKey : null, { ...row, tpl: row.tpl }) : ({ who: 'none', text: '' } as const)
        deps.post({ type: 'notePreview', ask: m.ask, ...shown })
      } else if (m.type === 'dxPick' && typeof m.visitKey === 'string' && typeof m.code === 'string' && typeof m.on === 'boolean') {
        saveExtras(m.visitKey, extras.pickDx(m.visitKey, m.code, m.on))
      } else if (m.type === 'memoSaveRetry') {
        saveDirtyMonths()
      } else if (m.type === 'storeBlock') {
        storeBlocked = true
      } else if (m.type === 'buildInputBatch' && isLoad(m.run) && isRecord(m.selection) && typeof m.what === 'string') {
        if (typeof m.phone === 'string') await startPhoneInput(m.run, m.phone, m.selection as InputSelection, m.reread === true)
        else startInput(m.run, m.what as InputWhat, m.selection as InputSelection, m.planned === true)
      } else if (m.type === 'inputPlan' && isRecord(m.selection) && typeof m.what === 'string') {
        seenPlan = planOf(m.what as InputWhat, m.selection as InputSelection)
      } else if (m.type === 'phoneRefreshed' && isLoad(m.run) && typeof m.ok === 'boolean') {
        await phoneReread(m.run, m.ok)
      } else if (m.type === 'phoneOpen' && isLoad(m.ask) && isCryptoKey(m.key) && typeof m.link === 'string' && isSealed(m.sealed)) {
        await openPhone(m.ask, m.key, m.link, m.sealed)
      } else if (m.type === 'phoneSeal' && isLoad(m.ask) && isCryptoKey(m.key) && typeof m.link === 'string' && isRecord(m.what)) {
        await sealPhone(m.ask, m.key, m.link, m.what as PhoneSealWhat)
      } else if (m.type === 'phoneStop') {
        stopPhone()
      } else if (m.type === 'inputExcel' && isLoad(m.ask)) {
        await runInputExcel(m.ask)
      } else if (m.type === 'learnDraft' && typeof m.visitKey === 'string') {
        postLearnDraft(m.visitKey)
      } else if (m.type === 'firstLearn') {
        postFirstLearn()
      } else if (m.type === 'drugHole' && typeof m.visitKey === 'string') {
        const procs = Array.isArray(m.procs) ? m.procs.filter((code): code is string => typeof code === 'string') : []
        if (typeof m.drug === 'string' && (m.use === 'include' || m.use === 'exclude')) postDrugHole(m.visitKey, m.drug, m.use, procs)
        else deps.post({ type: 'drugHole', visitKey: m.visitKey, ok: false })
      } else if (m.type === 'learnRules') {
        applyLearnRules(m.learned, m.learnWait, m.autoLearn)
      } else if (m.type === 'shareKey' && isLoad(m.ask) && isMonthText(m.target)) {
        await share.readKey({ ask: m.ask, head: m.head ?? null, target: m.target, id: isId(m.id) ? m.id : null, month: isMonthText(m.month) ? m.month : null })
      } else if (m.type === 'sharePull' && isLoad(m.ask) && isLoad(m.load) && isRange(m.range) && Array.isArray(m.rows)) {
        await share.pull({ ask: m.ask, load: m.load, range: m.range, rows: m.rows, all: m.all === true, hold: typeof m.hold === 'string' ? m.hold : null })
      } else if (m.type === 'sharePushed' && Array.isArray(m.ivs)) {
        share.pushed(m.ivs, Array.isArray(m.dropped) ? m.dropped : [])
      }
    },

    /**
     * 새 bridge-port를 받았다(design.md 6-1). 새 통로의 도우미는 새 프로세스라 묻지 않기가 꺼져 있다(AC-018.22).
     * 옛 통로로 보낸 것의 답은 오지 않는다: useBridge가 닫으면서 보낸 거절도 포트가 먼저 닫혀 닿지 않는다.
     * 입력 묶음은 잊는다(도우미는 끝까지 하고 결과를 작업 저장에 남긴다, AC-003.7·AC-017.9). 저장 답을 못 받은 달은 저장 안 됨으로 남아 다시 보낸다.
     * 묶음 사이에 저장된 작업을 다시 읽던 늘 연결의 넣기는 보낸 묶음이 없다: 그 답(phoneRefreshed)이 오면 앞 묶음까지로 끝낸다(AC-19705.2)
     */
    portChanged(): void {
      noAsk = false
      savesVisits = false
      // 새 도우미임을 다시 듣기 전에는 스스로 저장하지 않는다: 달 전체를 보내 다른 쪽이 고친 글을 덮는다
      if (saveTimer !== null) clearTimeout(saveTimer)
      saveTimer = null
      extras.off()
      viewsCache = null
      const between = inputRun?.phone?.reread
      if (between?.wait) between.lost = true
      else inputRun = null
      phoneApprovals.clear()
      savingCopies.clear()
      savingMonths.clear()
      dropPhoneEdits('E-STORE-FAILED') // 옛 통로로 보낸 저장의 답은 오지 않는다
    },

    /** 지금 불러와 둔 한 달 자료(뒤 TASK의 점검·메모가 쓴다). Worker 밖으로 보내지 않는다 */
    month(): ClaimMonth | null {
      return current
    },

    /** 규칙 결과와 메모(TASK-10·14). 고친 메모를 넘기지 않으면 store.load에서 받아 둔 것을 쓴다(AC-014.4) */
    check(month: ClaimMonth, tables: Tables, settings: RuleSettings, memo: MemoInput = { phrases: null }): CheckView {
      return checkMonth(month, tables, settings, { phrases: memo.phrases, saved: memo.saved ?? work.saved, byHand: memo.byHand ?? work.byHand })
    },

    /** memoViews·dxViews에 넘길 메모 재료: store.load에서 받아 둔 고친 메모를 잇는다(TASK-13이 쓴다) */
    memoInput(phrases: unknown): MemoInput {
      return { phrases, saved: work.saved, byHand: work.byHand }
    },

    /** 고른 기간의 비교·입력 묶음·날짜별 수(AC-016.2~AC-016.4). 받아 둔 자료로 그때 만들므로 다시 불러오기가 성공하면 새 값이다. Worker 밖으로는 환자 줄 화면에만 간다 */
    memoState(tables: Tables, phrases: unknown, options: MemoStateOptions): MemoState {
      const views: MemoViews = current ? memoViews(current, tables, { phrases, saved: work.saved, byHand: work.byHand }) : { memoBlocked: null, memos: [] }
      const { from, to } = options.visible
      const inside = (current?.visits ?? []).filter((visit) => compareYmd(visit.date, from) >= 0 && compareYmd(visit.date, to) <= 0)
      const rows = visitMemos(inside, views.memos, { atLoad: memosAtLoad, latest: bitMemos, journal: work.journal, approved: options.approved, declined: options.declined, appendedFrom: work.appendedFrom })
      return { memoBlocked: views.memoBlocked, rows, plan: inputPlan(rows), days: dayMemoCounts(rows) }
    },
  }
}

export type PrecheckJobs = ReturnType<typeof createPrecheckJobs>
