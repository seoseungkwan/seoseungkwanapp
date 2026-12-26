'use client'

import Link from 'next/link'
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type MutableRefObject, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ErrorCard } from '@/components/common/ErrorCard'
import { useDemo } from '@/components/demo/useDemo'
import { ds } from '@/components/ui/classes'
import { diffDays, todayInKorea } from '@/lib/analytics/dates'
import { compareVersions } from '@/lib/bridge/handshake'
import { APPEND_HELPER, EXTRA_HELPER, MADE_NOTE_HELPER } from '@/lib/bridge/versions'
import { errorInfo } from '@/lib/errors'
import { valueOnlyText } from '@/lib/precheck/memo/autoText'
import { explainLines, matchPattern, neutralPhrases, slotWords, unfinished, validatePhrases, type LearnRule, type Phrases, type WhyLine } from '@/lib/precheck/memo'
import { isBlankTyped, sameTyped } from '@/lib/precheck/memoCompare'
import type { DateRange } from '@/types/dates'
import type { HandStats, InputResultView, InputSelection, InputWhat, LearnLineView, MemoScreenView, TargetRow } from '@/types/precheck'
import { ClaimError, SetupLink } from '../ClaimError'
import type { ClaimShare, ShareSnapshot } from '../share/lane'
import { rereadStore, runInputExcel, whileWorking, type ClaimChannel, type ClaimStream, type MemoViewAnswer, type NotePreviewAnswer } from '../claimLoad'
import { BitMemoCard } from '../rows/BitMemoCard'
import { ExtraBoxes, hasExtra } from '../rows/ExtraBoxes'
import { FirstLearn, type FirstUseBand } from '../rows/FirstLearn'
import { LearnDialog, styleQuestion } from '../rows/LearnDialog'
import { MemoDetail } from '../rows/MemoDetail'
import { MemoList, type Show } from '../rows/MemoList'
import { StuckBand } from '../rows/StuckBand'
import { WhyTable } from '../rows/WhyTable'
import type { UseBridge } from '../useBridge'
import { BitMemoButton, useBitMemo } from './BitMemoButton'
import { copyText } from './copyMemo'
import { memoHeadline, type MemoHeadline } from './headline'
import { defaultSelection, InputMode } from './InputMode'
import { InputResults } from './InputResults'
import { canCopy, copyStatus, keepOrFirst, listGroups, neighbor, positionOf, showCounts } from './memoSplit'
import { NoteCodesPanel } from './NoteCodesPanel'
import { ProgressRing } from './ProgressRing'
import { useFitHeight } from './useFitHeight'
import { useJustDone } from './useJustDone'
import { useMemoDrafts } from './useMemoDrafts'
import type { NoteCodes } from './useNoteCodes'
import { useLearned, type DrugBand, type LearnBand } from './useLearned'
import { useSplitKeys } from './useSplitKeys'

// 3~5단계 메모 칸(REQ-018, memo-split 승인 시안 4): 위 도구 줄(요약 · [비트 메모 전체 불러오기] · [비트에 입력 (N명)] · 입력 방식 한 줄) + 두 칸(왼쪽 환자 목록 | 오른쪽 고른 환자 상세)
// → [비트에 입력] → 확인 기다리는 중 → 입력 중 → 입력 결과. 아래 메모 표는 없앴다(AC-3106.4). 그 표의 고치기·상태는 오른쪽 상세가 한 사람씩 대신한다.
// 묶음 글자와 대상 고르기는 Worker가 한다(AC-004.11). 여기는 일만 시키고, 고른 사람·보기·복사 상태만 쥔다. 고친 글·복사로 한 완료는 Worker를 거쳐 도우미가 그 PC에 저장한다.
// 복사(완료)는 우리 메모를 그 PC의 복사 칸에 넣고(copyMemo), 된 때만 Worker에 memoCopied를 보낸다(AC-3103.1~AC-3103.3). 환자 글은 화면 메모리와 Worker 밖으로 나가지 않는다.
// 설정 변경 띠와 기관기호 안내는 ClaimScreen이 화면 맨 위에 둔다(design.md 6-5, AC-018.17). 다른 탭에 다녀오면 비트 메모 읽기 상태와 입력 결과를 ClaimChannel에 맡겨 둔 것으로 되살린다
// claim-learn(AC-9314.2·AC-9315.1): 입력 결과의 [날짜 목록으로]는 onDates. 비트 메모 읽기·입력 중에 도우미가 사라지면(E-HELPER-MISSING) E-HELPER-STOPPED 안내와
// [다시 불러오기](onReload)·[비트 PC 연결 확인]을 그 자리에 보이고, 받은 입력 결과는 그대로 둔다. 비트 메모를 읽는 동안은 onBitReading으로 위에 알린다(일하는 중)
// claim-learn(시안 ?s=memo·learn·why·first·default): 고쳐 저장하면 [학습하기] 없이 저절로 학습 띠(useLearned가 저장, 된 뒤 onLearned로 다시 점검) · [조건 바꾸기] 학습 창 ·
// 빈칸 후보 단추(고친 글과 같은 길) · [왜 이렇게?] 출처 표 · 도구 줄 [처음 학습]·손 간 정도 · 기본 문구 띠 · 설정 바뀜 띠가 떠 있으면 [복사(완료)]도 막음(AC-9314.1)
// claim-memo-tune(시안 ?s=band·holes·drug·why): 띠는 '후보'·'저절로 학습' + 줄 보기·값만 고침·꺼짐, 학습 쪽 저장 뒤에는 다시 점검 대신 onLearning(위가 learnRules) ·
// 빈칸 단추 고침은 editMemo via 'hole', 처음 학습 [고치기] 고침은 via 'first' · [약 확인]의 '약 앞으로도' 띠(약 [앞으로도]는 저장 뒤 다시 점검) · [왜 이렇게?]에 지난 메모로 채움(prevFill)
// claim-memo-tune 11-29 오후(시안 ?s=learnoff·reverted): 저절로 학습을 끈 병원은 '후보'·'저절로 학습' 자리에 회색 '저절로 학습 꺼짐' 띠 + [학습하기](= [조건 바꾸기]의 학습 창) ·
// 원래 글로 되돌려 끈 학습은 잇달아 고침 '꺼짐' 다음에 노란 '꺼짐(되돌림)' 글
// claim-memo-tune 11-29 저녁(시안 ?s=directedit·directedit-open·copiednext, REQ-9417·REQ-9418): 우리 메모 칸을 누르면 그 자리에서 고친다([메모 고치기] 없음) ·
// 고치는 중 초록 단추는 고친 글을 반영한 뒤 그 글로 복사 · 복사가 되면 누른 때 보이던 목록의 다음 사람으로 가고 그 사람의 상태 줄에 '앞 사람 복사함'(copiedNote)을 한 번 보인다
// memo-auto(design.md 11-2 · 11-3, 시안 docs/mockups/memo-auto ?s=first·few·changed·ask·warn·edit): 메모 칸 맨 위(단계 표시 아래 · 도구 줄 위)에 위가 넘긴 메모 설정 띠(autoBand)를 두고,
// 적음 띠가 있으면 기본 문구 띠를 숨긴다(hideDefaultBand). 저절로 맞추기를 켠 병원의 학습 띠는 '고친 대로 앞으로도 쓸까요?' [앞으로도 이렇게]·[이번만] + 값만 고친 종류 회색 줄

export type InputStage = 'pick' | 'wait' | 'run' | 'result'

const HELPER_STOPPED = 'E-HELPER-STOPPED'

const WAIT_NOTE = '[취소]를 누르거나 창을 닫거나 5분이 지나면 아무것도 넣지 않아요.'
/** 메모 표가 없어져 끝은 '환자 목록에 보여요.'다(AC-3107.1) */
const LEAVE_NOTE = '다른 탭으로 옮겨도 입력은 PC에서 계속돼요. 결과는 끝난 뒤 [자료 불러오기]를 누르면 환자 목록에 보여요.'
const BAND = 'flex flex-col gap-1 rounded-control bg-warning-soft px-4 py-3'
/** 늘 연결의 이어 주는 쪽이 받은 폰 글이 화면과 달라 넣지 않았다(specs/phone-always AC-19705.4) */
const PHONE_EDITED = '폰에서 고친 글이 있어 새로 불러왔어요. 확인하고 다시 눌러 주세요.'
// 컴퓨터끼리 맞추기(specs/claim-share AC-20604.5 · AC-20605.1): 폰인지 다른 컴퓨터인지는 가르지 않는다
const EDITED_ELSEWHERE = '다른 곳에서 고친 글이 있어 새로 불러왔어요. 확인하고 다시 눌러 주세요.'
const NOT_SHARED = '다른 컴퓨터와 맞추지 못했어요. 이 컴퓨터에 저장된 것만 보여요.'
const NO_SHARE: ShareSnapshot = { failed: false, version: 0 }
/** 저절로 학습 띠(notes '저절로 학습'): 파란 띠 · '이번만'은 회색 · 개인정보 줄은 노란 덧붙임 */
const LEARN_BLUE = 'flex flex-wrap items-center gap-2 rounded-control bg-accent-soft px-3 py-1.5 text-small text-ink'
/** 학습 창 [저장] 뒤 알림(시안 ?s=errors의 band ok): 초록 성공 */
const LEARN_SAVED = 'rounded-control bg-positive-soft px-3 py-1.5 text-small text-positive'
const LEARNED_TEXT = '학습했어요. 다음에 같은 처방·부위면 이렇게 써요. 처음 3번은 ‘확인 필요’로 보여 드려요.'
/** '후보' 띠(claim-memo-tune AC-9403.1) */
const WAITING_TEXT = '고친 줄을 적어 두었어요. 다른 진료에서 한 번 더 똑같이 고치면 그때부터 저절로 이렇게 써요.'
/** 띠 덧붙임 줄: 회색(값만 고침·이번만) · 노란(개인정보·꺼짐) */
const LEARN_GRAY = 'rounded-control bg-canvas px-3 py-1.5 text-small text-ink-2'
/** '저절로 학습 꺼짐' 띠(claim-memo-tune AC-9415.4, notes 11): 바탕은 LEARN_GRAY 회색, 줄 배치는 LEARN_BLUE와 같다(글 + 오른쪽 단추) */
const LEARN_GRAY_ROW = 'flex flex-wrap items-center gap-2 rounded-control bg-canvas px-3 py-1.5 text-small text-ink-2'
const AUTO_OFF_TEXT = '저절로 학습이 꺼져 있어요. 이 고침을 학습하려면 [학습하기]를 눌러 주세요.'
const LEARN_WARN = 'rounded-control bg-warning-soft px-3 py-1.5 text-small text-warning'
/** 고친 자리 단추(memo-auto AC-10712.1~.3, 시안 ?s=edit 글 그대로) */
const ASK_TEXT = '고친 대로 앞으로도 쓸까요?'
const ASK_NOTE = '안 누르면, 같은 고침이 여러 번 모일 때 저절로 반영돼요.'
const ASK_SAVED_TEXT = '앞으로 이렇게 써요. 다음 환자 메모부터 바뀌어요. 설정 › 병원 문구 › 저절로 바뀐 것에서 되돌릴 수 있어요.'
const ASK_ONCE_TEXT = '이번 고침만 저장했어요. 같은 고침이 여러 번 모이면 그때 반영돼요.'
/** 처음 학습 '한 달 불러오기'(AC-9305.4): 불러온 기간이 이 날 수보다 짧으면 */
const MONTH_HINT_DAYS = 7
/** 보일 사람이 없을 때 왼쪽 글(AC-3101.7). 조건 안내가 있으면 그 글이 먼저다 */
const EMPTY: Record<Show, string> = { all: '이 조건에 맞는 진료가 없어요.', todo: '모두 완료했어요.', done: '완료한 환자가 없어요.' }
/**
 * 두 칸(AC-3101.1). lg(64rem, 보통 1024px) 이상의 높이는 useFitHeight가 두 칸 위 끝을 재어 정한다(창 높이 − 위 끝 − 16px, 가장 작게 20rem).
 * 잴 수 없을 때만 이 class의 예전 높이(화면 높이 − 위에 붙는 띠·탭 줄과 아래 여백)다. 각 칸이 따로 스크롤되어 페이지가 목록 길이만큼 늘지 않는다
 */
const SPLIT = 'grid min-w-0 overflow-clip rounded-control border border-line bg-surface lg:h-[max(30rem,calc(100dvh-8.5rem))] lg:grid-cols-[272px_minmax(0,1fr)] lg:grid-rows-[minmax(0,1fr)]'

const noShare = () => () => {}
const noSnapshot = () => NO_SHARE

export type MemoPanelProps = {
  channel: ClaimChannel
  stream: ClaimStream
  onProgress?: UseBridge['onProgress']
  load: number
  /** 점검 번호: [다시 점검] 뒤 다시 묻는다 */
  check: number
  visible: DateRange
  loadedAt: string
  memoBlocked: MemoScreenView['memoBlocked']
  settingsStale: boolean
  storeStuck: boolean
  onStoreStuck(): void
  /** [비트에 입력] 직전에 서버 설정을 다시 읽는다(design.md 6-5). 바뀌었으면 false이고 띠가 뜬다 */
  checkFresh(): Promise<boolean>
  /** 늘 연결이 켜져 있다(specs/phone-always AC-19705.4): [비트에 입력] 직전에 저장된 작업을 다시 읽어, 화면에서 보던 글과 달라졌으면 넣지 않는다 */
  phoneAlways?: boolean
  /** 컴퓨터끼리 맞추기(specs/claim-share). 없으면(체험판 · 관리자 보기) 이 PC 것만 쓴다 */
  share?: ClaimShare | null
  onLoadRange(range: DateRange): void
  onReload(): void
  onStage?(stage: InputStage): void
  onHeadline?(headline: MemoHeadline): void
  /** 남은 고친 글을 Worker에 보낸다([다시 점검] 앞, AC-014.11) */
  flushRef?: MutableRefObject<(() => void) | null>
  /** [메모 확인에서 고치기]로 온 사람: 골라 두고 고치는 칸을 연다(AC-3105.6) */
  focusKey?: string | null
  /** 병원 설정 줄에 기억한 입력 방식(clinic-profile AC-6610.1). ClaimScreen이 읽어 넘긴다. 없으면 날짜별로 시작한다 */
  savedMode?: InputSelection['mode'] | null
  /** 사람이 입력 방식을 바꿨다(AC-6610.2). ClaimScreen이 저장한다: 이 칸은 저장소를 부르지 않는다 */
  onModeChange?(mode: InputSelection['mode']): void
  /** 연결된 도우미 판(hello.helperVersion). APPEND_HELPER보다 낮거나 모르면 [뒤에 붙이기]를 보이지 않는다(AC-6611.1) */
  helperVersion?: string
  /** 입력 결과의 [날짜 목록으로](AC-9314.2). ClaimScreen이 날짜 칸으로 가고 목록을 다시 읽는다 */
  onDates?(): void
  /** 비트 메모를 읽는 중인가(AC-9315.1의 일하는 중). ClaimScreen이 위로 알린다 */
  onBitReading?(reading: boolean): void
  /** 점검에 쓴 병원 문구([왜 이렇게?] 출처 찾기, claim-learn AC-9306.1). 없으면(줄 없음) 기본 문구로 본다 */
  phrases?: unknown
  /** 문구가 바뀌는 저장(모양 고침 [모든 메모에]·약 [앞으로도], AC-9409.3). ClaimScreen이 새 설정으로 다시 점검한다 */
  onLearned?(): void
  /**
   * 학습 쪽 저장(후보·학습·남은 확인)이 됐다(claim-memo-tune AC-9409.3). 저장 뒤 서버 병원 문구, 모르면 null(다시 읽는다).
   * ClaimScreen이 다시 점검하지 않고 Worker에 learnRules로 넘긴다. phrases가 바뀌면 이 칸이 메모를 다시 묻는다(learnRules는 답이 없다)
   */
  onLearning?(phrases: object | null): void
  /** 처음 학습 [지난 30일 불러오기](AC-9305.4). ClaimScreen이 오늘−29일~오늘을 불러온 뒤 openFirst로 처음 학습을 다시 연다 */
  onLoadMonth?(): void
  /** 이 칸을 열면서 처음 학습을 연다(한 달을 불러온 뒤, AC-9305.4) */
  openFirst?: boolean
  onFirstOpened?(): void
  /** 메모 설정 띠(memo-auto AC-10711.4~.9). ClaimScreen이 AutoBand로 그려 넘긴다. 메모 칸 맨 위(단계 표시 아래 · 도구 줄 위)에 선다 */
  autoBand?: ReactNode
  /** 지난 메모 적음 띠가 있으면 지금의 기본 문구 띠를 숨긴다(memo-auto AC-10711.5) */
  hideDefaultBand?: boolean
  /** 특정내역을 넣을 처방코드(specs/dx-input REQ-18501). 읽기 · 저장은 ClaimScreen의 useNoteCodes가 한다. 없으면 [처방별 특정내역] 칸이 없다 */
  noteCodes?: NoteCodes
  /** 점검 결과에서 안 보는 규칙(claim-easy): 그 규칙의 추천 상병은 '넣을 상병'에 나오지 않는다 */
  hiddenRules?: readonly string[]
}

const NO_RULES: readonly string[] = []

/** 손 간 정도(claim-learn AC-9318.1, notes 글): p = k ÷ n 반올림 정수. n이 0이면 없다 */
function handText(stats: HandStats | undefined): string | null {
  if (!stats || stats.need <= 0) return null
  return `이 기간 메모 ${stats.need}건 · 학습이 쓴 메모 ${stats.learned}건 · 사람이 고친 메모 ${stats.edited}건 (${Math.round((stats.edited * 100) / stats.need)}%)`
}

/** 메모 엔진이 보는 병원 문구: 검사를 지나지 못하거나 없으면 기본 문구(엔진과 같다) */
function phrasesBase(phrases: unknown): Phrases {
  const checked = phrases === null || phrases === undefined ? null : validatePhrases(phrases)
  return checked?.ok ? checked.value : neutralPhrases()
}

/** 줄머리 기호(claim-memo-tune AC-9419.3, design.md 13-4): 엔진 markOf와 같은 뜻 — 병원 문구 TPL.mark, 칸이 없으면 ◈ */
function lineMarkOf(phrases: unknown): string {
  const mark = phrasesBase(phrases).TPL.mark
  return mark == null ? '◈' : String(mark)
}

/**
 * 메모 줄마다 출처(AC-9306.1, design.md 8절). 학습이 쓴 줄은 그 진료에 쓰인 학습(learned 꼬리표)의 문장 틀과 줄 전체가 맞는 줄이다.
 * 병원 문구가 검사를 지나지 못하거나 없으면 기본 문구로 본다(메모 엔진과 같다)
 */
function whyLinesOf(row: TargetRow, phrases: unknown): WhyLine[] {
  const base = phrasesBase(phrases)
  const words = slotWords(base)
  const rules = Array.isArray(base.learned) ? base.learned : []
  const lines = row.text.split('\n').filter((line) => line.trim())
  const used = (row.learned ?? []).flatMap((tag) => {
    const rule = rules.find((item) => item.id === tag.id)
    if (!rule || rule.kind === 'remove' || !rule.to.trim()) return []
    return lines.filter((line) => matchPattern(rule.to, line, words) !== null).map((line) => ({ id: tag.id, name: tag.name, line }))
  })
  const visit = { rx: row.rxRows.map((item) => ({ code: item.code, name: item.name, qty: item.qty, benefit: item.benefit, pay: '' })), lines: row.chartLines.map((line) => line.text) }
  return explainLines(row.text, used, visit, base, row.prevFill ?? [])
}

/** 지금 아는 학습 목록(끝냄 기록 건너뛰기, AC-9406.6): 병원 문구의 learned 칸. 없거나 모양이 틀리면 빈 목록 */
function learnedOf(phrases: unknown): LearnRule[] {
  const learned = typeof phrases === 'object' && phrases !== null ? (phrases as { learned?: unknown }).learned : undefined
  return Array.isArray(learned) ? (learned as LearnRule[]) : []
}

/** 줄 보기 한 줄(AC-9408.1, notes 글 그대로): 바꿈 '{옛 줄} → {새 줄}' · 더함 '더함: {새 줄}' · 뺌 '뺌: {옛 줄}' */
const lineText = (line: LearnLineView) => (line.kind === 'add' ? `더함: ${line.new}` : line.kind === 'remove' ? `뺌: ${line.old}` : `${line.old} → ${line.new}`)
/** 고친 자리 단추 띠의 줄 보기(memo-auto AC-10712.1): 바꿈은 '바꿈: ' 머리가 붙는다 */
const askLineText = (line: LearnLineView) => (line.kind === 'replace' ? `바꿈: ${lineText(line)}` : lineText(line))

/**
 * 학습 띠(claim-learn AC-9301.1·AC-9301.2·AC-9301.5·AC-9301.6·AC-9303.1, claim-memo-tune AC-9403.1·AC-9403.2·AC-9404.7·AC-9406.3·AC-9408.1·AC-9402.3·AC-9415.4·AC-9415.6·AC-9416.5, notes 글 그대로). 상세의 메모 칸 아래에 선다.
 * 차례(시안 ?s=band·learnoff·reverted): '후보' 또는 '저절로 학습'(끔이면 그 자리에 회색 '저절로 학습 꺼짐' + [학습하기]) → 줄 보기 → 값만 고침 → 개인정보 → 꺼짐(잇달아 고침) → 꺼짐(되돌림) → '전체에 적용' 물음.
 * [학습하기]는 [조건 바꾸기]와 같은 학습 창을 연다. 레벨 글자 띄어쓰기 물음의 둘째 단추는 [이번만]이다.
 * memo-auto(AC-10712.1~.5, 시안 ?s=edit): ask면 그 자리에 '고친 대로 앞으로도 쓸까요?' [앞으로도 이렇게](주 단추)·[이번만] → 줄 보기('바꿈: …') → 작은 글이고 후보·학습함·꺼짐 글은 없다.
 * 된 뒤는 초록(askSaved)·회색(askOnce) 한 줄. 값만 고친 종류(valueKinds)가 있으면 지금 '값만 고친 줄 n개' 대신 회색 '이 환자만 다른 …라 배우지 않아요.'
 */
function LearnBandView({
  band,
  onOnce,
  onConditions,
  onRetry,
  onStyleAll,
  onStyleLine,
  onStyleSkip,
  onAskAlways,
  onAskOnce,
}: {
  band: LearnBand
  onOnce(): void
  onConditions(): void
  onRetry(): void
  onStyleAll(index: number): void
  onStyleLine(index: number): void
  onStyleSkip(index: number): void
  onAskAlways(): void
  onAskOnce(): void
}) {
  if (band.phase === 'saving') return null
  const lead = band.phase === 'learned' ? LEARNED_TEXT : band.phase === 'waiting' ? WAITING_TEXT : null
  const valueKinds = 'valueKinds' in band ? (band.valueKinds ?? []) : []
  return (
    <div role="region" aria-label="저절로 학습" className="flex flex-col gap-1.5">
      {band.phase === 'ask' && (
        <>
          <div className={LEARN_BLUE}>
            <p>{ASK_TEXT}</p>
            <span className="flex-1" />
            <button type="button" className={ds.button.primarySmall} onClick={onAskAlways}>
              앞으로도 이렇게
            </button>
            <button type="button" className={ds.button.secondarySmall} onClick={onAskOnce}>
              이번만
            </button>
          </div>
          {band.lines.length > 0 && (
            <div className="flex flex-col gap-0.5 px-1 text-caption text-ink-2">
              {band.lines.map((line, index) => (
                <p key={index}>{askLineText(line)}</p>
              ))}
            </div>
          )}
          <p className="px-1 text-caption text-muted">{ASK_NOTE}</p>
        </>
      )}
      {band.phase === 'askSaved' && <p className={LEARN_SAVED}>{ASK_SAVED_TEXT}</p>}
      {band.phase === 'askOnce' && <p className={LEARN_GRAY}>{ASK_ONCE_TEXT}</p>}
      {lead && (
        <div className={LEARN_BLUE}>
          <p>{lead}</p>
          <span className="flex-1" />
          <button type="button" className={ds.button.secondarySmall} onClick={onOnce}>
            이번만 고친 거예요
          </button>
          <button type="button" className={ds.button.secondarySmall} onClick={onConditions}>
            조건 바꾸기
          </button>
        </div>
      )}
      {band.phase === 'autoOff' && (
        <div className={LEARN_GRAY_ROW}>
          <p>{AUTO_OFF_TEXT}</p>
          <span className="flex-1" />
          <button type="button" className={ds.button.secondarySmall} onClick={onConditions}>
            학습하기
          </button>
        </div>
      )}
      {lead && 'lines' in band && band.lines.length > 0 && (
        <div className="flex flex-col gap-0.5 px-1 text-caption text-ink-2">
          {band.lines.map((line, index) => (
            <p key={index}>{lineText(line)}</p>
          ))}
        </div>
      )}
      {band.phase === 'once' && <p className={LEARN_GRAY}>이번 고침만 저장했어요. 학습은 하지 않았어요.</p>}
      {band.phase === 'saved' && <p className={LEARN_SAVED}>학습했어요. 처음 3번은 ‘확인 필요’로 보여 드려요.</p>}
      {band.phase === 'failed' && (
        <div className="flex flex-col items-start gap-1.5">
          <ErrorCard code={band.code} />
          <button type="button" className={ds.button.primarySmall} onClick={onRetry}>
            다시 저장
          </button>
        </div>
      )}
      {valueKinds.length > 0 ? (
        <p className={LEARN_GRAY}>{valueOnlyText(valueKinds)}</p>
      ) : (
        'valueOnly' in band && band.valueOnly > 0 && <p className={LEARN_GRAY}>{`이 환자 값(좌우·부위·레벨·약)만 고친 줄 ${band.valueOnly}개는 학습하지 않았어요.`}</p>
      )}
      {'personal' in band && band.personal > 0 && <p className={LEARN_WARN}>{`전화번호·주민번호 같은 글이 있는 줄 ${band.personal}개는 학습하지 않았어요.`}</p>}
      {'off' in band &&
        band.off.map((name, index) => (
          <p key={index} className={LEARN_WARN}>
            {`‘${name}’ 학습은 두 번 잇달아 고쳐져서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`}
          </p>
        ))}
      {'off' in band &&
        (band.reverted ?? []).map((name, index) => (
          <p key={index} className={LEARN_WARN}>
            {`‘${name}’ 학습은 원래 글로 되돌려 고쳐서 껐어요. 설정 › 병원 문구 › 학습에서 다시 켤 수 있어요.`}
          </p>
        ))}
      {'styles' in band &&
        band.styles.map((item, index) =>
          item.state === 'ask' || item.state === 'failed' ? (
            <div key={index} className="flex flex-col gap-1.5">
              <div className={LEARN_BLUE}>
                <p>{styleQuestion(item.change)}</p>
                <span className="flex-1" />
                <button type="button" className={ds.button.primarySmall} onClick={() => onStyleAll(index)}>
                  모든 메모에
                </button>
                {item.change.field === 'levelTight' ? (
                  <button type="button" className={ds.button.secondarySmall} onClick={() => onStyleSkip(index)}>
                    이번만
                  </button>
                ) : (
                  <button type="button" className={ds.button.secondarySmall} onClick={() => onStyleLine(index)}>
                    이 학습만
                  </button>
                )}
              </div>
              {item.state === 'failed' && <ErrorCard code="E-LEARN-SAVE" />}
            </div>
          ) : null,
        )}
    </div>
  )
}

/**
 * 처음 학습 [이걸로]로 학습한 진료의 띠(first-learn-bit AC-9923.3): 학습 띠가 그 진료 것이고 저장 중·학습함·덧붙임만·저장 못 함일 때만 넘긴다.
 * 2판(AC-9922.7): 끈 학습 이름(잇달아 고침·되돌림)·모양 고침 물음도 싣는다(없으면 빈 배열). 그 밖(후보·꺼짐·이번만 등)이나 다른 진료의 띠는 넘기지 않는다
 */
function firstUseOf(band: LearnBand | null, visitKey: string | null): FirstUseBand | null {
  if (!band || visitKey === null || band.visitKey !== visitKey || !('styles' in band)) return null
  const note = { personal: band.personal, valueOnly: band.valueOnly, off: band.off ?? [], reverted: band.reverted ?? [], styles: band.styles ?? [] }
  if (band.phase === 'failed') return { phase: 'failed', code: band.code, ...note }
  if (band.phase === 'saving' || band.phase === 'learned' || band.phase === 'note') return { phase: band.phase, ...note }
  return null
}

/** '약 앞으로도' 물음(claim-memo-tune AC-9413.2·AC-9413.3, notes 글 그대로): 시술이 여럿이면 이름을 ' · '로 */
function drugQuestion({ ask }: DrugBand): string {
  const names = ask.procs.map((proc) => proc.name).join(' · ')
  return ask.use === 'include' ? `앞으로도 ‘${names}’ 메모에 ‘${ask.drug}’ 약을 넣을까요?` : `앞으로도 ‘${names}’ 메모에서 ‘${ask.drug}’ 약을 뺄까요?`
}

/** '약 앞으로도' 띠(AC-9413.4, 시안 ?s=drug): 파란 물음 [앞으로도]·[이번만] → 초록 저장함 · 실패 E-SETTINGS-FAILED [다시 저장]. 학습 띠와 같은 자리에 선다 */
function DrugBandView({ band, onAlways, onOnce }: { band: DrugBand; onAlways(): void; onOnce(): void }) {
  return (
    <div role="region" aria-label="약 앞으로도" className="flex flex-col gap-1.5">
      {(band.phase === 'ask' || band.phase === 'saving') && (
        <div className={LEARN_BLUE}>
          <p>{drugQuestion(band)}</p>
          <span className="flex-1" />
          <button type="button" className={ds.button.primarySmall} disabled={band.phase === 'saving'} onClick={onAlways}>
            앞으로도
          </button>
          <button type="button" className={ds.button.secondarySmall} disabled={band.phase === 'saving'} onClick={onOnce}>
            이번만
          </button>
        </div>
      )}
      {band.phase === 'saved' && <p className={LEARN_SAVED}>시술별 약 설정에 저장했어요. 다음에 만드는 메모부터 바뀌어요.</p>}
      {band.phase === 'failed' && (
        <div className="flex flex-col items-start gap-1.5">
          <ErrorCard code="E-SETTINGS-FAILED" />
          <button type="button" className={ds.button.primarySmall} onClick={onAlways}>
            다시 저장
          </button>
        </div>
      )}
    </div>
  )
}

/**
 * 병원 문구가 없는 병원의 잠금 칸(AC-018.18, clinic-profile AC-6607.4): 오류처럼 빨갛게 하지 않고 파란 안내이고 오류 번호가 없다.
 * 글은 E-MEMO-NO-SETTINGS 글 그대로이고 설정(병원 문구 칸이 있는 곳)으로 가는 [설정으로 가기]가 있다(설정의 상병 연결표 잠금 칸과 같은 모양)
 */
function NoPhrases() {
  const info = errorInfo('E-MEMO-NO-SETTINGS')
  return (
    <section className={`${ds.panel} flex flex-col gap-2 p-4`}>
      <h3 className={ds.panelTitle}>메모</h3>
      <div role="status" aria-label="병원 문구 없음" className="flex flex-col items-start gap-2 rounded-control bg-accent-soft px-4 py-3">
        <div className="flex flex-col gap-0.5">
          <p className="text-small font-semibold text-accent-strong">{info.what}</p>
          <p className="text-small text-ink-2">{info.fix}</p>
        </div>
        <Link href="/settings" className={ds.button.secondarySmall}>
          설정으로 가기
        </Link>
      </div>
    </section>
  )
}

function saveFile(bytes: ArrayBuffer, name: string) {
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.click()
  setTimeout(() => URL.revokeObjectURL(url), 1_000)
}

const without = (set: ReadonlySet<string>, key: string): ReadonlySet<string> => {
  if (!set.has(key)) return set
  const next = new Set(set)
  next.delete(key)
  return next
}

export function MemoPanel(props: MemoPanelProps) {
  if (props.memoBlocked) return <NoPhrases />
  return <Panel {...props} />
}

function Panel(props: MemoPanelProps) {
  const { channel, stream, onProgress, load, check, visible, loadedAt, settingsStale, storeStuck, onStoreStuck, checkFresh, phoneAlways = false, share = null, onLoadRange, onReload, onStage, flushRef, focusKey, savedMode, onModeChange, helperVersion, onDates, onBitReading } = props
  const { phrases, onLearned, onLearning, onLoadMonth, openFirst = false, onFirstOpened, autoBand, hideDefaultBand = false, onHeadline, noteCodes, hiddenRules = NO_RULES } = props
  /** 체험판(specs/demo AC-14005.2): [비트에 입력]은 보이지만 눌리지 않는다. 진짜 화면에서는 늘 거짓이다 */
  const demo = useDemo()
  const kept = useRef(channel.keptMemo())
  const [selection, setSelection] = useState<InputSelection>(() => defaultSelection(visible, savedMode))
  const [view, setView] = useState<MemoScreenView | null>(null)
  const [viewError, setViewError] = useState<string | null>(null)
  // 메모 보기는 이 칸에 두고, 위에는 종류와 남은 건수만 알린다.
  useEffect(() => {
    onHeadline?.(memoHeadline(viewError ? null : view))
  }, [onHeadline, view, viewError])
  useEffect(() => () => onHeadline?.({ kind: 'plain' }), [onHeadline])
  const [stage, setStage] = useState<InputStage>(kept.current?.result ? 'result' : 'pick')
  const [result, setResult] = useState<InputResultView | null>(kept.current?.result ?? null)
  const [progress, setProgress] = useState<{ done: number; total: number }>({ done: 0, total: 0 })
  const [notice, setNotice] = useState(false)
  const [phoneEdited, setPhoneEdited] = useState(false)
  const [inputError, setInputError] = useState<string | null>(null)
  /** 입력 오류가 저장된 작업을 다시 읽지 못한 것이다: 어느 번호든 [다시 불러오기]를 함께 보인다 */
  const [unread, setUnread] = useState(false)
  const [saveError, setSaveError] = useState<string | null>(null)
  const [dialog, setDialog] = useState(false)
  const [flash, setFlash] = useState(0)
  const [excelBusy, setExcelBusy] = useState(false)
  const [excelError, setExcelError] = useState<string | null>(null)
  // 두 칸 보기(design.md memo-split MemoPanel): 고른 사람 · 보기 · 머물 사람(보기로 걸러져도 고른 채 남김, AC-3101.6) · 복사 상태
  const [selectedKey, setSelectedKey] = useState<string | null>(focusKey ?? null)
  const [show, setShow] = useState<Show>('all')
  const [stayKey, setStayKey] = useState<string | null>(focusKey ?? null)
  const [editing, setEditing] = useState<string | null>(focusKey ?? null)
  const [failed, setFailed] = useState<ReadonlySet<string>>(() => new Set())
  const [copying, setCopying] = useState<string | null>(null)
  const [justCopied, setJustCopied] = useState<string | null>(null)
  const [reopened, setReopened] = useState<string | null>(null)
  /** 복사가 되어 옮겨 온 사람(key)과 복사한 사람 이름(claim-memo-tune AC-9418.3). 사람을 바꾸거나 그 사람을 고치면 지운다 */
  const [copiedNote, setCopiedNote] = useState<{ key: string; name: string } | null>(null)
  /** 사람을 바꾼 횟수: 복사하는 동안 사람이 옮겨졌으면 복사가 되어도 다시 옮기지 않는다(claim-memo-tune AC-9418.5) */
  const moves = useRef(0)
  /** 사람이 처음 골랐나: 그때 한 번만 비트 메모를 저절로 읽는다(AC-3102.5) */
  const picked = useRef(false)
  const copyingRef = useRef(false)
  const shownRef = useRef<string | null>(null)
  const detailRef = useRef<HTMLElement>(null)
  const splitRef = useRef<HTMLDivElement>(null)
  /** 두 칸 높이(AC-3101.1): 두 칸이 보이는 동안(보기가 왔고 결과 화면이 아님) lg(64rem) 이상이면 위 끝을 재어 정한다 */
  const fitHeight = useFitHeight(splitRef, view !== null && stage !== 'result')
  const selectionRef = useRef(selection)
  selectionRef.current = selection
  /** 사람이 이 칸에서 입력 방식을 골랐나: 그 뒤로는 늦게 온 저장된 방식으로 바꾸지 않는다 */
  const modeTouched = useRef(false)
  /** [뒤에 붙이기]는 도우미가 appends를 알 때만(APPEND_HELPER 이상, AC-6611.1). 판을 모르거나 읽을 수 없으면 옛 판으로 본다 */
  const canAppend = helperVersion !== undefined && compareVersions(helperVersion, APPEND_HELPER) >= 0
  /** 특정내역 · 상병은 도우미가 알 때만(EXTRA_HELPER 이상, specs/dx-input AC-18504.2) */
  const canExtra = helperVersion !== undefined && compareVersions(helperVersion, EXTRA_HELPER) >= 0
  /** 문구로 글을 만드는 것은 '비트가 비어 있을 때만'을 아는 도우미부터(AC-18511.5) */
  const canMake = canExtra && compareVersions(helperVersion, MADE_NOTE_HELPER) >= 0
  const codes = noteCodes?.codes ?? null
  // 청구 메모 학습(claim-learn·claim-memo-tune): 저장은 useLearned가 한다. 문구가 바뀌는 저장 뒤에는 ClaimScreen이 다시 점검하고(onLearned),
  // 학습 쪽 저장 뒤에는 다시 점검 없이 Worker에 새 학습을 넘긴다(onLearning, AC-9409.3). [약 확인] 답이 오면 메모를 다시 묻는다
  const onLearnedRef = useRef(onLearned)
  onLearnedRef.current = onLearned
  const onLearningRef = useRef(onLearning)
  onLearningRef.current = onLearning
  const knownLearned = useMemo(() => learnedOf(phrases), [phrases])
  /** 빈칸 [빼기]가 기호뿐인 줄을 지울 때 보는 줄머리 기호(claim-memo-tune AC-9419.3) */
  const lineMark = useMemo(() => lineMarkOf(phrases), [phrases])
  const learned = useLearned({
    worker: channel.worker,
    onSaved: () => onLearnedRef.current?.(),
    onLearning: (saved: Phrases | null) => onLearningRef.current?.(saved),
    onDrugHole: () => void refreshRef.current(),
    learned: knownLearned,
  })
  const [whyOpen, setWhyOpen] = useState(false)
  const [firstOpen, setFirstOpen] = useState(false)
  /** 이 칸을 연 뒤 [맞아요]로, 또는 [고치기]로 고쳐 저장해 확인한 처음 학습 종류(AC-9305.2) */
  const [confirmedKinds, setConfirmedKinds] = useState<ReadonlySet<string>>(() => new Set())
  /** [고치기]로 연 종류와 그 예시 진료(AC-9305.2): 그 진료의 고친 글을 보냈으면 sent, 그 저장이 되면(memoSave 성공) 확인함으로 적는다 */
  const fixingKind = useRef<{ key: string; visitKey: string; sent: boolean } | null>(null)
  /** 처음 학습 [이걸로]로 비트 메모를 보낸 진료(first-learn-bit AC-9923.3): 그 진료의 학습 띠만 처음 학습 칸에 넘긴다 */
  const usedVisit = useRef<string | null>(null)
  /** 빈칸 단추로 채운 진료(claim-memo-tune AC-9412.3·AC-9404.6): 그 고친 글은 editMemo via 'hole'로 보낸다(학습 셈 없음) */
  const viaHole = useRef(new Set<string>())
  const { askFirst, confirmKinds } = learned
  /** 처음 학습 종류를 확인함으로: 종류 열쇠를 저장하고 이 칸에서도 확인한 것으로 센다(AC-9305.2·AC-9305.3) */
  const confirmKind = useCallback(
    (key: string) => {
      confirmKinds([key])
      setConfirmedKinds((now) => (now.has(key) ? now : new Set(now).add(key)))
    },
    [confirmKinds],
  )
  /** [처음 학습](AC-9305.1): Worker에 종류를 묻고 처음 학습 칸을 연다. 다시 열면 지난 [이걸로] 결과 띠는 넘기지 않는다(first-learn-bit AC-9923.6) */
  const openFirstLearn = useCallback(() => {
    usedVisit.current = null
    askFirst()
    setFirstOpen(true)
  }, [askFirst])
  // 처음 학습 칸이 열린 채 병원 문구(학습)가 바뀌면 종류를 다시 묻는다(first-learn-bit AC-9923.7): 모양의 same·보이는 글이 새 학습에 맞게.
  // 앞 문구를 쥐고 바뀌었을 때만 부른다(여는 때의 묻기와 겹치지 않게). 닫혀 있는 동안 바뀐 것은 쥐기만 한다. 확인·건너뛴 종류는 칸이 쥐고 있어 그대로다
  const askedPhrases = useRef(phrases)
  useEffect(() => {
    if (askedPhrases.current === phrases) return
    askedPhrases.current = phrases
    if (firstOpen) askFirst()
  }, [phrases, firstOpen, askFirst])
  // 한 달을 불러온 뒤 처음 학습을 다시 연다(AC-9305.4)
  const firstAsked = useRef(false)
  useEffect(() => {
    if (!openFirst || firstAsked.current) return
    firstAsked.current = true
    openFirstLearn()
    onFirstOpened?.()
  }, [openFirst, openFirstLearn, onFirstOpened])

  // 저장된 방식이 이 칸이 열린 뒤에 왔으면(읽기가 늦음) 아직 고르지 않았을 때만 그 방식으로 바꾼다(AC-6610.1)
  useEffect(() => {
    if (modeTouched.current || (savedMode !== 'code' && savedMode !== 'date')) return
    setSelection((now) => (now.mode === savedMode ? now : { ...now, mode: savedMode }))
  }, [savedMode])

  /** 고른 조건을 바꾼다. 입력 방식이 바뀌었을 때만 ClaimScreen에 알려 저장하게 한다(AC-6610.2) */
  const changeSelection = (next: InputSelection) => {
    if (next.mode !== selectionRef.current.mode) {
      modeTouched.current = true
      onModeChange?.(next.mode)
    }
    setSelection(next)
  }
  const latestAsk = useRef(0)
  const mounted = useRef(true)
  const asked = useRef(false)
  const starting = useRef(false)
  /** 입력을 시작하려고 설정을 다시 읽는 동안: 새로 쓴 글이 끼어들거나 쓰던 글이 없어지지 않게 칸을 잠근다(memo-write-own AC-19201.3) */
  const [preparing, setPreparing] = useState(false)
  /** [비트에 입력]을 누르기 시작한 때 보인 수. 뗄 때와 다르면 시작하지 않는다(memo-write-own AC-19201.3) */
  const pressedAt = useRef<string | null>(null)

  const onStageRef = useRef(onStage)
  onStageRef.current = onStage
  useEffect(() => {
    onStageRef.current?.(stage)
    return () => onStageRef.current?.('pick')
  }, [stage])

  /**
   * Worker에 처방코드 목록과 안 보는 규칙을 넘긴다(specs/dx-input AC-18501.5). 답이 없는 메시지라 메모를 묻기 · 입력을 시작하기 바로 앞에 늘 보낸다:
   * 통로가 바뀌면 Worker가 이 기능을 끄므로(portChanged) 바뀐 때만 보내면 다시 켜지지 않는다. 옛 도우미면 보내지 않는다
   */
  const tellCodes = useCallback(() => {
    if (canExtra) channel.tell({ type: 'noteCodes', on: true, codes: (codes ?? []).map(({ tpl, ...row }) => (tpl && canMake ? { ...row, tpl } : row)), hide: hiddenRules })
  }, [channel, canExtra, canMake, codes, hiddenRules])
  const tellCodesRef = useRef(tellCodes)
  tellCodesRef.current = tellCodes
  /** 고치는 중인 특정내역 문구를 고른 환자로 채워 본다(specs/dx-input AC-18511.6). 글은 화면에 그리기만 한다 */
  const previewNote = async (row: { code: string; name: string; tpl: string }) => {
    tellCodesRef.current()
    const answer = await channel.ask<NotePreviewAnswer>({ type: 'notePreview', ask: channel.nextAsk(), visitKey: shownKey, ...row })
    return 'who' in answer ? { who: answer.who, text: answer.text } : null
  }
  const refresh = useCallback(async () => {
    tellCodesRef.current()
    const ask = channel.nextAsk()
    latestAsk.current = ask
    const answer = await channel.ask<MemoViewAnswer>({ type: 'memoView', ask, selection: selectionRef.current })
    if (!mounted.current || latestAsk.current !== ask) return
    if (!answer.ok) {
      setViewError(answer.code)
      return
    }
    setViewError(null)
    setView(answer.view)
    // 다녀오는 사이 저장 답을 못 받은 고친 글을 다시 보낸다(통로가 바뀌어 답이 오지 않는다)
    if (!asked.current) {
      asked.current = true
      if (answer.view.table.some((row) => row.unsaved)) channel.tell({ type: 'memoSaveRetry' })
    }
  }, [channel])
  const refreshRef = useRef(refresh)
  refreshRef.current = refresh

  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])

  // 새 학습을 Worker에 넘긴 뒤(phrases가 바뀜)에도 메모를 다시 묻는다: learnRules는 답이 없다(claim-memo-tune AC-9409.1)
  // 처방코드 목록 · 안 보는 규칙이 바뀌어도(tellCodes) 다시 묻는다: 다시 점검하지 않아도 환자 칸이 바뀐다(specs/dx-input AC-18501.5)
  useEffect(() => {
    void refresh()
  }, [refresh, selection, check, phrases, tellCodes])

  useEffect(
    () =>
      channel.onSave((answer) => {
        if (!mounted.current) return
        if (answer.ok) {
          setSaveError(null)
          // [고치기]로 고친 글이 저장됐다: 저절로 학습이 되든 안 되든 그 종류는 확인함이다(AC-9305.2)
          const fix = fixingKind.current
          if (fix?.sent) {
            fixingKind.current = null
            confirmKind(fix.key)
          }
        } else if (answer.blocked) onStoreStuck()
        else setSaveError(answer.code)
        void refreshRef.current()
      }),
    [channel, onStoreStuck, confirmKind],
  )

  useEffect(() => {
    if (!onProgress) return
    return onProgress(({ done, total }) => {
      setProgress({ done, total })
      setStage((now) => (now === 'wait' ? 'run' : now))
    })
  }, [onProgress])

  const drafts = useMemoDrafts((visitKey, text) => {
    // 빈칸 단추 고침은 학습 셈 없이(via hole), 처음 학습 [고치기]로 연 예시 진료의 첫 고침은 바로 학습(via first, claim-memo-tune AC-9403.7)
    const fix = fixingKind.current
    const via = viaHole.current.has(visitKey) ? 'hole' : fix?.visitKey === visitKey && !fix.sent ? 'first' : null
    channel.tell({ type: 'editMemo', visitKey, text, ...(via ? { via } : {}) })
    // 처음 학습 [고치기]로 연 예시 진료의 고친 글을 보냈다(같은 글은 위에서 보내지 않는다): 그 저장이 되면 그 종류를 확인함으로 적는다(AC-9305.2)
    if (fix?.visitKey === visitKey) fix.sent = true
    if (mounted.current) void refreshRef.current()
  })
  if (flushRef) flushRef.current = drafts.flushAll
  const { resetSettled } = drafts
  // 다른 컴퓨터에서 온 것이 있으면(version) 목록을 새로 그리고, 이미 보낸 글이 칸에 남아 새 글을 가리지 않게 놓는다(AC-20604.4). 글 칸에 손이 있는 사람은 받지 않는다
  const shared = useSyncExternalStore(share?.subscribe ?? noShare, share?.snapshot ?? noSnapshot, noSnapshot)
  const seenShare = useRef(shared.version)
  useEffect(() => {
    if (seenShare.current === shared.version) return
    seenShare.current = shared.version
    resetSettled()
    void refreshRef.current()
  }, [shared.version, resetSettled])
  useEffect(() => share?.hold(() => (document.activeElement instanceof HTMLTextAreaElement ? shownRef.current : null)), [share])
  // 새 점검 뒤에는 Worker의 글을 보인다: 이미 보낸 글을 칸이 쥐고 있으면 새 자동 메모 대신 들어가지 않을 옛 글이 보인다(AC-014.11)
  useEffect(() => resetSettled(), [check, resetSettled])

  const keepMemo = useCallback((next: InputResultView | null, bit = keptBit.current) => channel.keepMemo({ result: next, bit }), [channel])
  const keptBit = useRef(kept.current?.bit ?? null)
  const onBitState = useCallback(
    (state: typeof keptBit.current) => {
      keptBit.current = state
      channel.keepMemo({ result: channel.keptMemo()?.result ?? null, bit: state })
    },
    [channel],
  )
  const bit = useBitMemo({
    channel,
    stream,
    load,
    visible,
    loadedAt: view?.bit.has ? loadedAt : null,
    got: view?.bit ?? { has: false, count: 0, period: null },
    onChanged: () => void refreshRef.current(),
    initial: kept.current?.bit ?? null,
    onState: onBitState,
  })

  const readBit = useRef(bit.read)
  readBit.current = bit.read

  const locked = stage === 'wait' || stage === 'run'
  /** 입력 중이거나 입력을 시작하려는 중: 환자 칸 · 입력 방식을 잠근다 */
  const frozen = locked || preparing
  const reading = bit.state.status === 'reading'
  const startBlocked = storeStuck || reading || demo
  useEffect(() => {
    onBitReading?.(reading)
  }, [onBitReading, reading])
  useEffect(() => () => onBitReading?.(false), [onBitReading])
  /** 비트 메모 읽기 중에 도우미가 멈췄다(AC-9315.1, runMemoReload가 번호를 바꾼다) */
  const bitStopped = bit.state.status === 'failed' && bit.state.code === HELPER_STOPPED
  /** 입력 오류, 없으면 비트 메모 읽기 멈춤(AC-9315.1) */
  const shownError = inputError ?? (bitStopped ? HELPER_STOPPED : null)

  /** 입력을 시작하는 단추 하나(AC-018.3·AC-018.16·AC-018.20·AC-018.21) */
  const start = useCallback(
    async (what: InputWhat) => {
      if (demo) return // 체험판은 비트에 넣지 않는다: 입력을 시작하는 길은 모두 여기를 지난다(specs/demo AC-14005.2)
      // 설정을 다시 읽는 사이에 또 누른 것도 막는다: 지나가면 Worker가 거절하고 진행 중인데 busy가 꺼진다
      if (starting.current || channel.inputBusy()) return
      starting.current = true
      setPreparing(true)
      setNotice(false)
      setPhoneEdited(false)
      setInputError(null)
      setUnread(false)
      setDialog(false)
      setEditing(null)
      drafts.flushAll()
      const planned = phoneAlways || share !== null
      if (planned) {
        // 폰은 이어 주는 쪽의 Worker로, 다른 컴퓨터는 제 Worker로 고친다: 화면에서 보던 것을 Worker가 적어 두게 하고 도우미 파일(폰)과 서버(다른 컴퓨터)를 다시 본다. 달라졌으면 startInput이 E-PHONE-CHANGED다.
        // 기다리는 일(설정 다시 읽기)보다 먼저 적는다: 그 사이 저절로 맞춰 바뀐 글도 보던 글과 다른 것이다
        tellCodesRef.current()
        channel.tell({ type: 'inputPlan', what, selection: selectionRef.current })
      }
      const fresh = await checkFresh()
      let failed: string | null = null
      if (planned && fresh && mounted.current) {
        if (phoneAlways) failed = await rereadStore(channel, stream, visible)
        if (failed === null) await share?.sync(visible)
      }
      starting.current = false
      if (mounted.current && (!fresh || failed !== null)) setPreparing(false)
      if (!fresh) return // 설정이 바뀌었다: 띠가 뜨고 [다시 점검] 전까지 보내지 않는다(design.md 6-5)
      if (!mounted.current) return
      if (failed !== null) {
        setUnread(true)
        setInputError(failed)
        return
      }
      tellCodesRef.current()
      const run = channel.nextAsk()
      channel.setInputBusy(true) // 보내는 순간부터다: 그 사이 떠나도 맡긴 결과를 버려야 한다(AC-013.6)
      const { started, finished } = channel.startInput(run, what, selectionRef.current, planned ? { planned: true } : undefined)
      const begin = await started
      if (!begin.ok) channel.setInputBusy(false)
      if (!mounted.current) return
      setPreparing(false)
      if (!begin.ok && begin.code === 'E-PHONE-CHANGED') {
        resetSettled() // 전에 여기서 고친 글이 칸에 남아 폰에서 고친 글을 가리지 않게
        setStage('pick') // 결과 칸에서 눌렀어도 새 글이 보이는 곳으로
        setPhoneEdited(true)
        void refreshRef.current()
        readBit.current() // 폰이 그새 비트에 넣은 글도 새로 읽는다: 여기서 고친 글이 그 글을 바꿔 넣을 수 있게. 읽는 동안은 [비트에 입력]을 누를 수 없다
        return
      }
      if (!begin.ok) {
        setInputError(whileWorking(begin.code))
        return
      }
      setResult(null)
      keepMemo(null)
      setProgress({ done: 0, total: begin.count })
      setStage(begin.askPc ? 'wait' : 'run')
      const end = await finished
      channel.setInputBusy(false)
      if (!mounted.current) return
      await refreshRef.current()
      if (!end.ok) {
        // 입력 중에 도우미가 사라지면 그 자리 멈춤 안내다(AC-9315.1)
        setInputError(whileWorking(end.code))
        setStage('pick')
        return
      }
      if (end.result.status === 'cancelled') {
        setNotice(true)
        setStage('pick')
        return
      }
      setResult(end.result)
      keepMemo(end.result)
      setStage('result')
    },
    [channel, checkFresh, demo, drafts, keepMemo, phoneAlways, resetSettled, share, stream, visible],
  )

  // ── 두 칸 보기: 목록 묶음과 고른 사람(AC-3101.5·AC-3101.6·AC-3101.8). 묶음·차례는 Worker가 정했고 memoSplit이 펼친다
  const targets = view?.targets ?? null
  const groups = targets ? listGroups(targets, show, stayKey) : []
  /** 완료가 "된" 줄(ui-mockb AC-17207.4): 목록이 보이는 동안 미완료에서 완료로 바뀐 사람만. 입력 결과 칸이 목록을 가리는 동안은 목록이 없다 */
  const justDone = useJustDone(stage === 'result' && result ? [] : groups, show)
  /** 지금 고른 사람: 목록에 있으면 그대로, 없으면 맨 위(AC-3101.8). 아직 보기가 없으면 처음 값(focusKey) 그대로다 */
  const shownKey = targets ? keepOrFirst(groups, selectedKey) : selectedKey
  shownRef.current = shownKey
  const shownRow = shownKey === null ? null : (groups.flatMap((group) => group.rows).find((item) => item.key === shownKey) ?? null)

  /** 잠깐 글(복사했고 완료했어요 · 완료가 풀렸어요)과 고치는 칸은 사람을 바꾸면 지운다. 복사 실패는 그 사람에게 남는다(AC-3103.7) */
  const choose = (key: string | null) => {
    if (key === shownKey) return
    moves.current += 1
    setSelectedKey(key)
    setStayKey(key)
    setJustCopied(null)
    setCopiedNote(null)
    setReopened(null)
    setEditing(null)
    learned.clearBand() // 다른 사람을 고르면 띠는 사라진다(학습은 남는다, design.md 5-1절)
  }

  // 새 목록이 와서 고른 사람이 바뀌면(없어져 맨 위로) 그 사람을 고른 것으로 둔다. 보기를 바꾼 뒤 남은 사람은 머물 사람이 된다
  useEffect(() => {
    if (!targets) return
    if (shownKey !== selectedKey) {
      setSelectedKey(shownKey)
      setStayKey(shownKey)
      setJustCopied(null)
      setCopiedNote(null)
      setReopened(null)
      setEditing(null)
    } else if (stayKey !== shownKey) setStayKey(shownKey)
  }, [targets, shownKey, selectedKey, stayKey])

  // 사람이 바뀌면 오른쪽 상세는 맨 위로 간다(AC-3102.1). 같은 사람의 보기를 다시 받을 때는 그대로다
  useEffect(() => {
    if (detailRef.current) detailRef.current.scrollTop = 0
  }, [shownKey])

  /** 사람이 고른다(줄 누름·↑↓·앞뒤 단추). 처음 한 번은 비트 메모를 저절로 읽는다. 입력 중에는 읽지 않는다(AC-3102.5) */
  const pick = (key: string) => {
    if (!picked.current && !locked) {
      picked.current = true
      bit.readOnce()
    }
    choose(key)
  }
  const move = (step: 1 | -1) => {
    if (shownKey === null) return
    const next = neighbor(groups, shownKey, step)
    if (next !== null) pick(next)
  }
  /** [전체 · 미완료 · 완료]: 그 줄만 남긴다. 고른 사람이 남으면 그대로, 아니면 맨 위(AC-3101.5) */
  const changeShow = (next: Show) => {
    setShow(next)
    setStayKey(null)
  }

  /** 우리 메모(고친 글이 있으면 그 글) */
  const textOf = (row: TargetRow) => drafts.valueOf(row.key, row.text)

  /** 우리 메모가 있나: Worker 답보다 먼저 쓴 글이 있으면 메모 없는 사람도 있는 것이다(memo-write-own AC-19201.2). 빈칸뿐인 글은 쓴 것이 아니다 */
  const written = (row: TargetRow, text: string) => row.hasMemo || (text !== row.text && !isBlankTyped(text))

  /** 그 글의 확인 표시: Worker가 준 글 그대로면 Worker 값, 고친 글이면 그 글로 다시 본다(claim-memo-tune AC-9417.5, design.md 12-4) */
  const marked = (row: TargetRow, text: string) => (text === row.text ? row.unfinished : unfinished(text))

  /**
   * 고친 글 반영(칸 밖 누름·Esc·고치는 중 복사, AC-3105.4·claim-memo-tune AC-9417.4·AC-9417.5): 칸을 닫고, 글이 바뀌었으면 Worker에 보낸다.
   * 같은 글이면(줄바꿈 모양만 다른 것도, memo-write-own AC-19201.2) 보내지 않는다. 완료한 사람을 고치면 Worker가 완료를 푼다(AC-2202.1). 그 사람의 상태 줄이 알린다(AC-3104.6).
   * 답은 이제 우리 메모인 글이다
   */
  const reflect = (key: string, before: string, done: boolean, text: string): string => {
    setEditing(null)
    if (sameTyped(text, before)) return before
    drafts.change(key, text)
    drafts.flush(key)
    setJustCopied(null)
    setCopiedNote(null)
    if (done) setReopened(key)
    return text
  }

  /**
   * 복사(완료)(AC-3103.1~AC-3103.4). 확인 창 없이 복사하고, 된 때만 Worker에 그 글을 보내 완료로 둔다. 안 되면 아무것도 보내지 않는다.
   * 결과는 누른 사람에게 붙는다: 그새 다른 사람으로 옮겨도 그 사람의 완료·복사 못 함이다. 복사하는 동안은 또 누를 수 없다.
   * 고치는 칸이 열린 채 누르면(edited) 먼저 고친 글을 반영하고 그 글로 본다: 확인 표시가 남았거나 비었으면 반영만 하고 멈춘다(claim-memo-tune AC-9417.5·AC-9418.4).
   * 복사가 되면 누른 때 보이던 목록의 다음 사람으로 간다. 그새 사람을 옮겼거나 마지막 사람이면 그 자리에 머문다(AC-9418.1·AC-9418.5)
   */
  const copy = async (edited?: string) => {
    const row = shownRow
    if (row === null) return
    const key = row.key
    let text = textOf(row)
    if (edited !== undefined && editing === key && !frozen) {
      text = reflect(key, text, row.done, edited)
    } else if (editing === key) return
    if (copyingRef.current || frozen || storeStuck || settingsStale) return
    if (!canCopy({ ...row, text, hasMemo: written(row, text), unfinished: marked(row, text) })) return
    const next = neighbor(groups, key, 1)
    const at = moves.current
    copyingRef.current = true
    setCopying(key)
    const ok = await copyText(text)
    copyingRef.current = false
    if (ok) {
      drafts.flush(key) // 남은 고친 글이 먼저 간다: Worker는 차례대로 받고 같은 글일 때만 완료한다
      channel.tell({ type: 'memoCopied', visitKey: key, text })
    }
    if (!mounted.current) return
    setCopying(null)
    setCopiedNote((now) => (now?.key === key ? null : now))
    if (ok) {
      setFailed((now) => without(now, key))
      setReopened((now) => (now === key ? null : now))
      void refreshRef.current()
      if (moves.current === at && next !== null) {
        pick(next)
        setCopiedNote({ key: next, name: row.name })
      } else if (shownRef.current === key) setJustCopied(key)
    } else {
      setFailed((now) => new Set(now).add(key))
      setJustCopied((now) => (now === key ? null : now))
    }
  }

  useSplitKeys({ enabled: stage === 'pick' && !dialog && learned.dialog === null && view !== null, onMove: move, onCopy: () => void copy() })

  const batch = targets?.batch ?? []
  /** 메모 없는 사람에게 방금 쓴 글이 아직 새 목록에 없다: 화면의 수가 옛 수다(memo-write-own AC-19201.3) */
  const listLate = targets?.left.some((group) => group.rows.some((item) => !item.hasMemo && written(item, textOf(item)))) ?? false
  const marks = targets?.left.find((group) => group.reason === 'mark')?.rows ?? []
  /** [비트에 입력 (N명)]: 입력할 사람 가운데 완료를 뺀 수(AC-3104.5) */
  const doneCount = batch.filter((item) => item.done).length
  /** 메모 없이 특정내역 · 상병만 넣는 사람도 센다(specs/dx-input AC-18505.3) */
  const extras = targets?.extras
  const batchCount = batch.length - doneCount + (extras?.only.length ?? 0)
  /** 단추와 안내에 보이는 수: 입력할 수 · 바뀌는 메모 수 */
  const shownCounts = `${batchCount}|${targets?.replacing ?? 0}`
  /** 확인 표시가 남아 메모는 빼지만 특정내역 · 상병은 넣는 사람 */
  const markedExtras = marks.filter((item) => extras?.only.includes(item.key)).length

  function press() {
    const seen = pressedAt.current
    pressedAt.current = null
    if (startBlocked || view?.stuck || settingsStale || frozen) return
    drafts.flushAll()
    if (listLate || (seen !== null && seen !== shownCounts)) return // 새 목록의 수가 보인 뒤에 다시 누른다
    if (marks.length > 0) {
      setDialog(true)
      return
    }
    if (batchCount === 0) {
      setFlash((n) => n + 1) // 안내를 다시 보인다
      return
    }
    void start('selection')
  }

  async function saveExcel() {
    if (excelBusy) return
    setExcelBusy(true)
    setExcelError(null)
    const answer = await runInputExcel(channel)
    setExcelBusy(false)
    if (answer.ok) saveFile(answer.bytes, answer.fileName)
    else setExcelError(answer.code)
  }

  const viewFailed = viewError && (
    <div className="flex flex-col items-start gap-2">
      <ClaimError code={viewError} />
      <button type="button" className={ds.button.primarySmall} onClick={onReload}>
        다시 불러오기
      </button>
    </div>
  )
  if (!view || !targets) return viewFailed || <p className="text-small text-muted">메모를 준비하는 중이에요…</p>
  const { stuck, noAsk } = view
  const leftCount = targets.left.reduce((sum, group) => sum + group.rows.length, 0)
  const listCounts = showCounts(targets)
  const replacingText = targets.replacing > 0 ? ` 다른 메모 ${targets.replacing}명은 우리 메모로 바뀌고, 원래 메모는 기록에 남아요.` : ''
  const sideText = demo
    ? '체험판에서는 비트에 넣지 않아요.'
    : storeStuck
      ? '저장이 막혀 있는 동안에는 입력할 수 없어요.'
      : stuck
        ? '쓰다 멈춘 사람을 먼저 확인해 주세요.'
        : settingsStale
          ? '[다시 점검]을 누른 뒤에 눌러 주세요.'
          : `${noAsk ? '누르면 PC 확인 창 없이 바로 시작해요.' : '누르면 PC 화면에 확인 창이 떠요. 거기서 [확인]을 눌러야 들어가요.'}${replacingText}`

  /** 오른쪽 상세 하나(REQ-3105). 우리 메모는 고친 글이 있으면 그 글이다 */
  const detail = (() => {
    if (shownRow === null) return <p className="text-small text-muted">목록에 보여 줄 환자가 없어요.</p>
    const key = shownRow.key
    const text = textOf(shownRow)
    // 고친 글이 Worker 답보다 먼저면 확인 표시도 그 글로 본다(claim-memo-tune AC-9417.5)
    const row: TargetRow = { ...shownRow, text, hasMemo: written(shownRow, text), unfinished: marked(shownRow, text) }
    const place = positionOf(targets, key)
    const tableRow = view.table.find((item) => item.key === key)
    // 글이 비었거나 우리 메모가 없는 사람도 고치는 칸을 연다(AC-3105.2, memo-write-own AC-19201.1). 복사는 canCopy가 빈 글이면 막는다
    const isEditing = editing === key
    const before = row.text
    return (
      <MemoDetail
        key={key}
        row={row}
        group={place?.id ?? 'batch'}
        groupName={place?.name ?? ''}
        position={{ index: place?.index ?? 1, total: place?.total ?? 1 }}
        tableRow={tableRow}
        canPrev={neighbor(groups, key, -1) !== null}
        canNext={neighbor(groups, key, 1) !== null}
        onPrev={() => move(-1)}
        onNext={() => move(1)}
        status={copyStatus({
          row,
          editing: isEditing,
          failed: failed.has(key),
          reopened: reopened === key,
          justCopied: justCopied === key,
          locked: frozen,
          storeStuck,
          stale: settingsStale,
          copiedNext: copiedNote?.key === key,
        })}
        copiedName={copiedNote?.key === key ? copiedNote.name : undefined}
        copying={copying === key}
        failed={failed.has(key)}
        // 고치는 중에는 고친 글로 보므로 확인 표시·빈 글로는 막지 않는다(claim-memo-tune AC-9417.5)
        copyDisabled={frozen || storeStuck || settingsStale || copying !== null || (!isEditing && !canCopy(row))}
        undoDisabled={frozen || storeStuck}
        editing={isEditing}
        locked={frozen}
        reading={reading}
        startBlocked={startBlocked}
        showUnsaved={storeStuck || saveError !== null}
        heldCount={targets.left.find((group) => group.reason === 'held')?.rows.length ?? 0}
        card={<BitMemoCard row={row} state={bit.state} afterEntry={tableRow?.afterEntry ?? false} locked={locked} />}
        extras={
          hasExtra(row.extra) ? (
            <ExtraBoxes
              name={row.name}
              extra={row.extra}
              manual={row.sameDay > 1 || row.foundByPc}
              today={row.date >= todayInKorea()}
              locked={frozen || storeStuck}
              onNote={(code, text) => {
                tellCodesRef.current() // 도우미에 다시 붙은 바로 뒤면 Worker가 이 기능을 꺼 두었다: 쓴 글을 버리지 않게 먼저 켠다
                channel.tell({ type: 'noteEdit', visitKey: key, code, text })
                void refreshRef.current()
              }}
              onRemake={(code) => {
                tellCodesRef.current()
                channel.tell({ type: 'noteRemake', visitKey: key, code })
                void refreshRef.current()
              }}
              onPick={(code, on) => {
                tellCodesRef.current()
                channel.tell({ type: 'dxPick', visitKey: key, code, on })
                return refreshRef.current()
              }}
            />
          ) : undefined
        }
        canAppend={canAppend}
        onCopy={(edited) => void copy(edited)}
        onUndone={() => {
          if (frozen || storeStuck) return
          channel.tell({ type: 'memoUndone', visitKey: key })
          setJustCopied(null)
          setCopiedNote(null)
          void refreshRef.current()
        }}
        onEdit={() => {
          moves.current += 1 // 앞 복사가 끝나도 저절로 다음 사람으로 가지 않는다: 쓰던 글이 없어진다(memo-write-own AC-19201.2)
          setEditing(key)
          setJustCopied(null)
          setCopiedNote(null)
        }}
        onEditDone={(edited) => reflect(key, before, row.done, edited)}
        onApprove={(approved) => {
          channel.tell({ type: 'memoApprove', visitKey: key, approved })
          void refreshRef.current()
        }}
        onHeldRetry={() => void start('held')}
        mark={lineMark}
        onFill={(text) => {
          // 빈칸 후보 단추(AC-9307.3·AC-9412.3)·빈칸 [빼기](AC-9419.4): 고치는 칸 저장과 같은 길(고친 글)로 보내고 via 'hole'을 붙인다(학습 셈 없음, AC-9404.6)
          if (frozen || text === before) return
          viaHole.current.add(key)
          drafts.change(key, text)
          drafts.flush(key)
          viaHole.current.delete(key)
          setJustCopied(null)
          setCopiedNote(null)
          if (row.done) setReopened(key)
        }}
        onDrug={(pick) => {
          // [약 확인: 이름](AC-9413.2·AC-9413.3): 이 메모만 Worker가 다시 만들어 저장한다. 답이 오면 메모를 다시 묻고 '약 앞으로도'를 묻는다
          if (frozen) return
          learned.drug(key, pick)
          setJustCopied(null)
          setCopiedNote(null)
          if (row.done) setReopened(key)
        }}
        onWhy={() => setWhyOpen((now) => !now)}
        why={whyOpen ? <WhyTable lines={whyLinesOf(row, phrases)} /> : undefined}
        learnBand={
          (learned.band && learned.band.visitKey === key) || (learned.drugBand && learned.drugBand.visitKey === key) ? (
            <>
              {learned.band && learned.band.visitKey === key && (
                <LearnBandView
                  band={learned.band}
                  onOnce={() => void learned.once()}
                  onConditions={() => learned.openDialog(key)}
                  onRetry={() => void learned.retry()}
                  onStyleAll={(index) => void learned.styleAll(index)}
                  onStyleLine={(index) => learned.styleLine(index)}
                  onStyleSkip={(index) => learned.styleSkip(index)}
                  onAskAlways={() => void learned.askAlways()}
                  onAskOnce={learned.askOnce}
                />
              )}
              {learned.drugBand && learned.drugBand.visitKey === key && <DrugBandView band={learned.drugBand} onAlways={() => void learned.drugAlways()} onOnce={learned.drugOnce} />}
            </>
          ) : undefined
        }
      />
    )
  })()

  const hand = handText(view.handStats)
  const first = firstOpen ? learned.first : null
  /** 학습 창 칩의 함께 한 다른 시술 이름: 그 진료 처방의 짧은 이름(없으면 처방명) */
  const dialogRow = learned.dialog ? (groups.flatMap((group) => group.rows).find((item) => item.key === learned.dialog!.draft.visitKey) ?? null) : null
  const dialogNames = Object.fromEntries((dialogRow?.rxRows ?? []).map((item) => [item.code, item.short.trim() || item.name]))

  return (
    // data-wide-page(claim-memo-fit AC-4801.1): 이 칸이 있는 동안 앱 틀(AppShell·TabBar)이 1024px 이상에서 1280 폭 제한을 푼다
    <div data-wide-page="" className="flex flex-col gap-3">
      {autoBand}
      {viewFailed}
      {view.defaultPhrases && !hideDefaultBand && (
        // 병원 문구가 없어 기본 문구로 만들었다(AC-9310.1): 잠그지 않고 메모 단계 위에 파란 띠
        <div role="status" className="flex flex-wrap items-center gap-2 rounded-control bg-accent-soft px-4 py-3">
          <p className="text-small text-ink">아직 우리 병원 문구가 없어 기본 문구로 만들었어요. 처음 학습을 하면 우리 병원 메모 모양에 맞춰져요.</p>
          <span className="flex-1" />
          <button type="button" className={ds.button.primarySmall} disabled={locked} onClick={openFirstLearn}>
            처음 학습
          </button>
          <Link href="/settings?ptab=basic" className={ds.button.secondarySmall}>
            병원 문구 설정
          </Link>
        </div>
      )}
      {noAsk && (
        <div role="status" className={BAND}>
          <b className="text-small font-semibold text-ink">묻지 않기 켜짐: PC 확인 창 없이 바로 시작해요</b>
          <span className="text-small text-ink-2">[비트에 입력]을 누르면 아래 목록 그대로 들어가요. [바꾸지 않기]를 누른 사람과 확인 표시가 남은 메모는 넣지 않아요. 끄려면 청구 창을 닫았다가 다시 여세요.</span>
        </div>
      )}
      {phoneEdited && (
        <div role="status" className={BAND}>
          <span className="text-small text-ink">{share ? EDITED_ELSEWHERE : PHONE_EDITED}</span>
        </div>
      )}
      {shared.failed && (
        <div role="status" className={BAND}>
          <span className="text-small text-ink">{NOT_SHARED}</span>
        </div>
      )}
      {notice && (
        <div role="status" className="flex flex-col gap-1 rounded-control border border-line bg-surface px-4 py-3">
          <b className="text-small font-semibold text-ink">입력하지 않았어요</b>
          <span className="text-small text-ink-2">비트에는 아무것도 들어가지 않았어요.</span>
        </div>
      )}
      {shownError && (
        <div className="flex flex-col items-start gap-2">
          <ClaimError code={shownError} />
          <div className="flex flex-wrap items-center gap-2">
            {(shownError === 'E-CLAIM-PARTIAL' || shownError === HELPER_STOPPED || unread) && (
              <button type="button" className={ds.button.primarySmall} onClick={onReload}>
                다시 불러오기
              </button>
            )}
            <SetupLink code={shownError} />
          </div>
        </div>
      )}
      {saveError && (
        <div className="flex flex-col items-start gap-2">
          <ClaimError code={saveError} />
          <button type="button" className={ds.button.primarySmall} onClick={() => channel.tell({ type: 'memoSaveRetry' })}>
            다시 저장
          </button>
        </div>
      )}
      {stuck && !locked && <StuckBand stuck={stuck} blocked={startBlocked} reading={reading} onContinue={() => void start('continueStuck')} onByHand={() => void start('byHand')} onLoad={() => stuck.loadRange && onLoadRange(stuck.loadRange)} />}
      {locked && (
        <section role="status" aria-label="입력 진행" className={`${ds.panel} flex flex-col gap-2 p-4`}>
          <div>
            <span className={ds.chip.accent}>{stage === 'wait' ? '확인 기다리는 중' : '입력 중'}</span>
          </div>
          {stage === 'wait' && <p className="text-subtitle font-semibold text-ink">PC 화면의 확인 창에서 [확인]을 눌러 주세요</p>}
          <p className="text-title font-semibold text-ink tabular-nums">
            {progress.done} / {progress.total}명
          </p>
          {stage === 'wait' && <p className={ds.help}>{WAIT_NOTE}</p>}
          <p className={ds.help}>{LEAVE_NOTE}</p>
        </section>
      )}
      {stage === 'result' && result ? (
        <InputResults
          // 그새 다른 컴퓨터에서 넣은 사람은 [다시 하기]에서 빠진다(claim-share AC-20604.8)
          result={view?.retry !== undefined && view.retry < result.retry ? { ...result, retry: view.retry } : result}
          busy={startBlocked}
          excelBusy={excelBusy}
          excelError={excelError}
          onRetry={() => void start('retry')}
          onResume={() => void start('resume')}
          onBack={() => {
            setResult(null)
            keepMemo(null)
            setStage('pick')
            void refreshRef.current()
          }}
          onExcel={() => void saveExcel()}
          onDates={() => onDates?.()}
        />
      ) : (
        <>
          {/* 위 도구 줄(AC-3106.1): 첫 줄 요약 · [비트 메모 전체 불러오기] · 흰 [비트에 입력 (N명)], 그 아래 입력 방식 한 줄.
              시안 B(ui-mockb AC-17207.4, 시안 .review-top): 강조 바탕 카드(data-featured)이고 맨 앞에 진행 고리(완료 수 / 전체). 모두 완료면 data-done 빛.
              표시만 달고 움직임은 globals.css가 돌린다. 빛이 카드 밖으로 번지지 않게 overflow-clip(안에 떠 있는 창은 없다) */}
          <section
            aria-label="입력 도구"
            data-featured=""
            data-done={listCounts.all > 0 && listCounts.todo === 0 ? '' : undefined}
            className={`${ds.panel} flex flex-col gap-2 overflow-clip px-5.75 py-3`}
          >
            <div className="flex min-w-0 flex-wrap items-start gap-x-3 gap-y-2">
              <ProgressRing done={listCounts.done} all={listCounts.all} />
              <p className="self-center text-small text-ink-2">
                <b className="text-subtitle font-semibold text-ink">{batch.length}명</b> 입력해요 · 그중{' '}
                <span className="inline-flex items-center gap-0.5 font-semibold text-positive">
                  <Icon name="check" size={12} />
                  완료 {doneCount}명
                </span>{' '}
                · 빠지는 사람 {leftCount}명
              </p>
              {hand && <span className={`${ds.chip.accent} self-center not-print:max-md:shrink not-print:max-md:whitespace-normal`}>{hand}</span>}
              <span className="flex-1" />
              {extras && extras.notes + extras.dx > 0 && (
                <p className="self-center text-small font-medium text-ink">
                  특정내역 {extras.notes}명 · 상병 {extras.dx}명
                </p>
              )}
              {/* 단추 아래 선은 예전 입력 방식 칸 안에서 나누던 것이라 도구 줄에서는 뺀다 */}
              <div className="min-w-0 *:border-b-0 *:pb-0">
                <BitMemoButton state={bit.state} blocked={locked} onRead={bit.read} />
              </div>
              {stage === 'pick' && (
                <button type="button" className={ds.button.secondary} onClick={openFirstLearn}>
                  처음 학습
                </button>
              )}
              {stage === 'pick' && (
                <button type="button" className={ds.button.secondary} disabled={startBlocked || stuck !== null || settingsStale} aria-disabled={batchCount === 0 || undefined} onPointerDown={() => (pressedAt.current = shownCounts)} onKeyDown={() => (pressedAt.current = null)} onClick={press}>
                  비트에 입력 ({batchCount}명)
                </button>
              )}
            </div>
            {stage === 'pick' && <p className="text-right text-small text-ink-2 max-md:text-left">{sideText}</p>}
            {stage === 'pick' && flash > 0 && batchCount === 0 && targets.problem && (
              <p key={flash} role="status" className="text-small font-medium text-ink">
                {targets.problem}
              </p>
            )}
            <InputMode visible={visible} selection={selection} onSelection={changeSelection} problem={targets.problem} chips={targets.chips} typedOverChip={targets.typedOverChip} locked={frozen} />
          </section>
          {noteCodes && (
            <NoteCodesPanel
              codes={noteCodes.codes}
              failed={noteCodes.failed}
              suggest={view.noteSuggest ?? []}
              oldHelper={!canExtra}
              oldForMade={canExtra && !canMake}
              previewFor={shownKey}
              onPut={noteCodes.put}
              onDrop={noteCodes.drop}
              onRetry={noteCodes.retry}
              {...(canExtra ? { onPreview: previewNote } : {})}
            />
          )}
          {first && (
            <FirstLearn
              total={first.total}
              kinds={first.kinds}
              confirmed={confirmedKinds}
              short={first.total === 0 || diffDays(visible.from, visible.to) + 1 < MONTH_HINT_DAYS}
              onRight={(kind) => confirmKind(kind.key)}
              onFix={(kind) => {
                // 그 예시 진료를 골라 고치기 칸을 연다. 고쳐 저장하면 저절로 학습 띠가 뜨고, 그 저장이 되면 이 종류를 확인함으로 적는다(AC-9305.2)
                fixingKind.current = { key: kind.key, visitKey: kind.example.visitKey, sent: false }
                setFirstOpen(false)
                pick(kind.example.visitKey)
                setEditing(kind.example.visitKey)
              }}
              onStop={() => {
                // [그만]: 칸을 닫고 [이걸로] 결과 띠도 넘기지 않는다(first-learn-bit AC-9923.6)
                usedVisit.current = null
                setFirstOpen(false)
                learned.closeFirst()
              }}
              onLoadMonth={() => onLoadMonth?.()}
              onUse={(kind, shape) => {
                // [이걸로](first-learn-bit AC-9923.1·AC-9923.2): 지금 메모와 같은 모양이면 [맞아요]와 같다(보낼 글이 없다).
                // 아니면 그 진료의 메모를 비트 메모로 [고치기] 한 것과 같은 바로 학습(via first, AC-9403.7)이다. 칸은 닫지 않고,
                // 그 저장이 되면(memoSave 성공) 위 onSave가 이 종류를 확인함으로 적는다. 비트 메모 글은 Worker로만 간다(AC-9923.4)
                if (shape.same) {
                  confirmKind(kind.key)
                  return
                }
                if (locked) return
                fixingKind.current = { key: kind.key, visitKey: shape.visitKey, sent: true }
                usedVisit.current = shape.visitKey
                channel.tell({ type: 'editMemo', visitKey: shape.visitKey, text: shape.text, via: 'first' })
                void refreshRef.current()
              }}
              used={firstUseOf(learned.band, usedVisit.current)}
              onRetry={() => void learned.retry()}
              // 물음 단추는 메모 칸 학습 띠의 그 단추와 같다(first-learn-bit AC-9923.3). 입력 중이면 [이걸로]를 막는다(AC-9923.5)
              onStyleAll={(index) => void learned.styleAll(index)}
              onStyleLine={(index) => learned.styleLine(index)}
              onStyleSkip={(index) => learned.styleSkip(index)}
              locked={locked}
            />
          )}
          {/* 두 칸(AC-3101.1): lg(64rem) 이상 나란히(왼쪽 272px, claim-memo-fit AC-4802.1)이고 잰 높이(없으면 class의 예전 높이), 좁으면 위아래(목록 화면 높이 40%까지). 각자 스크롤된다 */}
          <div ref={splitRef} className={SPLIT} style={fitHeight === undefined ? undefined : { height: fitHeight }}>
            <div className="flex min-h-0 min-w-0 flex-col border-line max-lg:max-h-[40dvh] max-lg:border-b lg:border-r">
              {/* 맞춘 높이를 주면 높이가 맞춰진 뒤 고른 줄이 보이게 목록을 한 번 더 움직인다(AC-3101.4: 점검 결과에서 온 아래쪽 사람이 숨지 않는다) */}
              <MemoList groups={groups} counts={listCounts} show={show} selectedKey={shownKey} failed={failed} fresh={justDone} empty={targets.problem ?? EMPTY[show]} fitHeight={fitHeight} onShow={changeShow} onPick={pick} />
            </div>
            {/* lg 이상은 세로 flex라 상세(머리 한 줄 + 세 칸)가 이 높이를 채우고 칸마다 스크롤된다. 넘치면 예전처럼 이 칸이 스크롤된다(AC-4803.7) */}
            <section ref={detailRef} aria-label="고른 환자 메모" className="min-h-0 min-w-0 overflow-y-auto overscroll-contain px-5 py-4 max-md:px-4 lg:flex lg:flex-col lg:py-3">
              {detail}
            </section>
          </div>
        </>
      )}
      {learned.dialog && (
        <LearnDialog
          key={learned.dialog.draft.visitKey}
          draft={learned.dialog.draft}
          saving={learned.dialog.saving}
          error={learned.dialog.error}
          names={dialogNames}
          onCancel={learned.closeDialog}
          onSave={(save) => void learned.saveDialog(save)}
        />
      )}
      {dialog && (
        <div className={`fixed inset-0 z-30 flex items-center justify-center ${ds.tone.scrim} p-4`} onKeyDown={(event) => event.key === 'Escape' && setDialog(false)}>
          <div role="dialog" aria-modal="true" aria-labelledby="mark-title" className={`${ds.layer} flex w-100 max-w-full flex-col gap-2 p-6`}>
            <h3 id="mark-title" className="text-subtitle font-semibold text-ink">
              메모에 확인 표시가 남은 사람이 {marks.length}명 있어요
            </h3>
            <p className="text-small text-ink-2">
              {marks
                .slice(0, 8)
                .map((row) => row.name)
                .join(', ')}
              {marks.length > 8 ? ` 외 ${marks.length - 8}명` : ''}
            </p>
            <p className={ds.help}>메모에 확인 표시가 남아 있으면 비트에 넣지 않아요. 고치면 다시 들어가요.</p>
            {markedExtras > 0 && <p className="text-small font-medium text-ink">이 가운데 {markedExtras}명에게는 특정내역 · 상병만 넣어요.</p>}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              {batchCount > 0 && (
                <button type="button" autoFocus className={ds.button.primary} onClick={() => void start('selection')}>
                  {markedExtras > 0 ? '메모는 ' : ''}빼고 {batchCount}명 입력
                </button>
              )}
              <button
                type="button"
                autoFocus={batchCount === 0}
                className={ds.button.secondary}
                onClick={() => {
                  setDialog(false)
                  // 첫 사람을 골라 그 사람의 고치는 칸을 연다(AC-3107.1)
                  const first = marks[0]?.key
                  if (first === undefined) return
                  choose(first)
                  setEditing(first)
                }}
              >
                먼저 고치기
              </button>
              <button type="button" className={ds.button.secondary} onClick={() => setDialog(false)}>
                닫기
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
