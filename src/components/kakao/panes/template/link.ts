import { autoMap, blanksOf, toBody } from '@/lib/kakao/talk'
import { slotsOf } from '@/lib/kakao/template'
import type { KakaoSlot, KakaoTalkLink, KakaoTemplate, SolapiTemplate } from '@/types/kakao'

// 문구 탭에서 고르는 중인 솔라피 문구(spec kakao-alimtalk REQ-11324, design.md 3-8). 순수 함수만.
// content · title · sub는 솔라피 글 그대로(빈칸 '#{이름}'), vars는 지금까지 맞춘 짝이다. 덜 맞은 빈칸은 vars에 없다

export type Link = Pick<SolapiTemplate, 'id' | 'channelId' | 'content' | 'title' | 'sub'> & Pick<KakaoTalkLink, 'vars'>
type Vars = KakaoTalkLink['vars']

/** 고른 솔라피 문구. 이름이 같은 빈칸은 저절로 맞추고, 전에 맞춘 짝(known)이 있으면 그것을 쓴다 */
export function linkTo({ id, channelId, content, title, sub }: SolapiTemplate, known: Vars = {}): Link {
  const blanks = blanksOf(content, title, sub)
  const kept = Object.fromEntries(Object.entries(known).filter(([blank]) => blanks.includes(blank)))
  return { id, channelId, content, title, sub, vars: { ...autoMap(blanks), ...kept } }
}

/**
 * 저장된 이음. 솔라피 목록에 그 번호가 있으면 솔라피 글을 쓰고, 없으면(못 읽는 기기 · 읽기 실패 · 다른 채널) 저장된 글의 우리 칸을 빈칸으로 되돌린 글이다.
 * 되돌린 글도 toBody로 바꾸면 저장된 글과 꼭 같다 → 이름만 고쳐 저장해도 이음이 그대로 남는다
 */
export function savedLink({ body, solapiId, talk }: KakaoTemplate, solapi: readonly SolapiTemplate[]): Link | null {
  if (solapiId === null || talk === null) return null
  const found = solapi.find(({ id }) => id === solapiId)
  if (found !== undefined) return linkTo(found, talk.vars)
  const { channelId, vars, title, sub } = talk
  const pairs = Object.entries(vars)
  const content = body.replace(/\{([^{}]*)\}/g, (whole, word: string) => {
    const pair = pairs.find(([, slot]) => slot === word)
    return pair === undefined ? whole : `#{${pair[0]}}`
  })
  return { id: solapiId, channelId, content, title, sub, vars }
}

/** 맞출 빈칸들(글 → 강조 제목 → 작은 제목에 나온 차례). 되돌린 글에 안 보이는 짝(두 빈칸에 같은 칸)도 뒤에 붙인다 */
export const blanksIn = ({ content, title, sub, vars }: Link): string[] => [...new Set([...blanksOf(content, title, sub), ...Object.keys(vars)])]

export const slotOf = ({ vars }: Link, blank: string): KakaoSlot | null => (Object.hasOwn(vars, blank) ? vars[blank]! : null)

/** 저장해도 되면 null, 아니면 화면에 보일 까닭(AC-11324.2) */
export function checkLink(link: Link): string | null {
  const open = blanksIn(link).filter((blank) => slotOf(link, blank) === null)
  if (open.length > 0) return `빈칸에 들어갈 것을 모두 골라 주세요: ${open.map((blank) => `#{${blank}}`).join(' ')}`
  // '#' 없는 {환자명}은 카톡에 그 글자 그대로 나가는데, 우리 칸으로 바꾼 글(body)에서는 짝지은 빈칸과 가릴 수 없다
  const bare = [...new Set([link.content, link.title, link.sub].flatMap((text) => slotsOf((text ?? '').replace(/#\{[^{}]*\}/g, ''))))]
  return bare.length === 0 ? null : `솔라피 글에 # 없이 적은 칸이 있어 채워지지 않아요: ${bare.map((word) => `{${word}}`).join(' ')}`
}

/** 저장 · 미리 보기에 쓸 꼴(AC-11324.6) */
export function linkDraft({ id, channelId, content, title, sub, vars }: Link): Pick<KakaoTemplate, 'body' | 'solapiId' | 'talk'> {
  return { body: toBody(content, vars), solapiId: id, talk: { channelId, vars, title, sub } }
}
