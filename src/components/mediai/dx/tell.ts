import type { SamNeed } from '@/types/sam'

// 찾을 말 → SAM점검 '처방별 상병' 표의 줄 → 답 글(spec mediai-dx REQ-13602 · REQ-13603, design.md 4절). 순수 함수이고 표의 값만 쓴다.
// 줄은 부르는 쪽이 점검 Worker에서 받아 넘긴다: orderCode가 코드를 주면 그 코드로 물은 줄, null이면 빈 글로 물은 모든 줄.
// 표(lib/precheck)를 여기서 값으로 부르면 화면 묶음이 커진다

type Needs = readonly SamNeed[]

/** needs.ts의 plain과 같다 */
const plain = (value: string) => value.toLowerCase().replace(/[\s·()]+/g, '')
const partsOf = (value: string) => value.toLowerCase().split(/[\s·()]+/).filter((part) => part !== '')

/** 끝 토씨. '로'는 떼지 않는다(프롤로 → 프롤리아가 된다) */
const JOSA = '[은는이가을를도에의]'
const CODE = new RegExp(`^([A-Z]{1,2}\\d{3,}[A-Z0-9]*|\\d{9})${JOSA}*$`, 'i')
const ENDS_WITH_JOSA = new RegExp(`${JOSA}$`)

/** 처방 코드(MM131 · M0111 · 669502030)로 물은 말이면 Worker에 물을 코드, 이름이면 null. 코드 뒤의 토씨는 뗀다 */
export const orderCode = (word: string): string | null => CODE.exec(word.trim())?.[1]?.toUpperCase() ?? null

// ── 흔히 부르는 말 ────────────────────────────────────

/** 바꿔 찾을 말, 고르게 할 줄의 id, 또는 빈 목록(표에 없음) */
type Called = string | readonly string[]

const BELLY = ['kind:us-upper', 'kind:us-lower', 'kind:us-child']
const CALLED = new Map<string, Called>([
  ['도수', '도수치료'],
  ['충격파', '체외충격파'],
  ['충격파치료', '체외충격파'],
  ['체외충격파치료', '체외충격파'],
  ['물치', '물리치료'],
  ['통증유발점', '통증유발점 주사'],
  ['tpi주사', '통증유발점 주사'],
  ['뼈주사', '스테로이드 관절'],
  ['상처처치', '상처 처치(단순 · 염증성)'],
  ['단순처치', '상처 처치(단순 · 염증성)'],
  ['류마티스인자', '류마티스 인자(RF) 검사'],
  ['류마티스인자검사', '류마티스 인자(RF) 검사'],
  ['파상풍면역글로불린', '파상풍 사람 면역글로불린'],
  ['허리견인', '골반 견인'],
  ['요추견인', '골반 견인'],
  ['목견인', '경추 견인'],
  ['연골주사', ['rule:HY-01', 'rule:HY-03', 'drug:ha-joint-20', 'drug:ha-joint-25', 'drug:ha-joint-bdde', 'drug:ha-joint-dvs', 'drug:ha-joint-hmda']],
  ['복부초음파', BELLY],
  ['배초음파', BELLY],
  ['비타민d', []], // 비타민D가 섞인 골다공증약의 상병으로 답하지 않게
  ['비타민d주사', []],
])
/** 앞에 적은 부위 말을 떼는 처방(허리 도수치료). 다른 말에서 떼면 '무릎 수술'이 안과 수술용으로 간다 */
const ANY_SITE = new Set(['도수', '도수치료', '충격파', '충격파치료', '체외충격파', '체외충격파치료', '물치', '물리치료', '연골주사', '뼈주사', 'tpi', 'tpi주사', '통증유발점', '통증유발점주사', '신경차단술'])
const SITE = '(?:목|등|허리|어깨|팔꿈치|손목|손|골반|고관절|무릎|발목|발)'
const SITE_FIRST = new RegExp(`^(?:${SITE}\\s*)+`)
/** 붙여 쓴 '무릎관절' */
const SITE_JOINT = new RegExp(`(?<!\\S)(${SITE})관절(?!\\S)`, 'g')

/** 영상마다 표의 이름이 달라 부위 말도 영상마다 바꾼다 */
const BODY = new Map([
  ['엑스레이', new Map([['목', '경추'], ['등', '흉추'], ['허리', '요추'], ['팔꿈치', '주관절'], ['발목', '족관절'], ['발', '족골'], ['갈비뼈', '늑골'], ['가슴', '흉부'], ['허벅지', '대퇴골'], ['종아리', '하퇴골']])],
  ['mri', new Map([['요추', '요천추'], ['발목', '발목관절']])],
  ['초음파', new Map([['손목', '손목관절'], ['발목', '발목관절']])],
])
/** CT는 척추가 한 줄이고, 목은 목뼈인지 목 안인지 골라야 한다 */
const SPINE_CT = ['site:ct-spine']
const CT_ROWS = new Map([['허리', SPINE_CT], ['등', SPINE_CT], ['경추', SPINE_CT], ['요추', SPINE_CT], ['흉추', SPINE_CT], ['목', ['kind:ct-neck', ...SPINE_CT]]])
/** CTX 검사의 CT는 영상이 아니다 */
const IMAGE = /엑스레이|초음파|(?<![a-z])(?:mri|ct)(?![a-z])/i
const IMAGE_TAIL = new RegExp(`(${IMAGE.source})\\s*(?:검사|촬영)`, 'i')

/** 처방을 가리키지 않는 말: 부위 · 모양과 갈래 · 병 이름 · 용량. 이것만 적었으면(무릎 발목 · 좌약 · 스테로이드 주사) 바로 답하지 않는다 */
const NO_ORDER = new RegExp(
  `^(?:${[
    '목|등|허리|어깨|팔꿈치|손목|손|골반|고관절|무릎|발목|발|아래팔|수지부|손가락|손목뼈|발목뼈|피부|피하조직|근육내|눈|코|입안|갑상선|뇌신경',
    '좌약|물약|캡슐|시럽|분무|흡입액|크림|연고|점안액|먹는|바르는|붙이는|약|주사|자가주사|검사|기능검사|처치|1회용|저용량|장용|단순|부위|사람|스테로이드|면역글로불린',
    '주사액|외용액|스프레이|혼합겔|구강부착정|수액|단일|성분|인자|수용성|투석용|안과|수술용|운동|레이저|온열|한냉',
    '파상풍|심부전|류마티스|상처|늑골골절|염증성',
    '\\d+(?:\\.\\d+)?(?:mg|%)?',
  ].join('|')})+$`,
)

// ── 고르기 ────────────────────────────────────────────

/** sure = 한 줄이고 상병을 바로 보여도 된다. 아니면 한 줄이라도 이름만 보여 고르게 한다 */
type Found = { needs: SamNeed[]; sure: boolean }

const byIds = (ids: readonly string[], list: Needs) => list.filter((need) => ids.includes(need.id))

const piecesOf = (value: string) => value.toLowerCase().split(/[\s·(),—-]+/).filter((piece) => piece !== '')
/**
 * 적은 낱말이 모두 이름의 낱말과 통째로 같은가(칼시토닌은 프로칼시토닌과 다르다). 띄어쓰기는 달라도 된다(비타민 B12 · 비타민B12).
 * 섞인 약(+)은 성분 하나만 같아도 다른 약이라, 영상은 영상 말이 없으면 무엇을 묻는지 몰라서 이름이 통째로 같아야 한다
 */
function isWhole(text: string, name: string): boolean {
  if (plain(text) === plain(name)) return true
  if (name.includes('+') || (IMAGE.test(name) && !IMAGE.test(text))) return false
  const pieces = piecesOf(name)
  /** 이름의 이웃한 낱말을 붙인 것 모두 */
  const runs = new Set(pieces.flatMap((_, from) => pieces.slice(from).map((_, n) => pieces.slice(from, from + n + 1).join(''))))
  const fits = (words: string[]): boolean => words.length === 0 || words.some((_, n) => runs.has(words.slice(0, n + 1).join('')) && fits(words.slice(n + 1)))
  const asked = piecesOf(text)
  return fits(asked) && !asked.every((word) => NO_ORDER.test(word))
}

/** 이름이 같은 것 → 그 말로 시작하는 것 → fits인 것. 처음 걸린 무리만 쓴다 */
function byName(text: string, list: Needs, fits: (name: string) => boolean): Found {
  const word = plain(text)
  for (const test of [(name: string) => plain(name) === word, (name: string) => plain(name).startsWith(word), fits]) {
    const needs = list.filter(({ name }) => test(name))
    if (needs.length > 0) return { needs, sure: needs.length === 1 && isWhole(text, needs[0]!.name) }
  }
  return { needs: [], sure: false }
}

/** 영상: 부위 말은 이름의 낱말이 그 말로 시작해야 한다('목'이 손목에 걸리지 않게) */
function byImage(text: string, image: string, list: Needs): Found {
  const same = list.filter(({ name }) => plain(name) === plain(text))
  if (same.length > 0) return { needs: same, sure: same.length === 1 }
  const asked = text.replace(IMAGE, ' $&').replace(SITE_JOINT, '$1 관절').split(/\s+/).filter((word) => word !== '')
  const rows = image === 'ct' && asked.length === 2 ? asked.flatMap((word) => CT_ROWS.get(word) ?? []) : []
  if (rows.length > 0) return { needs: byIds(rows, list), sure: rows.length === 1 }
  // '무릎 관절 MRI'는 무릎 MRI다
  const words = BODY.has(image) && asked.length > 2 ? asked.filter((word) => word !== '관절') : asked
  const named = words.map((word) => BODY.get(image)?.get(word) ?? word).join(' ')
  const parts = partsOf(named)
  const found = byName(named, list, (name) => parts.every((part) => partsOf(name).some((one) => one.startsWith(part))))
  // '관절 초음파'는 어느 관절인지 모르고, '다리 관절 MRI'는 다리(관절 외)가 아니다
  const unsure = words.includes('관절') || (asked.includes('관절') && found.needs.some(({ name }) => name.includes('관절 외')))
  return { needs: found.needs, sure: found.sure && !unsure }
}

/** 약 갈래를 부르는 말들: '기침 · 가래약' → 기침가래약 · 기침약 · 가래약. 약 · 제로 끝나지 않는 갈래(스테로이드 · 관절주사)는 이름으로 찾는다 */
function groupNames(kind: string): string[] {
  const tail = /[약제]$/.exec(kind)?.[0]
  if (tail === undefined) return []
  return [plain(kind), ...kind.split('·').map(plain).map((part) => (part.endsWith(tail) ? part : part + tail))]
}
/** 소염진통제 · 위장약 · 골다공증약: 약 갈래만 적은 말 */
const isDrugGroup = (word: string, list: Needs) => /^(?:골다공증(?:약|주사|치료제)|제산제)$/.test(word) || list.some(({ id, kind }) => id.startsWith('drug:') && groupNames(kind).includes(word))

/** '무릎 MRI 검사' → 무릎 MRI, '허리 견인치료' → 허리 견인, '허리 도수치료' → 도수치료 */
function shortOf(text: string): string {
  const short = text.replace(IMAGE_TAIL, '$1').replace(/견인\s*치료/, '견인')
  const rest = short.replace(SITE_FIRST, '')
  return ANY_SITE.has(plain(rest)) ? rest : short
}

function findAsWritten(written: string, list: Needs): Found | 'drugs' {
  const text = shortOf(written)
  if (isDrugGroup(plain(text), list)) return 'drugs'
  const called = CALLED.get(plain(text)) ?? text
  if (typeof called !== 'string') return { needs: byIds(called, list), sure: false }
  const image = IMAGE.exec(called)?.[0].toLowerCase()
  if (image !== undefined) return byImage(called, image, list)
  const parts = partsOf(called)
  return byName(called, list, (name) => plain(name).includes(plain(called)) || parts.every((part) => plain(name).includes(part)))
}

/** 적은 그대로 먼저 찾고, 없을 때만 끝 토씨를 떼고 다시 찾는다(엑스레이의 '이'를 떼지 않게). 한 글자면 찾지 않는다 */
function findByWord(word: string, list: Needs): Found | 'drugs' {
  for (let text = word.trim(); plain(text).length > 1; text = text.slice(0, -1)) {
    const found = findAsWritten(text, list)
    if (found === 'drugs' || found.needs.length > 0) return found
    if (!ENDS_WITH_JOSA.test(text)) break
  }
  return { needs: [], sure: false }
}

/** 코드로 못 찾아 글자로 찾아온 줄은 그 글이 상병 코드에 들었다. 상병을 처방처럼 답하지 않는다 */
const hasDxCode = ({ dx, also = [] }: SamNeed, code: string) => [...dx, ...also].some((item) => item.code.toUpperCase().includes(code))

/** 코드로 물으면 걸린 줄을 모두 보인다(sure) */
function find(word: string, list: Needs): Found | 'drugs' {
  const code = orderCode(word)
  return code === null ? findByWord(word, list) : { needs: list.filter((need) => !hasDxCode(need, code)), sure: true }
}

/** 찾을 말에 맞는 줄. 약 갈래만 적었으면 빈 목록이다. list는 맨 위 설명대로 */
export function pickNeeds(word: string, list: Needs): SamNeed[] {
  const found = find(word, list)
  return found === 'drugs' ? [] : found.needs
}

// ── 글 ────────────────────────────────────────────────

const MAX_DX = 8
const MAX_NAMES = 6
const DRUG_GROUP = '약은 성분마다 달라요. 성분 이름이나 아홉 자리 코드로 물어봐 주세요. 예: 알렌드론산 상병'
const notFound = (word: string) => `‘${word}’: 처방별 상병 표에 없어요. 처방 코드나 이름으로 다시 물어봐 주세요. 약은 성분 이름이나 아홉 자리 코드로 물어봐 주세요.`
/** 상병을 보이는 답의 맨 끝에 한 번 */
const END = ['상병이 맞아도 횟수 · 기간 같은 다른 기준은 따로 봐야 해요.', '환자에게 실제로 있는 상병일 때만 넣어 주세요.']

const each = (ids: string, note: string) => ids.split(' ').map((id): [string, string] => [id, note])
/** 급여가 안 되거나 환자가 모두 내는 것을 급여처럼 보이지 않게 하는 한 줄 */
const NOTES = new Map<string, string>([
  ['rule:ES-02', '비급여 치료예요. 위 상병은 실손보험 분쟁 기준의 부위 질환이에요.'],
  ['rule:MR-06', '위 상병이 아니면 비급여예요.'],
  ['rule:HY-01', '위 상병이 없으면 약값은 환자가 모두 내요.'],
  ['rule:PH-13', '위 상병이 아니면 환자가 모두 내요.'],
  ...each('site:us-finger site:us-toe site:us-elbow site:us-knee site:us-hip site:us-shoulder site:us-wrist site:us-ankle kind:us-soft kind:us-vessel', '산정특례나 ‘의심 1회’가 아니면 비급여예요.'),
  ...each('site:mr-shoulder site:mr-elbow site:mr-wrist site:mr-hip site:mr-si site:mr-knee site:mr-ankle site:mr-arm site:mr-leg', '관절 MRI 급여기준에 맞는 상병이 아니면 비급여예요.'),
])

/** 상병 목록이 없는 점검 규칙은 부위를 보고, 그 밖에는 상병을 보지 않는 처방이다(SamNeeds.tsx의 notSeen과 같다) */
const looksAtDx = ({ dx, from }: SamNeed) => dx.length > 0 || from === '급여기준'

/** 번호가 비었거나 문서 이름에 이미 든 글이면 문서 이름만 */
function basisLine({ basis }: SamNeed): string[] {
  const first = basis[0]
  if (first === undefined) return []
  return [`근거: ${first.doc.includes(first.number) ? first.doc : `${first.doc} ${first.number}`}`]
}

function dxLines({ dx, also = [] }: SamNeed): string[] {
  const shown = dx.slice(0, MAX_DX)
  const rest = dx.length - shown.length + also.length
  return [...shown.map(({ code, name }) => `· ${code} ${name}`), ...(rest > 0 ? [`· 그 밖에 ${rest}가지(SAM점검 › 처방별 상병)`] : [])]
}

/** 기준 하나의 글(맨 끝 END 빼고) */
function needLines(need: SamNeed): string[] {
  if (!looksAtDx(need)) return [`${need.name}: SAM점검에서 상병을 보지 않아요.`, `쓰임: ${need.use}`, ...basisLine(need)]
  if (need.dx.length === 0) return [`${need.name}: 시술한 부위와 같은 부위의 상병이 있어야 해요.`, ...basisLine(need)]
  const note = NOTES.get(need.id)
  return [
    `${need.name}에 맞는 상병이에요. 이 가운데 하나는 있어야 해요.`,
    ...dxLines(need),
    '코드는 앞자리예요. M17이면 M170도 맞아요.',
    ...(need.id.startsWith('rule:') ? [] : [`쓰임: ${need.use}`]), // 점검 규칙의 쓰임은 점검에 걸렸을 때의 말투다
    ...(note === undefined ? [] : [note]),
    ...(need.tip === undefined ? [] : [`참고: ${need.tip}`]),
    ...basisLine(need),
  ]
}

const namesText = (needs: Needs) =>
  ['어느 처방인지 골라서 다시 물어봐 주세요.', ...needs.slice(0, MAX_NAMES).map(({ name }) => `· ${name}`), ...(needs.length > MAX_NAMES ? [`· 그 밖에 ${needs.length - MAX_NAMES}가지`] : [])].join('\n')

/** 찾을 말의 답 글. list는 맨 위 설명대로 */
export function tellDx(word: string, list: Needs): string {
  const found = find(word, list)
  if (found === 'drugs') return DRUG_GROUP
  const { needs, sure } = found
  if (needs.length === 0) return notFound(word)
  if (!sure) return namesText(needs)
  const end = needs.some(looksAtDx) ? END : []
  if (needs.length === 1) return [...needLines(needs[0]!), ...end].join('\n')
  const head = `이 코드에 걸린 기준이 ${needs.length}가지예요. 해당하는 것마다 상병이 있어야 해요.`
  return [[head], ...needs.map(needLines), end].filter((lines) => lines.length > 0).map((lines) => lines.join('\n')).join('\n\n')
}
