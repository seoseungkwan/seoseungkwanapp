import { addDays, addMonths, monthOf, monthRange } from '@/lib/analytics/dates'
import type { DemoFile, DemoWorld } from '../../types'
import { seedOf } from '../../world/rng'

// 사무 묶음이 함께 쓰는 작은 도구. 처음 줄의 id는 글자에서 만든다 → 새로 고쳐도 같은 줄을 가리킨다

/** 글자 → 늘 같은 uuid */
export function idOf(key: string): string {
  const hex = [0, 1, 2, 3].map((i) => seedOf(`${i}:${key}`).toString(16).padStart(8, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-8${hex.slice(17, 20)}-${hex.slice(20)}`
}

/** 한국 날짜와 시각 → DB가 주는 모양의 시각 글자 */
export const at = (day: string, time = '09:00'): string => new Date(`${day}T${time}:00+09:00`).toISOString().replace('Z', '000+00:00')

/** 세계 하나에 한 번만 만든다(표 여럿과 파일이 같은 것을 쓴다) */
export function once<T>(make: (w: DemoWorld) => T): (w: DemoWorld) => T {
  const made = new WeakMap<DemoWorld, { value: T }>()
  return (w) => {
    let hit = made.get(w)
    if (!hit) made.set(w, (hit = { value: make(w) }))
    return hit.value
  }
}

/** 나눠 적은 묶음을 하나로. getter를 실행하지 않고 옮긴다(큰 표는 처음 읽을 때 만든다) */
export function join<T>(...parts: readonly Record<string, T>[]): Record<string, T> {
  const all: Record<string, T> = {}
  for (const part of parts) Object.defineProperties(all, Object.getOwnPropertyDescriptors(part))
  return all
}

/** 오늘이 든 달에서 앞으로 back달부터 오늘의 달까지 */
export const monthsBack = (w: DemoWorld, back: number): string[] => Array.from({ length: back + 1 }, (_, i) => addMonths(monthOf(w.today), i - back))

/** 그 달 그날부터 처음 문 여는 날(달을 넘으면 그 달의 마지막 문 연 날) */
export function openDay(w: DemoWorld, month: string, day: number): string {
  const { to } = monthRange(month)
  for (let ymd = `${month}-${String(day).padStart(2, '0')}`; ymd <= to; ymd = addDays(ymd, 1)) if (w.isOpen(ymd)) return ymd
  return lastOpen(w, to)
}

/** 그날이거나 그 앞의 문 연 날 */
export function lastOpen(w: DemoWorld, from: string): string {
  let ymd = from
  while (!w.isOpen(ymd)) ymd = addDays(ymd, -1)
  return ymd
}

/** 지어낸 거래처. 재고 입고와 주소록이 같은 이름을 쓴다 */
export const VENDORS = { drug: '가온팜유통', supply: '한빛가상메디칼', brace: '다솜보조기상사', office: '체험문구' } as const

/** 지어낸 파일 하나. 내용은 처음 열거나 크기를 물을 때 만든다 */
export type Paper = { path: string; name: string; type: string; body: () => Uint8Array }

export function paper(path: string, name: string, type: string, make: () => Uint8Array): Paper {
  let made: Uint8Array | null = null
  return { path, name, type, body: () => (made ??= make()) }
}

/** 파일 목록 → 묶음의 files 칸(내용은 getter 뒤에) */
export function filesOf(bucket: string, papers: readonly Paper[]): Record<string, DemoFile> {
  const all: Record<string, DemoFile> = {}
  for (const { path, name, type, body } of papers) {
    Object.defineProperty(all, `${bucket}/${path}`, { enumerable: true, get: (): DemoFile => ({ name, type, body: body() }) })
  }
  return all
}
