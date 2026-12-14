'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import { addDays, todayInKorea } from '@/lib/analytics/dates'
import { countDone, waitDay } from '@/lib/kakao/view'
import { listKakaoDue, listKakaoLog, loadKakao, startKakao, tickKakao } from '@/lib/storage/kakao'
import type { KakaoMsg, KakaoSettings, KakaoTemplate } from '@/types/kakao'

// 카톡알림 화면 자료 읽기(spec kakao-alimtalk AC-11301.4, design.md 3-4). 브라우저 → Supabase(RLS 내 병원).
// 한 번 읽을 때: kakao_tick(지난 시각 줄 정리 — 'rec'이면 기록만으로) → 설정 · 문구 + 앞 7일 보낼 줄 + 오늘 기록. 보이는 동안 1분마다, 다시 보이면 바로.
// 설정 줄이 없는 의원: 원장이면 시작하고(startKakao), 데스크면 notStarted로 두고 1분마다 다시 본다.
// 앞 자료가 있으면 다시 읽기 실패는 그대로 둔다(1분 뒤 다시). 늦게 온 앞 읽기 답은 버린다

export const KAKAO_POLL_MS = 60_000
const NEAR_DAYS = 7
/** 앞 7일에 보낼 것이 없을 때 처음 보일 오실 날을 찾는 끝 — 예약 탭이 받는 1년 + 전날 안내 */
const FAR_DAYS = 366

export type KakaoLoaded = {
  settings: KakaoSettings
  /** 문구(sort 차례) */
  templates: KakaoTemplate[]
  /** 오늘부터 until까지 보낼 대기 · 보내는 중 · 보내지 않기 줄(lib/kakao/view의 waitDay · waitGroups · waitTiles에 그대로 넘긴다) */
  due: KakaoMsg[]
  /** due를 읽은 끝 날. 오실 날이 이보다 멀면 그날 줄은 다 있지 않다 */
  until: string
  /** 오늘 기록한 수(하루 한도에 드는 줄) */
  done: number
  /** 지난 7일 하루 평균(반올림). 오늘 한도로 멈췄을 때만 읽고 아니면 null */
  usual: number | null
  /** 읽은 때 — 묶음 · 시각 글의 '지금' */
  now: Date
  /** 보낼 줄 · 오늘 기록이 바뀌면 1씩 오른다(보낸 기록 판이 자기 기간을 다시 읽을 때) */
  version: number
}

export type KakaoData = {
  /** 읽는 중 · 읽음 · 처음 읽기가 실패함 · 안 켠 의원을 데스크가 열었음 */
  status: 'loading' | 'ready' | 'failed' | 'notStarted'
  data: KakaoLoaded | null
  /** 바로 다시 읽는다(보내지 않기 · 이어서 보내기 뒤, [다시 불러오기]). 실패해도 던지지 않는다 */
  refresh(): Promise<void>
  /** 저장한 설정(저장 층이 준 답)을 바로 쓴다 */
  setSettings(next: KakaoSettings): void
  /** 저장한 문구를 바로 쓴다(고치기 · 더하기) */
  putTemplate(next: KakaoTemplate): void
  /** 지운 문구를 바로 뺀다 */
  dropTemplate(id: string): void
}

const isVisible = () => document.visibilityState !== 'hidden'
const markOf = (msgs: readonly KakaoMsg[]) => msgs.map((msg) => `${msg.id}${msg.state}${msg.dueAt}`).join()

export function useKakao(desk: boolean): KakaoData {
  const [data, setData] = useState<KakaoLoaded | null>(null)
  const [empty, setEmpty] = useState<'loading' | 'failed' | 'notStarted'>('loading')
  // 읽기마다 늘린다. 지금 번호가 아닌 답은 버린다
  const flow = useRef(0)
  const reading = useRef(false)
  const mark = useRef('')
  const usualOf = useRef<{ day: string; count: number } | null>(null)

  const refresh = useCallback(async () => {
    const mine = ++flow.current
    reading.current = true
    try {
      const now = new Date()
      const today = todayInKorea(now)
      if ((await tickKakao(null)) === null) {
        if (desk) {
          if (mine === flow.current) setEmpty('notStarted')
          return
        }
        await startKakao()
      }
      const [kakao, near, log] = await Promise.all([loadKakao(), listKakaoDue(addDays(today, NEAR_DAYS)), listKakaoLog(today, today)])
      if (kakao === null) throw new Error('kakao settings missing')
      const enough = waitDay(near, now) !== null
      const until = addDays(today, enough ? NEAR_DAYS : FAR_DAYS)
      const due = enough ? near : await listKakaoDue(until)
      const { pausedDay, resumedDay } = kakao.settings
      let usual: number | null = null
      if (pausedDay === today && resumedDay !== today) {
        if (usualOf.current?.day !== today) {
          const week = await listKakaoLog(addDays(today, -7), addDays(today, -1))
          const count = [1, 2, 3, 4, 5, 6, 7].reduce((sum, back) => sum + countDone(week, addDays(today, -back)), 0)
          usualOf.current = { day: today, count: Math.round(count / 7) }
        }
        usual = usualOf.current.count
      }
      if (mine !== flow.current) return
      const next = markOf([...due, ...log])
      const changed = next !== mark.current
      mark.current = next
      setData((before) => ({ ...kakao, due, until, done: countDone(log, today), usual, now, version: (before?.version ?? 0) + (changed ? 1 : 0) }))
    } catch {
      if (mine === flow.current) setEmpty('failed')
    } finally {
      if (mine === flow.current) reading.current = false
    }
  }, [desk])

  useEffect(() => {
    void refresh()
    const again = () => {
      if (isVisible() && !reading.current) void refresh()
    }
    const timer = setInterval(again, KAKAO_POLL_MS)
    document.addEventListener('visibilitychange', again)
    return () => {
      clearInterval(timer)
      document.removeEventListener('visibilitychange', again)
      flow.current += 1 // 떠난 뒤 온 답은 쓰지 않는다
    }
  }, [refresh])

  /** 저장한 값을 바로 넣는다. 저장 전에 떠난 읽기가 옛 값으로 덮지 않게 그 답은 버린다 */
  const put = useCallback((change: (before: KakaoLoaded) => KakaoLoaded) => {
    flow.current += 1
    reading.current = false
    setData((before) => (before === null ? null : change(before)))
  }, [])
  const setSettings = useCallback((settings: KakaoSettings) => put((before) => ({ ...before, settings })), [put])
  const putTemplate = useCallback(
    (next: KakaoTemplate) =>
      put((before) => ({ ...before, templates: [...before.templates.filter(({ id }) => id !== next.id), next].sort((a, b) => a.sort - b.sort || (a.id < b.id ? -1 : 1)) })),
    [put],
  )
  const dropTemplate = useCallback((id: string) => put((before) => ({ ...before, templates: before.templates.filter((one) => one.id !== id) })), [put])

  return { status: data === null ? empty : 'ready', data, refresh, setSettings, putTemplate, dropTemplate }
}
