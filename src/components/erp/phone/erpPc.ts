import { isFirstTime, readBitSettings } from '@/lib/erp/settings'
import { oneLine } from '@/lib/erp/text'
import { loadClinicProfile, loadSignup, loadSignupEmr } from '@/lib/storage/clinicProfile'
import { loadErpSettings } from '@/lib/storage/erpSettings'
import { supabaseBrowser } from '@/lib/supabase/browser'
import type { EmrKind } from '@/types/clinicProfile'
import type { BitErpSettings } from '@/types/erp'

// 폰이 숫자를 부를 때 PC 청구 탭이 읽는 것(specs/phone-erp design.md 6절): 병원 이름과 저장된 비트 코드 설정. 로그인한 사람의 RLS로 읽기만 한다.
// 부를 때마다 새로 읽는다: ERP 마감 탭에서 방금 바꾼 코드 설정이 바로 든다

/** settings null = 저장한 적이 없다(AC-19402.5) */
export type ErpPlace = { hospital: string; settings: BitErpSettings | null }

/** 쪽지의 병원 이름 길이와 같다(lib/erp/job.ts) */
const MAX_HOSPITAL = 60

export async function readErpPlace(): Promise<ErpPlace> {
  const client = supabaseBrowser()
  // 병원 이름은 ERP 마감 탭(useClinicProfile)과 같다: 병원 정보의 이름, 없으면 가입 이름
  const [saved, profile, signup] = await Promise.all([loadErpSettings(client), loadClinicProfile(client), loadSignup(client).catch(() => null)])
  const shown = profile === null || profile === 'failed' ? null : profile.displayName
  return { hospital: oneLine(shown ?? signup?.name ?? '', MAX_HOSPITAL), settings: isFirstTime(saved.bit) ? null : readBitSettings(saved.bit) }
}

/** 로그인한 병원이 쓰는 EMR. ERP 마감 탭(useClinicProfile)과 같다: 병원 정보의 것, 줄이 없으면 가입 때 고른 것. 못 읽으면 null */
export async function readClinicEmr(): Promise<EmrKind | null> {
  const client = supabaseBrowser()
  const [profile, signup] = await Promise.all([loadClinicProfile(client), loadSignupEmr(client)])
  return profile === 'failed' ? null : profile === null ? signup : profile.emr
}
