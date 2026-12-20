// 로고 판 규칙 (ui-mockb REQ-17202 AC-17202.2 · AC-17202.3, design.md §4): 위쪽 띠 · 설정 로고 미리 보기가 같은 규칙을 쓴다.
// fitLogo가 남긴 그림에서 투명도 0.5 넘는 점(지운 흰 바탕 · 반투명 가장자리는 뺀다)의 평균 밝기(0~1, 0.2126R + 0.7152G + 0.0722B)가
// 0.42 아래면 어두운 로고(dark) → 어두운 작은 판 위에, 아니면 밝은 로고(light) → 판 없이 어두운 띠 위에 바로 놓는다.
// 순수 함수. DOM · 네트워크 · 저장소 · console을 쓰지 않고 넣은 그림 배열을 바꾸지 않는다
import type { LogoBitmap } from './logoFit'

/** 세는 점: 투명도(0~1)가 이 값을 넘는 점 */
export const LOGO_SEEN_ALPHA = 0.5
/** 평균 밝기가 이 값 아래면 어두운 로고 */
export const LOGO_DARK_BELOW = 0.42

export type LogoTone = 'dark' | 'light'

const FULL = 255
// 밝기 무게(0.2126 · 0.7152 · 0.0722)를 만 배 한 정수 — 정수로 더해 흰 점이 꼭 1이 되게 한다
const WEIGHT_R = 2126
const WEIGHT_G = 7152
const WEIGHT_B = 722
const WEIGHT_SUM = WEIGHT_R + WEIGHT_G + WEIGHT_B

/** 보이는 점(투명도 0.5 넘음)의 평균 밝기 0~1. 보이는 점이 없으면 null */
export function logoLightness(px: LogoBitmap): number | null {
  const { data } = px
  let sum = 0
  let seen = 0
  for (let i = 0; i + 3 < data.length; i += 4) {
    if (data[i + 3]! / FULL <= LOGO_SEEN_ALPHA) continue
    sum += WEIGHT_R * data[i]! + WEIGHT_G * data[i + 1]! + WEIGHT_B * data[i + 2]!
    seen++
  }
  return seen === 0 ? null : sum / (seen * WEIGHT_SUM * FULL)
}

/** 어두운 로고(dark)인가 밝은 로고(light)인가. 보이는 점이 없으면 판 없이(light) */
export function logoTone(px: LogoBitmap): LogoTone {
  const lightness = logoLightness(px)
  return lightness !== null && lightness < LOGO_DARK_BELOW ? 'dark' : 'light'
}
