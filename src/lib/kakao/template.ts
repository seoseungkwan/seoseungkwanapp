import { phoneText } from '@/lib/clinic/format'
import type { KakaoSlot, KakaoTemplate } from '@/types/kakao'
import { apptLabel } from './when'

// 카톡알림 문구(spec kakao-alimtalk REQ-11305, design.md 3-1). 순수 함수만.
// 채운 글은 조각 배열로 준다 — 화면이 글자로만 그리고(HTML로 풀지 않음) 채운 조각만 노란 칠을 한다.

/** 문구에 넣을 수 있는 칸 다섯(화면 칩 차례) */
export const SLOTS: readonly KakaoSlot[] = ['환자명', '병원명', '예약일시', '진료항목', '병원전화']
export type KakaoValues = Record<KakaoSlot, string>
/** 채운 글 조각. filled = 저절로 채워진 칸 */
export type KakaoPart = { text: string; filled: boolean }

const NAME_MAX = 20
const BODY_MAX = 1_000
const SLOT = /\{([^{}]*)\}/g
const NAME_SLOT = '{환자명}'

export const isSlot = (word: unknown): word is KakaoSlot => (SLOTS as readonly unknown[]).includes(word)
/** DB char_length처럼 코드포인트로 센 글자 수 */
const lengthOf = (text: string) => [...text].length

// 시안 docs/mockups/kakao-alimtalk/index.html의 TM 여섯 글 그대로. SQL 씨앗(kakao_start)과 같은 글이다.
// late는 inj와 sort가 같고 id 차례로 바로 뒤다(이미 켠 의원의 fu 차례를 바꾸지 않으려고)
export const DEFAULT_TEMPLATES: readonly KakaoTemplate[] = [
  {
    id: 'ok',
    name: '예약 확정 안내',
    body: '안녕하세요 {환자명}님, {병원명}입니다.\n\n아래와 같이 예약되었습니다.\n\n▶ 예약 일시: {예약일시}\n▶ 진료 항목: {진료항목}\n\n변경이나 취소는 {병원전화}로 전화 주세요.',
    solapiId: null,
    talk: null,
    builtin: true,
    sort: 0,
  },
  {
    id: 'pre',
    name: '예약 전날 안내',
    body: '안녕하세요 {환자명}님, {병원명}입니다.\n\n내일은 내원 예정일입니다.\n\n▶ 예약 일시: {예약일시}\n▶ 진료 항목: {진료항목}\n\n변경이나 취소는 {병원전화}로 전화 주세요.',
    solapiId: null,
    talk: null,
    builtin: true,
    sort: 1,
  },
  {
    id: 'day',
    name: '예약 당일 안내',
    body: '안녕하세요 {환자명}님, {병원명}입니다.\n\n오늘은 내원 예정일입니다.\n\n▶ 예약 일시: {예약일시}\n▶ 진료 항목: {진료항목}\n\n조심히 오세요.',
    solapiId: null,
    talk: null,
    builtin: true,
    sort: 2,
  },
  {
    id: 'inj',
    name: '주사 예정일 안내',
    body: '안녕하세요 {환자명}님, {병원명}입니다.\n\n주사 치료 예정일을 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.',
    solapiId: null,
    talk: null,
    builtin: true,
    sort: 3,
  },
  {
    id: 'late',
    name: '지난 예정일 안내',
    body: '안녕하세요 {환자명}님, {병원명}입니다.\n\n주사 치료 예정일이 지나 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.',
    solapiId: null,
    talk: null,
    builtin: true,
    sort: 3,
  },
  {
    id: 'fu',
    name: '진료 예정일 안내',
    body: '안녕하세요 {환자명}님, {병원명}입니다.\n\n진료 예정일을 알려 드립니다.\n\n▶ 예정일: {예약일시}\n\n시간을 정하시려면 {병원전화}로 전화 주세요.',
    solapiId: null,
    talk: null,
    builtin: true,
    sort: 4,
  },
]

/** 문구 목록의 이름 아래 글. 더한 문구는 빈 글 */
export function templateWhen(id: string, times: { preAt: string; dayAt: string }): string {
  switch (id) {
    case 'ok':
      return '예약을 넣을 때'
    case 'pre':
      return `전날 ${times.preAt}`
    case 'day':
      return `당일 ${times.dayAt}`
    case 'inj':
    case 'late':
    case 'fu':
      return '환자 탭에서 보낼 때'
    default:
      return ''
  }
}

/** 글에 든 {칸}의 안쪽 글(모르는 칸도 그대로), 나온 차례로 한 번씩 */
export function slotsOf(body: string): string[] {
  return [...new Set([...body.matchAll(SLOT)].map((m) => m[1]!))]
}

/** 저장해도 되면 null, 아니면 화면에 보일 까닭(AC-11305.3) */
export function checkTemplate({ name, body }: Pick<KakaoTemplate, 'name' | 'body'>): string | null {
  if (name.trim() === '' || lengthOf(name) > NAME_MAX || body.trim() === '' || lengthOf(body) > BODY_MAX) {
    return '이름은 1~20자, 글은 1~1,000자로 적어 주세요'
  }
  const unknown = slotsOf(body).filter((word) => !isSlot(word))
  return unknown.length === 0 ? null : `쓸 수 없는 칸이 있어요: ${unknown.map((word) => `{${word}}`).join(' ')}`
}

/** 예약 · 병원 정보 → 칸 값(AC-11305.4). tel = 병원 정보 전화(숫자만), 값이 없으면 빈 글 */
export function templateValues(from: {
  name: string | null
  hospital: string | null
  tel: string | null
  day: string
  start: number | null
  kinds: string | null
}): KakaoValues {
  return {
    환자명: from.name ?? '',
    병원명: from.hospital ?? '',
    예약일시: apptLabel(from.day, from.start),
    진료항목: from.kinds ?? '',
    병원전화: phoneText(from.tel),
  }
}

/** 문구를 채운다. 값 안의 {칸}은 다시 채우지 않고, 모르는 칸은 그대로 둔다. keepName = {환자명}은 칸으로 남긴다 */
export function fillTemplate(body: string, values: KakaoValues, { keepName = false }: { keepName?: boolean } = {}): KakaoPart[] {
  const parts: KakaoPart[] = []
  let at = 0
  for (const m of body.matchAll(SLOT)) {
    const word = m[1]!
    parts.push({ text: body.slice(at, m.index), filled: false })
    const fixed = !isSlot(word) || (keepName && m[0] === NAME_SLOT)
    parts.push(fixed ? { text: m[0], filled: false } : { text: values[word], filled: true })
    at = m.index + m[0].length
  }
  parts.push({ text: body.slice(at), filled: false })
  return parts.filter((part) => part.text !== '')
}

/** 도우미 send에 줄 글: {환자명}만 남기고 채운다(이름은 도우미가 채우고 가운데를 가린다, AC-11312.4) */
export function fillForHelper(body: string, values: KakaoValues): string {
  return fillTemplate(body, values, { keepName: true })
    .map((part) => part.text)
    .join('')
}
