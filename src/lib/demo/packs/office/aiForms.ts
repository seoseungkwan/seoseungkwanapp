import { addDays, weekdayOf } from '@/lib/analytics/dates'
import { cardsFromAnswer, memoProblem } from '@/lib/forms/ai'
import { wordsOf, wordsProblem } from '@/lib/forms/background'
import { BLANK_GUIDE, guideProblems } from '@/lib/forms/guide'
import { subjectProblem } from '@/lib/forms/guideDrawing'
import { resolveYear } from '@/lib/forms/notice'
import { themeHref } from '@/lib/forms/themes'
import { DRAWING_LIMITS, GUIDE_LIMITS, type DrawColor, type DrawShape, type GuideContent, type PictureId } from '@/types/formGuide'
import type { ThemeId } from '@/types/forms'
import type { AiRequest, DemoPack, DemoWorld, Row } from '../../types'
import { GUIDES, nameOf } from './forms'
import { BACKGROUND_JPEG } from './pictures'

// 서식 탭의 AI 자리 넷에 주는 예시 답. Claude · OpenAI를 부르지 않고 이 창 안에서 만든다.
// 무엇을 적어도 화면이 받아들이는 모양이고, 알아듣지 못한 글에는 '체험판 예시'라고 적은 답을 준다

type Answer = Record<string, unknown>
const body = (req: AiRequest): Row => (typeof req.body === 'object' && req.body !== null ? (req.body as Row) : {})
export const refuse = (code: string, status: number, extra?: Answer) => Response.json({ code, ...extra }, { status })
export const textOf = (req: AiRequest, key: string, max: number): string | null => {
  const value = body(req)[key]
  if (typeof value !== 'string') return null
  const text = value.trim()
  return text !== '' && [...text].length <= max ? text : null
}
const none = () => new Response(null, { status: 400 })
const clip = (text: string, max: number) => [...text].slice(0, max).join('').trim()

// ── 휴진 안내 정리 ──────────────────────────────────────────────
/** '1/1' · '1월 1일' · 앞 날짜의 달을 잇는 '26일', 그리고 '~2/8' 같은 끝 날짜 */
const DATE = /(?:(?<!\d)(\d{1,2})\s*(?:\/|\.|월)\s*(\d{1,2})\s*일?|(?<!\d)(\d{1,2})\s*일)(?:\s*(?:~|-|부터)\s*(?:(\d{1,2})\s*(?:\/|\.|월)\s*)?(\d{1,2})\s*일?(?:까지)?)?/g
const NAMED: readonly [RegExp, string][] = [
  [/신정|새해/, '1/1'],
  [/삼일절/, '3/1'],
  [/어린이날/, '5/5'],
  [/현충일/, '6/6'],
  [/광복절/, '8/15'],
  [/개천절/, '10/3'],
  [/한글날/, '10/9'],
  [/성탄절|크리스마스/, '12/25'],
]
const statusOf = (text: string): string => {
  if (/오후(?:는|에)?\s*(?:휴진|쉬|쉽)/.test(text)) return '오전진료'
  if (/오전(?:은|에)?\s*(?:휴진|쉬|쉽)/.test(text)) return '오후진료'
  if (/오전/.test(text)) return '오전진료'
  if (/오후/.test(text)) return '오후진료'
  return /정상|진료합|진료해/.test(text) && !/휴진|쉬|쉽/.test(text) ? '정상진료' : '휴진'
}
/** 날짜 옆 글에서 상태 말 · 토씨 · 맺음말을 뺀 이름 */
const titleOf = (text: string): string =>
  text
    .replace(/\([^)]*\)/g, ' ')
    .replace(/휴진\S*|휴무\S*|오전\S*|오후\S*|정상\S*|진료\S*|쉬\S*|쉽\S*|까지|부터|(?:입|합|됩)니다|해요|[.,·()~-]/g, ' ')
    .replace(/[월화수목금토일]요일(?:에는|에|은)?/g, ' ')
    .replace(/(?:^|\s)(?:은|는|이|가|에|도|날|만|하고|하며|그리고|때문에)(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/(?:으로|로)$/, '')

type Draft = { year: number | null; month: number; day: number; endMonth: number | null; endDay: number | null; name: string; status: string }
const draftOn = (day: string, name: string, status: string): Draft => ({ year: Number(day.slice(0, 4)), month: Number(day.slice(5, 7)), day: Number(day.slice(8)), endMonth: null, endDay: null, name, status })

/** '내일' · '다음 주' 같은 말. 요일이 있으면 그 요일, 없으면 그 주 월요일 */
function relative(text: string, today: string): string | null {
  const weekday = ['월', '화', '수', '목', '금', '토', '일'].findIndex((name) => text.includes(`${name}요일`)) + 1
  const monday = addDays(today, 1 - weekdayOf(today))
  if (/모레/.test(text)) return addDays(today, 2)
  if (/내일/.test(text)) return addDays(today, 1)
  if (/다음\s?주/.test(text)) return addDays(monday, 7 + Math.max(0, weekday - 1))
  if (weekday > 0) return addDays(monday, weekday - 1 + (weekday <= weekdayOf(today) ? 7 : 0))
  return null
}

export function draftsOf(text: string, today: string): Draft[] {
  const found = [...text.matchAll(DATE)]
  let month = Number(today.slice(5, 7))
  const drafts = found.flatMap((m, i): Draft[] => {
    const day = Number(m[2] ?? m[3])
    month = m[1] ? Number(m[1]) : month
    const start = resolveYear(month, day, today)
    if (start === null) return []
    const near = text.slice(m.index + m[0].length, found[i + 1]?.index ?? text.length)
    // '설 연휴 2/6~2/8'처럼 이름이 앞에 온 글
    const ahead = i === 0 ? titleOf(text.slice(0, m.index)) : ''
    const status = statusOf(near)
    const called = status === '휴진' ? nameOf(start) : `${'월화수목금토일'[weekdayOf(start) - 1]}요일`
    return [{ ...draftOn(start, titleOf(near) || ahead || called, status), endMonth: m[5] ? Number(m[4] ?? month) : null, endDay: m[5] ? Number(m[5]) : null }]
  })
  if (drafts.length > 0) return drafts
  for (const [word, date] of NAMED) {
    const name = word.exec(text)?.[0]
    const [month, day] = date.split('/').map(Number) as [number, number]
    if (name) drafts.push({ year: null, month, day, endMonth: null, endDay: null, name, status: statusOf(text) })
  }
  return drafts
}

function tidy(req: AiRequest, w: DemoWorld): Response {
  const text = textOf(req, 'text', 500)
  if (text === null) return none()
  if (memoProblem(text)) return refuse('E-FORMS-PRIVATE', 422)
  const day = relative(text, w.today)
  // 날짜를 못 찾은 글에는 다음 주 토요일로 예시 카드를 준다
  const spare = day ? draftOn(day, '병원 휴무', statusOf(text)) : draftOn(addDays(w.today, 13 - weekdayOf(w.today)), '체험판 예시', '휴진')
  for (const drafts of [draftsOf(text, w.today), [spare]]) {
    const answer = cardsFromAnswer(JSON.stringify({ cards: drafts }), w.today)
    if (answer.ok) return Response.json({ cards: answer.cards, truncated: answer.truncated })
  }
  return refuse('E-FORMS-NO-DATE', 422)
}

// ── 환자 안내문 ─────────────────────────────────────────────────
const NOTE = '체험판 예시 답이에요'
const PICTURES: readonly [RegExp, PictureId][] = [
  [/신분증|주민등록증/, 'idcard'],
  [/카드|결제|수납/, 'card'],
  [/약|처방/, 'pill'],
  [/엑스레이|촬영|사진/, 'xray'],
  [/CD|영상/i, 'disc'],
  [/번호표|순서|대기/, 'ticket'],
  [/금지|안 돼|마세요/, 'nosign'],
  [/조심|주의/, 'warning'],
  [/시간|늦/, 'clock'],
  [/휴진|날짜|예약/, 'calendar'],
  [/앉|의자/, 'chair'],
]
const TOPICS: readonly [RegExp, string][] = [
  [/서류|진단서|보험/, 'papers'],
  [/도수|치료실|예약/, 'manual'],
  [/주사/, 'injection'],
]
const PLAIN: GuideContent = {
  ...BLANK_GUIDE,
  tag: '안내',
  subtitle: '병원에서 알려 드려요',
  big1: '꼭 확인해',
  big2: '주세요',
  picture: 'document',
  bandTitle: '이렇게 해 주세요',
  mark: 'check',
}

function guide(req: AiRequest): Response {
  const text = textOf(req, 'text', 500)
  if (text === null) return none()
  if (memoProblem(text)) return refuse('E-FORMS-PRIVATE', 422)
  const topic = TOPICS.find(([word]) => word.test(text))?.[1]
  const ready = GUIDES.find((one) => one.key === topic)?.content
  const pieces = text.split(/[\n.!?,]+/).map((piece) => piece.trim()).filter((piece) => piece.length > 1)
  const picture = PICTURES.find(([word]) => word.test(text))?.[1] ?? PLAIN.picture
  const said = (max: number): GuideContent => ({ ...PLAIN, ...ready, mark: 'check', picture: ready?.picture ?? picture, lines: pieces.slice(0, GUIDE_LIMITS.lines).map((piece) => ({ text: clip(piece, max), em: '' })), note: NOTE })
  const spare: GuideContent = { ...PLAIN, ...ready, mark: 'check', lines: ready?.lines ?? [{ text: '궁금한 점은 접수에 물어보세요', em: '접수' }], note: NOTE }
  // 적은 글이 종이 칸에 안 들어가면 더 짧게, 그래도 안 되면 준비해 둔 글로
  const fit = [...(pieces.length > 0 ? [said(GUIDE_LIMITS.line), said(18), said(12)] : []), spare].find((one) => Object.keys(guideProblems(one)).length === 0)
  return Response.json({ guide: fit ?? spare, truncated: pieces.length > GUIDE_LIMITS.lines })
}

// ── 안내문 그림 ─────────────────────────────────────────────────
const shape = (kind: DrawShape['kind'], nums: number[], fill: DrawColor, stroke: DrawColor = 'none', width = 0, d = ''): DrawShape => ({ kind, nums, d, fill, stroke, width })
const path = (d: string, stroke: DrawColor = 'dark', width = 8): DrawShape => shape('path', [], 'none', stroke, width, d)
const DRAWINGS: readonly [RegExp, DrawShape[]][] = [
  [/주차|자동차|차\b/, [shape('rect', [35, 35, 100, 100, 18], 'yellow', 'dark', 8), path('M 70 115 L 70 58 L 92 58 A 17 17 0 0 1 92 92 L 70 92', 'dark', 12)]],
  [/컵|물|커피|음료/, [path('M 112 72 A 20 20 0 0 1 112 108'), shape('rect', [45, 60, 68, 68, 12], 'yellow', 'dark', 8), path('M 62 48 C 56 40 68 36 62 26'), path('M 92 48 C 86 40 98 36 92 26')]],
  [/휴대폰|전화|핸드폰/, [shape('rect', [57, 25, 56, 118, 12], 'yellow', 'dark', 8), shape('rect', [67, 42, 36, 72, 4], 'white', 'dark', 4), shape('circle', [85, 128, 5], 'dark')]],
  [/우산|비/, [path('M 85 78 L 85 128 A 11 11 0 0 1 63 128'), shape('path', [], 'yellow', 'dark', 8, 'M 28 82 A 57 57 0 0 1 142 82 Z')]],
]
/** 모르는 말에는 구급상자 */
const KIT: DrawShape[] = [path('M 65 55 L 65 42 L 105 42 L 105 55'), shape('rect', [30, 55, 110, 78, 12], 'yellow', 'dark', 8), shape('rect', [77, 70, 16, 48, 3], 'white', 'dark', 4), shape('rect', [61, 86, 48, 16, 3], 'white', 'dark', 4)]

function picture(req: AiRequest): Response {
  const subject = textOf(req, 'text', DRAWING_LIMITS.subject)
  if (subject === null) return none()
  if (subjectProblem(subject)) return refuse('E-FORMS-PRIVATE', 422)
  return Response.json({ drawing: { subject, shapes: DRAWINGS.find(([word]) => word.test(subject))?.[1] ?? KIT } })
}

// ── 휴진 배경 ───────────────────────────────────────────────────
const SCENES: readonly [RegExp, ThemeId][] = [
  [/눈|겨울|설경/, 'm01'],
  [/성탄|크리스마스|트리/, 'christmas'],
  [/벚꽃|봄|꽃/, 'm04'],
  [/바다|여름|파도/, 'm08'],
  [/비|장마|수국/, 'm06'],
  [/단풍|가을|낙엽/, 'm10'],
  [/보름달|추석|한가위/, 'chuseok'],
  [/한복|설날|복주머니/, 'seollal'],
]
const WIDTH = 794
const HEIGHT = 1123

/** 앱에 이미 있는 테마 그림을 좌우로 뒤집어 '체험판 예시 그림'이라고 적는다. 그림판이 없는 곳(시험)이나 못 읽으면 null */
async function paint(theme: ThemeId): Promise<string | null> {
  if (typeof OffscreenCanvas === 'undefined') return null
  const image = new Image()
  image.src = themeHref(theme, 2)
  await image.decode()
  const canvas = document.createElement('canvas')
  canvas.width = WIDTH
  canvas.height = HEIGHT
  const pen = canvas.getContext('2d')
  if (!pen) return null
  pen.save()
  pen.scale(-1, 1)
  pen.drawImage(image, -WIDTH, 0, WIDTH, HEIGHT)
  pen.restore()
  pen.font = '600 20px sans-serif'
  pen.textAlign = 'center'
  pen.globalAlpha = 0.6
  pen.fillStyle = 'black'
  pen.fillText('체험판 예시 그림', WIDTH / 2, HEIGHT - 22)
  return canvas.toDataURL('image/jpeg', 0.86).split(',')[1] ?? null
}

async function background(req: AiRequest): Promise<Response> {
  const words = wordsOf(body(req).text)
  if (words === null) return none()
  if (wordsProblem(words)) return refuse('E-FORMS-PRIVATE', 422)
  const theme = SCENES.find(([word]) => word.test(words))?.[1] ?? 'm05'
  const drawn = await paint(theme).catch(() => null)
  return Response.json({ image: drawn ?? BACKGROUND_JPEG })
}

export const formsAi: NonNullable<DemoPack['ai']> = {
  '/api/ai/forms': (req, _db, w) => tidy(req, w),
  '/api/ai/forms/guide': guide,
  '/api/ai/forms/guide/picture': picture,
  '/api/ai/forms/background': background,
}
