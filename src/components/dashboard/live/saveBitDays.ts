import { addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { bitMarkFor } from '@/lib/autoUpload/bitMark'
import { isMyBit, readStatsMarks } from '@/lib/storage/autoUpload'
import { saveStats } from '@/lib/storage/stats'
import type { DayPayload } from '@/types/payload'

// 대시보드가 비트에서 읽은 날 줄을 서버에 저장 (spec dash-save REQ-13702, design.md 3절). 관리자 화면과 다른 PC에서도 오늘 숫자가 보이게 한다.
// 보내는 것은 비트 표시(해시) · 날짜 둘 · saveStats가 검사한 날 줄(집계 숫자)뿐이다.
// 서버에 줄이 없는 날과 끝나지 않은 줄(partial)인 날만 보낸다 — 끝난 줄에는 이 읽기가 세지 않는 칸(수납 합계 · 1회 신환)이 있어 건드리지 않는다.
// 달 줄과 덮은 기간은 보내지 않는다 — 덮은 기간을 넣으면 저절로 올리기가 그 날들을 다 된 것으로 보고 건너뛴다.
// 어디서 실패해도 조용히 끝낸다(화면은 이 저장을 기다리지 않고, 다음에 대시보드를 열 때 다시 채운다)

export async function saveBitDays({
  today,
  days,
  institutionCode,
}: {
  today: string
  days: readonly DayPayload[]
  /** bit.check가 준 요양기관번호. 주지 않는 비트면 null */
  institutionCode: string | null
}): Promise<void> {
  try {
    if (!(await isMyBit(await bitMarkFor(globalThis.crypto?.subtle, institutionCode)))) return
    const { from } = monthRange(addMonths(monthOf(today), -1))
    // 화면이 처음 읽은 저장 숫자는 몇 분 앞 것일 수 있어 저장 직전에 표시를 새로 읽는다
    const marks = await readStatsMarks(from, today)
    const finished = new Set(marks.days.filter((mark) => !mark.partial).map((mark) => mark.day))
    const fresh = days.filter(({ day }) => compareYmd(day, from) >= 0 && compareYmd(day, today) <= 0 && !finished.has(day))
    if (fresh.length > 0) await saveStats({ months: [], days: fresh, covered: null, source: 'bit' })
  } catch {
    // 조용히 둔다: 저장하지 못해도 화면 숫자는 그대로다(AC-13702.4)
  }
}
