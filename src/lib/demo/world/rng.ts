// 씨앗이 같으면 늘 같은 값이 나오는 난수. 지금 시각이나 Math의 난수는 쓰지 않는다(AC-14006.2)

/** 글자 → 32비트 씨앗(FNV-1a) */
export function seedOf(text: string): number {
  let hash = 0x811c9dc5
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193)
  return hash >>> 0
}

/** 씨앗 둘을 섞는다(사람 × 날) */
export function mix(a: number, b: number): number {
  let hash = Math.imul(a ^ (b + 0x9e3779b9), 0x85ebca6b)
  hash = Math.imul(hash ^ (hash >>> 13), 0xc2b2ae35)
  return (hash ^ (hash >>> 16)) >>> 0
}

export type Rng = {
  /** 0 이상 1 미만 */
  next(): number
  /** a 이상 b 이하 정수 */
  int(a: number, b: number): number
  chance(p: number): boolean
  pick<T>(list: readonly T[]): T
  /** 무게만큼 자주 고른다 */
  weigh<T>(list: readonly (readonly [T, number])[]): T
}

/** mulberry32 */
export function rngOf(seed: number): Rng {
  let state = seed >>> 0
  const next = () => {
    state = (state + 0x6d2b79f5) >>> 0
    let t = state
    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296
  }
  return {
    next,
    int: (a, b) => a + Math.floor(next() * (b - a + 1)),
    chance: (p) => next() < p,
    pick: (list) => list[Math.floor(next() * list.length)]!,
    weigh: (list) => {
      let left = next() * list.reduce((sum, [, weight]) => sum + weight, 0)
      for (const [item, weight] of list) if ((left -= weight) < 0) return item
      return list[list.length - 1]![0]
    },
  }
}
