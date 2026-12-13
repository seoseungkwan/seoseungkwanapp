import type { NoticeRow, SamCut, SamDx, SamPair } from '@/types/sam'

// 처방 ↔ 상병 짝(REQ-13002) [환자 자료 구역]. 세 가지다:
// ① 부위가 분명한 처방(부목 · 석고붕대)의 부위 맞춤표 — 심평원 목록이 아니라 처방 이름의 부위와 상병 부위를 맞춰 본 것이라 '알림'만 낸다
// ② 병원이 더한 짝(need · ok) ③ 지난 통보서에서 깎인 처방

type Site = '위팔' | '아래팔' | '손' | '허벅지' | '무릎' | '종아리·발' | '다른 부위'
export type SitePair = { codes: string[]; name: string; site: string; fits: Site[]; example: string }

/** 처방 이름의 부위(예: 부목-단하지[하퇴로부터 족부까지])를 그대로 옮겼다 */
export const SITE_PAIRS: SitePair[] = [
  { codes: ['T6151', 'T6020'], name: '장상지 부목 · 석고붕대', site: '장상지(위팔~손)', fits: ['위팔', '아래팔', '손'], example: 'S42 · S50~S69' },
  { codes: ['T6152', 'T6030'], name: '단상지 부목 · 석고붕대', site: '단상지(아래팔~손)', fits: ['위팔', '아래팔', '손'], example: 'S50~S69 · M654 · M770 · M771 · G560' },
  { codes: ['T6155', 'T6090'], name: '손가락(수지부) 부목 · 석고붕대', site: '수지부(손가락)', fits: ['손'], example: 'S60~S69 · M653 · M200' },
  { codes: ['T6153', 'T6051', 'T6052'], name: '장하지 부목 · 석고붕대', site: '장하지(허벅지~발)', fits: ['허벅지', '무릎', '종아리·발'], example: 'S70~S99 · M17 · M22 · M23' },
  { codes: ['T6154', 'T6060', 'T6061', 'T6063'], name: '단하지 부목 · 석고붕대', site: '단하지(종아리~발)', fits: ['종아리·발'], example: 'S80~S82 · S84~S99 · M766 · M722' },
]

/** 상병 앞자리 → 부위. 긴 것부터 본다. 없으면 M코드 다섯째 자리(부위 번호)로 본다 */
const DX_SITE: [string, Site][] = (
  [
    ['위팔', 'S4 M75'],
    ['아래팔', 'S5 M770 M771 M702 M703 G560 G561 G562 G563'],
    ['손', 'S6 M18 M200 M653 M654 M700 M701 M720'],
    ['허벅지', 'S7 M16 M706 M707 M760 M761 M762'],
    ['무릎', 'S83 M17 M22 M23 M704 M705 M763 M764 M765'],
    ['종아리·발', 'S8 S9 M201 M202 M203 M204 M205 M206 M722 M766 M767 M773 M774 M775 G575 G576'],
    ['다른 부위', 'S0 S1 S2 S3 M4 M50 M51 M52 M53 M54 M95 M96'],
  ] as [Site, string][]
)
  .flatMap(([site, list]) => list.split(' ').map((prefix): [string, Site] => [prefix, site]))
  .sort((a, b) => b[0].length - a[0].length)

/** 한국표준질병분류 M코드 부위 번호: 1 어깨 · 2 위팔 · 3 아래팔 · 4 손 · 5 골반 · 넓적다리 · 6 아래다리(무릎) · 7 발목 · 발. 나머지는 알 수 없음 */
const FIFTH: Record<string, Site[]> = { 1: ['위팔'], 2: ['위팔'], 3: ['아래팔'], 4: ['손'], 5: ['허벅지'], 6: ['무릎', '종아리·발'], 7: ['종아리·발'] }
/** 근골격 상병일 수 있지만 글자만으로 부위를 모르는 갈래: 부위 불명 손상 · 연조직염 · 신경 · 당뇨발 · 선천 기형 · 종양 */
const MAYBE = /^(?:[MTLQCD]|G[5-9]|E1|Z)/

/** 상병 하나의 부위. 근골격과 상관없으면 '다른 부위', 알 수 없으면 null */
function sitesOf(code: string): Site[] | null {
  const found = DX_SITE.find(([prefix]) => code.startsWith(prefix))
  if (found) return [found[1]]
  if (code[0] === 'M') return FIFTH[code[4]] ?? null
  return MAYBE.test(code) ? null : ['다른 부위']
}

const used = (dx: readonly SamDx[]) => dx.filter((item) => item.pos !== '배제')
/** 다섯 자리 짝은 산정코드가 붙은 여덟 자리 처방에도 맞는다 */
export const codeFits = (item: string, code: string) => item === code || (code.length === 5 && item.slice(0, 5) === code)
export const hasDx = (dx: readonly SamDx[], prefixes: readonly string[]) => used(dx).some((item) => prefixes.some((prefix) => item.code.startsWith(prefix)))
export const siteOf = (code: string) => SITE_PAIRS.find((pair) => pair.codes.some((item) => codeFits(code, item))) ?? null

/** 부위가 분명한 처방인데 그 부위 상병이 하나도 없으면 그 부위. 알 수 없는 상병이 하나라도 있으면 걸지 않는다 */
export function siteMiss(code: string, dx: readonly SamDx[]): SitePair | null {
  const pair = siteOf(code)
  const list = used(dx)
  if (!pair || !list.length) return null
  for (const item of list) {
    const sites = sitesOf(item.code)
    if (!sites || sites.some((site) => pair.fits.includes(site))) return null
  }
  return pair
}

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

const PRIVATE = /\d{6}\s*-?\s*[1-8]\d{6}|01\d[\s-]?\d{3,4}[\s-]?\d{4}|\S+@\S+\.\S+|\d{7,}/
const REASON_WORD = /착오|기준|초과|횟수|산정|누락|중복|상병|범위|불인|인정|조정|급여|검사|투여|약제|재료|행위|증빙|사유|기타|과다|불일치/
/** 까닭 칸을 잘못 골라 사람 이름이 들어올 수 있다: 한글 두세 자에서 다섯 자뿐이고 심사 낱말이 없으면 이름으로 보고 비운다 */
export const safeReason = (reason: string) => (PRIVATE.test(reason) || (/^[가-힣]{2,5}\d{0,2}$/.test(reason) && !REASON_WORD.test(reason)) ? '' : reason)

/** [다음 점검에 넣기]로 저장할 것. 이름 · 번호 · 날짜는 싣지 않는다. 까닭을 비워 같아진 줄은 하나로 합친다 */
export function toCuts(rows: readonly NoticeRow[], day: string): SamCut[] {
  const out = new Map<string, SamCut>()
  for (const { code, dx3, n, amt, ...row } of rows) {
    const reason = safeReason(row.reason)
    const key = `${code}|${reason}|${dx3}`
    const known = out.get(key)
    out.set(key, known ? { ...known, n: known.n + n, amt: known.amt + amt } : { code, reason, dx3, n, amt, day })
  }
  return [...out.values()]
}
