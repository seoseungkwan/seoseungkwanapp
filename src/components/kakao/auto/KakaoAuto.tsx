'use client'

import { useEffect } from 'react'
import { enterBackground, waitBackground, wantBackground } from '@/components/claim/bitLane'
import { useReadOnly } from '@/components/shell/viewing'
import { todayInKorea } from '@/lib/analytics/dates'
import { helperReach } from '@/lib/helperLink/connect'
import { isPast } from '@/lib/kakao/when'
import { loadClinicProfile, loadSignup } from '@/lib/storage/clinicProfile'
import { claim, listKakaoDue, loadKakao, report, tickKakao } from '@/lib/storage/kakao'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { readViewKey } from '@/lib/supabase/viewKey'
import type { Clinic } from '../panes/settings/model'
import { openAskLane } from './askLane'
import { startKakaoAuto, type KakaoAutoDeps, type KakaoAutoLocks } from './autoLoop'

// 카톡알림 저절로 보내기(spec kakao-alimtalk REQ-11311 · REQ-11312 · AC-11326.2, design.md 3-4, TASK-15 · TASK-28). 앱 틀(AppShell)이 props 없이 늘 그린다.
// 아무것도 그리지 않는다(보내는 중 표시 · 알림 · 오류 모두 없음 — 결과는 보낸 기록에만 보인다). 원장 · 데스크가 같은 일을 한다.
// 차례 판단은 autoLoop, 도우미 통로는 askLane이고 여기서는 진짜 것에 잇기만 한다.
// 파일 이름: 시험 kakaoAuto.test.ts가 보는 것은 autoLoop.ts다 — 대소문자만 다른 kakaoAuto.ts를 두면 윈도우에서 이 파일과 같은 파일로 풀린다

/** 글에 넣을 병원 이름 · 전화(useClinicProfile과 같은 값: 표시 이름, 없으면 가입 이름). 못 읽거나 이름이 없으면 던진다 — 이름 없는 글을 보내지 않는다 */
async function clinicNow(): Promise<Clinic> {
  const client = supabaseBrowser()
  const [profile, signup] = await Promise.all([loadClinicProfile(client), loadSignup(client)])
  if (profile === 'failed') throw new Error('kakao auto: clinic')
  const name = profile?.displayName ?? signup?.name
  if (!name) throw new Error('kakao auto: clinic')
  return { name, tel: profile?.phone ?? null }
}

function browserDeps(): KakaoAutoDeps {
  return {
    // 앱 틀 뿌리라 ViewingProvider 밖이다 — 차례마다 보기 쿠키를 본다(RevisitAuto와 같음)
    viewing: () => readViewKey(document.cookie) !== null,
    canConnect: helperReach(),
    tick: tickKakao,
    hasDue: async () => {
      const now = new Date()
      return (await listKakaoDue(todayInKorea(now))).some(({ state, dueAt }) => state === 'wait' && isPast(dueAt, now))
    },
    hasTalk: async () => ((await loadKakao())?.templates ?? []).some(({ talk }) => talk !== null),
    clinic: clinicNow,
    claim: (pc) => claim(pc),
    report,
    open: openAskLane,
    lane: { enterBackground, waitBackground, wantBackground },
    locks: (navigator as Navigator & { locks?: KakaoAutoLocks }).locks ?? null,
    now: Date.now,
  }
}

export function KakaoAuto(): null {
  const readOnly = useReadOnly()
  useEffect(() => {
    if (readOnly) return
    return startKakaoAuto(browserDeps())
  }, [readOnly])
  return null
}
