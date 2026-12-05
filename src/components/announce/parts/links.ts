// 공지 내용의 인터넷 주소 조각 나누기 (spec announce REQ-2755 AC-2755.4, design.md 5절).
// 정규식은 승인 시안 docs/mockups/announce/index.html의 linkify 그대로다: http:// · https://로 시작해 빈칸이나 < 앞까지.
// 그 밖(javascript:·ftp:·mailto:·data: 등)은 모두 글자 조각이다. 조각을 이으면 늘 처음 글 그대로다.
// 링크 조각의 글자가 곧 링크 주소다(늘 http(s)://로 시작). 그리는 쪽(BodyText)은 글자 노드와 <a>로만 그린다(HTML 금지)

export type LinkPart = { kind: 'text' | 'link'; text: string }

const URL_PATTERN = /https?:\/\/[^\s<]+/g

export function linkParts(text: string): LinkPart[] {
  const parts: LinkPart[] = []
  let at = 0
  for (const match of text.matchAll(URL_PATTERN)) {
    const start = match.index ?? 0
    if (start > at) parts.push({ kind: 'text', text: text.slice(at, start) })
    parts.push({ kind: 'link', text: match[0] })
    at = start + match[0].length
  }
  if (at < text.length) parts.push({ kind: 'text', text: text.slice(at) })
  return parts
}
