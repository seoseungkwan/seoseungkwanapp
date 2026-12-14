import type { KakaoSlot, KakaoTemplate, SolapiTemplate } from '@/types/kakao'
import { isSlot, type KakaoValues } from './template'

// 통과한 솔라피 문구와 우리 문구 잇기(spec kakao-alimtalk REQ-11324 · AC-11326.2, design.md 3-8, ADR-080). 순수 함수만.
// 알림톡은 글이 아니라 솔라피 문구 번호 + 빈칸 값으로 나간다. 우리 쪽 body는 미리 보기용으로 빈칸('#{이름}')을 우리 칸('{환자명}')으로 바꾼 글이다

const BLANK = /#\{([^{}]*)\}/g

/** 글에 든 솔라피 빈칸 이름('#{ }' 뺀 글), 나온 차례로 한 번씩. 강조 제목에도 빈칸이 있을 수 있어 여러 글을 함께 받는다 */
export function blanksOf(...texts: (string | null)[]): string[] {
  return [...new Set(texts.flatMap((text) => [...(text ?? '').matchAll(BLANK)].map((m) => m[1]!)))]
}

/** 이름이 우리 칸과 똑같은 빈칸만 저절로 맞춘다. 나머지는 사람이 고른다 */
export function autoMap(blanks: readonly string[]): Record<string, KakaoSlot> {
  return Object.fromEntries(blanks.flatMap((blank) => (isSlot(blank) ? [[blank, blank]] : [])))
}

/** 솔라피 글 → 우리 칸으로 바꾼 글. 짝이 없는 빈칸은 '#{…}' 그대로 남는다(다 맞았으면 blanksOf(결과)가 빈다) */
export function toBody(content: string, vars: Readonly<Record<string, KakaoSlot>>): string {
  return content.replace(BLANK, (whole, blank: string) => (Object.hasOwn(vars, blank) ? `{${vars[blank]}}` : whole))
}

const HINT_MAX = 30
const squash = (text: string) => text.replace(/\s+/g, '')

/**
 * 이름이 같은 솔라피 문구를 가르는 글(AC-11324.1): 이름이 같은 나머지 모두와 다른 첫 문장, 글이 다 같으면 강조 제목 · 작은 제목. 없으면 빈 글.
 * 줄과 마침표로 나누고, 띄어쓰기 · 줄 바꿈만 다르면 같은 문장으로 본다
 */
export function solapiHint(template: SolapiTemplate, all: readonly SolapiTemplate[]): string {
  const textOf = ({ content, title, sub }: SolapiTemplate) => [content, title ?? '', sub ?? ''].join('\n')
  const twins = all.filter(({ id, name }) => id !== template.id && name.trim() === template.name.trim()).map((one) => squash(textOf(one)))
  if (twins.length === 0) return ''
  const line = textOf(template)
    .split(/\n|(?<=[.!?])\s+/)
    .map((one) => one.trim())
    .find((one) => one !== '' && twins.every((twin) => !twin.includes(squash(one))))
  const letters = [...(line ?? '')]
  return letters.length > HINT_MAX ? `${letters.slice(0, HINT_MAX).join('')}…` : letters.join('')
}

/** 문구 목록 칩: 카톡 가능 · 빈칸 없음 · 심사 중 · 심사 전(AC-11324.4) */
export type TemplateMark = 'ok' | 'noblank' | 'wait' | 'none'

/** solapi = 고른 채널의 솔라피 문구들(못 읽었으면 빈 목록). 이은 문구는 목록이 없어도 정해지고, 안 이은 문구는 같은 이름이 심사 중인지 본다 */
export function templateMark({ name, talk }: Pick<KakaoTemplate, 'name' | 'talk'>, solapi: readonly Pick<SolapiTemplate, 'name' | 'state'>[]): TemplateMark {
  if (talk !== null) return Object.keys(talk.vars).length === 0 ? 'noblank' : 'ok'
  return solapi.some((one) => one.state === 'wait' && one.name.trim() === name.trim()) ? 'wait' : 'none'
}

/** 빈 값 대신 들어가는 글. 카카오는 빈 빈칸을 받지 않아 그대로 두면 그 카톡이 못 나간다(종류를 모르는 환자 탭 줄 · 전화를 안 적은 병원) */
const EMPTY: Partial<Record<KakaoSlot, string>> = { 진료항목: '진료', 병원전화: '병원 전화' }

/** 이은 문구에 들어갈 값. 미리 보기와 보내기가 같은 값을 쓴다 */
export function talkValues(values: KakaoValues): KakaoValues {
  return Object.fromEntries(Object.entries(values).map(([slot, value]) => [slot, value.trim() || (EMPTY[slot as KakaoSlot] ?? '')])) as KakaoValues
}

/** 도우미 talk에 줄 [빈칸 이름, 값]. 환자 이름 자리는 {환자명}으로 남긴다(이름은 도우미가 채우고 가운데를 가린다 — fillForHelper와 같은 약속) */
export function talkVars({ talk }: Pick<KakaoTemplate, 'talk'>, values: KakaoValues): [string, string][] {
  const filled = talkValues(values)
  return Object.entries(talk?.vars ?? {}).map(([blank, slot]) => [blank, slot === '환자명' ? '{환자명}' : filled[slot]])
}
