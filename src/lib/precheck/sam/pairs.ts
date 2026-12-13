import type { NoticeRow, SamCut, SamDx, SamPair } from '@/types/sam'

// 병원이 더한 처방 ↔ 상병 짝과 지난 통보서에서 깎인 처방(REQ-13002) [환자 자료 구역]. 정해진 표는 sites.ts · needs.ts

const used = (dx: readonly SamDx[]) => dx.filter((item) => item.pos !== '배제')
/** 다섯 자리 짝은 산정코드가 붙은 여덟 자리 처방에도 맞는다 */
export const codeFits = (item: string, code: string) => item === code || (code.length === 5 && item.slice(0, 5) === code)
export const hasDx = (dx: readonly SamDx[], prefixes: readonly string[]) => used(dx).some((item) => prefixes.some((prefix) => item.code.startsWith(prefix)))

/** 병원이 '이 상병이면 괜찮음'으로 더한 짝에 맞는가 */
export const isOkPair = (pairs: readonly SamPair[], code: string, dx: readonly SamDx[]) => pairs.some((pair) => pair.mode === 'ok' && codeFits(code, pair.code) && hasDx(dx, pair.dx))

/** 있어야 할 상병이 없는 병원 짝. 같은 처방에 여러 번 더했으면 상병을 합쳐 본다 */
export function missingNeeds(pairs: readonly SamPair[], codes: readonly string[], dx: readonly SamDx[]): { code: string; dx: string[] }[] {
  const need = new Map<string, string[]>()
  for (const pair of pairs) if (pair.mode === 'need' && codes.some((code) => codeFits(code, pair.code))) need.set(pair.code, [...(need.get(pair.code) ?? []), ...pair.dx])
  return [...need].filter(([, list]) => !hasDx(dx, list)).map(([code, list]) => ({ code, dx: [...new Set(list)] }))
}

/** 깎인 적 있는 처방. 깎일 때의 주상병을 알면 앞 세 자리까지 같아야 한다 */
export function pastCuts(cuts: readonly SamCut[], codes: readonly string[], dx: readonly SamDx[]): SamCut[] {
  const main = dx.find((item) => item.pos === '주')?.code ?? ''
  return cuts.filter((cut) => codes.some((code) => codeFits(code, cut.code)) && (!cut.dx3 || main.startsWith(cut.dx3)))
}

/** 번호 · 날짜 · 메일 모양 */
const PRIVATE = /\d{5,}|\d{2,4}\s*[-./년]\s*\d{1,2}\s*[-./월]\s*\d{1,4}|\d{3,4}[\s-]\d{4}|\S+@\S+/
/** 'A' · 'F02' 같은 사유 기호 */
const REASON_CODE = /^[A-Z]{1,2}\d{0,3}$/
const REASON_WORD = /착오|기준|초과|횟수|산정|누락|중복|상병|범위|불인|인정|조정|급여|검사|투여|약제|재료|행위|증빙|사유|기타|과다|불일치/
/** 까닭 칸을 잘못 골라 이름 · 번호 · 날짜가 들어올 수 있다. 심사 낱말이나 사유 기호일 때만 남기고, 그 줄의 이름이 들어 있어도 비운다 */
export const safeReason = (reason: string, name = '') => (PRIVATE.test(reason) || (name && reason.includes(name)) || !(REASON_WORD.test(reason) || REASON_CODE.test(reason)) ? '' : reason)

/** [다음 점검에 넣기]로 저장할 것. 이름 · 번호 · 날짜는 싣지 않는다. 까닭을 비워 같아진 줄은 하나로 합친다 */
export function toCuts(rows: readonly NoticeRow[], day: string): SamCut[] {
  const out = new Map<string, SamCut>()
  for (const { code, dx3, n, amt, ...row } of rows) {
    const reason = ['', ...row.who.map((person) => person.name)].every((name) => safeReason(row.reason, name)) ? row.reason : ''
    const key = `${code}|${reason}|${dx3}`
    const known = out.get(key)
    out.set(key, known ? { ...known, n: known.n + n, amt: known.amt + amt } : { code, reason, dx3, n, amt, day })
  }
  return [...out.values()]
}
