import type { Basis, DxIssue, DxPickRow, Finding, Grade } from '@/types/precheck'
import type { OwnGrade, SamDx, SamPair } from '@/types/sam'
import { codeFits, hasDx } from './sam/pairs'

// 처방별 필요 상병(specs/claim-own-dx) [환자 자료 구역, 순수 계산]. 병원이 처방마다 정한 상병과 그 상병이 없을 때 보일 자리(등급).
// 저장은 SAM점검 병원 짝(sam_check_settings.pairs)과 같은 목록이다(lib/storage/samSettings.ts). 받는 것은 처방 코드 · 상병 코드 · 등급뿐이다.
// need 짝 = 그 상병만 본다. plus가 있는 ok 짝 = 기본 기준에 더한다(specs/claim-easy AC-15303.2). plus가 없는 ok 짝은 SAM점검에서 넣은 것이라 여기서 보지 않는다

/** 높은 것부터. '추천'은 경고 대신 '추천 상병 확인' 칸의 '상병 없음' 줄이다 */
export const OWN_GRADES: readonly OwnGrade[] = ['확인필요', '알림', '참고', '추천']
export const OWN_GRADE_LABEL: Record<OwnGrade, string> = { 확인필요: '확인 필요', 알림: '알림', 참고: '참고', 추천: '추천 칸에만' }
/** 처방 코드: 보험코드나 비트 처방 코드(dx/recommend.ts의 처방 코드와 같은 글자, 대문자) */
export const OWN_CODE = /^[0-9A-Z가-힣_.!-]{1,20}$/
/** 상병 코드 앞부분: 글자 하나 뒤 숫자 · 글자 0~6개(M · M17 · M170 · S8350) */
export const OWN_DX = /^[A-Z][0-9A-Z]{0,6}$/
/** 보험코드 모양(SAM점검의 짝과 같은 모양). [필요 상병 정하기]의 처음 처방 코드는 이 모양이면 보험코드, 아니면 비트 코드다 */
const INSURANCE_CODE = /^(?:[A-Z]{1,2}\d{3,8}[A-Z0-9]{0,3}|\d{9})$/
export const OWN_RULE_ID = '직접:'
export const OWN_BASIS: Basis = { doc: '우리 의원 설정', number: '처방별 필요 상병' }
export const MAX_OWN_DX = 60

/**
 * grade가 null이면 기본 기준에 더한 규칙이다: 기본 기준(규칙표 · 상병 표)과 그 경고는 그대로 두고 이 상병도 통과로 본다.
 * 기본 기준의 상병이나 등급을 베껴 두면 안 된다: 화면에 보이는 상병은 예시라 통과 기준보다 좁고, 등급은 같은 처방도 진료마다 다르다
 */
export type OwnRule = { code: string; dx: string[]; grade: OwnGrade | null }
/** 처방 한 줄(규칙 엔진의 Line 가운데 쓰는 칸). code = 비트 코드(대문자), edi = 보험코드(없으면 비트 코드) */
export type OwnLine = { code: string; edi: string; name: string; benefit: boolean }

export const isOwnGrade = (value: unknown): value is OwnGrade => typeof value === 'string' && (OWN_GRADES as readonly string[]).includes(value)
/** 등급 칸이 없는 옛 짝은 '확인필요'다(SAM점검의 need 짝과 같은 뜻) */
export const pairGrade = (pair: Pick<SamPair, 'grade'>): OwnGrade => (isOwnGrade(pair.grade) ? pair.grade : '확인필요')
/** 점 · 빈칸 · 기호를 지운 대문자 상병 코드 */
export const cleanDx = (code: string) => code.toUpperCase().replace(/[.\s*†]/g, '')
/** 적은 글을 쉼표 · 빈칸 · 가운뎃점으로 나눈 상병 코드 */
export const splitDx = (text: string) => text.split(/[\s,·]+/).map(cleanDx).filter(Boolean)
const higher = (a: OwnGrade, b: OwnGrade) => (OWN_GRADES.indexOf(a) <= OWN_GRADES.indexOf(b) ? a : b)

/** 청구 점검이 보는 짝 */
const isOwn = (pair: SamPair) => pair.mode === 'need' || pair.plus === true

/** 짝을 처방 코드마다 한 규칙으로 합친다(AC-15202.4): 상병은 넣은 차례로 겹치지 않게, 등급은 가장 높은 것. need 짝이 하나라도 있으면 그 상병만 보는 규칙이다 */
export function ownRules(pairs: readonly SamPair[]): OwnRule[] {
  const out = new Map<string, OwnRule>()
  for (const pair of pairs) {
    if (!isOwn(pair)) continue
    const grade = pair.mode === 'need' ? pairGrade(pair) : null
    const known = out.get(pair.code)
    if (known) {
      known.dx = [...new Set([...known.dx, ...pair.dx])].slice(0, MAX_OWN_DX)
      known.grade = known.grade && grade ? higher(known.grade, grade) : (known.grade ?? grade)
    } else out.set(pair.code, { code: pair.code, dx: [...new Set(pair.dx)].slice(0, MAX_OWN_DX), grade })
  }
  return [...out.values()]
}

/** 받은 값(설정 사본 · 화면이 보낸 설정) → 짝. 모양이 틀린 짝 · 상병은 버린다. 틀린 등급은 칸째 뺀다('확인필요'로 읽힌다) */
export function readPairs(value: unknown): SamPair[] {
  if (!Array.isArray(value)) return []
  return value.flatMap((item: unknown): SamPair[] => {
    if (typeof item !== 'object' || item === null) return []
    const { code, dx, mode, grade, plus } = item as Record<string, unknown>
    if (typeof code !== 'string' || !OWN_CODE.test(code) || (mode !== 'need' && mode !== 'ok') || !Array.isArray(dx)) return []
    const list = dx.filter((one): one is string => typeof one === 'string' && OWN_DX.test(one)).slice(0, MAX_OWN_DX)
    return list.length ? [{ code, dx: list, mode, ...(isOwnGrade(grade) ? { grade } : {}), ...(mode === 'ok' && plus === true ? { plus } : {}) }] : []
  })
}

/** 사람이 적은 글 → 규칙(AC-15201.2). 처방 코드는 빈칸을 지운 대문자, 상병은 쉼표 · 빈칸 · 가운뎃점으로 나누고 점을 지운다. 틀린 칸의 이름을 돌려준다 */
export function readOwnRule(code: string, dx: string, grade: OwnGrade): OwnRule | 'code' | 'dx' {
  const item = code.replace(/\s/g, '').toUpperCase()
  if (!OWN_CODE.test(item)) return 'code'
  const list = [...new Set(splitDx(dx))]
  return list.length && list.length <= MAX_OWN_DX && list.every((one) => OWN_DX.test(one)) ? { code: item, dx: list, grade } : 'dx'
}

/** 저장할 짝 목록: 그 처방(고치며 코드를 바꿨으면 옛 코드도)의 짝을 이 규칙 하나로 바꾼다. 자리는 첫 짝의 자리다. SAM점검에서 넣은 ok 짝은 그대로다 */
export function putRule(pairs: readonly SamPair[], rule: OwnRule, was = rule.code): SamPair[] {
  const next: SamPair = { code: rule.code, dx: rule.dx, ...(rule.grade ? { mode: 'need', grade: rule.grade } : { mode: 'ok', plus: true }) }
  const out: SamPair[] = []
  let placed = false
  for (const pair of pairs) {
    if (!isOwn(pair) || (pair.code !== rule.code && pair.code !== was)) out.push(pair)
    else if (!placed) {
      out.push(next)
      placed = true
    }
  }
  return placed ? out : [...out, next]
}

/** 그 처방의 규칙을 모두 뺀다. SAM점검에서 넣은 ok 짝은 남는다 */
export const dropRule = (pairs: readonly SamPair[], code: string): SamPair[] => pairs.filter((pair) => !isOwn(pair) || pair.code !== code)

/**
 * 한 번 눌러 넣기(claim-easy AC-15303.2): 처방마다 규칙이 있으면 그 규칙에 상병 하나를 더하고, 없으면 기본 기준에 더하는 규칙을 만든 저장할 목록.
 * 기본 기준을 그대로 두어야 원래 통과하던 진료가 새로 걸리지 않는다
 */
export function addDx(pairs: readonly SamPair[], codes: readonly string[], dx: string): SamPair[] {
  return codes.reduce<SamPair[]>(
    (now, code) => {
      const rule: OwnRule = ownRules(now).find((item) => item.code === code) ?? { code, dx: [], grade: null }
      return putRule(now, { ...rule, dx: [...new Set([...rule.dx, dx])] })
    },
    [...pairs],
  )
}

/** [되돌리기](claim-easy AC-15303.3): 그 처방들의 규칙만 before 때로 돌린다. 그사이 바뀐 다른 짝은 그대로다 */
export function restoreRules(pairs: readonly SamPair[], codes: readonly string[], before: readonly SamPair[]): SamPair[] {
  const mine = (pair: SamPair) => isOwn(pair) && codes.includes(pair.code)
  const rest = pairs.filter((pair) => !mine(pair))
  const at = pairs.findIndex(mine)
  const place = at < 0 ? rest.length : at
  return [...rest.slice(0, place), ...before.filter(mine), ...rest.slice(place)]
}

/** 걸린 처방의 이름: 첫 이름 + '외 n개'. 모르면 undefined */
export function rxLabel(names: readonly string[]): string | undefined {
  const [first, ...rest] = [...new Set(names.filter(Boolean))]
  return first && `${first}${rest.length ? ` 외 ${rest.length}개` : ''}`
}

/** 처방을 이름(빈칸 무시)이나 코드 앞자리로 찾는다(claim-easy AC-15304.2). 같은 이름이 보험코드로도 있으면 비트 코드 줄은 뺀다 */
export function findRx(names: Readonly<Record<string, string>>, query: string, limit = 8): { code: string; name: string }[] {
  const word = query.replace(/\s/g, '').toLowerCase()
  if (!word) return []
  const all = Object.entries(names).map(([code, name]) => ({ code, name }))
  const insured = new Set(all.filter(({ code }) => INSURANCE_CODE.test(code)).map(({ name }) => name))
  return all
    .filter(({ code, name }) => code.toLowerCase().startsWith(word) || (name.replace(/\s/g, '').toLowerCase().includes(word) && (INSURANCE_CODE.test(code) || !insured.has(name))))
    .slice(0, limit)
}

/** 규칙의 처방 코드 → 이름. 같은 코드, 없으면 다섯 자리 규칙에 맞는 코드의 이름. 모르면 빈 글 */
export function rxNameFor(names: Readonly<Record<string, string>>, code: string): string {
  if (Object.hasOwn(names, code)) return names[code]
  return Object.entries(names).find(([item]) => codeFits(item, code))?.[1] ?? ''
}

/** 이 줄을 맡는 규칙: 비트 코드나 보험코드가 같은 것이 먼저, 그다음 다섯 자리 규칙이 앞 다섯 자리에 맞는 것(sam/pairs.ts codeFits) */
export function ruleFor(rules: readonly OwnRule[], line: Pick<OwnLine, 'code' | 'edi'>): OwnRule | undefined {
  return rules.find((rule) => rule.code === line.code || rule.code === line.edi) ?? rules.find((rule) => codeFits(line.edi, rule.code) || codeFits(line.code, rule.code))
}

/** [필요 상병 정하기]의 처음 처방 코드: 보험코드 모양이면 보험코드, 아니면 비트 코드 */
export const preferredCode = (line: Pick<OwnLine, 'code' | 'edi'>) => (INSURANCE_CODE.test(line.edi) ? line.edi : line.code)

/** 경고 글의 이름과 넣을 상병(specs/claim-dx-suggest). 없으면 지금 글 그대로이고 넣을 상병을 싣지 않는다(SAM점검 · 실사 대비) */
export type OwnVisitOptions = {
  /** 상병 코드 → 이름(모르면 빈 글). 상병 줄에 비트 이름이 있으면 그것이 먼저다 */
  nameOf?: (code: string) => string
  /** 걸린 줄의 비트 처방 코드 · 있어야 할 상병 → 넣을 상병(dx/suggest.ts) */
  suggest?: (rx: string[], need: string[]) => DxPickRow[]
}

export type OwnVisit = {
  /** 규칙이 맡은 급여 줄의 비트 코드. 이 처방은 다른 상병 경고(필수 상병 규칙 · 표 점검 · 상병 확인)를 내지 않는다(AC-15202.1) */
  covered: Set<string>
  /** 정한 상병이 없는 규칙(등급 '확인필요' · '알림' · '참고')과 그 묶음 제목 */
  findings: { finding: Finding; title: string }[]
  /** 정한 상병이 없는 규칙(등급 '추천'): '추천 상병 확인' 칸의 '상병 없음' 줄 */
  issues: DxIssue[]
}

/**
 * 한 진료(AC-15202.1~3): 규칙이 있는 급여 처방은 주 · 부상병에 정한 상병으로 시작하는 상병이 하나라도 있으면 통과, 없으면 고른 자리에 한 줄이다.
 * 같은 규칙에 걸린 처방은 한 줄이다. 배제상병은 세지 않고, 맞는 상병이 배제상병으로만 있으면 그 코드를 적는다.
 * 기본 기준에 더한 규칙(등급 null, claim-easy AC-15303.4)은 더한 상병이 있을 때만 통과시키고, 없으면 기본 기준과 그 경고에 맡긴다
 */
export function ownVisit(visitKey: string, lines: readonly OwnLine[], dx: readonly SamDx[], rules: readonly OwnRule[], options: OwnVisitOptions = {}): OwnVisit {
  const covered = new Set<string>()
  const findings: OwnVisit['findings'] = []
  const issues: DxIssue[] = []
  if (!rules.length) return { covered, findings, issues }
  const hit = new Map<OwnRule, OwnLine[]>()
  for (const line of lines) {
    if (!line.benefit) continue
    const rule = ruleFor(rules, line)
    if (!rule) continue
    const passed = hasDx(dx, rule.dx)
    if (!passed && rule.grade === null) continue
    covered.add(line.code)
    if (!passed) hit.set(rule, [...(hit.get(rule) ?? []), line])
  }
  const { nameOf, suggest } = options
  const named = (code: string, name = '') => (nameOf ? `${code} ${name || nameOf(code)}`.trim() : code)
  const used = dx.filter((item) => item.pos !== '배제')
  const now = nameOf ? used.map((item) => named(item.code, item.name)).join(', ') : used.map((item) => item.code).join(' · ')
  for (const [rule, found] of hit) {
    const name = found.find((line) => line.name)?.name ?? ''
    if (rule.grade === '추천') {
      issues.push({
        code: found[0].code,
        name,
        gosi: false,
        record: false,
        own: true,
        rec: rule.dx.map((code, pos) => ({ dx: code, nm: '', src: ['staff'], ex: false, basis: OWN_BASIS.doc, t: null, pos })),
      })
      continue
    }
    const ruledOut = dx.filter((item) => item.pos === '배제' && rule.dx.some((prefix) => item.code.startsWith(prefix))).map((item) => item.code)
    const rx = [...new Set(found.map((line) => line.code))]
    const rxName = nameOf ? rxLabel(found.map((line) => line.name)) : undefined
    const detail = [
      `처방 ${rx.join('·')}${rxName ? ` ${rxName}` : ''}`,
      `지금 상병 ${now || '없음'}`,
      ruledOut.length ? `맞는 상병(${ruledOut.join('·')})이 배제된 상병으로만 들어 있어요` : '',
      `있어야 할 상병 ${rule.dx.map((code) => named(code)).join(', ')}`,
    ]
    findings.push({
      title: `${name || rule.code} 필요 상병(우리 의원)`,
      finding: {
        visitKey,
        ruleId: `${OWN_RULE_ID}${rule.code}`,
        grade: rule.grade as Grade,
        message: `우리 의원이 정한 상병(${rule.dx.join(' · ')}) 가운데 하나가 있어야 해요. 환자에게 실제로 있는 상병일 때만 넣으세요.`,
        detail: detail.filter(Boolean).join(' · '),
        basis: [OWN_BASIS],
        dxNeed: { codes: [rule.code], dx: rule.dx, name: rxLabel(found.map((line) => line.name)) },
        ...(suggest ? { dxPicks: suggest(rx, rule.dx) } : {}),
      },
    })
  }
  return { covered, findings, issues }
}
