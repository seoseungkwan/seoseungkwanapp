'use client'

import Link from 'next/link'
import { useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { errorInfo, isErrorCode } from '@/lib/errors'
import type { BridgeState } from '@/types/bridge'
import type { DateRange } from '@/types/dates'
import type { ErrorCode } from '@/types/errors'
import { LOAD_SPANS, REVENUE_HINT, loadHint, planLoad, type LoadSpan } from './loadPlan'
import { longDate } from './sections/parts'
import type { StatsJob } from './SourcePicker'
import type { StatsRange } from './view'

// 기간 카드의 불러오기 칸 (stats-tabs REQ-9105 AC-9105.3 ~ 9105.8, REQ-9110 AC-9110.1, design.md §5 'LoadControls.tsx', 시안 docs/mockups/stats-tabs notes.md §4).
// 시안 B(ui-mockb AC-17205.1 .load-panel): 거르기 카드 오른쪽 칸에 놓이고 [이 기간 불러오기]는 작은 보조 단추(compact) · [더 불러오기]는 글 링크(ds.link)다 — 주 단추는 머리말 오른쪽.
// 비트 PC 'ready' = 오늘 진료 끝 · [이 기간 불러오기](지금 '불러올 기간: 지금 보는 기간'과 같은 일) · [더 불러오기 ▾].
// 아니면 [이 기간 불러오기] 자리에 지금 연결 안내(SourcePicker 글 그대로, 글 안 [비트에서 불러오기]만 [이 기간 불러오기]) + [더 불러오기 ▾].
// [더 불러오기] 판 = 넓은 불러오기 셋(누르자마자 시작) · 파일 칸 · 매출 줄 · 개인정보 줄(ready가 아니면 파일 칸·개인정보 줄만). 열었는지는 이 부품 상태에만 둔다.
// 숨은 파일 input은 판 밖에 늘 하나 그린다(판이 닫혀도 DOM에 있다, design.md §5): 판 안 [파일 고르기]는 그 input을 누르기만 한다.
// 오늘 진료 끝은 화면 상태다(빈 자리 단추도 같은 값을 쓴다). 파일 이름은 화면에만 있고 Worker·서버로 가지 않는다. PC 화면만 만든다

const HINT = 'text-small text-ink-2'
const PRIVACY = '환자 개인정보는 의원 PC 밖으로 나가지 않아요. 서버에는 숫자만 저장해요.'
const NO_BIT = '이 PC에서는 아직 비트에서 불러올 수 없어요'
const NO_HELPER_LINE = '도우미 프로그램이 없어요. 비트 PC 연결 화면에서 설치하면 [이 기간 불러오기]가 생겨요.'
const NO_BIT_LINE: Partial<Record<BridgeState, string>> = {
  'no-helper': NO_HELPER_LINE,
  'not-allowed': NO_HELPER_LINE, // 크롬에서 막힘(바로 잇기) — 도우미 없음과 같다
  'update-helper': '도우미 프로그램을 업데이트해야 해요. 비트 PC 연결 화면에서 업데이트하면 [이 기간 불러오기]가 다시 생겨요.',
  'update-extension': '크롬 확장 프로그램을 업데이트해야 해요. 비트 PC 연결 화면에서 업데이트하면 [이 기간 불러오기]가 다시 생겨요.',
}
const WORKING = { bit: '비트 PC에서 읽는 중이에요. 기간이 길면 1분쯤 걸려요.', file: '파일을 이 PC 안에서 읽는 중이에요.' } as const
// 판의 넓은 불러오기 셋(지금 보는 기간은 [이 기간 불러오기]가 맡는다). 이름 = 지금 단추 이름 + ' 불러오기'
const WIDE_SPANS = LOAD_SPANS.filter(({ span }) => span !== 'view')

// [더 불러오기] 판(시안 .menu 420px · 안쪽 6px): [더 불러오기] 아래 오른쪽 끝에 맞춰 뜬다
const PANEL = 'absolute top-full right-0 z-30 mt-2 w-105 not-print:max-md:inset-x-0 not-print:max-md:w-auto rounded-float border border-line bg-surface p-1.5 shadow-float'
const ITEM =
  'grid w-full cursor-pointer gap-0.5 rounded-control px-3 py-2 text-left transition not-aria-disabled:hover:bg-canvas focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-40'
const DIVIDER = 'mx-1.5 my-1.5 h-px bg-line'

function Message({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="grid min-w-0 flex-[1_1_280px] gap-0.5 text-small text-ink-2">
      <p className="text-body font-semibold text-ink">{title}</p>
      {children}
    </div>
  )
}

// 연결이 멈춘 상태: 글은 lib/errors.ts 한 곳에서 가져오고 번호를 함께 보인다. [다시 확인]은 새로 묻는다
function ConnectionStopped({ code, onRetry }: { code: ErrorCode; onRetry(): void }) {
  const info = errorInfo(code)
  return (
    <>
      <Message title={info.what}>
        <p>{info.fix}</p>
        <p className="text-caption tabular-nums">오류 번호 {code}</p>
      </Message>
      <button type="button" className={ds.button.secondary} onClick={onRetry}>
        다시 확인
      </button>
    </>
  )
}

// 'ready'가 아닐 때 [이 기간 불러오기] 자리의 연결 안내(지금 SourcePicker 비트 칸 그대로, AC-9105.7)
function Connection({ state, helloError, onRetry }: { state: BridgeState; helloError: string | null; onRetry(): void }) {
  if (state === 'no-extension') {
    return (
      <Message title="비트 PC의 크롬에서 불러올 수 있어요">
        <p>이 기기에서는 저장된 숫자만 보여요. 처방별 신환·재진과 보고 문장은 비트 PC에서 볼 수 있어요.</p>
      </Message>
    )
  }
  const line = NO_BIT_LINE[state]
  if (line !== undefined) {
    return (
      <>
        <Message title={NO_BIT}>
          <p>{line}</p>
        </Message>
        <Link href="/claim/setup" className={`${ds.button.secondary} no-underline`}>
          비트 PC 연결
          <Icon name="arrow" />
        </Link>
      </>
    )
  }
  if (state === 'busy') return <ConnectionStopped code="E-BRIDGE-BUSY" onRetry={onRetry} />
  if (state === 'disconnected') return <ConnectionStopped code="E-BRIDGE-DISCONNECTED" onRetry={onRetry} />
  // 연결 확인 중. hello가 번호로 끝나면 상태는 그대로이고 그 번호와 [다시 확인]을 보인다
  if (helloError !== null) return <ConnectionStopped code={isErrorCode(helloError) ? helloError : 'E-BRIDGE-BAD-REPLY'} onRetry={onRetry} />
  return <p className={HINT}>비트 PC 연결을 확인하는 중이에요.</p>
}

// 판 항목 하나: 이름(단추 이름) 아래 그 기간의 loadHint 글(단추 설명)
function WideItem({ name, hint, busy, onPick }: { name: string; hint: string; busy: boolean; onPick(): void }) {
  const nameId = useId()
  const hintId = useId()
  return (
    <button type="button" aria-labelledby={nameId} aria-describedby={hintId} aria-disabled={busy || undefined} className={ITEM} onClick={busy ? undefined : onPick}>
      <span id={nameId} className="text-body font-semibold text-ink">
        {name}
      </span>
      <span id={hintId} className={HINT}>
        {hint}
      </span>
    </button>
  )
}

type Props = {
  state: BridgeState
  helloError: string | null
  today: string
  range: StatsRange // 지금 보는 기간(판 항목 안내 글의 계획)
  job: StatsJob | null // 다른 일을 하는 동안 불러오기·판 항목·파일·오늘 진료 끝을 막는다
  closeToday: boolean
  onCloseToday(on: boolean): void
  onLoad(span: LoadSpan): void // [이 기간 불러오기] = 'view', 판 항목 = '1y'·'2y'·'all'. 오늘 진료 끝은 화면이 들고 있는 값을 쓴다
  onFiles(files: File[]): void
  onRetry(): void
}

export function LoadControls({ state, helloError, today, range, job, closeToday, onCloseToday, onLoad, onFiles, onRetry }: Props) {
  const ready = state === 'ready'
  const busy = job !== null
  const panelId = useId()
  const wrap = useRef<HTMLDivElement>(null)
  const moreRef = useRef<HTMLButtonElement>(null)
  const input = useRef<HTMLInputElement>(null)
  const [open, setOpen] = useState(false)
  // 판 항목 안내 글(계획은 글에만 쓴다. 누르면 고른 기간만 넘기고 화면이 같은 함수로 다시 세운다)
  const hints = useMemo(() => WIDE_SPANS.map(({ span }) => loadHint(today, range, planLoad(today, range, span))), [today, range])

  // 판 밖을 누르거나 Esc면 닫는다(Esc면 초점이 [더 불러오기]로). 열려 있는 동안만 듣는다
  useEffect(() => {
    if (!open) return
    const down = (event: MouseEvent) => {
      if (!(event.target instanceof Node) || !wrap.current?.contains(event.target)) setOpen(false)
    }
    const key = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      setOpen(false)
      moreRef.current?.focus()
    }
    document.addEventListener('mousedown', down)
    document.addEventListener('keydown', key)
    return () => {
      document.removeEventListener('mousedown', down)
      document.removeEventListener('keydown', key)
    }
  }, [open])

  const take = (list: FileList | null) => {
    const files = Array.from(list ?? [])
    if (!busy && files.length > 0) onFiles(files)
  }
  const pick = (span: LoadSpan) => {
    setOpen(false)
    onLoad(span)
  }

  return (
    <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2 not-print:max-md:relative">
      {ready ? (
        <>
          <label className="inline-flex min-h-8 cursor-pointer items-center gap-2 text-small font-medium text-ink">
            <span className={ds.checkboxWrap}>
              <input type="checkbox" checked={closeToday} disabled={busy} onChange={(event) => onCloseToday(event.target.checked)} className={ds.checkbox} />
              <svg aria-hidden="true" className={ds.checkboxMark} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                <path d="M3.5 8.5l3 3 6-7" />
              </svg>
            </span>
            오늘 진료 끝
          </label>
          <button type="button" aria-disabled={busy || undefined} className={ds.button.compact} onClick={busy ? undefined : () => onLoad('view')}>
            <Icon name="monitor" />
            {job === 'bit' ? '불러오는 중' : '이 기간 불러오기'}
          </button>
        </>
      ) : (
        <Connection state={state} helloError={helloError} onRetry={onRetry} />
      )}
      <div ref={wrap} className="relative not-print:max-md:static">
        <button ref={moreRef} type="button" aria-expanded={open} aria-controls={panelId} onClick={() => setOpen(!open)} className={ds.link}>
          <span>더 불러오기</span>
          <Icon name="chev" size={14} className={open ? 'rotate-180 transition' : 'transition'} />
        </button>
        <div id={panelId} hidden={!open} className={PANEL}>
          {ready && (
            <>
              {WIDE_SPANS.map(({ span, name }, i) => (
                <WideItem key={span} name={`${name} 불러오기`} hint={hints[i]!} busy={busy} onPick={() => pick(span)} />
              ))}
              <div data-divider="" aria-hidden="true" className={DIVIDER} />
            </>
          )}
          <div className={`flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2 ${HINT}`}>
            <button type="button" aria-disabled={busy || undefined} className={ds.button.secondarySmall} onClick={busy ? undefined : () => input.current?.click()}>
              <Icon name="upload" />
              파일 고르기
            </button>
            <span>또는 비트에서 내보낸 파일을 여기에 끌어다 놓아요</span>
          </div>
          <div data-divider="" aria-hidden="true" className={DIVIDER} />
          <div className="grid gap-1.5 px-3 pt-1.5 pb-2 text-caption text-muted">
            {ready && <p>{REVENUE_HINT}</p>}
            <p className="flex items-start gap-1.5">
              <Icon name="shield" size={14} className="mt-0.5 shrink-0 text-positive" />
              <span>{PRIVACY}</span>
            </p>
          </div>
        </div>
      </div>
      <input
        ref={input}
        type="file"
        multiple
        hidden
        accept=".xlsx,.xls,.csv"
        onChange={(event) => {
          take(event.target.files)
          event.target.value = '' // 같은 파일을 다시 고를 수 있게
        }}
      />
    </div>
  )
}

// 기간 카드 셋째 줄(AC-9105.4): 지금 보는 기간을 불러올 때의 안내(loadHint 'view') · 오늘 진료 끝 글(체크를 바꾸면 바로 바뀜).
// cover = 'view'가 함께 덮는 board 기간 + 비교 기간(spec stats-board AC-10027.7) — 단추와 같은 계획으로 안내한다
export function LoadHints({ today, range, closeToday, cover = null }: { today: string; range: StatsRange; closeToday: boolean; cover?: DateRange | null }) {
  const coverFrom = cover?.from ?? null
  const coverTo = cover?.to ?? null
  const hint = useMemo(
    () => loadHint(today, range, planLoad(today, range, 'view', coverFrom === null || coverTo === null ? null : { from: coverFrom, to: coverTo })),
    [today, range, coverFrom, coverTo],
  )
  const date = longDate(today)
  return (
    <div className={`flex items-start gap-2 ${HINT}`}>
      <Icon name="monitor" className="mt-0.5 shrink-0 text-muted" />
      <div className="min-w-0">
        <p>{hint}</p>
        <p>{closeToday ? `켜고 불러오면 오늘(${date}) 숫자도 끝난 날로 저장해요. 진료가 다 끝난 뒤에 켜 주세요.` : `꺼 두면 오늘(${date})은 진료 중이라, 어제까지만 끝난 날로 저장해요.`}</p>
      </div>
    </div>
  )
}

// 기간 카드 바로 아래 읽는 중 줄(AC-9105.8, 지금 글 그대로): 비트는 나눠 읽기·매출 진행 글(화면이 준다)이 있으면 그 글, 파일은 파일 글. 다시 저장·일 없음은 없음
export function WorkingLine({ job, progress }: { job: StatsJob | null; progress: string | null }) {
  if (job !== 'bit' && job !== 'file') return null
  return (
    <p className="mt-3 flex items-center gap-2 text-body text-ink-2">
      <Icon name="clock" className="shrink-0 text-accent" />
      <span>{job === 'bit' && progress !== null ? progress : WORKING[job]}</span>
    </p>
  )
}
