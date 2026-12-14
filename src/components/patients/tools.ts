import type { IconName } from '@/components/common/Icon'
import type { KakaoTab } from '@/components/kakao/KakaoScreen'

// 환자 탭 도구와 주소(AC-610.2·AC-610.5·AC-2802.1·AC-9001.1, 시안 TOOLS). 고른 도구는 주소 ?tool=로 남는다(새로 고쳐도 같은 도구). 주소에는 도구 이름만 들어간다.
// 예정 인원(spec plan-count AC-14907.1)은 F/U 명단 바로 뒤다.
// 예약 문자 명단·장기 미방문 명단(spec patients-bit-lists)은 F/U 명단·정기 주사 문자 명단 사이·뒤에 둔다. 시안의 예약 아이콘(달력 + 체크)은 Icon에 없어 달력을 쓴다.
// 구글 예약 명단(spec revisit-gcal)은 예약 문자 명단 뒤다. '리비짓 사용'이 켜진 의원만 도구 줄에 보인다(PatientsEntry가 고른다)
// 카톡알림(spec kakao-alimtalk AC-11301.1)은 맨 끝이다. 카톡알림이 숨겨진 원장에게는 도구 줄에 없다(PatientsEntry가 고른다). 안 탭은 주소 ?s=에 남는다
export type PatientsTool = 'followup' | 'plan' | 'reservations' | 'gcal' | 'recall' | 'lapsed' | 'messages' | 'kakao'

type ToolLabel = 'F/U 명단' | '예정 인원' | '예약 문자 명단' | '구글 예약 명단' | '정기 주사 문자 명단' | '장기 미방문 명단' | '문자 문구' | '카톡알림'

export const PATIENTS_TOOLS: readonly { id: PatientsTool; label: ToolLabel; icon: IconName }[] = [
  { id: 'followup', label: 'F/U 명단', icon: 'cal' },
  { id: 'plan', label: '예정 인원', icon: 'chart' },
  { id: 'reservations', label: '예약 문자 명단', icon: 'cal' },
  { id: 'gcal', label: '구글 예약 명단', icon: 'cal' },
  { id: 'recall', label: '정기 주사 문자 명단', icon: 'clock' },
  { id: 'lapsed', label: '장기 미방문 명단', icon: 'user' },
  { id: 'messages', label: '문자 문구', icon: 'doc' },
  { id: 'kakao', label: '카톡알림', icon: 'talk' },
]

/** 주소의 ?tool= 값. 없거나 모르면(여러 값 포함) F/U 명단 */
export function toolFrom(param: string | string[] | undefined): PatientsTool {
  return PATIENTS_TOOLS.find((tool) => tool.id === param)?.id ?? 'followup'
}

export const toolHref = (tool: PatientsTool) => `/patients?tool=${tool}`

const KAKAO_TABS: readonly KakaoTab[] = ['wait', 'log', 'tmpl', 'set']
/** 카톡알림 안에서 열 곳: 안 탭과, 보낸 기록을 오늘로 여는지([오늘 목록 보기]) */
export type KakaoAt = { tab: KakaoTab; logToday: boolean }

/** 카톡알림 주소의 ?s=(안 탭) · ?p=today. 환자 탭(/patients?tool=kakao)과 옛 주소(/kakao)가 함께 쓴다. 없거나 틀리면(여러 값 포함) 보낼 카톡 */
export const kakaoFrom = ({ s, p }: { s?: string | string[]; p?: string | string[] }): KakaoAt => ({
  tab: KAKAO_TABS.find((tab) => tab === s) ?? 'wait',
  logToday: p === 'today',
})

/** 환자 탭 안의 카톡알림 안 탭 주소 */
export const kakaoToolHref = (tab: KakaoTab) => `${toolHref('kakao')}&s=${tab}`
