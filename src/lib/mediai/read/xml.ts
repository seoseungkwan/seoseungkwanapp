import { Inflate } from 'fflate'
import { ReadError } from './types'

// zip을 안전하게 풀고 XML을 앞에서부터 훑는 작은 도구(specs/mediai AC-13002.4).
// 크기는 풀기 전에 중앙 목록으로, 풀면서 실제 바이트로 두 번 본다. 끊기거나 바뀐 파일은 읽힌 데까지 주지 않고 멈춘다

export const UNZIP_MAX = 200 * 1024 * 1024
// 한 번에 넣는 눌린 바이트. 가장 많이 눌려도(약 1,000배) 한 번에 64MB를 넘지 않는다
const CHUNK = 64 * 1024

/** 파일 하나를 읽는 동안 푼 크기를 모두 더해 한도를 넘으면 멈춘다 */
export class Unpacker {
  private total = 0

  /** deflate를 푼다. 끊겼거나 깨졌으면 kind, 한도를 넘으면 big */
  inflate(packed: Uint8Array): Uint8Array {
    const parts: Uint8Array[] = []
    let size = 0
    let done = false
    const stream = new Inflate((part, final) => {
      size += part.length
      this.total += part.length
      if (this.total > UNZIP_MAX) throw new ReadError('big')
      parts.push(part)
      done ||= final
    })
    try {
      for (let at = 0; at < packed.length && !done; at += CHUNK) stream.push(packed.subarray(at, at + CHUNK), at + CHUNK >= packed.length)
    } catch (e) {
      throw e instanceof ReadError ? e : new ReadError('kind')
    }
    const out = new Uint8Array(size)
    let at = 0
    for (const part of parts) {
      out.set(part, at)
      at += part.length
    }
    return out
  }
}

const CRC = Uint32Array.from({ length: 256 }, (_, n) => {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  return c
})
function crc32(bytes: Uint8Array): number {
  let c = 0xffffffff
  for (let i = 0; i < bytes.length; i++) c = CRC[(c ^ bytes[i]) & 255] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}

export interface Zip {
  names: readonly string[]
  /** 항목 하나를 풀어 크기와 검사 값(CRC)까지 맞는지 본 바이트. 없으면 null */
  bytes(name: string): Uint8Array | null
  text(name: string): string | null
}

type Entry = { method: number; crc: number; packed: number; size: number; at: number }

/** zip 목록을 읽는다(풀지 않는다). 암호 걸린 항목이 있으면 locked, 모두 풀면 200MB를 넘으면 big */
export function openZip(file: Uint8Array): Zip {
  const view = new DataView(file.buffer, file.byteOffset, file.length)
  let end = file.length - 22
  while (end >= 0 && view.getUint32(end, true) !== 0x06054b50) end -= 1
  if (end < 0) throw new ReadError('kind')
  const entries = new Map<string, Entry>()
  let total = 0
  let at = view.getUint32(end + 16, true)
  for (let left = view.getUint16(end + 10, true); left > 0; left--) {
    if (at + 46 > file.length || view.getUint32(at, true) !== 0x02014b50) throw new ReadError('kind')
    if (view.getUint16(at + 8, true) & 1) throw new ReadError('locked')
    const size = view.getUint32(at + 24, true)
    total += size
    if (total > UNZIP_MAX) throw new ReadError('big')
    const nameEnd = at + 46 + view.getUint16(at + 28, true)
    const name = new TextDecoder().decode(file.subarray(at + 46, nameEnd)).replaceAll('\\', '/')
    entries.set(name, {
      method: view.getUint16(at + 10, true),
      crc: view.getUint32(at + 16, true),
      packed: view.getUint32(at + 20, true),
      size,
      at: view.getUint32(at + 42, true),
    })
    at = nameEnd + view.getUint16(at + 30, true) + view.getUint16(at + 32, true)
  }
  const unpacker = new Unpacker()
  const bytes = (name: string) => {
    const entry = entries.get(name)
    if (!entry) return null
    if (entry.at + 30 > file.length || view.getUint32(entry.at, true) !== 0x04034b50) throw new ReadError('kind')
    const start = entry.at + 30 + view.getUint16(entry.at + 26, true) + view.getUint16(entry.at + 28, true)
    const packed = file.subarray(start, start + entry.packed)
    if (entry.method !== 0 && entry.method !== 8) throw new ReadError('kind')
    const out = entry.method === 8 ? unpacker.inflate(packed) : packed
    if (out.length !== entry.size || crc32(out) !== entry.crc) throw new ReadError('kind')
    return out
  }
  return {
    names: [...entries.keys()],
    bytes,
    text: (name) => {
      const got = bytes(name)
      return got && new TextDecoder().decode(got)
    },
  }
}

const ENTITY: Record<string, string> = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" }
function decode(text: string): string {
  if (!text.includes('&')) return text
  return text.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex?: string, dec?: string, name?: string) => {
    if (name !== undefined) return ENTITY[name] ?? all
    const code = hex !== undefined ? parseInt(hex, 16) : Number(dec)
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : ''
  })
}

export type Attrs = (name: string) => string | undefined
const ATTR = /([^\s=]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g
function attrsOf(source: string): Attrs {
  let map: Map<string, string> | null = null
  return (name) => {
    map ??= new Map(Array.from(source.matchAll(ATTR), (m) => [m[1], decode(m[2] ?? m[3] ?? '')]))
    return map.get(name)
  }
}

// 주석 · 설명 · 머리 선언 | CDATA | 닫는 태그 | 여는 태그(속성 값 속 >도 됨) | 글자
const TOKEN = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<![A-Z][^>]*>|<!\[CDATA\[([\s\S]*?)\]\]>|<\/([^\s>]+)\s*>|<([^\s/>!?]+)((?:[^"'>/]|"[^"]*"|'[^']*'|\/(?!>))*)(\/?)>|([^<]+)/y

type Open = (name: string, attrs: Attrs) => void

/**
 * XML을 앞에서부터 한 번 훑는다. each()는 지금 요소의 자식을 하나씩 건네고, 자식 안에서 다시 each()를 부르면 그 속을 읽는다.
 * 속을 읽지 않은 자식은 통째로 건너뛴다. 짝이 맞지 않거나 끊긴 XML은 kind로 멈춘다
 */
export class XmlReader {
  private readonly open: string[] = []
  private at = 0
  private empty = false

  constructor(private readonly source: string) {}

  /** 뿌리 요소 하나를 연다 */
  root(visit: Open): void {
    this.each(visit)
  }

  each(visit: Open, onText?: (text: string) => void): void {
    if (this.empty) {
      this.empty = false
      this.open.pop()
      return
    }
    const depth = this.open.length
    while (this.at < this.source.length) {
      TOKEN.lastIndex = this.at
      const m = TOKEN.exec(this.source)
      if (!m) throw new ReadError('kind')
      this.at = TOKEN.lastIndex
      const [, cdata, close, name, attrs, self, text] = m
      if (text !== undefined || cdata !== undefined) {
        if (onText) onText(cdata ?? decode(text))
      } else if (close !== undefined) {
        if (depth === 0 || this.open.pop() !== close) throw new ReadError('kind')
        return
      } else if (name !== undefined) {
        this.open.push(name)
        this.empty = self === '/'
        visit(name, attrsOf(attrs))
        if (this.open.length > depth) this.each(() => {})
      }
    }
    if (depth > 0) throw new ReadError('kind')
  }

  /** 지금 요소 속 글자만 모두 잇는다 */
  textOf(): string {
    let out = ''
    const visit: Open = () => this.each(visit, add)
    const add = (text: string) => void (out += text)
    this.each(visit, add)
    return out
  }
}
