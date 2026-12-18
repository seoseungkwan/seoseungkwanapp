import dxNeeds from './dxNeeds.json'
import { createRun, type Run } from '@/lib/precheck/rules/run'
import type { RuleParams, Target } from '@/lib/precheck/rules/types'
import type { Basis, RuleDef, Tables } from '@/types/precheck'
import type { SamDx, SamNeed, SamSeen } from '@/types/sam'
import { EXAMS } from './exams'
import { toClaimMonth } from './month'
import { hasDx } from './pairs'
import { samNames, samRules } from './rules'
import { SITE_PAIRS, siteFits, siteMiss, siteOf, type SitePair } from './sites'

// 처방마다 있어야 할 상병(REQ-13006) 한 곳 [환자 자료 구역]. 네 군데서 모은다:
// 급여기준 = 점검 규칙표의 상병 규칙 · 허가사항 = 약 상병표(dxNeeds.json) · 부위 = sites.ts · 갈래 = 아래 KINDS와 exams.ts(검사 · 영상)
// 점검(check.ts) · 파일의 처방 목록 · 찾기가 같은 표를 쓴다

type Notice = { title: string; number: string; effective: string; url: string }
type Drug = { key: string; match: string; ko: string; group: string; use: string; dx: string[]; show: string[]; notice: Notice | null; source: { title: string; url: string }; tip: string; narrow?: boolean }
const TABLE = dxNeeds as { names: Record<string, string>; drugs: Drug[] }

/** 상병 앞자리 → 보여 줄 코드와 이름 */
const dxList = (codes: readonly string[]) => [...new Set(codes)].map((code) => ({ code, name: Object.hasOwn(TABLE.names, code) ? TABLE.names[code] : '' }))
/** 이름표에 더 긴 코드가 있는 앞자리(넣을 상병의 '세부 코드로 넣으세요', claim-dx-suggest AC-16101.3) */
const PARENTS = new Set(Object.keys(TABLE.names).flatMap((code) => Array.from({ length: code.length - 1 }, (_, i) => code.slice(0, i + 1))))
export const hasSubCodes = (code: string) => PARENTS.has(code)
/** 상병 코드 → 이름(표에 있는 가장 긴 앞자리) */
export const dxName = (code: string) => [code, code.slice(0, 4), code.slice(0, 3)].map((key) => (Object.hasOwn(TABLE.names, key) ? TABLE.names[key] : '')).find(Boolean) ?? ''
const own = (doc: string): Basis[] => [{ doc, number: '' }]

// ── 허가사항: 약 성분 ─────────────
const DRUGS = TABLE.drugs.map((drug) => {
  const basis: Basis[] = []
  if (drug.notice) basis.push({ doc: drug.notice.title, number: drug.notice.number, effective: drug.notice.effective, url: drug.notice.url })
  basis.push({ doc: drug.source.title, number: '식약처 허가사항', url: drug.source.url })
  const need: SamNeed = { id: `drug:${drug.key}`, name: drug.ko, kind: drug.group, use: drug.use, dx: dxList(drug.show), from: '허가사항', basis }
  const also = dxList(drug.dx.filter((code) => !drug.show.includes(code)))
  if (also.length) need.also = also
  if (drug.tip) need.tip = drug.tip
  if (drug.narrow) need.narrow = true
  return { match: new RegExp(drug.match), prefixes: drug.dx, need }
})
type DrugNeed = (typeof DRUGS)[number]
/** 같은 약이 수백 번 나와서 찾은 것을 적어 둔다(성분 글만, 환자 값 없음) */
const drugByIngredient = new Map<string, DrugNeed | null>()
/** 주성분 글 → 약 상병표 줄. 복합제가 앞에 있어 먼저 맞는 것이 이긴다 */
export function drugOf(ingredient: string): DrugNeed | null {
  const known = drugByIngredient.get(ingredient)
  if (known !== undefined) return known
  const drug = DRUGS.find((item) => item.match.test(ingredient.toLowerCase())) ?? null
  drugByIngredient.set(ingredient, drug)
  return drug
}

// ── 부위 · 갈래: 처방 이름 ─────────────
const SITE_BASIS = own('처방 이름의 부위와 상병의 부위를 맞춘 표(심평원 목록이 아님)')
const SITES = new Map<SitePair, SamNeed>(
  SITE_PAIRS.map((pair) => [pair, { id: `site:${pair.id}`, name: pair.name, kind: '부위', use: `${pair.site} 부위의 상병이 있어야 해요`, dx: dxList(pair.dx), from: '부위', basis: pair.gosi ? [pair.gosi, ...SITE_BASIS] : SITE_BASIS }]),
)

/** soft = 고시에 상병이 없고 쓰임이 넓어 '참고'로 낮춰 알리는 검사 */
type Kind = { codes: string[]; prefixes: string[]; need: SamNeed; soft?: true }
const KIND_BASIS = own('처방 이름에 맞춘 표(심평원 목록이 아님)')
const kind = (id: string, codes: string, name: string, use: string, dx: string, shown = dx): Kind => ({
  codes: codes.split(' '),
  prefixes: dx.split(' '),
  need: { id: `kind:${id}`, name, kind: '갈래', use, dx: dxList(shown.split(' ')), from: '갈래', basis: KIND_BASIS },
})
const KINDS: Kind[] = [
  kind(
    'pt',
    'MM010 MM011 MM012 MM015 MM020 MM070 MM080 MM085 MM090 MM101 MM102',
    '물리치료(온열 · 한냉 · 전기 · 레이저 · 운동)',
    '통증 · 손상 · 마비 같은 근골격이나 신경 상병이 있어야 해요',
    'M S T G I6 I89 B02 R2 R52 Q Z47 Z50 Z98',
    'M S T G5 G8 I6',
  ),
  kind('wound', 'M0111 M0121', '상처 처치(단순 · 염증성)', '상처나 염증 상병이 있어야 해요', 'S T L A B C D E1 I7 I8 K6 M0 M65 M70 M71 M72 M86 N6 Q R02 Z4 Z98', 'S T L I83 E11'),
  // 창상봉합술(자2) 코드는 보건복지부 고시 제2021-277호 목록: S002 · S003 · S0040과 앞 글자 SA · SB · SC
  kind('suture', 'S002 S003 S0040 SA02 SA03 SA040 SB02 SB03 SB040 SC02 SC03 SC040', '창상봉합술', '찢어지거나 벌어진 상처 상병이 있어야 해요', 'S T L A4 B C D E1 I7 I8 M6 M7 M8 Q Z4 Z98', 'S01 S51 S61 S71 S81 S91 T81'),
  kind('foreign', 'M0031', '피부 · 피하조직 · 근육내 이물제거술', '이물이나 상처 상병이 있어야 해요', 'S T L M6 M7 Z4', 'M795 S61 S81 S91 L92'),
  kind('xr-head', 'G11 G20', '머리 · 광대뼈 엑스레이', '머리를 다쳤거나 머리 쪽 증상 상병이 있어야 해요', 'S0 T0 T14 T90 G4 G5 R4 R5 H8 H9 I6 C D F0 J3 K0 M530 M95 Q67', 'S00 S01 S02 S06 S09 R51 R42 G44'),
  kind('xr-jaw', 'G16', '측두하악관절 엑스레이', '턱관절 상병이 있어야 해요', 'K0 S0 T0 G5 G4 R5 M0 M1 M2', 'K076 S03 S02'),
  kind('reduce-rib', 'N0531', '늑골골절 정복술', '갈비뼈 골절 상병이 있어야 해요', 'S22'),
  kind('reduce-arm', 'N0643', '아래팔 골절 정복술', '아래팔 골절 상병이 있어야 해요', 'S52 M80 M84', 'S52 M84'),
  kind('reduce-carpal', 'N0644', '손목뼈 · 발목뼈 골절 정복술', '손목뼈나 발목뼈 골절 상병이 있어야 해요', 'S62 S92 M80 M84', 'S62 S92 M84'),
  kind('reduce-digit', 'N0645', '손 · 발 뼈 골절 정복술', '손이나 발 골절 상병이 있어야 해요', 'S62 S92 M80 M84', 'S62 S92 M84'),
  ...EXAMS.map(({ id, codes, name, use, prefixes, shown, gosi }): Kind => {
    const need: SamNeed = { id: `kind:${id}`, name, kind: '검사 · 영상', use, dx: dxList(shown), from: gosi ? '급여기준' : '갈래', basis: gosi ? [gosi] : KIND_BASIS }
    const also = dxList(prefixes.filter((prefix) => !shown.includes(prefix)))
    if (also.length) need.also = also
    return { codes, prefixes, need, ...(gosi ? {} : { soft: true }) }
  }),
]
const kindOf = (code: string) => KINDS.find((item) => item.codes.some((prefix) => code.startsWith(prefix))) ?? null

// ── 급여기준: 점검 규칙표 ─────────────
/** 규칙 제목은 '무엇이 틀렸나'라서, 찾기 표에서 부를 처방 이름을 따로 둔다 */
const RULE_NAME: Record<string, string> = {
  'LA-26': '뇌신경 차단술(LA232 등)', 'LA-28': '신경차단술 — 부위', 'LA-29': '신경차단술 — 통증 상병', 'IJ-13': '스테로이드 관절 · 건초 주사', 'IJ-14': '건초내주사(KK062)',
  'IJ-17': '관절강내주사(KK090)', 'HY-01': '히알루론산 20 · 25mg 주사', 'HY-03': '1회용 히알루론산 주사', 'HY-16': 'PN · 콜라겐 주사', 'AG-05': '관절조영(HA280)', 'HD-01': '수압팽창술(MM410)',
  'PH-11': '전기자극치료(MM060)', 'PH-13': '이온삼투요법', 'TP-05': '통증유발점 주사(TPI)', 'MN-05': '도수치료', 'ES-02': '체외충격파', 'MR-06': '관절 MRI', 'BM-07': '골밀도검사(처음)',
  'DR-14': '위장약 — 소염진통제와 함께 쓸 때', 'OP-01': '골다공증 치료제', 'OP-07': '칼슘 · 에스트로겐(골다공증)', 'VD-01': '비타민D 검사',
}
/** 상병만으로는 모자라 한 줄 더 적는 것 */
const RULE_TIP: Record<string, string> = { 'MR-06': '류마티스 · 강직척추염 · 결합조직 병과 결핵은 산정특례 대상 환자만 따로 인정돼요. 대상인지 확인해 주세요.' }
type Evidence = { dx_prefixes?: string[]; fracture_dx_prefixes?: string[] }
function ruleNeed(rule: RuleDef): { target: Target; need: SamNeed } | null {
  const p = (rule.params ?? {}) as RuleParams & { target?: Target; dx_prefixes?: string[]; any_evidence?: Evidence; match?: string }
  const dx = p.dx_prefixes ?? p.any_evidence?.dx_prefixes ?? p.any_evidence?.fracture_dx_prefixes ?? []
  const site = rule.type === 'dx_site_match' && p.match === 'any_overlap'
  if (!p.target || !(site || (rule.type === 'required_dx' && dx.length))) return null
  return { target: p.target, need: { id: `rule:${rule.id}`, name: RULE_NAME[rule.id] ?? rule.title, kind: '급여기준', use: site ? '시술한 부위와 같은 부위의 상병이 있어야 해요' : rule.message, dx: dxList(dx), from: '급여기준', basis: rule.basis, ...(RULE_TIP[rule.id] ? { tip: RULE_TIP[rule.id] } : {}) } }
}

/** 명세서 한 장에서 처방 하나가 어긋났는가. sure가 아니면 부위를 알 수 없는 상병이 섞여 있거나(site 있음) 쓰임이 넓은 검사다 */
/** ruledOut: 맞는 상병인데 '배제된 상병'으로만 들어 있는 코드 */
export type NeedMiss = { need: SamNeed; sure: boolean; site: string; ruledOut: string[] }
/** 표(급여기준 빼고)에서 있어야 할 상병이 하나도 없으면 그 줄. 급여기준은 규칙 엔진이 본다 */
export function needMiss(code: string, ingredient: string, dx: readonly SamDx[]): NeedMiss | null {
  if (!dx.some((item) => item.pos !== '배제')) return null
  const ruledOut = (fits: (code: string) => boolean) => dx.filter((item) => item.pos === '배제' && fits(item.code)).map((item) => item.code)
  const site = siteMiss(code, dx)
  if (site) return { need: SITES.get(site.pair)!, sure: site.sure, site: site.pair.site, ruledOut: ruledOut((item) => siteFits(site.pair, item) === true) }
  const found: Omit<Kind, 'codes'> | null = /^\d{9}$/.test(code) ? drugOf(ingredient) : kindOf(code)
  return found && found.prefixes.length > 0 && !hasDx(dx, found.prefixes)
    ? { need: found.need, sure: !found.soft, site: '', ruledOut: ruledOut((item) => found.prefixes.some((prefix) => item.startsWith(prefix))) }
    : null
}

type Line = Parameters<Run['matchTarget']>[0]
export type Needs = ReturnType<typeof samNeeds>
/** 우리 의원이 더한 짝도 같은 모양으로 낸다. 화면이 '실제로 있는 상병일 때만'을 함께 보인다 */
export const pairNeed = (code: string, name: string, dx: readonly string[]): SamNeed => ({
  id: `NEED:${code}`,
  name: name || code,
  kind: '우리 의원 짝',
  use: '우리 의원 기준으로 이 상병이 있어야 해요',
  dx: dx.map((item) => ({ code: item, name: dxName(item) })),
  from: '우리 의원 짝',
  basis: own('우리 의원이 더한 짝'),
})

/** tables.rules는 돌릴 규칙만 남긴 표(samRules)다. car = 자동차보험: 건강보험 급여 얘기를 빼고 본다 */
export function samNeeds(tables: Tables, car = false) {
  const rules = tables.rules.rules.map(ruleNeed).filter((item) => item !== null)
  // 고시로 바뀐 규칙은 같은 번호가 여러 판이다. 뒤의 것이 새 판이다
  const byRule = new Map(rules.map(({ need }) => [need.id.slice(5), need]))
  /** 프레가발린은 이름이 같아도 서방정(주성분코드 끝 ATR)의 급여기준이 더 좁아 이름 뒤에 적어 가른다 */
  const ingredientOf = (code: string) => {
    const [, form, name] = Object.hasOwn(tables.drugInfo.map, code) ? tables.drugInfo.map[code].map((item) => String(item ?? '')) : ['', '', '']
    return /^pregabalin /i.test(name) && form.endsWith('ATR') ? `${name} 서방` : name
  }
  return {
    /** 명세서의 처방 하나가 어긋났는가 */
    miss(code: string, dx: readonly SamDx[]): NeedMiss | null {
      const found = needMiss(code, ingredientOf(code), dx)
      if (!found || !car) return found
      if (found.need.narrow) return null
      const { tip, ...need } = found.need
      return tip ? { ...found, need: { ...need, id: `${need.id}:car`, name: `${need.name}(자동차보험)` } } : found
    },
    ofRule: (id: string) => byRule.get(id),
    /** 처방 한 줄에 있어야 할 상병들(급여기준 먼저) */
    of(run: Run, line: Line, code: string): SamNeed[] {
      const list = rules.filter(({ target }) => run.matchTarget(line, target)).map(({ need }) => byRule.get(need.id.slice(5))!)
      const site = siteOf(code)
      if (site) list.push(SITES.get(site)!)
      const other = /^\d{9}$/.test(code) ? drugOf(ingredientOf(code)) : kindOf(code)
      if (other) list.push(other.need)
      return [...new Set(list)]
    },
    all: [...byRule.values(), ...SITES.values(), ...KINDS.map((item) => item.need), ...DRUGS.map((item) => item.need)],
  }
}

/** 표에 걸린 묶음의 제목 · 까닭 글. SAM점검과 청구메모 점검(needFindings.ts)이 같이 쓴다 */
export const needTitle = (need: SamNeed) => (need.from === '허가사항' ? `${need.name} — ${need.narrow ? '급여기준' : '쓰임'}에 맞는 상병이 없음` : `${need.name}에 맞는 상병이 없음`)
export const needMessage = (need: SamNeed) =>
  need.narrow
    ? `급여되는 쓰임(${need.use})에 맞는 상병이 주상병 · 부상병 어디에도 없어요. 빠진 상병이 있는지, 전액 본인부담으로 할 처방인지 확인해 주세요.`
    : need.from === '허가사항'
      ? `이 약의 쓰임(${need.use})에 맞는 상병이 주상병 · 부상병 어디에도 없어요. 빠진 상병이 있는지, 처방이 맞는지 확인해 주세요.`
      : `${need.use}. 주상병 · 부상병 어디에도 없으니 빠진 상병이 있는지, 처방 코드가 맞는지 확인해 주세요.`

/** 진찰료 · 관리료처럼 상병을 따지지 않는 기본진료료 */
const BASIC_FEE = /^A[A-Z]\d/
/** 파일에 나온 처방 세기(AC-13006.7). 많이 나온 차례. 환자 값은 없다 */
export function countSeen(seen: Map<string, SamSeen>, code: string, name: string, needs: () => SamNeed[]) {
  if (BASIC_FEE.test(code)) return
  const known = seen.get(code)
  if (known) known.n++
  else seen.set(code, { code, name, n: 1, needs: needs() })
}

const plain = (value: string) => value.toLowerCase().replace(/[\s·()]+/g, '')
/** '처방별 상병'에서 찾기(AC-13006.6). 빈 글이면 모두. 처방 코드면 그 처방에 걸리는 것, 아니면 이름 · 쓰임 · 상병에 글이 든 것 */
export function findNeeds(tables: Tables, query: string): SamNeed[] {
  const part: Tables = { ...tables, rules: samRules(tables.rules, false).file }
  const needs = samNeeds(part)
  const code = query.trim().toUpperCase()
  if (/^(?:[A-Z]{1,2}\d{3,}[A-Z0-9]*|\d{9})$/.test(code)) {
    const claim = { key: '1', no: '00001', kind: '건강보험' as const, who: '1', name: '', date: '2026-01-02', dx: [], items: [{ code, qty: 1, amt: 0, full: false, out: false }], memos: [] }
    const { month } = toClaimMonth([{ kind: '건강보험', institution: '', claims: [claim] }], samNames(tables))
    const run = createRun(month, part)
    const found = needs.of(run, run.contextOf(month.visits[0]).lines[0], code)
    if (found.length) return found
  }
  const word = plain(query)
  return needs.all.filter((need) => !word || plain([need.name, need.kind, need.use, need.tip ?? '', need.id.replace(/^\w+:/, ''), ...need.dx.map((item) => item.code + item.name)].join('|')).includes(word))
}
