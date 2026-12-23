'use client'

import Link from 'next/link'
import { useSearchParams } from 'next/navigation'
import { useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { useHandheld } from '@/components/shell/handheld'
import { ds } from '@/components/ui/classes'
import type { PullHook } from '@/components/uispull/PullContext'
import { boxMark, LEAD, NoticeBox } from '@/components/uispull/parts'
import { clinicInfoOf } from '@/lib/patientMessages/fill'
import { placeOf } from '@/lib/uispull/local'
import { LapsedTool } from './LapsedTool'
import { PatientsFrame, TOOL_ITEMS } from './PatientsFrame'
import { ErrorView, ListHead, ToolSlot } from './PatientsScreen'
import { RecallHead, recallDesc, shotLabels } from './RecallHead'
import { RecallTool } from './RecallTool'
import { ReservationTool } from './ReservationTool'
import { ErrorLine } from './rows/FollowupRows'
import { toolHref, type PatientsTool } from './tools'
import { INJECTION_READ_FAILED, useInjectionSettings } from './useInjectionSettings'
import { useUisLists } from './useUisLists'

// 의사랑 병원의 환자 탭(spec uis-helper REQ-18115). 장기 미방문 · 예약 문자 · 정기 주사는 이 PC에 불러 둔 의사랑 자료로 만들고(useUisLists),
// F/U · 예정 인원은 자료가 없는 까닭을 보인다. 다른 PC에서는 안내만 있다: 서버에서 환자 값을 찾지 않는다(AC-18115.6).
// 비트 통로 · 카톡 · 구글 예약 · 리비짓은 쓰지 않는다

const ITEMS = TOOL_ITEMS.filter(({ id }) => id !== 'gcal' && id !== 'kakao')
type LocalTool = 'lapsed' | 'reservations' | 'recall'
type NoDataTool = 'followup' | 'plan'

const RESERVATION_DESC = '의사랑 예약 표에 있는 분이에요. 오시기 전날 문자로 알려 드려요.'
const STATUS = 'mt-4 border-t border-line pt-5'

const NO_DATA: Record<NoDataTool, { title: string; why: string }> = {
  followup: { title: 'F/U 명단은 아직 만들 수 없어요', why: 'F/U 명단은 환자마다 다시 올 날을 알아야 만들 수 있어요.' },
  plan: { title: '예정 인원은 아직 볼 수 없어요', why: '예정 인원은 환자마다 다시 올 날을 알아야 셀 수 있어요.' },
}

/** 다시 올 날을 모르는 두 도구의 까닭(AC-18115.1) */
function NoData({ tool }: { tool: NoDataTool }) {
  const { title, why } = NO_DATA[tool]
  return (
    <NoticeBox
      icon={boxMark('cal')}
      title={title}
      actions={
        <Link href={toolHref('lapsed')} className={`${ds.button.compact} no-underline`}>
          장기 미방문 명단 보기
        </Link>
      }
    >
      <p className={LEAD}>{why} 지금 불러오는 의사랑 표에는 그 날이 없어서, 다시 올 날이 적힌 표를 의사랑에서 더 확인해야 해요.</p>
    </NoticeBox>
  )
}

/** 의사랑 PC가 아닌 곳(AC-18115.6). 폰 · 태블릿에는 도우미를 깔 수 없어 깔기 · 잇기를 권하지 않는다(phone-app AC-19312.3) */
function Away({ pull }: { pull: PullHook }) {
  const { on, link } = pull
  const handheld = useHandheld()
  return (
    <NoticeBox
      icon={boxMark('monitor')}
      title="환자 명단은 의사랑 PC에서만 보여요"
      actions={
        link.canAsk &&
        !handheld && (
          <button type="button" className={ds.button.compact} onClick={link.connect}>
            의사랑 도우미와 잇기
          </button>
        )
      }
    >
      <p className={LEAD}>
        환자 이름과 전화번호는 의사랑 자료를 불러온 PC 안에만 있고 서버에는 없어요.
        {on && !handheld && ' 이 PC가 의사랑 PC라면 대시보드에서 의사랑 도우미를 한 번만 깔아 주세요.'}
      </p>
    </NoticeBox>
  )
}

function Empty() {
  return (
    <NoticeBox
      icon={boxMark('reload')}
      title="아직 불러온 의사랑 자료가 없어요"
      actions={
        <Link href="/dashboard" className={`${ds.button.compact} no-underline`}>
          대시보드에서 자료 불러오기
        </Link>
      }
    >
      <p className={LEAD}>대시보드에서 기간을 골라 한 번 불러오면 이 PC에 환자 명단이 만들어져요.</p>
    </NoticeBox>
  )
}

const FINDING: Record<string, string> = {
  ready: '이 PC에 불러 둔 의사랑 자료를 찾는 중이에요',
  asking: '의사랑 도우미를 찾는 중이에요. 크롬이 물으면 [허용]을 눌러 주세요.',
  busy: '다른 창이 의사랑 도우미를 쓰는 중이에요. 웹앱을 연 다른 창을 닫으면 저절로 이어요.',
  'old-helper': '의사랑 도우미가 옛 판이에요. 저절로 새 판으로 바뀌면 다시 이어요.',
  disconnected: '의사랑 도우미와 연결이 끊겼어요. 저절로 다시 이어요.',
}

function Waiting({ tool, children }: { tool: LocalTool; children: ReactNode }) {
  return (
    <>
      <ListHead tool={tool} desc={tool === 'reservations' ? RESERVATION_DESC : undefined} />
      <div role="status" className={`${STATUS} text-small text-muted`}>
        {children}
      </div>
    </>
  )
}

/** 물을 수 없는 비트 통로 자리([정기 주사 정하기]의 코드 찾기). 의사랑은 적은 코드를 그대로 넣는다 */
const noCall = () => Promise.reject(new Error('의사랑 병원'))

/** 이 PC 자료로 만든 명단 셋. tool이 null이면 다른 도구를 보는 중이라 숨긴 채 남는다(고르던 것을 잃지 않는다) */
function LocalLists({ tool, pull }: { tool: LocalTool | null; pull: PullHook }) {
  const injections = useInjectionSettings()
  const { reads, code, post, listen, markMany, reload } = useUisLists(pull, injections.plan)
  const clinicView = useClinicProfile()
  const clinic = useMemo(() => clinicInfoOf(clinicView), [clinicView])
  const labels = shotLabels(injections.plan)
  const [recallSummary, setRecallSummary] = useState<HTMLDivElement | null>(null)
  const [recallOpened, setRecallOpened] = useState(tool === 'recall')
  if (tool === 'recall' && !recallOpened) setRecallOpened(true)
  const shown = (one: LocalTool) => tool === one && code === null
  const tools = { source: 'uis' as const, clinic, post, listen, reload }
  return (
    <>
      {reads && (
        <ToolSlot tool="lapsed" hidden={!shown('lapsed')}>
          <LapsedTool
            source="uis"
            read={reads.lapsed}
            storeCode={reads.storeCode}
            active={shown('lapsed')}
            post={post}
            listen={listen}
            reload={reload}
            reloadStore={reload}
            head={(summary) => <ListHead tool="lapsed" right={summary} />}
          />
        </ToolSlot>
      )}
      {reads && (
        <ToolSlot tool="reservations" hidden={!shown('reservations')}>
          <ReservationTool
            {...tools}
            read={reads.reservations}
            storeCode={reads.storeCode}
            active={shown('reservations')}
            markMany={markMany}
            reloadStore={reload}
            head={(summary) => <ListHead tool="reservations" right={summary} desc={RESERVATION_DESC} />}
          />
        </ToolSlot>
      )}
      <ToolSlot tool="recall" hidden={!shown('recall')}>
        {recallOpened && (
          <RecallHead
            source="uis"
            head={(right) => <ListHead tool="recall" desc={recallDesc(labels)} right={right} />}
            summaryRef={setRecallSummary}
            settings={injections}
            call={noCall}
            gate="missing"
          />
        )}
        {reads?.recall.view && (
          <RecallTool
            {...tools}
            view={reads.recall.view}
            storeCode={reads.storeCode ?? undefined}
            today={reads.lapsed.today}
            active={shown('recall')}
            head={(summary) => recallSummary && createPortal(summary, recallSummary)}
          />
        )}
        {reads?.recall.view === null && (
          <div role="alert" className="mt-4">
            <ErrorLine text={INJECTION_READ_FAILED} code={reads.recall.code} onReload={injections.reload} />
          </div>
        )}
        {reads === null && (
          <div role="status" className={`${STATUS} text-small text-muted`}>
            {READING}
          </div>
        )}
      </ToolSlot>
      {tool !== null && code !== null && <ErrorView head={tool} code={code} onReload={reload} others={false} />}
      {tool !== null && tool !== 'recall' && code === null && reads === null && <Waiting tool={tool}>{READING}</Waiting>}
    </>
  )
}
const READING = '이 PC에 불러 둔 의사랑 자료로 명단을 만드는 중이에요'

function Body({ tool, pull }: { tool: PatientsTool; pull: PullHook }) {
  const place = placeOf(pull)
  const local = tool === 'lapsed' || tool === 'reservations' || tool === 'recall' ? tool : null
  const noData = tool === 'followup' || tool === 'plan' ? tool : null
  if (place === 'away') return tool !== 'messages' && <Away pull={pull} />
  return (
    <>
      {noData !== null && <NoData tool={noData} />}
      {/* 의원이 바뀌면 앞 의원 명단이 남지 않게 새로 만든다 */}
      {place === 'ready' && <LocalLists key={pull.hospitalId} tool={local} pull={pull} />}
      {place === 'empty' && local !== null && <Empty />}
      {place === 'finding' && local !== null && <Waiting tool={local}>{FINDING[pull.link.state] ?? '의사랑 도우미를 찾는 중이에요'}</Waiting>}
    </>
  )
}

export function UisPatients({ tool: asked, pull }: { tool: PatientsTool; pull: PullHook }) {
  // 주소에 도구가 없으면(page.tsx는 F/U 명단으로 넘긴다) 장기 미방문부터 연다(AC-18115.1). 의사랑에 없는 도구도 장기 미방문이다
  const named = useSearchParams().has('tool')
  const tool: PatientsTool = named && ITEMS.some(({ id }) => id === asked) ? asked : 'lapsed'
  return (
    <PatientsFrame items={ITEMS} tool={tool}>
      <Body tool={tool} pull={pull} />
    </PatientsFrame>
  )
}
