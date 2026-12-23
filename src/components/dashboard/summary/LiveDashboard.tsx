'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { BitDashboard, InventoryAlertCard, LocationAlert, useLocationWatch, useViewRefresh } from '@/components/dashboard/live/BitDashboard'
import { DashboardSkeleton } from '@/components/dashboard/live/DashboardSkeleton'
import { LOOKBACK_DAYS } from '@/components/dashboard/live/readBitDays'
import { readDashboardGroups, type DashboardGroups } from '@/components/dashboard/live/rxGroups'
import { RuleAlert } from '@/components/dashboard/notices/RuleAlert'
import { useWarrantySoon } from '@/components/dashboard/warranty/useWarrantySoon'
import { WarrantyNotice } from '@/components/dashboard/warranty/WarrantyNotice'
import { ds } from '@/components/ui/classes'
import { UisUpload } from '@/components/uisarang/UisUpload'
import { useUisUpload } from '@/components/uisarang/useUisUpload'
import { ManualUpload, usePullUi } from '@/components/uispull/usePullUi'
import { addDays, compareYmd } from '@/lib/analytics/dates'
import { withDashDays } from '@/lib/storage/dashDays'
import { readDays } from '@/lib/storage/stats'
import type { DateRange } from '@/types/dates'
import type { DayPayload } from '@/types/payload'
import { toSummarySource, type OlderDays, type SummarySource } from './source'

// 대시보드가 저장 숫자를 먼저 읽어 BitDashboard에 넘김 (bit-dashboard AC-601.14·AC-601.19, stats AC-516.1·AC-516.3, design.md '### 화면').
// 저장 숫자(오늘 − LOOKBACK_DAYS ~ 오늘)를 읽는 곳은 여기 한 곳이고, 연결 전·뒤 모양은 BitDashboard가 고른다.
// 읽기가 끝나거나 한도가 지나기 전에는 뼈대(DashboardSkeleton)이고 BitDashboard(비트 읽기)를 아직 놓지 않는다. 연결 전 화면이 아니다(dashboard-ux AC-2701.1).
// 읽은 숫자는 화면 상태에만 둔다. 이 읽기는 받아 오기만 한다. 비트에서 읽은 날 줄을 저장하는 곳은 BitDashboard의 saveBitDays 하나다(spec dash-save REQ-13702, 2026-12-14 사용자 결정).
// 비트 PC 대시보드가 저장해 둔 날 줄(dash_days)을 withDashDays로 함께 읽어, 통계 날 줄이 아직 없는 날(오늘 등)을 채운다(dash-save REQ-13704). 못 읽으면 통계 날 줄만이다
// 통계 탭 묶음(처방 상위, REQ-606)도 여기 한 곳이 화면을 열 때 한 번 읽어 BitDashboard에 넘긴다(AC-606.8). 저장 숫자가 오면 묶음을 기다리지 않고
// BitDashboard를 놓고, 묶음은 읽는 동안 'pending'으로 넘긴다(처방 상위만 "묶음을 읽는 중", 비트 읽기는 묶음이 끝난 뒤 — AC-2701.2·AC-606.7).
// [다시 읽기]와 날짜가 바뀔 때는 저장 숫자만 다시 읽고 묶음은 처음 값을 그대로 둔다(AC-606.5, design.md '처방 상위 = 통계 탭 묶음')
// 숫자가 있는 화면의 [저장된 숫자 새로고침]도 같은 [다시 읽기]다(dashboard-ux AC-2701.7·AC-2701.8): 화면에 저장 숫자가 이미 있으면 성공해도 BitDashboard를
// 다시 놓지 않고 새 처음 자료·저장 시각만 넘기며(고른 날·AI 요약 유지, 비트 읽기를 새로 시작하지 않음), 실패는 위쪽 카드가 아니라 머리 줄 아래 상자(BitDashboard)다
// 늦게 온 답(떠난 뒤·날짜가 바뀐 뒤)은 상태를 바꾸지 않는다(AC-2701.6)
// 재고 칸(spec inventory AC-7512.4): 뼈대일 때와 저장 숫자 오류 카드가 보일 때는 여기서 맨 위(뼈대·카드 앞)에 두고 BitDashboard의 맨 위 칸은 뺀다 → 한 화면에 하나.
// 숫자가 있으면 BitDashboard가 보고 문장 오른쪽에 둔다. 알림이 없으면 칸이 그리지 않아 지금 그대로다
// 무상 수리 알림(contacts AC-6507.1·AC-6507.2, design.md '대시보드 알림')도 여기서 화면을 열 때 한 번 읽어(useWarrantySoon, 10초 한도) BitDashboard에 notice로 넘긴다.
// 여기서 읽으므로 BitDashboard가 key로 다시 놓여도 다시 읽지 않는다. 저장 숫자·비트 읽기는 그 읽기를 기다리지 않고, 실패는 조용히 비운다(오류 카드 없음)
// 새 경쟁 의원 알림(location AC-7915.1~AC-7915.3, design.md 12절)도 같다: 관리자(isAdmin — 페이지가 문지기 값에서 넘긴 참·거짓 또는 그 약속)일 때만
// 화면을 열 때 한 번 확인·읽어(useLocationWatch, 20초 한도) locationNotice로 넘긴다(자리는 무상 수리 알림 바로 아래). 관리자가 아니면 아무것도 부르지 않는다.
// 훅과 줄 그림은 이 폴더의 불러오기 울타리(DashboardAnalysis.test AC-311.8) 때문에 재고 칸처럼 BitDashboard 파일을 거쳐 불러온다
// 의사랑 올리기 칸(uisarang-upload AC-8810.9·AC-8810.10, design.md §10-1)의 상태도 여기서 든다 — BitDashboard는 key={drawn.round}라 첫 숫자가 와
// 다시 놓이면 그 안의 상태가 지워지기 때문이다. 저장되면 저장 숫자를 다시 읽는다(시작 칸에서도). 이 다시 읽기는 비트 숫자가 먼저 왔던 적이 있어도(bitLoaded)
// 버리지 않는다 — 올리기 칸은 의사랑 의원(BitDashboard가 비트 숫자를 그리지 않는 화면)에만 있어서다

export const SAVED_READ_TIMEOUT_MS = 10_000

type SavedResult = Awaited<ReturnType<typeof readDays>>

/** 한 번 읽기에 한도를 건다. null = 실패했거나 한도 안에 끝나지 않음. 한도가 먼저 오면 늦게 온 답은 버린다 */
function withinLimit<T>(read: () => Promise<T>): Promise<T | null> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => resolve(null), SAVED_READ_TIMEOUT_MS)
    const settle = (result: T | null) => {
      clearTimeout(timer)
      resolve(result)
    }
    read().then(settle, () => settle(null))
  })
}

/** 저장 숫자 한 번 읽기(AC-601.19) */
const readSaved = (today: string) => {
  const range = { from: addDays(today, -LOOKBACK_DAYS), to: today }
  return withDashDays(range, withinLimit(() => readDays(range)))
}

/**
 * 기간별 흐름의 옛 기간 읽기(dashboard-period REQ-1804). 손에 든 숫자의 첫날(오늘 − LOOKBACK_DAYS)보다 앞에서 시작하는 고른 기간만
 * 그 기간의 저장 숫자를 같은 10초 한도로 한 번 읽어 줄만 넘긴다(null = 실패·한도). 받아 오기만 하고 아무것도 보내지 않는다
 */
function olderDays(today: string): OlderDays {
  return { from: addDays(today, -LOOKBACK_DAYS), read: (range) => withDashDays(range, withinLimit(() => readDays(range))).then((result) => result?.rows ?? null) }
}

/**
 * round: BitDashboard를 새 처음 자료로 다시 놓을 때 올린다. failed: 오류 카드. retrying: [다시 읽기] 중(단추 글자). bitLoaded: 비트 숫자가 왔다(그 뒤 저장 숫자 답은 쓰지 않는다).
 * savedAt: 처음 자료의 마지막 저장 시각(readDays latest.at, 없으면 null). 머리 줄 시각 글에 쓴다(dashboard-ux AC-2701.3)
 */
type Drawn = { initial: SummarySource; savedAt: string | null; round: number; failed: boolean; retrying: boolean; bitLoaded: boolean }

function withAnswer(state: Drawn | null, result: SavedResult | null): Drawn {
  const initial = toSummarySource(result) // 실패·한도는 toSummarySource(null) = 저장 숫자 없음
  const savedAt = result?.latest?.at ?? null
  if (state === null) return { initial, savedAt, round: 0, failed: result === null, retrying: false, bitLoaded: false }
  if (state.bitLoaded) return { ...state, retrying: false }
  if (result === null) return { ...state, failed: true, retrying: false }
  if (initial.kind !== 'data') return { ...state, failed: false, retrying: false }
  // 다시 읽기 성공: 카드를 거둔다. 화면에 저장 숫자가 이미 있으면 다시 놓지 않고 새 숫자·저장 시각만 넘긴다(AC-2701.8),
  // 없었으면(처음 읽기 실패) 그 숫자로 BitDashboard를 새로 놓는다
  return state.initial.kind === 'data'
    ? { ...state, initial, savedAt, failed: false, retrying: false }
    : { ...state, initial, savedAt, round: state.round + 1, failed: false, retrying: false }
}

export function LiveDashboard({ today, isAdmin = false }: { today: string; isAdmin?: boolean | PromiseLike<boolean> }) {
  const [drawn, setDrawn] = useState<Drawn | null>(null) // null = 저장 숫자를 읽는 중
  const [groups, setGroups] = useState<DashboardGroups | null | undefined>(undefined) // undefined = 묶음을 읽는 중, null = 읽지 못함(AC-606.5)
  // [다시 읽기] 하나만 돌게 하는 표시(AC-2701.5). 상태는 다음 그림 때 바뀌어 같은 틱에 두 번 누르면 둘 다 지나가므로 ref로 막는다
  const retrying = useRef(false)
  // 날짜가 바뀌거나 떠날 때 올린다. 그 전에 시작한 [다시 읽기]의 늦은 답은 버린다(AC-2701.6)
  const era = useRef(0)
  // 마지막에 시작한 다시 읽기만 답을 쓴다(올린 뒤 다시 읽기가 손 [다시 읽기]와 겹칠 때 늦게 온 앞 답을 버린다)
  const readSeq = useRef(0)
  const warranty = useWarrantySoon(today)
  const watch = useLocationWatch(isAdmin, today)

  // 묶음은 화면을 열 때 한 번만 읽는다(같은 10초 한도). 날짜가 바뀌어도 다시 읽지 않는다
  useEffect(() => {
    let gone = false // 떠난 뒤에 온 답은 버린다
    void withinLimit(() => readDashboardGroups()).then((result) => {
      if (!gone) setGroups(result)
    })
    return () => {
      gone = true
    }
  }, [])

  useEffect(() => {
    let gone = false // 떠났거나 날짜가 바뀐 뒤에 온 답은 버린다
    void readSaved(today).then((result) => {
      if (!gone) setDrawn((current) => withAnswer(current, result))
    })
    return () => {
      gone = true
      era.current += 1
      retrying.current = false
    }
  }, [today])

  // 저장 숫자 다시 읽기. afterUpload = 의사랑 올리기 칸이 저장한 뒤: 손 [다시 읽기]가 도는 중이어도 새로 읽고, bitLoaded를 풀어 답을 쓴다
  const reread = useCallback(
    (afterUpload: boolean) => {
      if (retrying.current && !afterUpload) return
      retrying.current = true
      const started = era.current
      readSeq.current += 1
      const seq = readSeq.current
      setDrawn((current) => (current === null ? current : { ...current, retrying: true, bitLoaded: afterUpload ? false : current.bitLoaded }))
      void readSaved(today).then((result) => {
        if (era.current !== started || readSeq.current !== seq) return
        retrying.current = false
        setDrawn((current) => withAnswer(current, result))
      })
    },
    [today],
  )
  // 의사랑 자료 불러오기(uis-helper REQ-18112): 숫자를 새로 올릴 때마다 저장 숫자를 다시 읽고, 끝난 기간은 그 기간의 마지막 진료일로 보인다.
  // 100일보다 옛 기간은 그 기간 날 줄을 따로 읽는다. [오늘로]를 누르면 지금 숫자로 돌아온다
  const pullUi = usePullUi({ view: null, savedAt: drawn?.savedAt ?? null })
  const { picked: pulled, pickedAt, published, dashDue } = pullUi.pull
  const [show, setShow] = useState<{ span: DateRange; at: number; days: readonly DayPayload[] | null } | null>(null)
  const seen = useRef({ pickedAt, published })
  useEffect(() => {
    if (seen.current.published === published) return
    seen.current.published = published
    reread(true)
  }, [published, reread])
  useEffect(() => {
    // 여기서 누른 불러오기가 다른 탭에 간 동안 끝났으면 돌아온 지금 보인다
    const due = pickedAt > 0 && dashDue.current === pickedAt
    if ((seen.current.pickedAt === pickedAt && !due) || pulled === null) return
    seen.current.pickedAt = pickedAt
    const open = (days: readonly DayPayload[] | null) => {
      dashDue.current = 0
      setShow({ span: pulled, at: pickedAt, days })
    }
    if (compareYmd(pulled.to, addDays(today, -LOOKBACK_DAYS)) >= 0) return open(null)
    let gone = false
    const range = { from: addDays(pulled.to, -LOOKBACK_DAYS), to: pulled.to }
    void withDashDays(range, withinLimit(() => readDays(range))).then((result) => {
      if (!gone && result !== null && result.rows.length > 0) open(result.rows)
    })
    return () => {
      gone = true
    }
  }, [pickedAt, pulled, dashDue, today])
  const backToToday = useCallback(() => setShow(null), [])

  // 보는 중에만 저절로 다시 읽기(quiet-upload AC-18208.5). 손 [다시 읽기]와 달리 읽는 티를 내지 않고, 실패하면 앞 숫자를 그대로 둔다
  useViewRefresh(async () => {
    if (retrying.current) return null
    const started = era.current
    const seq = readSeq.current
    const result = await readSaved(today)
    if (result === null) return null
    return () => {
      if (era.current === started && readSeq.current === seq) setDrawn((current) => withAnswer(current, result))
    }
  })

  // 이른 return 앞 맨 위에서 한 번(시작 칸·숫자 화면이 같은 상태를 받는다). 훅이 늘 마지막 onSaved를 부른다
  const upload = useUisUpload({ onSaved: () => reread(true) })

  const markBitLoaded = useCallback(() => setDrawn((current) => (current === null ? current : { ...current, bitLoaded: true })), [])
  // 날짜가 바뀔 때만 새로 만든다(같은 객체라 기간별 흐름이 다시 그려져도 읽기를 다시 시작하지 않는다)
  const older = useMemo(() => olderDays(today), [today])

  // 저장 숫자를 읽는 동안: 연결 전 화면이 아니라 뼈대(AC-2701.1). 묶음은 기다리지 않는다(AC-2701.2)
  if (drawn === null) {
    return (
      <>
        <InventoryAlertCard today={today} phoneHidden />
        <DashboardSkeleton />
      </>
    )
  }

  const readAgain = () => reread(false)

  // 저장 숫자를 손에 들고 있으면(toSummarySource는 줄이 있을 때만 data) 새로고침 단추·실패 상자는 머리 줄이 맡는다(AC-2701.7·AC-2701.8).
  // 없으면(처음 읽기 실패) 위쪽 카드가 맡는다. 연결 판정은 하지 않는다(AC-601.14)
  const showsSaved = drawn.initial.kind === 'data'
  const failedCard = drawn.failed && !drawn.bitLoaded && !showsSaved

  return (
    <>
      {/* 고시·공지 점검 규칙 경고(notices AC-7422.1 · rule-auto AC-7816): 확인할 글이 없거나 읽는 중·실패·데스크면 아무것도 그리지 않는다.
          자리는 BitDashboard가 정한다(ui-mockb AC-17204.1: 숫자가 있으면 숫자 카드 아래, 없으면 맨 위). 처음 읽기 실패 카드가 있으면 그 카드보다 위 맨 위 */}
      {failedCard && <RuleAlert />}
      {failedCard && <InventoryAlertCard today={today} />}
      {/* 오류 카드와 그 아래 [다시 읽기]: 시안에 없어 통계 탭의 같은 카드 모양(StatsScreen ErrorWithAction)을 따른다 */}
      {failedCard && (
        <div className="mt-4">
          <ErrorCard code="E-STATS-READ-FAILED" />
          <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
            <button type="button" className={`${ds.button.secondarySmall} max-md:w-full`} disabled={drawn.retrying} onClick={readAgain}>
              {drawn.retrying ? '다시 읽는 중' : '다시 읽기'}
            </button>
          </div>
        </div>
      )}
      {/* key는 다시 읽기로 새 처음 자료가 올 때만 바뀐다. 묶음이 와도 그대로라 다시 놓지 않는다(고른 날 유지, AC-2701.2) */}
      <BitDashboard
        key={drawn.round}
        today={today}
        initial={drawn.initial}
        savedAt={drawn.savedAt}
        groups={groups === undefined ? 'pending' : groups}
        older={older}
        onBitLoaded={markBitLoaded}
        savedRefresh={showsSaved ? { refreshing: drawn.retrying, failed: drawn.failed, onRefresh: readAgain } : undefined}
        inventoryOnTop={!failedCard}
        notice={(look) => <WarrantyNotice items={warranty} today={today} look={look} />}
        rules={failedCard ? undefined : (place) => <RuleAlert place={place} />}
        locationNotice={<LocationAlert events={watch.events} onClose={watch.close} />}
        uisUpload={(look) => {
          const box = <UisUpload look={look} upload={upload} />
          // [자료 불러오기]를 쓸 수 있는 PC에서는 손으로 올리는 칸을 접어 둔다. 첫 안내(FirstBox)는 제 안에 접은 칸이 있다
          return pullUi.shown && pullUi.away === null && look === 'folded' ? <ManualUpload>{box}</ManualUpload> : box
        }}
        uisPull={pullUi.shown ? { button: pullUi.button, panel: pullUi.panel, first: pullUi.first(<UisUpload look="open" upload={upload} />) } : undefined}
        show={show === null ? null : { ...show, onToday: backToToday }}
      />
    </>
  )
}
