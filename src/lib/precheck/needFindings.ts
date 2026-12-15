import type { CheckGroup, ClaimMonth, DxLink, Finding, Grade, Tables } from '@/types/precheck'
import type { SamDx } from '@/types/sam'
import { readDxLinks, type DxRule } from './dx/recommend'
import type { ResultRow } from './rules/engine'
import { createRun, type RoleMap } from './rules/run'
import type { Target } from './rules/types'
import { needMessage, needTitle, samNeeds, type NeedMiss } from './sam/needs'

// 비트 진료에 처방마다 있어야 할 상병 표를 댄다(specs/claim-need-dx) [환자 자료 구역]. 표와 판단은 SAM점검의 needs.ts 그대로다.
// 급여기준(규칙표의 상병 규칙)은 규칙 엔진이 이미 봐서 거기 걸린 처방은 빼고, 설정 '상병 연결표'의 직접 추가 줄에 맞는 처방도 뺀다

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

/** rows = 규칙 엔진 결과(runRules). 진료 번호 → 더할 경고와, 표 줄마다 한 묶음을 돌려준다 */
export function needFindings(month: ClaimMonth, tables: Tables, rows: readonly ResultRow[], links: readonly DxLink[], roles: RoleMap): { findings: Map<string, Finding[]>; groups: CheckGroup[] } {
  const findings = new Map<string, Finding[]>()
  const groups = new Map<string, CheckGroup>()
  if (!month.hasDx) return { findings, groups: [] }
  const run = createRun(month, tables, roles)
  const needs = samNeeds(tables)
  const staff = staffLinks(links)
  /** 진료 번호 → 걸린 급여기준 상병 규칙의 대상 */
  const ruled = new Map<string, (Target | undefined)[]>()
  const dateOf = new Map(month.visits.map((visit) => [visit.key, visit.date]))
  for (const { visitKey, finding } of rows) {
    // 고시로 바뀐 규칙은 같은 번호가 여러 판이다. 진료일에 맞는 판(engine.ts가 돌린 판)의 대상을 쓴다
    const date = dateOf.get(visitKey)!
    const rule = tables.rules.rules.find((item) => item.id === finding.ruleId && (!item.effective_from || date >= item.effective_from) && (!item.effective_to || date <= item.effective_to))
    if (rule && DX_RULES.includes(rule.type)) ruled.set(visitKey, [...(ruled.get(visitKey) ?? []), (rule.params as { target?: Target }).target])
  }

  for (const visit of month.visits) {
    const context = run.contextOf(visit)
    const dx: SamDx[] = (context.dx ?? []).map((item) => ({ code: item.code, pos: POS[item.pos] }))
    // 급여기준 상병 규칙이 본 줄(대상)은 뺀다. 걸린 글의 코드는 읽지 않는다: 비트 코드는 모양이 제각각이다
    const targets = ruled.get(visit.key) ?? []

    const misses = new Map<string, NeedMiss & { codes: Set<string> }>()
    for (const line of context.lines) {
      if (!line.benefit || targets.some((target) => run.matchTarget(line, target)) || linked(staff, line.code, dx)) continue
      const miss = needs.miss(line.edi, dx)
      if (!miss) continue
      const known = misses.get(miss.need.id)
      if (known) known.codes.add(line.code)
      else misses.set(miss.need.id, { ...miss, codes: new Set([line.code]) })
    }
    if (!misses.size) continue

    const now = dx.filter((item) => item.pos !== '배제').map((item) => item.code)
    findings.set(
      visit.key,
      [...misses.values()].map(({ need, sure, site, ruledOut, codes }) => {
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
          `처방 ${[...codes].join('·')}`,
          site,
          `지금 상병 ${now.join(' · ')}`,
          sure || !site ? '' : '부위를 알 수 없는 상병이 섞여 있어요',
          ruledOut.length ? `맞는 상병(${ruledOut.join('·')})이 배제된 상병으로만 들어 있어요` : '',
          `있어야 할 상병 ${need.dx.map((item) => `${item.code} ${item.name}`.trim()).join(', ')}`,
        ]
        return { visitKey: visit.key, ruleId, grade, message: `${needMessage(need)} 환자에게 실제로 있는 상병일 때만 넣으세요.`, detail: detail.filter(Boolean).join(' · '), basis }
      }),
    )
  }
  return { findings, groups: [...groups.values()] }
}
