import { addMonths, compareYmd, monthOf, monthRange } from '@/lib/analytics/dates'
import { bitMarkFor } from '@/lib/autoUpload/bitMark'
import { readStatsMarks } from '@/lib/storage/autoUpload'
import { saveDashDays } from '@/lib/storage/dashDays'
import { readDeskStatsMarks } from '@/lib/storage/deskUpload'
import type { DaySales } from '@/lib/revenue/daySales'
import type { KeyClient } from '@/lib/storage/keyClient'
import type { DayPayload } from '@/types/payload'

// 대시보드가 비트에서 읽은 날 줄을 서버에 저장 (spec dash-save REQ-13702, design.md 4절). 관리자 화면과 다른 PC의 대시보드에서도 오늘 숫자가 보이게 한다.
// 통계 날 줄이 없는 날과 끝나지 않은 줄(partial)인 날만 대시보드 전용 자리(dash_days)로 보낸다. 통계 표와 저절로 올리기의 상태는 건드리지 않는다.
// 어디서 실패해도 조용히 끝낸다(화면은 이 저장을 기다리지 않고, 다음에 대시보드를 열 때 다시 채운다).
// 답 = 다 됐나(저장할 것이 없으면 참). 화면은 보지 않고 조용한 쪽만 본다(spec quiet-upload AC-18205.8)

export async function saveBitDays({
  today,
  days,
  institutionCode,
  client,
  sales,
}: {
  today: string
  days: readonly DayPayload[]
  /** bit.check가 준 요양기관번호. 주지 않는 비트면 null */
  institutionCode: string | null
  /** 조용한 쪽(spec quiet-upload AC-18205.4)의 열쇠 클라이언트. 주면 표시 읽기 · 저장이 모두 이것으로만 간다. 안 주면 로그인 세션 */
  client?: KeyClient
  /** 오늘 매출 합계(spec dash-money AC-18702.3). 오늘 줄에만 실린다 */
  sales?: DaySales
}): Promise<boolean> {
  try {
    const { from } = monthRange(addMonths(monthOf(today), -1))
    // 화면이 처음 읽은 저장 숫자는 몇 분 앞 것일 수 있어 저장 직전에 표시를 새로 읽는다
    const marks = client ? await readDeskStatsMarks(from, today, client) : await readStatsMarks(from, today)
    const finished = new Set(marks.days.filter((mark) => !mark.partial).map((mark) => mark.day))
    const fresh = days.filter(({ day }) => compareYmd(day, from) >= 0 && compareYmd(day, today) <= 0 && !finished.has(day))
    return fresh.length === 0 || (await saveDashDays(await bitMarkFor(globalThis.crypto?.subtle, institutionCode), fresh, client, sales && { day: today, value: sales }))
  } catch {
    // 조용히 둔다: 저장하지 못해도 화면 숫자는 그대로다(AC-13702.4)
    return false
  }
}
