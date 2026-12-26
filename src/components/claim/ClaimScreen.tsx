'use client'

import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { compareVersions } from '@/lib/bridge/handshake'
import { BridgeError } from '@/lib/bridge/protocol'
import { BIT_OPEN_HELPER, EXTRA_HELPER, MADE_NOTE_HELPER, PHONE_ERP_HELPER } from '@/lib/bridge/versions'
import { errorInfo } from '@/lib/errors'
import type { LearnRule, LearnWait } from '@/lib/precheck/memo'
import { addDx, dropRule, ownRules, putRule, restoreRules, type OwnRule } from '@/lib/precheck/ownDx'
import type { DxPick } from '@/lib/precheck/sam/dxNames'
import { learningChanged, settingsChanged, type SettingsBundle } from '@/lib/precheck/settingsChanged'
import { readDayCounts, type ClaimDayCount } from '@/lib/storage/claimCounts'
import { closeDays, readClosedDays, reopenDays } from '@/lib/storage/claimDayCloses'
import { readHospitalSettings, readInputMode, readRuleSettings, saveInputMode, type SavedInputMode } from '@/lib/storage/claimSettings'
import { readRuleUpdates } from '@/lib/storage/ruleChanges'
import { readSamSettings, saveSamSettings } from '@/lib/storage/samSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { DateRange } from '@/types/dates'
import type { CheckSettings, ClaimView, PrecheckFromScreen } from '@/types/precheck'
import type { SamPair } from '@/types/sam'
import { ClaimError, ExcelError, SetupLink } from './ClaimError'
import { pressClaimLoad, reloadStore, runClaimCheck, runClaimExcel, whileWorking, type CheckedClaim, type ClaimChannel, type ClaimOwner, type ClaimPage, type Look } from './claimLoad'
import { buildDateList, dayLabel, defaultPeriod, listRange, type ClosedDays, type DateRow } from './dateList'
import { DateStep, type CloseState, type DatesState, type LoadingStep } from './DateStep'
import { STEP_LABELS, type ClaimHeadline, type FlowStep } from './flow'
import { AutoBand, hidesDefaultBand } from './memo/AutoBand'
import type { MemoHeadline } from './memo/headline'
import { MemoPanel, type InputStage } from './memo/MemoPanel'
import { StoreBlockedCard } from './memo/StoreBlockedCard'
import { useNoteCodes } from './memo/useNoteCodes'
import { AutoSwitch } from './morning/AutoSwitch'
import { DoneView, OffView, RunCard } from './morning/parts'
import { daysText, leftDays, spanText } from './morning/plan'
import { useMemoCount } from './morning/useMemoCount'
import { useMorning, type LoadBy, type LoadEnd, type MorningMode } from './morning/useMorning'
import { OwnDxAdded } from './OwnDxAdded'
import { OwnDxPanel } from './OwnDxPanel'
import { AlwaysAsk, HostButton, HostCard } from './phone/pc/HostCard'
import { PcPhoneButton, PcPhoneCard } from './phone/pc/PcPhoneCard'
import type { PhoneAlways } from './phone/pc/usePhoneHost'
import { usePhoneRelay, type PhoneRelay, type RelayDeps, type RelayView } from './phone/pc/usePhoneRelay'
import { ResultStep } from './ResultStep'
import type { OwnDxStart, RxNames } from './rows/OwnDxForm'
import { SettingsChangedBanner } from './SettingsChangedBanner'
import { checkedAtText } from './setup/checkedAt'
import type { UseBridge } from './useBridge'
import { useClaimShare } from './share/useClaimShare'
import { useCountsUpload } from './useCountsUpload'
import { useMemoAuto } from './useMemoAuto'
import { useMemoBookUpload } from './useMemoBookUpload'
import { useRuleHide } from './useRuleHide'

// 청구 화면(REQ-013, 목업 화면 2·3): 날짜 고르기 → 자료 불러오기 → 점검 결과. 차례와 번호는 claimLoad.ts, 계산은 Worker, 환자 줄은 rows/가 맡는다.
// 환자 글자는 Worker가 보낸 보기 모양(ClaimView)으로만 이 탭 메모리에 있다. 저장소·주소·제목·로그·오류 카드에 두지 않는다.
// 다른 탭에 다녀와도 결과가 남는다(AC-013.6): 결과가 있으면 떠날 때 달을 버리지 않고 결과·기간·단계를 ClaimChannel에 맡긴다(types/precheck.ts 약속 1). 돌아오면 같은 사람·같은 의원인지 본 뒤에만 그린다.
// 결과 없이 떠나면(불러오는 중 포함) Worker의 달을 버린다. 로그아웃은 전체 페이지 이동이라 메모리와 Worker가 함께 사라진다.
// 메모 칸(REQ-018)은 Flow의 3~5단계로 memo/MemoPanel이 맡는다. 설정 변경 띠와 기관기호 안내는 어느 단계든 화면 맨 위에 둔다(design.md 6-5, AC-018.17). settingsStale이 참이면 [비트에 입력]을 막는다.
// 고친 글·승인·입력 기록은 Worker 메모리에 있어 다녀와도 그대로이고, 입력하는 동안 떠나면 결과가 이 화면에 오지 않으므로 맡긴 결과를 버린다(결과는 도우미 작업 저장에 있어 [자료 불러오기]로 읽는다, AC-018.5·AC-017.9)
// 입력 방식(처방코드별·날짜별)은 병원 설정 줄의 input_mode에 기억한다(clinic-profile REQ-6610): 화면을 열 때 한 번 읽어 메모 칸의 처음 값으로 넘기고, 메모 칸에서 바꾸면 그 칸만 저장한다.
// 병원 문구는 보내지 않아 설정 바뀜 띠와 상관없고, 읽기·저장이 안 돼도 알리지 않는다(고른 방식은 이 화면에서 그대로 쓴다). [뒤에 붙이기]를 보일지는 메모 칸이 연결된 도우미 판(helperVersion)으로 정한다(AC-6611.1)
// claim-learn(REQ-9314·REQ-9315): 일하는 중(불러오기·비트 메모 읽기·입력)을 onWorking으로 위(ClaimEntry)에 알린다 — 그동안 도우미가 사라져도 연결 화면으로 옮기지 않고,
// 이 화면이 그 자리에 E-HELPER-STOPPED 안내를 보인다. 그 안내의 [다시 불러오기]는 reconnect로 다시 붙은 뒤 불러온다(붙지 못하면 안내 그대로).
// 앞 불러오기가 E-STORE-BROKEN으로 멈춘 달은 다음 불러오기가 성공하면 그 불러오기 동안 메모 단계 위에 달마다 띠로 보인다. 입력 결과의 [날짜 목록으로]는 날짜 칸으로 간다(목록을 다시 읽는다)
// claim-memo-tune(REQ-9409, design.md 5-4): 다시 읽은 설정이 학습 쪽(학습·후보·처음 학습 종류)만 다르면 띠 없이 Worker에 learnRules를 보내고 '본 학습'을 그 값으로 둔다.
// 이 PC의 학습 쪽 저장 뒤(MemoPanel onLearning)에도 다시 점검 대신 같은 길이다. 메모 칸에는 점검에 쓴 병원 문구에 본 학습을 얹은 값을 넘긴다
// 처방별 필요 상병(specs/claim-own-dx): 병원 짝(SAM점검 sam_check_settings.pairs)을 화면을 열 때 · 점검할 때마다 읽어 설정에 싣는다(pairs). 못 읽으면 마지막으로 읽은 짝으로 점검한다.
// 날짜 칸 · 결과 칸 위 [처방별 필요 상병]과 경고 줄의 [필요 상병 추가]가 저장하고, 결과가 있으면 [다시 점검]처럼 다시 점검한다
// 저절로 점검(specs/claim-morning): 언제 · 어느 기간인지는 morning/useMorning이 정하고 여기의 load를 부른다. 그 결과는 look이 있고(고칠 환자만 · 전체), 하는 중 · 못 함 카드는 점검 결과 칸에 선다
// 날짜별 건수(REQ-019)는 Worker가 끝날 때마다 보내고 useCountsUpload가 올린다. 날짜 목록은 날짜 칸으로 돌아올 때·날짜 칸에서 창 초점이 올 때·건수를 올린 뒤에 다시 묻는다(AC-013.1): 그래야 오후에 온 환자가 보이고 [입력 안 된 날짜 모두]가 끝난 날을 건너뛴다. 불러오는 중·입력 중에는 묻지 않고, 묻지 못하면 보던 목록을 둔다. 고른 기간은 바꾸지 않는다

const NO_TEMPLATES: SettingsBundle['templates'] = [] // 문자 문구는 TASK-25가 잇는다
const NO_NAMES: RxNames = {}
/** 그 처방들에 상병이 없다는 경고 수 */
const needHits = (view: ClaimView, codes: readonly string[]) =>
  view.visits.reduce((sum, visit) => sum + visit.findings.filter((finding) => finding.dxNeed?.codes.some((code) => codes.includes(code))).length, 0)
const OWN_SAVE_FAILED = '저장하지 못했어요. 잠시 뒤 다시 해 주세요.'
const OWN_FULL = '목록이 가득 차서 더 넣지 못했어요. 쓰지 않는 처방을 지운 뒤 다시 해 주세요.'
/** 견줄 묶음. 설정의 ruleUpdates(고시로 바뀐 규칙 판)도 그대로 실려 견준다(rule-auto AC-7813.2): 판 칸이 없는 옛 사본은 빈 목록으로 본다(settingsChanged) */
const bundle = (settings: CheckSettings): SettingsBundle => ({ ...settings, templates: NO_TEMPLATES })

/** 학습 쪽 칸(settingsChanged.ts의 learningChanged와 같은 셋, 그리고 memoRules.autoLearn) */
const LEARNING_KEYS = ['learned', 'learnWait', 'learnKinds'] as const
const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
/**
 * 점검에 쓴 병원 문구(base)에 from의 학습 쪽 칸만 얹는다(from에 없는 칸은 뺀다). 둘 다 없으면 null.
 * 저절로 학습 켜기·끄기(memoRules.autoLearn, claim-memo-tune AC-9415.3)도 그 칸만 얹는다: memoRules의 다른 칸은 점검에 쓴 값 그대로이고, 칸을 뺀 뒤 memoRules가 비면 memoRules째 뺀다(Worker learnRules와 같다)
 */
function withLearning(base: object | null, from: object | null): object | null {
  if (base === null && from === null) return null
  const source = (from ?? {}) as Record<string, unknown>
  const next: Record<string, unknown> = { ...(base ?? {}) }
  for (const key of LEARNING_KEYS) {
    if (Object.hasOwn(source, key)) next[key] = source[key]
    else delete next[key]
  }
  const rules: Record<string, unknown> = isRecord(next.memoRules) ? { ...next.memoRules } : {}
  if (isRecord(source.memoRules) && Object.hasOwn(source.memoRules, 'autoLearn')) rules.autoLearn = source.memoRules.autoLearn
  else delete rules.autoLearn
  if (Object.keys(rules).length > 0) next.memoRules = rules
  else if (isRecord(next.memoRules)) delete next.memoRules
  return next
}
const listIn = <T,>(phrases: object | null, key: 'learned' | 'learnWait'): T[] => {
  const value = phrases === null ? undefined : (phrases as Record<string, unknown>)[key]
  return Array.isArray(value) ? (value as T[]) : []
}
/** learnRules에 실을 저절로 학습 켜기·끄기(AC-9415.3): 병원 문구에 참거짓 칸이 있을 때만 그 값, 없으면 칸을 싣지 않는다(칸 없음 = 켬) */
const autoLearnIn = (phrases: object | null): { autoLearn?: boolean } => {
  const rules = phrases === null ? undefined : (phrases as Record<string, unknown>).memoRules
  return isRecord(rules) && typeof rules.autoLearn === 'boolean' ? { autoLearn: rules.autoLearn } : {}
}

/**
 * 서버 설정: 규칙 설정 · 병원 설정 · 고시로 바뀐 규칙 판(내 병원이 되돌린 것은 뺌, rule-auto AC-7813.1)을 같은 클라이언트로 함께 읽는다.
 * 셋 가운데 하나라도 못 읽으면 null이다: Worker가 도우미 사본으로 점검한다(AC-013.9). 바뀐 판이 200개·600,000바이트를 넘어도 readRuleUpdates가 던져 null이다
 * (도우미 사본 한 메시지 한도 안, design 6절). 원래 오류는 버린다
 */
async function readServerSettings(): Promise<CheckSettings | null> {
  try {
    const sb = supabaseBrowser()
    const [rules, hospital, ruleUpdates] = await Promise.all([readRuleSettings(sb), readHospitalSettings(sb), readRuleUpdates(sb)])
    return { rules, phrases: hospital?.phrases ?? null, dxLinks: hospital?.dxLinks ?? [], ruleUpdates }
  } catch {
    return null
  }
}

/** 지금 누구인가: 로그인한 사람과 도우미에 등록한 기관기호(도우미는 병원 이름을 주지 않는다). 로그인을 모르거나 단계가 하나라도 안 됐으면 null이다. 기관기호는 등록 파일 값이라 비트가 다른 의원이어도 오므로 단계가 하나라도 안 됐으면 모르는 것이다(AC-005.7). 번호를 못 찾은 등록은 기관기호 칸이 없어 빈 글자로 안다(AC-005.15) */
async function readOwner(call: UseBridge['call']): Promise<ClaimOwner | null> {
  try {
    const [{ data }, check] = await Promise.all([supabaseBrowser().auth.getSession(), call('bit.check', {})])
    const user = data.session?.user.id
    return user && check.registered && check.steps.every((step) => step.ok) ? { user, institution: check.institutionCode ?? '' } : null
  } catch {
    return null
  }
}

const sameOwner = (a: ClaimOwner | null | undefined, b: ClaimOwner | null | undefined) => a != null && b != null && a.user === b.user && a.institution === b.institution

const codeOf = (error: unknown) => (error instanceof BridgeError ? error.code : 'E-BRIDGE-REJECTED')

/** Worker가 만든 엑셀 바이트를 그 PC에 파일로 내려받는다(AC-013.4). 서버로 가지 않는다 */
function saveFile(bytes: ArrayBuffer, name: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

/** learn = 이 불러오기가 처음 만들기를 한다(진행 줄에 익히기 단계, memo-auto AC-10711.1) */
type Run = { kind: 'idle' } | { kind: 'loading'; step: LoadingStep; learn?: true } | { kind: 'failed'; code: string; visible: DateRange }

const HELPER_STOPPED = 'E-HELPER-STOPPED'
/** '2026-10' → '2026년 10월' */
const monthText = (month: string) => `${month.slice(0, 4)}년 ${Number(month.slice(5, 7))}월`
const WARN_BAND = 'rounded-control bg-warning-soft px-4 py-3 text-small text-ink'

/** 청구 안 나눔 오른쪽 날짜 고르기 단추에 줄 것(ui-mockb AC-17207.1) */
export type DatePick = { label: string; open(): void }
/** 폰으로 넣기(specs/phone-memo)의 짝 열쇠 · 서버 · 시계를 만든다. 주지 않으면(체험판 · 시험) 폰 카드가 없다. always · heard는 늘 연결의 이어 주는 쪽만 준다 */
export type PhoneParts = () => Pick<RelayDeps, 'keys' | 'server' | 'makeTicks' | 'readErp' | 'always' | 'heard'>
/** 늘 연결의 이어 주는 쪽(specs/phone-always)에 알리는 것: 이어 주기와 그 모습 · 일하는 중 · 환자 자료를 들고 있음 */
export type PhoneLink = { relay: PhoneRelay; view: RelayView; working: boolean; loaded: boolean }
/** 이 탭의 누름 · 키가 이만큼 안이면 사람이 쓰는 중이다(AC-19107.1) */
const PHONE_BUSY_MS = 2 * 60_000
/** 폰이 부른 불러오기가 화면에 그려지기를 기다려 보는 수(25ms씩) */
const PHONE_DRAW_TRIES = 40
/** 그날(기간 전체)이 불러온 기간 안인가 */
const inLoaded = (visible: DateRange | undefined, day: string, to = day): visible is DateRange => visible !== undefined && day >= visible.from && to <= visible.to
/** 마지막 연락 글("n분 전")을 다시 그리는 간격 */
const PHONE_CLOCK_MS = 30_000

const lookIn = (look: Look | null | undefined) => (look ? { look } : {})

function flowStep(page: ClaimPage, stage: InputStage): FlowStep {
  if (page !== 'memo' || stage === 'pick') return page
  return stage === 'result' ? 'inputResult' : 'input'
}

// 단계 줄(시안 B ui-mockb AC-17207.2, 시안 .steps): 26px 동그라미를 1px 선으로 잇는다. 지금 단계는 action 채움 + 4px 옅은 고리 · 강조 글자,
// 끝난 단계는 초록 옅은 바탕 · 체크 그림, 남은 단계는 field 바탕 · 1px 테두리 고리 · 번호. 동그라미는 인라인 50%(모서리 토큰에 원이 없다)
const STEP_ORDER: readonly FlowStep[] = ['dates', 'result', 'memo', 'input', 'inputResult']
const ROUND = { borderRadius: '50%' } as const
const CIRCLE = {
  done: 'bg-positive-soft text-positive',
  current: 'bg-action text-on-action ring-4 ring-accent-soft',
  todo: 'bg-field ring-1 ring-line-strong',
} as const

/** locked = 폰이 시킨 입력 중(specs/phone-memo): PC 입력 중처럼 단계를 옮기지 못한다 */
function Flow({ current, hasResult, checked, onPage, locked: phoneLocked = false }: { current: FlowStep; hasResult: boolean; /** 메모 확인으로 갈 결과가 있다(저절로 점검의 하는 중 · 못 함은 점검 결과까지만) */ checked: boolean; onPage(next: ClaimPage): void; locked?: boolean }) {
  const locked = phoneLocked || current === 'input'
  const at = STEP_ORDER.indexOf(current)
  const step = (name: FlowStep, no: number, enabled: boolean) => {
    const state = no - 1 < at ? 'done' : no - 1 === at ? 'current' : 'todo'
    return (
      <li className="flex min-w-0 flex-1 items-center gap-3.5 last:flex-none max-md:flex-none">
        <button
          type="button"
          disabled={!enabled}
          aria-current={current === name ? 'step' : undefined}
          className={`inline-flex shrink-0 cursor-pointer items-center gap-2 whitespace-nowrap rounded-control text-body font-medium text-muted transition aria-[current=step]:font-semibold aria-[current=step]:text-accent disabled:cursor-not-allowed ${ds.focusRing} max-md:min-h-11`}
          onClick={() => name !== 'input' && name !== 'inputResult' && onPage(name)}
        >
          <span aria-hidden="true" style={ROUND} className={`grid size-6.5 shrink-0 place-items-center text-small ${CIRCLE[state]}`}>
            {state === 'done' ? <Icon name="check" /> : no}
          </span>
          {STEP_LABELS[name]}
        </button>
        {no < STEP_ORDER.length && <span aria-hidden="true" className="h-px min-w-3 flex-1 bg-line max-md:hidden" />}
      </li>
    )
  }
  return (
    <ol className="flex list-none items-center gap-3.5 max-md:flex-wrap max-md:gap-y-2">
      {step('dates', 1, !locked)}
      {step('result', 2, hasResult && !locked)}
      {step('memo', 3, checked && !locked)}
      {step('input', 4, false)}
      {step('inputResult', 5, false)}
    </ol>
  )
}

/** 건수를 올리지 못했다는 작은 줄(AC-019.4). 건수만의 일이라 오류 카드로 막지 않는다 */
function CountsFailedLine({ lastUploadedAt }: { lastUploadedAt: string | null }) {
  const info = errorInfo('E-COUNTS-FAILED')
  return (
    <p role="status" className={ds.help}>
      {info.what}. {info.fix}
      {lastUploadedAt && ` 마지막으로 올린 시각 ${checkedAtText(new Date(lastUploadedAt))}.`} 오류 번호 E-COUNTS-FAILED
    </p>
  )
}

/** 건수와 완료 표시를 같은 400일(오늘 포함)로 함께 읽는다(claim-day-done AC-2804.4). 클라이언트를 못 만들어도 던지지 않게 약속 안에서 부른다 */
function readCountsAndClosed(today: string) {
  const from = addDays(today, -399)
  return Promise.allSettled([
    Promise.resolve().then(() => readDayCounts(supabaseBrowser(), from, today)),
    Promise.resolve()
      .then(() => readClosedDays(supabaseBrowser(), { from, to: today }))
      // 날짜 → 바꾼 시각: 줄에 '완료로 바꿈 · 시각'을 싣는다(claim-day-done-pc AC-2902.1)
      .then((rows): ClosedDays => new Map(rows.map((row) => [row.visit_date, row.closed_at]))),
  ])
}

export function ClaimScreen({
  channel,
  call,
  stream,
  onProgress,
  helperVersion,
  onWorking,
  onHeadline,
  onDatePick,
  nav,
  reconnect,
  settingsTick = 0,
  phone,
  always,
  share: shareMode,
  morning: morningMode,
  onPhone,
  onPhoneButton,
}: {
  channel: ClaimChannel
  call: UseBridge['call']
  stream: UseBridge['stream']
  onProgress?: UseBridge['onProgress']
  /** 연결된 도우미 판(hello.helperVersion). 메모 칸의 [뒤에 붙이기]가 본다(AC-6611.1). 없으면 모르는 판이다 */
  helperVersion?: string
  /** 일하는 중(불러오기·비트 메모 읽기·입력)인가를 위로 알린다(AC-9315.1). 그동안 ClaimEntry는 연결 화면으로 옮기지 않는다 */
  onWorking?(working: boolean): void
  onHeadline?(headline: ClaimHeadline | null): void
  /** 청구 안 나눔 오른쪽 날짜 고르기 단추(ui-mockb AC-17207.1): 불러온 기간 글과 [날짜 고르기]로 가는 길. 날짜 고르기 · 비트에 입력 중이면 null */
  onDatePick?(pick: DatePick | null): void
  /** 단계 줄을 청구 안 나눔 · 날짜 단추와 한 줄에 놓는다(specs/dx-input AC-18510.3). 없으면 단계 줄만 */
  nav?(steps: ReactNode): ReactNode
  /** 도우미가 멈춘 뒤 다시 붙는다(AC-9315.1). 붙으면 참. 없으면 붙어 있는 것으로 본다 */
  reconnect?(): Promise<boolean>
  /** 청구 탭 메모 설정 파일을 저장할 때마다 오른다(claim-memo-file AC-16203.5). 오르면 불러온 결과를 새 설정으로 다시 점검한다 */
  settingsTick?: number
  /** 폰으로 넣기 부품(design.md 4-4). 있을 때만 날짜 칸 오른쪽에 카드가 있다 */
  phone?: PhoneParts
  /** 늘 연결(specs/phone-always AC-19704.1): 도우미가 알린 상태와 시키기. 켜져 있으면 phone 없이 이 모습만 그리고, 꺼져 있으면 카드에 [늘 연결 켜기]가 붙는다. 없으면 늘 연결을 쓸 수 없다 */
  always?: Pick<Extract<PhoneAlways, { k: 'known' }>, 'host' | 'code' | 'act'>
  /**
   * 같은 병원 컴퓨터끼리 고친 청구메모 · 완료 표시를 맞춘다(specs/claim-share). poll = 보는 동안 20초마다도(청구 탭), once = 불러올 때 · 넣기 앞에만(늘 연결의 이어 주는 쪽).
   * 없으면(체험판 · 관리자 보기) 맞추지 않는다
   */
  share?: 'poll' | 'once'
  /** 저절로 점검(specs/claim-morning). tab = 청구 탭, quiet = 앱 틀이 보이지 않게 그린 것(아무것도 그리지 않는다). 없으면(늘 연결 · 체험판 · 관리자 보기) 하지 않는다 */
  morning?: MorningMode
  /** 이어 주기의 모습이 바뀔 때마다(specs/phone-always design.md 5절). 늘 연결의 이어 주는 쪽만 듣는다 */
  onPhone?(link: PhoneLink): void
  /** 결과 · 메모 칸에서 청구 안 나눔 오른쪽에 둘 작은 단추 "폰". 날짜 칸이거나 카드가 없으면 null */
  onPhoneButton?(button: ReactNode | null): void
}) {
  const [dates, setDates] = useState<DatesState>({ kind: 'loading' })
  const [period, setPeriod] = useState<DateRange>({ from: '', to: '' })
  const [page, setPage] = useState<ClaimPage>('dates')
  /** 지금 불러오기를 저절로 점검이 시켰다 */
  const autoLoad = useRef(false)
  /** Worker가 쥔 자료 · 고친 메모의 주인(모르면 null)과 마지막으로 읽은 기간. 저절로 하던 점검이 비킬 때 남기고, 같은 기간을 다시 읽는지 본다(specs/claim-morning) */
  const ownerNow = useRef<ClaimOwner | null>(null)
  const lastRead = useRef<DateRange | null>(channel.kept()?.result.visible ?? channel.left()?.visible ?? null)
  const [memoStage, setMemoStage] = useState<InputStage>('pick')
  const [memoTitle, setMemoTitle] = useState<MemoHeadline>({ kind: 'plain' })
  /** 달 칸 저장이 막혔다(AC-018.17). 달 칸 store.load가 다음에 성공할 때까지 남는다 */
  const [storeStuck, setStoreStuck] = useState(false)
  /** 저장 파일이 깨져 빈 채로 시작한 달(AC-9315.2). 이 불러오기 동안만 남는다 */
  const [brokenMonths, setBrokenMonths] = useState<string[]>([])
  /** 메모 칸이 비트 메모를 읽는 중(AC-9315.1의 일하는 중) */
  const [bitReading, setBitReading] = useState(false)
  const [focusMemo, setFocusMemo] = useState<string | null>(null)
  /** 처음 학습 [지난 30일 불러오기] 뒤 메모 칸을 열면 처음 학습을 연다(claim-learn AC-9305.4) */
  const [firstNext, setFirstNext] = useState(false)
  const flushDrafts = useRef<(() => void) | null>(null)
  /** 띠의 [자료 불러오기]처럼 메모 칸에서 불렀으면 메모 칸으로 돌아온다(AC-018.16) */
  const afterLoad = useRef<ClaimPage>('result')
  const [run, setRun] = useState<Run>({ kind: 'idle' })
  const [result, setResult] = useState<CheckedClaim | null>(null)
  const resultNow = useRef(result)
  resultNow.current = result
  const quiet = morningMode?.mode === 'quiet'
  /** 저절로 한 점검의 결과를 보는 모양. 사람이 불러온 결과면 null */
  const [look, setLook] = useState<Look | null>(null)
  const lookNow = useRef(look)
  lookNow.current = look
  const [settingsStale, setSettingsStale] = useState(false)
  const [rechecking, setRechecking] = useState(false)
  const [excelBusy, setExcelBusy] = useState(false)
  const [excelError, setExcelError] = useState<string | null>(null)
  /** 맡긴 결과나 비킨 점검이 남긴 것이 있어 누구 것인지 보는 중. 그동안 환자 글자를 그리지도, 저절로 불러오지도 않는다 */
  const [verifying, setVerifying] = useState(() => channel.kept() !== null || channel.left() !== null)
  const onScreen = useRef(true)
  /** 돌아와서 되살린 결과에 쓴 설정. 앱 안에서 돌아오면 창 초점 사건이 없어 그때 한 번 읽어 견준다 */
  const restoredUsed = useRef<CheckSettings | null>(null)
  const { hold, readMark, remember, lastUploadedAt, failed: countsFailed, synced: countsSynced, uploads } = useCountsUpload(channel.worker)
  useMemoBookUpload(channel.worker) // 지난 메모 한 장(specs/memo-book AC-10502.2): Worker가 점검 답 뒤에 보내면 올린다. 화면 글 없음
  // 메모 설정 저절로 맞추기(specs/memo-auto design.md 0 · 11-1): 새 불러오기의 점검 앞 · 뒤 차례와 메모 칸 띠. 띠 단추가 설정을 바꾸면 지금 결과를 다시 점검한다
  const recheckNow = useRef<() => void>(() => {})
  const ruleHide = useRuleHide()
  const noteCodes = useNoteCodes() // 특정내역을 넣을 처방코드(specs/dx-input REQ-18501). 메모 칸이 Worker에 넘긴다

  // 처방별 필요 상병(claim-own-dx AC-15203.2): 읽은 병원 짝. 아직 못 읽었으면 null
  const [ownPairs, setOwnPairs] = useState<SamPair[] | null>(null)
  const [ownFailed, setOwnFailed] = useState(false)
  const ownRef = useRef<SamPair[] | null>(null)
  const takeOwn = useCallback((pairs: SamPair[]) => {
    ownRef.current = pairs
    setOwnPairs(pairs)
    setOwnFailed(false)
  }, [])
  /** 병원 짝을 읽는다. 못 읽으면 null(한 번도 못 읽었으면 칸에 알린다) */
  const readOwn = useCallback(async (): Promise<SamPair[] | null> => {
    try {
      const own = await readSamSettings(supabaseBrowser())
      takeOwn(own.pairs)
      return own.pairs
    } catch {
      if (ownRef.current === null) setOwnFailed(true)
      return null
    }
  }, [takeOwn])
  useEffect(() => {
    void readOwn()
  }, [readOwn])
  /** 점검 · 견주기에 쓰는 서버 설정: 규칙 · 병원 문구 · 규칙 판에 병원 짝을 싣는다. 짝을 못 읽으면 마지막으로 읽은 짝이다 */
  const readSettings = useCallback(async (): Promise<CheckSettings | null> => {
    const [settings, pairs] = await Promise.all([readServerSettings(), readOwn()])
    const use = pairs ?? ownRef.current
    return settings && use ? { ...settings, pairs: use } : settings
  }, [readOwn])
  /** 저장(AC-15203.1): 지금 저장된 짝에 change를 적용한다. kept = 저장된 목록에 넣은 것이 있나(목록이 가득 차 잘렸는지 본다). 저장되면 결과가 있을 때 다시 점검한다 */
  const saveOwn = useCallback(
    async (change: (pairs: readonly SamPair[]) => SamPair[], kept: (rules: readonly OwnRule[]) => boolean = () => true): Promise<string | null> => {
      let saved: SamPair[]
      try {
        saved = (await saveSamSettings(supabaseBrowser(), (now) => ({ ...now, pairs: change(now.pairs) }))).pairs
      } catch {
        return OWN_SAVE_FAILED
      }
      takeOwn(saved)
      if (!kept(ownRules(saved))) return OWN_FULL
      recheckNow.current()
      return null
    },
    [takeOwn],
  )
  const putOwn = (rules: readonly OwnRule[]) =>
    saveOwn(
      (pairs) => rules.reduce<SamPair[]>((now, rule) => putRule(now, rule), [...pairs]),
      (saved) => rules.every(({ code }) => saved.some((rule) => rule.code === code)),
    )
  /** 한 번 눌러 넣은 필요 상병(claim-easy AC-15303.3): 무엇을 넣었나 · 누르기 전 짝 · 누른 때의 점검 번호와 같은 경고 수 */
  const [added, setAdded] = useState<{ codes: readonly string[]; name: string; dx: string; before: readonly SamPair[]; load: number; check: number; had: number } | null>(null)
  const addOwn = async (need: OwnDxStart, dx: DxPick): Promise<string | null> => {
    if (!result) return null
    let before: readonly SamPair[] = []
    const { load, check } = result
    const error = await saveOwn(
      (pairs) => {
        before = pairs
        return addDx(pairs, need.codes, dx.code)
      },
      (saved) => need.codes.every((code) => saved.some((rule) => rule.code === code && rule.dx.includes(dx.code))),
    )
    if (error === null) setAdded({ codes: need.codes, name: need.name || need.codes.join(' · '), dx: `${dx.code} ${dx.name}`.trim(), before, load, check, had: needHits(result.view, need.codes) })
    return error
  }
  const undoOwn = async (): Promise<string | null> => {
    if (!added) return null
    const error = await saveOwn((pairs) => restoreRules(pairs, added.codes, added.before))
    if (error === null) setAdded(null)
    return error
  }
  /** 경고 줄에서 바로 정하기(AC-15204.2): 짝을 읽었을 때만 보인다(처음 값에 지금 규칙을 쓴다) */
  const ownEdit = ownPairs ? { rules: ownRules(ownPairs), onSave: putOwn, onAdd: addOwn, busy: rechecking } : undefined

  const { beforeCheck, afterCheck, resume: resumeAuto, bands: autoBands, revert: revertAuto, answer: answerAuto, close: closeAuto } = useMemoAuto(channel, { onChanged: () => recheckNow.current() })
  /** 날짜 목록을 마지막으로 물은 번호: 먼저 물은 답이 늦게 와도 새 답을 덮지 않게 */
  const datesAsk = useRef(0)
  const datesNow = useRef(dates)
  datesNow.current = dates
  /** 불러오는 중·입력 중(폰이 시킨 입력도): 목록을 새로 그리려고 묻지 않는다(AC-013.1). 값은 폰 카드 상태를 안 뒤 아래에서 정한다 */
  const busy = useRef(false)

  // 컴퓨터끼리 맞추기(specs/claim-share REQ-20604). 불러오기 · 입력 · 비트 메모 읽기 중에는 저절로 맞추지 않는다
  const canShare = useRef<() => DateRange | null>(() => null)
  const share = useClaimShare({ channel, call, stream, on: shareMode !== undefined, watch: shareMode === 'poll' ? () => canShare.current() : undefined })
  canShare.current = () => (result && !busy.current && !bitReading && !channel.inputBusy() ? result.visible : null)

  // 폰으로 넣기(specs/phone-memo design.md 4-4): 잠긴 글만 이어 준다. 폰이 부른 불러오기는 날짜 칸에 머문다
  // 이어 주기는 첫 그림 때 한 번 만들어지므로 그 뒤 바뀌는 값은 모두 ref로 넘긴다
  const touched = useRef(0)
  /** 메모 칸이 비트 메모를 읽는 중(AC-19107.1 바쁨) */
  const bitNow = useRef(bitReading)
  bitNow.current = bitReading
  /** PC [비트에 입력] 앞과 같은 설정 확인(checkFresh, 아래에서 정한다) */
  const freshNow = useRef<() => Promise<boolean>>(async () => true)
  /** 메모 칸이 Worker에 알리는 특정내역 · 상병 설정(MemoPanel.tellCodes와 같은 값): 날짜 칸에 머문 PC도 폰 글 앞에 알린다 */
  const tellPhoneCodes = useRef<() => void>(() => undefined)
  tellPhoneCodes.current = () => {
    if (helperVersion === undefined || compareVersions(helperVersion, EXTRA_HELPER) < 0) return
    const canMake = compareVersions(helperVersion, MADE_NOTE_HELPER) >= 0
    channel.tell({ type: 'noteCodes', on: true, codes: (noteCodes.codes ?? []).map(({ tpl, ...row }) => (tpl && canMake ? { ...row, tpl } : row)), hide: ruleHide.hidden })
  }
  /** 도우미가 폰 ERP 명령을 아는 판인가(specs/phone-erp AC-19406.1). 도우미가 스스로 새 판이 되면 다시 이어질 때 바뀐다 */
  const erpHelper = useRef(false)
  erpHelper.current = helperVersion !== undefined && compareVersions(helperVersion, PHONE_ERP_HELPER) >= 0
  const bitOpens = useRef(false)
  bitOpens.current = helperVersion !== undefined && compareVersions(helperVersion, BIT_OPEN_HELPER) >= 0
  const phoneResult = useRef(result)
  phoneResult.current = result
  const loadNow = useRef<(visible: DateRange, nextPage: ClaimPage, keepChoices: boolean, by: LoadBy) => Promise<LoadEnd>>(async () => 'gone')
  const pageNow = useRef(page)
  pageNow.current = page
  const { relay: phoneRelay, view: phoneView, entering: phoneRunning } = usePhoneRelay(
    phone
      ? () => ({
          ...phone(),
          call,
          channel,
          onProgress,
          reading: () => busy.current || bitNow.current,
          busy: () => busy.current || bitNow.current || Date.now() - touched.current < PHONE_BUSY_MS,
          fresh: () => freshNow.current(),
          prepare: () => tellPhoneCodes.current(),
          erpReady: () => erpHelper.current,
          opensBit: () => bitOpens.current,
          has: (day, to) => inLoaded(phoneResult.current?.visible, day, to),
          load: async (day, to = day) => {
            // 불러온 기간 안이면 그 기간을 다시 읽고 보던 칸으로 돌아온다: PC에서 불러 둔 것을 폰이 하루치로 바꾸지 않는다(AC-19107.1)
            const visible = phoneResult.current?.visible
            const inside = inLoaded(visible, day, to)
            await loadNow.current(inside ? visible : { from: day, to }, inside ? pageNow.current : 'dates', true, 'phone')
            // 결과가 화면에 그려진 뒤에 그날이 들었는지 본다. 이어서 넣을 때 '불러오는 중'이 남아 바쁨으로 보이지도 않는다(AC-19118.5)
            for (let n = 0; n === 0 || (n < PHONE_DRAW_TRIES && busy.current); n++) await new Promise<void>((done) => setTimeout(done, n && 25))
            return inLoaded(phoneResult.current?.visible, day, to)
          },
          refresh: async () => {
            const visible = phoneResult.current?.visible
            if (visible === undefined || !(await reloadStore(channel, stream, visible))) return false
            await share?.sync(visible)
            return true
          },
        })
      : null,
  )
  useEffect(() => {
    if (!phoneRelay) return
    // 폰 카드 안의 누름은 청구 일이 아니다(짝짓기 뒤 2분 동안 폰이 막히지 않게)
    const mark = (event: Event) => {
      if (event.target instanceof Element && event.target.closest('[data-phone-card]')) return
      touched.current = Date.now()
    }
    window.addEventListener('pointerdown', mark, true)
    window.addEventListener('keydown', mark, true)
    return () => {
      window.removeEventListener('pointerdown', mark, true)
      window.removeEventListener('keydown', mark, true)
    }
  }, [phoneRelay])
  const alwaysOn = always?.host.on === true
  const [phoneClock, setPhoneClock] = useState(() => Date.now())
  useEffect(() => {
    if (phoneView.k !== 'on' && !alwaysOn) return
    setPhoneClock(Date.now())
    const timer = window.setInterval(() => setPhoneClock(Date.now()), PHONE_CLOCK_MS)
    return () => window.clearInterval(timer)
  }, [phoneView.k, alwaysOn])
  const [phoneOpen, setPhoneOpen] = useState(false)
  /** [늘 연결 켜기]: 청구 탭의 짝을 모두 끊은 뒤 켠다(specs/phone-always AC-19704.5) */
  const [turningOn, setTurningOn] = useState(false)
  async function turnOn() {
    if (!always || !phoneRelay || turningOn) return
    setTurningOn(true)
    const cut = await phoneRelay.leaveAll()
    if (cut !== null) await always.act('on', undefined, cut)
    setTurningOn(false)
  }
  // 폰이 시킨 입력 중(phoneRunning): PC 청구 화면도 입력 중처럼 막는다(불러오기 · 완료 표시 · 단계 옮기기, 일하는 중)
  busy.current = run.kind === 'loading' || memoStage === 'wait' || memoStage === 'run' || phoneRunning
  // 일하는 중을 위로 알린다(AC-9315.1). 화면이 사라지면 거둔다
  const working = busy.current || bitReading
  useEffect(() => {
    onWorking?.(working)
  }, [onWorking, working])
  useEffect(() => () => onWorking?.(false), [onWorking])
  const loaded = result !== null
  useEffect(() => {
    if (phoneRelay) onPhone?.({ relay: phoneRelay, view: phoneView, working, loaded })
  }, [onPhone, phoneRelay, phoneView, working, loaded])

  /** 읽은 목록. 못 읽었거나(입력 건수 · 완료 표시만 못 읽은 것도) 그새 다시 물었으면 null */
  const loadDates = useCallback(async (): Promise<DateRow[] | null> => {
    const ask = ++datesAsk.current
    const today = todayInKorea()
    let counts: ClaimDayCount[] = []
    let closed: ClosedDays = new Map()
    let readFailed = false
    const mark = readMark()
    // 건수와 완료 표시(claim-day-done)를 같은 400일로 함께 읽는다. 완료 표시만 못 읽으면 읽은 건수는 쓰고 완료 표시는 없음으로 본다(AC-2804.4)
    const [countsRead, closedRead] = await readCountsAndClosed(today)
    if (countsRead.status === 'fulfilled') {
      counts = countsRead.value
      remember(counts, mark)
    } else readFailed = true
    if (closedRead.status === 'fulfilled') closed = closedRead.value
    else readFailed = true
    try {
      const { days } = await call('claim.dates', listRange(today, counts, closed))
      if (ask !== datesAsk.current) return null
      const rows = buildDateList(days, counts, closed)
      setDates({ kind: 'ready', rows, countsFailed: readFailed })
      setPeriod((now) => (now.from || now.to ? now : defaultPeriod(rows, today)))
      return readFailed ? null : rows
    } catch (error) {
      if (ask === datesAsk.current) setDates({ kind: 'failed', code: codeOf(error) })
      return null
    }
  }, [call, readMark, remember])

  /** 보이는 날짜 목록을 새로 묻는다(AC-013.1). 고른 기간은 건드리지 않는다. 묻지 못하면 보던 목록을 둔다. 답을 기다리는 사이에 불러오기·입력이 시작됐으면 새로 그리지 않는다 */
  const refreshDates = useCallback(async (): Promise<DateRow[] | null> => {
    if (busy.current || datesNow.current.kind !== 'ready') return null
    const ask = ++datesAsk.current
    const today = todayInKorea()
    const mark = readMark()
    try {
      const [countsRead, closedRead] = await readCountsAndClosed(today)
      if (countsRead.status === 'rejected') throw countsRead.reason
      const counts = countsRead.value
      remember(counts, mark)
      if (closedRead.status === 'rejected') throw closedRead.reason // 완료 표시를 못 읽으면 보던 목록을 둔다
      const closed = closedRead.value
      if (ask !== datesAsk.current || busy.current || !onScreen.current) return null // 읽는 사이에 불러오기가 시작됐으면 더 묻지 않는다
      const { days } = await call('claim.dates', listRange(today, counts, closed))
      if (ask !== datesAsk.current || busy.current || !onScreen.current) return null
      const rows = buildDateList(days, counts, closed)
      setDates({ kind: 'ready', rows, countsFailed: false })
      return rows
    } catch {
      return null // 보던 목록을 그대로 둔다
    }
  }, [call, readMark, remember])

  useEffect(() => {
    void loadDates()
  }, [loadDates])

  // 입력 방식 기억(AC-6610.1·AC-6610.2): 화면을 열 때 내 병원 줄의 input_mode를 한 번 읽는다. 줄이 없거나 읽지 못하면 날짜별(null)이고 저장할 곳도 없다
  const [savedMode, setSavedMode] = useState<SavedInputMode | null>(null)
  const modeHospital = useRef<string | null>(null)
  const modeChosen = useRef(false)
  useEffect(() => {
    let alive = true
    void Promise.resolve()
      .then(() => readInputMode(supabaseBrowser()))
      .then(
        (read) => {
          if (!alive || read === null) return
          modeHospital.current = read.hospitalId
          if (!modeChosen.current) setSavedMode(read.mode) // 읽는 사이에 사람이 먼저 골랐으면 그 방식이 이긴다
        },
        () => undefined,
      )
    return () => {
      alive = false
    }
  }, [])
  /** 메모 칸에서 입력 방식을 바꿨다: 이 화면에서 기억하고(메모 칸을 다시 열 때 처음 값) 그 칸만 저장한다. 실패해도 알리지 않는다 */
  const onModeChange = useCallback((mode: SavedInputMode) => {
    modeChosen.current = true
    setSavedMode(mode)
    const hospitalId = modeHospital.current
    if (hospitalId === null) return
    void Promise.resolve()
      .then(() => saveInputMode(supabaseBrowser(), hospitalId, mode))
      .catch(() => undefined)
  }, [])

  // 고른 기간의 날짜를 완료로 저장·되돌리기(claim-day-done-pc). 성공하면 목록을 다시 읽어 줄이 묶음을 옮긴다
  const [close, setClose] = useState<Omit<CloseState, 'blocked'>>({ saving: false, reopening: new Set(), justSaved: [], failed: false })
  const periodNow = useRef(period)
  periodNow.current = period
  const closeDates = async (dates: string[]) => {
    if (dates.length === 0 || busy.current) return
    const asked = periodNow.current // 저장하는 사이에 기간을 바꾸면 끝난 뒤 옛 기간의 알림을 띄우지 않는다
    setClose((now) => ({ ...now, saving: true, failed: false }))
    try {
      await closeDays(supabaseBrowser(), dates)
    } catch {
      setClose((now) => ({ ...now, saving: false, failed: true })) // 목록·기간은 그대로(AC-2901.5)
      return
    }
    await refreshDates()
    setClose((now) => ({ ...now, saving: false, justSaved: periodNow.current === asked ? dates : now.justSaved }))
  }
  const reopenDates = async (dates: string[]) => {
    if (dates.length === 0 || busy.current) return
    setClose((now) => ({ ...now, reopening: new Set([...now.reopening, ...dates]), failed: false }))
    const done = (now: Omit<CloseState, 'blocked'>) => new Set([...now.reopening].filter((date) => !dates.includes(date)))
    try {
      await reopenDays(supabaseBrowser(), dates)
    } catch {
      setClose((now) => ({ ...now, reopening: done(now), failed: true }))
      return
    }
    await refreshDates()
    setClose((now) => ({ ...now, reopening: done(now), justSaved: now.justSaved.filter((date) => !dates.includes(date)) }))
  }

  // 건수를 올렸으면 날짜 목록을 다시 묻는다
  const seenUploads = useRef(uploads)
  useEffect(() => {
    if (uploads === seenUploads.current) return
    seenUploads.current = uploads
    void refreshDates()
  }, [uploads, refreshDates])

  // 맡긴 결과가 없으면 떠날 때 Worker의 달을 버린다: 불러오는 중이면 멈춘다. 다시 와도 [자료 불러오기]로 새로 받는다(번호는 Worker 하나에 하나라 되풀이되지 않는다, AC-013.12)
  useEffect(() => {
    onScreen.current = true
    return () => {
      onScreen.current = false
      channel.cancelPress() // claim.dates 답을 기다리는 불러오기는 시작하지 않는다(AC-013.2): 맡긴 결과가 남는다
      // 입력하는 동안 떠나면 끝 답이 이 화면에 오지 않는다(통로를 닫는다). 도우미는 끝까지 하고 작업 저장에 남기므로 맡긴 결과를 버리고 다시 읽게 한다(AC-018.5)
      if (channel.inputBusy()) channel.keep(null)
      if (channel.kept() || channel.left()) return // 비킨 점검이 남긴 것을 아직 쓰지 않았다: 다음 화면이 주인을 보고 쓴다
      // 저절로 하던 점검은 사람이 멈춘 것이 아니다: 저장하지 못한 고친 메모를 주인과 함께 남긴다(specs/claim-morning AC-20701.4)
      const owner = autoLoad.current && resultNow.current === null ? ownerNow.current : null
      if (owner === null || lastRead.current === null) return channel.drop()
      channel.drop({ keepEdits: true, keepChoices: true })
      channel.keepLeft({ owner, visible: lastRead.current })
    }
  }, [channel])

  /**
   * 점검(AC-013.14). 설정은 그때 읽는다: 못 읽으면 null로 물어 Worker가 사본을 쓴다(AC-013.9). 실패하면 옛 결과를 보이지 않는다(AC-013.5). 떠나 있는 동안 답이 와도 맡긴 결과에 반영한다.
   * fresh = 새 불러오기의 첫 점검(memo-auto AC-10711.1): 메모 설정 넣기 · 처음 만들기를 끝낸 뒤에 설정을 읽어(새 병원 문구로 점검) 성공하면 다듬기를 잇는다. [다시 점검]은 부르지 않는다
   */
  const runCheck = useCallback(
    async (load: number, visible: DateRange, owner: ClaimOwner | null, fresh = false): Promise<LoadEnd> => {
      const press = channel.lastPress()
      if (fresh) {
        await beforeCheck(load, () => setRun((now) => (now.kind === 'loading' ? { kind: 'loading', step: 'learn', learn: true } : now)))
        setRun((now) => (now.kind === 'loading' && now.learn ? { kind: 'loading', step: 'check', learn: true } : now))
      }
      const settings = await readSettings()
      if (!onScreen.current) return 'gone' // 떠난 뒤에는 새 번호를 받지 않는다. 맡긴 결과와 띠가 그대로라 돌아와 다시 누르면 된다
      const checked = await runClaimCheck(channel, load, visible, settings)
      // [자료 불러오기]가 claim.dates 답을 기다리는 동안에는 번호(load)가 그대로라 옛 점검 답이 replaced가 되지 않는다. 쓰면 [멈추기]가 사라지고 옛 결과로 건너뛴다(AC-013.2·AC-013.5).
      // 떠난 뒤에 온 답은 맡긴 결과에 반영한다(cancelPress도 누른 번호를 바꾼다)
      if (onScreen.current && channel.lastPress() !== press) return 'gone'
      if (checked.status === 'replaced') return 'gone'
      if (checked.status === 'failed') {
        channel.keep(null)
        if (!onScreen.current) channel.drop()
        setResult(null)
        setSettingsStale(false)
        setPage(fresh && autoLoad.current ? 'result' : 'dates') // 저절로 한 점검은 그 자리에 못 한 화면이다
        setRun({ kind: 'failed', code: checked.code, visible })
        return 'failed'
      }
      const next: CheckedClaim = { load, check: checked.check, visible, view: checked.view, at: new Date(), used: checked.usedCopy ?? settings, usedCopy: checked.usedCopy !== null, owner }
      if (owner) channel.keep({ result: next, period: channel.kept()?.period ?? visible, page: channel.kept()?.page === 'memo' ? 'memo' : 'result', stale: false, storeStuck: channel.kept()?.storeStuck, ...lookIn(channel.kept()?.look ?? lookNow.current) })
      setResult(next)
      setSettingsStale(false)
      setExcelError(null)
      setRun({ kind: 'idle' })
      if (fresh) void afterCheck(load)
      // [다시 점검]은 메모 칸에 머문다. 갈 단계는 지금 읽어 둔다: setPage의 함수는 다음 그리기 때 불려 그때는 afterLoad가 이미 'result'다(메모 칸에서 부른 불러오기가 메모 칸으로 돌아오게, AC-018.16·AC-9305.4)
      const nextPage = afterLoad.current
      afterLoad.current = 'result'
      setPage((now) => (now === 'memo' ? 'memo' : nextPage))
      return 'done'
    },
    [channel, beforeCheck, afterCheck, readSettings],
  )

  /** [자료 불러오기]·[다시 불러오기](AC-013.2). 모두 끝나고 답을 확인한 뒤에만 점검한다. by = 누가 시켰나(specs/claim-morning): 사람이면 지금 결과 화면이고, 저절로면 고칠 환자 화면이다. 폰이 같은 기간을 다시 읽으면 보던 모양 그대로다 */
  loadNow.current = load
  async function load(visible: DateRange, nextPage: ClaimPage = 'result', keepChoices = false, by: LoadBy = 'hand'): Promise<LoadEnd> {
    // 폰이 시킨 입력 중에는 불러오지 않는다: Worker의 달을 버리면 넣던 줄이 사라진다(PC 입력 중과 같다)
    if (phoneRelay?.entering()) return 'gone'
    const auto = by === 'morning'
    if (!auto) morning.leave(by)
    autoLoad.current = auto
    const same = by === 'phone' && result?.visible.from === visible.from && result.visible.to === visible.to
    lookNow.current = auto ? 'fix' : same ? look : null
    setLook(lookNow.current)
    flushDrafts.current?.()
    afterLoad.current = nextPage
    setResult(null)
    setSettingsStale(false)
    setExcelError(null)
    setBrokenMonths([])
    setPage(auto ? 'result' : 'dates')
    if (auto) setPeriod(visible)
    setRun({ kind: 'loading', step: 'month' })
    const loaded = await pressClaimLoad(channel, stream, call, visible, (step) => setRun({ kind: 'loading', step }), {
      keepEdits: true,
      keepChoices,
      hold: (load, visits) => {
        lastRead.current = visible // 여기서 Worker가 새로 시작했다
        hold(load, visits)
      },
    })
    if (loaded.status === 'replaced') return 'gone'
    if (loaded.status === 'failed') {
      // 불러오는 중에 도우미가 사라지면 그 자리 멈춤 안내다(AC-9315.1)
      setRun({ kind: 'failed', code: whileWorking(loaded.code), visible })
      return 'failed'
    }
    setStoreStuck(loaded.stuckMonth === true)
    setBrokenMonths(loaded.brokenMonths ?? [])
    if (share && !loaded.stuckMonth) {
      const press = channel.lastPress()
      await share.sync(visible)
      if (channel.lastPress() !== press) return 'gone' // 그새 [멈추기] · 다시 불러오기를 눌렀다
    }
    setRun({ kind: 'loading', step: 'check' })
    ownerNow.current = await readOwner(call)
    return runCheck(loaded.load, visible, ownerNow.current, true)
  }

  const showAuto = !quiet && page === 'result' && result === null
  const morning = useMorning({
    mode: morningMode,
    dates,
    resting: run.kind === 'idle',
    result,
    ours: look !== null,
    verifying,
    offShown: showAuto && run.kind !== 'loading' && dates.kind !== 'loading',
    hide: ruleHide,
    busy: () => busy.current || bitReading || channel.inputBusy(),
    loadDates: async () => {
      // 앞에서 도우미가 멈췄으면 다시 붙은 뒤에 읽는다
      if (run.kind === 'failed' && run.code === HELPER_STOPPED && reconnect && !(await reconnect())) return null
      setRun({ kind: 'idle' })
      setDates({ kind: 'loading' })
      return loadDates()
    },
    refreshDates,
    linked: async () => {
      if (reconnect && !(await reconnect())) return false
      const check = await call('bit.check', {})
      return check.registered && check.steps.every((step) => step.ok)
    },
    // 고른 것과 앞 입력 결과는 같은 기간을 다시 읽을 때만 남긴다: 새 기간의 메모 확인이 앞 결과로 열리지 않게
    load: (visible) => load(visible, 'result', lastRead.current?.from === visible.from && lastRead.current.to === visible.to, 'morning'),
    toResult: () => setPage('result'),
  })

  /** 멈춤 안내·메모 칸의 [다시 불러오기](AC-9315.1): 도우미가 멈췄으면 다시 붙은 뒤 불러온다. 붙지 못하면 멈춤 안내를 그대로 둔다(받은 결과도 그대로) */
  async function reload(visible: DateRange) {
    if (reconnect) {
      setRun({ kind: 'loading', step: 'month' })
      if (!(await reconnect())) {
        setRun({ kind: 'failed', code: HELPER_STOPPED, visible })
        return
      }
    }
    await load(visible)
  }

  /** [다시 점검](AC-013.6): 달은 그대로 두고 새 설정으로만 다시 점검한다 */
  const recheck = useCallback(
    async (target: CheckedClaim) => {
      flushDrafts.current?.() // 고친 글을 먼저 Worker에 보낸다: 고친 메모는 그대로 남는다(AC-014.11)
      setRechecking(true)
      await runCheck(target.load, target.visible, target.owner)
      setRechecking(false)
    },
    [runCheck],
  )
  recheckNow.current = () => {
    if (resultNow.current) void recheck(resultNow.current)
  }
  // 메모 설정 파일 저장 뒤(claim-memo-file AC-16203.5): 결과가 있으면 다시 점검한다. 처음 그릴 때(0)는 하지 않는다
  useEffect(() => {
    if (settingsTick > 0) recheckNow.current()
  }, [settingsTick])

  /** [엑셀 내려받기](AC-013.4) */
  async function downloadExcel() {
    if (!result || excelBusy) return
    setExcelBusy(true)
    setExcelError(null)
    const answer = await runClaimExcel(channel, result.check)
    setExcelBusy(false)
    if (answer.ok) saveFile(answer.bytes, answer.fileName)
    else setExcelError(answer.code)
  }

  // 돌아왔을 때: 같은 사람·같은 의원이 아니면(모를 때도) 맡긴 결과를 보이지 않고 Worker의 달도 버린다. 달은 다시 읽지 않는다
  useEffect(() => {
    if (!channel.kept() && !channel.left()) {
      setVerifying(false)
      return
    }
    let alive = true
    void readOwner(call).then((now) => {
      if (!alive) return
      const kept = channel.kept() // 확인하는 사이 떠나기 전의 [다시 점검] 답이 왔을 수 있다
      setVerifying(false)
      const owner = kept ? kept.result.owner : channel.left()?.owner
      if (!kept && !owner) return
      if (!sameOwner(now, owner)) {
        channel.drop()
        return
      }
      ownerNow.current = now
      if (!kept || quiet) return // 숨은 화면은 주인만 본다. 맡긴 결과는 그대로 둔다(할 날이 없으면 남는다)
      restoredUsed.current = kept.result.used
      setResult(kept.result)
      setPeriod(kept.period)
      setPage(kept.page)
      setSettingsStale(kept.stale)
      setStoreStuck(kept.storeStuck === true)
      setBrokenMonths(kept.brokenMonths ?? [])
      setLook(kept.look ?? null)
      if (kept.look) void resumeAuto(kept.result.load)
      // 떠나기 전의 [다시 점검] 답을 아직 못 받았으면 이 화면에서 다시 물어 마지막 답을 받는다(엑셀은 마지막 번호로만 된다)
      if (channel.lastCheck() !== kept.result.check) {
        channel.nextCheck() // 옛 답을 지금 버린다. 옛 답이 실패여도 달을 버리지 않게
        void recheck(kept.result)
      }
    })
    return () => {
      alive = false
    }
  }, [channel, call, recheck, quiet, resumeAuto])

  // 결과가 있는 동안 기간·단계·띠를 맡겨 둔다(AC-013.6). 누구 것인지 모르는 결과는 남기지 않는다
  useEffect(() => {
    if (result?.owner) channel.keep({ result, period, page, stale: settingsStale, storeStuck, ...(brokenMonths.length > 0 ? { brokenMonths } : {}), ...lookIn(look) })
  }, [channel, result, period, page, settingsStale, storeStuck, brokenMonths, look])

  const used = result?.used ?? null
  // 본 학습(claim-memo-tune design.md 5-4): Worker가 지금 쓰는 학습 쪽을 얹은 병원 문구. 점검이 바뀌면(used) 그 점검의 문구로 돌아간다
  const [learning, setLearning] = useState<{ used: CheckSettings; phrases: object | null } | null>(null)
  const knownPhrases = used && learning?.used === used ? learning.phrases : (used?.phrases ?? null)
  const knownRef = useRef(knownPhrases)
  knownRef.current = knownPhrases
  /** 학습 쪽이 본 학습과 다르면 Worker에 learnRules(학습·후보 목록, 저절로 학습 칸이 있으면 그 값)를 보내고 본 학습으로 둔다. 같으면 보내지 않는다(AC-9409.1·AC-9409.3·AC-9415.3) */
  const takeLearning = useCallback(
    (phrases: object | null) => {
      if (!used) return
      const next = withLearning(used.phrases, phrases)
      if (!learningChanged(bundle({ ...used, phrases: knownRef.current }), bundle({ ...used, phrases: next }))) return
      channel.worker.postMessage({ type: 'learnRules', learned: listIn<LearnRule>(next, 'learned'), learnWait: listIn<LearnWait>(next, 'learnWait'), ...autoLearnIn(next) } satisfies PrecheckFromScreen, [])
      knownRef.current = next
      setLearning({ used, phrases: next })
    },
    [used, channel],
  )
  /** 다시 읽은 설정: 학습 쪽 말고 다르면 띠, 학습 쪽만 다르면 띠 없이 learnRules. 다르면 true */
  const seeFresh = useCallback(
    (fresh: CheckSettings): boolean => {
      if (!used) return false
      const changed = settingsChanged(bundle(used), bundle(fresh))
      setSettingsStale(changed)
      if (!changed) takeLearning(fresh.phrases)
      return changed
    },
    [used, takeLearning],
  )
  /** 메모 칸의 학습 쪽 저장(AC-9409.3): 저장한 병원 문구를 받으면 그 학습 쪽, 모르면(끝냄 기록) 병원 문구를 다시 읽어 넘긴다. 읽지 못하면 그대로 둔다 */
  const onLearning = useCallback(
    (phrases: object | null) => {
      if (phrases) {
        takeLearning(phrases)
        return
      }
      void readHospitalSettings(supabaseBrowser())
        .then((hospital) => takeLearning(hospital?.phrases ?? null))
        .catch(() => {})
    },
    [takeLearning],
  )

  // 창 초점이 돌아오면, 그리고 탭을 옮겼다 돌아오면 한 번, 서버 설정을 다시 읽어 점검에 쓴 설정과 견준다(AC-013.6, design.md 6-5). 읽지 못하면 그대로 둔다
  useEffect(() => {
    if (!used) return
    let alive = true
    const compare = () => {
      void readSettings().then((fresh) => {
        if (alive && fresh) seeFresh(fresh)
      })
    }
    if (used === restoredUsed.current) compare()
    window.addEventListener('focus', compare)
    return () => {
      alive = false
      window.removeEventListener('focus', compare)
    }
  }, [used, seeFresh, readSettings])

  /** [비트에 입력] 직전(design.md 6-5): 서버 설정을 다시 읽어 다르면 띠를 띄운다(학습 쪽만 다르면 learnRules 뒤 그대로 간다). 읽지 못하면 띠는 그대로 둔다 */
  const staleRef = useRef(settingsStale)
  staleRef.current = settingsStale
  const checkFresh = useCallback(async () => {
    const fresh = await readSettings()
    if (!used) return true
    if (!fresh) return !staleRef.current
    return !seeFresh(fresh)
  }, [used, seeFresh, readSettings])
  freshNow.current = checkFresh
  const onStoreStuck = useCallback(() => setStoreStuck(true), [])

  const showResult = page === 'result' && result !== null
  const showMemo = page === 'memo' && result !== null
  const view = result?.view
  const hasFindings = (view?.groups.length ?? 0) > 0
  /** 저절로 하는 점검의 하는 중 · 못 함 카드가 점검 결과 칸에 서 있다 */
  const autoShown = showAuto && morning.auto !== null
  const autoRunning = run.kind === 'loading' || dates.kind === 'loading'
  const showFix = showResult && look === 'fix'
  const onDates = !showResult && !showMemo && !autoShown
  const current = flowStep(showMemo ? 'memo' : showResult || autoShown ? 'result' : 'dates', memoStage)
  const today = todayInKorea()
  const morningDays = autoShown ? (morning.auto?.period ? daysText(morning.auto.period, today) : '어제') : showFix ? daysText(result.visible, today) : null
  const morningState = !autoShown ? 'done' : autoRunning ? 'run' : 'off'
  const memoCount = useMemoCount(channel, !quiet && showFix ? result : null, () => tellPhoneCodes.current(), noteCodes.codes)
  const ruleTitles = useMemo(() => new Map(view?.groups.map((group) => [group.ruleId, group.title])), [view])
  // 폰이 시킨 입력 중에는 제목이 넣은 수다(AC-19109.5)
  const phoneRun = phoneView.k === 'on' ? phoneView.run : null
  const phoneDone = phoneRun?.done ?? null
  const phoneTotal = phoneRun?.total ?? null
  useEffect(() => {
    if (verifying) return void onHeadline?.(null)
    if (phoneDone !== null && phoneTotal !== null) return void onHeadline?.({ kind: 'phone', done: phoneDone, total: phoneTotal })
    if (morningDays !== null) return void onHeadline?.({ kind: 'morning', state: morningState, days: morningDays })
    onHeadline?.(current === 'memo' ? memoTitle : { kind: current })
  }, [onHeadline, verifying, current, memoTitle, phoneDone, phoneTotal, morningDays, morningState])
  useEffect(() => () => onHeadline?.(null), [onHeadline])
  // 날짜 고르기 단추는 단계 줄의 [날짜 고르기]와 같은 길이다(입력 중에는 단계 줄처럼 막는다)
  const pickLabel = !verifying && view && !onDates && current !== 'input' ? spanText(view.period) : null
  useEffect(() => {
    onDatePick?.(pickLabel === null ? null : { label: pickLabel, open: () => setPage('dates') })
  }, [onDatePick, pickLabel])
  useEffect(() => () => onDatePick?.(null), [onDatePick])
  // 결과 · 메모 칸의 작은 단추 "폰"(design.md 4-4 · 시안과 다른 점 1). 날짜 칸으로 돌아오면 떠 있는 카드를 닫는다
  const phoneButton = !verifying && !onDates && (alwaysOn || phoneView.k !== 'none')
  const hostShown = alwaysOn ? always.host : null
  useEffect(() => {
    const onOpen = () => setPhoneOpen(true)
    onPhoneButton?.(!phoneButton ? null : hostShown ? <HostButton host={hostShown} onOpen={onOpen} /> : <PcPhoneButton view={phoneView} onOpen={onOpen} />)
  }, [onPhoneButton, phoneButton, phoneView, hostShown])
  useEffect(() => () => onPhoneButton?.(null), [onPhoneButton])
  useEffect(() => {
    if (onDates) setPhoneOpen(false)
  }, [onDates])
  useEffect(() => {
    if (!phoneOpen) return
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setPhoneOpen(false)
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [phoneOpen])

  // 날짜 칸으로 돌아오면 다시 묻는다. 화면을 열 때는 loadDates가 묻는다
  const wasOnDates = useRef(onDates)
  useEffect(() => {
    const came = onDates && !wasOnDates.current
    wasOnDates.current = onDates
    if (came) void refreshDates()
  }, [onDates, refreshDates])

  // 날짜 칸에서 창 초점이 돌아오면 다시 묻는다: 열어 둔 화면에서 오후에 온 환자가 보이게
  useEffect(() => {
    if (!onDates) return
    const onFocus = () => void refreshDates()
    window.addEventListener('focus', onFocus)
    return () => window.removeEventListener('focus', onFocus)
  }, [onDates, refreshDates])

  if (quiet) return null
  if (verifying)
    return (
      <>
        {nav?.(null)}
        <p className="text-small text-muted">지난 점검 결과를 확인하는 중이에요…</p>
      </>
    )

  const ownPanel = <OwnDxPanel pairs={ownPairs} failed={ownFailed} rxNames={view?.rxNames ?? NO_NAMES} rechecks={showResult} onPut={putOwn} onDrop={(code) => saveOwn((pairs) => dropRule(pairs, code))} onRetry={() => void readOwn()} />

  const steps = <Flow current={current} hasResult={result !== null || morning.auto !== null} checked={result !== null} onPage={setPage} locked={phoneRunning} />
  const phoneCard = alwaysOn ? (
    <div data-phone-card>
      <HostCard host={always.host} now={phoneClock} code={always.code} onDo={(what, link) => void always.act(what, link)} />
    </div>
  ) : phoneRelay && phoneView.k !== 'none' && (
    <div data-phone-card>
      <PcPhoneCard
        view={phoneView}
        now={phoneClock}
        onConnect={() => void phoneRelay.connect()}
        onCancel={() => void phoneRelay.cancel()}
        onDisconnect={(link) => void phoneRelay.disconnect(link)}
        onStop={() => phoneRelay.stop()}
      >
        {always && <AlwaysAsk disabled={turningOn || phoneRunning || (phoneView.k === 'on' && (phoneView.run !== null || phoneView.erp !== undefined))} code={always.code ?? always.host.code} onOn={() => void turnOn()} />}
      </PcPhoneCard>
    </div>
  )

  const autoSwitch = morning.on !== null && <AutoSwitch on={morning.on} onToggle={morning.toggle} />
  const openMemo = (key: string | null) => {
    setFocusMemo(key)
    setPage('memo')
  }
  const nextButton = (
    <button type="button" data-sheen="" className={ds.button.primary} onClick={() => openMemo(null)}>
      다음: 메모 확인
    </button>
  )
  const stopLoad = () => {
    // 폰이 부른 다시 읽기를 멈춰도 PC에서 고른 [바꾸지 않기]가 남는다(phone-memo AC-19107.1)
    channel.drop({ keepEdits: true, keepChoices: true })
    setRun({ kind: 'idle' })
    if (morning.auto) morning.stop()
    setPage('dates')
  }

  return (
    <div className="flex flex-col gap-4 max-md:gap-3">
      {/* 나눔 단추 · 단계 줄 · 날짜 한 줄. 아래 카드와는 10px(AC-18510.3) */}
      <div className="-mb-1.5">{nav ? nav(steps) : steps}</div>

      {result && settingsStale && <SettingsChangedBanner onRecheck={() => void recheck(result)} busy={rechecking} />}
      {storeStuck && <StoreBlockedCard />}
      {/* 저장 파일 깨짐(AC-9315.2): 그 불러오기의 메모 단계 위에 달마다 한 줄 */}
      {showMemo &&
        brokenMonths.map((month) => (
          <p key={month} role="status" className={WARN_BAND}>
            이 PC에 저장된 {monthText(month)} 고친 메모·완료 표시를 읽지 못해 빈 채로 시작했어요. 이 달 메모는 다시 확인해 주세요.
          </p>
        ))}
      {countsFailed && <CountsFailedLine lastUploadedAt={lastUploadedAt} />}
      {!countsFailed && countsSynced && showMemo && memoStage === 'result' && channel.keptMemo()?.result?.status === 'finished' && (
        <p className={`${ds.help} md:text-right`}>날짜별 입력 현황이 서버에 건수로 올라갔어요. 집이나 휴대폰에서 볼 수 있어요.</p>
      )}

      {run.kind === 'failed' && !autoShown && (
        <div className="flex flex-col items-start gap-2">
          <ClaimError code={run.code} />
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" className={ds.button.primarySmall} onClick={() => void (run.code === HELPER_STOPPED ? reload(run.visible) : load(run.visible))}>
              다시 불러오기
            </button>
            <SetupLink code={run.code} />
          </div>
        </div>
      )}

      {autoShown &&
        (autoRunning ? (
          <RunCard period={morning.auto?.period ?? null} step={run.kind === 'loading' ? run.step : 'month'} onStop={stopLoad} foot={autoSwitch} />
        ) : (
          <OffView
            code={run.kind === 'failed' ? run.code : dates.kind === 'failed' ? dates.code : dates.kind === 'ready' && dates.countsFailed ? 'E-COUNTS-FAILED' : HELPER_STOPPED}
            triedAt={checkedAtText(morning.failedAt ?? new Date()).slice(-5)}
            retries={morning.retries}
            days={dates.kind === 'ready' && !dates.countsFailed ? leftDays(dates.rows, today) : null}
            onAgain={morning.again}
            onDates={() => setPage('dates')}
            foot={autoSwitch}
          />
        ))}

      {onDates && (
        <DateStep
          dates={dates}
          period={period}
          onPeriod={(next) => {
            morning.touchPeriod()
            setPeriod(next)
            setClose((now) => ({ ...now, justSaved: [], failed: false })) // 기간을 바꾸면 알림을 거둔다(AC-2901.4)
          }}
          close={{ ...close, blocked: busy.current }}
          onCloseDates={(dates) => void closeDates(dates)}
          onReopen={(dates) => void reopenDates(dates)}
          loading={run.kind === 'loading' ? run.step : null}
          learning={run.kind === 'loading' && run.learn === true}
          onLoad={() => {
            setClose((now) => ({ ...now, justSaved: [], failed: false })) // 불러오기를 시작하면 저장 알림을 거둔다
            void load(period)
          }}
          onStop={stopLoad}
          onRetryDates={() => {
            setDates({ kind: 'loading' })
            void loadDates()
          }}
          side={
            phoneCard || autoSwitch ? (
              <>
                {phoneCard}
                {autoSwitch && <section className={`${ds.panel} px-6 py-5`}>{autoSwitch}</section>}
              </>
            ) : undefined
          }
        />
      )}
      {phoneOpen && !onDates && phoneCard && (
        <div className={`fixed inset-0 z-30 flex items-start justify-end ${ds.tone.scrimSoft} p-4 pt-24`} onClick={(event) => event.target === event.currentTarget && setPhoneOpen(false)}>
          <div role="dialog" aria-modal="true" aria-label="폰으로 넣기" className="w-[380px] max-w-full rounded-card shadow-float">
            {phoneCard}
          </div>
        </div>
      )}
      {onDates && ownPanel}

      {showResult && view && (
        <>
          {result.usedCopy && (
            <p role="status" className="rounded-control bg-canvas px-4 py-3 text-small text-ink-2">
              서버에 닿지 않아 마지막으로 받은 설정을 씁니다
            </p>
          )}
          {excelError && <ExcelError code={excelError} />}
          {showFix && (
            <DoneView
              visits={view.visits}
              titles={ruleTitles}
              hidden={ruleHide.hidden}
              period={result.visible}
              checkedAt={checkedAtText(result.at).slice(-5)}
              enabledRules={view.enabledRules}
              memo={memoCount}
              next={nextButton}
              foot={autoSwitch}
              busy={rechecking}
              onAll={() => setLook('all')}
              onAgain={() => morning.redo(result.visible)}
              onOpenMemo={openMemo}
            />
          )}
          {/* 시안 B(ui-mockb AC-17207.3): 요약 줄은 숫자 상자 카드 맨 위, [엑셀 내려받기]는 환자 표 카드 제목 줄 오른쪽, [다음: 메모 확인]은 그 요약 줄 오른쪽 끝 주 단추(specs/dx-input AC-18510.4).
              처방별 필요 상병은 펼치면 적는 칸이 나오는 접힌 카드라 표 카드 바로 위에 따로 둔다 */}
          {!showFix && (
            <ResultStep
              summary={
                <p className="text-small text-ink-2">
                  {dayLabel(view.period.from)} ~ {dayLabel(view.period.to)} · 환자 {view.visits.length}명 · {checkedAtText(result.at).slice(-5)}에 점검함 · 켜진 규칙 {view.enabledRules}개
                </p>
              }
              tools={
                <button type="button" className={ds.button.compact} disabled={!hasFindings} aria-busy={excelBusy || undefined} onClick={() => void downloadExcel()}>
                  {excelBusy ? '만드는 중…' : '엑셀 내려받기'}
                </button>
              }
              next={
                look === 'all' ? (
                  <span className="flex items-center gap-2">
                    <button type="button" className={ds.button.secondary} onClick={() => setLook('fix')}>
                      고칠 환자만 보기
                    </button>
                    {nextButton}
                  </span>
                ) : (
                  nextButton
                )
              }
              beforeTable={ownPanel}
              visits={view.visits}
              groups={view.groups}
              hasDx={view.hasDx}
              hide={ruleHide}
              onOpenMemo={openMemo}
              own={ownEdit}
              notice={
                added &&
                added.load === result.load && (
                  <OwnDxAdded
                    state={added.check !== result.check ? 'done' : rechecking ? 'busy' : 'stale'}
                    name={added.name}
                    dx={added.dx}
                    gone={added.had - needHits(view, added.codes) - 1}
                    onUndo={undoOwn}
                    onClose={() => setAdded(null)}
                  />
                )
              }
            />
          )}
        </>
      )}

      {showMemo && result && view && (
        <MemoPanel
          key={result.load}
          channel={channel}
          stream={stream}
          onProgress={onProgress}
          load={result.load}
          check={result.check}
          visible={result.visible}
          loadedAt={checkedAtText(result.at).slice(-5)}
          memoBlocked={view.memoBlocked}
          settingsStale={settingsStale}
          storeStuck={storeStuck}
          onStoreStuck={onStoreStuck}
          checkFresh={checkFresh}
          phoneAlways={alwaysOn}
          share={share}
          onLoadRange={(range) => {
            setPeriod(range)
            void load(range, 'memo')
          }}
          onReload={() => void reload(result.visible)}
          onDates={() => setPage('dates')}
          onBitReading={setBitReading}
          onStage={setMemoStage}
          onHeadline={setMemoTitle}
          flushRef={flushDrafts}
          focusKey={focusMemo}
          savedMode={savedMode}
          onModeChange={onModeChange}
          helperVersion={helperVersion}
          phrases={knownPhrases}
          onLearned={() => void recheck(result)}
          onLearning={onLearning}
          onLoadMonth={() => {
            // 처음 학습은 한 달쯤 불러온 진료로(AC-9305.4): 오늘−29일~오늘을 지금 [자료 불러오기]로 불러온 뒤 처음 학습을 다시 연다
            const today = todayInKorea()
            const range = { from: addDays(today, -29), to: today }
            setPeriod(range)
            setFirstNext(true)
            void load(range, 'memo')
          }}
          openFirst={firstNext}
          onFirstOpened={() => setFirstNext(false)}
          autoBand={autoBands && <AutoBand state={autoBands} onRevert={revertAuto} onAnswer={answerAuto} onClose={closeAuto} />}
          hideDefaultBand={hidesDefaultBand(autoBands)}
          noteCodes={noteCodes}
          hiddenRules={ruleHide.hidden}
        />
      )}
    </div>
  )
}
