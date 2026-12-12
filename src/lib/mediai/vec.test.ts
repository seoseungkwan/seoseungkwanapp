import { describe, expect, it } from 'vitest'
import { near, packVec, unpackVec } from './vec'

// 찾기 값 줄이기: bge-m3 1,024칸 → 한 칸 1바이트 → base64 (spec mediai design.md 2 · 5절, DB 칸은 2,000자까지)

const wave = (shift: number) => Array.from({ length: 1024 }, (_, i) => Math.sin(i * 0.37 + shift) * 0.03)

describe('AC-13003.1 찾기 값 싸기와 가까움', () => {
  it('AC-13003.1: 1,024칸을 2,000자 안 글로 싸고 다시 풀면 거의 같은 방향이다', () => {
    const packed = packVec(wave(0))
    expect(packed.length).toBeLessThanOrEqual(2000)
    expect(packed).toMatch(/^[A-Za-z0-9+/]+=*$/)
    const back = unpackVec(packed)
    expect(back).toHaveLength(1024)
    const exact = wave(0)
    const dot = exact.reduce((sum, v, i) => sum + v * back[i], 0)
    const size = Math.sqrt(exact.reduce((s, v) => s + v * v, 0)) * Math.sqrt(back.reduce((s, v) => s + v * v, 0))
    expect(dot / size).toBeGreaterThan(0.999)
  })

  it('AC-13003.1: 같으면 1, 멀수록 작고 반대면 -1이다', () => {
    const a = unpackVec(packVec(wave(0)))
    const b = unpackVec(packVec(wave(0.3)))
    const c = unpackVec(packVec(wave(1.4)))
    const opposite = unpackVec(packVec(wave(0).map((v) => -v)))
    expect(near(a, a)).toBeCloseTo(1, 5)
    expect(near(a, b)).toBeGreaterThan(near(a, c))
    expect(near(a, opposite)).toBeCloseTo(-1, 2)
  })

  it('AC-13003.1: 빈 값·길이가 다른 값·깨진 글은 0으로 본다(던지지 않음)', () => {
    const a = unpackVec(packVec([0.1, 0.2]))
    expect(near(a, unpackVec(packVec([0.1, 0.2, 0.3])))).toBe(0)
    expect(near(a, unpackVec(packVec([0, 0])))).toBe(0)
    expect(unpackVec('한글은 base64가 아니다')).toHaveLength(0)
  })
})
