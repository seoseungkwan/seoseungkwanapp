// 찾기 값(bge-m3 1,024칸)을 한 칸 1바이트로 줄여 base64 글로 싼다 (spec mediai design.md 2 · 5절)

export function packVec(v: readonly number[]): string {
  const top = v.reduce((max, n) => Math.max(max, Math.abs(n)), 0)
  const bytes = Int8Array.from(v, (n) => (top > 0 ? Math.round((n / top) * 127) : 0))
  return btoa(String.fromCharCode(...new Uint8Array(bytes.buffer)))
}

/** 깨진 글이면 빈 값(가까움 0)이다 */
export function unpackVec(s: string): Int8Array {
  try {
    return Int8Array.from(atob(s), (c) => c.charCodeAt(0))
  } catch {
    return new Int8Array(0)
  }
}

/** 가까움 -1~1. 길이가 다르거나 빈 값이면 0 */
export function near(a: Int8Array, b: Int8Array): number {
  if (a.length !== b.length) return 0
  let dot = 0
  let aa = 0
  let bb = 0
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i]
    aa += a[i] * a[i]
    bb += b[i] * b[i]
  }
  return aa && bb ? dot / Math.sqrt(aa * bb) : 0
}
