'use client'

import { useMemo } from 'react'
import type { AgeMix } from '@/lib/consulting/benchmark'
import type { SavedSnapshotRow } from '@/types/snapshot'
import { useAsked, useConsulting } from '../provider'

// 의원마다 환자 나이대(통계 저장본 '최근 90일'의 환자 구성). 의원 하나에 저장본 한 줄을 통째로 읽어야 해 무거우므로 사람이 누를 때만 읽는다.
// 같은 저장본을 통계 카드(useClinicBoard)가 이미 읽었으면 다시 부르지 않는다

const KEY = 'q90d'
const TOGETHER = 3

export type Ages = { state: 'off' | 'loading' | 'ready' | 'failed'; ages: Record<string, AgeMix>; /** 저장본을 읽지 못한 의원 */ missed: string[]; retry: () => void }
type Answer = Pick<Ages, 'ages' | 'missed'>

const mixOf = (rows: readonly SavedSnapshotRow[]): AgeMix | null => {
  for (const row of rows) if (row.part === 'board' && row.key === KEY) return row.body.totals.patients?.all.mix?.all.age ?? null
  return null
}

export function useAges(want: boolean): Ages {
  const { inputs, store, memory } = useConsulting()
  // 의사랑 의원은 저장본이 없다
  const ids = useMemo(() => Object.values(inputs).filter((i) => i.facts?.emr !== 'uisarang').map((i) => i.clinic.id).sort(), [inputs])
  const asked = useAsked<Answer>(want ? `ages|${ids.join()}` : null, async () => {
    const read = (id: string): Promise<SavedSnapshotRow[]> => {
      const name = `board|${id}|${KEY}`
      const known = memory.get(name) as Promise<SavedSnapshotRow[]> | undefined
      if (known) return known
      const answer = store.board(id, KEY)
      memory.set(name, answer)
      answer.catch(() => memory.delete(name))
      return answer
    }
    const out: Answer = { ages: {}, missed: [] }
    for (let i = 0; i < ids.length; i += TOGETHER) {
      await Promise.all(
        ids.slice(i, i + TOGETHER).map(async (id) => {
          try {
            const mix = mixOf(await read(id))
            if (mix !== null) out.ages[id] = mix
          } catch {
            out.missed.push(id)
          }
        }),
      )
    }
    if (out.missed.length === ids.length) throw new Error('나이 구성을 하나도 못 읽음')
    return out
  })
  if (!want) return { state: 'off', ages: {}, missed: [], retry: asked.retry }
  return { state: asked.state, ages: asked.value?.ages ?? {}, missed: asked.value?.missed ?? [], retry: asked.retry }
}
