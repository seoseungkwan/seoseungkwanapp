'use client'

import Link from 'next/link'
import { useRouter } from 'next/navigation'
import { useCallback, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react'
import { formatCount } from '@/components/charts/format'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useDemo } from '@/components/demo/useDemo'
import { useReadOnly, ViewWritable } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { Accent, PageHeadline } from '@/components/ui/PageHeadline'
import { compareVersions } from '@/lib/bridge/handshake'
import { PHONE_ALWAYS_HELPER, PHONE_HELPER } from '@/lib/bridge/versions'
import { canReachHelper, chromeRuntime, helperLinkKind } from '@/lib/helperLink/connect'
import type { BridgeState } from '@/types/bridge'
import { openClaimChannel, type ClaimChannel } from '../claimLoad'
import { claimHead, ClaimNav } from '../ClaimNav'
import { ClaimScreen, type DatePick, type PhoneParts } from '../ClaimScreen'
import { morningTitle, STEP_LABELS, type ClaimHeadline } from '../flow'
import { MemoFileBar } from '../memoFile/MemoFileBar'
import { OutsideCounts } from '../OutsideCounts'
import { PhoneMemo } from '../phone/mobile/PhoneMemo'
import { endOldPairs } from '../phone/pc/farewell'
import { phoneParts } from '../phone/pc/parts'
import { usePhoneHost } from '../phone/pc/usePhoneHost'
import { useBridge } from '../useBridge'
import { useStoreVisits } from '../useStoreVisits'
import { BusyCard, claimSetupHref, type ClaimWhy } from './SetupAlert'

// /claim 입구 (precheck REQ-006·REQ-013, ui-90 REQ-413, design.md '청구 (TASK-10)', 시안 docs/mockups/ui-90/app/gen.py claim_body·BUSY).
// 다른 PC에서 보는 건수(precheck AC-019.5)는 OutsideCounts가 아래 두 자리에 들어간다. ui-90 화면이 목업 화면 11보다 앞서므로 h1·안내·단추는 그대로다.
// - 확장이 있는 PC 크롬인데 연결이 안 됐으면 비트 PC 연결(/claim/setup)이 먼저 나온다(목업 화면 1 "연결이 안 된 채로 청구 탭을 열면")
// - 확장 없는 PC는 ClaimOffline(AC-013.8), 폰 · 태블릿은 폰 청구메모(AC-19113.1). 둘 다 아래에 건수를 둔다
// - 연결됐으면 청구 화면(ClaimScreen). 통로와 번호 칸은 Worker 하나를 함께 쓴다
// - 다른 창에서 작업 중이면 카드 그대로. [건수만 보기]를 누르면 그 자리에서 건수와 "건수만 볼 수 있어요"(design.md '시안과 다른 점' 7)
// claim-learn(REQ-9313·REQ-9315): 옮길 때 까닭을 주소에 싣고(?from=claim&why=…, 연결 화면이 띠로 보인다), 연결을 확인하는 동안 제목 아래 한 줄을 보인다.
// 청구 화면이 일하는 중(불러오기·비트 메모 읽기·입력)이라고 알린 동안 도우미가 사라지면 옮기지 않고 청구 화면을 그대로 둔다:
// 청구 화면이 그 자리에 E-HELPER-STOPPED 안내를 보이고, [다시 불러오기]는 reconnect로 다시 붙은 뒤 불러온다. 다시 붙으면(ready) 평소대로 돌아간다
// 청구 안쪽 메뉴(sam-check AC-13005.1): 어느 모양이든 청구메모 · SAM점검(/claim/sam, 도우미 없이 됨)이 보인다
// 확장 없이 바로 잇기(spec helper-direct AC-10813.2): 확장이 없고 허용을 물을 길이 있는 PC는 크롬 허용(granted·옛 크롬 unknown)을 물은 뒤
// Worker를 만든다(prompt·denied면 지금처럼 Worker 없음). 묻는 동안은 통로를 열지 않고 '확인하는 중' 모양만 그린다 — Worker 없이 열었다가
// Worker를 받아 다시 열면 도우미 창구가 두 번째 연결을 바쁨으로 닫기 때문이다. 확장 PC·서버·보는 중은 지금처럼 그 자리에서 정한다

const TO_SETUP: ReadonlySet<BridgeState> = new Set(['no-helper', 'update-helper', 'update-extension', 'disconnected', 'not-allowed'])
/** 옮길 까닭: 상태 그대로, hello가 오류 번호로 끝나 연결 중에 멈춘 것은 끊김이다 */
const whyOf = (state: BridgeState): ClaimWhy =>
  state === 'no-helper' || state === 'update-helper' || state === 'update-extension' || state === 'not-allowed' ? state : 'disconnected'

/** 청구 탭의 저절로 점검(specs/claim-morning) */
const MORNING = { mode: 'tab' } as const

function titleOf(headline: ClaimHeadline | null) {
  if (!headline) return '청구'
  switch (headline.kind) {
    case 'left':
      return <>확인할 메모가 <Accent>{formatCount(headline.count)}건</Accent> 남았어요.</>
    case 'done':
      return (
        <>
          모든 메모를 <span className="whitespace-nowrap text-positive"><Icon name="check" size={26} className="mr-2 inline-block align-middle" />확인했어요.</span>
        </>
      )
    case 'plain':
      return STEP_LABELS.memo
    case 'phone':
      return <>폰에서 넣는 중 · <Accent>{headline.done} / {headline.total}명</Accent></>
    case 'morning':
      return morningTitle(headline)
    default:
      return STEP_LABELS[headline.kind]
  }
}

/** 폰 카드는 도우미가 PHONE_HELPER 이상이고 관리자가 다른 의원을 보는 중이 아닐 때만(AC-19115.2 · AC-19113.3) */
// 체험판에는 폰 짝이 없다(체험 도우미는 phone.* 명령을 모르고 체험 자료에 phone_links가 없다, AC-19113.4)
const phonePartsFor = (helperVersion: string | undefined, readOnly: boolean, demo: boolean): PhoneParts | undefined =>
  !readOnly && !demo && helperVersion !== undefined && compareVersions(helperVersion, PHONE_HELPER) >= 0 ? phoneParts : undefined

/** 늘 연결을 아는 도우미인가(specs/phone-always AC-19701.7) */
const knowsAlways = (helperVersion: string | undefined) => helperVersion !== undefined && compareVersions(helperVersion, PHONE_ALWAYS_HELPER) >= 0

const frameClass = claimHead
/** 연결을 확인하는 동안의 한 줄(AC-9313.2) */
const checkingLine = <p className="text-small text-muted">이 PC 연결을 확인하는 중…</p>
// 건수 위 글 줄: small muted, 사이 8 · 줄 사이 6(시안 .cl-other gap 6px 8px)
const chipLine = 'flex flex-wrap items-center gap-x-2 gap-y-1.5 text-small text-muted'

const coarsePointer = '(pointer: coarse)'
/**
 * 폰 청구메모를 보일 기기인가(AC-19113.1): 좁은 터치 화면이거나 태블릿. 태블릿은 '윈도우가 아닌 터치 기기'로 안다 — 도우미는 윈도우에만 깔린다.
 * 이름(userAgent)이나 너비로는 못 가린다: 큰 안드로이드 태블릿의 크롬은 리눅스 PC로, 아이패드는 맥으로 나온다(맥은 손가락 수가 0이다)
 */
export function isPhoneScreen() {
  if (typeof window === 'undefined') return false
  if (window.innerWidth < 768 && window.matchMedia?.(coarsePointer).matches === true) return true
  return navigator.maxTouchPoints > 0 && !/^win/i.test(navigator.platform)
}

// 서버 그림과 맞추는 첫 그림(hydration)에서만 거짓이다
const noWatch = () => () => {}
const shown = () => true
const notShown = () => false

function watchScreen(change: () => void) {
  const pointer = window.matchMedia?.(coarsePointer)
  window.addEventListener('resize', change)
  pointer?.addEventListener?.('change', change)
  return () => {
    window.removeEventListener('resize', change)
    pointer?.removeEventListener?.('change', change)
  }
}

/** pinned: 열 때 폰으로 정한 자리(AC-19113.1) — 서버 그림과 맞춘 첫 그림 뒤로는 화면 너비가 바뀌어도 폰 화면 그대로다 */
function WithoutHelper({ pinned = false }: { pinned?: boolean }) {
  const live = useSyncExternalStore(watchScreen, isPhoneScreen, () => false)
  const hydrated = useSyncExternalStore(noWatch, shown, notShown)
  const readOnly = useReadOnly()
  const demo = useDemo()
  const phone = (live || (pinned && hydrated)) && !demo
  // 폰 화면은 한 줄(720)로도, 태블릿 두 칸(앱 폭 전체)으로도 서므로 너비를 스스로 정한다(AC-19117.1). 건수는 늘 한 줄 너비다
  return (
    <div className={phone ? 'pt-2' : 'max-w-150 pt-2'}>
      {phone ? !readOnly && <PhoneMemo /> : <ClaimOffline />}
      <div className={phone ? 'mx-auto w-full max-w-180' : undefined}>
        <p className={`${chipLine} mt-8 border-t border-line pt-4`}>
          <span>다른 PC에서는 건수만 볼 수 있어요</span>
        </p>
        <div className="mt-3">
          <OutsideCounts />
        </div>
      </div>
    </div>
  )
}

// 확장 없는 PC(시안 claim_body): h1 → 점 목록 둘 → [이 PC를 비트 PC로 연결] → 위 1px line 아래 건수 줄 → 건수(AC-019.5).
// 건수는 600px 자리 안에 둔다: 네 칸 표가 그 폭에 들어가 윗부분과 폭을 맞춘다.
// 안내 글자와 점 사이 간격은 준비 중 화면과 같다.
function ClaimOffline() {
  return (
    <>
      <PageHeadline>이 PC에서는 청구 점검을 열 수 없어요</PageHeadline>
      <ul className="mt-4 flex flex-col gap-2">
        {['환자 정보와 삭감 경고는 비트 PC(비트가 깔린 의원 PC)에서만 보여요.', '이 PC는 아직 비트 PC로 연결되지 않았어요.'].map((line) => (
          // 꾸밈 점 6px accent: 첫 줄(22px) 가운데에 오게 위 8, 글은 점 왼쪽 끝에서 22px(시안 14px 칸 + 8)
          <li key={line} className="flex gap-4 text-body text-ink">
            <span aria-hidden="true" className="mt-2 size-1.5 shrink-0 bg-accent" />
            {line}
          </li>
        ))}
      </ul>
      <div className="mt-6">
        {/* 주 큰 단추 + 꾸밈 화살표(올림에 오른쪽 2px). 폰은 전체 폭 */}
        <Link href="/claim/setup" className={`${ds.button.primaryLarge} group no-underline max-md:w-full`}>
          이 PC를 비트 PC로 연결
          <Icon name="arrow" size={16} className="transition group-hover:translate-x-0.5" />
        </Link>
      </div>
    </>
  )
}

export function ClaimEntry() {
  const readOnly = useReadOnly()
  const demo = useDemo()
  // 폰 · 태블릿으로 연 청구 탭은 도우미가 없는 자리다(AC-19113.1). 폰 크롬(앱 포함)은 도우미 허용을 '막힘'으로 답하기도 해서
  // 통로를 열면 비트 PC 연결 화면으로 넘어간다. 그래서 처음 열 때 폰이면 Worker · 통로를 아예 만들지 않고 폰 화면만 그린다.
  // 열 때 한 번만 정한다: 돌려 가로로 넓어져도 폰 화면 그대로다(WithoutHelper pinned). 확장이 있는 PC · 체험판(체험 도우미로 여는 길, AC-19113.4)은 지금 길 그대로다
  const [atPhone] = useState(() => !demo && !chromeRuntime() && isPhoneScreen())
  const hydrated = useSyncExternalStore(noWatch, shown, notShown)
  // 서버에서 그릴 때와 Worker를 못 만드는 곳에서는 null이다. 그려지는 글자는 연결 상태로만 정하므로 서버와 어긋나지 않는다
  const [channel, setChannel] = useState(() => (atPhone ? null : openClaimChannel()))
  // 바로 잇기 PC: 크롬 허용을 묻는 중(AC-10813.2). 서버는 허용을 물을 길이 없어 늘 거짓이고, 묻는 동안의 모양은 서버가 그린 '확인하는 중'과 같은 짜임이다
  const [deciding, setDeciding] = useState(() => !atPhone && channel === null && !readOnly && helperLinkKind() === 'direct')
  useEffect(() => {
    if (!deciding) return
    let live = true
    void canReachHelper()
      .catch(() => false)
      .then((reach) => {
        if (!live) return
        if (reach) setChannel(openClaimChannel({ reachable: true }))
        setDeciding(false)
      })
    return () => {
      live = false
    }
  }, [deciding])

  // 서버는 폰을 모른다: 폰의 첫 그림(hydration)은 서버 그림과 같게 둔다 — 보는 중이면 서버도 도우미 없는 자리(useBridge가 no-extension)이고,
  // 아니면 서버가 그린 '연결 확인하는 중'이다. 붙은 뒤 바로 폰 화면으로 바꾼다
  if (atPhone && (hydrated || readOnly)) return <NoHelperFrame pinned />
  if (deciding || atPhone)
    return (
      <div className={frameClass}>
        {/* 서버가 그린 ClaimBody '연결 확인하는 중'과 같은 짜임(제목 줄 오른쪽 메모 설정 파일 단추까지) */}
        <PageHeadline size="compact" aside={<FileBar />}>
          청구
        </PageHeadline>
        <ClaimNav current="/claim" />
        {checkingLine}
      </div>
    )
  return <ClaimBody channel={channel} />
}

// 메모 설정 파일 단추(claim-memo-file AC-16203.1): 비트 연결 상태와 상관없이 맨 위 오른쪽. 관리자 보는 중이어도 그 의원 문구를 저장한다(ViewWritable)
function FileBar({ onSaved }: { onSaved?: () => void }) {
  return (
    <ViewWritable>
      <MemoFileBar onSaved={() => onSaved?.()} />
    </ViewWritable>
  )
}

// 도우미 없는 자리(확장 없는 PC · 폰): 메모 설정 파일 단추 → 청구 안 메뉴 → 폰 화면 또는 안내 · 건수
function NoHelperFrame({ onSaved, pinned }: { onSaved?: () => void; pinned?: boolean }) {
  return (
    // 넓은 태블릿(data-desk)은 메뉴를 스스로 첫 줄에 그리고 파일 줄은 두지 않는다(specs/phone-memo AC-19123.1)
    <div className={`${frameClass} group/claim`}>
      <div className="flex justify-end group-has-[[data-desk]]/claim:hidden">
        <FileBar onSaved={onSaved} />
      </div>
      <div className="group-has-[[data-desk]]/claim:hidden">
        <ClaimNav current="/claim" />
      </div>
      <WithoutHelper pinned={pinned} />
    </div>
  )
}

function ClaimBody({ channel }: { channel: ClaimChannel | null }) {
  const { state, hello, helloError, retry, call, stream, onProgress } = useBridge({ worker: channel?.worker })
  useStoreVisits(channel, state, hello?.helperVersion)
  const router = useRouter()
  const [countsOnly, setCountsOnly] = useState(false)
  const [headline, setHeadline] = useState<ClaimHeadline | null>(null)
  /** 청구 화면이 알린 날짜 고르기 단추(ui-mockb AC-17207.1). 날짜 고르기 · 입력 중이면 없다 */
  const [datePick, setDatePick] = useState<DatePick | null>(null)
  /** 청구 화면이 준 결과 · 메모 칸의 작은 단추 "폰"(phone-memo design.md 4-4) */
  const [phoneButton, setPhoneButton] = useState<ReactNode | null>(null)
  const readOnly = useReadOnly()
  const demo = useDemo()
  /** 메모 설정 파일을 저장할 때마다 오른다: 청구 화면이 불러온 청구를 새 설정으로 다시 점검한다(AC-16203.5) */
  const [settingsTick, setSettingsTick] = useState(0)
  // hello가 오류 번호로 끝나 연결 중에 멈췄어도 비트 PC 연결로(거기서 번호와 [다시 확인]을 보인다)
  const toSetup = TO_SETUP.has(state) || (state === 'connecting' && helloError !== null)

  // 폰 카드 · 늘 연결은 마지막으로 안 도우미 판으로 정한다: 도우미가 멈춰 hello가 비는 사이에 이어 주기를 버렸다 다시 만들지 않는다
  const [seenVersion, setSeenVersion] = useState(hello?.helperVersion)
  if (hello && hello.helperVersion !== seenVersion) setSeenVersion(hello.helperVersion)
  const relayParts = phonePartsFor(seenVersion, readOnly, demo)
  /** 늘 연결(specs/phone-always AC-19704.1). 켜져 있거나 아직 모르면 청구 탭은 이어 주기를 돌리지 않는다: 같은 폰 글을 두 곳이 읽지 않게 */
  const always = usePhoneHost({ call, ready: state === 'ready', offered: relayParts !== undefined && knowsAlways(seenVersion) })
  const alwaysOn = always.k === 'known' && always.host.on
  // 켜진 뒤 이 브라우저에 남은 청구 탭 짝(폰이 마지막 글을 아직 안 읽음)을 정리한다. 켜져 있을 때만: 꺼져 있으면 이어 주기가 제 짝을 본다
  useEffect(() => {
    if (!alwaysOn || !relayParts) return
    let live = true
    const { keys, server } = relayParts()
    void endOldPairs({ keys, server, alive: () => live }).catch(() => undefined)
    return () => {
      live = false
    }
  }, [alwaysOn, relayParts])

  /** 청구 화면이 알린 '일하는 중'(AC-9315.1) */
  const [working, setWorking] = useState(false)
  /** 일하는 중에 도우미가 사라져 청구 화면을 붙잡아 둔다(멈춤 안내를 보는 동안). 다시 붙으면(ready) 놓는다 */
  const [held, setHeld] = useState(false)
  if (toSetup && working && !held) setHeld(true)
  if (held && state === 'ready') setHeld(false)

  // [다시 불러오기]의 다시 붙기: retry 뒤 연결 확인이 끝나면(ready면 참) 알린다. 붙어 있으면 바로 참이다
  const waiting = useRef<{ resolve(ok: boolean): void; seen: boolean } | null>(null)
  const now = useRef({ state, helloError })
  now.current = { state, helloError }
  const reconnect = useCallback(() => {
    if (now.current.state === 'ready') return Promise.resolve(true)
    waiting.current?.resolve(false)
    // 이미 확인 중이면 다음에 끝난 상태가 답이다
    const seen = now.current.state === 'connecting' && now.current.helloError === null
    return new Promise<boolean>((resolve) => {
      waiting.current = { resolve, seen }
      retry()
    })
  }, [retry])
  useEffect(() => {
    const wait = waiting.current
    if (!wait) return
    // retry 바로 뒤에는 아직 옛 상태일 수 있다: 확인 중(connecting)을 한 번 본 뒤 끝난 상태로 답한다
    if (state === 'connecting' && helloError === null) {
      wait.seen = true
      return
    }
    if (state === 'ready' || wait.seen) {
      waiting.current = null
      wait.resolve(state === 'ready')
    }
  }, [state, helloError])

  const keep = held || waiting.current !== null
  useEffect(() => {
    if (toSetup && !working && !keep) router.replace(claimSetupHref(whyOf(state)))
  }, [toSetup, working, keep, state, router])

  const fileBar = <FileBar onSaved={() => setSettingsTick((tick) => tick + 1)} />

  if (state === 'no-extension') return <NoHelperFrame onSaved={() => setSettingsTick((tick) => tick + 1)} />

  // 청구 안 나눔 오른쪽 날짜 고르기(시안 B .seg 옆 btn compact): 불러온 기간을 보이고, 누르면 단계 줄 [날짜 고르기]와 같이 날짜 칸으로 간다
  const pickButton = datePick && (state === 'ready' || keep) && (
    <button type="button" className={ds.button.compact} onClick={datePick.open}>
      <Icon name="cal" size={15} />
      {datePick.label}
      <Icon name="chev" size={14} />
    </button>
  )

  const shownPhone = state === 'ready' || keep ? phoneButton : null
  // 둘 다 있을 때만 묶는다: 날짜 단추 하나일 때는 지금 모양 그대로
  const aside =
    pickButton && shownPhone ? (
      <span className="flex flex-wrap items-center gap-2">
        {shownPhone}
        {pickButton}
      </span>
    ) : (pickButton || shownPhone || undefined)
  const navOf = (steps: ReactNode) => <ClaimNav current="/claim" steps={steps} aside={aside} />
  // 청구 화면이 서 있으면 그 화면이 단계 줄과 함께 나눔 단추를 그린다(AC-18510.3)
  const screenOn = (state === 'ready' || keep) && channel !== null

  return (
    <div className={frameClass}>
      <PageHeadline size="compact" aside={fileBar}>
        {titleOf(state === 'ready' || keep ? headline : null)}
      </PageHeadline>
      {!screenOn && navOf(null)}
      {/* 연결을 확인하는 동안(AC-9313.2). 붙잡아 둔 청구 화면이 있으면 그 화면이 알린다 */}
      {state === 'connecting' && helloError === null && !keep && checkingLine}
      {/* helperVersion: [뒤에 붙이기]는 도우미 판이 APPEND_HELPER 이상일 때만 보인다(clinic-profile AC-6611.1). 판을 모르면 숨긴다 */}
      {(state === 'ready' || keep) &&
        (channel ? (
          <ClaimScreen
            channel={channel}
            call={call}
            stream={stream}
            onProgress={onProgress}
            helperVersion={hello?.helperVersion}
            onWorking={setWorking}
            onHeadline={setHeadline}
            onDatePick={setDatePick}
            nav={navOf}
            reconnect={reconnect}
            settingsTick={settingsTick}
            phone={always.k === 'asking' || alwaysOn ? undefined : relayParts}
            always={always.k === 'known' ? always : undefined}
            share={readOnly || demo ? undefined : 'poll'}
            morning={readOnly || demo ? undefined : MORNING}
            onPhoneButton={setPhoneButton}
          />
        ) : (
          <ErrorCard code="E-RULES-LOAD-FAILED" />
        ))}
      {state === 'busy' && countsOnly && (
        // [건수만 보기] 뒤: 건수(AC-019.5). [다시 확인]은 다시 붙고 카드로 돌아간다
        <>
          <p className={chipLine}>
            <span>건수만 볼 수 있어요</span>
          </p>
          <OutsideCounts />
          <div>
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
          </div>
        </>
      )}
      {state === 'busy' && !countsOnly && (
        <BusyCard
          onRetry={retry}
          outside={
            <button type="button" className={ds.button.secondary} onClick={() => setCountsOnly(true)}>
              건수만 보기
            </button>
          }
        />
      )}
    </div>
  )
}
