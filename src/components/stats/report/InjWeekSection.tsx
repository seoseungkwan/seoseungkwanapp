'use client'

import { Fragment, useEffect, useId, useMemo, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Section } from '@/components/stats/sections/parts'
import { groupKey, rowKey } from '@/components/stats/treatmentView'
import { errorCodeOf } from '@/components/stats/useStatsWorker'
import { ds } from '@/components/ui/classes'
import { addMonths, monthOf } from '@/lib/analytics/dates'
import { errorInfo } from '@/lib/errors'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import type { InjWeekAskFn, InjWeekPage, InjWeekSavedView } from '@/types/injWeek'
import type { StatsRxGroup } from '@/types/rxGroups'
import { InjComparePaper, InjWeekPaper } from './InjWeekPaper'
import { defaultInjGroup, injGroupChoice, savedAsk } from './injWeekSaved'
import { injPaper, savedClock, savedMonths, savedStamp, type InjPaperContext } from './injWeekText'

// 주차별 주사치료 현황 카드 (spec inj-week REQ-8402 · REQ-8404, design.md §6, 시안 docs/mockups/inj-week 3판).
// 보고 카드 안 월간 보고서 다음 h3 칸. 고르기 줄(달 ◀▶ · 주사 묶음 · 인쇄할 달 · [인쇄] · 고를 수 있는 달) → 직접 덧붙일 말 → 종이(달마다 두 장) → 종이 아래 글.
// 숫자는 통계 Worker가 이미 불러온 비트 자료로 센다(ask = useStatsWorker.injWeek). Worker로는 달 글자와 묶음 열쇠만 가고, 직접 쓴 말은 어디에도 보내거나 두지 않는다.
// 처음은 달 목록 없이 물어 Worker 기본 달을 받고 그 달을 고른 달로 둔다. 고른 달·묶음·[이 달만/최근 3달]·직접 쓴 말은 이 칸의 React 상태뿐이다.
// 새로 불러오면(loads가 바뀜) 같은 달·묶음으로 다시 묻고, 묻는 동안은 앞 종이를 그대로 둔다(AC-8402.7). 실패하면 종이 자리에 오류 카드다.
// Worker 답이 none·old-helper이면 칸을 그리지 않는다(AC-8402.1). 묶음이 하나도 없으면 묻지 않고 묶음 없음 상자다(AC-8402.5).
// [인쇄]는 <html data-print-mode="inj-week">를 둔 채 window.print()를 부르고 afterprint에서 지운다. 아래 인쇄 규칙은 그 표시가 있을 때만 종이(data-print-inj)만
// 이름 있는 쪽(@page inj-week, A4 가로)으로 종이마다 새 쪽에 낸다(AC-8404.1). 월간 보고서 인쇄 규칙은 그 표시가 있으면 비킨다(MonthlyReport, AC-8404.2).
// 규칙 글자에는 HTML로 바뀌는 글자(<·>·&)를 쓰지 않는다
// 저장본 카드(spec inj-save REQ-8205, design.md §4, 시안 docs/mockups/inj-save 시안 1): saved가 있으면 묻기 = savedAsk(읽은 저장본)이고 Worker 묻기·loads·loadedOn·groups는 쓰지 않는다.
// 달은 저장된 달만, 주사 묶음은 고른 달 저장본의 묶음 이름 하나(누를 수 없음), 고르기 줄 끝 안내 한 줄은 저장 시각 글, 종이 머리는 '… 저장'이다.
// 묶음 없음·기간 밖 상자와 [묶음 고치기]는 없다. 저장본이 없으면 고르기 줄 없이 상자, 읽기 실패면 고르기 줄 없이 오류 카드다
// 관리자 보는 의원 '주사 묶음' 고르기(spec inj-group REQ-8304, design.md §3, 시안 docs/mockups/inj-group 시안 1): saved.who 'admin'이고 saved.pick이 있을 때만
// 칸을 누를 수 있다(목록 = id 있고 처방 든 묶음, 값 = injGroupChoice). 바꾸면 잠시 잠그고 pick.choose(id) — 거짓이면 앞 값 + 실패 줄. 종이·달·인쇄는 저장본 그대로이고,
// 값 묶음 열쇠가 고른 달 저장본 grp와 다르면(저장본이 없으면 고른 묶음이 있으면) 안내 한 줄 다음에 '다음 저장부터' 줄이다. 저장본이 없어도 칸 하나만 있는 고르기 줄을 그린다

export type InjWeekAsk = InjWeekAskFn

const PRINT_MODE = 'inj-week'
const MODE = `html[data-print-mode="${PRINT_MODE}"]`
const PRINT_CSS = [
  '@media print {',
  '@page inj-week { size: A4 landscape; margin: 8mm; }',
  `${MODE} body *:not([data-print-inj], [data-print-inj] *, :has([data-print-inj])) { display: none !important; }`,
  `${MODE} :has([data-print-inj]) { margin: 0; padding: 0; border: 0; box-shadow: none; background: none; gap: 0; max-width: none; display: block; width: auto; min-width: 0; overflow: visible; }`,
  `${MODE} [data-print-inj] { page: inj-week; break-after: page; zoom: var(--inj-zoom, 0.94); min-height: 0; aspect-ratio: auto; height: auto; overflow: visible; box-shadow: none; border: 0; -webkit-print-color-adjust: exact; print-color-adjust: exact; }`,
  '}',
].join(' ')

const TITLE = '주차별 주사치료 현황'
const LEAD = '원장님별로 주마다 신환·재진 주사율과 진료비를 봐요. '
const DESC = `${LEAD}비트로 불러온 기간 안의 달만 고를 수 있어요.`
// 저장본 카드 글(inj-save AC-8205.2·8205.4·8205.6): 보는 중(관리자) · 그 병원
type Who = InjWeekSavedView['who']
const SAVED_DESC: Readonly<Record<Who, string>> = {
  admin: `${LEAD}그 병원 비트 PC가 저장한 달만 고를 수 있어요.`,
  clinic: `${LEAD}비트 PC가 저장한 달만 고를 수 있어요.`,
}
const SAVED_GROUP = '저장할 때 쓴 묶음이에요'
// 관리자 보는 의원 묶음 고르기(inj-group AC-8304.1~8304.3)
const PICK_TITLE = '고르면 다음 저장부터 그 묶음으로 세어요'
const pendingText = (name: string) => `다음 저장부터 '${name}' 묶음으로 세어요 · 그 병원 비트 PC가 웹앱을 처음 여는 날 저장돼요`
const PICK_FAILED_CODE = 'E-INJ-GROUP-SAVE-FAILED'
const PICK_FAILED = `${errorInfo(PICK_FAILED_CODE).what}. ${errorInfo(PICK_FAILED_CODE).fix}. 오류 번호 ${PICK_FAILED_CODE}`
const EMPTY_TITLE = '아직 저장된 주사치료 현황이 없어요'
const EMPTY_TEXT: Readonly<Record<Who, string>> = {
  admin: '그 병원 비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.',
  clinic: '비트 PC에서 웹앱을 열면(하루 한 번, 누를 것 없음) 최근 3달이 저절로 저장돼요. 그다음부터 여기서 볼 수 있어요.',
}
const savedNote = (who: Who, clock: string, months: string) =>
  who === 'admin' ? `그 병원 비트 PC에서 ${clock}에 저장한 숫자예요 · 저장된 달: ${months}` : `비트 PC에서 ${clock}에 저장한 숫자예요 · 이 PC에서 비트를 불러오면 새 숫자로 바뀌어요`
// 저장본 묻기의 묶음 열쇠: savedAsk는 묶음을 보지 않는다
const SAVED_KEY = 'saved'
const NO_GROUPS = '묶음 없음'
const MEMO = '총평에 직접 덧붙일 말'
const MEMO_PLACEHOLDER = '예: 재진 상담 문구 다시 정하기'
const MEMO_HINT = '이 칸은 저장되지 않아요. 인쇄할 때 총평 아래에 들어가요.'
const NO_GROUP_TITLE = '처방 묶음이 없어요'
const NO_GROUP_TEXT = "'주사'로 볼 처방 묶음이 있어야 주사율을 셀 수 있어요. [처방] 탭 '묶음별 추세'의 [묶음 고치기]에서 주사 묶음을 만들고 다시 불러오면 보여요."
const EDIT_GROUPS = '묶음 고치기'
// 종이 아래 글(AC-8402.3): 달 수로 고른다(한 달 두 장)
const CAPTIONS: Readonly<Record<number, string>> = {
  1: '[인쇄]를 누르면 이 종이 두 장(주차별 현황 · 원장님 비교)이 A4 가로로 나와요(원장님이 넷 이상이면 더 늘어요).',
  2: '최근 3달을 고르면 한 달에 두 장씩, 네 장이 인쇄돼요.',
  3: '최근 3달을 고르면 한 달에 두 장씩, 여섯 장이 인쇄돼요.',
}

// 고르기 줄(시안 .tools): 넘치면 다음 줄
const TOOLS = 'mt-3 flex flex-wrap items-center gap-x-4 gap-y-2'
const TOOL = 'inline-flex items-center gap-2 text-small text-st-ink-2'
// 달 ◀ YYYY년 M월 ▶(시안 .month)
const MONTH = 'inline-flex items-center overflow-clip rounded-control border border-line-strong bg-surface'
const MONTH_BUTTON = `h-8 w-8 cursor-pointer text-st-ink-2 hover:bg-canvas aria-disabled:cursor-default aria-disabled:text-st-muted aria-disabled:hover:bg-surface ${ds.focusRing}`
const MONTH_NAME = 'border-x border-line-strong px-3 leading-8 font-semibold text-st-ink'
const SELECT = `h-8 min-w-32 cursor-pointer rounded-control border border-line-strong bg-surface px-1.5 text-small text-ink transition hover:border-muted disabled:cursor-default disabled:text-st-muted ${ds.focusRing}`
const RANGE = 'text-caption text-st-muted'
// 고르기 줄 끝 한 줄(시안 .pending): 줄 폭 전체
const PENDING = 'basis-full text-caption text-accent-strong'
const PICK_FAIL = 'basis-full text-caption text-negative'
// 상자 둘(시안 .box): 테두리 + 옅은 바탕. 안에 상자가 없다
const BOX = 'mt-4 rounded-control border border-line-strong bg-st-canvas px-5 py-4'
const BOX_TITLE = 'text-st-15 leading-6 font-semibold text-st-ink'
const BOX_TEXT = 'mt-1 text-small text-st-ink-2'
// 직접 덧붙일 말(시안 .memo)
const MEMO_WRAP = 'mt-4 grid gap-1.5'
const MEMO_LABEL = 'text-small font-semibold text-st-ink-2'
const MEMO_FIELD = `min-h-14 w-full resize-y rounded-control border border-line-strong bg-surface px-3 py-2 text-small text-ink placeholder:text-muted focus-visible:border-accent focus-visible:ring-1 focus-visible:ring-accent focus-visible:outline-hidden`
// 종이들(시안 .papers): 종이는 A4 가로 폭 그대로이고 칸이 좁으면 종이 줄만 옆으로 밀린다(PC 화면만)
const PAPERS = 'mt-4 overflow-x-auto'
const PAPERS_LIST = 'grid w-max min-w-full justify-items-center gap-4'

// 인쇄 한 쪽 안쪽 폭·높이(96dpi). A4 가로 297×210mm에서 여백 8mm면 1062×733px이지만, 인쇄 창 여백이 '기본'(약 10mm)이어도
// 한 쪽에 들게 여유를 둔다(실제 PDF로 11월(덜 불러온 달) 1장이 724px에서 넘친 것을 보고 정함)
const PAGE_W = 1040
const PAGE_H = 700
const MIN_ZOOM = 0.75
// [인쇄] 직전: 종이마다 화면 폭(1120px) 그대로의 내용 높이를 재어 한 쪽에 들게 줄일 비율(--inj-zoom)을 둔다.
// 너무 작아지지 않게 0.75 아래로는 줄이지 않는다(그보다 길면 브라우저가 쪽을 나눈다 — 원장님이 아주 많을 때)
function fitPapers(box: HTMLElement | null): void {
  if (!box) return
  for (const paper of box.querySelectorAll<HTMLElement>('[data-print-inj]')) {
    paper.style.minHeight = '0'
    const w = paper.offsetWidth
    const h = paper.offsetHeight
    paper.style.minHeight = ''
    const zoom = Math.max(MIN_ZOOM, Math.min(1, w > 0 ? PAGE_W / w : 1, h > 0 ? PAGE_H / h : 1))
    paper.style.setProperty('--inj-zoom', zoom.toFixed(3))
  }
}
const CAPTION = 'text-caption text-st-muted'

type Span = 'one' | 'three'
// 마지막 답에서 그리는 것. hidden = none·old-helper(칸 없음)
type Shown = { kind: 'hidden' } | { kind: 'no-group' } | { kind: 'failed'; code: ErrorCode } | { kind: 'ready'; pages: InjWeekPage[]; groupName: string }

const monthName = (month: string) => `${Number(month.slice(0, 4))}년 ${Number(month.slice(5, 7))}월`
const monthNo = (month: string) => Number(month.slice(5, 7))
const dotted = (ymd: string) => ymd.replaceAll('-', '.')
// version = 불러온 횟수(Worker) 또는 저장본 달·시각 목록(저장본) — 바뀌면 같은 달도 다시 묻는다
const requestKey = (version: string, group: string, months: readonly string[]) => `${version}|${group}|${months.join(',')}`

// 묻는 달(AC-8402.3): 이 달만 = 고른 달, 최근 3달 = 그 앞 두 달 가운데 available에 있는 달(오래된 차례) + 고른 달.
// 고른 달은 늘 묻는다 — available에서 빠졌으면 Worker가 장 없이 새 available을 답하고 화면은 기간 밖 상자다(AC-8402.6)
function askedMonths(month: string, span: Span, available: readonly string[] | null): string[] {
  if (span === 'one') return [month]
  const before = [addMonths(month, -2), addMonths(month, -1)].filter((m) => available === null || available.includes(m))
  return [...before, month]
}

type Props = {
  ask: InjWeekAsk
  loads: number // 비트에서 불러온 횟수(새로 불러오면 는다)
  loadedOn: string // 마지막 비트 불러오기가 끝난 한국 날짜(종이 머리 'YYYY-MM-DD 불러옴')
  hospitalName: string
  groups: readonly StatsRxGroup[] // 처방별 추세 묶음
  onEditGroups(): void // [묶음 고치기]: 처방 탭 '묶음별 추세'의 묶음 고치기로
  saved?: InjWeekSavedView // 있으면 저장본 카드(inj-save REQ-8205)
}

export function InjWeekSection({ ask, loads, loadedOn, hospitalName, groups, onEditGroups, saved }: Props) {
  const ids = { month: useId(), span: useId(), memo: useId() }
  const [month, setMonth] = useState<string | null>(null)
  const [span, setSpan] = useState<Span>('one')
  const [picked, setPicked] = useState<string | null>(null)
  const [note, setNote] = useState('')
  const [info, setInfo] = useState<{ range: DateRange; available: string[] } | null>(null)
  const [shown, setShown] = useState<Shown | null>(null)
  // 묶음 고르기(AC-8304.2): 고르는 중인 묶음 id · 마지막 고르기 실패
  const [choosing, setChoosing] = useState<string | null>(null)
  const [pickFailed, setPickFailed] = useState(false)
  // 마지막으로 답을 받은 묻기(불러오기 수 · 묶음 열쇠 · 달). 같은 묻기를 되풀이하지 않는다
  const answered = useRef<string | null>(null)
  const papersBox = useRef<HTMLDivElement>(null)

  const state = saved?.state
  const rows = state?.kind === 'ready' ? state.rows : null
  // 저장본 묻기는 읽은 줄이 바뀔 때만 새로 만든다
  const fromSaved = useMemo(() => (rows === null ? null : savedAsk(rows)), [rows])
  const asking = fromSaved ?? ask
  const version = rows === null ? String(loads) : rows.map((row) => `${row.month}@${row.savedAt}`).join(',')

  // 처음 고른 묶음(AC-8402.2) = defaultInjGroup(처방이 든 묶음 가운데 이름에 '주사'가 든 첫 묶음, 없으면 첫 묶음)
  const choices = groups.filter((group) => group.codes.length > 0)
  const preset = defaultInjGroup(choices)
  const fallback = preset === null ? undefined : choices.find((group) => group.name === preset.name && groupKey(group.codes, group) === preset.key)
  const chosen = choices.find((group) => rowKey(group) === picked) ?? fallback
  // 저장본 모드는 묶음을 보지 않는다(열쇠는 상수). 읽기 실패·저장본 없음이면 묻지 않는다
  const key = saved !== undefined ? (rows !== null && rows.length > 0 ? SAVED_KEY : null) : chosen === undefined ? null : groupKey(chosen.codes, chosen)
  const groupName = chosen?.name ?? ''
  const months = month === null ? [] : askedMonths(month, span, info?.available ?? null)
  const monthsKey = months.join(',')

  useEffect(() => {
    if (key === null) return
    const asked = monthsKey === '' ? [] : monthsKey.split(',')
    if (answered.current === requestKey(version, key, asked)) return
    let current = true
    asking({ months: asked, group: key }).then(
      (view) => {
        if (!current) return
        if (view.kind !== 'ready') {
          answered.current = requestKey(version, key, asked)
          setShown(view.kind === 'no-group' ? { kind: 'no-group' } : { kind: 'hidden' })
          return
        }
        // 달 목록 없이 물었으면 Worker 기본 달(받은 장의 달, available이 비면 불러온 범위 첫 날의 달)을 고른 달로 둔다
        const first = view.pages[0]?.month.month ?? monthOf(view.range.from)
        answered.current = requestKey(version, key, asked.length > 0 ? asked : [first])
        if (asked.length === 0) setMonth((m) => m ?? first)
        setInfo({ range: view.range, available: view.available })
        setShown({ kind: 'ready', pages: view.pages, groupName })
      },
      (error: unknown) => {
        if (!current) return
        answered.current = requestKey(version, key, asked)
        setShown({ kind: 'failed', code: errorCodeOf(error) })
      },
    )
    return () => {
      current = false
    }
  }, [asking, version, key, monthsKey, groupName])

  const desc = saved === undefined ? DESC : SAVED_DESC[saved.who]
  // 고른 달 저장본(안내 한 줄·묶음 이름·다음 저장 줄)
  const pickedRow = rows?.find((row) => row.month === month) ?? null
  // 관리자 보는 의원 묶음 고르기(AC-8304.1): 목록 = id 있고 처방 든 묶음, 값 = 보이는 고른 묶음(고르는 중이면 방금 고른 id)의 저장 묶음
  const pick = saved?.who === 'admin' ? saved.pick : undefined
  const pickChoices = (pick?.groups ?? []).filter((group): group is StatsRxGroup & { id: string } => group.id !== null && group.codes.length > 0)
  const shownChosen = choosing ?? pick?.chosen ?? null
  const pickValue = injGroupChoice(pickChoices, shownChosen)
  // 다음 저장 줄(AC-8304.3·8304.4): 저장본이 있으면 값 묶음 열쇠 ≠ 고른 달 grp, 없으면 고른 묶음이 있을 때
  const pendingName =
    pick === undefined || pickValue === null
      ? null
      : rows !== null && rows.length > 0
        ? pickedRow !== null && groupKey(pickValue.codes, pickValue) !== pickedRow.grp
          ? pickValue.name
          : null
        : shownChosen !== null
          ? pickValue.name
          : null
  const choose = (id: string) => {
    if (pick === undefined || choosing !== null) return
    setChoosing(id)
    setPickFailed(false)
    void pick
      .choose(id)
      .catch(() => false)
      .then((ok) => {
        setChoosing(null)
        setPickFailed(!ok)
      })
  }
  const pickSelect =
    pickValue === null ? (
      <select disabled className={SELECT}>
        <option>{NO_GROUPS}</option>
      </select>
    ) : (
      <select value={pickValue.id ?? ''} title={PICK_TITLE} disabled={choosing !== null} onChange={(e) => choose(e.target.value)} className={SELECT}>
        {pickChoices.map((group) => (
          <option key={group.id} value={group.id}>
            {group.name}
          </option>
        ))}
      </select>
    )
  const pickLines = (
    <>
      {pendingName !== null && <span className={PENDING}>{pendingText(pendingName)}</span>}
      {pick !== undefined && pickFailed && (
        <span role="status" className={PICK_FAIL}>
          {PICK_FAILED}
        </span>
      )}
    </>
  )

  // 저장본 읽기 실패(AC-8205.7): 고르기 줄 없이 오류 카드
  if (saved !== undefined && state?.kind === 'failed') {
    return (
      <Section title={TITLE}>
        <p className="mt-1 text-small text-st-muted">{desc}</p>
        <div className="mt-4">
          <ErrorCard code={state.code} />
        </div>
      </Section>
    )
  }
  // 저장본 없음(AC-8205.6): 고르기 줄 없이 상자. 관리자 묶음 고르기가 있으면 '주사 묶음' 칸 하나뿐인 고르기 줄 + 상자(AC-8304.4)
  if (saved !== undefined && rows !== null && rows.length === 0) {
    return (
      <Section title={TITLE}>
        <p className="mt-1 text-small text-st-muted">{desc}</p>
        {pick !== undefined && (
          <div className={TOOLS}>
            <label className={TOOL}>
              주사 묶음
              {pickSelect}
            </label>
            {pickLines}
          </div>
        )}
        <div className={BOX}>
          <h4 className={BOX_TITLE}>{EMPTY_TITLE}</h4>
          <p className={BOX_TEXT}>{EMPTY_TEXT[saved.who]}</p>
        </div>
      </Section>
    )
  }

  // 첫 답을 기다리는 동안과 none·old-helper는 칸이 없다(묶음이 없으면 묻지 않고 상자)
  if (key !== null && (shown === null || shown.kind === 'hidden')) return null

  // 저장본 모드에는 묶음 없음·기간 밖 상자가 없다(AC-8205.3)
  const noGroup = saved === undefined && (key === null || shown?.kind === 'no-group')
  const failed = !noGroup && shown?.kind === 'failed' ? shown.code : null
  const outside = saved === undefined && !noGroup && failed === null && month !== null && info !== null && !info.available.includes(month)
  const pages = !noGroup && failed === null && !outside && shown?.kind === 'ready' ? shown.pages : []
  const printable = pages.length > 0
  const prev = month === null || info === null ? null : ([...info.available].reverse().find((m) => m < month) ?? null)
  const next = month === null || info === null ? null : (info.available.find((m) => m > month) ?? null)
  const ctx: InjPaperContext = { hospitalName, groupName: shown?.kind === 'ready' ? shown.groupName : groupName, loadedOn, note }
  // 장마다 그 달 저장본의 묶음 이름·저장 시각(AC-8205.5)
  const ctxOf = (page: InjWeekPage): InjPaperContext => {
    const row = rows?.find((r) => r.month === page.month.month)
    return row === undefined ? ctx : { ...ctx, groupName: row.group, savedAt: savedStamp(row.savedAt) }
  }

  const print = () => {
    if (!printable) return
    fitPapers(papersBox.current)
    const root = document.documentElement
    root.dataset.printMode = PRINT_MODE
    window.addEventListener('afterprint', () => delete root.dataset.printMode, { once: true })
    window.print()
  }

  return (
    <Section title={TITLE}>
      <style>{PRINT_CSS}</style>
      <p className="mt-1 text-small text-st-muted">{desc}</p>
      <div className={TOOLS}>
        {month !== null && (
          <span className={TOOL}>
            <span id={ids.month}>달</span>
            <span role="group" aria-labelledby={ids.month} className={MONTH}>
              <button type="button" aria-label="앞 달" aria-disabled={prev === null || undefined} onClick={prev === null ? undefined : () => setMonth(prev)} className={MONTH_BUTTON}>
                ◀
              </button>
              <b className={MONTH_NAME}>{monthName(month)}</b>
              <button type="button" aria-label="다음 달" aria-disabled={next === null || undefined} onClick={next === null ? undefined : () => setMonth(next)} className={MONTH_BUTTON}>
                ▶
              </button>
            </span>
          </span>
        )}
        <label className={TOOL}>
          주사 묶음
          {pick !== undefined ? (
            pickSelect
          ) : saved !== undefined ? (
            <select disabled title={SAVED_GROUP} className={SELECT}>
              <option>{pickedRow?.group ?? ''}</option>
            </select>
          ) : chosen === undefined ? (
            <select disabled className={SELECT}>
              <option>{NO_GROUPS}</option>
            </select>
          ) : (
            <select value={rowKey(chosen)} onChange={(e) => setPicked(e.target.value)} className={SELECT}>
              {choices.map((group) => (
                <option key={rowKey(group)} value={rowKey(group)}>
                  {group.name}
                </option>
              ))}
            </select>
          )}
        </label>
        <span className={TOOL}>
          <span id={ids.span}>인쇄할 달</span>
          <span role="group" aria-labelledby={ids.span} className={ds.segment.group}>
            {(
              [
                ['one', '이 달만'],
                ['three', '최근 3달'],
              ] as const
            ).map(([value, name]) => (
              <button
                key={value}
                type="button"
                aria-pressed={span === value}
                onClick={() => {
                  setSpan(value)
                }}
                className={`${ds.segment.button} ${span === value ? ds.segment.on : ds.segment.off}`}
              >
                {name}
              </button>
            ))}
          </span>
        </span>
        <button type="button" aria-disabled={!printable || undefined} onClick={print} className={ds.button.primarySmall}>
          인쇄
        </button>
        {saved !== undefined
          ? rows !== null &&
            pickedRow !== null && <span className={RANGE}>{savedNote(saved.who, savedClock(pickedRow.savedAt), savedMonths(rows.map((row) => row.month)))}</span>
          : info !== null && <span className={RANGE}>{`고를 수 있는 달: 비트로 불러온 기간(${dotted(info.range.from)} ~ ${dotted(info.range.to)}) 안`}</span>}
        {pickLines}
      </div>
      {noGroup ? (
        <div className={BOX}>
          <h4 className={BOX_TITLE}>{NO_GROUP_TITLE}</h4>
          <p className={BOX_TEXT}>{NO_GROUP_TEXT}</p>
          <button type="button" onClick={() => onEditGroups()} className={`mt-3 ${ds.button.accentOutlineSmall}`}>
            {EDIT_GROUPS}
          </button>
        </div>
      ) : failed !== null ? (
        <div className="mt-4">
          <ErrorCard code={failed} />
        </div>
      ) : outside && month !== null && info !== null ? (
        <div className={BOX}>
          <h4 className={BOX_TITLE}>{`${monthNo(month)}월은 불러온 기간 밖이에요`}</h4>
          <p className={BOX_TEXT}>
            {`지금 불러온 기간은 ${dotted(info.range.from)} ~ ${dotted(info.range.to)}예요. 위 기간 카드에서 ${monthNo(month)}월이 들어가게 고른 뒤 [이 기간 불러오기]를 누르면 보여요. 전월 대비를 보려면 그 앞 달(${monthNo(addMonths(month, -1))}월)도 함께 불러와 주세요.`}
          </p>
        </div>
      ) : (
        printable && (
          <>
            <div className={MEMO_WRAP}>
              <label htmlFor={ids.memo} className={MEMO_LABEL}>
                {MEMO}
              </label>
              <textarea id={ids.memo} value={note} placeholder={MEMO_PLACEHOLDER} onChange={(e) => setNote(e.target.value)} className={MEMO_FIELD} />
              <p className={CAPTION}>{MEMO_HINT}</p>
            </div>
            <div className={PAPERS} ref={papersBox}>
              <div className={PAPERS_LIST}>
                {pages.map((page) => {
                  const view = injPaper(page, ctxOf(page))
                  return (
                    <Fragment key={page.month.month}>
                      <InjWeekPaper view={view} />
                      <InjComparePaper view={view} />
                    </Fragment>
                  )
                })}
                <p className={CAPTION}>{CAPTIONS[pages.length] ?? CAPTIONS[3]}</p>
              </div>
            </div>
          </>
        )
      )}
    </Section>
  )
}
