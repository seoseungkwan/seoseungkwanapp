'use client'

import { useCallback, useEffect, useId, useRef, useState } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { isYmd } from '@/lib/analytics/dates'
import { errorInfo, isErrorCode } from '@/lib/errors'
import {
  blankRevisitRow,
  checkRevisitDefaults,
  gcalRevisitRow,
  isMobile,
  isOffDay,
  phoneDigits,
  REVISIT_COLUMNS,
  revisitCells,
  revisitDay,
  revisitExcelName,
  revisitMarkKey,
  revisitProblems,
  revisitRow,
  revisitSource,
  undecidedRevisitRow,
  type ClosedInfo,
  type RevisitColumn,
  type RevisitDefaults,
  type RevisitTool,
} from '@/lib/patients/revisit'
import type { FollowupView, RecallView, RevisitGcalView, RevisitReply, RevisitRequest, RevisitRow, RevisitUndecided } from '@/types/patients'
import { dayLabel } from './periods'
import { CheckMark, ErrorLine } from './rows/FollowupRows'
import { RevisitTable, type RevisitTableRow } from './rows/RevisitTable'
import { RevisitUndecidedRows } from './rows/RevisitUndecided'
import { saveFile } from './saveFile'
import type { RevisitSettings } from './useRevisitSettings'

// 리비짓 캘린더용 칸(spec revisit-day REQ-8602~8604, 바탕 patients-excel REQ-9604~9607, 시안 docs/mockups/revisit-day). F/U 명단·정기 주사 문자 명단이 같이 쓴다.
// 구글 예약 명단(spec revisit-gcal REQ-9005, 시안 docs/mockups/revisit-gcal)도 같이 쓴다: Worker가 만든 gcal-view 줄(한 분 한 줄·찾은 번호)을 받아
// 늘 펼친 칸([닫기] 없음)으로 그리고, 받은 줄의 날짜가 넣을 날짜가 아니면 읽는 중이다. 세 칸 모두 주민등록번호는 930710-1, 빈 전화는 받기를 막는다(REQ-9006).
// 넣을 날짜는 하루(처음은 내일)다. 리비짓 '엑셀 업로드(날짜 지정)' 양식에 날짜 칸이 없어 파일 하나 = 하루치다.
// 도구가 이미 가진 보기 모양(차트번호 포함)에서 lib/patients/revisit로 그날 줄을 골라 처음 넣는 값으로 양식 7칸을 채운다.
// 고친 값·더한 줄·뺀 줄·날짜 미정에서 넣은 줄은 이 칸의 React 상태(화면 메모리)에만 있고, 넣을 날짜를 바꾸면 모두 지운다(AC-8602.3).
// 서버·브라우저 저장소·도우미로 가지 않는다(AC-9605.2).
// [리비짓 양식으로 받기] → 7칸 글과 넣을 날짜를 Worker로(revisit-excel) → 받은 바이트를 그 PC에 내려받기(saveFile) → 명단에서 온 줄만 v| 표시(revisit-mark).
// 환자 값은 rows/RevisitTable·rows/RevisitUndecided가 그린다(환자 줄 울타리). 여기서는 줄 수만 글로 쓴다.
// 처음 넣는 값 저장은 settings.saveDefaults(revisit_settings.defaults 칸 하나)로만 간다

const DESC: Record<RevisitTool, string> = {
  followup: '원장님이 차트에 쓴 다음 날짜가 고른 날인 분으로 리비짓 엑셀 업로드 양식 7칸을 채웠어요. 칸을 눌러 고치고, 빠진 분은 [줄 더하기]로 넣으세요. 받은 분은 ‘리비짓에 넣음’으로 표시돼 다음에는 빠져요.',
  recall: '정기 주사 다음 예정일이 고른 날인 분으로 리비짓 엑셀 업로드 양식 7칸을 채웠어요. 칸을 눌러 고치고, 빠진 분은 [줄 더하기]로 넣으세요. 받은 분은 ‘리비짓에 넣음’으로 표시돼 다음에는 빠져요.',
  gcal: '예약 탭(구글 캘린더)의 고른 날 예약으로 리비짓 엑셀 업로드 양식 7칸을 채웠어요. 한 분이 여러 개 예약했으면 한 줄로 합쳤어요(가장 이른 시간, 진료항목은 쉼표로). 전화번호는 차트번호로 비트에서 찾았어요. 칸을 눌러 고치고, 빠진 분은 [줄 더하기]로 넣으세요. 받은 분은 ‘리비짓에 넣음’으로 표시돼 다음에는 빠져요.',
}
// 표 마지막 글 칸 머리(파일에 안 들어감)
const NOTE_HEAD: Record<RevisitTool, string> = { followup: '원장님이 쓴 말', recall: '근거 문구', gcal: '구글 예약' }
const PROBLEM = '환자명 · 전화번호 · 예약시간(14:30처럼)을 확인해 주세요.'
const STEP_RRN = '3. 주민등록번호 칸에는 리비짓 양식 예시 930710-1이 들어가요(실제 번호가 아니에요).'
const GC_LOADING = '예약을 불러오는 중이에요'
const GC_FAILED = '예약을 불러오지 못했어요. 인터넷 연결을 확인하고 [다시 불러오기]를 눌러 주세요.'
const GC_NOTE_TAIL = ' · 구글 예약의 진료항목은 예약 탭 종류 이름이에요'
const GC_CHART_PLACEHOLDER = '신환'
const FU_LEGEND = ' 같은 날 F/U 명단에도 있는 분 — 한쪽에서 빼면 카톡이 한 번만 가요'
const MARKS_BLOCKED = '넣음 표시를 불러오지 못해 ‘아직 안 넣은 분만’을 쓸 수 없어요.'
const MARK_FAILED = '‘리비짓에 넣음’ 표시를 저장하지 못했어요. 다음에 또 나올 수 있어요.'
const EXCEL_FAILED = '엑셀 파일을 만들지 못했어요. 다시 눌러 주세요.'
const EMPTY = '새로 넣을 분이 없어요.'
const DEFAULTS_TITLE = '처음 넣는 값 (이 병원 모든 PC가 같이 써요)'
const DEFAULTS_NOTE = '진료항목은 리비짓에 저장된 이름 그대로(여럿이면 쉼표로) · 담당자는 리비짓에 등록된 이름 한 명 · 쉬는 날은 예약 탭의 휴진일을 따라요'
const SAVED = '저장했어요'
const EXCEL_CODE = 'E-PATIENTS-EXCEL'
const STORE_CODE = 'E-STORE-FAILED'

// [저장] 거절 까닭 한 줄(revisit-day design.md 7절)
const REASON: Record<NonNullable<ReturnType<typeof checkRevisitDefaults>>, string> = {
  length: '진료항목·담당자는 30자까지예요.',
  time: '예약시간은 14:30처럼 적거나 비워 두세요.',
  url: '리비짓 주소는 re-visit.kr 주소만 넣을 수 있어요.',
  private: '전화번호·주민번호·메일 모양은 처음 넣는 값에 넣을 수 없어요.',
}

// 처음 넣는 값 여섯 칸(시안 .dfl, AC-8604.1): 칸 · 이름 · 폭 · 자리 글
const FIELDS: readonly (readonly [keyof RevisitDefaults, string, string, string?])[] = [
  ['itemInjection', '진료항목 — F/U 구분이 주사', 'w-35'],
  ['itemFollowup', '진료항목 — F/U 구분이 F/U', 'w-35'],
  ['itemRecall', '진료항목 — 정기 주사', 'w-35', '주사 종류 이름'],
  ['time', '예약시간', 'w-26', '시간 미정'],
  ['staff', '담당자', 'w-26', '비움'],
  ['url', '리비짓 주소 ([리비짓 열기])', 'w-85 not-print:max-md:w-full'],
]

const TEXT_BUTTON = `inline-flex cursor-pointer items-center gap-1 whitespace-nowrap rounded-control text-small font-medium text-accent underline-offset-3 transition hover:underline ${ds.focusRing}`
const FIELD_INPUT = `h-9 min-w-0 rounded-control border border-line-strong bg-surface px-3 text-body text-ink placeholder:text-muted ${ds.focusRing}`
const DATE_INPUT = `h-8 w-35 rounded-control border border-line-strong bg-surface px-2 text-small text-ink ${ds.focusRing}`
const MUTED = 'text-small text-muted'

/** 구글 예약 칸의 상태: 받기·읽기·Worker 답 기다림 = loading, 예약 줄 읽기 실패·Worker 거절 = failed (spec revisit-gcal AC-9005.9) */
export type GcalPanelState = 'loading' | 'ready' | 'failed'

type Source =
  | { tool: 'followup'; view: Pick<FollowupView, 'rows' | 'undecided'>; /** [닫기] */ onClose(): void }
  | { tool: 'recall'; view: Pick<RecallView, 'rows'>; /** [닫기] */ onClose(): void }
  // 구글 예약 명단: 늘 펼침·[닫기] 없음. view = Worker가 준 gcal-view(아직 없으면 null), onRetry = 실패 상자의 [다시 불러오기]
  | { tool: 'gcal'; view: RevisitGcalView | null; state: GcalPanelState; onRetry(): void }

export type RevisitPanelProps = Source & {
  /** 이 명단을 읽은 날. 처음 넣을 날짜(다음 날)·표시한 날의 기준 */
  today: string
  /** 연락 표시 저장을 불러왔는가(F/U marksLoaded, 정기 주사는 늘 참). 거짓이면 '아직 안 넣은 분만'을 못 쓰고 넣음 표시도 하지 않는다(AC-9604.9) */
  marksLoaded: boolean
  /** 표시를 못 불러온 번호(없으면 E-STORE-FAILED) */
  marksCode?: string
  /** useRevisitSettings 값: 처음 넣는 값과 그 저장 */
  settings: Pick<RevisitSettings, 'defaults' | 'saveDefaults'>
  /** 병원 정보의 요일 진료시간·휴진일. 병원 정보를 못 읽었거나 줄이 없으면 null(일요일만 본다) */
  closed: ClosedInfo
  /** 펼침. 거짓이면 숨기기만 한다(고친 값은 남는다, AC-9604.1). 주지 않으면 펼침 */
  open?: boolean
  post(message: RevisitRequest): void
  /** Worker 답 듣기. 다른 답(filtered·다른 도구 excel·다른 열쇠 marked)도 오며 여기서 거른다 */
  listen(listener: (message: RevisitReply) => void): () => void
  /** [다시 불러오기](넣음 표시를 못 불러왔을 때) */
  reload(): void
  /** 넣을 날짜가 바뀌면(날짜일 때만) 그 날짜로 부른다. 구글 예약 명단이 그날 예약을 다시 읽는다(AC-9005.2·AC-9002.5) */
  onDayChange?(day: string): void
  /** 처음 넣을 날짜. 없으면 내일(구글 예약 명단의 카톡 칸에서 날을 바꿨을 때, spec kakao-fu-send) */
  firstDay?: string
}

/** [줄 더하기] 줄 또는 날짜 미정에서 [넣기]한 줄(id = 날짜 미정 줄 열쇠) */
type Extra = { kind: 'blank' | 'undecided'; id: string }
/** 방금 받은 파일. keys = 표시한(할) v| 열쇠, count = 파일 줄 수, marked = 표시가 됐다 */
type JustSaved = { bytes: ArrayBuffer; fileName: string; keys: string[]; count: number; marked: boolean }
type SaveState = { kind: 'idle' } | { kind: 'saving' } | { kind: 'saved' } | { kind: 'reason'; text: string } | { kind: 'error'; code: string }

/** 구글 예약 줄: 읽기가 끝났고 받은 줄의 날짜가 넣을 날짜일 때만(아니면 읽는 중, AC-9005.9) */
function gcalViewOf(source: Extract<Source, { tool: 'gcal' }>, day: string): RevisitGcalView | null {
  return source.state === 'ready' && source.view !== null && source.view.day === day ? source.view : null
}

/** 명단에서 온 줄(7칸)·날짜 미정 줄·'아직 안 넣은 분만'으로 뺀 수 */
function listOf(source: Source, day: string, unsentOnly: boolean, d: RevisitDefaults): { rows: RevisitRow[]; undecided: RevisitUndecided[]; hidden: number } {
  if (source.tool === 'gcal') {
    const view = gcalViewOf(source, day)
    if (view === null) return { rows: [], undecided: [], hidden: 0 }
    // Worker가 정한 차례(예약시간 → 환자명 → 줄 열쇠) 그대로
    const kept = unsentOnly ? view.rows.filter((row) => !row.revisit) : view.rows
    return { rows: kept.map((row) => gcalRevisitRow(row, d)), undecided: [], hidden: view.rows.length - kept.length }
  }
  const pick = source.tool === 'followup' ? revisitSource('followup', source.view, day, unsentOnly) : revisitSource('recall', source.view, day, unsentOnly)
  return { rows: pick.rows.map((row) => revisitRow(row, d, source.tool)), undecided: pick.undecided, hidden: pick.hidden }
}

/** 오류 번호의 errors.ts 글(무엇이 · 어떻게). 모르는 번호면 null */
function errorText(code: string): string | null {
  if (!isErrorCode(code)) return null
  const { what, fix } = errorInfo(code)
  return `${what}. ${fix}`
}

/**
 * 날짜 칸: 칸에 보이는 글자와 쓰는 날짜(크롬이 연도를 치는 동안 내는 0002-… 값은 쓰지 않는다, FollowupTool과 같다).
 * 쓰는 날짜가 바뀔 때만 onDay를 부른다
 */
function useDayField(initial: string, onDay: (day: string) => void) {
  const [text, setText] = useState(initial)
  const [valid, setValid] = useState(initial)
  return {
    text,
    valid,
    change(next: string) {
      setText(next)
      if (isYmd(next) && next !== valid) {
        setValid(next)
        onDay(next)
      }
    },
    settle: () => setText(valid),
  }
}

function DayInput({ label, field }: { label: string; field: ReturnType<typeof useDayField> }) {
  const id = useId()
  return (
    <span>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <input id={id} type="date" className={DATE_INPUT} value={field.text} onChange={(event) => field.change(event.target.value)} onBlur={field.settle} />
    </span>
  )
}

function Check({ label, checked, disabled, onChange }: { label: string; checked: boolean; disabled: boolean; onChange(next: boolean): void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap text-small text-ink">
      <span className={ds.checkboxWrap}>
        <input
          type="checkbox"
          className={ds.checkbox}
          checked={checked}
          aria-disabled={disabled ? true : undefined}
          onChange={(event) => {
            if (!disabled) onChange(event.target.checked)
          }}
        />
        <CheckMark />
      </span>
      {label}
    </label>
  )
}

// 알림 줄의 색 점(시안 .dot): 빨강 = 휴대폰 아님·번호 못 찾음 · 파랑 = 직접 고친 칸
const DOT = {
  bad: 'inline-block size-2.5 shrink-0 rounded-control border border-negative bg-negative-soft',
  changed: 'inline-block size-2.5 shrink-0 rounded-control border border-accent bg-accent-soft',
} as const
const Dot = ({ tone }: { tone: keyof typeof DOT }) => <span aria-hidden="true" className={DOT[tone]} />

/** [리비짓 열기]: 저장한 주소 그대로 새 창 링크. 주소가 없으면 링크가 아니다(AC-9607.5) */
function OpenRevisit({ url }: { url: string }) {
  const inner = (
    <>
      <Icon name="external" />
      리비짓 열기
    </>
  )
  return url ? (
    <a href={url} target="_blank" rel="noopener noreferrer" className={ds.button.secondary}>
      {inner}
    </a>
  ) : (
    <button type="button" aria-disabled="true" className={ds.button.secondary}>
      {inner}
    </button>
  )
}

export function RevisitPanel(props: RevisitPanelProps) {
  const { tool, today, marksLoaded, marksCode, settings, closed, open = true, post, listen, reload, onDayChange } = props
  const onClose = props.tool === 'gcal' ? null : props.onClose
  const onRetry = props.tool === 'gcal' ? props.onRetry : null
  const titleId = useId()
  const d = settings.defaults

  // 화면 메모리에만 있는 고침(AC-9605.2): 줄 id → 고친 칸, 뺀 명단 줄, 더한 줄·날짜 미정에서 넣은 줄(넣은 차례)
  const [edits, setEdits] = useState<ReadonlyMap<string, Partial<Record<RevisitColumn, string>>>>(new Map())
  const [removed, setRemoved] = useState<ReadonlySet<string>>(new Set())
  const [extras, setExtras] = useState<readonly Extra[]>([])
  const added = useRef(0)

  // 넣을 날짜 하루(도구 위 고르기와 따로, AC-8602.1). 바꾸면 고친 값·뺀 줄·더한 줄·넣은 줄을 지운다(다른 날 파일에 섞이지 않게, AC-8602.3)
  const dayField = useDayField(props.firstDay ?? revisitDay(today), (next) => {
    setEdits(new Map())
    setRemoved(new Set())
    setExtras([])
    onDayChange?.(next)
  })
  const day = dayField.valid
  const [editingDay, setEditingDay] = useState(false)
  const [unsentWanted, setUnsentWanted] = useState(true)
  const unsentOnly = marksLoaded && unsentWanted

  const [file, setFile] = useState<JustSaved | null>(null)
  const [asking, setAsking] = useState(false)
  const lastAsk = useRef(0)
  // 답을 기다리는 받기: 요청 번호 · 표시할 v| 열쇠
  const pendingExcel = useRef<{ ask: number; keys: string[] } | null>(null)
  // 답을 기다리는 표시: v| 열쇠 → 켜기·끄기. 한 번에 한 묶음만 보낸다
  const pendingMarks = useRef(new Map<string, boolean>())
  const markFailure = useRef<string | null>(null)
  const [marking, setMarking] = useState(false)
  const [markError, setMarkError] = useState<string | null>(null)
  const [excelError, setExcelError] = useState<string | null>(null)

  const [draft, setDraft] = useState<RevisitDefaults>(d)
  const [saveState, setSaveState] = useState<SaveState>({ kind: 'idle' })
  const live = useRef(true)
  useEffect(() => {
    live.current = true
    return () => {
      live.current = false
    }
  }, [])
  // 저장해 바뀐 값(https를 붙인 주소 등)을 칸에 다시 채운다. 저장 실패면 값이 그대로라 고친 글이 남는다
  useEffect(() => setDraft(d), [d])

  // ── 줄 만들기(AC-8602.2·8603.2·8603.6·9605.2·9005.3) ─────────────
  // 구글 예약 칸 몸통: 실패 > 받은 줄이 넣을 날짜 > 읽는 중(AC-9005.9). F/U·정기 주사는 늘 줄이 있다
  const gcalView = props.tool === 'gcal' ? gcalViewOf(props, day) : null
  const phase: GcalPanelState = props.tool !== 'gcal' ? 'ready' : props.state === 'failed' ? 'failed' : gcalView ? 'ready' : 'loading'
  const ready = phase === 'ready'
  const listed = listOf(props, day, unsentOnly, d)
  // 날짜 미정에서 넣은 줄은 '아직 안 넣은 분만'과 상관없이 찾는다(넣은 뒤 표시가 바뀌어도 줄이 사라지지 않게)
  const allUndecided = props.tool === 'followup' ? revisitSource('followup', props.view, day, false).undecided : []
  const insertedKeys = new Set(extras.flatMap((x) => (x.kind === 'undecided' ? [x.id] : [])))
  const base: RevisitRow[] = [
    ...listed.rows.filter((row) => !removed.has(row.id)),
    ...extras.flatMap((x): RevisitRow[] => {
      if (x.kind === 'blank') return [blankRevisitRow(x.id, d)]
      const u = allUndecided.find((one) => one.key === x.id)
      return u ? [undecidedRevisitRow(u, d)] : []
    }),
  ]
  // 고친 칸만 덮는다: 고치지 않은 칸은 처음 넣는 값이 바뀌면 새 값을 따른다(AC-9607.4)
  const rows: RevisitRow[] = base.map((row) => ({ ...row, cells: { ...row.cells, ...edits.get(row.id) } }))
  const undecided = listed.undecided.filter((u) => !insertedKeys.has(u.key))

  const tableRows: RevisitTableRow[] = rows.map((row) => {
    // Worker가 번호를 못 찾은 구글 예약 줄이고 칸이 아직 비었으면 '번호 못 찾음', 번호를 넣으면 휴대폰 검사만(AC-9005.4)
    const phoneMissing = row.missed === true && phoneDigits(row.cells.전화번호) === ''
    return {
      id: row.id,
      cells: row.cells,
      note: row.note,
      changed: REVISIT_COLUMNS.filter((column) => row.cells[column] !== row.initial[column]),
      problems: revisitProblems(row.cells),
      notMobile: !phoneMissing && !isMobile(row.cells.전화번호),
      phoneMissing,
      fu: row.fu === true,
    }
  })
  const offDay = isOffDay(day, closed)
  // 알림 줄 셋(AC-9005.6): 휴대폰 아님(빈 칸 포함, 번호 못 찾음 제외) · 번호 못 찾음 · F/U에도 있음
  const badPhoneCount = tableRows.filter((row) => row.notMobile).length
  const missingCount = tableRows.filter((row) => row.phoneMissing).length
  const fuAny = tableRows.some((row) => row.fu)
  const hasProblem = tableRows.some((row) => row.problems.length > 0)
  const blocked = !ready || hasProblem || asking || rows.length === 0
  const fileName = revisitExcelName(tool, day)
  const cancelled = gcalView?.cancelled ?? 0

  // ── 고치기 ─────────────────────────────────────────────
  function edit(id: string, column: RevisitColumn, value: string) {
    const row = base.find((one) => one.id === id)
    if (!row) return
    setEdits((prev) => {
      const own = { ...prev.get(id) }
      // 처음 값으로 되돌리면 고침이 아니다(파란 칸이 풀리고, 처음 넣는 값이 바뀌면 다시 따른다)
      if (value === row.initial[column]) delete own[column]
      else own[column] = value
      const next = new Map(prev)
      if (Object.keys(own).length > 0) next.set(id, own)
      else next.delete(id)
      return next
    })
  }

  function remove(id: string) {
    // 더한 줄·넣은 줄은 목록에서 지운다(넣은 줄은 날짜 미정 목록으로 돌아간다). 명단 줄은 뺀 줄로 둔다
    if (extras.some((x) => x.id === id)) setExtras((prev) => prev.filter((x) => x.id !== id))
    else setRemoved((prev) => new Set(prev).add(id))
    setEdits((prev) => {
      if (!prev.has(id)) return prev
      const next = new Map(prev)
      next.delete(id)
      return next
    })
  }

  function addBlank() {
    added.current += 1
    const id = `n${added.current}`
    setExtras((prev) => [...prev, { kind: 'blank', id }])
  }

  function insertUndecided(key: string) {
    if (insertedKeys.has(key)) return
    setExtras((prev) => [...prev, { kind: 'undecided', id: key }])
  }

  // ── 받기·표시(AC-8603.7·9606.3·9606.6·9606.7) ─────────────
  const sendMarks = useCallback(
    (keys: string[], on: boolean) => {
      for (const key of keys) pendingMarks.current.set(key, on)
      markFailure.current = null
      setMarking(true)
      setMarkError(null)
      post({ type: 'revisit-mark', keys, on, today })
    },
    [post, today],
  )

  function requestFile() {
    if (blocked) return
    lastAsk.current += 1
    const ask = lastAsk.current
    // 명단에서 온 줄(F/U 줄·날짜 미정에서 넣은 줄·정기 주사 줄)만 표시한다. [줄 더하기] 줄은 열쇠가 없다
    const keys = rows.flatMap((row) => (row.key === null ? [] : [revisitMarkKey(row.key)]))
    pendingExcel.current = { ask, keys }
    setAsking(true)
    setExcelError(null)
    setMarkError(null)
    post({ type: 'revisit-excel', ask, tool, day, rows: rows.map((row) => revisitCells(row)) })
  }

  useEffect(
    () =>
      listen((message) => {
        if (message.type === 'excel') {
          const sent = pendingExcel.current
          if (!sent || message.ask !== sent.ask || message.tool !== `revisit-${tool}`) return
          pendingExcel.current = null
          setAsking(false)
          if (!message.ok) {
            setExcelError(message.code || EXCEL_CODE)
            return
          }
          saveFile(message.bytes, message.fileName)
          // 받은 뒤 고친 값·더한 줄·뺀 줄은 지운다(표가 남으면 처음 채운 값으로, AC-9606.5)
          setEdits(new Map())
          setRemoved(new Set())
          setExtras([])
          // 표시를 못 불러왔으면 파일만 받고 표시는 하지 않는다(AC-9604.9)
          const keys = marksLoaded ? sent.keys : []
          setFile({ bytes: message.bytes, fileName: message.fileName, keys, count: message.count, marked: false })
          if (keys.length > 0) sendMarks(keys, true)
          return
        }
        if (message.type === 'marked') {
          const on = pendingMarks.current.get(message.key)
          if (on === undefined) return
          pendingMarks.current.delete(message.key)
          if (!message.ok && markFailure.current === null) markFailure.current = message.code ?? STORE_CODE
          if (pendingMarks.current.size > 0) return
          setMarking(false)
          const failed = markFailure.current
          markFailure.current = null
          if (failed !== null) setMarkError(failed)
          // 켜기가 되면 '방금 받은 N명은 표시했어요', 끄기가 되면 방금 받은 파일을 놓는다(줄이 칸에 다시 나온다)
          else if (on) setFile((prev) => prev && { ...prev, marked: true })
          else setFile(null)
        }
      }),
    [listen, sendMarks, tool, marksLoaded],
  )

  function downloadAgain() {
    if (file) saveFile(file.bytes, file.fileName)
  }

  function clearMarks() {
    if (!file?.marked || marking) return
    sendMarks(file.keys, false)
  }

  // ── 처음 넣는 값(AC-8604.1~8604.3·9607.3) ─────────────────────────
  function changeDraft(key: keyof RevisitDefaults, text: string) {
    setDraft((prev) => ({ ...prev, [key]: text }))
    setSaveState((prev) => (prev.kind === 'saving' ? prev : { kind: 'idle' }))
  }

  async function saveDraft() {
    if (saveState.kind === 'saving') return
    const reason = checkRevisitDefaults(draft)
    if (reason) {
      setSaveState({ kind: 'reason', text: REASON[reason] })
      return
    }
    setSaveState({ kind: 'saving' })
    const answer = await settings.saveDefaults(draft)
    if (!live.current) return
    setSaveState(answer === 'ok' ? { kind: 'saved' } : { kind: 'error', code: answer })
  }

  const errors = (
    <>
      {excelError && (
        <div className="mt-2">
          <ErrorLine text={EXCEL_FAILED} code={excelError} />
        </div>
      )}
      {markError && (
        <div className="mt-2">
          <ErrorLine text={MARK_FAILED} code={markError} />
        </div>
      )}
    </>
  )
  const undecidedSection = props.tool === 'followup' && undecided.length > 0 && <RevisitUndecidedRows rows={undecided} day={day} onInsert={insertUndecided} />
  const saveErrorText = saveState.kind === 'error' ? (errorText(saveState.code) ?? '') : ''

  return (
    <section aria-labelledby={titleId} hidden={!open} className="mt-6 rounded-float border border-line bg-surface px-5 pt-5 pb-6">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
        <div>
          <h3 id={titleId} className="text-subtitle font-semibold text-ink">
            리비짓 캘린더용 엑셀
          </h3>
          <p className={`mt-0.5 max-w-195 ${MUTED}`}>{DESC[tool]}</p>
        </div>
        {onClose && (
          <button type="button" className={TEXT_BUTTON} onClick={() => onClose()}>
            닫기
          </button>
        )}
      </div>

      {/* 넣을 날짜 줄: 왼쪽 고르기 + 오른쪽 끝 받기 단추 둘(줄 있을 때만, 좁으면 다음 줄 오른쪽, revisit-top AC-9201.1) */}
      <div className="mt-4 flex flex-wrap items-center justify-between gap-x-5 gap-y-2">
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2">
          <span className="inline-flex flex-wrap items-center gap-2">
            <span className={MUTED}>
              넣을 날짜 <b className="font-semibold text-ink">{dayLabel(day)}</b>
            </span>
            <button type="button" aria-expanded={editingDay} className={TEXT_BUTTON} onClick={() => setEditingDay((now) => !now)}>
              바꾸기
            </button>
            {editingDay && <DayInput label="넣을 날짜" field={dayField} />}
          </span>
          <Check label="아직 안 넣은 분만" checked={unsentOnly} disabled={!marksLoaded} onChange={setUnsentWanted} />
          {listed.hidden > 0 && <span className={MUTED}>이미 넣은 {listed.hidden}명은 뺐어요</span>}
          {cancelled > 0 && <span className={MUTED}>취소한 예약 {cancelled}건은 뺐어요</span>}
        </div>
        {ready && rows.length > 0 && (
          <div className="ml-auto flex flex-wrap items-center gap-2">
            <button type="button" aria-disabled={blocked ? true : undefined} aria-busy={asking ? true : undefined} className={ds.button.primary} onClick={requestFile}>
              <Icon name="download" />
              리비짓 양식으로 받기
            </button>
            <OpenRevisit url={d.url} />
          </div>
        )}
      </div>
      {offDay && (
        <p className="mt-3 max-w-190 rounded-control bg-warning-soft px-4 py-2.5 text-small text-ink-2">
          <b className="font-semibold text-warning">쉬는 날이에요</b> {dayLabel(day)}은 병원 쉬는 날이에요. 리비짓이 그날 카톡을 보내요. 날짜를 확인해 주세요.
        </p>
      )}
      {!marksLoaded && (
        <div className="mt-2">
          <ErrorLine text={MARKS_BLOCKED} code={marksCode ?? STORE_CODE} onReload={reload} />
        </div>
      )}

      {phase === 'loading' ? (
        <p role="status" className={`mt-4 rounded-control border border-line bg-surface px-5 py-6 ${MUTED}`}>
          {GC_LOADING}
        </p>
      ) : phase === 'failed' ? (
        <div role="alert" className="mt-4 grid justify-items-start gap-3 rounded-control border border-line bg-surface px-5 py-6">
          <p className="text-small text-ink">{GC_FAILED}</p>
          <button type="button" className={ds.button.secondary} onClick={() => onRetry?.()}>
            다시 불러오기
          </button>
        </div>
      ) : rows.length > 0 ? (
        <>
          <p className={`mt-3 ${MUTED}`}>
            <b className="font-semibold text-ink">{rows.length}줄</b> · 예약시간이 빈 칸은 리비짓에 ‘시간 미정’으로 들어가요
          </p>
          {hasProblem && <p className="mt-2 text-small font-medium text-negative">{PROBLEM}</p>}
          {errors}
          <ol className="mt-2 list-none text-small text-ink-2">
            <li>1. [리비짓 양식으로 받기] → 파일({fileName})이 받아져요. 리비짓 양식과 칸 · 서식이 같아 고치지 않고 올리면 돼요.</li>
            <li className="mt-0.5">
              2. [리비짓 열기] → 리비짓 캘린더 → 엑셀 업로드에서 날짜를 <b className="font-semibold text-ink">{dayLabel(day)}</b>로 고르고 그 파일을 올려요.
            </li>
            <li className="mt-0.5">{STEP_RRN}</li>
          </ol>
          {(badPhoneCount > 0 || missingCount > 0 || fuAny) && (
            <p className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-small text-ink-2">
              {badPhoneCount > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <Dot tone="bad" />
                  휴대폰이 아닌 번호 {badPhoneCount}명 — 카톡이 못 가요
                </span>
              )}
              {missingCount > 0 && (
                <span className="inline-flex items-center gap-1.5">
                  <Dot tone="bad" />
                  비트에서 번호를 못 찾은 분 {missingCount}명 — 번호를 넣거나 빼 주세요
                </span>
              )}
              {fuAny && (
                <span className="inline-flex items-center gap-1.5">
                  <span className={ds.chip.warning}>F/U에도 있음</span>
                  {FU_LEGEND}
                </span>
              )}
              <span className="inline-flex items-center gap-1.5">
                <Dot tone="changed" />
                직접 고친 칸
              </span>
            </p>
          )}
          <RevisitTable
            rows={tableRows}
            noteHead={NOTE_HEAD[tool]}
            chartPlaceholder={tool === 'gcal' ? GC_CHART_PLACEHOLDER : undefined}
            onEdit={edit}
            onRemove={remove}
            onAdd={addBlank}
          />
          {undecidedSection}
        </>
      ) : (
        <>
          <div className="mt-4 rounded-control border border-dashed border-line-strong bg-canvas px-5 py-8 text-center text-body text-muted">
            <p>
              {EMPTY}
              {file?.marked ? ` 방금 받은 ${file.count}명은 ‘리비짓에 넣음’으로 표시했어요.` : ''}
            </p>
            {file && (
              <p className="mt-2 flex flex-wrap items-center justify-center gap-x-2 text-small">
                <button type="button" className={TEXT_BUTTON} onClick={downloadAgain}>
                  방금 받은 파일 다시 받기
                </button>
                {file.marked && (
                  <>
                    <span aria-hidden="true">·</span>
                    <button type="button" aria-disabled={marking ? true : undefined} className={TEXT_BUTTON} onClick={clearMarks}>
                      넣음 표시 지우기
                    </button>
                  </>
                )}
              </p>
            )}
            <div className="mt-3">
              <button type="button" className={ds.button.secondarySmall} onClick={addBlank}>
                <Icon name="plus" />
                줄 더하기
              </button>
            </div>
          </div>
          {undecidedSection}
          {errors}
        </>
      )}

      <details className="mt-5 rounded-control bg-canvas p-4">
        <summary className="cursor-pointer text-small font-semibold text-ink">{DEFAULTS_TITLE}</summary>
        <div className="mt-2.5 flex flex-wrap items-end gap-x-4 gap-y-3">
          {FIELDS.map(([key, label, width, placeholder]) => (
            <label key={key} className="grid gap-1">
              <span className="text-caption font-semibold text-ink-2">{label}</span>
              <input type="text" value={draft[key]} placeholder={placeholder} onChange={(event) => changeDraft(key, event.target.value)} className={`${FIELD_INPUT} ${width}`} />
            </label>
          ))}
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="button" aria-disabled={saveState.kind === 'saving' ? true : undefined} aria-busy={saveState.kind === 'saving' ? true : undefined} className={ds.button.secondarySmall} onClick={() => void saveDraft()}>
            저장
          </button>
          {saveState.kind === 'saved' && <span className="text-small font-medium text-positive">{SAVED}</span>}
          {saveState.kind === 'reason' && <span className="text-small font-medium text-negative">{saveState.text}</span>}
          <span className={MUTED}>{tool === 'gcal' ? `${DEFAULTS_NOTE}${GC_NOTE_TAIL}` : DEFAULTS_NOTE}</span>
        </div>
        {saveState.kind === 'error' && (
          <div className="mt-2">
            <ErrorLine text={saveErrorText} code={saveState.code} />
          </div>
        )}
      </details>
    </section>
  )
}
