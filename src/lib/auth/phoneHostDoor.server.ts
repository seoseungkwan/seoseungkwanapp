import 'server-only'
import { adminOnlyTabs, isDeskPath, isHiddenPath } from '@/components/shell/menu'
import type { ErrorCode } from '@/types/errors'
import { readAdminView } from './adminView.server'
import { decideRoute } from './gate'
import { HospitalReadError, NotSignedInError, readMe, type Me } from './hospital.server'
import { readTabAccessRows } from './tabAccess.server'

// 폰을 이어 주는 쪽(/phone-host)을 열기 전 계정 확인(specs/phone-always AC-19702.3 · AC-19702.4). 도우미가 여는 화면이라 다른 화면으로 보내지 않고 까닭만 돌려준다.
// 막는 것은 청구 탭과 같은 함수다: 병원 상태(gate) · 데스크 · 관리자만 보는 탭 · 관리자가 다른 의원을 보는 중. 읽기만 한다(ADR-004 인증 예외 안).
// 의사랑 병원의 같은 쪽(/uis-phone, specs/phone-erp-uis AC-20002.3)은 청구 대신 ERP 마감 탭으로 보고, 도우미 짝을 맞출 병원 번호를 함께 준다

/**
 * login = 로그인이 없거나 풀림, unread = 서버에 닿지 못해 로그인을 모름(도우미에 로그인 얘기를 하지 않고 다시 열어 본다),
 * blocked = 로그인은 했지만 그 탭을 쓸 수 없음(그 번호를 카드에 알린다), ok = 이어 주기를 돌려도 된다(hospitalId는 의사랑용만)
 */
export type PhoneHostDoor = { k: 'login' } | { k: 'unread' } | { k: 'blocked'; code: ErrorCode } | { k: 'ok'; hospitalId?: string }

/** 이어 주는 쪽이 하는 일의 탭 → 그 탭을 쓸 병원이 아닐 때의 번호 */
const OTHER = { '/claim': 'E-AUTO-OTHER-BIT', '/erp': 'E-UIS-OTHER-CLINIC' } as const satisfies Record<string, ErrorCode>
const CLOSED: PhoneHostDoor = { k: 'blocked', code: 'E-PAGE-FAILED' }

/** 서버에 닿지 못한 것은 로그인이 풀린 것이 아니다: 로그인하라고 하지 않는다 */
const isOffline = (error: NotSignedInError) => error.cause instanceof Error && error.cause.name === 'AuthRetryableFetchError'

export async function readPhoneHostDoor(tab: keyof typeof OTHER = '/claim'): Promise<PhoneHostDoor> {
  let me: Me
  try {
    me = await readMe()
  } catch (error) {
    if (error instanceof NotSignedInError) return { k: isOffline(error) ? 'unread' : 'login' }
    return error instanceof HospitalReadError ? CLOSED : { k: 'unread' }
  }
  try {
    const hospital = me.hospital?.status ?? (me.desk ? 'desk' : 'none')
    if (decideRoute({ path: tab, signedIn: true, hospital, isAdmin: me.isAdmin }) !== null) return { k: 'blocked', code: OTHER[tab] }
    if (hospital === 'desk' && !isDeskPath(tab)) return { k: 'blocked', code: OTHER[tab] }
    // 비트용은 병원 확인을 등록한 비트로 하지만(hostCheck.ts), 의사랑용은 이 병원 번호로 한다: 병원이 없는 관리자는 여기서 막는다
    const hospitalId = tab === '/erp' ? me.hospital?.id : undefined
    if (tab === '/erp' && hospitalId === undefined) return { k: 'blocked', code: OTHER[tab] }
    const ok: PhoneHostDoor = { k: 'ok', ...(hospitalId === undefined ? {} : { hospitalId }) }
    if (me.isAdmin) return (await readAdminView()) === null ? ok : { k: 'blocked', code: 'E-VIEW-READONLY' }
    return isHiddenPath(tab, adminOnlyTabs(await readTabAccessRows())) ? CLOSED : ok
  } catch {
    return CLOSED
  }
}
