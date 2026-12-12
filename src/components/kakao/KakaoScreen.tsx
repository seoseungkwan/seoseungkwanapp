'use client'

import Link from 'next/link'
import { useEffect } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useDesk } from '@/components/shell/role'
import { ds } from '@/components/ui/classes'
import { saveKakaoTemplate } from '@/lib/storage/kakao'
import type { KakaoSettings } from '@/types/kakao'
import { LogPane } from './panes/LogPane'
import { SettingsPane } from './panes/SettingsPane'
import { TemplatePane } from './panes/TemplatePane'
import { WaitPane } from './panes/WaitPane'
import type { SaveBody } from './TalkPreview'
import { useKakao, type KakaoData, type KakaoLoaded } from './useKakao'
import { useKakaoHelper, useKakaoWorker, type KakaoWorkerHandle } from './useKakaoHelper'

// 카톡알림 화면 틀(spec kakao-alimtalk REQ-11301 · AC-11303.1, 시안 docs/mockups/kakao-alimtalk ?s=wait|log|tmpl|set).
// 제목 · 안 탭(주소 ?s=) · 시험 중 띠 · 시작 안내 · 읽기를 맡고, 판 넷(panes/*)에 값만 준다. 데스크는 앞 두 탭만이다.
// 자료는 useKakao 한 번, 비트 PC 통로는 useKakaoHelper 한 번 — 안 탭을 옮겨도 다시 읽거나 다시 잇지 않는다. 모양은 PC 하나다

export type KakaoTab = 'wait' | 'log' | 'tmpl' | 'set'

const hrefOf = (tab: KakaoTab) => `/kakao?s=${tab}`
const TODAY_LOG = `${hrefOf('log')}&p=today`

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
const subCurrent = `${subBase} font-semibold text-ink after:absolute after:inset-x-3 after:-bottom-px after:h-0.5 after:bg-accent`

export function KakaoScreen({ tab, logToday = false }: { tab: KakaoTab; logToday?: boolean }) {
  const desk = useDesk()
  const kakao = useKakao(desk)
  const worker = useKakaoWorker()
  const tabs = TABS.filter(({ owner }) => !desk || !owner)
  const current = tabs.some((one) => one.tab === tab) ? tab : 'wait'
  const { status, data } = kakao

  return (
    <div className="grid gap-4">
      <h1 className="text-title font-semibold text-ink">카톡알림</h1>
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
          ) : data === null || worker === null ? (
            <p role="status" className="text-body text-muted">
              카톡알림을 불러오는 중이에요
            </p>
          ) : (
            <Loaded tab={current} desk={desk} logToday={logToday} worker={worker} data={data} kakao={kakao} />
          )}
        </>
      )}
    </div>
  )
}

type LoadedProps = { tab: KakaoTab; desk: boolean; logToday: boolean; worker: KakaoWorkerHandle; data: KakaoLoaded; kakao: KakaoData }

function Loaded({ tab, desk, logToday, worker, data, kakao }: LoadedProps) {
  const { settings, templates, due, until, done, usual, now, version } = data
  const { refresh, setSettings, putTemplate } = kakao
  const helper = useKakaoHelper(worker)
  const { name, profile } = useClinicProfile()
  const clinic = { name, tel: profile.phone }
  const { look } = helper
  const saveBody: SaveBody = async (template, body) => putTemplate(await saveKakaoTemplate({ ...template, body }))
  // 보낼 줄의 가린 번호를 비트 PC 도우미에 찾아 달라고 한다(이미 물은 것은 빼고, 비트 PC가 아니면 아무것도 안 함)
  useEffect(() => look(due), [look, due])

  if (tab === 'tmpl') return <TemplatePane settings={settings} templates={templates} now={now} clinic={clinic} onTemplate={putTemplate} onSettings={setSettings} />
  if (tab === 'set') return <SettingsPane settings={settings} clinic={clinic} helper={helper} onSettings={setSettings} refresh={refresh} />
  return (
    <>
      <TestStrip mode={settings.mode} desk={desk} />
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
          todayLogHref={TODAY_LOG}
          saveBody={desk ? undefined : saveBody}
        />
      ) : (
        <LogPane startToday={logToday} now={now} version={version} helper={helper} />
      )}
    </>
  )
}

/** 시험 중 띠(AC-11303.1) — 보낼 카톡 · 보낸 기록 맨 위. 방식은 원장만 바꾼다 */
function TestStrip({ mode, desk }: { mode: KakaoSettings['mode']; desk: boolean }) {
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 rounded-control border border-warning/40 bg-warning-soft px-3 py-2 text-small text-ink-2">
      <Icon name="alert" />
      <b className="font-semibold text-ink">{mode === 'me' ? '시험 중 · 내 번호로만 보내요' : '시험 중 · 기록만 남겨요'}</b>
      <span>환자에게는 아무것도 나가지 않아요. 리비짓 카톡은 지금처럼 그대로 나가요.</span>
      {!desk && (
        <Link href={hrefOf('set')} className={`${ds.textButton} ml-auto no-underline`}>
          보내기 방식 바꾸기
        </Link>
      )}
    </div>
  )
}
