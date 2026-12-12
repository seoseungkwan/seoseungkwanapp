'use client'

import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { BridgeError } from '@/lib/bridge/protocol'
import type { ScreenBridge } from '@/lib/bridge/workerSink'
import { cleanCode } from '@/lib/erp/settings'
import type { ClosingCodes } from '@/types/closing'
import type { HelperGate } from '@/types/erp'
import type { FindAnswer } from './CodeLine'
import { UNKNOWN_COMMAND } from './texts'

// 비트 코드 목록(closing.codes) · 등록 코드 찾기(closing.findCodes). 통로는 열지 않고 묶는 화면이 준 call로만 부른다(design.md 7절).
// closing.codes는 30초쯤 걸려 코드 설정을 처음 열었을 때 한 번만 부르고, 받은 목록은 도우미가 끊겨도 남긴다

export type BitCatalogCall = ScreenBridge['call']

export type BitCatalogList =
  /** 도우미를 찾는 중(asking = 크롬 허용을 기다림) */
  | { phase: 'finding'; asking: boolean }
  /** 도우미를 쓸 수 없음(old = 마감 명령을 모르는 옛 판) */
  | { phase: 'off'; old: boolean }
  | { phase: 'loading' }
  | ({ phase: 'ready' } & ClosingCodes)
  | { phase: 'failed'; code: string }

export type BitCatalog = {
  list: BitCatalogList
  /** 비트에 등록된 코드 찾기(앞뒤 공백 없는 2~20자). 실패도 번호로 답한다. 도우미를 쓸 수 없으면 null */
  find: ((text: string) => Promise<FindAnswer>) | null
  /** 고른 코드의 이름(1년 목록, 없으면 찾기로 받은 이름). 모르면 null */
  nameOf: (code: string) => string | null
  /** failed일 때 목록 다시 받기 */
  retry: () => void
}

type Result = { data: ClosingCodes } | { code: string }

const codeOf = (error: unknown) => (error instanceof BridgeError ? error.code : 'E-BRIDGE-REJECTED')

/** 설정에 그대로 넣을 수 있는 코드만(가운데 빈칸 두 칸 코드는 줄이면 다른 코드가 된다), 겹치면 앞엣것 */
function usable<T extends { code: string }>(rows: readonly T[]): T[] {
  const seen = new Set<string>()
  return rows.filter(({ code }) => {
    const key = code.toUpperCase()
    if (cleanCode(code) !== code || seen.has(key)) return false
    seen.add(key)
    return true
  })
}

/** open = 코드 설정이 열려 있나. 한 번 연 뒤에는 닫아도 받던 것을 이어 받는다 */
export function useBitCatalog({ call, gate, open }: { call: BitCatalogCall; gate: HelperGate; open: boolean }): BitCatalog {
  const ready = gate === 'ready'
  const [opened, setOpened] = useState(open)
  const [result, setResult] = useState<Result | null>(null)
  const [turn, setTurn] = useState(0)
  const [wasReady, setWasReady] = useState(ready)
  const [found, setFound] = useState<ReadonlyMap<string, string>>(new Map())
  if (open && !opened) setOpened(true)
  if (ready !== wasReady) {
    // 끊겼다 다시 이어지면(도우미가 새 판으로 바뀐 때도) 앞 실패는 버리고 처음부터 받는다
    setWasReady(ready)
    if (result !== null && 'code' in result) setResult(null)
  }

  const callRef = useRef(call)
  useEffect(() => {
    callRef.current = call
  }, [call])

  const data = result !== null && 'data' in result ? result.data : null
  const run = ready && opened && data === null
  useEffect(() => {
    if (!run) return
    let gone = false
    callRef.current('closing.codes', {}).then(
      ({ codes, kinds }) => {
        if (!gone) setResult({ data: { codes: usable(codes), kinds } })
      },
      (error: unknown) => {
        if (!gone) setResult({ code: codeOf(error) })
      },
    )
    return () => {
      gone = true
    }
  }, [run, turn])

  const retry = useCallback(() => {
    setResult(null)
    setTurn((n) => n + 1)
  }, [])

  const find = useCallback(async (text: string): Promise<FindAnswer> => {
    try {
      const codes = usable((await callRef.current('closing.findCodes', { text })).codes)
      setFound((old) => new Map([...old, ...codes.flatMap(({ code, name }) => (name === null ? [] : [[code.toUpperCase(), name] as const]))]))
      return { codes }
    } catch (error) {
      return { error: codeOf(error) }
    }
  }, [])

  const names = useMemo(() => new Map([...found, ...(data?.codes ?? []).flatMap(({ code, name }) => (name === null ? [] : [[code.toUpperCase(), name] as const]))]), [data, found])
  const nameOf = useCallback((code: string) => names.get(code.toUpperCase()) ?? null, [names])

  const old = gate === 'old' || (result !== null && 'code' in result && result.code === UNKNOWN_COMMAND)
  const list = useMemo((): BitCatalogList => {
    if (data !== null) return { phase: 'ready', ...data }
    if (gate === 'wait' || gate === 'ask') return { phase: 'finding', asking: gate === 'ask' }
    if (gate !== 'ready' || old) return { phase: 'off', old }
    if (result !== null && 'code' in result) return { phase: 'failed', code: result.code }
    return { phase: 'loading' }
  }, [data, gate, old, result])

  return { list, find: ready && !old ? find : null, nameOf, retry }
}
