import { ReadError, withEdges, type Block } from './types'

// 글 파일(txt · md) 읽기(specs/mediai design 4절). UTF-8이 아니면 CP949(윈도우 메모장의 옛 저장)로 읽는다

const decodeAs = (name: string, bytes: Uint8Array) => {
  try {
    return new TextDecoder(name, { fatal: true }).decode(bytes)
  } catch {
    return null
  }
}

export function readTxt(bytes: Uint8Array): Block[] {
  const utf16 = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : bytes[0] === 0xfe && bytes[1] === 0xff ? 'utf-16be' : null
  const text = utf16 ? decodeAs(utf16, bytes) : (decodeAs('utf-8', bytes) ?? decodeAs('euc-kr', bytes))
  // 글 파일에는 NUL이 없다(이름만 txt인 다른 파일)
  if (text === null || text.includes('\0')) throw new ReadError('kind')
  const blocks = text.split(/\r\n?|\n/).map((line): Block => {
    const head = /^\s*(#{1,6})\s+(.*?)\s*#*\s*$/.exec(line)
    return head ? { kind: 'head', text: head[2], level: head[1].length } : { kind: 'para', text: line }
  })
  return withEdges(blocks, [])
}
