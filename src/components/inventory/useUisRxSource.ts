'use client'

import { useEffect, useMemo, useRef, useState } from 'react'
import { useClinicProfile } from '@/components/clinic/useClinicProfile'
import { useUisPull, type PullHook } from '@/components/uispull/PullContext'
import type { BitUse } from '@/lib/inventory/bitUse'
import { placeOf, type LocalPlace } from '@/lib/uispull/local'
import type { InvBitMonth } from '@/types/inventory'
import type { UisLocalReply, UisLocalRequest } from '@/workers/patients/uisMessages'
import { BIT_SOURCE, type RxSource } from './rxSource'

// 의사랑 병원이면 재고의 '처방으로 나간 양'을 이 PC에 불러 둔 의사랑 자료로 읽는다(spec uis-helper AC-18115.5).
// 셈은 이 PC 자료 Worker(uisLocal)가 하고, 화면에는 날 · 코드 · 양만 온다(환자 값 없음). 서버의 비트 처방은 읽지 않는다

const OFF: Record<Exclude<LocalPlace, 'ready'>, string> = {
  away: '처방으로 나간 양은 의사랑 PC에서만 보여요.',
  empty: '처방으로 나간 양은 대시보드에서 [자료 불러오기]를 한 번 하면 보여요.',
  finding: '처방으로 나간 양은 이 PC의 의사랑 도우미를 찾은 뒤에 보여요.',
}

type Ask = { type: 'uis-use'; span: { from: string; to: string }; codes: string[]; today: string } | { type: 'uis-codes'; today: string }
type Answer = Extract<UisLocalReply, { type: 'uis-use' | 'uis-codes' }>

/** Worker 하나와 묻고 답하기. 멈췄거나 끊겼으면 null */
function openRx(attach: () => PullHook['attach'], turn: number) {
  const worker = new Worker(new URL('@/workers/patients/uisLocal.worker.ts', import.meta.url), { type: 'module' })
  const waits = new Map<number, (answer: Answer | null) => void>()
  let count = 0
  let dead = false
  const drop = () => {
    dead = true
    for (const done of waits.values()) done(null)
    waits.clear()
  }
  const onFail = (event: Event) => {
    event.preventDefault()
    drop()
  }
  worker.addEventListener('message', ({ data }: MessageEvent<UisLocalReply>) => {
    if (data.type !== 'uis-use' && data.type !== 'uis-codes') return
    waits.get(data.ask)?.(data)
    waits.delete(data.ask)
  })
  worker.addEventListener('error', onFail)
  worker.addEventListener('messageerror', onFail)
  return {
    ask: (ask: Ask) =>
      new Promise<Answer | null>((resolve) => {
        if (dead || !attach()(worker)) return resolve(null)
        waits.set(++count, resolve)
        const message: UisLocalRequest = { ...ask, ask: count, turn }
        worker.postMessage(message, [])
      }),
    close() {
      drop()
      worker.terminate()
    },
  }
}

export function useUisRxSource(today: string): RxSource {
  const pull = useUisPull()
  const clinic = useClinicProfile()
  const uis = pull.on || (clinic.state === 'ready' && clinic.profile?.emr === 'uisarang')
  const place = placeOf(pull)
  const ready = uis && place === 'ready'
  const { epoch, attach } = pull
  const attachNow = useRef(attach)
  useEffect(() => {
    attachNow.current = attach
  }, [attach])

  // 자료를 새로 불러올 때마다(epoch) 새로 연다 → source가 바뀌어 도구가 다시 읽는다
  const [rx, setRx] = useState<ReturnType<typeof openRx> | null>(null)
  useEffect(() => {
    if (!ready) return
    const opened = openRx(() => attachNow.current, epoch)
    setRx(opened)
    return () => opened.close()
  }, [ready, epoch])

  const off = !uis ? null : place !== 'ready' ? OFF[place] : rx === null ? OFF.finding : null
  return useMemo((): RxSource => {
    if (!uis) return BIT_SOURCE
    const readUse = async (span: { from: string; to: string }, codes: readonly string[]): Promise<BitUse | 'failed'> => {
      const answer = await rx?.ask({ type: 'uis-use', span, codes: [...codes], today })
      return answer?.type === 'uis-use' && answer.ok ? answer.use : 'failed'
    }
    return {
      emr: 'uis',
      codeWord: '의사랑 코드',
      head: '처방으로 나간 양',
      off,
      use: readUse,
      days: async (span) => {
        const answer = await readUse(span, [])
        return answer === 'failed' ? 'failed' : answer.days
      },
      codeMonths: async (): Promise<InvBitMonth[] | 'failed'> => {
        if (off !== null) return []
        const answer = await rx?.ask({ type: 'uis-codes', today })
        return answer?.type === 'uis-codes' && answer.ok ? answer.months : 'failed'
      },
    }
  }, [uis, off, rx, today])
}
