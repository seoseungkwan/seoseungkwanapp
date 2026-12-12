import { addDays } from '@/lib/analytics/dates'
import { isErrorCode } from '@/lib/errors'
import { talkVars } from '@/lib/kakao/talk'
import { fillForHelper, templateValues, type KakaoValues } from '@/lib/kakao/template'
import type { KakaoClaim } from '@/lib/storage/kakao'
import type { ErrorCode } from '@/types/errors'
import type { KakaoAsk, KakaoSettings } from '@/types/kakao'
import type { KakaoHelper } from '../../useKakaoHelper'

// 문구 · 설정 판이 같이 쓰는 셈(spec kakao-alimtalk REQ-11305 · REQ-11307 · REQ-11308, TASK-12). 순수 함수만.
// sendAsk는 앱 틀 부품 KakaoAuto도 쓴다 — 도우미에 시킬 글을 만드는 길은 여기 하나다

export type Clinic = { name: string; tel: string | null }

/** 시안 예시 값: 내일 10:00에 오실 김하늘님 · 도수. 예정일 문구(inj · late · fu)는 시각이 없고, 지난 예정일은 열흘 전이다. 미리 보기와 시험 문자가 같은 값이다 */
const SAMPLE_NAME = '김하늘'
const NO_CLOCK: readonly string[] = ['inj', 'late', 'fu']
export function sampleValues(template: string, clinic: Clinic, today: string): KakaoValues {
  const start = NO_CLOCK.includes(template) ? null : 600
  return templateValues({ name: SAMPLE_NAME, hospital: clinic.name, tel: clinic.tel, day: addDays(today, template === 'late' ? -10 : 1), start, kinds: '도수' })
}

/**
 * 차지한 줄 → 도우미에 시킬 것(AC-11312.4 · AC-11326.2). 통과한 솔라피 문구가 이어졌으면 카톡(talk: 문구 번호 + 빈칸 값), 아니면 문자(send: 채운 글)다.
 * 환자 이름 자리는 {환자명}으로 남긴다 — 이름은 도우미가 채우고 가운데를 가린다. 이름이 없는 줄(환자 탭에서 만든 줄)은 차트번호를 주면 도우미가 비트에서 찾는다.
 * 받는 번호 칸은 없다(늘 그 PC에 저장된 시험 번호)
 */
export function sendAsk({ msg, body, solapiId, talk }: KakaoClaim, clinic: Clinic): Extract<KakaoAsk, { do: 'send' | 'talk' }> {
  const test = msg.stage === 'test'
  const values = test
    ? sampleValues(msg.template, clinic, msg.day)
    : templateValues({ name: null, hospital: clinic.name, tel: clinic.tel, day: msg.day, start: msg.start, kinds: msg.kinds })
  const name = test ? SAMPLE_NAME : msg.name?.trim()
  const who = name ? { name } : msg.chart !== null ? { chart: msg.chart } : {}
  if (talk && solapiId) return { do: 'talk', id: msg.id, channel: talk.channelId, template: solapiId, vars: talkVars({ talk }, values), ...who }
  return { do: 'send', id: msg.id, text: fillForHelper(body, values), ...who }
}

/** 이 PC가 보내는 PC인가(도우미가 이어졌고 그 꼬리표가 서버에 적힌 것과 같음) */
export function isSender(settings: Pick<KakaoSettings, 'pcTag'>, { bit, link }: Pick<KakaoHelper, 'bit' | 'link'>): boolean {
  return bit && settings.pcTag !== null && link !== null && link.linked && link.pcTag === settings.pcTag
}

/** 도우미 · 통로가 준 번호 → 오류 카드 번호. 모르는 번호는 E-KAKAO-FAILED */
export const cardCode = (code: string | null): ErrorCode => (code !== null && isErrorCode(code) ? code : 'E-KAKAO-FAILED')

/** '7:00' · '1930' → 'HH:MM'. 06:00~22:00 밖이거나 시각이 아니면 null(DB와 같은 한도) */
export function sendTimeOf(text: string): string | null {
  const found = /^(\d{1,2}):?([0-5]\d)$/.exec(text.trim())
  if (found === null) return null
  const at = `${found[1]!.padStart(2, '0')}:${found[2]}`
  return at >= '06:00' && at <= '22:00' ? at : null
}

/** 하루 한도 1~1,000. 아니면 null */
export function dayLimitOf(text: string): number | null {
  const digits = text.trim().replace(/,/g, '')
  const limit = /^\d{1,4}$/.test(digits) ? Number(digits) : 0
  return limit >= 1 && limit <= 1_000 ? limit : null
}
