import { compareYmd, isYmd } from '@/lib/analytics/dates'
import { isIndexBlob, isMonthSaved, packBlob, splitData, unpackBlob, type MonthSaved } from '@/lib/uispull/blob'
import type { UisStoreName } from '@/types/uisDoor'
import type { Ymd } from '@/types/uisMerge'
import type { UisIndexBlob, UisRsvBlob } from '@/types/uisPull'
import { DoorError, type Door } from './door'

// 이 PC에 둔 덩이 읽기 · 쓰기(specs/uis-helper design.md 5절) [환자 자료 구역]. 불러오기 Worker와 통계 Worker가 같이 쓴다.
// 없으면 null, 못 풀거나 모르는 모양이면 E-UIS-STORE

const broken = () => new DoorError('E-UIS-STORE')

export async function loadBlob(door: Door, name: UisStoreName): Promise<unknown> {
  const reply = (await door.read('uis.store.load', { name })) as { data?: unknown } | null
  const data = reply?.data
  if (data === null) return null
  if (typeof data !== 'string') throw broken()
  try {
    return await unpackBlob(data)
  } catch {
    throw broken()
  }
}

/** 조각으로 나눠 저장한다. 마지막 조각까지 가야 도우미가 앞 파일과 바꾼다 */
export async function saveBlob(door: Door, name: UisStoreName, value: unknown): Promise<void> {
  const parts = splitData(await packBlob(value))
  if (parts === null) throw broken()
  for (const [part, data] of parts.entries()) await door.send('uis.store.save', JSON.stringify({ name, part, parts: parts.length, data }))
}

export async function loadIndex(door: Door): Promise<UisIndexBlob | null> {
  const value = await loadBlob(door, 'index')
  if (value !== null && !isIndexBlob(value)) throw broken()
  return value
}

export async function loadMonth(door: Door, month: string): Promise<MonthSaved | null> {
  const value = await loadBlob(door, `m-${month}`)
  if (value !== null && !isMonthSaved(value, month)) throw broken()
  return value
}

/** 만든 때(made · at) → 날 */
export const dayOf = (made: string): Ymd => made.slice(0, 10)
export const earlier = (a: Ymd | null, b: Ymd): Ymd => (a !== null && compareYmd(a, b) <= 0 ? a : b)

const isRow = (row: unknown) => Array.isArray(row) && typeof row[0] === 'string' && isYmd(row[0]) && typeof row[1] === 'string'
function isRsvBlob(value: unknown): value is UisRsvBlob {
  if (typeof value !== 'object' || value === null) return false
  const { v, at, span, rows } = value as Partial<UisRsvBlob>
  return v === 1 && typeof at === 'string' && isYmd(dayOf(at)) && typeof span?.to === 'string' && isYmd(span.to) && Array.isArray(rows) && rows.every(isRow)
}

/** 앞날 예약 덩이. 깨졌으면 없는 것으로 본다(지난 날 자료는 그대로 보인다). 통로가 끊긴 것은 던진다 */
export async function loadAhead(door: Door): Promise<UisRsvBlob | null> {
  try {
    const value = await loadBlob(door, 'rsv')
    return isRsvBlob(value) ? value : null
  } catch (error) {
    if (error instanceof DoorError && error.code === 'E-UIS-STORE') return null
    throw error
  }
}
