'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { fitLogo } from '@/lib/forms/logoFit'
import { bitmapToPngUrl, readLogoBitmap } from '@/lib/forms/png'
import { loadLogo } from '@/lib/storage/clinicProfile'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { CLINIC_LOGO_CHANGED } from '@/types/clinicProfile'

// 앱 틀 위쪽 띠 왼쪽 — 설정 › 병원 정보에 올린 로고 (spec header-logo REQ-12601, 시안 docs/mockups/header-logo).
// 서버는 병원 이름만 넘기고(ADR-033) 로고는 브라우저가 RLS로 읽는다. 로고가 없거나 읽는 중 · 실패면 기본 그림(children)과 이름이다(오류 글 없음).
// 서식 탭과 같은 방법(logo-fit)으로 여백을 잘라 32px 높이에 꽉 차게 보인다. 브라우저에 저장해 두지 않는다(한 PC에서 계정을 바꿔도 앞 병원 로고가 남지 않게)

/** 너비가 높이의 이만큼이면 이름까지 든 긴 로고로 보고 로고만 보인다. 그보다 짧으면 옆에 이름 글자를 함께 보인다 */
const WIDE_RATIO = 2.5

type Logo = { url: string; wide: boolean }

async function readLogo(): Promise<Logo | null> {
  const raw = await loadLogo(supabaseBrowser())
  const bitmap = raw === null ? null : await readLogoBitmap(raw)
  if (raw === null || bitmap === null) return null
  const fitted = fitLogo(bitmap)
  if (fitted === null) return null // 모두 흰색 · 투명이라 보이는 것이 없다 → 이름
  const cut = bitmapToPngUrl(fitted)
  const { width, height } = cut === null ? bitmap : fitted
  return { url: cut ?? raw, wide: width >= height * WIDE_RATIO }
}

export function HospitalBrand({
  name,
  logo: wanted,
  children,
}: {
  name: string
  /** 거짓이면 로고를 읽지 않고 기본 그림과 이름만(다른 의원 보는 중) */
  logo: boolean
  /** 기본 그림(LogoMark) */
  children: ReactNode
}) {
  const [logo, setLogo] = useState<Logo | null>(null)

  useEffect(() => {
    if (!wanted) return
    let turn = 0
    const read = () => {
      const mine = ++turn
      readLogo()
        .catch(() => null)
        .then((next) => {
          if (mine === turn) setLogo(next)
        })
    }
    read()
    window.addEventListener(CLINIC_LOGO_CHANGED, read)
    return () => {
      turn = -1
      window.removeEventListener(CLINIC_LOGO_CHANGED, read)
    }
  }, [wanted])

  const shown = wanted ? logo : null
  return (
    <>
      {shown === null ? (
        children
      ) : (
        // 빛결 나이트(ui-glow AC-17107.6, design.md §2 · §7): 어두운 띠에서도 짙은 로고가 보이게 밝은 울타리 판(data-paper — 흰 바탕 · 짙은 글자) 안에 둔다
        <span data-paper="" className={`inline-flex rounded-control px-1.5 py-1 ${shown.wide ? 'min-w-0' : 'shrink-0'}`}>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: 주소라 next/image가 줄일 것이 없다 */}
          <img src={shown.url} alt={shown.wide ? name : ''} className={`h-auto max-h-8 w-auto max-w-60 ${shown.wide ? 'min-w-0' : 'shrink-0'}`} />
        </span>
      )}
      {/* 넘치면 말줄임. 좁은 PC 띠(768~1023px)에서도 80px 아래로는 줄지 않는다 */}
      {!shown?.wide && <span className="min-w-20 truncate text-subtitle font-semibold text-ink max-md:text-body">{name}</span>}
    </>
  )
}
