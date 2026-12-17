'use client'

import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { isLive } from '@/lib/kakao/view'
import { gcalSend } from '@/lib/patients/kakaoSend'
import { revisitDay, type ClosedInfo } from '@/lib/patients/revisit'
import type { FollowupView, RevisitGcalView, RevisitReply } from '@/types/patients'
import { KakaoButton } from './ExcelButton'
import type { KakaoSetup } from './KakaoPanel'
import { KakaoSendPanel } from './KakaoSendPanel'
import { RevisitPanel, type GcalPanelState } from './RevisitPanel'
import { pulledText, useGcalDay } from './useGcalDay'
import type { ToolReply, ToolRequest } from './usePatientsWorker'
import type { RevisitSettings } from './useRevisitSettings'

// 구글 예약 명단 도구 몸통(spec revisit-gcal REQ-9002·9004.5·9005, design.md 5·6절, 시안 gcalTool).
// 넣을 날짜(처음은 내일)를 갖고 useGcalDay로 구글 받기 + 그날 예약 줄 읽기를 한 뒤, Worker에 gcal-list로 묻는다.
// 묻는 때: F/U 읽기가 끝났고(이 도구는 F/U 보기 모양이 있을 때만 생긴다) 넣을 날짜의 예약 줄을 읽으면 바로(AC-9004.5 2판) — 장기 미방문 읽기는 기다리지 않는다(의원 PC에서 몇 분 걸림).
// 장기 미방문이 나중에 끝나면 Worker가 같은 ask로 다시 보내 번호가 채워진다. 그동안 받은 줄을 그리면 머리 아래 번호 찾는 중 줄(AC-9005.10).
// 읽은 예약 줄이 넣을 날짜의 것일 때만, 그리고 읽을 때마다(예약 줄이 바뀔 때마다) 새 ask로 묻는다. 답(gcal-view)은 마지막 ask만 쓴다 — Worker가 같은 ask로 다시 보낸 줄도 쓴다(AC-9007.5).
// 머리 오른쪽은 받은 때 글(또는 잇지 않음 글)과 [다시 받기], 머리 아래는 받기 실패 줄(번호)이다. 리비짓 칸(RevisitPanel tool 'gcal')은 늘 펼쳐져 있다.
// 환자 값은 그리지 않는다: 줄은 RevisitPanel → rows/RevisitTable이 그린다. 서버·Worker의 오류 글은 보이지 않는다(번호만)

const NOT_LINKED = '구글 캘린더와 잇지 않아 예약 탭 예약으로 만들었어요'
const PULL_FAILED = '구글에서 새로 받지 못해 예약 탭에 있는 예약으로 만들었어요.'
const KAKAO_WAIT = '예약을 불러오는 중이에요'
const KAKAO_FAILED = '예약을 불러오지 못했어요. 아래에서 [다시 불러오기]를 눌러 주세요.'
const SEARCHING = '오래 안 오신 분의 번호를 비트에서 더 찾고 있어요(몇 분 걸릴 수 있어요). 찾으면 빨간 칸이 저절로 채워져요.'

const TEXT_BUTTON = `inline-flex cursor-pointer items-center whitespace-nowrap rounded-control text-small font-medium text-accent underline-offset-3 transition hover:underline aria-disabled:cursor-default aria-disabled:text-muted aria-disabled:no-underline ${ds.focusRing}`

/** 마지막으로 물은 ask의 답. view null = Worker가 거절함 */
type Answer = { ask: number; view: RevisitGcalView | null }

export function GcalTool({
  followup,
  today,
  lapsedSettled,
  storeCode,
  post,
  listen,
  reload,
  head,
  revisit,
  kakao,
}: {
  /** F/U 보기 모양. 넣음 표시를 불러왔는지(Worker 답 전)와 그 번호에 쓴다 */
  followup: FollowupView
  /** 이 명단을 읽은 날(F/U 읽은 날). 처음 넣을 날짜는 다음 날 */
  today: string
  /** 장기 미방문 읽기가 끝났다(다 읽음·실패·도우미가 낮음). 거짓이면 받은 줄 위에 번호 찾는 중 줄을 둔다(묻기는 기다리지 않는다) */
  lapsedSettled: boolean
  /** 넣음 표시를 못 불러온 번호(views.codes.recall) */
  storeCode?: string
  post(message: ToolRequest): void
  listen(listener: (message: ToolReply) => void): () => void
  /** 넣음 표시를 못 불러왔을 때의 [다시 불러오기] */
  reload(): void
  /** 도구 머리. 오른쪽에 놓을 것을 받는다 */
  head(right: ReactNode): ReactNode
  /** 리비짓 설정(처음 넣는 값)과 병원 정보의 휴진 정보 */
  revisit: { settings: RevisitSettings; closed: ClosedInfo }
  /** 카톡알림을 켠 의원의 설정 · 문구. '환자에게 보내기'를 켠 의원만 [카톡 보내기]가 있다(spec kakao-fu-send AC-15004.1) */
  kakao?: KakaoSetup
}) {
  const [day, setDay] = useState(() => revisitDay(today))
  // 카톡 칸에서 날을 바꾸면 리비짓 칸을 그날로 새로 그린다(날을 바꾸면 고친 값을 지우는 것은 그 칸과 같다, AC-8602.3)
  const [jumps, setJumps] = useState(0)
  const [kakaoOpen, setKakaoOpen] = useState(false)
  const real = kakao !== undefined && isLive(kakao.settings)
  const gcal = useGcalDay(day)

  const lastAsk = useRef(0)
  const [asked, setAsked] = useState(0)
  const [answer, setAnswer] = useState<Answer | null>(null)

  const { phase, appts } = gcal
  const readDay = gcal.day
  // 넣을 날짜의 예약 줄을 새로 읽을 때마다 새 ask로 묻는다
  useEffect(() => {
    if (phase !== 'ready' || readDay !== day || appts === null) return
    lastAsk.current += 1
    const ask = lastAsk.current
    setAsked(ask)
    post({ type: 'gcal-list', ask, day, appts })
  }, [phase, readDay, day, appts, post])

  useEffect(
    () =>
      listen((message) => {
        if (message.type !== 'gcal-view' || message.ask !== lastAsk.current) return
        setAnswer({ ask: message.ask, view: message.ok ? message.view : null })
      }),
    [listen],
  )

  // 리비짓 칸은 excel·marked 답만 본다
  const listenRevisit = useCallback(
    (listener: (message: RevisitReply) => void) =>
      listen((message) => {
        if (message.type !== 'filtered' && message.type !== 'people') listener(message)
      }),
    [listen],
  )

  const answered = answer !== null && asked > 0 && answer.ask === asked ? answer : null
  // 예약 줄 읽기 실패 > 읽는 중(받기·읽기·Worker 답 기다림, AC-9005.9) > Worker 거절 > 받은 줄
  const state: GcalPanelState =
    phase === 'failed' ? 'failed' : phase !== 'ready' || readDay !== day || answered === null ? 'loading' : answered.view === null ? 'failed' : 'ready'
  const view = answered?.view ?? null

  const pulledLine = gcal.linked ? (gcal.pulledAt ? pulledText(gcal.pulledAt) : '') : NOT_LINKED
  const right = (
    <p className="inline-flex flex-wrap items-center gap-x-2 gap-y-1 whitespace-nowrap text-small text-muted">
      {pulledLine && <span>{pulledLine}</span>}
      <button
        type="button"
        className={TEXT_BUTTON}
        aria-disabled={gcal.pulling ? true : undefined}
        aria-busy={gcal.pulling ? true : undefined}
        onClick={() => {
          if (!gcal.pulling) gcal.retry()
        }}
      >
        다시 받기
      </button>
    </p>
  )

  return (
    <>
      {head(right)}
      {gcal.pullCode !== null && (
        <p role="alert" className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-small text-ink-2">
          <Icon name="stop" size={14} className="shrink-0 text-negative" />
          <span>{PULL_FAILED}</span>
          <span className="text-caption text-ink-2">오류 번호 {gcal.pullCode}</span>
        </p>
      )}
      {state === 'ready' && !lapsedSettled && (
        <p role="status" className="mt-3 text-small text-muted">
          {SEARCHING}
        </p>
      )}
      {real && (
        <div className="mt-4">
          <KakaoButton open={kakaoOpen} onToggle={() => setKakaoOpen((open) => !open)} />
        </div>
      )}
      {kakao && real && kakaoOpen && (
        <KakaoSendPanel
          src="gcal"
          list={state === 'ready' && view !== null ? gcalSend(view.rows, day) : []}
          wait={state === 'ready' ? null : state === 'loading' ? KAKAO_WAIT : KAKAO_FAILED}
          day={day}
          onDay={(next) => {
            setDay(next)
            setJumps((n) => n + 1)
          }}
          kakao={kakao}
        />
      )}
      <RevisitPanel
        key={jumps}
        firstDay={day}
        tool="gcal"
        view={view}
        state={state}
        onRetry={gcal.retry}
        onDayChange={setDay}
        today={today}
        marksLoaded={view?.marksLoaded ?? followup.marksLoaded}
        marksCode={storeCode}
        settings={revisit.settings}
        closed={revisit.closed}
        post={post}
        listen={listenRevisit}
        reload={reload}
      />
    </>
  )
}
