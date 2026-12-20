import { describe, expect, it } from 'vitest'
import type { LogoBitmap } from './logoFit'
import { LOGO_DARK_BELOW, LOGO_SEEN_ALPHA, logoLightness, logoTone } from './logoTone'

// 로고 판 규칙 (ui-mockb REQ-17202 AC-17202.2 · AC-17202.3, design.md §4): fitLogo가 남긴 그림에서 투명도 0.5 넘는 점의 평균 밝기
// (0~1, 0.2126R + 0.7152G + 0.0722B)가 0.42 아래면 dark(어두운 작은 판), 아니면 light(판 없이). 그림은 지어낸 점 배열이다

/** 점 하나하나 [R, G, B, A]로 지은 가로 한 줄 그림 */
function strip(points: readonly (readonly [number, number, number, number])[]): LogoBitmap {
  const data = new Uint8ClampedArray(points.length * 4)
  points.forEach((point, at) => data.set(point, at * 4))
  return { data, width: points.length, height: 1 }
}
const solid = (rgb: readonly [number, number, number], count = 4, alpha = 255) => strip(Array.from({ length: count }, () => [...rgb, alpha] as const))

describe('AC-17202.2 로고 밝기 · 판 규칙', () => {
  it('AC-17202.2: 기준 값은 design.md §4 그대로 — 투명도 0.5 · 밝기 0.42', () => {
    expect(LOGO_SEEN_ALPHA).toBe(0.5)
    expect(LOGO_DARK_BELOW).toBe(0.42)
  })

  it('AC-17202.2: 검은 로고는 밝기 0이고 dark, 흰 로고는 밝기 1이고 light', () => {
    expect(logoLightness(solid([0, 0, 0]))).toBe(0)
    expect(logoTone(solid([0, 0, 0]))).toBe('dark')
    expect(logoLightness(solid([255, 255, 255]))).toBe(1)
    expect(logoTone(solid([255, 255, 255]))).toBe('light')
  })

  it('AC-17202.2: 밝기는 0.2126R + 0.7152G + 0.0722B(0~1)의 평균이다 — 초록이 빨강 · 파랑보다 무겁다', () => {
    expect(logoLightness(solid([255, 0, 0]))).toBeCloseTo(0.2126, 6)
    expect(logoLightness(solid([0, 255, 0]))).toBeCloseTo(0.7152, 6)
    expect(logoLightness(solid([0, 0, 255]))).toBeCloseTo(0.0722, 6)
    // 검은 점 둘 · 흰 점 둘 → 평균 0.5
    expect(logoLightness(strip([[0, 0, 0, 255], [0, 0, 0, 255], [255, 255, 255, 255], [255, 255, 255, 255]]))).toBeCloseTo(0.5, 6)
  })

  it('AC-17202.2: 0.42 아래면 dark, 0.42 이상이면 light다(빨강 로고는 dark, 초록 로고는 light)', () => {
    expect(logoTone(solid([255, 0, 0]))).toBe('dark')
    expect(logoTone(solid([0, 255, 0]))).toBe('light')
    // 회색 107(0.4196…) → dark, 108(0.4235…) → light
    expect(logoTone(solid([107, 107, 107]))).toBe('dark')
    expect(logoTone(solid([108, 108, 108]))).toBe('light')
  })

  it('AC-17202.2: 투명도 0.5 이하인 점(지운 흰 바탕 · 반투명 가장자리)은 세지 않는다', () => {
    // 검은 글자 점 하나 + 반투명 흰 점 셋(128 이하) → 검은 점만 센다
    const faded = strip([[0, 0, 0, 255], [255, 255, 255, 127], [255, 255, 255, 64], [255, 255, 255, 0]])
    expect(logoLightness(faded)).toBe(0)
    expect(logoTone(faded)).toBe('dark')
    // 0.5를 넘는 점(128)은 센다
    expect(logoLightness(strip([[0, 0, 0, 255], [255, 255, 255, 128]]))).toBeCloseTo(0.5, 6)
  })

  it('AC-17202.2: 보이는 점이 없으면 밝기는 null이고 판 없이(light)', () => {
    expect(logoLightness(solid([0, 0, 0], 3, 0))).toBeNull()
    expect(logoTone(solid([0, 0, 0], 3, 0))).toBe('light')
    expect(logoLightness({ data: new Uint8ClampedArray(0), width: 0, height: 0 })).toBeNull()
  })

  it('AC-17202.2: 넣은 그림 배열은 바꾸지 않는다(순수 함수)', () => {
    const px = strip([[10, 20, 30, 255], [200, 100, 50, 255]])
    const before = Array.from(px.data)
    logoTone(px)
    expect(Array.from(px.data)).toEqual(before)
  })
})
