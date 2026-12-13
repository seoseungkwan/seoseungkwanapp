import { vi } from 'vitest'
import type { ReadStep } from '@/components/admin/compare/stats/plan'
import { serve, type FakeClinic } from '@/components/admin/compare/stats/testParts'
import type { SavedSnapshotRow } from '@/types/snapshot'
import { serverStore, type ConsultingStore } from './store'

// 통계 카드 시험용 가짜 서버(앱 코드에서 부르지 않는다): cards = 의원 비교가 부르는 자른 조각, board = 자르지 않은 저장본 한 줄

const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T

export function cardStore(one: FakeClinic) {
  const ask = async (step: ReadStep) => serve(one, step)
  const board = vi.fn(async (_id: string, key: string) => copy(one.snapshots.filter((row) => row.part === 'board' && row.key === key)) as SavedSnapshotRow[])
  const snapshot = vi.fn(async (_id: string, key: string, part: string) => (await ask({ id: `snapshot|${key}|${part}`, fn: 'snapshot', key, part } as ReadStep)) as SavedSnapshotRow[])
  const store = {
    ...serverStore,
    clinics: () => new Promise(() => undefined),
    notes: () => new Promise(() => undefined),
    board,
    cards: {
      admin: async (kind: string, ids: readonly string[], from: string, to: string) =>
        (await ask({ id: 'x', fn: kind === 'clinic_emr' ? 'admin_uis_rows' : 'admin_rows', kind, from, to } as ReadStep)).map((row) => ({ hospitalId: ids[0], row })),
      compare: (kind: string, _id: string, from: string, to: string) => ask({ id: 'x', fn: 'compare', kind, from, to } as ReadStep),
      snapshot,
    },
  } as unknown as ConsultingStore
  return { store, board, snapshot }
}
