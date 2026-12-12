'use client'

import { useEffect, useId, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { customRange, rangeLabel, type Period } from '@/components/patients/periods'
import { ds } from '@/components/ui/classes'
import { addDays, isYmd, monthOf, monthRange, todayInKorea, weekRange, weekStartOf } from '@/lib/analytics/dates'
import { logSummary, type RichText } from '@/lib/kakao/view'
import { listKakaoLog } from '@/lib/storage/kakao'
import type { KakaoMsg } from '@/types/kakao'
import { LogRows, logWho } from '../rows/LogRows'
import type { KakaoHelper } from '../useKakaoHelper'

// 안 탭 '보낸 기록'(spec kakao-alimtalk REQ-11304, 시안 ?s=log). 제목 · 안 탭 · 시험 중 띠는 KakaoScreen이 그린다.
// 고른 기간의 기록을 lib/storage/kakao의 listKakaoLog로 읽고, 줄은 ../rows/LogRows(울타리 안)가 그린다. 실패만 · 찾기는 읽은 줄에서 거른다(요약은 늘 기간 전체)
export type LogPaneProps = {
  /** 주소 ?s=log&p=today([오늘 목록 보기])로 왔으면 처음 기간이 '오늘', 아니면 '이번 주' */
  startToday: boolean
  now: Date
  /** 보낼 줄 · 오늘 기록이 바뀌면 오른다 → 고른 기간을 다시 읽는다 */
  version: number
  /** 읽은 줄의 가린 번호는 helper.look(줄들) 뒤 helper.phones에서, 가린 시험 번호는 helper.link?.test에서 */
  helper: KakaoHelper
}

type Preset = 'today' | 'week' | 'month' | 'custom'
const PRESETS: readonly (readonly [Preset, string])[] = [
  ['today', '오늘'],
  ['week', '이번 주'],
  ['month', '이번 달'],
  ['custom', '직접'],
]
const SHOWS: readonly (readonly ['all' | 'fail', string])[] = [
  ['all', '전체'],
  ['fail', '실패만'],
]
/** 한 번에 그리는 줄 수. 한 달이면 천 줄이 넘을 수 있다 */
const PAGE = 200

function rangeOf(preset: Preset, today: string, custom: Period): Period {
  switch (preset) {
    case 'today':
      return { from: today, to: today }
    case 'week':
      return weekRange(weekStartOf(today))
    case 'month':
      return monthRange(monthOf(today))
    case 'custom':
      return customRange(custom.from, custom.to)
  }
}

export function LogPane({ startToday, now, version, helper }: LogPaneProps) {
  const today = todayInKorea(now)
  const [preset, setPreset] = useState<Preset>(startToday ? 'today' : 'week')
  const [custom, setCustom] = useState<Period>(() => ({ from: addDays(today, -6), to: today }))
  const [show, setShow] = useState<'all' | 'fail'>('all')
  const [word, setWord] = useState('')
  const [limit, setLimit] = useState(PAGE)
  const range = rangeOf(preset, today, custom)
  const { rows, failed, retry } = useLog(range, version)
  const { look, phones, link } = helper

  useEffect(() => {
    if (rows) look(rows)
  }, [look, rows])
  // 기간 · 거르기를 바꾸면 처음 쪽부터
  useEffect(() => setLimit(PAGE), [range.from, range.to, show, word])

  const found = word.trim()
  const listed = (rows ?? []).filter((msg) => {
    if (show === 'fail' && msg.state !== 'fail') return false
    if (found === '') return true
    const { name, sub } = logWho(msg, phones)
    return name.includes(found) || sub.includes(found)
  })
  const label = preset === 'custom' ? rangeLabel(range) : PRESETS.find(([one]) => one === preset)![1]

  return (
    <section aria-label="보낸 기록" className="grid gap-4">
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex flex-wrap items-center gap-3">
          <Segments label="기간" options={PRESETS} value={preset} onChange={(next) => setPreset(next)} />
          {preset === 'custom' && (
            <div className="flex items-center gap-2 text-small text-muted">
              <DayInput label="시작 날짜" value={custom.from} onChange={(from) => setCustom((before) => ({ ...before, from }))} />
              ~
              <DayInput label="끝 날짜" value={custom.to} onChange={(to) => setCustom((before) => ({ ...before, to }))} />
            </div>
          )}
          <Segments label="결과" options={SHOWS} value={show} onChange={(next) => setShow(next)} />
        </div>
        <span className="w-60">
          <input type="search" className={ds.input} aria-label="이름 또는 차트번호" placeholder="이름 또는 차트번호" autoComplete="off" value={word} onChange={(event) => setWord(event.target.value)} />
        </span>
      </div>
      {failed ? (
        <div className="grid justify-items-start gap-3">
          <ErrorCard code="E-KAKAO-READ" />
          <button type="button" className={ds.button.secondary} onClick={retry}>
            다시 불러오기
          </button>
        </div>
      ) : rows === null ? (
        <p role="status" className="text-body text-muted">
          기록을 불러오는 중이에요
        </p>
      ) : (
        <>
          <Summary parts={logSummary(label, rows)} />
          {listed.length === 0 ? (
            <p className="text-body text-muted">이 기간에는 기록이 없어요.</p>
          ) : (
            <LogRows rows={listed.slice(0, limit)} phones={phones} testMask={link?.test ?? null} />
          )}
          {listed.length > limit && (
            <button type="button" className={`${ds.textButton} justify-self-start`} onClick={() => setLimit((before) => before + PAGE)}>
              나머지 {(listed.length - limit).toLocaleString('en-US')}건 더 보기
            </button>
          )}
          <p className={ds.help}>휴대폰 번호는 가운데를 가려요. 전체 번호는 비트에서만 볼 수 있어요. 기록은 1년 뒤 지워져요.</p>
        </>
      )}
    </section>
  )
}

/** 그 기간의 기록. 기간을 바꾸면 앞 표를 지우고 읽고, version만 바뀌면 앞 표를 둔 채 다시 읽는다. 늦게 온 앞 답은 버린다 */
function useLog({ from, to }: Period, version: number): { rows: KakaoMsg[] | null; failed: boolean; retry(): void } {
  const [read, setRead] = useState<{ key: string; rows: KakaoMsg[] | null }>({ key: '', rows: null })
  const [tries, setTries] = useState(0)
  const key = `${from}~${to}`
  useEffect(() => {
    let live = true
    listKakaoLog(from, to).then(
      (rows) => {
        if (live) setRead({ key, rows })
      },
      () => {
        // 이미 보이는 표가 있으면 그대로 둔다(다음 바뀜 때 다시 읽는다)
        if (live) setRead((before) => (before.key === key && before.rows !== null ? before : { key, rows: null }))
      },
    )
    return () => {
      live = false
    }
  }, [key, from, to, version, tries])
  const mine = read.key === key
  return {
    rows: mine ? read.rows : null,
    failed: mine && read.rows === null,
    retry: () => {
      setRead({ key: '', rows: null })
      setTries((n) => n + 1)
    },
  }
}

function Summary({ parts }: { parts: RichText }) {
  return <p className="text-small text-ink-2">{parts.map((text, at) => (at % 2 === 1 ? <b key={at} className="font-semibold text-ink">{text}</b> : text))}</p>
}

function Segments<T extends string>({ label, options, value, onChange }: { label: string; options: readonly (readonly [T, string])[]; value: T; onChange(next: T): void }) {
  return (
    <div role="group" aria-label={label} className={ds.segment.group}>
      {options.map(([option, text]) => (
        <button key={option} type="button" aria-pressed={option === value} onClick={() => onChange(option)} className={`${ds.segment.button} ${option === value ? ds.segment.on : ds.segment.off}`}>
          {text}
        </button>
      ))}
    </div>
  )
}

/** 날짜 칸. 치는 중의 없는 날(0002-…)은 글자로만 두고 쓰지 않는다. 칸을 떠나면 쓰는 날짜로 맞춘다 */
function DayInput({ label, value, onChange }: { label: string; value: string; onChange(day: string): void }) {
  const id = useId()
  const [text, setText] = useState(value)
  return (
    <span className="w-40">
      <label className="sr-only" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        type="date"
        className={ds.input}
        value={text}
        onChange={(event) => {
          setText(event.target.value)
          if (isYmd(event.target.value)) onChange(event.target.value)
        }}
        onBlur={() => setText(value)}
      />
    </span>
  )
}
