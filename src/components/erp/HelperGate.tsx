'use client'

import type { ReactNode } from 'react'
import { useBridge, type UseBridge } from '@/components/claim/useBridge'
import type { HelperGate as Gate } from '@/types/erp'
import { helperGate } from './gate'

// 이 PC 도우미를 여는 자리(specs/erp-tab design.md 7절). 그려져 있는 동안만 이어지고, 이 탭은 이 부품 하나로만 잇는다(연결 하나 규칙).
// 비트 의원은 탭을 열 때, 의사랑 의원은 [ERP에 채우기]를 누를 때 그린다. 청구 확장이 있어도 늘 바로 잇기다(새 명령은 확장이 모른다)

export type HelperLink = {
  gate: Gate
  /** 인사(hello)가 오류로 끝난 번호(관문 error) */
  helloError: string | null
  call: UseBridge['call']
  /** [다시 확인] */
  retry(): void
}

/** allowPrompt = 크롬이 허용을 아직 묻지 않았으면 물어도 되나 */
export function HelperGate({ allowPrompt, children }: { allowPrompt: boolean; children(link: HelperLink): ReactNode }) {
  const { state, hello, helloError, call, retry } = useBridge({ route: 'direct', allowPrompt })
  return children({ gate: helperGate({ state, hello, helloError }), helloError, call, retry })
}
