'use client'

import { useCallback, useEffect, useId, useRef, useState, type Dispatch, type SetStateAction } from 'react'
import { ShortNotice, useShortNotice } from '@/components/library/ShortNotice'
import { BOARD_TEMPLATES } from '@/components/stats/board/registry'
import { ds } from '@/components/ui/classes'
import { addDays, compareYmd, isYmd } from '@/lib/analytics/dates'
import { errorInfo } from '@/lib/errors'
import { readReportTemplates, saveReportTemplate } from '@/lib/storage/reportTemplates'
import type { ErrorCode } from '@/types/errors'
import type { BoardPeriod, GroupPicks, ItemId, SavedTemplate, TemplateId } from '@/types/statsBoard'
import { skipTag } from '../doctorSkip'
import { downloadHtml } from '../export/download'
import { Checklist } from './Checklist'
import { filePeriod, reportFileName } from './fileName'
import { Preview, type PreviewCard } from './Preview'
import { printReport } from './print'
import {
  chooseTemplate,
  isChanged,
  moreMonths,
  pickItems,
  pickMonth,
  rangeText,
  savedMap,
  startReport,
  templateOf,
  toggleItem,
  type ReportPer,
  type ReportState,
  type SavedTemplates,
} from './templates'

// 보고 탭(spec stats-board REQ-10021 · REQ-10028, design.md §8 · §13, 시안 docs/mockups/stats-board/index.html?s=report · ?s=report&per=2026-10 · notes.md '보고 탭').
// useReport — 고른 항목 · 틀 · 보고 기간은 이 창 상태다(틀 저장 전엔 서버에 안 감, AC-10021.5). 통계 화면이 한 번 부르고, 통계 탭 카드
//   '보고에 넣기 / 보고에서 빼기'(toggle)와 탭 줄 '보고 {고른 수}'(state.items.length)도 같은 것을 쓴다. 처음에 저장된 틀을 읽어,
//   그 사이 고르기를 시작하지 않았으면 저장된 틀로 고른다(AC-10021.4). 서버로 가는 것은 [틀로 저장]뿐이다.
// ReportTab — 위 줄(보고 틀 · 바뀜 · [이번 달 | 지난달 | 직접] · [다른 달 ▾] · 기간 글 · [틀로 저장] · [HTML로 받기] · [PDF로 받기]) + 왼쪽 320px 붙는
//   체크 목록 + 오른쪽 미리 보기. 보고 기간 BoardPeriod와 카드 그리기는 부모가 report.state(per · custom · month)로 만들어 준다(그 달 자료 —
//   이 기기에서 불러온 것 또는 저장본 m 열쇠, AC-10021.6 · AC-10028.3). 직접 기간은 비트 PC에서만(시안과 다르게 정한 것 8).
//   [다른 달 ▾]은 지난달 앞 10달(새 달부터), 저장본 board가 없는 달은 ' · 저장 안 됨'으로 고를 수 없다(savedMonths, AC-10028.1). 달을 고른 동안은
//   세 단추가 눌리지 않고 고르기 칸이 눌린 모양(accent)이며, 세 단추를 누르거나 틀을 바꾸면 '다른 달'로 돌아간다(AC-10028.2).
// [PDF로 받기]는 print.ts printReport({ 파일 이름(확장자 없이), 고른 수 }), [HTML로 받기]는 export/download.ts downloadHtml({ 파일 이름.html,
//   지금 고른 틀, 보고 기간 })을 부르고 돌려준 글을 알림으로 띄운다(두 파일은 TASK-10 · TASK-20이 채운다). 관리자 보는 중(readOnly)은 [틀로 저장]이 없다.
// 원장님 체크 칸(REQ-10044 AC-10044.6 · AC-10044.7): 통계 화면이 준 뺀 목록(skip)을 미리 보기 카드 ctx · 머리 꼬리표와 [HTML로 받기]에 넘긴다.
//   [PDF로 받기]는 미리 보기를 그대로 인쇄하므로 같은 뺀 목록이다
// 원장님 탭 묶음 고르기(REQ-10053 AC-10053.14, design.md §33): 통계 화면이 준 고른 묶음(picks)을 skip과 같은 길로 미리 보기 카드 ctx와
//   [HTML로 받기](downloadHtml 인자 picks)에 넘긴다. 보고 탭에서는 고르지 않는다(통계 탭에서 고른 것을 따르기만)

export type ReportStore = {
  read: () => Promise<SavedTemplate[]>
  save: (template: SavedTemplate) => Promise<void>
}

export type ReportControl = {
  state: ReportState
  saved: SavedTemplates // 저장된 틀(틀마다 항목)
  readError: ErrorCode | null
  set: Dispatch<SetStateAction<ReportState>>
  /** 통계 탭 '보고에 넣기 / 보고에서 빼기' */
  toggle: (id: ItemId) => void
  /** 지금 틀에 지금 고른 항목을 저장. 성공이면 true(저장된 틀도 바뀜) */
  save: () => Promise<boolean>
  reread: () => void
}

const STORE: ReportStore = { read: () => readReportTemplates(), save: (template) => saveReportTemplate(template) }
const READ_FAILED: ErrorCode = 'E-STATS-READ-FAILED'
const SAVE_FAILED: ErrorCode = 'E-STATS-SAVE-FAILED'
const CUSTOM_ONLY = '직접 기간은 비트 PC에서만 볼 수 있어요'
const FIRST_DAY = '2020-01-01' // 직접 기간 시작 하한(통계 탭 periodPick FIRST_DAY와 같음)
const PERS: readonly [ReportPer, string][] = [
  ['this', '이번 달'],
  ['last', '지난달'],
  ['custom', '직접'],
]

/** 보고 상태 + 저장된 틀. store는 시험이 바꿔 끼운다(바꿀 때마다 다시 읽으므로 고정된 값을 넘긴다) */
export function useReport(store: ReportStore = STORE): ReportControl {
  const [state, setState] = useState<ReportState>(() => startReport({}))
  const [saved, setSaved] = useState<SavedTemplates>({})
  const [readError, setReadError] = useState<ErrorCode | null>(null)
  const [readTurn, setReadTurn] = useState(0)
  const touched = useRef(false)

  useEffect(() => {
    let live = true
    store.read().then(
      (rows) => {
        if (!live) return
        const map = savedMap(rows)
        setSaved(map)
        setReadError(null)
        if (!touched.current) setState(startReport(map))
      },
      () => {
        if (live) setReadError(READ_FAILED)
      },
    )
    return () => {
      live = false
    }
  }, [store, readTurn])

  const set = useCallback<Dispatch<SetStateAction<ReportState>>>((next) => {
    touched.current = true
    setState(next)
  }, [])
  const toggle = useCallback((id: ItemId) => set((now) => toggleItem(now, id)), [set])
  const reread = useCallback(() => setReadTurn((turn) => turn + 1), [])

  const save = async (): Promise<boolean> => {
    const { tpl, items } = state
    try {
      await store.save({ tpl, items: [...items] })
    } catch {
      return false
    }
    setSaved((now) => ({ ...now, [tpl]: items }))
    return true
  }

  return { state, saved, readError, set, toggle, save, reread }
}

export type ReportTabProps = {
  report: ReportControl
  clinicName: string
  /** 보고 기간(부모가 report.state.per · custom으로 만든 것) */
  period: BoardPeriod
  /** 보고 기간 자료로 그린 카드(BoardCard mode='preview') */
  renderCard: PreviewCard
  /** 이 기기가 비트 PC라 직접 기간을 불러올 수 있음 */
  customOk: boolean
  /** 관리자 보는 중: [틀로 저장]을 그리지 않는다 */
  readOnly: boolean
  /** 저장본 board가 있는 달 'YYYY-MM'(다른 달 고르기에서 고를 수 있는 달, AC-10028.1) */
  savedMonths: readonly string[]
  /** 원장님 체크 칸에서 뺀 원장님 이름(없음 = 빈 목록, AC-10044.6) */
  skip?: readonly string[]
  /** 원장님 탭 묶음 고르기에서 고른 묶음(카드 id → 이름, 없음 = 빈 객체, AC-10053.14) */
  picks?: GroupPicks
}

const NO_SKIP: readonly string[] = []
const NO_PICKS: GroupPicks = {}

const BAR = 'rbar mt-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-st bg-surface px-4 py-3 shadow-st-card'
const SELECT_BOX = `h-8 cursor-pointer rounded-control border px-2 text-small ${ds.focusRing}`
const SELECT = `${SELECT_BOX} border-line-strong bg-surface font-medium text-ink-2`
const SELECT_ON = `${SELECT_BOX} border-accent-strong bg-accent-soft font-semibold text-accent-strong` // 다른 달을 고른 동안(SEG_ON과 같은 색)
const OTHER_MONTH = '다른 달'
const NOT_SAVED = ' · 저장 안 됨'
const SEG = 'inline-flex shrink-0 overflow-clip rounded-control border border-line-strong bg-surface'
const SEG_BUTTON = `h-7.5 cursor-pointer border-l border-line-strong px-3 text-small whitespace-nowrap first:border-l-0 aria-disabled:cursor-not-allowed aria-disabled:opacity-40 ${ds.focusRing}`
const SEG_ON = 'bg-accent-soft font-semibold text-accent-strong'
const SEG_OFF = 'font-medium text-ink-2 hover:bg-canvas'
const DATE = `h-7.5 rounded-control border border-line-strong bg-surface px-2 text-small text-ink-2 ${ds.focusRing}`
const TEXT_BUTTON = `inline-flex cursor-pointer items-center rounded-control text-small font-medium whitespace-nowrap text-accent underline-offset-3 hover:underline ${ds.focusRing}`

const minDay = (a: string, b: string) => (compareYmd(a, b) <= 0 ? a : b)

const errorLine = (code: ErrorCode) => {
  const { what, fix } = errorInfo(code)
  return `${what} · ${fix} · 오류 번호 ${code}`
}

export function ReportTab({ report, clinicName, period, renderCard, customOk, readOnly, savedMonths, skip = NO_SKIP, picks = NO_PICKS }: ReportTabProps) {
  const { state, saved, set } = report
  const { notice, say } = useShortNotice()
  const [saveFailed, setSaveFailed] = useState(false)
  const [saving, setSaving] = useState(false)
  const [downloading, setDownloading] = useState(false)
  const selectId = useId()

  const template = templateOf(state.tpl)
  const changed = isChanged(state, saved)
  const custom = state.per === 'custom'
  const pickedMonth = state.per === 'month' ? state.month : null
  const months = moreMonths(period.today, savedMonths)
  const lastDay = addDays(period.today, -1)
  const range = state.custom ?? period.range
  const baseName = reportFileName(clinicName, template.name, filePeriod(custom, period.range))

  const choose = (tpl: TemplateId) => {
    setSaveFailed(false)
    set(chooseTemplate(tpl, saved))
  }

  const pickPer = (per: ReportPer) => {
    if (per === 'custom' && !customOk) {
      say(CUSTOM_ONLY)
      return
    }
    // 세 단추를 누르면 고른 달은 지운다(고르기 칸은 '다른 달'로, AC-10028.2)
    set((now) =>
      per === 'custom'
        ? { ...now, per, month: null, custom: now.custom ?? { from: period.range.from, to: minDay(period.range.to, lastDay) } }
        : { ...now, per, month: null },
    )
  }

  // 다른 달 고르기: 첫 칸 '다른 달'(빈 값)은 고름이 아니다
  const chooseMonth = (month: string) => {
    if (month === '') return
    set((now) => pickMonth(now, month))
  }

  // 날짜 칸: 빈 칸 · 하한 앞 · 끝난 날 뒤는 받지 않는다. 시작이 끝보다 뒤면 끝을 맞추고, 끝이 시작보다 앞이면 시작을 맞춘다
  const okDay = (day: string) => isYmd(day) && compareYmd(day, FIRST_DAY) >= 0 && compareYmd(day, lastDay) <= 0
  const setFrom = (from: string) => {
    if (!okDay(from)) return
    set((now) => {
      const to = (now.custom ?? period.range).to
      return { ...now, custom: { from, to: compareYmd(from, to) > 0 ? from : to } }
    })
  }
  const setTo = (to: string) => {
    if (!okDay(to)) return
    set((now) => {
      const from = (now.custom ?? period.range).from
      return { ...now, custom: { from: compareYmd(to, from) < 0 ? to : from, to } }
    })
  }

  const saveTemplate = async () => {
    if (saving) return
    setSaving(true)
    setSaveFailed(false)
    const ok = await report.save()
    setSaving(false)
    if (ok) say(`'${template.name}' 틀에 저장했어요 · 다음에 열어도 이대로 골라져 있어요`)
    else setSaveFailed(true)
  }

  const getPdf = () => {
    const text = printReport({ fileName: baseName, count: state.items.length })
    if (text !== null) say(text)
  }

  const getHtml = async () => {
    if (downloading) return
    setDownloading(true)
    try {
      const text = await downloadHtml({ fileName: `${baseName}.html`, template: { ...template, items: [...state.items] }, period, skip, picks })
      if (text !== null) say(text)
    } catch {
      // 받기 실패의 알림 글은 download.ts가 돌려준다(TASK-20). 던지면 화면은 그대로 두고 다시 누를 수 있게만 한다
    } finally {
      setDownloading(false)
    }
  }

  return (
    <div>
      <div role="toolbar" aria-label="보고 틀과 기간" className={BAR}>
        <label htmlFor={selectId} className="text-small font-semibold text-st-ink">
          보고 틀
        </label>
        <select id={selectId} className={SELECT} value={state.tpl} onChange={(event) => choose(event.target.value as TemplateId)}>
          {BOARD_TEMPLATES.map((tpl) => (
            <option key={tpl.id} value={tpl.id}>
              {tpl.name}
            </option>
          ))}
        </select>
        {changed && <span className="text-small font-semibold text-warning">· 바뀜</span>}
        <span role="group" aria-label="보고 기간" className={SEG}>
          {PERS.map(([per, name]) => {
            const locked = per === 'custom' && !customOk
            return (
              <button
                key={per}
                type="button"
                aria-pressed={state.per === per}
                aria-disabled={locked ? true : undefined}
                title={locked ? CUSTOM_ONLY : undefined}
                className={`${SEG_BUTTON} ${state.per === per ? SEG_ON : SEG_OFF}`}
                onClick={() => pickPer(per)}
              >
                {name}
              </button>
            )
          })}
        </span>
        <select
          aria-label="다른 달 고르기"
          className={pickedMonth === null ? SELECT : SELECT_ON}
          value={pickedMonth ?? ''}
          onChange={(event) => chooseMonth(event.target.value)}
        >
          <option value="">{OTHER_MONTH}</option>
          {months.map((choice) => (
            <option key={choice.month} value={choice.month} disabled={!choice.saved}>
              {choice.saved ? choice.name : `${choice.name}${NOT_SAVED}`}
            </option>
          ))}
        </select>
        {custom ? (
          <span className="inline-flex items-center gap-1 text-small text-st-muted">
            <input type="date" aria-label="시작" className={DATE} min={FIRST_DAY} max={lastDay} value={range.from} onChange={(event) => setFrom(event.target.value)} />
            –
            <input type="date" aria-label="끝" className={DATE} min={FIRST_DAY} max={lastDay} value={range.to} onChange={(event) => setTo(event.target.value)} />
          </span>
        ) : (
          <span className="text-small text-st-muted">
            <b className="font-semibold text-st-ink">{rangeText(period.range)}</b>
            {period.partial && <span> (아직 세는 중)</span>}
          </span>
        )}
        {!readOnly && (
          <button type="button" className={ds.button.secondarySmall} aria-busy={saving ? true : undefined} onClick={() => void saveTemplate()}>
            틀로 저장
          </button>
        )}
        <span className="flex-1" />
        <button type="button" className={ds.button.secondarySmall} aria-busy={downloading ? true : undefined} onClick={() => void getHtml()}>
          HTML로 받기
        </button>
        <button type="button" className={ds.button.primarySmall} onClick={getPdf}>
          PDF로 받기
        </button>
        {saveFailed && (
          <p role="alert" className="w-full text-small text-negative">
            {errorLine(SAVE_FAILED)}
          </p>
        )}
        {report.readError !== null && (
          <div className="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
            <p role="alert" className="text-small text-negative">
              {errorLine(report.readError)}
            </p>
            <button type="button" className={TEXT_BUTTON} onClick={report.reread}>
              다시 읽기
            </button>
          </div>
        )}
      </div>
      {/* 체크 목록은 앱 머리 묶음(117px, shell/headerSize) + 통계 작은 탭 줄 54px + 16px = 187px에 붙고, 높이는 창 − 187 − 아래 16px.
          다른 의원 보는 중이면 작은 탭 줄이 띠(45px)만큼 내려 붙으니 체크 목록도 232px · 창 − 248px */}
      <div className="rlay mt-4 grid grid-cols-[320px_minmax(0,1fr)] items-start gap-6 max-md:grid-cols-1">
        <aside aria-label="보고에 넣을 항목" className="clist sticky top-46.75 flex max-h-[calc(100vh-203px)] flex-col group-has-[[data-view-band]]/app:top-58 group-has-[[data-view-band]]/app:max-h-[calc(100vh-248px)] rounded-st bg-surface shadow-st-card max-md:static max-md:max-h-none">
          <Checklist picked={state.items} onPick={(ids, on) => set((now) => pickItems(now, ids, on))} />
        </aside>
        <Preview
          clinicName={clinicName}
          templateName={template.name}
          changed={changed}
          period={period}
          items={state.items}
          renderCard={renderCard}
          onRemove={(id) => set((now) => pickItems(now, [id], false))}
          skip={skip}
          skipTag={skipTag(skip)}
          picks={picks}
        />
      </div>
      <ShortNotice notice={notice} />
    </div>
  )
}
