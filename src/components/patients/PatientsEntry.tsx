'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useEffect, useState } from 'react'
import { useBridge, type UseBridge } from '@/components/claim/useBridge'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { Icon } from '@/components/common/Icon'
import { useDemo } from '@/components/demo/useDemo'
import { helperGate } from '@/components/erp/gate'
import { KakaoTool, KakaoToolOpening } from '@/components/kakao/KakaoTool'
import { useHandheld } from '@/components/shell/handheld'
import { useHiddenTabs } from '@/components/shell/role'
import { useReadOnly } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { PageHeadline } from '@/components/ui/PageHeadline'
import { useUisPull } from '@/components/uispull/PullContext'
import type { BridgeState } from '@/types/bridge'
import { CountsOnly } from './CountsOnly'
import { PatientsFrame, TOOL_ITEMS } from './PatientsFrame'
import { ConnectingView, PatientsScreen, ToolSlot } from './PatientsScreen'
import { toolHref, type KakaoAt, type PatientsTool } from './tools'
import { UisPatients } from './UisPatients'
import { usePatientsWorkerObject } from './usePatientsWorker'
import { useRevisitSettings, type RevisitSettings } from './useRevisitSettings'

// /patients 입구(REQ-610, 목업 page·toolBody·connectView·busyView). 맨 위 도구 단추 줄 아래에 연결 상태로 도구 자리를 고른다(ClaimEntry와 같은 갈래).
// - 확장 없는 곳·휴대폰: 명단 도구 → 건수만
// - 도우미 없음·업데이트·끊김(연결 중에 hello가 번호로 끝난 경우 포함): 명단 도구 → 비트 PC 연결 안내. 폰 · 태블릿은 도우미를 깔 수 없어 건수만(phone-app AC-19312.1:
//   폰 크롬은 도우미 허용을 '막힘' · '묻기 전'으로 답해 no-extension이 아니라 이 갈래로 온다)
// - 다른 창 작업 중: 안내 + [건수만 보기](그 자리에서 건수). 글은 환자 탭 전용이다(docs/mockups/patients/README.md)
// - 연결됨: PatientsScreen
// 리비짓 설정(revisit_settings 한 줄)은 여기서 들어올 때 한 번 읽어 도구 줄과 명단 도구(PatientsScreen)가 같은 값을 쓴다(spec revisit-gcal AC-9001.2).
// '리비짓 사용'이 켜진 의원(읽음·enabled)만 도구 줄에 구글 예약 명단이 있고, 아니면(읽는 중·못 읽음·줄 없음) ?tool=gcal도 F/U 명단으로 그린다(AC-9001.1·9001.2).
// 문자 문구 도구는 환자 정보가 없어 어느 상태에서나 자기 자리다(AC-613.5). 그래서 이 연결 갈래 밖에 하나만 둔다: 고치는 동안 연결 상태가 바뀌거나 다른 도구로 갔다 와도
// 다시 만들어지지 않아 고친 글을 잃지 않는다. 처음 열 때 만들고(열지 않으면 문구를 읽지 않는다) 그 뒤로는 숨기기만 한다
// 카톡알림 도구(spec kakao-alimtalk AC-11301.5)도 어느 상태에서나 열리지만, 확장이 연결 하나만 받으므로 명단이 쥔 통로와 환자 Worker를 함께 쓴다 → Connected 안에 있다.
// 여는 동안 명단 화면은 숨은 채 남고(다시 읽지 않는다), 카톡알림은 떠나면 뗀다(1분마다 읽기가 뒤에서 돌지 않게). 카톡알림이 숨겨진 원장에게는 도구 줄에 없고 ?tool=kakao도 F/U 명단이다(AC-11301.1)

type Reason = 'no-helper' | 'update' | 'disconnected'

const REASON_TEXT: Record<Reason, string> = {
  'no-helper': '이 PC에서 도우미를 찾지 못했어요. 도우미가 꺼져 있거나 아직 설치하지 않았어요.',
  update: '도우미나 크롬 확장 프로그램을 새 판으로 바꿔야 해요.',
  disconnected: '도우미와 연결이 끊겼어요.',
}

const REASON_OF: Partial<Record<BridgeState, Reason>> = {
  'no-helper': 'no-helper',
  'not-allowed': 'no-helper', // 크롬에서 막힘(바로 잇기) — 도우미 없음과 같다
  'update-helper': 'update',
  'update-extension': 'update',
  disconnected: 'disconnected',
}

const KAKAO_FIRST: KakaoAt = { tab: 'wait', logToday: false }

function ConnectFirst({ reason }: { reason: Reason }) {
  return (
    // 최대 폭 600px, 위 8(목업 .cf)
    <div className="max-w-150 pt-2">
      <h2 className="text-title font-semibold text-ink">비트 PC 연결이 먼저예요</h2>
      <ul className="mt-3 flex flex-col gap-2">
        {['명단은 비트 PC(비트가 깔린 의원 PC)에서 비트를 읽어 만들어요.', `${REASON_TEXT[reason]} [비트 PC 연결]에서 하나씩 확인할 수 있어요.`].map((line) => (
          <li key={line} className="flex gap-4 text-body text-ink">
            <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 bg-accent" />
            {line}
          </li>
        ))}
      </ul>
      <div className="mt-6">
        <Link href="/claim/setup" className={`${ds.button.primaryLarge} group no-underline max-md:w-full`}>
          비트 PC 연결
          <Icon name="arrow" className="transition group-hover:translate-x-0.5" />
        </Link>
      </div>
      <p className="mt-8 flex flex-wrap items-center gap-x-3 border-t border-line pt-4 text-small text-muted">
        <span>연결하지 않아도 문자 문구는 고칠 수 있어요</span>
        <Link href={toolHref('messages')} className={`${ds.textButton} group no-underline`}>
          문자 문구 열기
          <Icon name="arrow" className="transition group-hover:translate-x-0.5" />
        </Link>
      </p>
    </div>
  )
}

function BusyNotice({ onRetry, onCountsOnly }: { onRetry(): void; onCountsOnly(): void }) {
  return (
    <section role="alert" aria-labelledby="patients-busy-title" className={`${ds.panel} grid w-130 max-w-full gap-3 p-6 max-md:p-4`}>
      <h2 id="patients-busy-title" className="text-title font-semibold text-ink">
        비트를 다른 창에서 읽고 있어요
      </h2>
      <p className="text-body text-ink-2">비트는 한 번에 한 창에서만 읽을 수 있어요. 청구나 환자 탭이 열린 다른 창으로 가서 계속하거나, 그 창을 닫아 주세요.</p>
      <p className="text-small text-ink-2">다른 창을 닫았다면 [다시 확인]을 누르세요.</p>
      <div className="flex flex-wrap gap-2 max-md:grid">
        <button type="button" className={ds.button.primary} onClick={onRetry}>
          다시 확인
        </button>
        <button type="button" className={ds.button.secondary} onClick={onCountsOnly}>
          건수만 보기
        </button>
      </div>
      <p className="text-caption text-muted">오류 번호 E-BRIDGE-BUSY</p>
    </section>
  )
}

/**
 * Worker가 생긴 뒤에 그린다: useBridge는 처음부터 같은 Worker로 붙는다(Worker 오류가 없으면 한 번).
 * Worker 오류 뒤 [다시 불러오기]로 새 Worker가 오면 useBridge가 새 통로 포트로 다시 붙고(연결 중 → ready), ready에서 명단 자리를 새로 그린다(AC-610.6)
 */
function Connected({ tool, worker, revisitSettings, kakao, clinicKnown }: { tool: PatientsTool; worker: Worker; revisitSettings: RevisitSettings; kakao: KakaoAt; clinicKnown: boolean }) {
  const bridge = useBridge({ worker })
  // 멈춘(error) Worker는 카톡 물음에 답하지 않는다 → 카톡알림에는 끊긴 통로로 넘겨 끝없이 기다리지 않게 한다. 새 Worker가 오면 풀린다
  const [stopped, setStopped] = useState<Worker | null>(null)
  useEffect(() => {
    const onError = () => setStopped(worker)
    worker.addEventListener('error', onError)
    return () => worker.removeEventListener('error', onError)
  }, [worker])
  return (
    <>
      <ListBody tool={tool} worker={worker} revisitSettings={revisitSettings} bridge={bridge} clinicKnown={clinicKnown} />
      {tool === 'kakao' && (
        <ToolSlot tool="kakao">
          <KakaoTool tab={kakao.tab} logToday={kakao.logToday} link={stopped === worker ? { ...bridge, state: 'disconnected' } : bridge} worker={worker} />
        </ToolSlot>
      )}
    </>
  )
}

/** 명단 도구의 몸통. 문자 문구·카톡알림을 여는 동안은 아무것도 보이지 않는다(연결됨이면 PatientsScreen이 숨은 채 남는다) */
function ListBody({ tool, worker, revisitSettings, bridge, clinicKnown }: { tool: PatientsTool; worker: Worker; revisitSettings: RevisitSettings; bridge: UseBridge; clinicKnown: boolean }) {
  const { state, hello, helloError, retry, stream, call } = bridge
  const router = useRouter()
  const [countsOnly, setCountsOnly] = useState(false)
  const handheld = useHandheld()
  const readOnly = useReadOnly()
  const demo = useDemo()

  // 비트 명단 두 도구는 hello의 도우미 버전으로 읽을 수 있는지 본다(AC-2802.5)
  if (state === 'ready') {
    return (
      <PatientsScreen
        tool={tool}
        bridge={{ stream, call }}
        worker={worker}
        helperVersion={hello?.helperVersion}
        gate={helperGate({ state, hello, helloError })}
        revisitSettings={revisitSettings}
        share={!readOnly && !demo}
        onTool={(next) => router.push(toolHref(next))}
      />
    )
  }
  if (tool === 'messages' || tool === 'kakao') return null
  if (state === 'no-extension') return <CountsOnly />
  if (state === 'busy') {
    if (!countsOnly) return <BusyNotice onRetry={retry} onCountsOnly={() => setCountsOnly(true)} />
    return (
      <CountsOnly
        action={
          <button
            type="button"
            className={`${ds.button.secondary} max-md:w-full`}
            onClick={() => {
              setCountsOnly(false)
              retry()
            }}
          >
            다시 확인
          </button>
        }
      />
    )
  }
  // hello가 번호로 끝나 연결 중에 멈춘 것도 끊김이다. 번호와 [다시 확인]은 비트 PC 연결 화면이 보인다(ClaimEntry와 같다)
  const reason = REASON_OF[state] ?? (helloError === null ? undefined : 'disconnected')
  if (reason && !handheld) return <ConnectFirst reason={reason} />
  // 병원 정보를 읽는 동안에는 건수를 읽지 않는다: 의사랑 병원이면 비트 건수나 '자료 없음'이 먼저 비친다
  if (reason && clinicKnown) return <CountsOnly />
  return <ConnectingView tool={tool} />
}

/** Worker가 생기기 전 첫 순간 */
function Opening({ tool }: { tool: PatientsTool }) {
  if (tool === 'messages') return null
  if (tool !== 'kakao') return <ConnectingView tool={tool} />
  return (
    <ToolSlot tool="kakao">
      <KakaoToolOpening />
    </ToolSlot>
  )
}

/** 의사랑 병원은 이 PC의 의사랑 자료로(spec uis-helper REQ-18115), 그 밖은 비트 통로로 그린다 */
export function PatientsEntry(props: { tool: PatientsTool; kakao?: KakaoAt }) {
  const pull = useUisPull()
  const clinic = useClinicProfile()
  const uis = pull.on || (clinic.state === 'ready' && clinic.profile.emr === 'uisarang')
  return (
    <div>
      <PageHeadline size="hero" eyebrow="환자">환자</PageHeadline>
      {uis ? <UisPatients tool={props.tool} pull={pull} /> : <BitPatients {...props} clinicKnown={clinic.state !== 'loading'} />}
    </div>
  )
}

/** clinicKnown = 병원 정보를 다 읽음(못 읽은 것 포함). 그 전에는 의사랑 병원도 잠깐 여기로 온다 */
function BitPatients({ tool: asked, kakao = KAKAO_FIRST, clinicKnown }: { tool: PatientsTool; kakao?: KakaoAt; clinicKnown: boolean }) {
  const worker = usePatientsWorkerObject()
  const revisitSettings = useRevisitSettings()
  const gcalOn = revisitSettings.state === 'ready' && revisitSettings.enabled
  const kakaoHidden = useHiddenTabs().includes('/kakao')
  const items = TOOL_ITEMS.filter(({ id }) => (id !== 'gcal' || gcalOn) && (id !== 'kakao' || !kakaoHidden))
  // 도구 줄에 없는 도구(켜져 있지 않은 ?tool=gcal · 숨겨진 ?tool=kakao)는 F/U 명단이다(도구 줄의 aria-current와 몸통 모두)
  const tool: PatientsTool = items.some(({ id }) => id === asked) ? asked : 'followup'
  return (
    <PatientsFrame items={items} tool={tool}>
      {worker ? <Connected tool={tool} worker={worker} revisitSettings={revisitSettings} kakao={kakao} clinicKnown={clinicKnown} /> : <Opening tool={tool} />}
    </PatientsFrame>
  )
}
