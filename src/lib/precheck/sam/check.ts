import { runRules } from '@/lib/precheck/rules/engine'
import { createRun } from '@/lib/precheck/rules/run'
import type { RuleParams, Target } from '@/lib/precheck/rules/types'
import type { Basis, Finding, Grade, RuleDef, RuleSettings, Tables } from '@/types/precheck'
import type { SamClaim, SamFile, SamGroup, SamHit, SamKind, SamResult, SamSeen, SamSettings } from '@/types/sam'
import { toClaimMonth } from './month'
import { ownUltrasound } from './exams'
import { countSeen, dxName, pairNeed, samNeeds, type NeedMiss } from './needs'
import { codeFits, isOkPair, missingNeeds, pastCuts } from './pairs'
import { needsSite, samNames, samRules } from './rules'
import { siteOf } from './sites'

// 청구 파일 점검(REQ-13002) [환자 자료 구역]. 기존 규칙 엔진(runRules)을 그대로 부르고, 청구 파일이라서 달라지는 것만 여기서 다듬는다:
// 부위를 모르면 등급을 낮추고, U항은 파일에서 이미 확인됐고, 걸린 줄의 금액을 붙인다. 그 위에 처방별 상병(needs.ts) · 병원 짝 · 깎인 처방을 더한다

const GRADES: readonly Grade[] = ['확인필요', '알림', '참고']
const KINDS: readonly SamKind[] = ['건강보험', '의료급여', '자동차보험']
const U_NOTE = ' · 청구 파일에서 U항 처리 확인'
const SITE_NOTE = '같은 부위인지 확인하세요'
/** 상병 짝을 보는 규칙. 병원이 '이 상병이면 괜찮음'으로 더한 처방은 여기서 빠진다 */
/** MRI를 또 찍었는지 보는 규칙(척추 · 관절) */
const MRI_AGAIN: readonly string[] = ['MR-03', 'MR-07']
const DX_RULES: readonly string[] = ['required_dx', 'dx_site_match']
/** 규칙표의 부위 열쇠(regions.chart_site_map) → 화면에 쓰는 말 */
const SITE_KO: Record<string, string> = {
  knee: '무릎', shoulder: '어깨', hip: '고관절', ankle: '발목', elbow: '팔꿈치', wrist: '손목', hand_finger: '손', foot_toe: '발', tmj: '턱관절',
  cervical: '경추', thoracic: '흉추', lumbar: '요추', sacral_si: '천장관절',
}
const SITE_KEYS = new RegExp(`\\b(?:${Object.keys(SITE_KO).join('|')})\\b`, 'g')
const own = (doc: string): Basis[] => [{ doc, number: '' }]
const SPLINT = /^T6(?:0|15)/

type Draft = Omit<SamGroup, 'amt' | 'grade'>
type Add = (group: Omit<Draft, 'hits'>, claim: SamClaim, hit: { grade: Grade; detail: string; codes: string[] }) => void

const gradeFixed = (settings: RuleSettings, id: string): Grade | undefined =>
  Array.isArray(settings.grade) ? (settings.grade as [string, Grade][]).find(([key]) => key === id)?.[1] : settings.grade[id]

/** 걸린 글(codesText)에 나온 처방 코드 */
function codesIn(detail: string, claim: SamClaim): string[] {
  const words = new Set(detail.match(/[A-Z]{1,2}\d{3,}[A-Z0-9]*|\d{9}/g) ?? [])
  return unique(claim.items.map((item) => item.code).filter((code) => words.has(code) || (code.length > 5 && words.has(code.slice(0, 5)))))
}
const unique = (codes: string[]) => [...new Set(codes)]

function checkPart(files: SamFile[], car: boolean, tables: Tables, settings: RuleSettings, sam: SamSettings, nameOf: (code: string) => string, seen: Map<string, SamSeen>, add: Add) {
  const { month, claims, repeated } = toClaimMonth(files, nameOf)
  const rules = samRules(tables.rules, car)
  const ruleTables: Tables = { ...tables, rules: rules.file }
  const run = createRun(month, ruleTables)
  const needs = samNeeds(ruleTables, car)
  const siteKnown = month.visits.map((visit) => {
    const { sites, joints, levels } = run.C.parseChart(visit.lines.join('\n'))
    return sites.size + joints.size + levels.size > 0
  })
  // 지난 기록과 견주는 규칙은 그 사람의 명세서마다 부위가 적혀 있어야 같은 부위인지 안다
  const unknownPeople = new Set(month.visits.filter((_, i) => !siteKnown[i]).map((visit) => visit.chart))
  // 고시로 바뀐 규칙은 같은 번호가 여러 판이다. 걸린 글이 나온 판을 쓴다
  const ruleOf = (finding: Finding) => {
    const versions = rules.file.rules.filter((rule) => rule.id === finding.ruleId)
    return versions.find((rule) => finding.message.startsWith(rule.message)) ?? versions[0]
  }

  const polish = (finding: Finding, rule: RuleDef, index: number) => {
    const claim = claims[index]
    const params = (rule.params ?? {}) as RuleParams & { target?: Target; fee_code_claimed?: string }
    const fixed = gradeFixed(settings, rule.id)
    let { grade, message } = finding
    if (message.includes(U_NOTE)) {
      message = message.replace(U_NOTE, '')
      if (!fixed && !message.includes('부위가 여러 곳')) grade = rule.grade
    }
    const notes = [finding.detail, message.startsWith(rule.message) ? message.slice(rule.message.length) : message]
    const past = ['interval', 'count_window', 'episode_period'].includes(rule.type)
    if (needsSite(rule) && (past ? unknownPeople.has(month.visits[index].chart) : !siteKnown[index])) {
      if (!fixed && grade === '확인필요') grade = '알림'
      notes.push(SITE_NOTE)
    }
    const detail = notes
      .map((note) => note.replace(/^[\s·]+/, '').replaceAll('차트', '특정내역').replace(SITE_KEYS, (key) => SITE_KO[key]).trim())
      .filter(Boolean)
      .join(' · ')
    let codes = rule.type === 'dx_master' || rule.id === 'DX-06' ? [] : codesIn(finding.detail, claim)
    if (!codes.length && params.target) {
      const lines = run.contextOf(month.visits[index]).lines
      codes = unique(claim.items.filter((_, i) => run.matchTarget(lines[i], params.target)).map((item) => item.code))
    }
    const fee = params.fee_code_claimed
    if (!codes.length && fee) codes = unique(claim.items.map((item) => item.code).filter((code) => codeFits(code, fee)))
    return { grade, detail, codes }
  }

  /** 이 사람이 그날까지 같은 부위 MRI를 찍은 명세서 수. 규칙 엔진은 척추끼리 · 관절끼리 부위를 가리지 않고 센다(AC-13006.14) */
  const sameMri = (index: number, code: string) => {
    const pair = siteOf(code)
    const { chart, date } = month.visits[index]
    return claims.filter((claim, i) => month.visits[i].chart === chart && claim.date <= date && claim.items.some((item) => pair !== null && siteOf(item.code) === pair)).length
  }
  /** 급여기준 규칙이 상병 때문에 이미 건 처방(명세서 차례 → 코드) */
  const ruled = new Map<number, string[]>()
  for (const { visitKey, finding } of runRules(month, ruleTables, settings).rows) {
    const index = Number(visitKey)
    const claim = claims[index]
    const rule = ruleOf(finding)
    if (!rule) continue
    const hit = polish(finding, rule, index)
    if (rule.id === 'US-01' && hit.codes.some(ownUltrasound)) {
      hit.codes = hit.codes.filter((code) => !ownUltrasound(code))
      if (!hit.codes.length) continue
      hit.detail = `${hit.codes.join('·')} · ${finding.message}`
    }
    if (MRI_AGAIN.includes(rule.id) && !hit.codes.some((code) => sameMri(index, code) > 1)) continue
    if (DX_RULES.includes(rule.type) && hit.codes.length) {
      ruled.set(index, [...(ruled.get(index) ?? []), ...hit.codes])
      hit.codes = hit.codes.filter((code) => !isOkPair(sam.pairs, code, claim.dx))
      if (!hit.codes.length) continue
    }
    add({ id: rule.id, title: rule.title, message: rule.message, basis: rule.basis, need: needs.ofRule(rule.id) }, claim, hit)
  }

  const night = tables.rules.rules.find((rule) => rule.id === 'CL-05')
  const nightOn = night && !settings.off.includes('CL-05')
  claims.forEach((claim, index) => {
    const codes = unique(claim.items.map((item) => item.code))
    const dxText = claim.dx.filter((item) => item.pos !== '배제').map((item) => item.code).join(' · ')

    const lines = run.contextOf(month.visits[index]).lines
    claim.items.forEach((item, i) => countSeen(seen, item.code, nameOf(item.code), () => needs.of(run, lines[i], item.code)))

    // 처방별 상병(REQ-13006). 같은 표에 걸린 처방은 한 줄로 모은다. 전액 본인부담 줄은 심사 대상이 아니라 뺀다
    const misses = new Map<string, NeedMiss & { codes: string[] }>()
    for (const code of unique(claim.items.filter((item) => !item.full).map((item) => item.code))) {
      if (ruled.get(index)?.includes(code) || isOkPair(sam.pairs, code, claim.dx)) continue
      const miss = needs.miss(code, claim.dx)
      if (!miss) continue
      const known = misses.get(miss.need.id)
      if (known) known.codes.push(code)
      else misses.set(miss.need.id, { ...miss, codes: [code] })
    }
    for (const { need, sure, site, ruledOut, codes: missed } of misses.values()) {
      const drug = need.from === '허가사항'
      add(
        {
          id: need.id,
          title: drug ? `${need.name} — ${need.narrow ? '급여기준' : '쓰임'}에 맞는 상병이 없음` : `${need.name}에 맞는 상병이 없음`,
          message: need.narrow
            ? `급여되는 쓰임(${need.use})에 맞는 상병이 주상병 · 부상병 어디에도 없어요. 빠진 상병이 있는지, 전액 본인부담으로 할 처방인지 확인해 주세요.`
            : drug
              ? `이 약의 쓰임(${need.use})에 맞는 상병이 주상병 · 부상병 어디에도 없어요. 빠진 상병이 있는지, 처방이 맞는지 확인해 주세요.`
              : `${need.use}. 주상병 · 부상병 어디에도 없으니 빠진 상병이 있는지, 처방 코드가 맞는지 확인해 주세요.`,
          basis: need.basis,
          need,
        },
        claim,
        { grade: sure ? '알림' : '참고', detail: [missed.join('·'), site, `상병 ${dxText}`, sure || !site ? '' : '부위를 알 수 없는 상병이 섞여 있어요', ruledOut.length ? `맞는 상병(${ruledOut.join('·')})이 배제된 상병으로만 들어 있어요` : ''].filter(Boolean).join(' · '), codes: missed },
      )
    }

    // 산정코드 세 자리 가운데 둘째 자리 1 야간 · 5 공휴(2026 재점검 항목). 응급 사유가 특정내역에 있으면 뺀다
    const late = nightOn ? codes.filter((code) => SPLINT.test(code) && /^.{5}\d[15]\d$/.test(code)) : []
    if (night && late.length && run.C.keyTest((night.params as { unless_chart_regex_key?: string }).unless_chart_regex_key, month.visits[index].lines.join('\n')) !== true) {
      add({ id: night.id, title: night.title, message: night.message, basis: night.basis }, claim, { grade: gradeFixed(settings, night.id) ?? night.grade, detail: late.join('·'), codes: late })
    }

    for (const need of missingNeeds(sam.pairs, codes, claim.dx)) {
      const name = nameOf(need.code)
      add(
        { id: `NEED:${need.code}`, title: `${need.code}${name ? ` ${name}` : ''}에 있어야 할 상병이 없음`, message: `우리 의원 기준으로 이 처방에는 ${need.dx.join(' · ')} 가운데 하나가 있어야 해요. 빠진 상병이 있는지, 처방이 맞는지 확인해 주세요.`, basis: own('우리 의원이 더한 짝'), need: pairNeed(need.code, name, need.dx) },
        claim,
        { grade: '확인필요', detail: `상병 ${dxText || '없음'}`, codes: codes.filter((code) => codeFits(code, need.code)) },
      )
    }

    const cuts = pastCuts(sam.cuts, codes, claim.dx)
    for (const code of unique(cuts.map((cut) => cut.code))) {
      const same = cuts.filter((cut) => cut.code === code)
      const name = nameOf(code)
      const known = same.filter((cut) => cut.dx3)
      const reasons = unique((known.length ? known : same).map((cut) => `${cut.dx3 ? `${cut.dx3} · ` : ''}${cut.reason || '까닭 안 적힘'} · ${cut.n}건`))
      add(
        { id: `CUT:${code}`, title: `${code}${name ? ` ${name}` : ''} — 지난 통보서에서 깎인 처방`, message: '같은 처방이 지난 심사에서 깎였어요. 깎인 까닭을 보고 이번에도 같은지 확인해 주세요.', basis: own('우리 의원 심사 통보서') },
        claim,
        { grade: known.length ? '알림' : '참고', detail: `지난번: ${reasons.join(' / ')}`, codes: codes.filter((item) => codeFits(item, code)) },
      )
    }
  })
  return { claims, repeated, rules }
}

export function checkSam(files: readonly SamFile[], tables: Tables, settings: RuleSettings, sam: SamSettings): SamResult {
  const nameOf = samNames(tables)
  const groups = new Map<string, Draft>()
  const views: SamResult['claims'] = {}
  const all: SamClaim[] = []
  const seen = new Map<string, SamSeen>()
  // 올린 파일 안 차례. 다시 점검해도 같은 명세서는 같은 열쇠라 화면의 [확인함]이 남는다
  const order = new Map(files.flatMap((file) => file.claims).map((claim, index) => [claim, index + 1]))
  let repeated = 0
  let rules = { used: 0, skipped: 0 }

  // 자동차보험은 규칙이 다르고 지난 기록도 섞지 않는다(AC-13002.8)
  for (const car of [false, true]) {
    const part = files.filter((file) => (file.kind === '자동차보험') === car)
    if (!part.length) continue
    const add: Add = (group, claim, hit) => {
      const key = `n${order.get(claim)}`
      views[key] ??= {
        key,
        no: claim.no,
        kind: claim.kind,
        name: claim.name,
        date: claim.date,
        dx: claim.dx.map((item) => ({ ...item, name: dxName(item.code) })),
        items: claim.items.map((item) => ({ ...item, name: nameOf(item.code) })),
        memos: claim.memos,
      }
      const draft = groups.get(group.id) ?? { ...group, hits: [] }
      groups.set(group.id, draft)
      const amt = claim.items.filter((item) => hit.codes.includes(item.code)).reduce((sum, item) => sum + item.amt, 0)
      draft.hits.push({ claim: key, ...hit, amt })
    }
    const done = checkPart(part, car, tables, settings, sam, nameOf, seen, add)
    all.push(...done.claims)
    repeated += done.repeated
    if (!rules.used) rules = { used: done.rules.used, skipped: done.rules.skipped }
  }

  const rank = (grade: Grade) => GRADES.indexOf(grade)
  const byWeight = (a: SamHit, b: SamHit) => rank(a.grade) - rank(b.grade) || b.amt - a.amt
  return {
    files: files.map((file) => {
      const dates = file.claims.map((claim) => claim.date).sort()
      const short = file.said !== undefined && file.said > file.claims.length
      return { kind: file.kind, claims: file.claims.length, from: dates[0], to: dates[dates.length - 1], ...(short ? { said: file.said } : {}) }
    }),
    kinds: KINDS.flatMap((kind) => {
      const list = all.filter((claim) => claim.kind === kind)
      return list.length ? [{ kind, claims: list.length, amt: list.reduce((sum, claim) => sum + claim.items.reduce((n, item) => n + (item.full ? 0 : item.amt), 0), 0) }] : []
    }),
    claims: views,
    groups: [...groups.values()]
      .map((group): SamGroup => {
        const hits = [...group.hits].sort(byWeight)
        return { ...group, hits, grade: hits[0].grade, amt: hits.reduce((sum, hit) => sum + hit.amt, 0) }
      })
      .sort((a, b) => rank(a.grade) - rank(b.grade) || b.amt - a.amt || a.id.localeCompare(b.id)),
    seen: [...seen.values()].sort((a, b) => b.n - a.n || a.code.localeCompare(b.code)),
    rules,
    repeated,
  }
}
