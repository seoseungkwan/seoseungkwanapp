import { useEffect, useState } from 'react'
import { useViewing } from '@/components/shell/viewing'
import { readViewedHospital } from '@/lib/auth/adminView'
import type { DaySales } from '@/lib/revenue/daySales'
import { listDaySales } from '@/lib/storage/daySales'

// 대시보드 '오늘 매출' 카드의 저장된 매출 읽기 (spec dash-money AC-18703.2, design.md 4절).
// 다른 숫자는 이 읽기를 기다리지 않는다. 다시 읽는 동안과 다시 읽기가 실패한 뒤에는 앞 숫자를 그대로 둔다.
// 관리자가 다른 의원을 보는 중이면 읽은 뒤 보는 의원을 다시 묻는다: 보기가 끝났으면 DB가 내 의원 줄을 주기 때문이다(AC-18703.4, useViewRefresh와 같은 까닭)

type SavedSales = ReadonlyMap<string, DaySales>
const WAIT_MS = 10_000

/**
 * undefined = 읽는 중(또는 꺼짐), null = 읽지 못함, 표 = 날 → 매출.
 * again: 저장 숫자(BitDashboard의 initial). 새 값이 오면 다시 읽는다(새로고침 · 보는 중 5분마다 · 의사랑 불러오기 뒤)
 * missed: 비트에서 매출을 못 읽은 횟수. 늘면 다시 읽는다(AC-18702.2)
 */
export function useDaySales(on: boolean, from: string, to: string, again: unknown, missed = 0): SavedSales | null | undefined {
  const hospitalId = useViewing()?.hospitalId ?? null
  const span = `${from}~${to}`
  const [read, setRead] = useState<{ span: string; sales: SavedSales | null } | null>(null)
  useEffect(() => {
    if (!on) return
    let gone = false
    const finish = (sales: SavedSales | null) => {
      if (gone) return
      gone = true
      clearTimeout(timer)
      setRead((last) => (sales === null && last?.span === span ? last : { span, sales }))
    }
    const timer = setTimeout(() => finish(null), WAIT_MS)
    listDaySales({ from, to })
      .then(async (sales) => (hospitalId === null || (await readViewedHospital()) === hospitalId ? sales : null))
      .then(finish, () => finish(null))
    return () => {
      gone = true
      clearTimeout(timer)
    }
  }, [on, from, to, span, again, missed, hospitalId])
  return read?.span === span ? read.sales : undefined
}
