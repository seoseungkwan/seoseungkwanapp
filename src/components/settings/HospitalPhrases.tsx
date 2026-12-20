'use client'

import Link from 'next/link'
import { useCallback, useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { useViewing, ViewWritable, WriteOnly } from '@/components/shell/viewing'
import { useRxCatalog } from '@/components/stats/useRxCatalog'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import { josa } from '@/lib/calendar/josa'
import { fieldPlace, neutralPhrases, overLearnLimit, personalHit, validatePhrases, type LearnRule, type LearnWait, type PhraseDiffRow, type PhraseError, type Phrases, type PhraseTab } from '@/lib/precheck/memo'
import { emptyState } from '@/lib/precheck/memo/autoState'
import { adminSavePhrases, readHospitalSettings, startHospitalSettings, writeHospitalSettings } from '@/lib/storage/claimSettings'
import { answerMemoAsk, markMemoAutoSeen, readMemoAuto, resetMemoAuto, revertMemoAuto, setMemoAutoOn, type MemoAutoResult } from '@/lib/storage/memoAuto'
import { readMemoBook } from '@/lib/storage/memoBook'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { MemoAutoState } from '@/types/memoAuto'
import { buildCodeRows } from './codeCatalog'
import { AutoTab, type AutoAnswerOutcome, type AutoLoad, type AutoRevertOutcome } from './phrases/AutoTab'
import { BasicTab } from './phrases/BasicTab'
import { BookTab, type BookState } from './phrases/BookTab'
import { CodesTab, undecidedCodes } from './phrases/CodesTab'
import { ExamplesTab, firstExamples, type ExampleDraft, type ExampleRun } from './phrases/ExamplesTab'
import { ErrorList } from './phrases/fields'
import { LearnTab } from './phrases/LearnTab'
import { withPhraseChanges } from './phrases/merge'
import { ProcTab } from './phrases/ProcTab'
import { ReasonTab } from './phrases/ReasonTab'
import { RulesTab } from './phrases/RulesTab'
import { SaveDiff } from './phrases/SaveDiff'
import { learnAwake, saveDiffRows } from './phrases/saveDiffRows'
import { TryTab } from './phrases/TryTab'
import { TRY_CHART, TRY_RX, type TryText } from './phrases/tryVisit'
import { WordsTab } from './phrases/WordsTab'
import { ReadOnlyFields } from './ReadOnlyFields'

// 설정의 '병원 문구' 칸(AC-018.7·AC-018.18·AC-018.19, memo-settings REQ-3007·시안 docs/mockups/memo-settings). 저장하는 값의 모양은 AC-014.3 + memoRules 그대로다(묶음은 화면 배치일 뿐이다).
// 묶음 단추 여섯 개(기본 · 시술별 문구와 약 · 처방코드 · 표기 규칙 · 사유 문장 · 메모 시험)와 아래 저장 줄 하나. 고치는 값(draft)·읽은 값(opened)·저장·비교 상태는 여기 하나에 둔다.
// [저장]은 바로 쓰지 않고 바뀐 부분 표를 보인 뒤 [이대로 저장]에 쓴다(AC-3007.5). 쓸 때는 고친 칸만 그때 읽은 값에 얹는다(AC-3007.6).
// 처방코드 묶음의 목록은 통계에 저장된 날별 처방(집계)을 찾기 목록과 같은 길(useRxCatalog)로 한 번 읽어 만든다. 메모 시험 글은 화면 상태에만 둔다(AC-3007.4).
// 병원 설정 줄이 없거나 검사를 지나지 못하면 잠금 칸이고 저장 단추가 없다(AC-018.18). 잠금 칸은 파란 안내 + [처음 질문 하기](/settings/first-run)·[기본 문구로 바로 시작](중립 기본 문구로
// 줄을 만들고 다시 읽는다)이다(clinic-profile AC-6607.1·AC-6607.2, design.md 9절). Worker 답 없이 같은 판단을 한다. 환자 자료가 오지 않는다.
// 묶음 '차트 줄임말'(chartWords, AC-6612.1)은 '메모 시험' 앞에 있다. 숨어 있던 칸(AC-6613)은 사유 문장·시술별 문구와 약 묶음에 있다.
// 묶음 '예시로 만들기'(memo-examples REQ-16503, '차트 줄임말' 뒤): 예시 글과 마지막 만들기 결과는 여기 화면 메모리에만 둔다(묶음을 옮겨도 남고, 화면을 떠나면 사라진다 —
// 저장 · 서버 · 브라우저 저장소에 넣지 않는다, AC-16503.4). 만든 설정은 초안(draft)만 바꾸고 같은 [저장] → 바뀐 부분 표로 저장한다. [되돌리기]는 만들기 전 초안으로 돌린다
// 보는 중(admin-view AC-8011.3, 관리자가 다른 의원을 읽기만)에는 [처음 질문 다시 하기]·[처음 질문 하기]·[기본 문구로 바로 시작]을 그리지 않는다(WriteOnly).
// memo-book(AC-10505.1·AC-10505.2, ADR-070): 보는 중에도 묶음 단추 · 묶음 판 · 바뀐 부분 · 오류 · 저장 줄은 ViewWritable 안이라 열려 있고(머리의 '처음 질문 다시 하기'는 밖이라 숨긴 채),
// 묶음 위에 관리자 안내 칸이 있다. [이대로 저장]은 같은 저장 순서(검사 · 다시 읽기 · 고친 칸만 얹기 · 한도 · 개인정보)를 거친 뒤 쓰기만 갈린다 —
// 보는 중이면 정의자 함수 admin_save_hospital_phrases(adminSavePhrases, 그 의원 phrases만), 아니면 지금 writeHospitalSettings. 바뀐 부분 제목 · 성공 글만 보는 중 글이다
// 묶음 '지난 메모'(memo-book AC-10504, 끝 묶음): 읽기가 끝나면 readMemoBook을 한 번 읽어(보는 중이면 그 의원 장) 묶음 수 칩과 BookTab에 준다.
// [이 코드 문구 고치기]는 처방코드 묶음을 그 코드 찾기로 연다(find, 다른 묶음을 고르면 비운다)
// 묶음 '학습'(claim-learn AC-9304.1, '메모 시험' 뒤): 학습 목록을 draft에서 켜고 끄고 고치고 지운다. 저장은 같은 [저장] → 바뀐 부분 표이고,
// 쓸 때는 내가 고친·지운 학습만 그때 읽은 학습 목록에 얹는다(다른 PC가 더한 학습·센 남은 확인은 남는다). 학습이 한도를 넘으면 쓰지 않고 학습 묶음을 연다(AC-9304.3).
// claim-memo-tune(design.md 7-2절): 고친 학습도 마지막 쓴 날·잇달아 고침은 그때 서버 값이고, 꺼져 보이던 학습을 켠 것만 내 값이다. 후보는 내가 지운 것만 지운다.
// 바뀐 부분 표와 얹기는 오늘로 90일 쉼을 본다(쉬던 학습을 켜면 바뀐 것이다). 표기 규칙의 레벨 글자 붙여 쓰기(TPL.levelTight)는 다른 TPL 칸처럼 얹는다
// 학습 묶음 맨 위의 저절로 학습 칸(memoRules.autoLearn, design.md 11-6절)은 다른 memoRules 칸처럼 칸마다 얹고, 그 칸의 오류는 학습 묶음에 보인다
// 주소로 열기(AC-9306.2, open): 읽기가 끝나면 그 묶음을 열고, 칸(why.ts fieldPlace의 칸 이름과 같은 이름표)으로 내려가 2초 강조한다.
// 학습이면 학습 묶음의 그 학습 줄, 칸을 못 찾거나 칸이 없으면 묶음으로만 내려간다. 주소 값은 SettingsPage의 phraseOpenOf가 정해진 키만 골라 준다
// 학습의 글 칸(이름·줄 틀·새 문장·앞 줄 틀·차트에 쓴 말)에 전화·주민번호·메일 모양이 있으면(AC-9301.5) [저장]은 바뀐 부분 표로 가지 않고
// 학습 묶음의 그 학습 줄을 강조하며 E-LEARN-PERSONAL 오류 칸이다(이 화면에는 진료가 없어 환자 이름·차트번호 목록 없이 글 모양만 본다)
// 묶음 '저절로 바뀐 것'(memo-auto REQ-10713, design.md 11-4, 끝 묶음): 읽기가 끝나면 readMemoAuto를 한 번 읽어(보는 중이면 그 의원 줄) '새 n' 칩과 AutoTab에 준다.
// 자기 의원 줄 모양이 틀리면 resetMemoAuto로 다시 쓴 줄, 보는 중 깨진 줄 · 읽기 실패는 오류 카드. 자기 의원이 이 묶음을 열면 안 본 바뀜을 본 것으로 적는다(보는 중은 적지 않음).
// 이 묶음의 켜고 끄기 · [되돌리기] · 물음 답은 누르면 바로 저장이라 아래 저장 줄을 그리지 않는다. 되돌리기 · 답이 되면 받은 병원 문구로 칸 값을 바꾸되
// 아직 저장 안 한 다른 칸 고침은 얹어 남긴다(withAllChanges). [저장]은 저장 전 설정을 before로 넘겨 사람이 정한 칸을 적는다(AC-10713.8)

type Load = { kind: 'loading' } | { kind: 'failed' } | { kind: 'blocked' } | { kind: 'ready' }
type Tab = PhraseTab

/** 주소로 열 병원 문구 자리(AC-9306.2): 묶음 키 + 칸 키(fieldPlace가 아는 칸) 또는 학습 번호 */
export type PhraseOpen = { tab: PhraseTab; field?: string; learn?: string }

/** 묶음 단추. 이름은 why.ts PHRASE_TAB_LABELS와 같다(phrases/fieldPlace.test.ts가 본다) */
export const TABS: readonly { key: Tab; label: string }[] = [
  { key: 'basic', label: '기본' },
  { key: 'proc', label: '시술별 문구와 약' },
  { key: 'codes', label: '처방코드' },
  { key: 'rules', label: '표기 규칙' },
  { key: 'reason', label: '사유 문장' },
  { key: 'words', label: '차트 줄임말' },
  { key: 'examples', label: '예시로 만들기' },
  { key: 'try', label: '메모 시험' },
  { key: 'learn', label: '학습' },
  { key: 'book', label: '지난 메모' },
  { key: 'auto', label: '저절로 바뀐 것' },
]

const BASIC_KEYS = ['mark', 'sideStyle', 'cartilageSideLang', 'levelSep', 'lineJoin', 'drugWrap', 'drugUnit', 'drugQty']
const PROC_KEYS = ['main', 'mainCentral', 'mainCentralCodes', 'mainPeripheral', 'mainPeripheralCodes', 'joinSameFrame', 'cpb', 'snb', 'icnb', 'ara', 'klg', 'iaAra', 'iaEtc', 'ts', 'byProc', 'byRegion', 'fixedPhrases']
// siteWords·tsEach: 부위로 알아볼 차트 말·건초내주사 부위마다 한 줄(claim-memo-tune AC-9420.13)
const RULE_KEYS = ['sideMode', 'sideSpread', 'splitCpb', 'splitSnb', 'splitEach', 'kneeSetSkipIa', 'rename', 'sideByCode', 'siteNames', 'levelTight', 'siteWords', 'tsEach']
const REASON_KEYS = ['itv', 'ia2', 'intervalDays', 'intervalCodes', 'twoSiteRules', 'reasonPriority']
/** 처음 질문 화면(spec clinic-profile design.md 16절) */
const FIRST_RUN_HREF = '/settings/first-run'

/** 틀린 칸이 있는 묶음. 화면에 칸이 없는 경로면 null(아래 요약에 글로 보인다) */
function tabOf(path: string): Tab | null {
  const [head, key] = path.split('.')
  if (head === 'TPL') {
    if (BASIC_KEYS.includes(key)) return 'basic'
    if (PROC_KEYS.includes(key)) return 'proc'
    if (RULE_KEYS.includes(key)) return 'rules'
    if (REASON_KEYS.includes(key)) return 'reason'
    return null
  }
  if (head === 'procedureDrugs' || path === 'memoRules.singleOwnerDrug') return 'proc'
  if (head === 'CODEMAP' || head === 'CODEMAP_DEL' || key === 'order') return 'codes'
  if (path === 'memoRules.autoLearn') return 'learn' // 저절로 학습 칸은 학습 묶음 맨 위다(claim-memo-tune AC-9415.2)
  if (head === 'memoRules') return 'rules'
  if (head === 'chartWords') return 'words'
  if (head === 'learned' || head === 'learnWait') return 'learn'
  return null
}

const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b)
const sameWords = (a: Phrases['chartWords'], b: Phrases['chartWords']) => same(a ?? [], b ?? [])

/** 학습 칸 하나를 now 값으로: now에 없으면 칸을 지운다(검사는 칸이 있으면 모양을 본다) */
function takeField<K extends 'used' | 'miss' | 'off'>(rule: LearnRule, key: K, from: LearnRule) {
  if (from[key] === undefined) delete rule[key]
  else rule[key] = from[key]
}

/**
 * 내가 고친 학습 하나를 now에 얹은 값(claim-memo-tune design.md 7-2절): 남은 확인·마지막 쓴 날·잇달아 고침은 now 값(청구 화면이 센다).
 * 꺼져 보이던 학습을 켠 것(다시 켬, 쉼 포함)만 내 마지막 쓴 날·잇달아 고침·꺼진 까닭을 쓴다. 그 밖에 꺼 둔 학습의 꺼진 까닭은 now 값, 켠 학습은 까닭이 없다
 */
function mineOver(nowRule: LearnRule, was: LearnRule, mine: LearnRule, today: string): LearnRule {
  const next: LearnRule = { ...mine, left: nowRule.left }
  if (!learnAwake(was, today) && learnAwake(mine, today)) return next
  takeField(next, 'used', nowRule)
  takeField(next, 'miss', nowRule)
  if (next.on) delete next.off
  else takeField(next, 'off', nowRule)
  return next
}

/**
 * 학습 목록: before → after로 내가 고친·지운·더한 학습만 now에 얹는다(학습 번호마다, 고친 학습은 mineOver).
 * 고치지 않은 학습과 그사이 다른 PC가 더한 학습은 now 그대로다. 고친 것이 없으면 now 그대로(칸이 없으면 없는 채로)
 */
function withLearnedChanges(now: readonly LearnRule[] | undefined, before: readonly LearnRule[], after: readonly LearnRule[], today: string): LearnRule[] | undefined {
  if (same(before, after)) return now ? [...now] : undefined
  // 학습 번호 → 그때 읽은 학습. 내가 손대지 않은 학습(was에 없음 = 그사이 더한 학습, 또는 was와 같음)은 now 값 그대로 남는다
  const was = new Map(before.map((rule) => [rule.id, rule]))
  const will = new Map(after.map((rule) => [rule.id, rule]))
  const kept = (now ?? []).flatMap((rule): LearnRule[] => {
    const read = was.get(rule.id)
    if (!read) return [rule]
    const mine = will.get(rule.id)
    if (!mine) return []
    return same(read, mine) ? [rule] : [mineOver(rule, read, mine, today)]
  })
  const added = after.filter((rule) => !was.has(rule.id) && !kept.some((other) => other.id === rule.id))
  return [...kept, ...added]
}

/** 후보 목록(AC-9403.8): 내가 지운 후보만 now에서 뺀다. 그사이 다른 PC가 더하거나 지운 후보는 now 그대로(칸이 없으면 없는 채로) */
function withWaitChanges(now: readonly LearnWait[] | undefined, before: readonly LearnWait[], after: readonly LearnWait[]): LearnWait[] | undefined {
  const gone = new Set(before.filter((wait) => !after.some((other) => other.id === wait.id)).map((wait) => wait.id))
  if (gone.size === 0) return now ? [...now] : undefined
  return (now ?? []).filter((wait) => !gone.has(wait.id))
}

/** 글 칸에 개인정보 모양(전화·주민번호·메일, AC-9301.5)이 든 첫 학습의 번호. 없으면 null */
function personalLearn(learned: readonly LearnRule[] | undefined): string | null {
  const hit = (learned ?? []).find((rule) => [rule.name, rule.from, rule.to, rule.after, ...rule.when.chartWords].some((value) => personalHit(value, [])))
  return hit ? hit.id : null
}

/** withPhraseChanges(원래 칸만 얹는다)에 차트 줄임말 표·학습 목록·후보 목록을 더한다: before → after로 고쳤으면 내 표, 아니면 now의 표 그대로(다른 PC가 적은 줄이 남는다) */
function withAllChanges(now: Phrases, before: Phrases, after: Phrases, today: string): Phrases {
  const merged = withPhraseChanges(now, before, after)
  const withWords = sameWords(before.chartWords, after.chartWords) ? merged : { ...merged, chartWords: after.chartWords ?? [] }
  const learned = withLearnedChanges(now.learned, before.learned ?? [], after.learned ?? [], today)
  const learnWait = withWaitChanges(now.learnWait, before.learnWait ?? [], after.learnWait ?? [])
  const result: Phrases = { ...withWords }
  if (learned === undefined) delete result.learned
  else result.learned = learned
  if (learnWait === undefined) delete result.learnWait
  else result.learnWait = learnWait
  return result
}

/** 안 본 저절로 바뀜(AC-10713.1): 프로그램이 바꾼 줄 가운데 기록 다시 시작 줄 · 본 줄을 뺀 것 */
const unseenOf = (state: MemoAutoState) => state.changes.filter((change) => change.who === 'auto' && change.kind !== 'reset' && !change.seen)

/** 주소로 연 칸 강조(2초, design.md 8절). 칸 묶음에 원래 없던 클래스만 더했다 뺀다 */
const FLASH = ['rounded-control', 'bg-accent-soft', 'outline-2', 'outline-offset-2', 'outline-accent'] as const
const FLASH_MS = 2000

/** 묶음 안에서 이름표 글이 label인 칸 묶음(이름표의 부모: TemplateField·DefaultedField·TextField 칸 하나). 없으면 null */
function fieldBox(panel: HTMLElement, label: string): HTMLElement | null {
  const hit = Array.from(panel.querySelectorAll('label')).find((element) => element.textContent?.trim() === label)
  return hit?.parentElement ?? null
}

// 화면 안 탭(관리자 화면과 같은 모양): 40px·body(휴대폰 44px), 탭 줄 아래 1px line. 지금 탭은 accent 600 + 아래 2px accent 밑줄
const tabBase =
  'relative inline-flex h-10 shrink-0 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-control px-3 text-body first:-ml-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent max-md:h-11'
const tabIdle = `${tabBase} font-medium text-ink-2 hover:text-ink`
const tabCurrent = `${tabBase} font-semibold text-accent after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:bg-accent`

/** 잠금 칸(AC-018.18·AC-6607.1): 파란 안내이고 오류 번호가 없다. 시작에 실패하면 저장 실패와 같은 오류 칸이 아래에 뜬다 */
function StartChoice({ busy, failed, onStart }: { busy: boolean; failed: boolean; onStart(): void }) {
  return (
    <div className="flex flex-col items-start gap-3">
      <div role="status" aria-label="처음 질문" className="rounded-control bg-accent-soft px-4 py-3 text-small font-semibold text-accent-strong">
        아직 병원 문구가 없어요. 처음 질문으로 우리 병원 메모 모양을 맞추거나, 기본 문구로 바로 시작할 수 있어요.
      </div>
      <WriteOnly>
        <div className="flex flex-wrap items-center gap-2">
          <Link href={FIRST_RUN_HREF} className={`${ds.button.primary} no-underline`}>
            처음 질문 하기
          </Link>
          <button type="button" className={ds.button.secondary} aria-busy={busy || undefined} onClick={onStart}>
            기본 문구로 바로 시작
          </button>
        </div>
      </WriteOnly>
      {failed && <ErrorCard code="E-SETTINGS-FAILED" />}
    </div>
  )
}

export function HospitalPhrases({ open = null }: { open?: PhraseOpen | null } = {}) {
  const [load, setLoad] = useState<Load>({ kind: 'loading' })
  const [draft, setDraft] = useState<Phrases | null>(null)
  const [errors, setErrors] = useState<PhraseError[]>([])
  const [tab, setTab] = useState<Tab>('basic')
  const [confirm, setConfirm] = useState<{ rows: PhraseDiffRow[]; value: Phrases } | null>(null)
  const [nothing, setNothing] = useState(false)
  const [saving, setSaving] = useState(false)
  const [saveFailed, setSaveFailed] = useState(false)
  const [savedNote, setSavedNote] = useState(false)
  const [starting, setStarting] = useState(false)
  const [startFailed, setStartFailed] = useState(false)
  const [tryText, setTryText] = useState<TryText>({ chart: TRY_CHART, rx: TRY_RX })
  /** 예시로 만들기의 예시 글과 마지막 만들기(화면 메모리만, AC-16503.4) */
  const [examples, setExamples] = useState<ExampleDraft[]>(firstExamples)
  const [exampleRun, setExampleRun] = useState<ExampleRun | null>(null)
  /** 마지막으로 서버와 맞춘 값: 열 때 읽은 값, 저장한 뒤에는 저장한 값. 무엇을 고쳤는지 이것과 견준다 */
  const opened = useRef<Phrases | null>(null)
  /** opened를 그리기에 쓰는 사본(처방코드 묶음의 '새 코드'는 저장된 사전에 없는 코드다) */
  const [saved, setSaved] = useState<Phrases | null>(null)
  const [today] = useState(todayInKorea)
  const catalog = useRxCatalog(today, 0)
  const tabRefs = useRef<Partial<Record<Tab, HTMLButtonElement | null>>>({})
  const baseId = useId()
  const tabId = (key: Tab) => `${baseId}-tab-${key}`
  const panelId = `${baseId}-panel`
  const panelRef = useRef<HTMLDivElement>(null)
  /** 주소로 갈 자리(AC-9306.2). 한 번 가면 비운다 */
  const landing = useRef<PhraseOpen | null>(open)
  const flashTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined)
  /** 주소로 연 학습(학습 묶음이 그 줄로 내려가 강조한다) */
  const [flashLearn, setFlashLearn] = useState<string | null>(null)
  /** 저장이 학습 한도로 막혔다(AC-9304.3) */
  const [limitHit, setLimitHit] = useState(false)
  /** 저장이 학습의 개인정보 모양으로 막혔다(AC-9301.5) */
  const [personal, setPersonal] = useState(false)
  /** 보는 의원(관리자가 그 의원 병원 문구를 고친다, memo-book AC-10505). 보지 않으면 null */
  const viewing = useViewing()
  /** 지난 메모 장(memo-book AC-10504) */
  const [book, setBook] = useState<BookState>({ kind: 'loading' })
  const bookAsked = useRef(false)
  /** 처방코드 묶음을 열 때 찾기 칸에 넣을 코드([이 코드 문구 고치기], AC-10504.5) */
  const [find, setFind] = useState<string | null>(null)
  /** 메모 설정 저절로 맞추기 기록(memo-auto AC-10713) */
  const [auto, setAuto] = useState<AutoLoad>({ kind: 'loading' })
  const autoAsked = useRef(false)
  /** 본 것으로 적으려 한 바뀜 번호(한 번만 적는다) */
  const seenAsked = useRef(new Set<string>())

  const read = useCallback(async () => {
    setLoad({ kind: 'loading' })
    try {
      const row = await readHospitalSettings(supabaseBrowser())
      const checked = validatePhrases(row?.phrases)
      if (!checked.ok) {
        setLoad({ kind: 'blocked' })
        return
      }
      opened.current = checked.value
      setSaved(checked.value)
      setDraft(checked.value)
      setLoad({ kind: 'ready' })
    } catch {
      setLoad({ kind: 'failed' })
    }
  }, [])

  useEffect(() => {
    void read()
  }, [read])

  const readBook = useCallback(async () => {
    setBook({ kind: 'loading' })
    try {
      const stored = await readMemoBook(supabaseBrowser())
      setBook(stored ? { kind: 'ready', book: stored.book, updatedAt: stored.updatedAt } : { kind: 'none' })
    } catch {
      setBook({ kind: 'failed' })
    }
  }, [])

  // 지난 메모는 병원 문구 읽기가 처음 끝났을 때 한 번 읽는다([다시 불러오기]는 BookTab이 부른다)
  useEffect(() => {
    if (load.kind !== 'ready' || bookAsked.current) return
    bookAsked.current = true
    void readBook()
  }, [load.kind, readBook])

  /** 저절로 맞추기 기록 읽기(AC-10713.7): 줄 없음 = 빈 기록, 자기 의원 깨진 줄 = 다시 쓴 줄, 보는 중 깨진 줄 · 실패 = 오류 카드 */
  const readAuto = useCallback(async () => {
    setAuto({ kind: 'loading' })
    try {
      const sb = supabaseBrowser()
      const got = await readMemoAuto(sb)
      if (got === 'broken' && viewing) throw new Error('broken')
      const state = got === 'broken' ? await resetMemoAuto(sb, today) : got
      setAuto({ kind: 'ready', state: state ?? emptyState() })
    } catch {
      setAuto({ kind: 'failed' })
    }
  }, [viewing, today])

  // 저절로 맞추기 기록도 병원 문구 읽기가 처음 끝났을 때 한 번 읽는다('새 n' 칩)
  useEffect(() => {
    if (load.kind !== 'ready' || autoAsked.current) return
    autoAsked.current = true
    void readAuto()
  }, [load.kind, readAuto])

  // 자기 의원이 이 묶음을 열면 안 본 바뀜을 본 것으로 적는다(AC-10713.7). 보는 중은 적지 않는다. 실패 · 'done'은 조용히 그대로
  useEffect(() => {
    if (tab !== 'auto' || viewing || auto.kind !== 'ready') return
    const ids = unseenOf(auto.state)
      .map((change) => change.id)
      .filter((id) => !seenAsked.current.has(id))
    if (ids.length === 0) return
    for (const id of ids) seenAsked.current.add(id)
    markMemoAutoSeen(supabaseBrowser(), ids).then(
      (result) => {
        if (result !== 'done') setAuto({ kind: 'ready', state: result.state })
      },
      () => {},
    )
  }, [tab, viewing, auto])

  const { open: openCatalog } = catalog
  useEffect(() => {
    if (load.kind === 'ready') openCatalog()
  }, [load.kind, openCatalog])

  // 주소로 열기(AC-9306.2) ①: 읽기가 끝나면 그 묶음을 연다
  useEffect(() => {
    if (load.kind === 'ready' && landing.current) setTab(landing.current.tab)
  }, [load.kind])

  // ②: 그 묶음이 그려진 뒤 칸(이름표가 fieldPlace의 칸 이름인 칸)으로 내려가 2초 강조. 학습이면 학습 묶음에 그 줄을 맡긴다. 못 찾으면 묶음으로만 내려간다
  useEffect(() => {
    const goal = landing.current
    const panel = panelRef.current
    if (load.kind !== 'ready' || !goal || goal.tab !== tab || !panel) return
    landing.current = null
    if (goal.learn && opened.current?.learned?.some((rule) => rule.id === goal.learn)) {
      setFlashLearn(goal.learn)
      return
    }
    const place = goal.field ? fieldPlace(goal.field) : null
    const box = place ? fieldBox(panel, place.label) : null
    ;(box ?? panel).scrollIntoView?.({ block: 'center', behavior: 'smooth' })
    if (!box) return
    const added = FLASH.filter((name) => !box.classList.contains(name))
    box.classList.add(...added)
    flashTimer.current = setTimeout(() => box.classList.remove(...added), FLASH_MS)
  }, [load.kind, tab])

  useEffect(() => () => clearTimeout(flashTimer.current), [])

  /** 묶음 고르기(단추·글쇠). 주소로 연 학습 강조와 처방코드 찾기 값은 끝낸다 */
  const pickTab = (key: Tab) => {
    setFlashLearn(null)
    setFind(null)
    setTab(key)
  }

  /** [이 코드 문구 고치기](AC-10504.5): 처방코드 묶음을 그 코드 찾기 · 전체로 연다 */
  const openCode = (code: string) => {
    pickTab('codes')
    setFind(code)
  }

  const recentRows = useMemo(() => (saved && catalog.state === 'ready' ? buildCodeRows(catalog.days, saved, today, 'recent') : []), [saved, catalog.state, catalog.days, today])
  const newCodes = draft ? undecidedCodes(recentRows, draft).length : 0

  /** 묶음이 고친 값. 열려 있던 비교 표는 옛 값이라 닫고, 학습 줄 강조는 끝낸다(다시 막히면 다시 강조한다) */
  const update = (next: Phrases) => {
    setSavedNote(false)
    setNothing(false)
    setConfirm(null)
    setLimitHit(false)
    setPersonal(false)
    setFlashLearn(null)
    setDraft(next)
  }

  const onTabKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    const at = TABS.findIndex((t) => t.key === tab)
    const last = TABS.length - 1
    const moves: Record<string, number> = { ArrowRight: at === last ? 0 : at + 1, ArrowLeft: at === 0 ? last : at - 1, Home: 0, End: last }
    if (!(event.key in moves)) return
    event.preventDefault()
    const key = TABS[moves[event.key]].key
    pickTab(key)
    tabRefs.current[key]?.focus()
  }

  /**
   * 저절로 맞추기 단추가 저장한 결과(AC-10713.6): 기록을 바꾸고, 받은 병원 문구를 이제 서버와 맞춘 값으로 둔다.
   * 칸 값은 받은 값 위에 아직 저장 안 한 고침(그때 읽은 값 → 지금 칸 값)만 얹는다. 열려 있던 비교 표는 옛 값이라 닫는다
   */
  const takeAuto = (result: MemoAutoResult) => {
    setAuto({ kind: 'ready', state: result.state })
    const checked = validatePhrases(result.phrases)
    const before = opened.current
    if (!checked.ok || !before) return
    opened.current = checked.value
    setSaved(checked.value)
    setConfirm(null)
    setDraft((current) => (current ? withAllChanges(checked.value, before, current, today) : current))
  }

  /** 그사이 다른 PC가 한 일('done')이면 기록만 조용히 다시 읽는다(실패는 그대로 둔다) */
  const rereadAuto = async () => {
    try {
      const got = await readMemoAuto(supabaseBrowser())
      if (got !== 'broken') setAuto({ kind: 'ready', state: got ?? emptyState() })
    } catch {
      // 지금 기록 그대로
    }
  }

  /** 스위치(AC-10713.2): 바로 setMemoAutoOn(줄이 없으면 새 줄). 실패는 AutoTab이 오류 카드로 */
  const toggleAuto = async (on: boolean) => {
    takeAuto(await setMemoAutoOn(supabaseBrowser(), on))
  }

  /** [되돌리기](AC-10713.6): 바로 revertMemoAuto */
  const revertAuto = async (id: string): Promise<AutoRevertOutcome> => {
    const result = await revertMemoAuto(supabaseBrowser(), id)
    if (typeof result === 'string') {
      if (result === 'done') void rereadAuto()
      return result
    }
    takeAuto(result)
    return 'ok'
  }

  /** 물음 답(AC-10713.6): 바로 answerMemoAsk */
  const answerAuto = async (id: string, pick: 'a' | 'b'): Promise<AutoAnswerOutcome> => {
    const result = await answerMemoAsk(supabaseBrowser(), id, pick)
    if (result === 'done') {
      void rereadAuto()
      return 'done'
    }
    takeAuto(result)
    return 'ok'
  }

  /** [기본 문구로 바로 시작](AC-6607.2): 중립 기본 문구로 줄을 만들거나(있으면 문구만 바꾼다) 다른 창이 만든 줄을 쓰고, 다시 읽어 '기본' 묶음을 연다 */
  async function start() {
    if (starting) return
    setStarting(true)
    setStartFailed(false)
    const result = await startHospitalSettings(supabaseBrowser(), neutralPhrases())
    setStarting(false)
    if (result !== 'ok') {
      setStartFailed(true)
      return
    }
    setTab('basic')
    await read()
  }

  /** [저장]: 검사하고, 바뀐 칸이 있으면 비교 표를 연다(AC-3007.5) */
  function askSave() {
    if (!draft || !opened.current || saving) return
    setSavedNote(false)
    setNothing(false)
    if (overLearnLimit(draft)) {
      // 학습 한도(AC-9304.3): 쓰지 않고 학습 묶음의 '한도' 글을 보인다
      setConfirm(null)
      setLimitHit(true)
      pickTab('learn')
      return
    }
    const leak = personalLearn(draft.learned)
    if (leak) {
      // 개인정보 모양이 든 학습(AC-9301.5): 쓰지 않고 학습 묶음의 그 줄을 강조하며 E-LEARN-PERSONAL 오류 칸을 보인다
      setConfirm(null)
      setPersonal(true)
      pickTab('learn')
      setFlashLearn(leak)
      return
    }
    setPersonal(false)
    const checked = validatePhrases(draft)
    if (!checked.ok) {
      setErrors(checked.errors)
      setConfirm(null)
      const first = checked.errors.map((error) => tabOf(error.path)).find((key) => key !== null)
      if (first) {
        setFind(null)
        setTab(first)
      }
      return
    }
    setErrors([])
    const rows = saveDiffRows(opened.current, checked.value, today)
    if (rows.length === 0) setNothing(true)
    else setConfirm({ rows, value: draft })
  }

  /** [이대로 저장] */
  async function save(sent: Phrases) {
    if (!opened.current || saving) return
    setConfirm(null)
    const checked = validatePhrases(sent)
    if (!checked.ok) {
      setErrors(checked.errors)
      return
    }
    setSaving(true)
    setSaveFailed(false)
    try {
      const sb = supabaseBrowser()
      // 그때 읽은 값 위에 고친 칸만 얹는다: 다른 PC가 고친 문구와 코드 사전, 다른 칸이 고친 상병 연결표를 덮지 않게
      const now = await readHospitalSettings(sb)
      const latest = validatePhrases(now?.phrases)
      if (!now || !latest.ok) {
        setLoad({ kind: 'blocked' }) // 그사이 줄이 없어졌거나 틀려졌다: 이 값으로 쓰면 막음이 풀린다(AC-018.18)
        return
      }
      const candidate = withAllChanges(latest.value, opened.current, checked.value, today)
      if (overLearnLimit(candidate)) {
        setLimitHit(true)
        pickTab('learn')
        return
      }
      const merged = validatePhrases(candidate)
      if (!merged.ok) {
        setErrors(merged.errors)
        return
      }
      // 보는 중이면 그 의원 phrases만 정의자 함수로(AC-10505.2), 아니면 지금처럼 내 줄에 상병 연결표와 함께.
      // 저장 전 설정(그때 다시 읽은 값)을 before로 넘겨 사람이 정한 칸을 적는다(memo-auto AC-10713.8)
      if (viewing) await adminSavePhrases(sb, merged.value, { before: latest.value })
      else await writeHospitalSettings(sb, { phrases: merged.value, dxLinks: now.dxLinks }, { before: latest.value })
      opened.current = merged.value
      setSaved(merged.value)
      // 저장하는 동안 더 고친 것은 남긴다
      setDraft((current) => (current ? withAllChanges(merged.value, sent, current, today) : current))
      setSavedNote(true)
    } catch {
      setSaveFailed(true)
    } finally {
      setSaving(false)
    }
  }

  const unplaced = errors.filter((error) => tabOf(error.path) === null)
  const unseen = auto.kind === 'ready' ? unseenOf(auto.state).length : 0

  return (
    <section aria-labelledby="hospital-phrases-title" className={`${ds.panel} flex flex-col gap-4 p-5 max-md:p-4`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="flex flex-col gap-1">
          <h2 id="hospital-phrases-title" className={ds.panelTitle}>
            병원 문구
          </h2>
          <p className="text-small text-ink-2">청구메모에 들어가는 말을 우리 병원에 맞게 고쳐요. 저장하기 전까지 실제 메모는 바뀌지 않아요.</p>
        </div>
        {load.kind === 'ready' && (
          <WriteOnly>
            <Link href={FIRST_RUN_HREF} className={ds.button.secondarySmall}>
              처음 질문 다시 하기
            </Link>
          </WriteOnly>
        )}
      </div>
      {load.kind === 'loading' && <p className="text-small text-muted">병원 문구를 읽는 중이에요…</p>}
      {load.kind === 'failed' && (
        <div className="flex flex-col items-start gap-2">
          <ErrorCard code="E-SETTINGS-FAILED" />
          <button type="button" className={ds.button.secondarySmall} onClick={() => void read()}>
            다시 불러오기
          </button>
        </div>
      )}
      {load.kind === 'blocked' && <StartChoice busy={starting} failed={startFailed} onStart={() => void start()} />}
      {load.kind === 'ready' && draft && (
        <ViewWritable>
          {viewing && (
            <div className="rounded-control border border-accent-soft bg-accent-soft px-4 py-3 text-small text-ink-2">
              <b className="font-semibold text-ink">{viewing.name}</b>
              {' · 관리자로 이 의원 병원 문구를 고치고 있어요. 저장하면 이 의원이 다음에 만드는 메모부터 바뀌어요.'}
            </div>
          )}
          <div role="tablist" aria-label="병원 문구 묶음" onKeyDown={onTabKeyDown} className="flex flex-wrap border-b border-line">
            {TABS.map((t) => {
              const on = t.key === tab
              return (
                <button
                  key={t.key}
                  ref={(element) => {
                    tabRefs.current[t.key] = element
                  }}
                  type="button"
                  role="tab"
                  id={tabId(t.key)}
                  aria-selected={on}
                  aria-controls={panelId}
                  tabIndex={on ? 0 : -1}
                  onClick={() => pickTab(t.key)}
                  className={on ? tabCurrent : tabIdle}
                >
                  {t.label}
                  {t.key === 'codes' && newCodes > 0 && (
                    <>
                      {' '}
                      <span aria-hidden="true" className={ds.chip.warning}>
                        새 {newCodes}
                      </span>
                      <span className="sr-only">새 코드 {newCodes}개</span>
                    </>
                  )}
                  {t.key === 'book' && book.kind === 'ready' && (
                    <>
                      {' '}
                      <span aria-hidden="true" className={ds.chip.neutral}>
                        {book.book.groups.length}
                      </span>
                      <span className="sr-only">처방 묶음 {book.book.groups.length}개</span>
                    </>
                  )}
                  {t.key === 'auto' && unseen > 0 && (
                    <>
                      {' '}
                      <span aria-hidden="true" className={ds.chip.warning}>
                        새 {unseen}
                      </span>
                      <span className="sr-only">안 본 바뀜 {unseen}개</span>
                    </>
                  )}
                </button>
              )
            })}
          </div>
          <div ref={panelRef} role="tabpanel" id={panelId} aria-labelledby={tabId(tab)}>
            {tab !== 'codes' && tab !== 'examples' && tab !== 'try' && tab !== 'book' && tab !== 'auto' && (
              <ReadOnlyFields>
                {tab === 'basic' && <BasicTab draft={draft} errors={errors} onChange={update} />}
                {tab === 'proc' && <ProcTab draft={draft} errors={errors} onChange={update} />}
                {tab === 'rules' && <RulesTab draft={draft} errors={errors} onChange={update} />}
                {tab === 'reason' && <ReasonTab draft={draft} errors={errors} onChange={update} />}
                {tab === 'words' && <WordsTab draft={draft} errors={errors} onChange={update} />}
                {tab === 'learn' && <LearnTab draft={draft} errors={errors} onChange={update} today={today} flashId={flashLearn} limit={limitHit} />}
              </ReadOnlyFields>
            )}
            {tab === 'codes' && <CodesTab draft={draft} saved={saved ?? draft} errors={errors} onChange={update} days={catalog.days} state={catalog.state} today={today} onRetry={catalog.retry} find={find} />}
            {tab === 'examples' && (
              <ExamplesTab
                draft={draft}
                today={today}
                examples={examples}
                onExamples={setExamples}
                run={exampleRun}
                onRun={(next, run) => {
                  update(next)
                  setExampleRun(run)
                }}
                onUndo={() => {
                  if (exampleRun) update(exampleRun.before)
                  setExampleRun(null)
                }}
              />
            )}
            {tab === 'try' && <TryTab draft={draft} text={tryText} onText={setTryText} />}
            {tab === 'book' && <BookTab state={book} viewingName={viewing?.name ?? null} onRetry={() => void readBook()} onOpenCode={openCode} />}
            {tab === 'auto' && (
              <AutoTab
                load={auto}
                today={today}
                onRetry={() => void readAuto()}
                onToggle={toggleAuto}
                onRevert={revertAuto}
                onAnswer={answerAuto}
                onOpenProc={() => pickTab('proc')}
              />
            )}
          </div>
          {/* '저절로 바뀐 것' 묶음은 누르면 바로 저장이라 아래 저장 줄(비교 표 · 오류 · [저장])을 그리지 않는다(design.md 11-4) */}
          {tab !== 'auto' && (
            <>
              {confirm && (
                <SaveDiff
                  rows={confirm.rows}
                  busy={saving}
                  title={viewing ? `${viewing.name} 병원 문구에 저장할까요?` : undefined}
                  onConfirm={() => void save(confirm.value)}
                  onCancel={() => setConfirm(null)}
                />
              )}
              {errors.length > 0 && (
                <div className="flex flex-col gap-1">
                  <p className={ds.fieldError}>틀린 칸이 {errors.length}개 있어요. 칸 아래 글을 보고 고쳐 주세요.</p>
                  <ErrorList errors={unplaced} />
                </div>
              )}
              {personal && <ErrorCard code="E-LEARN-PERSONAL" />}
              {saveFailed && <ErrorCard code="E-SETTINGS-FAILED" />}
              <WriteOnly>
                <div className="flex flex-wrap items-center gap-2 border-t border-line pt-4">
                  <button type="button" className={ds.button.primary} aria-busy={saving || undefined} onClick={askSave}>
                    {saveFailed ? '다시 저장' : '저장'}
                  </button>
                  {viewing && <span className="text-caption text-muted">{`${viewing.name} 설정으로 저장돼요.`}</span>}
                  {nothing && <span role="status" className="text-small text-ink-2">바뀐 것이 없어요</span>}
                  {savedNote && (
                    <span role="status" className="text-small text-ink-2">
                      {viewing ? `저장했어요. ${viewing.name}${josa(viewing.name, '이/가')} 다음에 만드는 메모부터 바뀌어요.` : '저장했어요. 다음에 만드는 메모부터 바뀌어요.'}
                    </span>
                  )}
                </div>
              </WriteOnly>
            </>
          )}
        </ViewWritable>
      )}
    </section>
  )
}
