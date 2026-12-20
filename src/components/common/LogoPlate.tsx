'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { fitLogo } from '@/lib/forms/logoFit'
import { logoTone, type LogoTone } from '@/lib/forms/logoTone'
import { bitmapToPngUrl, readLogoBitmap } from '@/lib/forms/png'

// 로고 판 (ui-mockb REQ-17202 AC-17202.2 · AC-17202.3, design.md §4): 위쪽 띠 로고와 설정 › 병원 정보 로고 미리 보기가 같이 쓴다.
// 흰 종이 판(data-paper)은 없다. 어두운 로고(logoTone dark)는 어두운 작은 판(bg-raised · 1px line · 모서리 control · 안쪽 6px 4px) 위에,
// 밝은 로고는 판 없이(바탕 · 테두리 없음) 어두운 바탕 위에 바로 놓는다. 판 규칙은 lib/forms/logoTone 한 곳이다

/** 어두운 작은 판 모양 */
export const DARK_PLATE = 'rounded-control border border-line bg-raised px-1.5 py-1'

export function LogoPlate({ tone, className = '', children }: { tone: LogoTone; className?: string; children: ReactNode }) {
  return (
    <span data-logo-plate={tone} className={`inline-flex ${tone === 'dark' ? `${DARK_PLATE} ` : ''}${className}`.trim()}>
      {children}
    </span>
  )
}

/** 보일 로고: 다듬은 그림 주소와 판 규칙 */
export type LogoView = { url: string; tone: LogoTone }

/**
 * 로고 그림(PNG data: 주소)을 위쪽 띠와 같은 방법(fitLogo — 흰 바탕 지우기 · 여백 자르기)으로 다듬고 판 규칙을 정한다.
 * 읽는 동안 · 못 읽음 · 보이는 점 없음이면 원래 주소를 판 없이 보인다. 그림은 브라우저 안에서만 읽고 어디에도 두지 않는다
 */
export function useLogoView(raw: string | null): LogoView | null {
  const [read, setRead] = useState<(LogoView & { raw: string }) | null>(null)

  useEffect(() => {
    if (raw === null) return
    let alive = true
    readLogoBitmap(raw)
      .then((bitmap) => {
        if (!alive) return
        const fitted = bitmap === null ? null : fitLogo(bitmap)
        setRead(fitted === null ? { raw, url: raw, tone: 'light' } : { raw, url: bitmapToPngUrl(fitted) ?? raw, tone: logoTone(fitted) })
      })
      .catch(() => {})
    return () => {
      alive = false
    }
  }, [raw])

  if (raw === null) return null
  return read !== null && read.raw === raw ? { url: read.url, tone: read.tone } : { url: raw, tone: 'light' }
}
