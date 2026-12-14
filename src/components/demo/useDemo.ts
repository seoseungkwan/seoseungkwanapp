'use client'

import { createContext, useContext } from 'react'

// 체험판 안인가(specs/demo). DemoGate가 통로를 바꿔 끼운 뒤 참을 준다. 진짜 화면에는 감싸는 것이 없어 늘 거짓이다
export const DemoContext = createContext(false)

export function useDemo(): boolean {
  return useContext(DemoContext)
}
