'use client'

import Link from 'next/link'
import { useEffect, type ReactNode } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useDesk } from '@/components/shell/role'
import { ds } from '@/components/ui/classes'
import { saveKakaoBody } from '@/lib/storage/kakao'
import type { KakaoSettings } from '@/types/kakao'
import { LogPane } from './panes/LogPane'
import { SettingsPane } from './panes/SettingsPane'
import { TemplatePane } from './panes/TemplatePane'
import { WaitPane } from './panes/WaitPane'
import type { SaveBody } from './TalkPreview'
import { useKakao, type KakaoData, type KakaoLoaded } from './useKakao'
import { useKakaoHelper, useKakaoWorker, type KakaoHelper, type KakaoWorkerHandle } from './useKakaoHelper'
import { useSolapi } from './useSolapi'

// 카톡알림 화면 틀(spec kakao-alimtalk REQ-11301 · AC-11303.1, 시안 docs/mockups/kakao-alimtalk ?s=wait|log|tmpl|set).
// 제목 · 안 탭(주소 ?s=) · 시험 중 띠 · 시작 안내 · 읽기를 맡고, 판 넷(panes/*)에 값만 준다. 데스크는 앞 두 탭만이다.
// 자료는 useKakao 한 번, 비트 PC 통로는 useKakaoHelper 한 번 — 안 탭을 옮겨도 다시 읽거나 다시 잇지 않는다. 모양은 PC 하나다
// KakaoView가 화면이고, KakaoScreen은 그것을 /kakao에서 자기 Worker · 자기 통로로 연다(데스크). 원장은 환자 탭 안에서 연다(KakaoTool, AC-11301.5)

export type KakaoTab = 'wait' | 'log' | 'tmpl' | 'set'

const pageHref = (tab: KakaoTab) => `/kakao?s=${tab}`

const TABS: readonly { tab: KakaoTab; label: string; owner?: true }[] = [
  { tab: 'wait', label: '보낼 카톡' },
  { tab: 'log', label: '보낸 기록' },
  { tab: 'tmpl', label: '문구', owner: true },
  { tab: 'set', label: '설정', owner: true },
]

// 모양은 직원 안 메뉴(staff/StaffNav)와 같다
const subBase =
  'relative inline-flex h-10 shrink-0 items-center whitespace-nowrap rounded-control px-3 text-body no-underline first:-ml-3 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-accent'
const subIdle = `${subBase} font-medium text-ink-2 hover:text-ink`
const subCurrent = `${subBase} font-semibold text-accent after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:bg-accent`

export function KakaoScreen({ tab, logToday = false }: { tab: KakaoTab; logToday?: boolean }) {
  const worker = useKakaoWorker()
  return <KakaoView tab={tab} logToday={logToday} heading="h1" hrefOf={pageHref} withHelper={worker && ((draw) => <OwnHelper worker={worker} draw={draw} />)} />
}

function OwnHelper({ worker, draw }: { worker: KakaoWorkerHandle; draw: DrawPanes }): ReactNode {
  return draw(useKakaoHelper(worker))
}

/** 도우미를 받아 판을 그린다 */
export type DrawPanes = (helper: KakaoHelper) => ReactNode
type Heading = 'h1' | 'h2'

type ViewProps = {
  tab: KakaoTab
  logToday: boolean
  /** 화면 제목이면 h1, 환자 탭 안이면 h2(그 탭의 다른 도구 머리와 같은 글자) */
  heading: Heading
  /** 안 탭 주소 */
  hrefOf(tab: KakaoTab): string
  /** 도우미를 만들어 판을 그리는 부품. 자료를 읽은 뒤에만 그린다(그때 통로를 연다). Worker가 아직 없으면 null */
  withHelper: ((draw: DrawPanes) => ReactNode) | null
}

const TITLE: Record<Heading, string> = { h1: 'text-title font-semibold text-ink', h2: 'text-subtitle font-semibold text-ink' }

/** 제목과 몸통 자리 */
export function KakaoFrame({ heading: Title, children }: { heading: Heading; children: ReactNode }) {
  return (
    <div className="grid gap-4">
      <Title className={TITLE[Title]}>카톡알림</Title>
      {children}
    </div>
  )
}

export function KakaoReading() {
  return (
    <p role="status" className="text-body text-muted">
      카톡알림을 불러오는 중이에요
    </p>
  )
}

export function KakaoView({ tab, logToday, heading, hrefOf, withHelper }: ViewProps) {
  const desk = useDesk()
  const kakao = useKakao(desk)
  const tabs = TABS.filter(({ owner }) => !desk || !owner)
  const current = tabs.some((one) => one.tab === tab) ? tab : 'wait'
  const { status, data } = kakao

  return (
    <KakaoFrame heading={heading}>
      {status === 'notStarted' ? (
        <p className="text-body text-ink-2">원장 계정으로 카톡알림을 한 번 열면 시작돼요.</p>
      ) : (
        <>
          <nav aria-label="카톡알림 안 메뉴" className="flex border-b border-line">
            {tabs.map((one) => (
              <Link key={one.tab} href={hrefOf(one.tab)} aria-current={one.tab === current ? 'page' : undefined} className={one.tab === current ? subCurrent : subIdle}>
                {one.label}
              </Link>
            ))}
          </nav>
          {status === 'failed' ? (
            <div className="grid justify-items-start gap-3">
              <ErrorCard code="E-KAKAO-READ" />
              <button type="button" className={ds.button.secondary} onClick={() => void kakao.refresh()}>
                다시 불러오기
              </button>
            </div>
          ) : data === null || withHelper === null ? (
            <KakaoReading />
          ) : (
            withHelper((helper) => <Loaded tab={current} desk={desk} logToday={logToday} hrefOf={hrefOf} helper={helper} data={data} kakao={kakao} />)
          )}
        </>
      )}
    </KakaoFrame>
  )
}

type LoadedProps = Pick<ViewProps, 'tab' | 'logToday' | 'hrefOf'> & { desk: boolean; helper: KakaoHelper; data: KakaoLoaded; kakao: KakaoData }

function Loaded({ tab, desk, logToday, hrefOf, helper, data, kakao }: LoadedProps) {
  const { settings, templates, due, until, done, usual, now, version } = data
  const { refresh, setSettings, putTemplate, dropTemplate } = kakao
  const { name, profile } = useClinicProfile()
  const clinic = { name, tel: profile.phone }
  const { look } = helper
  // 솔라피 채널 · 문구는 설정 · 문구 탭을 처음 열 때 보내는 PC에서 한 번 읽고 둘이 같이 쓴다
  const solapi = useSolapi({ helper, settings, open: tab === 'tmpl' || tab === 'set', onSettings: setSettings })
  const saveBody: SaveBody = async (template, body) => putTemplate(await saveKakaoBody(template.id, body))
  // 보낼 줄의 가린 번호를 비트 PC 도우미에 찾아 달라고 한다(이미 물은 것은 빼고, 비트 PC가 아니면 아무것도 안 함)
  useEffect(() => look(due), [look, due])

  if (tab === 'tmpl') return <TemplatePane settings={settings} templates={templates} now={now} clinic={clinic} solapi={solapi} onTemplate={putTemplate} onDrop={dropTemplate} onSettings={setSettings} />
  if (tab === 'set') return <SettingsPane settings={settings} clinic={clinic} helper={helper} solapi={solapi} templates={templates} tmplHref={hrefOf('tmpl')} onSettings={setSettings} refresh={refresh} />
  return (
    <>
      <TestStrip mode={settings.mode} setHref={desk ? null : hrefOf('set')} />
      {tab === 'wait' ? (
        <WaitPane
          desk={desk}
          settings={settings}
          templates={templates}
          due={due}
          until={until}
          done={done}
          usual={usual}
          now={now}
          clinic={clinic}
          helper={helper}
          refresh={refresh}
          logHref={hrefOf('log')}
          todayLogHref={`${hrefOf('log')}&p=today`}
          saveBody={desk ? undefined : saveBody}
        />
      ) : (
        <LogPane startToday={logToday} now={now} version={version} helper={helper} />
      )}
    </>
  )
}

/** 방식마다 굵은 글과 안내(AC-11303.1, 환자에게 보내기는 spec kakao-fu-send design.md 7절 5) */
const SAFE = '환자에게는 아무것도 나가지 않아요. 리비짓 카톡은 지금처럼 그대로 나가요.'
const STRIP: Readonly<Record<KakaoSettings['mode'], readonly [title: string, note: string]>> = {
  rec: ['시험 중 · 기록만 남겨요', SAFE],
  me: ['시험 중 · 내 번호로만 보내요', SAFE],
  live: ['환자에게 보내기 켜짐 · 명단에서 체크한 분에게만 가요', '저절로 나가는 카톡은 없어요. 리비짓 카톡은 지금처럼 그대로 나가요.'],
}

/** 방식 띠(AC-11303.1 · AC-15006.1) — 보낼 카톡 · 보낸 기록 맨 위. 방식은 원장만 바꾼다(데스크는 setHref null) */
function TestStrip({ mode, setHref }: { mode: KakaoSettings['mode']; setHref: string | null }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control border border-warning/40 bg-warning-soft px-3 py-2 text-small text-ink-2">
      <Icon name="alert" />
      <b className="font-semibold text-ink">{STRIP[mode][0]}</b>
      <span>{STRIP[mode][1]}</span>
      {setHref !== null && (
        <Link href={setHref} className={`${ds.textButton} ml-auto no-underline`}>
          보내기 방식 바꾸기
        </Link>
      )}
    </div>
  )
}
