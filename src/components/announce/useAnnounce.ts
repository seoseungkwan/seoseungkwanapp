'use client'

import { useCallback, useEffect, useRef, useState } from 'react'
import type { Announcement, ReadInfo } from '@/lib/announce/announce'
import { listAnnouncements, readClinics } from '@/lib/storage/announce'

// 공지사항 목록 잇기 (spec announce design.md 6절 useAnnounce, AC-2755.5·AC-2755.7·AC-2757.3 — 자료실 useLibrary와 같은 모양).
// 화면을 열 때 listAnnouncements 한 번 + (관리자 자기 로그인 canWrite면) readClinics 한 번 → 읽는 중 / 읽음 / 못 읽음.
// 읽은 의원을 못 읽어도 목록 전체가 못 읽음이다(AC-2757.3). 관리자가 아니거나 보는 중이면 readClinics를 부르지 않는다.
// reload(): 읽은 표가 있으면 그 표를 그대로 둔 채 다시 읽고(저장·지우기 뒤 · 다른 곳에서 안 읽음이 바뀜) 그 읽기가 실패해도 표를 그대로 둔다(AC-2755.7),
// 못 읽은 상태면 읽는 중으로 돌아가 다시 읽는다([다시 읽기]).
// update(): 읽은 표를 그 자리에서 고친다(글을 열어 읽음 · 지운 글 빼기). 읽기마다 번호를 세어 늦게 온 앞 읽기 답·떠난 뒤 답을 버린다. 실패 내용은 번호 하나로만 둔다

export type AnnounceLoad =
  | { status: 'loading' }
  | { status: 'ready'; items: Announcement[]; reads: ReadonlyMap<string, ReadInfo> }
  | { status: 'failed'; code: 'E-ANNOUNCE-READ-FAILED' }

const NO_READS: ReadonlyMap<string, ReadInfo> = new Map()

export function useAnnounce(canWrite: boolean): {
  load: AnnounceLoad
  reload(): Promise<boolean>
  update(change: (items: Announcement[]) => Announcement[]): void
} {
  const [load, setLoad] = useState<AnnounceLoad>({ status: 'loading' })
  // 읽기마다 늘린다. 지금 번호가 아닌 답은 버린다(새로 읽기 시작함·화면을 떠남)
  const flow = useRef(0)

  /** 읽는다. 읽은 표를 쥐면 참, 못 읽었거나 더 새 읽기에 밀렸으면 거짓 */
  const read = useCallback(async (): Promise<boolean> => {
    const mine = ++flow.current
    try {
      const [items, reads] = await Promise.all([listAnnouncements(), canWrite ? readClinics() : Promise.resolve(NO_READS)])
      if (mine !== flow.current) return false
      setLoad({ status: 'ready', items, reads })
      return true
    } catch {
      // 읽은 표가 있으면 그대로 둔다(조용한 다시 읽기) — 못 읽음 카드는 처음 읽기·[다시 읽기]에서만
      if (mine === flow.current) setLoad((prev) => (prev.status === 'ready' ? prev : { status: 'failed', code: 'E-ANNOUNCE-READ-FAILED' }))
      return false
    }
  }, [canWrite])

  useEffect(() => {
    void read() // 처음 모양이 이미 읽는 중이다
    return () => {
      flow.current += 1 // 떠난 뒤 온 답은 쓰지 않는다
    }
  }, [read])

  const reload = useCallback(() => {
    setLoad((prev) => (prev.status === 'ready' ? prev : { status: 'loading' }))
    return read()
  }, [read])

  const update = useCallback((change: (items: Announcement[]) => Announcement[]) => {
    setLoad((prev) => (prev.status === 'ready' ? { ...prev, items: change(prev.items) } : prev))
  }, [])

  return { load, reload, update }
}
