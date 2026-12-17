'use client'

import { useEffect, useState } from 'react'
import { loadDxNames, type DxNames } from '@/lib/precheck/sam/dxNames'

/** 상병 코드 → 이름 표. 아직 못 불렀으면 null이고 화면은 코드만 쓴다 */
export function useDxNames(): DxNames | null {
  const [names, setNames] = useState<DxNames | null>(null)
  useEffect(() => {
    let alive = true
    loadDxNames().then(
      (next) => {
        if (alive) setNames(next)
      },
      () => {},
    )
    return () => {
      alive = false
    }
  }, [])
  return names
}
