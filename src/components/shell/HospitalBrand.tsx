'use client'

import { useEffect, useState, type ReactNode } from 'react'
import { LogoPlate } from '@/components/common/LogoPlate'
import { useDemo } from '@/components/demo/useDemo'
import { ds } from '@/components/ui/classes'
import { fitLogo } from '@/lib/forms/logoFit'
import { logoTone, type LogoTone } from '@/lib/forms/logoTone'
import { bitmapToPngUrl, readLogoBitmap } from '@/lib/forms/png'
import { loadLogo } from '@/lib/storage/clinicProfile'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { CLINIC_LOGO_CHANGED } from '@/types/clinicProfile'

// 앱 틀 위쪽 띠 왼쪽 — 설정 › 병원 정보에 올린 로고 (spec header-logo REQ-12601, 시안 docs/mockups/header-logo).
// 서버는 병원 이름만 넘기고(ADR-033) 로고는 브라우저가 RLS로 읽는다. 로고가 없거나 읽는 중 · 실패면 기본 그림(children — 31px 표시)과 이름이다(오류 글 없음).
// 서식 탭과 같은 방법(logo-fit)으로 여백을 잘라 32px 높이에 꽉 차게 보인다. 브라우저에 저장해 두지 않는다(한 PC에서 계정을 바꿔도 앞 병원 로고가 남지 않게)
// 시안 B(ui-mockb AC-17202.2, design.md §4): 흰 종이 판(밝은 울타리)은 없다. 어두운 로고는 어두운 작은 판(LogoPlate dark) 위에, 밝은 로고는 판 없이 띠 위에 바로 놓는다.
// 체험판 안(useDemo)이면 이름 끝의 ' · 체험판' 글자 대신 같은 낱말의 강조 꼬리표(ds.chip.accent)를 이름 뒤에 붙인다(design.md §7). 진짜 앱 이름은 그대로다

/** 너비가 높이의 이만큼이면 이름까지 든 긴 로고로 보고 로고만 보인다. 그보다 짧으면 옆에 이름 글자를 함께 보인다 */
const WIDE_RATIO = 2.5
/** 체험판 이름 끝(lib/demo/mode DEMO_HOSPITAL.name '… · 체험판')과 꼬리표 글 */
const TRIAL = '체험판'
const TRIAL_TAIL = /\s*·\s*체험판$/

type Logo = { url: string; wide: boolean; tone: LogoTone }

async function readLogo(): Promise<Logo | null> {
  const raw = await loadLogo(supabaseBrowser())
  const bitmap = raw === null ? null : await readLogoBitmap(raw)
  if (raw === null || bitmap === null) return null
  const fitted = fitLogo(bitmap)
  if (fitted === null) return null // 모두 흰색 · 투명이라 보이는 것이 없다 → 이름
  const cut = bitmapToPngUrl(fitted)
  const { width, height } = cut === null ? bitmap : fitted
  return { url: cut ?? raw, wide: width >= height * WIDE_RATIO, tone: logoTone(fitted) }
}

export function HospitalBrand({
  name: fullName,
  logo: wanted,
  children,
}: {
  name: string
  /** 거짓이면 로고를 읽지 않고 기본 그림과 이름만(다른 의원 보는 중) */
  logo: boolean
  /** 기본 그림(LogoMark 31px) */
  children: ReactNode
}) {
  const [logo, setLogo] = useState<Logo | null>(null)
  const inDemo = useDemo()
  const trial = inDemo && TRIAL_TAIL.test(fullName)
  const name = trial ? fullName.replace(TRIAL_TAIL, '') : fullName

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
        <LogoPlate tone={shown.tone} className={shown.wide ? 'min-w-0' : 'shrink-0'}>
          {/* eslint-disable-next-line @next/next/no-img-element -- data: 주소라 next/image가 줄일 것이 없다 */}
          <img src={shown.url} alt={shown.wide ? name : ''} className={`h-auto max-h-8 w-auto max-w-60 ${shown.wide ? 'min-w-0' : 'shrink-0'}`} />
        </LogoPlate>
      )}
      {/* 넘치면 말줄임. 좁은 PC 띠(768~1023px)에서도 80px 아래로는 줄지 않는다 */}
      {!shown?.wide && <span className="min-w-20 truncate text-subtitle font-semibold text-ink max-md:text-body">{name}</span>}
      {trial && <span className={ds.chip.accent}>{TRIAL}</span>}
    </>
  )
}
