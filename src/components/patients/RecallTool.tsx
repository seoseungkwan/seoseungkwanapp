'use client'

import { useCallback, useEffect, useId, useMemo, useRef, useState, type ReactNode } from 'react'
import { formatCount } from '@/components/charts/format'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { addDays, isYmd, todayInKorea } from '@/lib/analytics/dates'
import { josa } from '@/lib/calendar/josa'
import { isLive } from '@/lib/kakao/view'
import { DEFAULT_TEMPLATES } from '@/lib/patientMessages/defaults'
import { defaultSendDate, fillClinic, fillTemplate, type ClinicInfo } from '@/lib/patientMessages/fill'
import { recallSendRows } from '@/lib/patients/kakaoSend'
import type { ClosedInfo } from '@/lib/patients/revisit'
import { readTemplates, type MessageTemplate } from '@/lib/storage/messageTemplates'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { FilteredRecall, RecallCoverage, RecallFilters, RecallView, RevisitReply } from '@/types/patients'
import { CopyButton, CopyNoticeLine, type CopyNotice } from './CopyButton'
import { ExcelButton, KakaoButton, RevisitButton } from './ExcelButton'
import type { KakaoSetup } from './KakaoPanel'
import { KakaoSendPanel } from './KakaoSendPanel'
import { customRange, dayLabel } from './periods'
import { RecallKakao } from './RecallKakao'
import { RevisitPanel } from './RevisitPanel'
import { CheckMark, ErrorLine } from './rows/FollowupRows'
import { RecallRows } from './rows/RecallRows'
import type { ListSource } from './useBitList'
import type { ToolReply, ToolRequest } from './usePatientsWorker'
import type { RevisitSettings } from './useRevisitSettings'

// 정기 주사 문자 명단 도구(AC-612.1~612.4, 목업 rcTool). FollowupTool과 같은 방식이다: 화면은 거르지 않고 복사 글도 만들지 않는다. 고른 값을 filter로 보내 Worker가 거른 줄·복사 글을 받는다.
// 환자 값(이름·전화·차트번호)은 rows/RecallRows가 props로만 그린다. 여기서는 그리지 않는다. 복사 글은 Worker가 준 그대로 클립보드로만 가고 결과 줄에는 수만 보인다.
// 표의 체크는 고르기다(spec kakao-alimtalk REQ-11321): 고른 분께 [카톡 보내기](RecallKakao), [완료]를 누르면 `12월 14일 보냄`으로 표시한다. 보이는 줄만 세고 보낸다.
// 보냄 표시는 Worker → 도우미 저장으로만 간다(브라우저 저장소 없음). store.load는 부르지 않고, reload는 사용자가 [다시 불러오기]를 누를 때만 부른다(AC-604.8).
// 고르기 칸·문구 읽기는 FollowupTool 안의 것과 같은 모양이다(그 파일을 고치는 TASK가 아니라 여기 따로 둔다)
// [엑셀로 받기]·[리비짓 캘린더용 엑셀]과 그 칸은 F/U 명단과 같다(spec patients-excel). 정기 주사 보기 모양은 저장을 불러와야만 있어 넣음 표시는 늘 불러온 것이다

const EMPTY = '이 기간에 주사 날짜가 다가온 분이 없어요. 기간을 넓혀 보세요.'
const STORE_FAILED: Record<ListSource, string> = {
  bit: '기록을 이 PC에 저장하지 못했어요. 명단은 그대로 볼 수 있어요.',
  uis: '보냄 표시를 불러오지 못해 [완료]를 쓸 수 없어요. 명단은 그대로 볼 수 있어요.',
}
const TEMPLATES_FAILED = '문자 문구를 불러오지 못해 [문구 복사]를 쓸 수 없어요.'
const NO_NUMBERS = '복사할 번호가 없어요. 모두 번호 없는 분이에요.'
const MARK_FAILED = '보냄을 저장하지 못했어요. 다시 눌러 주세요.'
// Worker가 recall-mark 한 번에 받는 줄 수
const MARK_CHUNK = 1000

// 고르기 줄(목업 .flt·.fg·.acts·.ag). 휴대폰은 한 칸씩 쌓는다
const FILTER_BAR = 'mt-4 flex flex-wrap items-center gap-x-6 gap-y-3 border-t border-line pt-4 max-md:grid max-md:gap-3'
const FIELD = 'inline-flex flex-wrap items-center gap-x-3 gap-y-2 max-md:grid max-md:gap-1.5'
const FIELD_ROW = 'inline-flex flex-wrap items-center gap-x-3 gap-y-2 max-md:gap-x-4 max-md:gap-y-0'
const FIELD_NAME = 'whitespace-nowrap text-small font-semibold text-ink'
const RANGE = 'whitespace-nowrap text-small text-muted'
const ACTIONS = 'mt-4 flex flex-wrap items-center gap-x-6 gap-y-2 max-md:grid max-md:gap-3'
const ACTION_GROUP = 'inline-flex flex-wrap items-center gap-x-3 gap-y-2 max-md:grid max-md:gap-1'
const DATE_FIELD = 'w-40 max-md:w-full'
// 고르기 띠(시안 .pbar)
const PICK_BAR = 'mt-4 flex min-h-13 flex-wrap items-center gap-x-3 gap-y-2 rounded-control border border-line bg-canvas px-3.5 py-2 text-small text-ink-2'
const TEXT_BUTTON = `cursor-pointer rounded-control text-small font-medium text-accent underline-offset-3 transition hover:underline ${ds.focusRing}`

function Check({ label, checked, onChange }: { label: string; checked: boolean; onChange(next: boolean): void }) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2 whitespace-nowrap text-small text-ink max-md:min-h-11">
      <span className={ds.checkboxWrap}>
        <input type="checkbox" className={ds.checkbox} checked={checked} onChange={(event) => onChange(event.target.checked)} />
        <CheckMark />
      </span>
      {label}
    </label>
  )
}

/**
 * 날짜 칸 값 둘: 칸에 보이는 글자(text)와 쓰는 날짜(valid). 크롬 날짜 칸은 연도 첫 자리를 치는 순간 0002-11-02 같은 값을 낸다.
 * 이런 값은 쓰지 않고 글자만 둔다. 글자까지 되돌리면 연도를 칠 수 없다. 칸을 떠나면 쓰는 날짜로 맞춘다
 */
function useDayField(initial: string) {
  const [text, setText] = useState(initial)
  const [valid, setValid] = useState(initial)
  const change = (next: string) => {
    setText(next)
    if (isYmd(next)) setValid(next)
  }
  return { text, valid, change, settle: () => setText(valid) }
}

function DayInput({ label, field }: { label: string; field: ReturnType<typeof useDayField> }) {
  const id = useId()
  return (
    <span className={DATE_FIELD}>
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <input id={id} type="date" className={ds.input} value={field.text} onChange={(event) => field.change(event.target.value)} onBlur={field.settle} />
    </span>
  )
}

type Templates = { state: 'loading' } | { state: 'failed' } | { state: 'ready'; rows: readonly MessageTemplate[] }
type Listed = Pick<FilteredRecall, 'rows' | 'copy'>

/** 문구를 읽어 둔다. active일 때만 읽고, 열릴 때마다 다시 읽는다(문자 문구 도구에서 고친 글을 복사해야 한다). retry는 문구만 다시 읽는다(명단을 다시 읽지 않는다) */
function useTemplates(active: boolean) {
  const [templates, setTemplates] = useState<Templates>({ state: 'loading' })
  const [tries, setTries] = useState(0)
  useEffect(() => {
    if (!active) return
    let live = true
    setTemplates({ state: 'loading' })
    // supabaseBrowser가 던져도 같은 실패다. 읽기 실패를 빈 목록으로 바꾸지 않는다(기본 문구로 대신하게 된다)
    Promise.resolve()
      .then(() => readTemplates(supabaseBrowser()))
      .then(
        (rows) => {
          if (live) setTemplates({ state: 'ready', rows })
        },
        () => {
          if (live) setTemplates({ state: 'failed' })
        },
      )
    return () => {
      live = false
    }
  }, [active, tries])
  return { templates, retry: () => setTries((n) => n + 1) }
}

/** 쌓인 기록 안내(AC-612.2, 목업 .cov). 읽은 기록이 아예 없으면 말할 것이 없다 */
function Coverage({ coverage }: { coverage: RecallCoverage }) {
  const { records, from, short, trimmed, notes = [] } = coverage
  if (records === 0 && from === null && trimmed === 0) return null
  return (
    <div className="mt-4 space-y-1 rounded-control bg-canvas px-4 py-3 text-small text-ink-2">
      <p>
        이 PC에 쌓인 정기 주사 기록 <b className="font-semibold text-ink">{formatCount(records)}건</b>
        {from !== null && isYmd(from) && ` · ${from.slice(0, 4)}년 ${dayLabel(from)}부터`}
      </p>
      {short.map(({ label, months }) => (
        <p key={label}>
          {label}
          {josa(label, '은/는')} {months}개월마다 맞는데, 쌓인 기록이 아직 그만큼 길지 않아요. 그보다 오래전에 맞은 분은 아직 명단에 없어요.
        </p>
      ))}
      {trimmed > 0 && <p>기록이 많아 오래된 {formatCount(trimmed)}건을 뺐어요.</p>}
      {notes.map((note) => (
        <p key={note}>{note}</p>
      ))}
    </div>
  )
}

export function RecallTool({
  source = 'bit',
  view,
  storeCode,
  today,
  clinic,
  active,
  post,
  listen,
  reload,
  head,
  revisit,
  kakao,
}: {
  source?: ListSource
  view: RecallView
  /** 기록 저장 실패 번호(views.codes.store), 의사랑은 보냄 표시를 못 읽은 번호. 명단은 그대로 보인다 */
  storeCode?: string
  /** 이 명단을 읽은 날. 처음 기간·연락한 날·문구 날짜의 기준이다 */
  today: string
  /** [문구 복사] 글에 넣을 병원 정보(AC-6605.1). PatientsScreen이 한 번 읽어 넘긴다 */
  clinic: ClinicInfo
  /** 지금 보이는 도구인가. 다른 도구로 가도 살아 있어 고른 값·저장 답을 잃지 않는다 */
  active: boolean
  post(message: ToolRequest): void
  listen(listener: (message: ToolReply) => void): () => void
  /** [다시 불러오기] 누름에만 부른다 */
  reload(): void
  /** 도구 머리. 오른쪽에 놓을 요약을 받는다 */
  head(summary: ReactNode): ReactNode
  /** 리비짓 설정(useRevisitSettings)과 병원 정보의 휴진 정보. 없거나 '리비짓 사용'이 아니면 [리비짓 캘린더용 엑셀]이 없다 */
  revisit?: { settings: RevisitSettings; closed: ClosedInfo }
  /** 카톡알림을 켠 의원의 설정 · 문구(useKakaoSetup). 없으면 [카톡 보내기]가 없다(spec kakao-alimtalk AC-11317.1) */
  kakao?: KakaoSetup
}) {
  const fromField = useDayField(today)
  const toField = useDayField(addDays(today, 30))
  const [overdue, setOverdue] = useState(true)

  const { from, to } = customRange(fromField.valid, toField.valid)
  const filters = useMemo<RecallFilters>(() => ({ from, to, overdue }), [from, to, overdue])

  const [listed, setListed] = useState<Listed | null>(null)
  // 답을 기다리는 filter 수. 고르기를 바꾼 뒤 답이 오기 전에는 옛 기간의 글을 복사하지 못하게 막는다. Worker는 보낸 차례로 답한다
  const askedFilters = useRef(0)
  const [waiting, setWaiting] = useState(true)
  // 고른 줄 열쇠. 기간을 바꿔 안 보이게 된 줄은 세지도 보내지도 않는다(chosen)
  const [picked, setPicked] = useState<ReadonlySet<string>>(new Set())
  // [완료] 묶음: 아직 답이 안 온 줄 · 저장된 줄 · 처음 받은 오류 번호 · 표시한 날
  const finishing = useRef<{ left: Set<string>; done: Set<string>; code: string | null; day: string } | null>(null)
  const [saving, setSaving] = useState(false)
  const [finished, setFinished] = useState<{ count: number } | { code: string } | null>(null)
  // [되돌리기] 저장 답을 기다리는 줄
  const undoing = useRef(new Set<string>())
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(new Set())
  const [markErrors, setMarkErrors] = useState<ReadonlyMap<string, string>>(new Map())
  const [notice, setNotice] = useState<CopyNotice>(null)
  const [revisitOpen, setRevisitOpen] = useState(false)
  const [kakaoOpen, setKakaoOpen] = useState(false)
  // 환자에게 카톡 보내기(spec kakao-fu-send) 칸. 고르기 · [완료]와 따로라 [완료]를 눌러도 닫히지 않는다(보내던 것이 멈추지 않게)
  const [sendOpen, setSendOpen] = useState(false)
  // 카톡이 간 분의 보냄 표시가 저장 답을 기다리는 줄 → 보낸 날
  const sentMarks = useRef(new Map<string, string>())
  // 리비짓 칸은 excel·marked 답만 듣는다(filtered는 이 도구 몫)
  const listenRevisit = useCallback(
    (listener: (message: RevisitReply) => void) =>
      listen((message) => {
        if (message.type !== 'filtered' && message.type !== 'people') listener(message)
      }),
    [listen],
  )
  const { templates, retry } = useTemplates(active)

  useEffect(
    () =>
      listen((message) => {
        if (message.type === 'filtered') {
          if (message.tool !== 'recall') return
          askedFilters.current = Math.max(0, askedFilters.current - 1)
          setListed({ rows: message.rows, copy: message.copy })
          setWaiting(askedFilters.current > 0)
          return
        }
        // excel 답은 [엑셀로 받기]·리비짓 칸이 받는다. 리비짓 표시(v|)의 marked는 기다리는 열쇠가 아니라 아래에서 그냥 지나간다
        if (message.type !== 'marked') return
        // 뒤따르는 views로 Worker에 다시 묻기 전까지 줄이 잠깐 되돌아 보이지 않게 한다
        const show = (keys: ReadonlySet<string>, contactedOn: string | undefined) =>
          setListed((prev) => prev && { ...prev, rows: prev.rows.map((row) => (keys.has(row.key) ? { ...row, contacted: contactedOn !== undefined, contactedOn } : row)) })
        const code = message.ok ? null : (message.code ?? 'E-STORE-FAILED')
        const batch = finishing.current
        if (batch?.left.delete(message.key)) {
          if (code === null) batch.done.add(message.key)
          else batch.code ??= code
          if (batch.left.size > 0) return
          finishing.current = null
          setSaving(false)
          show(batch.done, batch.day)
          // 저장 안 된 분은 고른 채로 둔다
          setPicked((prev) => new Set([...prev].filter((key) => !batch.done.has(key))))
          setFinished(batch.code === null ? { count: batch.done.size } : { code: batch.code })
          if (batch.code === null) setKakaoOpen(false)
          return
        }
        const sentOn = sentMarks.current.get(message.key)
        if (sentOn !== undefined) {
          sentMarks.current.delete(message.key)
          if (code === null) show(new Set([message.key]), sentOn)
          else setMarkErrors((prev) => new Map(prev).set(message.key, code))
          return
        }
        if (!undoing.current.delete(message.key)) return
        setBusyKeys(new Set(undoing.current))
        if (code === null) show(new Set([message.key]), undefined)
        else setMarkErrors((prev) => new Map(prev).set(message.key, code))
      }),
    [listen],
  )

  // 고르기가 바뀌거나 표시가 바뀌어(view) 새 보기 모양이 오면 Worker에 다시 묻는다
  useEffect(() => {
    askedFilters.current += 1
    setWaiting(true)
    post({ type: 'filter', tool: 'recall', filters })
  }, [post, filters, view])

  // 다른 도구로 가면 복사 결과 줄을 지운다(목업 setTool)
  useEffect(() => {
    if (!active) setNotice(null)
  }, [active])

  // 복사할 번호가 없다는 줄은 지금 고른 것을 말하므로 고른 것이 바뀌면 지운다. '복사했어요'·복사 실패 줄은 지난 누름의 결과라 그대로 맞는 말이다(목업)
  useEffect(() => {
    setNotice((prev) => (prev?.text === NO_NUMBERS ? null : prev))
  }, [filters])

  const rows = listed?.rows ?? []
  const chosen = rows.filter((row) => picked.has(row.key))
  const none = chosen.length === 0

  function pick(keys: readonly string[], on: boolean) {
    setPicked((prev) => {
      const next = new Set(prev)
      for (const key of keys) {
        if (on) next.add(key)
        else next.delete(key)
      }
      return next
    })
    setFinished(null)
  }

  // 표시한 날은 누른 날이다(명단을 읽은 날이 아니다). 앞 저장의 답이 다 오기 전에는 다시 보내지 않는다
  function finish() {
    if (none || finishing.current || undoing.current.size > 0) return
    const keys = chosen.map((row) => row.key)
    const day = todayInKorea()
    finishing.current = { left: new Set(keys), done: new Set(), code: null, day }
    setSaving(true)
    setFinished(null)
    for (let at = 0; at < keys.length; at += MARK_CHUNK) post({ type: 'recall-mark', keys: keys.slice(at, at + MARK_CHUNK), on: true, today: day })
  }

  function undo(key: string) {
    if (finishing.current || undoing.current.has(key)) return
    undoing.current.add(key)
    setBusyKeys(new Set(undoing.current))
    setMarkErrors((prev) => new Map([...prev].filter(([one]) => one !== key)))
    setFinished(null)
    post({ type: 'recall-mark', keys: [key], on: false, today: todayInKorea() })
  }

  /** 카톡이 간 분을 바로 보냄으로 찍는다([완료]의 묶음과 따로) */
  function markSent(keys: string[]) {
    const day = todayInKorea()
    for (const key of keys) sentMarks.current.set(key, day)
    setMarkErrors((prev) => new Map([...prev].filter(([key]) => !keys.includes(key))))
    post({ type: 'recall-mark', keys, on: true, today: day })
  }

  const real = kakao !== undefined && isLive(kakao.settings)
  const phones = listed?.copy.phones ?? ''
  const missing = listed?.copy.missingPhones ?? 0
  const cannotCopy = waiting || rows.length === 0

  const summary = listed && (
    <p className="whitespace-nowrap text-small text-muted">
      <b className="font-semibold text-ink">{rows.length}명</b>
      {` · 아직 안 보낸 분 ${rows.filter((row) => !row.contacted).length}명`}
    </p>
  )

  const templateRows = templates.state === 'ready' ? (templates.rows.length ? templates.rows : DEFAULT_TEMPLATES) : []
  const template = templateRows.find((row) => row.kind === 'injection')
  const sendDate = defaultSendDate(today)
  // 읽는 중·못 읽음은 단추를 그리지 않는다(AC-9603.2)
  const revisitOn = revisit !== undefined && revisit.settings.state === 'ready' && revisit.settings.enabled

  return (
    <>
      {head(summary)}

      <div className={FILTER_BAR}>
        <div className={FIELD}>
          <span className={FIELD_NAME}>다음 예정일</span>
          <DayInput label="시작 날짜" field={fromField} />
          <span className={RANGE}>~</span>
          <DayInput label="끝 날짜" field={toField} />
        </div>
        <div className={FIELD_ROW}>
          <Check label="지난 예정 포함" checked={overdue} onChange={setOverdue} />
        </div>
      </div>
      <p className="mt-2 text-caption text-muted">처음에는 오늘부터 30일 뒤까지예요 · 지난 예정: 주사 날짜가 지났는데 아직 안 오신 분</p>

      <Coverage coverage={view.coverage} />

      {storeCode && (
        <div className="mt-3">
          <ErrorLine text={STORE_FAILED[source]} code={storeCode} onReload={reload} />
        </div>
      )}

      <div className={ACTIONS}>
        <div className={ACTION_GROUP}>
          <CopyButton
            text={listed?.copy.list ?? ''}
            label="명단 복사"
            disabled={cannotCopy}
            doneText={`복사했어요 · ${rows.length}명${missing ? ` (번호 없는 분 ${missing}명)` : ''}`}
            onResult={setNotice}
          />
          <CopyButton
            text={phones}
            label="번호 복사"
            disabled={cannotCopy}
            doneText={`번호 ${phones ? phones.split('\n').length : 0}개를 복사했어요${missing ? ` · 번호 없는 분 ${missing}명은 빠졌어요` : ''}`}
            // 줄은 있는데 번호가 하나도 없으면 빈 글로 클립보드를 덮어쓰지 않는다
            unavailable={phones ? undefined : NO_NUMBERS}
            onResult={setNotice}
          />
        </div>
        <div className={ACTION_GROUP}>
          <ExcelButton tool="recall" filters={filters} disabled={cannotCopy} post={post} listen={listen} onResult={setNotice} />
          {revisitOn && <RevisitButton open={revisitOpen} onToggle={() => setRevisitOpen((open) => !open)} />}
        </div>
        <div className={ACTION_GROUP}>
          {templates.state === 'failed' ? (
            <ErrorLine text={TEMPLATES_FAILED} code="E-PATIENTS-TEMPLATES-READ" onReload={retry} />
          ) : (
            <>
              <CopyButton
                text={() => fillClinic(fillTemplate(template?.body ?? '', sendDate), clinic)}
                label="문구 복사"
                disabled={!template}
                doneText={`복사했어요 · ${template?.name ?? ''} · ${dayLabel(sendDate)}`}
                onResult={setNotice}
              />
              <span className={RANGE}>주사 안내 · 문구 날짜 {dayLabel(sendDate)}</span>
            </>
          )}
        </div>
        {real && (
          <div className={ACTION_GROUP}>
            <KakaoButton open={sendOpen} onToggle={() => setSendOpen((open) => !open)} />
          </div>
        )}
      </div>
      <CopyNoticeLine notice={notice} />

      {revisitOn && (
        <RevisitPanel
          tool="recall"
          view={view}
          today={today}
          marksLoaded
          settings={revisit.settings}
          closed={revisit.closed}
          open={revisitOpen}
          post={post}
          listen={listenRevisit}
          reload={reload}
          onClose={() => setRevisitOpen(false)}
        />
      )}
      {kakao && real && sendOpen && <KakaoSendPanel src="recall" list={recallSendRows(rows)} day={null} kakao={kakao} onSent={markSent} />}
      {rows.length > 0 && (
        <div className={PICK_BAR}>
          {none ? (
            <span>아래 명단에서 보낼 분을 고르세요</span>
          ) : (
            <>
              <span>
                <b className="font-semibold text-ink">{chosen.length}명</b> 골랐어요
              </span>
              <button type="button" className={TEXT_BUTTON} onClick={() => pick([...picked], false)}>
                고른 것 지우기
              </button>
            </>
          )}
          <span className="ml-auto inline-flex flex-wrap items-center gap-x-3 gap-y-2">
            {finished && 'count' in finished && <span role="status">{finished.count}명을 보냄으로 표시했어요</span>}
            {kakao && !real && <KakaoButton open={kakaoOpen && !none} disabled={none} onToggle={() => setKakaoOpen((open) => !open)} />}
            <button type="button" aria-disabled={none || undefined} aria-busy={saving || undefined} className={ds.button.secondarySmall} onClick={finish}>
              <Icon name="check" />
              완료
            </button>
          </span>
        </div>
      )}
      {finished && 'code' in finished && (
        <div className="mt-2">
          <ErrorLine text={MARK_FAILED} code={finished.code} />
        </div>
      )}
      {kakao && !real && kakaoOpen && !none && <RecallKakao rows={chosen} kakao={kakao} />}

      {listed && (
        <RecallRows
          rows={rows}
          picked={picked}
          onPick={(key, on) => pick([key], on)}
          onPickAll={(on) =>
            pick(
              rows.filter((row) => !row.contacted).map((row) => row.key),
              on,
            )
          }
          onUndo={undo}
          busyKeys={busyKeys}
          markErrors={markErrors}
          emptyText={EMPTY}
        />
      )}
    </>
  )
}
