import type { SamClaim, SamDx, SamFile, SamKind } from '@/types/sam'

// 청구 파일(SAM) 읽기(specs/sam-check REQ-13001) [환자 자료 구역]. EUC-KR 글자 파일이고 줄마다 앞 15바이트가 명세서 번호
// (청구번호 10 + 일련번호 5), 그다음 2바이트가 줄 종류다: A 사람 · B 상병 · C 처방 · D2 원외처방 · E 특정내역.
// 자리는 양지바른 사전점검 parseSam(seoseungkwan/shared@2a1069b mx999_v22.html)에서 왔다. 이름 자리는 보험 종류마다 다르고(NAME_AT),
// 그 자리 뒤에 주민번호가 없으면 '이름 20바이트 + 숫자 13자리' 모양으로 찾는다.
// 주민번호는 같은 이름의 다른 사람을 가르는 데만 쓴다(who, 밖으로 내보내지 않음)

export const KINDS: Record<string, SamKind> = { H010: '건강보험', H011: '의료급여', C010: '자동차보험' }
const POS: Record<string, SamDx['pos']> = { B1: '주', B2: '부', B3: '배제' }
/** 사람 줄에서 수진자 이름이 시작하는 자리(20바이트). 바로 뒤 13바이트가 주민번호다 */
const NAME_AT: Record<SamKind, number> = { 건강보험: 105, 의료급여: 105, 자동차보험: 99 }
/** 머리줄에서 명세서 수가 끝나는 자리(오른쪽 맞춤). 실제 파일 아홉 개에서 읽은 수와 같았다 */
const SAID_END: Record<SamKind, number> = { 건강보험: 47, 의료급여: 47, 자동차보험: 49 }
/** 원외처방 줄의 본인부담 글자: U 전액 · V 보훈 전액 · W 비급여. 나머지(빈칸 · A · B · D · E · F)는 급여다 */
const SELF_PAY = /^[UVW]/
const CODE = /^(?:[A-Z]{1,2}\d{3,}[A-Z0-9]*|\d{9})$/
const PERSON = /[^\d\x20][^\d]{19}\d{13}/

const round4 = (value: number) => Math.round(value * 10_000) / 10_000

/** LF · CRLF · CR 어느 것으로 나뉜 줄이든 바이트째 자른다(한글 한 글자가 2바이트라 글자로 바꾼 뒤에는 자리가 밀린다) */
function splitLines(bytes: Uint8Array): Uint8Array[] {
  const out: Uint8Array[] = []
  let start = 0
  for (let i = 0; i <= bytes.length; i++) {
    if (i < bytes.length && bytes[i] !== 0x0a && bytes[i] !== 0x0d) continue
    if (i > start) out.push(bytes.subarray(start, i))
    start = i + 1
  }
  return out
}

/** 바이트 하나 = 글자 하나(자리 세기용) */
function ascii(bytes: Uint8Array): string {
  let out = ''
  for (const byte of bytes) out += String.fromCharCode(byte)
  return out
}

/** 청구 파일이 아니거나 명세서가 하나도 없으면 null */
export function parseSam(bytes: Uint8Array): SamFile | null {
  const head = /(\d{10})([HC]\d{3})(\d{8})/.exec(ascii(bytes.subarray(0, 80)))
  const kind = head ? KINDS[head[2]] : undefined
  if (!head || !kind) return null
  const korean = new TextDecoder('euc-kr')
  const claims = new Map<string, SamClaim>()

  const [first, ...lines] = splitLines(bytes)
  for (const line of lines) {
    const text = ascii(line)
    const key = text.slice(0, 15)
    if (line.length < 20 || !/^\d{15}$/.test(key)) continue
    const type = text.slice(15, 17)
    let claim = claims.get(key)
    if (!claim) {
      claim = { key, no: key.slice(10), kind, who: key, name: '', date: '', dx: [], items: [], memos: [] }
      claims.set(key, claim)
    }
    if (type[0] === 'A') {
      let at = NAME_AT[kind]
      if (!/^\d{13}$/.test(text.slice(at + 20, at + 33))) {
        const found = PERSON.exec(text.slice(17))
        if (!found) continue
        at = 17 + found.index
      }
      claim.name = korean.decode(line.subarray(at, at + 20)).trim()
      claim.who = `${claim.name}|${text.slice(at + 20, at + 33)}`
    } else if (type[0] === 'B') {
      const code = text.slice(17, 23).trim()
      const day = text.slice(27, 35)
      if (code) claim.dx.push({ code, pos: POS[type] ?? '부' })
      if (/^\d{8}$/.test(day) && (type === 'B1' || !claim.date)) claim.date = `${day.slice(0, 4)}-${day.slice(4, 6)}-${day.slice(6)}`
    } else if (type[0] === 'C') {
      const code = text.slice(25, 35).trim()
      if (!CODE.test(code)) continue
      // 단가(1/100원) · 1회 투약량(1/100) · 1일 횟수 · 일수(1/10000) · 금액
      const [, qty, count, , amt] = text.slice(35, 110).trim().split(/\s+/).map(Number)
      claim.items.push({ code, qty: round4((qty / 100) * count) || 0, amt: amt || 0, full: type[1] === 'U', out: false })
    } else if (type === 'D2') {
      // … + 코드 9자리 + 1회 투약량(1/10000) + 1일 횟수 + 일수 + 본인부담 글자
      const found = /(\d{9})\s+(\d{4,})\s+(\d+)\s+(\d+)(\D*)$/.exec(text.slice(17, 80))
      if (found) claim.items.push({ code: found[1], qty: round4((Number(found[2]) / 10_000) * Number(found[3])), amt: 0, full: SELF_PAY.test(found[5]), out: true })
    } else if (type[0] === 'E') {
      const memo = /^\s*\d*([A-Z]{2}\d{3})([\s\S]*)$/.exec(korean.decode(line.subarray(17)))
      if (memo) claim.memos.push(`${memo[1]} ${memo[2].trim()}`.trim())
    }
  }
  const list = [...claims.values()].filter((claim) => claim.date && (claim.items.length > 0 || claim.dx.length > 0))
  const said = /\s(\d{1,6})$/.exec(ascii(first.subarray(0, SAID_END[kind])))
  return list.length ? { kind, institution: head[3], claims: list, ...(said ? { said: Number(said[1]) } : {}) } : null
}
