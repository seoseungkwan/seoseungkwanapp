import { addDays } from '@/lib/analytics/dates'
import { bitMarkFor } from '@/lib/autoUpload/bitMark'
import type { HelperLane } from '@/lib/helperLink/connect'
import { claimUploadKey, hashUploadKey, newUploadKey, type ClaimDay } from '@/lib/storage/uploadKey'

// 로그인 없이 이 비트가 어느 병원 것인지 알아보고 첫 열쇠 받기 (specs/quiet-upload AC-18207.6, ADR-100). 열쇠 없는 도우미가 켠 조용한 쪽만 부른다.
// 요양기관번호는 공개된 번호라 그것만으로는 받지 못한다. 비트에만 있는 지난 날들의 내원 수 · 신환 수 · 매출 합계(하루 합계뿐, 환자 없음)를 보내
// 서버에 저장된 숫자와 맞을 때만 받는다. 원문은 이 함수의 메모리와 도우미에만 있고 서버에는 SHA-256만 간다

/** 한 번에 묻는 날 수(revenue.days의 한도)와 거슬러 묻는 수. 한동안 안 올린 병원도 옛 숫자로 알아본다 */
const DAYS = 31
const ROUNDS = 4

/** 받은 열쇠. null = 끝내 모르는 병원(다시 물어도 같다). 비트 · 서버에 못 닿거나 멈추면 던진다 */
export async function claimKey({ lane, today, signal }: { lane: Pick<HelperLane, 'call'>; today: string; signal: AbortSignal }): Promise<string | null> {
  const check = await lane.call('bit.check', {})
  if (!check.registered || !check.steps.every((step) => step.ok)) throw new Error('비트에 붙지 못함')
  const mark = await bitMarkFor(globalThis.crypto?.subtle, check.institutionCode)
  if (mark === null) return null

  const key = newUploadKey()
  const hash = await hashUploadKey(key)
  for (let round = 0; round < ROUNDS; round++) {
    signal.throwIfAborted()
    const to = addDays(today, -1 - round * DAYS)
    const { days } = await lane.call('revenue.days', { from: addDays(to, 1 - DAYS), to })
    signal.throwIfAborted()
    const rows = days.map(({ date, visits, newPatients, total }): ClaimDay => ({ day: date, visits, new_patients: newPatients, total }))
    if (!(await claimUploadKey(mark, hash, rows))) continue
    signal.throwIfAborted()
    if ((await lane.call('bit.check', { uploadKey: key })).uploadKey !== hash) throw new Error('도우미가 열쇠를 맡지 못함')
    return key
  }
  signal.throwIfAborted()
  return null
}
