import { cleanDx, OWN_DX, splitDx } from '../ownDx'

// 상병 이름으로 찾기(specs/claim-easy AC-15304.1) [환자 자료 구역, 순수 계산]. 이름 표는 약 상병표(dxNeeds.json)의 names 그대로다.
// 표가 커서 필요 상병 칸을 열 때 늦게 부른다. 못 부르면 코드로만 넣는다

export type DxNames = Readonly<Record<string, string>>
export type DxPick = { code: string; name: string }

export const loadDxNames = async (): Promise<DxNames> => (await import('./dxNeeds.json')).default.names

const at = (names: DxNames, code: string) => (Object.hasOwn(names, code) ? names[code] : '')
/** 상병 코드 → 이름. 없으면 앞 네 자리 · 세 자리, 그래도 없으면 빈 글 */
export const dxNameOf = (names: DxNames | null, code: string): string => (names ? at(names, code) || at(names, code.slice(0, 4)) || at(names, code.slice(0, 3)) : '')

/** 적은 글이 모두 상병 코드 모양이면 그 코드들, 아니면 빈 목록 */
export function typedDx(text: string): string[] {
  const list = [...new Set(splitDx(text))]
  return list.every((code) => OWN_DX.test(code)) ? list : []
}

/** 이름(빈칸 무시)이나 코드 앞자리로 찾는다. 같은 코드 → 코드 앞자리 → 이름 앞 → 이름 안. 표에 없는 코드도 모양이 맞으면 맨 앞에 낸다 */
export function findDx(names: DxNames | null, query: string, limit = 8): DxPick[] {
  const typed = typedDx(query)
  if (typed.length > 1) return typed.map((code) => ({ code, name: dxNameOf(names, code) }))
  const word = query.replace(/\s/g, '').toLowerCase()
  if (!word) return []
  const code = typed.length ? cleanDx(query) : null
  const found: (DxPick & { rank: number })[] = []
  for (const [item, name] of Object.entries(names ?? {})) {
    const text = name.replace(/\s/g, '').toLowerCase()
    const rank = item === code ? 0 : code !== null && item.startsWith(code) ? 1 : text.startsWith(word) ? 2 : text.includes(word) ? 3 : -1
    if (rank >= 0) found.push({ code: item, name, rank })
  }
  if (code !== null && found.every((item) => item.rank !== 0)) found.push({ code, name: dxNameOf(names, code), rank: 0 })
  return found
    .sort((a, b) => a.rank - b.rank || a.code.length - b.code.length || (a.code < b.code ? -1 : 1))
    .slice(0, limit)
    .map(({ code: item, name }) => ({ code: item, name }))
}
