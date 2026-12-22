'use client'

import { useEffect, useRef } from 'react'
import { runQuietPull } from './quietPull'

// 의사랑 조용한 쪽의 자리(spec uis-helper AC-18118.2). 아무것도 그리지 않고, 한 번 돌고 나면 스스로 창을 닫는다
export function UisQuiet(): null {
  const started = useRef(false)
  useEffect(() => {
    if (started.current) return
    started.current = true
    void runQuietPull().finally(() => window.close())
  }, [])
  return null
}
