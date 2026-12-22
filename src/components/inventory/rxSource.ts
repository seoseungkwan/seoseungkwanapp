'use client'

import { createContext, useContext } from 'react'
import type { BitSpan, BitUse } from '@/lib/inventory/bitUse'
import { listBitCodeMonths } from '@/lib/storage/inventory'
import { loadBitDays, loadBitUse } from '@/lib/storage/inventoryBit'
import type { InvBitMonth } from '@/types/inventory'

// 재고가 '처방으로 나간 양'을 읽는 곳. 비트 병원은 서버에 올라온 총투여량(spec inv-bit-out),
// 의사랑 병원은 이 PC에 불러 둔 자료다(spec uis-helper AC-18115.5, useUisRxSource.ts). 주는 곳(InventoryScreen)이 없으면 비트다

export type RxSource = {
  emr: 'bit' | 'uis'
  /** 물품에 잇는 코드를 부르는 말 */
  codeWord: '비트 코드' | '의사랑 코드'
  /** 표 머리 */
  head: '비트 처방' | '처방으로 나간 양'
  /** 지금 이 PC에서 못 보는 까닭. 있으면 읽지 않는다 */
  off: string | null
  /** 처방량을 아는 날 */
  days(span: BitSpan): Promise<string[] | 'failed'>
  /** codes = 물품에 이은 코드. 비트는 서버가 이미 알아 쓰지 않는다 */
  use(span: BitSpan, codes: readonly string[]): Promise<BitUse | 'failed'>
  /** 코드 고르기 목록 */
  codeMonths(): Promise<InvBitMonth[] | 'failed'>
}

export const BIT_SOURCE: RxSource = {
  emr: 'bit',
  codeWord: '비트 코드',
  head: '비트 처방',
  off: null,
  days: (span) => loadBitDays(span),
  use: (span) => loadBitUse(span),
  codeMonths: () => listBitCodeMonths(),
}

export const RxSourceContext = createContext<RxSource>(BIT_SOURCE)
export const useRxSource = (): RxSource => useContext(RxSourceContext)
