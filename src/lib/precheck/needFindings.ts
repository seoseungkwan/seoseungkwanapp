import type { CheckGroup, ClaimMonth, DxIssue, DxLink, Finding, Grade, RuleDef, Tables } from '@/types/precheck'
import type { SamDx } from '@/types/sam'
import { readDxLinks, type DxRule } from './dx/recommend'
import { suggestDx } from './dx/suggest'
import { ownVisit, preferredCode, rxLabel, type OwnRule } from './ownDx'
import type { ResultRow } from './rules/engine'
import { createRun, type RoleMap } from './rules/run'
import type { Target } from './rules/types'
import { dxName, hasSubCodes, needMessage, needTitle, samNeeds, type NeedMiss } from './sam/needs'

// 비트 진료에 처방마다 있어야 할 상병 표를 댄다(specs/claim-need-dx) [환자 자료 구역]. 표와 판단은 SAM점검의 needs.ts 그대로다.
// 급여기준(규칙표의 상병 규칙)은 규칙 엔진이 이미 봐서 거기 걸린 처방은 빼고, 설정 '상병 연결표'의 직접 추가 줄에 맞는 처방도 뺀다.
// 병원이 정한 처방별 필요 상병(specs/claim-own-dx, ownDx.ts)이 있는 처방은 그 규칙만 따른다: 표 점검으로 보지 않고, 그 처방에 걸린 필수 상병 규칙(required_dx) 결과를 뺀다

const DX_RULES: readonly string[] = ['required_dx', 'dx_site_match']
const POS = { main: '주', sub: '부', excluded: '배제' } as const

/** 사람이 더한 연결표 줄. 연결표 · 기록 규칙에서 온 줄은 쓰지 않는다. 틀린 연결표는 dxViews가 E-SETTINGS-FAILED로 알린다 */
function staffLinks(links: readonly DxLink[]): DxRule[] {
  try {
    return readDxLinks(links).filter((link) => link.src === 'staff')
  } catch {
    return []
  }
}

const linked = (links: readonly DxRule[], code: string, dx: readonly SamDx[]) =>
  links.some((link) => link.rx === code && dx.some((item) => (link.ex || item.pos !== '배제') && item.code.startsWith(link.dx.toUpperCase().replace(/[.\s*†]/g, ''))))

export type NeedResult = {
  /** 진료 번호 → 더할 경고(표 점검 · 처방별 필요 상병) */
  findings: Map<string, Finding[]>
  groups: CheckGroup[]
  /** 규칙 엔진 결과 가운데 바꿀 것: 필수 상병 규칙 결과에 걸린 처방 · 있어야 할 상병을 싣거나(dxNeed), 처방별 필요 상병이 맡은 처방이면 뺀다(null) */
  changed: Map<Finding, Finding | null>
  /** 진료 번호 → 처방별 필요 상병이 맡은 급여 줄의 비트 코드. 추천 상병 · 상병 확인 칸도 이 처방의 '상병 없음'을 빼야 한다 */
  covered: Map<string, Set<string>>
  /** 진료 번호 → 등급 '추천'인 처방별 필요 상병의 '상병 없음' 줄 */
  issues: Map<string, DxIssue[]>
  /** 자료에 나온 처방 코드(비트 · 보험) → 이름 */
  rxNames: Map<string, string>
}

const prefixesOf = (rule: RuleDef) => {
  const list = (rule.params as { dx_prefixes?: unknown }).dx_prefixes
  return Array.isArray(list) ? list.filter((item): item is string => typeof item === 'string') : []
}

/** rows = 규칙 엔진 결과(runRules). own = 병원이 정한 처방별 필요 상병(ownRules). 진료 번호 → 더할 경고와, 표 줄 · 처방별 규칙마다 한 묶음을 돌려준다 */
export function needFindings(month: ClaimMonth, tables: Tables, rows: readonly ResultRow[], links: readonly DxLink[], roles: RoleMap, own: readonly OwnRule[] = []): NeedResult {
  const findings = new Map<string, Finding[]>()
  const groups = new Map<string, CheckGroup>()
  const changed = new Map<Finding, Finding | null>()
  const covered = new Map<string, Set<string>>()
  const issues = new Map<string, DxIssue[]>()
  const rxNames = new Map<string, string>()
  if (!month.hasDx) return { findings, groups: [], changed, covered, issues, rxNames }
  const run = createRun(month, tables, roles)
  const needs = samNeeds(tables)
  const staff = staffLinks(links)
  /** 진료 번호 → 걸린 급여기준 상병 규칙의 대상 */
  const ruled = new Map<string, (Target | undefined)[]>()
  /** 진료 번호 → 걸린 필수 상병 규칙(required_dx) 결과와 그 판 */
  const required = new Map<string, { finding: Finding; rule: RuleDef }[]>()
  const dateOf = new Map(month.visits.map((visit) => [visit.key, visit.date]))
  for (const { visitKey, finding } of rows) {
    // 고시로 바뀐 규칙은 같은 번호가 여러 판이다. 진료일에 맞는 판(engine.ts가 돌린 판)의 대상을 쓴다
    const date = dateOf.get(visitKey)!
    const rule = tables.rules.rules.find((item) => item.id === finding.ruleId && (!item.effective_from || date >= item.effective_from) && (!item.effective_to || date <= item.effective_to))
    if (rule && DX_RULES.includes(rule.type)) ruled.set(visitKey, [...(ruled.get(visitKey) ?? []), (rule.params as { target?: Target }).target])
    if (rule?.type === 'required_dx') required.set(visitKey, [...(required.get(visitKey) ?? []), { finding, rule }])
  }

  for (const visit of month.visits) {
    const context = run.contextOf(visit)
    for (const line of context.lines) if (line.name) for (const code of [line.code, line.edi]) if (code && !rxNames.has(code)) rxNames.set(code, line.name)
    const dx: SamDx[] = (context.dx ?? []).map((item) => ({ code: item.code, pos: POS[item.pos], name: item.name }))
    // 경고 글의 이름과 넣을 상병(specs/claim-dx-suggest): 이 진료의 비트 상병 이름 → 약 상병표 이름표. 기록은 12개월 상병 추세다
    const bitNames = new Map(dx.flatMap((item) => (item.name ? [[item.code, item.name] as const] : [])))
    const nameOf = (code: string) => bitNames.get(code) ?? dxName(code)
    const suggest = (rx: string[], need: string[]) => suggestDx(rx, need, month.dxTrend, nameOf, hasSubCodes)
    // 급여기준 상병 규칙이 본 줄(대상)은 뺀다. 걸린 글의 코드는 읽지 않는다: 비트 코드는 모양이 제각각이다
    const targets = ruled.get(visit.key) ?? []
    const mine = ownVisit(visit.key, context.lines, dx, own, { nameOf, suggest })
    if (mine.covered.size) covered.set(visit.key, mine.covered)
    if (mine.issues.length) issues.set(visit.key, mine.issues)
    const added: Finding[] = []
    for (const { finding, title } of mine.findings) {
      added.push(finding)
      const group = groups.get(finding.ruleId)
      if (group) group.visitKeys.push(visit.key)
      else groups.set(finding.ruleId, { ruleId: finding.ruleId, title, domain: '처방별 상병', grade: finding.grade, visitKeys: [visit.key], basis: finding.basis })
    }
    // 필수 상병 규칙: 맞는 급여 줄이 모두 처방별 필요 상병의 처방이면 뺀다(AC-15202.1). 아니면 걸린 처방과 있어야 할 상병을 싣는다(AC-15204.1)
    for (const { finding, rule } of required.get(visit.key) ?? []) {
      const target = (rule.params as { target?: Target }).target
      const hit = context.lines.filter((line) => line.benefit && run.matchTarget(line, target))
      const open = hit.filter((line) => !mine.covered.has(line.code))
      if (hit.length && !open.length) changed.set(finding, null)
      // 아직 규칙이 없는 처방만 싣는다: [필요 상병 추가]의 처음 처방이다
      else if (open.length)
        changed.set(finding, {
          ...finding,
          dxNeed: { codes: [...new Set(open.map(preferredCode))], dx: prefixesOf(rule), name: rxLabel(open.map((line) => line.name)) },
          dxPicks: suggest([...new Set(open.map((line) => line.code))], prefixesOf(rule)),
        })
    }

    const misses = new Map<string, NeedMiss & { codes: Set<string>; keys: Set<string>; names: string[] }>()
    for (const line of context.lines) {
      if (!line.benefit || targets.some((target) => run.matchTarget(line, target)) || linked(staff, line.code, dx) || mine.covered.has(line.code)) continue
      const miss = needs.miss(line.edi, dx)
      if (!miss) continue
      const known = misses.get(miss.need.id)
      if (known) {
        known.codes.add(line.code)
        known.keys.add(preferredCode(line))
        known.names.push(line.name)
      } else misses.set(miss.need.id, { ...miss, codes: new Set([line.code]), keys: new Set([preferredCode(line)]), names: [line.name] })
    }
    if (!misses.size) {
      if (added.length) findings.set(visit.key, added)
      continue
    }

    const now = dx
      .filter((item) => item.pos !== '배제')
      .map((item) => `${item.code} ${nameOf(item.code)}`.trim())
      .join(', ')
    findings.set(visit.key, [
      ...added,
      ...[...misses.values()].map(({ need, sure, site, ruledOut, codes, keys, names }): Finding => {
        const ruleId = `상병:${need.id.slice(need.id.indexOf(':') + 1)}`
        const grade: Grade = sure ? '알림' : '참고'
        // 앱이 이름으로 맞춘 표는 고시 번호가 없다. 화면의 '근거:' 줄이 비지 않게 적는다
        const basis = need.basis.map((item) => (item.number ? item : { ...item, number: '심평원 목록 아님' }))
        const group = groups.get(ruleId)
        if (!group) groups.set(ruleId, { ruleId, title: needTitle(need), domain: '처방별 상병', grade, visitKeys: [visit.key], basis })
        else {
          group.visitKeys.push(visit.key)
          if (grade === '알림') group.grade = grade
        }
        const detail = [
          `처방 ${[...codes].join('·')}${rxLabel(names) ? ` ${rxLabel(names)}` : ''}`,
          site,
          `지금 상병 ${now}`,
          sure || !site ? '' : '부위를 알 수 없는 상병이 섞여 있어요',
          ruledOut.length ? `맞는 상병(${ruledOut.join('·')})이 배제된 상병으로만 들어 있어요` : '',
          `있어야 할 상병 ${need.dx.map((item) => `${item.code} ${item.name}`.trim()).join(', ')}`,
        ]
        return {
          visitKey: visit.key,
          ruleId,
          grade,
          message: `${needMessage(need)} 환자에게 실제로 있는 상병일 때만 넣으세요.`,
          detail: detail.filter(Boolean).join(' · '),
          basis,
          dxNeed: { codes: [...keys], dx: need.dx.map((item) => item.code), name: rxLabel(names) },
          dxPicks: suggest([...codes], need.dx.map((item) => item.code)),
        }
      }),
    ])
  }
  return { findings, groups: [...groups.values()], changed, covered, issues, rxNames }
}
