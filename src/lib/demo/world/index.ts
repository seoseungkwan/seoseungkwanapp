import type { DemoWorld } from '../types'

// 지어낸 의원 24달(specs/demo design.md 6절). TASK-4가 안을 채운다 — 지금은 아무도 오지 않은 빈 의원이다
export function makeWorld(today: string): DemoWorld {
  return {
    today,
    from: today,
    doctors: [],
    staff: [],
    patients: [],
    patient: () => null,
    isOpen: () => false,
    visitsOn: () => [],
    apptsOn: () => [],
  }
}
