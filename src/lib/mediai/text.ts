// 글자 묶음과 문장 나누기 (spec mediai design.md 5절)

/** 글자 · 숫자만 남긴 낱말 안의 두 글자 묶음과 나온 횟수. 한 글자 낱말은 그대로 한 묶음이다 */
export function grams(text: string): Map<string, number> {
  const found = new Map<string, number>()
  for (const word of text.normalize('NFKC').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []) {
    const letters = [...word]
    const add = (gram: string) => found.set(gram, (found.get(gram) ?? 0) + 1)
    if (letters.length === 1) add(word)
    for (let i = 0; i + 1 < letters.length; i++) add(letters[i] + letters[i + 1])
  }
  return found
}

// '1.' '가.' 같은 차례 번호로 끝난 조각은 문장 끝이 아니다
const ONLY_NUMBER = /(^|\s)(\d{1,3}|[가-힣A-Za-z])\.$/

/** 본문의 문장들. 모두 원문에 그대로 있는 글이다 */
export function sentences(body: string): string[] {
  const out: string[] = []
  for (const line of body.split(/\r?\n/)) {
    let from = 0
    for (const end of line.matchAll(/[.!?。](?=\s|$)/g)) {
      const piece = line.slice(from, end.index + 1).trim()
      if (ONLY_NUMBER.test(piece) && piece.length <= 4) continue
      out.push(piece)
      from = end.index + 1
    }
    const rest = line.slice(from).trim()
    if (rest) out.push(rest)
  }
  return out
}

/** 표 바로 위에서 표 이름 · 단위로 볼 줄 수 */
export const CAPTIONS = 2
/** 표 이름이나 '(단위: 원)'으로 볼 짧은 줄인가. 문장은 아니다 */
export const isCaption = (line: string) => line.length <= 40 && !/[.!?。]$/.test(line)
