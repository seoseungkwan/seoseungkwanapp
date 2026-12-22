import { drugRoles, type DrugRole } from '@/lib/precheck/drugRoles'
import { applyLearned, learnLines, lineSlots, literalSlots, LEARN_REGIONS, regionLabel, slotWords, toPattern, type AutoLearnInput, type LearnContext, type LearnDraftLine, type LearnSkip, type LineOrigin, type SlotKey, type SlotWords } from '@/lib/precheck/memo/learn'
import { activeGap } from '@/lib/precheck/memo/lineGap'
import type { LearnRule, LearnWhen, LineFact, MemoCode, MemoVisit, Phrases } from '@/lib/precheck/memo/types'
import type { ValueKind } from '@/types/memoAuto'
import type { ClaimMonth, FirstLearnBit, FirstLearnKind, LearnedTag, Tables, Visit, VisitMemo } from '@/types/precheck'

// 청구 메모 학습의 Worker 쪽 셈(specs/claim-learn design.md 4·5·5-1·7절) [환자 자료 구역]. 순수 함수만 있다: 메시지를 받고 보내는 것은 jobs.ts다.
// 학습은 엔진 글 위에 덧씌운다. 엔진 글·학습 글·출처는 진료마다 Worker 메모리에만 있다

/**
 * 그 병원 문구의 학습 재료: 학습 목록·바뀌는 칸 글자·줄 모드·코드 사전 찾기.
 * autoLearn = 고친 메모를 저절로 학습하나(memoRules.autoLearn, 칸이 없거나 true면 켬, claim-memo-tune REQ-9415)
 */
export type LearnSetup = { phrases: Phrases; rules: readonly LearnRule[]; words: SlotWords; lineJoin: string | undefined; autoLearn: boolean; codeInfo(code: string): MemoCode | null }
/**
 * 한 진료의 덧씌우기 결과. engine = 엔진 글(fullText), text·used·origins = 학습을 덧씌운 글·쓴 학습·줄 출처(쓸 수 없는 진료도 셈은 해 둔다: 학습 글로 완료했는지 알려고),
 * eligible = 학습을 메모 글에 쓰는 진료인가(완료하지 않았고 비트 메모가 없다, AC-9302.5)
 */
export type VisitLearn = { visit: MemoVisit; engine: string; text: string; used: string[]; origins: LineOrigin[]; eligible: boolean }

/** 학습 조건 처방 코드 모양(phrases.ts validCode와 같은 글자·길이, 대문자) */
const CODE_SHAPE = /^[\p{L}\p{N} !._+*(),/-]{1,40}$/u // 다른 의원 비트 처방 코드는 !로 시작하기도 한다(claim-code-chars AC-10203.3)
const KIND_KEY_MAX = 120
/** 처음 학습 종류마다 보일 비트 메모 모양 수(first-learn-bit AC-9921.3) */
const FIRST_BIT_SHAPES = 3

export function learnSetup(phrases: Phrases): LearnSetup {
  const deleted = new Set(phrases.CODEMAP_DEL ?? [])
  const codemap = phrases.CODEMAP ?? {}
  return {
    phrases,
    rules: Array.isArray(phrases.learned) ? phrases.learned : [],
    words: slotWords(phrases),
    lineJoin: phrases.TPL.lineJoin,
    autoLearn: phrases.memoRules?.autoLearn !== false,
    // 원본 cm과 같은 찾기: 글자 그대로 → 대문자 → 소문자. 지운 코드는 없는 코드다
    codeInfo(code) {
      for (const key of [code, code.toUpperCase(), code.toLowerCase()]) if (Object.hasOwn(codemap, key) && !deleted.has(key)) return codemap[key]
      return null
    },
  }
}

/** 그 진료의 처방 코드(대문자, 처방 차례, 겹침 없음): 시술(CODEMAP k proc)과 그 밖 */
export function visitCodes(visit: Visit, setup: LearnSetup): { codes: string[]; withCodes: string[] } {
  const codes: string[] = []
  const withCodes: string[] = []
  for (const line of visit.rx) {
    const code = line.code.trim().toUpperCase()
    if (!CODE_SHAPE.test(code) || codes.includes(code) || withCodes.includes(code)) continue
    ;(setup.codeInfo(line.code)?.k === 'proc' ? codes : withCodes).push(code)
  }
  return { codes, withCodes }
}

/** 그 진료의 부위 키(학습 조건으로 쓰는 키만, 나온 차례): 메모 분석의 부위 조각. 목+어깨 묶음(cx_sh)은 둘 다 */
export function visitRegions(visit: MemoVisit): string[] {
  const keys: string[] = []
  const add = (key: string) => {
    if (LEARN_REGIONS.includes(key) && !keys.includes(key)) keys.push(key)
  }
  for (const part of visit.memos) {
    if (part.rg === 'cx_sh') ['cervical', 'shoulder'].forEach(add)
    else add(part.rg)
    for (const sub of part.sub ?? []) add(sub.rg)
  }
  return keys
}

/** 저절로 학습의 조건(design.md 5-1절): 처방 코드(그 진료 시술 코드) + 부위(그 진료 부위), 나머지 칸은 비운다 */
export function learnWhenOf(visit: MemoVisit, setup: LearnSetup): LearnWhen {
  return { codes: visitCodes(visit, setup).codes, regions: visitRegions(visit), chartWords: [], withCodes: [], doctors: [] }
}

/** 덧씌우기에 더 넘기는 값(claim-memo-tune design.md 6-2): 엔진 글의 줄 정보(엔진 lineFacts)·오늘(한국 날짜) */
export type OverlayExtra = { facts?: readonly LineFact[]; today?: string }

/** 덧씌울 때 보는 그 진료의 값(design.md 4절). codes는 그 진료의 모든 처방 코드. 줄 정보·오늘은 있을 때만 싣는다(줄 조건 학습·90일 쉼, claim-memo-tune AC-9405.2·AC-9406.4) */
export function learnContext(visit: MemoVisit, setup: LearnSetup, extra: OverlayExtra = {}): LearnContext {
  return {
    codes: new Set(visit.rx.map((line) => line.code.toUpperCase())),
    regions: new Set(visitRegions(visit)),
    chartText: visit.lines.join('\n'),
    doctors: visit.doctors ?? [],
    words: setup.words,
    ...(extra.facts ? { facts: extra.facts } : {}),
    ...(extra.today ? { today: extra.today } : {}),
    lineGap: activeGap(setup.phrases.TPL),
  }
}

/** 켜진 줄 조건 학습(when.line)이 있나: 없으면 덧씌우기에 줄 정보가 필요 없다(엔진 글을 한 번 더 만들지 않게) */
export const needsFacts = (setup: LearnSetup) => setup.rules.some((rule) => rule.on && rule.when?.line === true)

/** 학습을 메모 글에 쓰는 진료인가(AC-9302.5): 완료(복사·입력)하지 않았고 비트 메모가 없다 */
export const learnEligible = (visit: Visit, finished: ReadonlySet<string> | undefined) => !finished?.has(visit.key) && !visit.memosInBit.some((memo) => memo.trim() !== '')

/** 한 진료의 덧씌우기(design.md 4절, claim-memo-tune 6-2: 줄 정보·오늘). 학습이 없으면 엔진 글 그대로다 */
export function overlayVisit(visit: MemoVisit, engine: string, setup: LearnSetup, eligible: boolean, extra: OverlayExtra = {}): VisitLearn {
  const result = applyLearned(engine, setup.rules, learnContext(visit, setup, extra), setup.lineJoin, 'origins')
  return { visit, engine, text: result.text, used: result.used, origins: result.origins, eligible }
}

/** 이 메모에 학습이 쓰였나: 학습이 쓰인 글이 그대로 보이고 사람이 고친 글이 아니다(AC-9302.6·AC-9318.1) */
export const usesLearning = (learn: VisitLearn | undefined, shown: string, drafted: boolean): learn is VisitLearn => !!learn && learn.used.length > 0 && !drafted && shown === learn.text

/** 쓰인 학습의 꼬리표(쓴 차례). 목록에 없는 번호는 뺀다 */
export function learnedTags(used: readonly string[], rules: readonly LearnRule[]): LearnedTag[] {
  return used.flatMap((id) => {
    const rule = rules.find((item) => item.id === id)
    return rule ? [{ id, name: rule.name, left: rule.left }] : []
  })
}

/**
 * 보이던 글의 줄 출처(design.md 5-1절 '보이던 글'): 학습 글 그대로면 그 출처, 아니면 줄마다 학습 글·엔진 글의 같은 줄을 찾는다.
 * 못 찾은 줄(사람이 전에 고친 줄)은 바탕 엔진 줄이 없다
 */
export function shownOrigins(shown: string, learn: VisitLearn): LineOrigin[] {
  if (shown === learn.text) return learn.origins
  const pools: LineOrigin[][] = [learn.origins, learn.engine.split('\n').map((line) => ({ line, engine: line, rule: null }))]
  const cursors = pools.map(() => 0)
  return shown.split('\n').map((line) => {
    const key = line.trim()
    // 빈 줄은 찾지 않는다: 고친 글과 지금 메모의 빈 줄 수가 달라도 그 뒤 줄이 제 출처를 찾게(memo-blank-line AC-18703.1)
    if (!key) return { line, engine: '', rule: null }
    for (const [p, pool] of pools.entries()) {
      for (let i = cursors[p]; i < pool.length; i++) {
        if (pool[i].line.trim() !== key) continue
        cursors[p] = i + 1
        return { ...pool[i], line }
      }
    }
    return { line, engine: null, rule: null }
  })
}

/** 그 진료의 환자 이름·차트번호(앞 0을 뺀 것도): 학습에 저장하면 안 되는 글(AC-9301.5) */
export function forbiddenOf(visit: Visit): string[] {
  return [...new Set([visit.name, visit.chart, visit.chart.replace(/^0+(?=\d)/, '')].map((value) => value.trim()).filter((value) => value.length >= 2))]
}

/**
 * 그 진료 약 이름·표기(claim-memo-tune AC-9404.4: 넣으면 학습하지 않는다). 처방의 약 줄(코드 사전 k drug)마다 사전 이름·보이는 이름·비트 이름·처방 이름과
 * 그 약의 시술별 표기(procedureDrugs label). 겹침은 한 번
 */
export function visitDrugs(visit: Visit, setup: LearnSetup): string[] {
  const names = new Set<string>()
  const add = (value: unknown) => {
    if (typeof value === 'string' && value.trim()) names.add(value.trim())
  }
  const drugs = setup.phrases.procedureDrugs ?? {}
  for (const line of visit.rx) {
    const info = setup.codeInfo(line.code)
    if (info?.k !== 'drug') continue
    ;[info.n, info.displayName, info.bitName, line.name].forEach(add)
    for (const choices of Object.values(drugs)) if (info.n && Object.hasOwn(choices, info.n)) add(choices[info.n].label)
  }
  return [...names]
}

/** autoLearn·learnLines에 더 넘기는 값: 엔진 글 줄 정보와 그 진료 약 이름(claim-memo-tune design.md 4-1·4-2) */
export type LearnInputExtra = { facts?: readonly LineFact[]; drugs?: readonly string[] }

/** autoLearn·learnLines 재료. used = 보이던 글에 쓰인 학습(학습을 쓰는 진료일 때만, 줄 뺌 학습이 뺀 줄을 다시 넣었는지 본다) */
export function learnInput(learn: VisitLearn, shown: string, edited: string, setup: LearnSetup, extra: LearnInputExtra = {}): AutoLearnInput {
  return {
    shown,
    origins: shownOrigins(shown, learn),
    edited,
    when: learnWhenOf(learn.visit, setup),
    slotsOf: (line) => lineSlots(line, setup.words),
    words: setup.words,
    phrases: setup.phrases,
    rules: setup.rules,
    forbidden: forbiddenOf(learn.visit),
    facts: extra.facts ?? [],
    drugs: extra.drugs ?? [],
    used: learn.eligible ? learn.used : [],
  }
}

/** 학습 창의 줄 차이(AC-9301.2): 저절로 학습과 같은 셈 */
export function draftLines(learn: VisitLearn, shown: string, edited: string, setup: LearnSetup, extra: LearnInputExtra = {}): LearnDraftLine[] {
  return learnLines(learnInput(learn, shown, edited, setup, extra))
}

/** 값만 고친 줄로 세는 건너뜀(autoLearn valueOnly와 같은 셋): 값만 · 두 값 · 약 넣음 */
const VALUE_SKIPS: ReadonlySet<LearnSkip> = new Set<LearnSkip>(['value', 'many', 'drug'])
/** 약 이름 견주기 글(learn.ts 약 넣음 셈과 같은 꼴): 빈칸을 떼고 소문자 */
const squashed = (text: string) => text.replace(/\s+/g, '').toLowerCase()

/**
 * 값만 고친 줄의 다른 칸 종류(specs/memo-auto AC-10707.4): 값만 · 두 값 · 약 넣음으로 학습하지 않은 줄마다 옛 줄 · 새 줄의 바뀌는 칸(좌우 · 부위 · 레벨)이
 * 다르면 그 칸, 그 진료 약 이름(2자 이상)이 한쪽에만 있으면 '약'. 나온 차례로 겹침 없이. 글 · 값은 싣지 않는다(종류만).
 * 더한 줄은 견줄 옛 줄이 없어, 그 환자 값이라 배우지 않은 것(skip 'value')이면 문장에 글자로 남은 칸이다(memo-learn-value AC-19002.1)
 */
export function valueKindsOf(lines: readonly LearnDraftLine[], words: SlotWords, drugs: readonly string[]): ValueKind[] {
  const names = [...new Set(drugs.map(squashed).filter((name) => name.length >= 2))]
  const out: ValueKind[] = []
  const add = (kind: ValueKind) => {
    if (!out.includes(kind)) out.push(kind)
  }
  for (const line of lines) {
    if (!line.skip || !VALUE_SKIPS.has(line.skip)) continue
    if (line.old.trim() && line.new.trim()) {
      const before = lineSlots(line.old, words)
      const after = lineSlots(line.new, words)
      for (const key of new Set([...Object.keys(before), ...Object.keys(after)] as SlotKey[])) if (before[key] !== after[key]) add(key)
    } else if (line.kind === 'add' && line.skip === 'value') {
      for (const hit of literalSlots(line.to, words)) add(hit.slot)
    }
    const old = squashed(line.old)
    const next = squashed(line.new)
    if (names.some((name) => old.includes(name) !== next.includes(name))) add('약')
  }
  return out
}

/** 약 역할 표와 처방 목록의 연골주사 약 이름(clinic-profile design.md 10·11절). 점검(runRules 넷째 값) · 메모(tables.roles · cartilageNames) · 저절로 맞추기(memo-auto)가 같은 표를 쓴다 */
export type DrugTables = { roles: Map<string, DrugRole | 'none'>; cartilageNames: string[] }

/**
 * 처방코드(대문자) → 역할: 처방코드 탭에서 고른 역할 → 처방 목록 보험코드의 성분(AC-6608.2). 병원 문구가 검사를 지나지 못하면 고른 역할 없이 성분만 본다.
 * 지운 코드(CODEMAP_DEL)의 역할은 쓰지 않는다(메모 엔진처럼 사전에 없는 코드다). 연골주사 약 이름은 처방 목록에서 역할이 연골주사인 줄의 이름이고 쓰는 약(유효)이 먼저다(AC-6609.1)
 */
export function drugTablesOf(month: ClaimMonth, tables: Tables, phrases: Phrases | null): DrugTables {
  const deleted = new Set(phrases?.CODEMAP_DEL ?? [])
  const codemap = Object.fromEntries(Object.entries(phrases?.CODEMAP ?? {}).filter(([code]) => !deleted.has(code)))
  const roles = drugRoles(month.catalog, tables.drugInfo ?? { map: {} }, codemap)
  const cartilage = month.catalog.codes.filter((row) => roles.get(row.code.toUpperCase()) === 'cartilage')
  return { roles, cartilageNames: [...cartilage.filter((row) => row.active), ...cartilage.filter((row) => !row.active)].map((row) => row.name) }
}

/** 처음 학습 종류 열쇠(design.md 7절): 시술 코드(정렬) + '|' + 부위 키(정렬), 120자까지 */
export function kindKey(codes: readonly string[], regions: readonly string[]): string {
  return `${[...codes].sort().join('+')}|${[...regions].sort().join(',')}`.slice(0, KIND_KEY_MAX)
}

/**
 * 처음 학습 종류(AC-9305.1·AC-9305.3): 고른 기간에서 메모가 필요한 진료를 종류 열쇠로 묶어 진료 수 많은 차례(같으면 열쇠 차례).
 * total = 메모가 필요한 진료 수. 시술 코드도 부위도 없는 진료는 종류가 없다(덮은 비율의 분모에만 든다). done = 병원 문구 learnKinds에 있다.
 * 예시 진료는 완료하지 않은 진료가 먼저이고 차트 줄·처방·지금 메모를 싣는다
 */
export function firstLearnKinds(rows: readonly VisitMemo[], visitOf: ReadonlyMap<string, MemoVisit>, setup: LearnSetup, finished: ReadonlySet<string>): { total: number; kinds: FirstLearnKind[] } {
  const known = new Set(Array.isArray(setup.phrases.learnKinds) ? setup.phrases.learnKinds : [])
  const groups = new Map<string, { codes: string[]; regions: string[]; rows: VisitMemo[] }>()
  let total = 0
  for (const row of rows) {
    const visit = visitOf.get(row.key)
    if (!row.hasMemo || !visit) continue
    total++
    const codes = [...visitCodes(visit, setup).codes].sort()
    const regions = [...visitRegions(visit)].sort()
    if (!codes.length && !regions.length) continue
    const key = kindKey(codes, regions)
    const group = groups.get(key) ?? { codes, regions, rows: [] }
    group.rows.push(row)
    groups.set(key, group)
  }
  const kinds = [...groups].map(([key, group]): FirstLearnKind => {
    const sample = group.rows.find((row) => !finished.has(row.key)) ?? group.rows[0]
    const visit = visitOf.get(sample.key)!
    // 이름은 코드 이름 차례(열쇠는 코드 차례): 같은 종류면 늘 같은 이름이다
    const names = group.codes.map((code) => setup.codeInfo(code)?.n || code).sort()
    return {
      key,
      name: [names.join(' + '), group.regions.map(regionLabel).join(', ')].filter(Boolean).join(' · '),
      count: group.rows.length,
      done: known.has(key),
      example: { visitKey: sample.key, chart: [...visit.lines], rx: visit.rx.map((line) => ({ code: line.code, name: line.name, qty: line.qty })), memo: sample.text },
      bit: firstLearnBit(group.rows, sample.key, setup.words, finished),
    }
  })
  kinds.sort((a, b) => b.count - a.count || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0))
  return { total, kinds }
}

/** 비트 메모 모양 열쇠(first-learn-bit AC-9921.2): 줄마다 앞뒤 빈칸을 떼고 빈 줄은 빼고 학습 틀로 바꿔 줄바꿈으로 잇는다 */
function memoShape(text: string, words: SlotWords): string {
  return text
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => toPattern(line, words))
    .join('\n')
}

const byText = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0)

/**
 * 처음 학습 한 종류의 비트 메모(first-learn-bit AC-9921.1·AC-9921.3·AC-9921.4·AC-9921.5).
 * 비교 같음이고 입력 기록 마지막이 done이거나 완료한 진료 = 이 앱이 넣은 메모, inBit이 없거나 빈칸뿐 = 비트 메모 없음, 나머지 = 직원 메모(모양으로 묶는다).
 * 모양 차례: 진료 수 많은 차례 → 예시 진료가 든 모양 → 가장 늦은 진료일 → 열쇠 글자. 보일 진료는 예시 진료, 아니면 진료일이 가장 늦은(같으면 진료 열쇠 차례) 진료
 */
function firstLearnBit(rows: readonly VisitMemo[], sampleKey: string, words: SlotWords, finished: ReadonlySet<string>): FirstLearnBit {
  const shapes = new Map<string, VisitMemo[]>()
  let none = 0
  let ours = 0
  for (const row of rows) {
    if (row.compare === '같음' && (row.lastJournal === 'done' || finished.has(row.key))) ours++
    else if (row.inBit === undefined || row.inBit.trim() === '') none++
    else {
      const key = memoShape(row.inBit, words)
      const group = shapes.get(key) ?? []
      group.push(row)
      shapes.set(key, group)
    }
  }
  const ranked = [...shapes].map(([key, group]) => {
    const latest = group.reduce((best, row) => (row.date > best.date || (row.date === best.date && row.key < best.key) ? row : best))
    const shown = group.find((row) => row.key === sampleKey) ?? latest
    return { key, count: group.length, here: shown.key === sampleKey, latest: latest.date, shown }
  })
  ranked.sort((a, b) => b.count - a.count || Number(b.here) - Number(a.here) || byText(b.latest, a.latest) || byText(a.key, b.key))
  return {
    shapes: ranked.slice(0, FIRST_BIT_SHAPES).map(({ count, here, shown }) => ({ visitKey: shown.key, text: shown.inBit ?? '', count, here, same: shown.compare === '같음' })),
    other: ranked.slice(FIRST_BIT_SHAPES).reduce((sum, shape) => sum + shape.count, 0),
    none,
    ours,
  }
}
