'use client'

import { useEffect } from 'react'
import { watchBack, watcherClass } from './backWatch'

/** 폰의 뒤로 가기가 열린 창부터 닫게 한다(specs/phone-app REQ-19304). 앱 틀에 한 번 두고 아무것도 그리지 않는다 */
export function BackCloses() {
  useEffect(() => {
    const Made = watcherClass()
    return Made === null ? undefined : watchBack(Made)
  }, [])
  return null
}
