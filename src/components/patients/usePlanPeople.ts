import { useCallback, useEffect, useRef, useState } from 'react'
import type { FollowupView, PlanPerson } from '@/types/patients'
import type { ToolReply, ToolRequest } from './usePatientsWorker'

// 예정 인원의 이름 명단을 Worker에 묻고 받는다(spec fu-missed REQ-15502 · 15503). 환자 값은 이 화면의 메모리에만 있다.
// 기간이 바뀌거나 보기 모양(view)이 새로 오면 다시 묻고, 마지막으로 물은 것의 답만 쓴다. 다른 기간의 명단은 보이지 않는다.
// [연락함]은 F/U 명단과 같은 열쇠 · 같은 길(mark)이다. 저장 답이 온 뒤에 바뀐다

export type NamesLink = {
  /** F/U 보기 모양. 연락 표시가 바뀌면 새로 온다 */
  view: FollowupView
  /** 연락 표시를 못 불러온 번호 */
  storeCode?: string
  post(message: ToolRequest): void
  listen(listener: (message: ToolReply) => void): () => void
}

type Answer = { span: string; rows: PlanPerson[] } | { span: string; code: string }

export function usePlanPeople({ view, post, listen }: NamesLink, from: string, to: string, ready: boolean) {
  const span = `${from}~${to}`
  const [answer, setAnswer] = useState<Answer | null>(null)
  const [tries, setTries] = useState(0)
  const asks = useRef(0)
  const asked = useRef(span)
  const sent = useRef(new Map<string, boolean>())
  const [busyKeys, setBusyKeys] = useState<ReadonlySet<string>>(new Set())
  const [markErrors, setMarkErrors] = useState<ReadonlyMap<string, string>>(new Map())

  useEffect(
    () =>
      listen((message) => {
        if (message.type === 'people') {
          if (message.ask !== asks.current) return
          // 달을 다 읽은 뒤에만 묻는다. 그래도 모자라다고 하면 읽는 중으로 멈추지 않게 번호로 알린다
          const code = message.ok ? (message.rows ? null : 'E-BRIDGE-BAD-REPLY') : message.code
          setAnswer(code === null && message.ok && message.rows ? { span: asked.current, rows: message.rows } : { span: asked.current, code: code ?? 'E-BRIDGE-BAD-REPLY' })
          return
        }
        if (message.type !== 'marked') return
        const on = sent.current.get(message.key)
        if (on === undefined) return
        sent.current.delete(message.key)
        setBusyKeys(new Set(sent.current.keys()))
        if (message.ok) setAnswer((prev) => (prev && 'rows' in prev ? { ...prev, rows: prev.rows.map((row) => (row.key === message.key ? { ...row, contacted: on } : row)) } : prev))
        else setMarkErrors((prev) => new Map(prev).set(message.key, message.code ?? 'E-STORE-FAILED'))
      }),
    [listen],
  )

  useEffect(() => {
    if (!ready) return
    asks.current += 1
    asked.current = `${from}~${to}`
    post({ type: 'people', ask: asks.current, from, to })
  }, [post, from, to, ready, view, tries])

  const today = view.read?.to
  const mark = useCallback(
    (key: string, on: boolean) => {
      if (sent.current.has(key)) return
      sent.current.set(key, on)
      setBusyKeys(new Set(sent.current.keys()))
      setMarkErrors((prev) => {
        if (!prev.has(key)) return prev
        const next = new Map(prev)
        next.delete(key)
        return next
      })
      post({ type: 'mark', key, on, today })
    },
    [post, today],
  )

  const current = answer?.span === span && ready ? answer : null
  return {
    rows: current && 'rows' in current ? current.rows : null,
    code: current && 'code' in current ? current.code : null,
    retry: () => {
      setAnswer(null)
      setTries((n) => n + 1)
    },
    mark,
    busyKeys,
    markErrors,
  }
}
