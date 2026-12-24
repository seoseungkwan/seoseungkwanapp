import 'server-only'
import { adminOnlyTabs, isDeskPath, isHiddenPath } from '@/components/shell/menu'
import type { ErrorCode } from '@/types/errors'
import { readAdminView } from './adminView.server'
import { decideRoute } from './gate'
import { HospitalReadError, NotSignedInError, readMe, type Me } from './hospital.server'
import { readTabAccessRows } from './tabAccess.server'

// 폰을 이어 주는 쪽(/phone-host)을 열기 전 계정 확인(specs/phone-always AC-19702.3 · AC-19702.4). 도우미가 여는 화면이라 다른 화면으로 보내지 않고 까닭만 돌려준다.
// 막는 것은 청구 탭과 같은 함수다: 병원 상태(gate) · 데스크 · 관리자만 보는 탭 · 관리자가 다른 의원을 보는 중. 읽기만 한다(ADR-004 인증 예외 안)

/**
 * login = 로그인이 없거나 풀림, unread = 서버에 닿지 못해 로그인을 모름(도우미에 로그인 얘기를 하지 않고 다시 열어 본다),
 * blocked = 로그인은 했지만 청구 탭을 쓸 수 없음(그 번호를 카드에 알린다), ok = 이어 주기를 돌려도 된다
 */
export type PhoneHostDoor = { k: 'login' } | { k: 'unread' } | { k: 'blocked'; code: ErrorCode } | { k: 'ok' }

const CLAIM = '/claim'
const CLOSED: PhoneHostDoor = { k: 'blocked', code: 'E-PAGE-FAILED' }

/** 서버에 닿지 못한 것은 로그인이 풀린 것이 아니다: 로그인하라고 하지 않는다 */
const isOffline = (error: NotSignedInError) => error.cause instanceof Error && error.cause.name === 'AuthRetryableFetchError'

export async function readPhoneHostDoor(): Promise<PhoneHostDoor> {
  let me: Me
  try {
    me = await readMe()
  } catch (error) {
    if (error instanceof NotSignedInError) return { k: isOffline(error) ? 'unread' : 'login' }
    return error instanceof HospitalReadError ? CLOSED : { k: 'unread' }
  }
  try {
    const hospital = me.hospital?.status ?? (me.desk ? 'desk' : 'none')
    if (decideRoute({ path: CLAIM, signedIn: true, hospital, isAdmin: me.isAdmin }) !== null) return { k: 'blocked', code: 'E-AUTO-OTHER-BIT' }
    if (hospital === 'desk' && !isDeskPath(CLAIM)) return { k: 'blocked', code: 'E-AUTO-OTHER-BIT' }
    if (me.isAdmin) return (await readAdminView()) === null ? { k: 'ok' } : { k: 'blocked', code: 'E-VIEW-READONLY' }
    return isHiddenPath(CLAIM, adminOnlyTabs(await readTabAccessRows())) ? CLOSED : { k: 'ok' }
  } catch {
    return CLOSED
  }
}
