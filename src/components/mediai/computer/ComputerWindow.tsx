'use client'

import { useEffect, useState } from 'react'
import { startEngine } from '@/lib/mediai/engine'
import { configOf } from '@/lib/mediai/config'
import { ollama } from '@/lib/mediai/ollama'
import { computerStore } from '@/lib/storage/mediai'
import type { EngineState } from '@/types/mediai'

// AI 컴퓨터에 띄워 두는 작은 창 (spec mediai REQ-13004, design.md 7절, 시안 docs/mockups/mediai/computer.html, ADR-079).
// 일은 엔진(lib/mediai/engine)이 하고, 여기서는 창 하나만 일하게 하고(AC-13004.9) 하루 한 번 새로 고치고(AC-13004.8) 상태를 글로 보인다

/** 같은 브라우저의 창끼리 쓰는 잠금 이름 */
const LOCK = 'mediai-computer'
const DAY_MS = 24 * 60 * 60 * 1000

const WORDS: Record<EngineState['status'] | 'moved' | 'settings', { head: string; say: string }> = {
  start: { head: 'AI를 켜고 있어요', say: '조금만 기다려 주세요.' },
  on: { head: 'AI 컴퓨터가 켜져 있어요', say: '이 창을 닫으면 AI가 답하지 못해요. 작게 내려 두는 것은 괜찮아요.' },
  'no-ai': { head: 'AI를 찾지 못했어요', say: '이 컴퓨터에서 AI 프로그램(Ollama)이 켜져 있는지 확인해 주세요. 켜지면 저절로 이어져요.' },
  'no-net': { head: '인터넷이 끊겼어요', say: '연결되면 저절로 이어져요.' },
  'no-login': { head: '로그인이 풀렸어요', say: '바탕화면의 MediAi 켜기를 눌러 다시 로그인해 주세요. 로그인한 뒤 한 번 더 누르면 이어져요.' },
  moved: { head: '다른 창에서 켜졌어요', say: '이 창은 닫아도 돼요.' },
  settings: { head: 'AI 실행 설정이 맞지 않아요', say: '바탕화면의 MediAi 켜기를 다시 눌러 주세요. 계속되면 함께 받은 README의 ‘설정 복구’를 따라 주세요.' },
}

export function ComputerWindow() {
  const [state, setState] = useState<EngineState>({ status: 'start', today: 0, busy: false })
  // 다른 창이 일을 넘겨받았다. 엔진은 멈췄고 이 창은 다시 일하지 않는다
  const [moved, setMoved] = useState(false)
  const [settingsError, setSettingsError] = useState(false)

  useEffect(() => {
    // 켜기 파일이 정한 모델은 창을 여는 순간에 고정한다. 답하는 도중 설정을 바꾸지 않는다.
    const runtime = configOf(location.hash)
    if (!runtime) {
      setSettingsError(true)
      return
    }
    const since = Date.now()
    let over = false
    let stopEngine = () => {}
    let letGo = () => {}
    const stop = () => {
      over = true
      stopEngine()
      letGo()
    }

    /** 엔진을 켜고, 끝날 때까지 잠금을 쥘 약속을 준다 */
    const work = () => {
      // 잠금을 기다리는 사이 화면이 떼였다(엄격 모드의 첫 번째 붙임도 여기)
      if (over) return
      const store = computerStore()
      stopEngine = startEngine({
        store: {
          ...store,
          // 엔진은 켜져 있고 손에 든 질문이 없을 때만 질문을 달라고 한다(take). 그 답이 빈손이면 인터넷이 되고 쉬는 때라,
          // 여기서 새로 고치면 막 가져온 질문을 잃지 않는다
          async next(take) {
            const job = await store.next(take)
            if (take && !job.question && !over && Date.now() - since > DAY_MS) {
              stop()
              location.reload()
            }
            return job
          },
        },
        ai: ollama(undefined, runtime),
        onState: setState,
      })
      return new Promise<void>((done) => {
        letGo = done
      })
    }

    if (navigator.locks) {
      // 새로 뜬 창이 넘겨받는다. 빼앗기면 이 약속이 깨진다
      navigator.locks.request(LOCK, { steal: true }, work).catch(() => {
        if (over) return
        stop()
        setMoved(true)
      })
    } else {
      void work()
    }
    return stop
  }, [])

  const look = settingsError ? 'settings' : moved ? 'moved' : state.status
  const { head, say } = WORDS[look]
  return (
    <main className="app-ui flex min-h-dvh flex-col bg-surface px-8 pt-8 pb-7 text-body text-ink">
      <h1 className="text-body font-medium text-muted">MediAi</h1>
      <div role="status">
        <p className="mt-1 text-title font-semibold">{head}</p>
        <p className="mt-2 max-w-[34em] text-ink-2">{say}</p>
      </div>
      {look === 'on' && <p className="mt-auto pt-6 text-small text-muted">오늘 답한 질문 {state.today}개</p>}
    </main>
  )
}
