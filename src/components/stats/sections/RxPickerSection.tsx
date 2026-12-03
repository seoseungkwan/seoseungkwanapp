'use client'

import { useMemo, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { useReadOnly, WriteOnly } from '@/components/shell/viewing'
import { rxCatalog, rxPeriodCounts, rxPickTotal } from '@/components/stats/rxPickView'
import { useAgainDays } from '@/components/stats/useAgainDays'
import { isSavableLine, useRxCatalog } from '@/components/stats/useRxCatalog'
import { useRxPicks } from '@/components/stats/useRxPicks'
import { codeKey, periodDesc, rxPickRows, type RxLine, type RxPickRow, type StatsInput } from '@/components/stats/view'
import { ds } from '@/components/ui/classes'
import type { ErrorCode } from '@/types/errors'
import type { AgainWindow } from '@/types/payload'
import type { RxPick } from '@/types/rxPicks'
import { EmptyNote, hasRows, NO_RANGE_DATA, Section, todayOf } from './parts'
import { RxPickAgain } from './RxPickAgain'
import { RxPickDetail, type RxPickMode } from './RxPickDetail'
import { RxPickOnce } from './RxPickOnce'
import { RxPickSearch } from './RxPickSearch'
import { RxPickTable } from './RxPickTable'
import { useTabDesc } from './RxSection'

// 처방 골라 보기 칸 (rx-picker REQ-801·803·806·812, 시안 docs/mockups/rx-picker). 찾기·표·그래프와 두 훅을 잇고, 그래프 열림·모양을 든다.
// 건수 표 바로 아래에 같은 처방 재방문 묶음을 잇는다(fu-rate REQ-1308). 고른 날 수는 이 칸의 React 상태뿐이고 남기지 않는다(다시 열면 7일).
// 고른 처방·그래프 열림은 React 상태와 서버 표에만 있다(AC-812.6). 기간별 key를 주지 않는다: 기간을 바꿔도 열린 줄과 모양·고른 날 수가 그대로여야 한다(AC-806.5).
// 훅과 상태는 빈 상태보다 위에 둔다: 기간을 읽지 못하면 saved가 잠깐 false가 되는데, 그때도 열린 줄과 모양을 잊지 않으려고
// first90: 처방을 하나 이상 고르면 같은 처방 재방문 아래에 '신환이 그 처방을 받은 횟수' 묶음(RxPickOnce, AC-4410.1)을 둔다.
// 처방 카드(옆 글 있음) 안이면 칸 설명은 패널 맨 위 한 줄이다(useTabDesc, AC-4413.1)
// 다른 의원을 보는 중(rx-once-doctor REQ-2308, admin-view AC-8008.1을 바꿈)이면 찾기 칸이 그대로 있고 넣기·빼기·비우기는 이 칸의 React 상태(viewPicks)만 바꾼다.
// 저장 함수·브라우저 저장소를 부르지 않고 다른 카드에 넘기지 않는다. 처음과 다시 그릴 때는 그 의원이 저장한 고른 처방이다. [다시 저장]은 없다

const TITLE = '처방 골라 보기'
const DESC = '고른 처방만 건수와 신환율·재진율, 같은 처방 재방문을 봐요'
const EMPTY = '불러오면 처방을 골라 볼 수 있어요.'
const READING = '고른 처방을 읽는 중이에요'
const SAVE_KEPT = '고른 처방은 이 화면에 그대로 있어요.'
const VIEW_NOTE = '관리자 화면에서만 바뀌어요. 그 병원의 처방 고르기는 바뀌지 않아요.'

// 오류 카드 + 카드 밖 단추. 모양은 통계 화면의 같은 묶음과 같다(그 파일은 이 칸을 그리는 쪽이라 불러오지 않는다)
function ErrorWithAction({ code, action, onAction, note }: { code: ErrorCode; action: string; onAction: () => void; note?: string }) {
  return (
    <div className="mt-4">
      <ErrorCard code={code} />
      <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-2">
        <button type="button" onClick={onAction} className={`${ds.button.secondarySmall} max-md:w-full`}>
          {action}
        </button>
        {note && <span className="text-small text-ink-2">{note}</span>}
      </div>
    </div>
  )
}

export function RxPickerSection({ input, saved, hospitalName, revision, className }: { input: StatsInput; saved: boolean; hospitalName: string; revision: number; className?: string }) {
  const { picks, state, saveFailed, toggle, remove, clear, reread, retrySave } = useRxPicks()
  // 보는 중에 바꾼 고르기(AC-2308.3). null이면 아직 바꾸지 않아 그 의원이 저장한 고르기다
  const readOnly = useReadOnly()
  const [viewPicks, setViewPicks] = useState<readonly RxPick[] | null>(null)
  const shown = readOnly && viewPicks !== null ? viewPicks : picks
  const catalog = useRxCatalog(todayOf(input.range), revision)
  // 그래프 열림·모양. 열쇠는 대문자 코드다: 표는 저장된 글자, 목록은 날 줄의 글자를 준다
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set())
  const [modes, setModes] = useState<ReadonlyMap<string, RxPickMode>>(new Map())
  // 같은 처방 재방문의 고른 날 수(fu-rate AC-1308.3). 브라우저 저장소·서버로 보내지 않는다
  const [win, setWin] = useState<AgainWindow>(7)

  // 일 줄 셈과 고른 처방을 나눈다. 넓은 범위는 최대 731일이라, 고를 때마다 모든 줄을 다시 검사하지 않게 한다.
  // 같은 날은 뒤의 것이 이겨서 화면의 날 숫자를 뒤에 둔다(방금 만든 숫자가 표와 같은 이름을 보인다)
  const dayLines = useMemo(() => rxCatalog([...catalog.days, ...input.days], [], isSavableLine), [catalog.days, input.days])
  // 앞의 줄이 이긴다: 날 줄에 있으면 날 줄의 글자·이름이고, 날 줄에 없는 고른 처방은 저장한 글자·이름이다
  const lines = useMemo(() => rxCatalog([], [...dayLines, ...shown], isSavableLine), [dayLines, shown])
  const counts = useMemo(() => rxPeriodCounts(input), [input])
  const anyRows = useMemo(() => hasRows(input), [input])
  const rows = useMemo(() => rxPickRows(input, shown), [input, shown])
  const total = useMemo(() => rxPickTotal(rows), [rows])
  // 칩 이름은 그 처방 표 줄의 이름이다(AC-803.1). 코드는 저장된 글자 그대로다
  const shownPicks = useMemo<RxLine[]>(() => rows.map(({ code, name }) => ({ code, name })), [rows])
  // 최근 7일 + 14·30일만 넓은 날 줄을 더 읽는다(AC-1308.4). 묶음 줄은 건수 표 줄의 차례·이름이다
  const again = useAgainDays(input, win, revision, shownPicks.length > 0)
  const { head, lead } = useTabDesc(periodDesc(DESC, input.range))

  if (!saved) {
    return (
      <Section title={TITLE} className={className}>
        <EmptyNote>{EMPTY}</EmptyNote>
      </Section>
    )
  }

  const toggleOpened = (code: string) => {
    const key = codeKey(code)
    setOpened((now) => {
      const next = new Set(now)
      if (!next.delete(key)) next.add(key)
      return next
    })
  }
  // 어느 길로 빠지든 잊는다(AC-802.8): 목록 줄을 다시 누름, 칩, [모두 지우기]
  const forget = (code: string) => {
    const key = codeKey(code)
    setOpened((now) => {
      const next = new Set(now)
      next.delete(key)
      return next
    })
    setModes((now) => {
      const next = new Map(now)
      next.delete(key)
      return next
    })
  }
  const forgetAll = () => {
    setOpened(new Set())
    setModes(new Map())
  }
  // 고르기 손잡이: 그 병원 화면은 저장하고(useRxPicks), 보는 중은 이 칸 상태만 바꾼다. 그래프 열림 잊기는 둘 다 같다(AC-802.8).
  // 보는 중 처음 바꿀 때는 그 의원이 저장한 고르기에서 시작한다. 목록 줄은 이미 저장 검사(isSavableLine)를 지난 줄이다
  const changeView = (change: (now: readonly RxPick[]) => readonly RxPick[]) => setViewPicks((now) => change(now ?? picks))
  const without = (key: string) => (now: readonly RxPick[]) => now.filter((pick) => codeKey(pick.code) !== key)
  const onToggle = (line: RxLine) => {
    const key = codeKey(line.code)
    if (rows.some((row) => codeKey(row.code) === key)) forget(line.code)
    if (!readOnly) {
      toggle(line)
      return
    }
    changeView((now) => (now.some((pick) => codeKey(pick.code) === key) ? without(key)(now) : [...now, { code: line.code, name: line.name }]))
  }
  const onRemove = (code: string) => {
    forget(code)
    if (readOnly) changeView(without(codeKey(code)))
    else remove(code)
  }
  const onClear = () => {
    forgetAll()
    if (readOnly) setViewPicks([])
    else clear()
  }
  const renderPanel = (row: RxPickRow) => {
    const key = codeKey(row.code)
    return (
      <RxPickDetail
        line={{ code: row.code, name: row.name.trim() || row.code }}
        input={input}
        mode={modes.get(key) ?? 'total'}
        onMode={(mode) => setModes((now) => new Map(now).set(key, mode))}
      />
    )
  }

  return (
    <Section title={TITLE} desc={head} className={className}>
      {lead}
      <RxPickSearch
        catalog={lines}
        picks={shownPicks}
        counts={counts}
        catalogState={catalog.state}
        disabled={state !== 'ready'}
        onToggle={onToggle}
        onRemove={onRemove}
        onClear={onClear}
        onOpen={catalog.open}
        onRetryCatalog={catalog.retry}
      />
      {readOnly && <p className="mt-2 text-small text-st-muted">{VIEW_NOTE}</p>}
      {state === 'reading' && (
        <p role="status" className="mt-3 flex items-center gap-1.5 text-body text-muted">
          <Icon name="clock" size={14} className="shrink-0" />
          {READING}
        </p>
      )}
      {state === 'read-failed' && <ErrorWithAction code="E-STATS-PICK-READ-FAILED" action="다시 읽기" onAction={reread} />}
      {saveFailed && (
        <WriteOnly>
          <ErrorWithAction code="E-STATS-PICK-SAVE-FAILED" action="다시 저장" onAction={retrySave} note={SAVE_KEPT} />
        </WriteOnly>
      )}
      {rows.length > 0 &&
        (anyRows ? (
          <RxPickTable input={input} rows={rows} total={total} hospitalName={hospitalName} opened={opened} onToggle={toggleOpened} renderPanel={renderPanel} />
        ) : (
          <EmptyNote>{NO_RANGE_DATA}</EmptyNote>
        ))}
      {/* 고른 처방이 비어도 같은 자리에 그대로 둔다: 예시 열림이 이 화면 안에서 남는다(AC-1307.5) */}
      {state === 'ready' && <RxPickAgain picks={shownPicks} input={again.input} win={win} onWin={setWin} daysState={again.state} onRetryDays={again.retry} />}
      {state === 'ready' && shownPicks.length > 0 && <RxPickOnce picks={shownPicks} input={input} />}
    </Section>
  )
}
