'use client'

import Link from 'next/link'
import { useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useKakaoHelperOn } from '@/components/kakao/useKakaoHelper'
import { ds } from '@/components/ui/classes'
import { todayInKorea } from '@/lib/analytics/dates'
import type { ScreenBridge } from '@/lib/bridge/workerSink'
import { isErrorCode } from '@/lib/errors'
import { isLive } from '@/lib/kakao/view'
import { clinicInfoOf } from '@/lib/patientMessages/fill'
import type { ClosedInfo } from '@/lib/patients/revisit'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { HelperGate } from '@/types/erp'
import type { BitListTool } from '@/types/patients'
import { doctorOptions, type DoctorChoice } from './doctors'
import { FollowupTool, type AskedPeriod } from './FollowupTool'
import { GcalTool } from './GcalTool'
import { useKakaoSetup } from './KakaoPanel'
import { LapsedTool } from './LapsedTool'
import { PLAN_HEAD, PlanCountTool } from './PlanCountTool'
import { RecallHead, recallDesc, shotLabels } from './RecallHead'
import { RecallTool } from './RecallTool'
import { ReservationTool } from './ReservationTool'
import { ErrorLine } from './rows/FollowupRows'
import { useContactShare } from './share/useContactShare'
import type { PatientsTool } from './tools'
import { useBitList, type BitListState } from './useBitList'
import { useCountsUpload } from './useCountsUpload'
import { INJECTION_READ_FAILED, useInjectionSettings } from './useInjectionSettings'
import { usePatientsWorker, type PatientsBridge, type PatientsWorkerApi, type PatientsWorkerHandle, type ReadProgress } from './usePatientsWorker'
import type { RevisitSettings } from './useRevisitSettings'

// 비트 PC의 환자 탭(AC-610, 목업 listHead·loadingView·errorView). 불러오는 중(진행)·오류·도구 자리를 그리고 도구 몸통을 자리(ToolSlot)에 넣는다(F/U는 TASK-11, 정기 주사는 TASK-12). 문자 문구 도구는 연결 상태와 상관없이 살아 있어야 해서 이 화면 밖(PatientsEntry)에 있다(AC-613.5).
// 도구를 바꿔도 다시 읽지 않는다(이 컴포넌트는 도구가 바뀌어도 그대로 있고, 읽기는 usePatientsWorker 한 곳). 한 종류가 실패하면 그 도구만 오류다(AC-604.3).
// 화면에 오는 것은 Worker가 만든 보기 모양·오류 번호뿐이다. 오류 글은 lib/errors.ts에서만 가져온다(건수 올리기 실패 줄만 목업 글이다)
// 남은 건수는 usePatientsWorker의 counts(views·marked 중 나중에 온 것)를 올린다(AC-614). 다시 읽는 동안 늦게 온 marked가 남아 있을 수 있어 두 명단의 보기 모양이 다 있을 때만 넘긴다.
// 비트 명단 두 도구(예약 문자 명단 · 장기 미방문 명단, spec patients-bit-lists)는 들어올 때 읽지 않고 처음 열 때 그 도구만 읽는다(useBitList, AC-2802.2).
// 읽는 중·도우미 업데이트 안내·오류는 여기서 그리고, 다 읽은 뒤에는 다시 읽는 동안·실패한 뒤에도 도구를 숨겨 두기만 해 고른 것을 잃지 않는다(AC-2802.4)
// 병원 정보(이름·전화·진료시간)는 여기서 한 번 읽어 명단 세 도구의 [문구 복사]에 넘긴다(AC-6605.1). 읽는 중·실패면 빈 정보라 문구 글이 그대로다
// 리비짓 설정(spec patients-excel)은 입구(PatientsEntry)가 들어올 때 한 번 읽어 넘긴다(도구 줄도 같은 값을 쓴다, spec revisit-gcal AC-9001.2). 휴진 정보(요일 진료시간·휴진일)는 병원 정보 줄을
// 읽었을 때(ready·saved)만 넘기고, 아니면 null이라 리비짓 칸은 일요일만 쉬는 날로 본다(design.md 3-5·5절)
// 구글 예약 명단(spec revisit-gcal)은 '리비짓 사용'이 켜진 의원만이고, 처음 열 때 만들어 그 뒤로는 숨기기만 한다(넣을 날짜·고친 값이 남는다, AC-9001.5).
// 전화번호를 F/U 읽기에서 찾으므로 F/U를 읽는 동안·실패면 그 머리로 F/U 읽는 중 줄·오류 카드를 그린다(AC-9001.4). 처음 열면 장기 미방문 읽기도 함께 시작한다(useBitList)
// 예정 인원(spec plan-count REQ-14907)도 구글 예약 명단처럼 F/U 읽기를 기다리고, 처음 열 때 만들어 그 뒤로는 숨기기만 한다. 지난 기록은 열어야 더 읽는다.
// 정기 주사 설정(spec plan-count)은 여기서 한 번 읽어 Worker(usePatientsWorker) · 정기 주사 머리(RecallHead) · 예정 인원 글이 같은 값을 쓴다
// 카톡알림 도구(spec kakao-alimtalk AC-11301.5)도 이 화면 밖(PatientsEntry)에 있다. 그동안 이 화면은 숨은 채 남아 명단을 다시 읽지 않는다

type ListTool = Exclude<PatientsTool, 'messages' | 'kakao'>
// 들어올 때 함께 읽는 두 도구(usePatientsWorker)
type EntryTool = 'followup' | 'recall'

const LIST_HEAD: Record<ListTool, { title: string; desc: string }> = {
  followup: { title: 'F/U 명단', desc: '다시 오시기로 한 날이 다가온 분이에요. 오시기 전날 문자로 알려 드려요.' },
  plan: PLAN_HEAD,
  reservations: { title: '예약 문자 명단', desc: '비트 예약 대기에 올라간 분이에요. 오시기 전날 문자로 알려 드려요.' },
  gcal: { title: '구글 예약 명단', desc: '예약 탭(구글 캘린더)에 있는 예약이에요. 리비짓에 넣으면 리비짓이 예약 카톡을 보내요.' },
  recall: { title: '정기 주사 문자 명단', desc: recallDesc([]) },
  lapsed: { title: '장기 미방문 명단', desc: '두 번 이상 오셨는데 한동안 안 오신 분이에요. 전화나 문자로 안부를 여쭤 보세요.' },
}

// 목업의 정기 주사 글 "처음 읽는 중…7개월치"는 쓰지 않는다: 화면은 첫 읽기인지 모르고, 읽는 달 수도 그때마다 다르다. 진행은 달로 보인다(AC-612.2)
const LIST_LOADING: Record<EntryTool, { title: string; unit: string; note: string }> = {
  followup: { title: '비트에서 F/U 명단을 읽는 중이에요', unit: '', note: '최근 30일을 읽어요. 다 읽을 때까지 이 창을 열어 두세요.' },
  recall: { title: '정기 주사 기록을 읽는 중이에요', unit: ' 달', note: '다 읽을 때까지 이 창을 열어 두세요.' },
}

// 비트 명단 읽는 중 글(AC-2802.3, 시안 loading)
const BIT_LOADING: Record<BitListTool, string> = {
  reservations: '비트에서 예약 명단을 읽는 중이에요',
  lapsed: '비트에서 오래 안 오신 분을 찾는 중이에요',
}
const KEEP_OPEN = '다 읽을 때까지 이 창을 열어 두세요.'

// 불러오는 중 줄: 위 1px line + 20(목업 .ld)
const loadingBox = 'mt-4 border-t border-line pt-5'

// 컴퓨터끼리 연락 표시 맞추기(spec account-share AC-20901.7). 저절로 다시 맞추므로 누를 것이 없다
const NOT_SHARED = '다른 컴퓨터와 연락 표시를 맞추지 못했어요. 이 컴퓨터에서 한 표시는 그대로 있어요.'

const COUNTS_FAILED = '휴대폰에서 볼 남은 건수를 올리지 못했어요. 명단은 그대로 쓸 수 있어요.'

/** 도구 머리(목업 head). right는 오른쪽 요약, desc는 정해 둔 설명 대신 쓸 글 */
export function ListHead({ tool, right, desc = LIST_HEAD[tool].desc }: { tool: ListTool; right?: ReactNode; desc?: string }) {
  const { title } = LIST_HEAD[tool]
  return (
    <div className="flex flex-wrap items-end justify-between gap-x-4 gap-y-2">
      <div>
        <h2 className="text-subtitle font-semibold text-ink">{title}</h2>
        <p className="mt-0.5 max-w-170 text-small text-muted">{desc}</p>
      </div>
      {right}
    </div>
  )
}

/** 도구 몸통 자리 */
export function ToolSlot({ tool, hidden, children }: { tool: PatientsTool; hidden?: boolean; children?: ReactNode }) {
  return (
    <div data-tool-slot={tool} hidden={hidden}>
      {children}
    </div>
  )
}

/** 통로를 잇는 동안(읽기 전). 비트를 읽는다고 말하지 않는다(휴대폰도 첫 화면에 이 글을 잠깐 본다) */
export function ConnectingView({ tool }: { tool: ListTool }) {
  return (
    <>
      <ListHead tool={tool} />
      <div role="status" className={`${loadingBox} text-small text-muted`}>
        비트 PC 연결을 확인하는 중이에요
      </div>
    </>
  )
}

/** 읽는 중 줄. head는 머리 도구(구글 예약 명단 · 예정 인원은 F/U 읽는 중 줄을 자기 머리 아래 그린다). null이면 머리가 따로 있다(정기 주사) */
function LoadingView({ tool, head = tool, progress }: { tool: EntryTool; head?: ListTool | null; progress: ReadProgress }) {
  const { title, unit, note } = LIST_LOADING[tool]
  return (
    <>
      {head && <ListHead tool={head} />}
      <div role="status" className={loadingBox}>
        <p className="flex flex-wrap items-baseline gap-x-3 gap-y-1 text-subtitle font-semibold text-ink">
          <span>{title}</span>
          {/* 몇 번째를 읽는지(다 읽고 기다리는 동안 전체를 넘지 않는다). plan 전에는 전체를 모른다 */}
          {progress.total > 0 && (
            <span className="text-accent-strong">
              {Math.min(progress.done + 1, progress.total)}/{progress.total}
              {unit}
            </span>
          )}
        </p>
        <p className="mt-1 max-w-150 text-small text-muted">{note}</p>
      </div>
    </>
  )
}

/** head가 null이면 머리가 따로 있다(정기 주사). others가 거짓이면 다른 도구도 같은 까닭으로 못 쓴다(의사랑은 자료가 하나다) */
export function ErrorView({ head, code, reason, onReload, others = true }: { head: ListTool | null; code: string; reason?: string; onReload(): void; others?: boolean }) {
  return (
    <>
      {head && <ListHead tool={head} />}
      <div className="mt-4 max-w-180">
        {/* 도우미가 새로 준 번호는 errors.ts에 글이 없다 → 번호만 */}
        {isErrorCode(code) ? (
          // reason은 usePatientsWorker가 정해 둔 낱말 목록으로 거른 E-PATIENTS-SOURCE 이유뿐이다(patients-source-reason)
          <ErrorCard code={code} detail={reason} />
        ) : (
          <p role="alert" className="rounded-control bg-negative-soft px-4 py-3 text-caption text-ink-2">
            오류 번호 {code}
          </p>
        )}
        <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
          <button type="button" className={`${ds.button.secondary} max-md:w-full`} onClick={onReload}>
            다시 불러오기
          </button>
          {others && <span className="text-small text-muted">다른 도구는 그대로 쓸 수 있어요.</span>}
        </div>
      </div>
    </>
  )
}

/** 비트 명단 읽는 중(AC-2802.3). 진행 숫자는 없다(도우미가 한 번에 보낸다) */
function BitLoadingView({ tool }: { tool: BitListTool }) {
  return (
    <>
      <ListHead tool={tool} />
      <div role="status" className={loadingBox}>
        <p className="text-subtitle font-semibold text-ink">{BIT_LOADING[tool]}</p>
        <p className="mt-1 max-w-150 text-small text-muted">{KEEP_OPEN}</p>
      </div>
    </>
  )
}

/** 도우미가 이 묶음보다 낮을 때(AC-2802.5, 시안 updateCard). 읽지 않는다 */
function UpdateHelperView({ tool }: { tool: BitListTool }) {
  return (
    <>
      <ListHead tool={tool} />
      <div className="mt-4 flex max-w-180 gap-2 rounded-control bg-accent-soft px-4 py-3 text-ink">
        <Icon name="monitor" className="mt-0.5 shrink-0 text-accent-strong" />
        <div>
          <p>
            <b className="font-semibold">도우미를 업데이트하면 보여요</b>
          </p>
          <p className="mt-0.5 text-small text-ink-2">새 도우미가 비트 예약과 오래 안 오신 분을 읽어 와요. 비트 PC 연결 화면에서 업데이트할 수 있어요.</p>
        </div>
      </div>
      <div className="mt-3">
        <Link href="/claim/setup" className={`${ds.button.secondary} no-underline max-md:w-full`}>
          <Icon name="monitor" className="text-ink-2" />
          비트 PC 연결
        </Link>
      </div>
    </>
  )
}

/** 비트 명단 도구의 다 읽기 전·실패 자리. 실패는 F/U 오류와 같은 카드다(AC-2802.6) */
function BitState({ tool, state, onReload }: { tool: BitListTool; state: BitListState<unknown>; onReload(): void }) {
  if (state.phase === 'old-helper') return <UpdateHelperView tool={tool} />
  if (state.phase === 'failed') return <ErrorView head={tool} code={state.code ?? 'E-BRIDGE-BAD-REPLY'} onReload={onReload} />
  return <BitLoadingView tool={tool} />
}

/** 건수 올리기 실패 줄(AC-614.4, 목업 page .up·errLine). 글과 번호뿐이라 환자 값이 그려질 길이 없다 */
function CountsFailedLine({ code, onRetry }: { code: string; onRetry(): void }) {
  return (
    // 도구 줄 아래 12, 도구 몸통 위 24·휴대폰 16(목업 .up·.tbody). 도구 자리 위 여백(24·휴대폰 16, PatientsEntry) 안에서 맞춘다
    <p role="alert" className="-mt-3 mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2 max-md:-mt-1 max-md:mb-4">
      <Icon name="stop" size={14} className="shrink-0 text-negative" />
      <span>{COUNTS_FAILED}</span>
      <span className="text-caption text-ink-2">오류 번호 {code}</span>
      <button
        type="button"
        className={`inline-flex cursor-pointer items-center rounded-control text-small font-medium text-accent underline-offset-3 transition hover:underline ${ds.focusRing} max-md:min-h-11`}
        onClick={onRetry}
      >
        다시 올리기
      </button>
    </p>
  )
}

/** 못 맞춤 줄. 건수 올리기 실패 줄과 같은 자리 · 같은 모양이다 */
function NotSharedLine() {
  return (
    <p role="status" className="-mt-3 mb-6 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2 max-md:-mt-1 max-md:mb-4">
      <Icon name="stop" size={14} className="shrink-0 text-negative" />
      <span>{NOT_SHARED}</span>
    </p>
  )
}

// 지금 도구의 불러오는 중·오류·빈 자리. 문자 문구·카톡알림은 이 화면이 그리지 않고, 비트 명단 두 도구는 BitState가 그린다.
// 구글 예약 명단 · 예정 인원은 F/U 읽기를 기다린다: 머리는 자기 것, 진행·번호는 F/U(AC-9001.4).
// 정기 주사의 머리는 여기 없다(RecallHead가 늘 같은 자리에 그린다). 정기 주사 설정을 못 읽은 번호는 errors.ts 글이 리비짓 설정이라 이 설정의 글로 보이고 설정만 다시 읽는다
function ToolState({ tool, load, reloadInjections }: { tool: PatientsTool; load: PatientsWorkerApi; reloadInjections(): void }) {
  if (tool === 'gcal' || tool === 'plan') {
    if (load.status === 'loading') return <LoadingView tool="followup" head={tool} progress={load.progress.followup} />
    const code = load.views?.codes.followup
    if (code) return <ErrorView head={tool} code={code} reason={load.views?.reasons?.followup} onReload={load.reload} />
    return <ToolSlot tool={tool} />
  }
  if (tool !== 'followup' && tool !== 'recall') return null
  const head = tool === 'recall' ? null : tool
  if (load.status === 'loading') return <LoadingView tool={tool} head={head} progress={load.progress[tool]} />
  const code = load.views?.codes[tool]
  if (tool === 'recall' && code === 'E-PATIENTS-SETTINGS-READ') {
    return (
      <div role="alert" className="mt-4">
        <ErrorLine text={INJECTION_READ_FAILED} code={code} onReload={reloadInjections} />
      </div>
    )
  }
  if (code) return <ErrorView head={head} code={code} reason={load.views?.reasons?.[tool]} onReload={load.reload} />
  return <ToolSlot tool={tool} />
}

export function PatientsScreen({
  tool,
  bridge,
  worker,
  helperVersion,
  gate,
  revisitSettings,
  share,
  onTool,
}: {
  tool: PatientsTool
  bridge: PatientsBridge & Pick<ScreenBridge, 'call'>
  worker: PatientsWorkerHandle
  /** hello의 도우미 버전. 비트 명단 두 도구가 읽을 수 있는지 본다(AC-2802.5) */
  helperVersion?: string
  /** 입구가 한 번 읽은 리비짓 설정(useRevisitSettings). 도구 줄·명단 도구가 같은 값을 쓴다 */
  revisitSettings: RevisitSettings
  /** 도우미에 처방코드를 물을 수 있는지([정기 주사 정하기]의 코드 찾기) */
  gate: HelperGate
  /** 같은 병원 컴퓨터끼리 연락 표시를 맞추는가(체험판 · 관리자 보기 중에는 아니다) */
  share?: boolean
  /** 다른 도구로 간다(예정 인원의 [오실 분 명단 보기]) */
  onTool(tool: PatientsTool): void
}) {
  const injections = useInjectionSettings()
  const load = usePatientsWorker(bridge, worker, injections.plan)
  const bits = useBitList({ stream: bridge.stream, worker, tool, helperVersion, renew: load.reload })
  const { reservations, lapsed } = bits
  const views = load.status === 'done' ? load.views : null
  const followup = views && !views.codes.followup ? views.followup : null
  const recall = views && !views.codes.recall ? views.recall : null
  const upload = useCountsUpload(supabaseBrowser(), followup && recall ? load.counts : null)
  const clinicView = useClinicProfile()
  // 도우미 저장이 읽힌 뒤에만 맞춘다. 병원 정보를 읽기 전에는 의사랑 병원도 잠깐 이 화면이라 기다린다
  const notShared = useContactShare({ worker, bridge, on: share === true, ready: load.status === 'done' && load.views !== null && bits.storeCode === null && clinicView.state !== 'loading' })
  const clinic = useMemo(() => clinicInfoOf(clinicView), [clinicView])
  const revisit = useMemo(() => {
    const closed: ClosedInfo =
      clinicView.state === 'ready' && clinicView.saved ? { hours: clinicView.profile.hours, closedDates: clinicView.profile.closedDates } : null
    return { settings: revisitSettings, closed }
  }, [clinicView, revisitSettings])
  // [카톡 보내기](spec kakao-alimtalk REQ-11317 · kakao-fu-send REQ-15004): 카톡알림을 켠 의원의 F/U · 정기 주사, '환자에게 보내기'를 켰으면 예약 문자 · 구글 예약까지
  const setup = useKakaoSetup({ name: clinicView.name, tel: clinicView.profile.phone }, tool === 'kakao')
  const real = setup !== undefined && isLive(setup.settings)
  // 환자에게 보내는 의원만 도우미 카톡 통로를 쓴다(아니면 잇지 않은 것으로 넘겨 아무것도 묻지 않는다). 칸을 접어도 보내던 한 분의 답은 여기서 받는다
  const helper = useKakaoHelperOn(
    { state: real ? 'ready' : 'disconnected', hello: helperVersion ? { state: 'ready', helperVersion, helperUpdateAvailable: false } : null, stream: bridge.stream },
    worker,
  )
  const kakao = setup && real ? { ...setup, helper } : setup
  // 구글 예약 명단: '리비짓 사용'이 켜진 의원만. 처음 열 때 만들고 그 뒤로는 숨기기만 한다
  const gcalOn = revisitSettings.state === 'ready' && revisitSettings.enabled
  const [gcalOpened, setGcalOpened] = useState(tool === 'gcal')
  if (tool === 'gcal' && !gcalOpened) setGcalOpened(true)
  const gcalShown = gcalOn && gcalOpened && followup !== null
  const [planOpened, setPlanOpened] = useState(tool === 'plan')
  if (tool === 'plan' && !planOpened) setPlanOpened(true)
  const planShown = planOpened && followup !== null
  // 예정 인원에서 F/U 명단을 열 때의 기간. 명단 도구가 새 값일 때만 맞춘다
  const [asked, setAsked] = useState<AskedPeriod | null>(null)
  // 원장님별로 보기(spec fu-doctor): F/U 명단과 예정 인원이 같은 고르기를 쓴다. 다시 읽어 고른 분이 목록에 없으면 전체다
  const [doctor, setDoctor] = useState<string | undefined>()
  const doctorList = useMemo(() => (followup ? doctorOptions(followup, load.later) : []), [followup, load.later])
  const doctors: DoctorChoice = { options: doctorList, value: doctorList.some(({ code }) => code === doctor) ? doctor : undefined, onPick: setDoctor }
  const labels = shotLabels(injections.plan)
  // 정기 주사의 머리는 처음 열 때 만들어 그 뒤로는 숨기기만 한다([정기 주사 정하기] 칸에서 고치던 것이 남는다)
  const [recallOpened, setRecallOpened] = useState(tool === 'recall')
  if (tool === 'recall' && !recallOpened) setRecallOpened(true)
  const [recallSummary, setRecallSummary] = useState<HTMLDivElement | null>(null)
  // 장기 미방문 읽기가 끝났다(다 읽음·실패·도우미가 낮음). GcalTool은 한 번만 기다린다(AC-9004.5)
  const lapsedSettled = lapsed.phase === 'ready' || lapsed.phase === 'failed' || lapsed.phase === 'old-helper'
  return (
    <>
      {upload.error && tool !== 'kakao' && <CountsFailedLine code={upload.error} onRetry={upload.retry} />}
      {notShared && tool !== 'kakao' && tool !== 'messages' && <NotSharedLine />}
      {/* 명단 도구는 다 읽은 뒤에는 다른 도구로 가도 살아 있다(숨기기만): 고른 기간·늦게 온 저장 답·오류 줄을 잃지 않는다 */}
      {followup && (
        <ToolSlot tool="followup" hidden={tool !== 'followup'}>
          <FollowupTool
            view={followup}
            storeCode={views?.codes.recall}
            clinic={clinic}
            active={tool === 'followup'}
            post={load.post}
            listen={load.listen}
            reload={load.reload}
            head={(summary) => <ListHead tool="followup" right={summary} />}
            revisit={revisit}
            kakao={kakao}
            past={load.later.past}
            onRetryPast={load.retryLater}
            asked={asked}
            doctors={doctors}
          />
        </ToolSlot>
      )}
      {planShown && (
        <ToolSlot tool="plan" hidden={tool !== 'plan'}>
          <PlanCountTool
            counts={{ ...load.later, today: followup.read.to, want: load.wantMonths, retry: load.retryLater }}
            labels={labels}
            recallOff={recall === null}
            head={<ListHead tool="plan" />}
            names={{ view: followup, storeCode: views?.codes.recall, post: load.post, listen: load.listen }}
            onList={(from, to) => {
              setAsked({ from, to })
              onTool('followup')
            }}
            doctors={doctors}
          />
        </ToolSlot>
      )}
      {recallOpened && (
        <div hidden={tool !== 'recall'}>
          <RecallHead
            head={(right) => <ListHead tool="recall" desc={recallDesc(labels)} right={right} />}
            summaryRef={setRecallSummary}
            settings={injections}
            call={bridge.call}
            gate={gate}
          />
        </div>
      )}
      {recall && (
        <ToolSlot tool="recall" hidden={tool !== 'recall'}>
          <RecallTool
            view={recall}
            storeCode={views?.codes.store}
            // 정기 주사 보기 모양에는 날짜가 없어 F/U 보기 모양의 읽은 날을 쓴다. F/U가 실패했으면 오늘이다
            today={views?.followup?.read.to ?? todayInKorea()}
            clinic={clinic}
            active={tool === 'recall'}
            post={load.post}
            listen={load.listen}
            reload={load.reload}
            head={(summary) => recallSummary && createPortal(summary, recallSummary)}
            revisit={revisit}
            kakao={kakao}
          />
        </ToolSlot>
      )}
      {reservations.ready && (
        <ToolSlot tool="reservations" hidden={tool !== 'reservations' || reservations.phase !== 'ready'}>
          <ReservationTool
            read={reservations.ready}
            storeCode={bits.storeCode}
            clinic={clinic}
            active={tool === 'reservations' && reservations.phase === 'ready'}
            post={load.post}
            listen={load.listen}
            markMany={bits.markMany}
            reload={() => bits.reload('reservations')}
            reloadStore={load.reload}
            head={(summary) => <ListHead tool="reservations" right={summary} />}
            kakao={kakao}
          />
        </ToolSlot>
      )}
      {lapsed.ready && (
        <ToolSlot tool="lapsed" hidden={tool !== 'lapsed' || lapsed.phase !== 'ready'}>
          <LapsedTool
            read={lapsed.ready}
            storeCode={bits.storeCode}
            active={tool === 'lapsed' && lapsed.phase === 'ready'}
            post={load.post}
            listen={load.listen}
            reload={() => bits.reload('lapsed')}
            reloadStore={load.reload}
            head={(summary) => <ListHead tool="lapsed" right={summary} />}
          />
        </ToolSlot>
      )}
      {gcalShown && (
        <ToolSlot tool="gcal" hidden={tool !== 'gcal'}>
          <GcalTool
            followup={followup}
            today={followup.read.to}
            lapsedSettled={lapsedSettled}
            storeCode={views?.codes.recall}
            post={load.post}
            listen={load.listen}
            reload={load.reload}
            head={(right) => <ListHead tool="gcal" right={right} />}
            revisit={revisit}
            kakao={kakao}
          />
        </ToolSlot>
      )}
      {(tool === 'reservations' || tool === 'lapsed') && bits[tool].phase !== 'ready' && (
        <BitState tool={tool} state={bits[tool]} onReload={() => bits.reload(tool)} />
      )}
      {!(followup && tool === 'followup') && !(recall && tool === 'recall') && !(gcalShown && tool === 'gcal') && !(planShown && tool === 'plan') && (
        <ToolState tool={tool} load={load} reloadInjections={injections.reload} />
      )}
    </>
  )
}
