import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ui } from '@/components/ui/classes'
import { CAL_COLORS } from '@/types/calendar'

// 앱 화면 토큰과 Tailwind 설정 (REQ-013, ADR-015·ADR-019, specs/b2b-redesign REQ-202, docs/UI_GUIDE.md '앱 화면', specs/auth/design.md 'Tailwind는 Preflight 없이')
const ROOT = process.cwd()
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8')
// 따옴표 안의 "/*"(예: @source not "../**/*.test.ts")는 주석이 아니다 → 따옴표 글은 그대로 두고 주석만 지운다
const withoutComments = (css: string) =>
  css.replace(/("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*')|\/\*[\s\S]*?\*\//g, (_, quoted: string | undefined) => quoted ?? '')
const globals = () => withoutComments(read('src/app/globals.css'))

// head가 가리키는 블록의 몸통(중괄호 짝을 맞춘다). 없으면 null
function blockBody(css: string, head: RegExp): string | null {
  const match = head.exec(css)
  if (match === null) return null
  const open = css.indexOf('{', match.index + match[0].length - 1)
  let depth = 0
  for (let i = open; i < css.length; i++) {
    if (css[i] === '{') depth++
    if (css[i] === '}' && --depth === 0) return css.slice(open + 1, i)
  }
  return null
}

// 블록 안의 바로 아래 규칙들: [선택자, 몸통]
function rules(body: string): Array<[string, string]> {
  const out: Array<[string, string]> = []
  let depth = 0
  let start = 0
  let selector = ''
  for (let i = 0; i < body.length; i++) {
    if (body[i] === '{') {
      if (depth === 0) {
        selector = body.slice(start, i).trim()
        start = i + 1
      }
      depth++
    } else if (body[i] === '}') {
      depth--
      if (depth === 0) {
        out.push([selector, body.slice(start, i)])
        start = i + 1
      }
    } else if (body[i] === ';' && depth === 0) {
      start = i + 1
    }
  }
  return out
}

// 괄호 밖의 쉼표로 선택자를 나눈다
function splitSelectors(selector: string): string[] {
  const parts: string[] = []
  let depth = 0
  let current = ''
  for (const ch of selector) {
    if (ch === '(') depth++
    if (ch === ')') depth--
    if (ch === ',' && depth === 0) {
      parts.push(current.trim())
      current = ''
    } else current += ch
  }
  parts.push(current.trim())
  return parts
}

// 선언 '--이름: 값;'을 순서대로
function declarations(body: string): Array<[string, string]> {
  return [...body.matchAll(/(--[\w*-]+)\s*:\s*([^;]+);/g)].map((m) => [m[1], m[2].trim().replace(/\s+/g, ' ')])
}

// 모든 @layer 블록과 @theme 블록을 뺀 나머지(= layer 밖 CSS)
function outsideLayers(css: string): string {
  let rest = css
  for (;;) {
    const match = /@(layer\s+[\w-]+|theme(\s+inline)?)\s*\{/.exec(rest)
    if (match === null) return rest
    const body = blockBody(rest, /@(layer\s+[\w-]+|theme(\s+inline)?)\s*\{/)!
    const end = rest.indexOf(body, match.index) + body.length + 1
    rest = rest.slice(0, match.index) + rest.slice(end)
  }
}

// 같은 이름의 @layer 블록 몸통 전부(파일 순서대로)
function layerBodies(css: string, name: string): string[] {
  const out: string[] = []
  const head = new RegExp(`@layer\\s+${name}\\s*\\{`, 'g')
  for (let m = head.exec(css); m !== null; m = head.exec(css)) {
    const body = blockBody(css.slice(m.index), new RegExp(`@layer\\s+${name}\\s*\\{`))
    if (body !== null) out.push(body)
  }
  return out
}

// 랜딩이 쓰는 요소 규칙 중 앱 요소에도 닿는 것. @layer base에 두어 앱의 Tailwind 클래스(utilities)가 이기게 한다 (AC-102.3: a 하나)
const LANDING_BASE: Record<string, RegExp> = {
  a: /^\s*color:\s*var\(--accent\)\s*;?\s*$/,
}

// head로 시작하는 블록을 모두 지운다(중괄호 짝을 맞춘다)
function removeBlocks(css: string, head: RegExp): string {
  let rest = css
  for (;;) {
    const match = head.exec(rest)
    if (match === null) return rest
    const open = rest.indexOf('{', match.index + match[0].length - 1)
    let depth = 0
    let end = rest.length
    for (let i = open; i < rest.length; i++) {
      if (rest[i] === '{') depth++
      if (rest[i] === '}' && --depth === 0) {
        end = i + 1
        break
      }
    }
    rest = rest.slice(0, match.index) + rest.slice(end)
  }
}


// ---------- 토큰 표 (specs/b2b-redesign REQ-202 AC-202.1, design.md '토큰 블록'·'옛 이름 별칭') ----------

// 색 토큰: 이름(-- 뒤) → 값. 16진수는 대소문자를 보지 않는다
const COLOR_TOKENS: Record<string, string> = {
  canvas: '#F7F8FA',
  surface: '#FFFFFF',
  line: '#E5E7EB',
  'line-strong': '#D1D5DB',
  faint: '#9CA3AF',
  muted: '#6B7280',
  'ink-2': '#374151',
  ink: '#111827',
  accent: '#2563EB',
  'accent-strong': '#1D4ED8',
  'accent-soft': '#EAF1FE',
  positive: '#15803D',
  'positive-soft': '#ECF7EF',
  negative: '#C2410C',
  'negative-soft': '#FDF0EA',
  warning: '#B45309',
  'warning-soft': '#FDF4E3',
  'chart-1': '#DBE7FD',
  'chart-2': '#B4CDFA',
  'chart-3': '#8DB0F4',
  'chart-4': '#2563EB',
  'chart-5': '#1D4ED8',
  'chart-prev': '#9CA3AF',
  'cat-1': '#2563EB',
  'cat-2': '#0F766E',
  'cat-3': '#B45309',
  'cat-4': '#6D28D9',
  'cat-5': '#6B7280',
}

// 글자 11단계: [크기 px, 줄 높이 px, 자간 토큰(--ls-heading·--ls-display·--ls-title) 또는 없음]
// ui-mockb(ADR-094): title · subtitle은 제목 자간 --ls-title(-0.035em, 밝은 울타리 normal)을 받는다. 크기 · 줄 높이는 그대로
const TYPE: Record<string, [number, number, 'heading' | 'display' | 'title' | null]> = {
  caption: [12, 16, null],
  small: [13, 20, null],
  body: [14, 22, null],
  lead: [16, 24, null],
  subtitle: [16, 24, 'title'],
  title: [20, 28, 'title'],
  'heading-m': [24, 32, 'heading'],
  heading: [28, 36, 'heading'],
  metric: [28, 36, 'heading'],
  'display-m': [32, 40, 'display'],
  display: [48, 56, 'display'],
}

const ELEV_FLOAT = '0 1px 2px rgb(17 24 39 / 0.06), 0 6px 16px rgb(17 24 39 / 0.1)'
const FONT_UI = "var(--font-pretendard), 'Apple SD Gothic Neo', 'Malgun Gothic', system-ui, sans-serif"

// ---------- 통계 화면 토큰 (first90 REQ-4416 AC-4416.1, design.md 5-1, UI_GUIDE '통계 화면(first90)') ----------
// 지금 토큰 값은 그대로 두고 --st-*·--fs-st-*만 더한다. 신환 색은 지금 --accent, 옅은 노랑은 지금 --warning-soft를 쓴다
const ST_COLOR_TOKENS: Record<string, string> = {
  'st-canvas': '#F4F6F9',
  'st-ink': '#172B4D',
  'st-ink-2': '#3B4A63',
  'st-muted': '#5B6B82',
  'st-line': '#E5EAF1',
  'st-line-2': '#CBD3DF',
  'st-f90': '#0D9488',
  'st-ret': '#6B89BF',
  'st-ref': '#B7791F',
  'st-ref-2': '#E9C98F',
  'st-warn-ink': '#975A16',
  'st-h0': '#F1F4F8',
  'st-h1': '#DCE8FC',
  'st-h2': '#B5CEF8',
  'st-h3': '#7FA9F1',
  'st-h4': '#3F7BE6',
  'st-h5': '#1D4ED8',
  // 주차별 주사치료 현황 종이의 오름(▲) 빨강 — 글·옅은 바탕(inj-week AC-8403.2, 2026-12-03 사용자 "상승 빨간으로 바꿔")
  'st-up': '#C81E1E',
  'st-up-soft': '#FDECEC',
  // 원장님 색 12가지(stats-board REQ-10048 AC-10048.1, 시안 board-many-doctors '정한 것' 1) — 여러 줄 · 쌓은 칸 · 원 그래프 · 주차별 종이 원장님 색 차례
  'st-doc-1': '#2563EB',
  'st-doc-2': '#0D9488',
  'st-doc-3': '#EA580C',
  'st-doc-4': '#9F1239',
  'st-doc-5': '#C026D3',
  'st-doc-6': '#65A30D',
  'st-doc-7': '#7C3AED',
  'st-doc-8': '#B7791F',
  'st-doc-9': '#0284C7',
  'st-doc-10': '#92400E',
  'st-doc-11': '#DB2777',
  'st-doc-12': '#15803D',
}
const ST_DOC = Object.keys(ST_COLOR_TOKENS).filter((name) => name.startsWith('st-doc-'))
// 글자 크기 여섯. 줄 높이 토큰은 없다(design.md 5-1) — Tailwind text-st-*는 크기만 주므로 쓰는 곳이 leading-*을 함께 준다
const ST_TEXT_SIZES = [15, 17, 18, 22, 34, 40] as const
const ST_CARD_SHADOW = '0 1px 2px rgb(23 43 77 / 0.04)'
const ST_TOKENS: Record<string, string> = {
  ...Object.fromEntries(Object.entries(ST_COLOR_TOKENS).map(([name, value]) => [`--${name}`, value])),
  '--st-r': '14px',
  '--st-r-sm': '8px',
  '--st-card-shadow': ST_CARD_SHADOW,
  ...Object.fromEntries(ST_TEXT_SIZES.map((size) => [`--fs-st-${size}`, `${size}px`])),
  '--st-t-toggle': '200ms',
  '--st-t-period': '300ms',
  '--st-t-first': '450ms',
}
// 768px 미만(휴대폰)에서만 바꾸는 값. layer 밖 '@media (max-width: 767.98px) { :root { … } }' 한 곳에만 둔다
const ST_PHONE_HEAD = '@media (max-width: 767.98px)'
const ST_PHONE: Record<string, string> = { '--st-r': '12px', '--fs-st-34': '28px', '--fs-st-40': '34px' }

// ---------- 예약 색판 (google-link AC-8503.1, design.md 10-1 '색 표', UI_GUIDE '예약 색판') ----------
// 구글 일정 색 11가지(이름·차례는 src/types/calendar.ts CAL_COLORS = 구글 colorId 1~11 차례)와 캘린더 기본 색(--cal-default, 없을 때 #4285F4).
// 칸은 색으로 꽉 채우고 글자색은 색마다 --cal-<이름>-on: 검정 = 지금 토큰 --ink, 흰 = #FFFFFF(시안 .ev.dk). 옛 20색·옅은 바탕(-soft)은 없다
const CAL_COLOR_TOKENS: Record<string, string> = {
  'cal-lavender': '#7986CB',
  'cal-sage': '#33B679',
  'cal-grape': '#8E24AA',
  'cal-flamingo': '#E67C73',
  'cal-banana': '#F6BF26',
  'cal-tangerine': '#F4511E',
  'cal-peacock': '#039BE5',
  'cal-graphite': '#616161',
  'cal-blueberry': '#3F51B5',
  'cal-basil': '#0B8043',
  'cal-tomato': '#D50000',
}
const INK = 'var(--ink)'
const WHITE = '#FFFFFF'
// 글자색(design.md 10-1 색 표): 라벤더·세이지·플라밍고·바나나·귤·공작·캘린더 기본 색은 검정, 포도·흑연·블루베리·바질·토마토는 흰색
const CAL_ON_TOKENS: Record<string, string> = {
  'cal-lavender-on': INK,
  'cal-sage-on': INK,
  'cal-grape-on': WHITE,
  'cal-flamingo-on': INK,
  'cal-banana-on': INK,
  'cal-tangerine-on': INK,
  'cal-peacock-on': INK,
  'cal-graphite-on': WHITE,
  'cal-blueberry-on': WHITE,
  'cal-basil-on': WHITE,
  'cal-tomato-on': WHITE,
}
// 캘린더 기본 색 #4285F4는 구글 상표 네 색 가운데 하나라 src/ 소스에는 16진수 글로 두지 않는다(GoogleMark.tsx에만, AC-214.4) — 같은 색(66·133·244)을 hsl로 둔다(rgb(는 그림자 둘만, AC-202.4)
const CAL_DEFAULT_TOKENS: Record<string, string> = { 'cal-default': 'hsl(217.4157 89% 60.7843%)', 'cal-default-on': INK }
// 직원 탭 휴가 칩·근무표 점·입지 지도 둘레 점 전용(옛 예약 색 값 그대로 — 그 화면이 바뀌지 않게, design.md 10-1)
const LEAVE_COLOR_TOKENS: Record<string, string> = {
  'leave-annual': '#2563EB',
  'leave-half': '#0F766E',
  'leave-family': '#7C3AED',
  'leave-sick': '#DB2777',
  'leave-maternity': '#166534',
  'leave-unpaid': '#6B7280',
}
const LEAVE_SOFT_TOKENS: Record<string, string> = Object.fromEntries(
  Object.keys(LEAVE_COLOR_TOKENS).map((name) => [`${name}-soft`, `color-mix(in srgb, var(--${name}) 13%, var(--surface))`]),
)
const STAFF_MAP_TOKENS: Record<string, string> = { 'staff-dot': '#EA580C', 'map-other': '#A78BFA', 'map-other-ring': '#7C3AED' }
// 카톡 말풍선 미리 보기 전용(kakao-alimtalk design.md 9절 12, 승인된 시안 .talk 값). components/kakao/TalkBubble.tsx만 쓴다
const TALK_TOKENS: Record<string, string> = { 'talk-bg': '#BACEE0', 'talk-head': '#FEE500', 'talk-mark': '#FFF3B0' }
const CAL_ALL: Record<string, string> = {
  ...CAL_COLOR_TOKENS,
  ...CAL_ON_TOKENS,
  ...CAL_DEFAULT_TOKENS,
  ...LEAVE_COLOR_TOKENS,
  ...LEAVE_SOFT_TOKENS,
  ...STAFF_MAP_TOKENS,
  ...TALK_TOKENS,
}
const CAL_TOKENS: Record<string, string> = Object.fromEntries(Object.entries(CAL_ALL).map(([name, value]) => [`--${name}`, value]))
// 옛 20색 이름(calendar-colors) — :root·@theme·만든 CSS 어디에도 없다(lavender는 새 11색에도 있는 이름이라 뺀다)
const OLD_CAL = ['blue', 'teal', 'purple', 'orange', 'pink', 'lime', 'navy', 'sky', 'brown', 'red', 'yellow', 'green', 'mint', 'magenta', 'wine', 'forest', 'coral', 'black', 'gray']

// :root 토큰 전부: 변수 이름 → 값
const TOKENS: Record<string, string> = {
  ...ST_TOKENS,
  ...CAL_TOKENS,
  ...Object.fromEntries(Object.entries(COLOR_TOKENS).map(([name, value]) => [`--${name}`, value])),
  ...Object.fromEntries(
    Object.entries(TYPE).flatMap(([step, [size, lineHeight]]) => [
      [`--fs-${step}`, `${size}px`],
      [`--lh-${step}`, `${lineHeight}px`],
    ]),
  ),
  '--ls-heading': '-0.01em',
  '--ls-display': '-0.02em',
  '--r-control': '4px',
  '--r-float': '8px',
  '--elev-float': ELEV_FLOAT,
  '--w-landing': '1200px',
  '--w-app': '1280px',
  '--gutter': '24px',
  '--gutter-m': '16px',
  '--font-ui': FONT_UI,
}

// 옛 이름 별칭. TASK-23에서 지웠다 — 랜딩 CSS Module이 쓰던 옛 :root 이름은 남지 않는다(b2b-redesign REQ-221 AC-221.1)
const LANDING_ALIASES: Record<string, string> = {}
// 업무일지 양식 칸 전용 색 넷(worklog AC-007.1, design.md 12절). @theme inline은 가리키지 않는다 — Tailwind 색 이름이 생기면 엑셀 색이 다른 화면으로 번진다
const WORKLOG_SHEET_TOKENS: Record<string, string> = {
  '--xl-ink': '#000000',
  '--xl-lav': '#CCCCFF',
  '--xl-gray': '#D9D9D9',
  '--xl-focus': '#107C41',
}
// 옛 Tailwind 이름 → 가리키는 새 토큰(색·모서리는 토큰 이름, 글자는 단계 이름).
// 남는 것은 대시보드 빈 자리(src/components/dashboard)가 아직 쓰는 넷뿐이다 — 다음 대시보드 명세에서 지운다(design.md '대시보드 본문 빼기')
const OLD_COLORS: Record<string, string> = {}
// ui-glow(AC-17106.4): 옛 card 모서리는 새 토큰 --r-card(어두운 11px · 밝은 4px)를 가리킨다
const OLD_RADII: Record<string, string> = { card: 'r-card' }
const OLD_TEXT: Record<string, string> = {
  table: 'small',
  panel: 'subtitle',
  'title-sm': 'title',
}

// ---------- ui-glow 토큰 표 (specs/ui-glow REQ-17101 · REQ-17102, design.md §1 '토큰 표', ADR-093) ----------
// 위 표들(COLOR_TOKENS · ST_* · CAL_* · TOKENS)은 이 명세 전 :root 값이다. 이제 그 값은 밝은 울타리([data-paper] · 인쇄 :root)의 값이고(AC-17102.1),
// layer 밖 :root는 어두운 값이다(AC-17101.1). 표에 없는 토큰(글자 크기 · 간격 · 글꼴 · 시간 · --talk-* · --xl-*)은 :root에 지금 값 그대로다
const PRE_TOKENS = TOKENS
const ELEV_FLOAT_DARK = '0 0 0 1px #3C3C46, 0 14px 40px rgb(0 0 0 / 0.55)'
const ST_CARD_SHADOW_DARK = '0 0 0 1px var(--st-line)'
const ST_DOC_DARK = ['#5B9BFF', '#52E5C4', '#FF8465', '#FF6FA8', '#E879FF', '#C5EF5D', '#BB96FF', '#FFAC58', '#61CCFF', '#F4DFAA', '#FF8BD6', '#90EDAC']
// 어두운 값으로 바뀌는 옛 토큰(:root 값). 이 이름들은 모두 울타리에 옛 값으로 다시 적힌다
const DARK_CHANGED: Record<string, string> = {
  '--canvas': '#0A0B0E',
  '--surface': '#141417',
  '--line': '#2C2C34',
  '--line-strong': '#3C3C46',
  '--faint': '#6E6E7A',
  '--muted': '#ACACB9',
  '--ink-2': '#D3D3DB',
  '--ink': '#F8F8FB',
  '--accent': '#5B9BFF',
  '--accent-strong': '#93BDFF',
  '--accent-soft': '#1C2330',
  '--positive': '#90EDAC',
  '--positive-soft': '#143124',
  '--negative': '#FF9FB0',
  '--negative-soft': '#3B1E27',
  '--warning': '#FFD477',
  '--warning-soft': '#382A17',
  '--chart-1': '#1C2A42',
  '--chart-2': '#24406E',
  '--chart-3': '#2F5FAE',
  '--chart-4': '#5B9BFF',
  '--chart-5': '#93BDFF',
  '--chart-prev': '#8A8A96',
  '--cat-1': '#5B9BFF',
  '--cat-2': '#52E5C4',
  '--cat-3': '#FFAC58',
  '--cat-4': '#BB96FF',
  '--cat-5': '#ACACB9',
  '--r-control': '7px',
  '--r-float': '14px', // ui-mockb(ADR-094): 시안 B 창 모서리 14px(ui-glow 12px)
  '--elev-float': ELEV_FLOAT_DARK,
  // ui-mockb(ADR-094): 숫자 카드 숫자 · 제목 자간은 시안 B 값. 울타리에는 이 명세 전 값(28px · 36px · -0.01em · -0.02em)이 다시 적힌다
  '--fs-metric': 'clamp(34px, 2.65vw, 45px)',
  '--lh-metric': '1.3',
  '--ls-heading': '-0.035em',
  '--ls-display': '-0.035em',
  '--st-canvas': '#0A0B0E',
  '--st-ink': '#F8F8FB',
  '--st-ink-2': '#D3D3DB',
  '--st-muted': '#ACACB9',
  '--st-line': '#2C2C34',
  '--st-line-2': '#3C3C46',
  '--st-f90': '#52E5C4',
  '--st-ret': '#809BFF',
  '--st-ref': '#FFAC58',
  '--st-ref-2': '#5A4424',
  '--st-warn-ink': '#FFD477',
  '--st-h0': '#1A1A20',
  '--st-h1': '#1C2A42',
  '--st-h2': '#24406E',
  '--st-h3': '#2F5FAE',
  '--st-h4': '#5B9BFF',
  '--st-h5': '#93BDFF',
  '--st-up': '#FF9FB0',
  '--st-up-soft': '#3B1E27',
  ...Object.fromEntries(ST_DOC_DARK.map((hex, k) => [`--st-doc-${k + 1}`, hex])),
  '--st-card-shadow': ST_CARD_SHADOW_DARK,
  // 예약 글자색 -on 열둘은 모두 --ink(어두운 데서 옅은 바탕 위 밝은 글자, AC-17101.4). 울타리에는 옛 값(검정 · 흰)을 다시 적는다
  ...Object.fromEntries([...Object.keys(CAL_ON_TOKENS), 'cal-default-on'].map((name) => [`--${name}`, INK])),
  '--leave-annual': '#5B9BFF',
  '--leave-half': '#52E5C4',
  '--leave-family': '#BB96FF',
  '--leave-sick': '#FF8BD6',
  '--leave-maternity': '#90EDAC',
  '--leave-unpaid': '#ACACB9',
  '--staff-dot': '#FF8465',
  '--map-other': '#BB96FF',
  '--map-other-ring': '#9D7BEF',
}
const CAL_PAINTS = [...CAL_COLORS, 'default'] as const
const calSoft = (color: string) => `color-mix(in srgb, var(--cal-${color}) 24%, var(--surface))`
const CANVAS_VEIL = 'color-mix(in srgb, var(--canvas) 92%, transparent)'
// 새 토큰: 이름 → [어두운 값(:root), 밝은 값(울타리) 또는 null(울타리에 적지 않음 — 밝은 데서도 같은 값)]
const NEW_TOKENS: Record<string, [string, string | null]> = {
  '--raised': ['#1C1C21', '#FFFFFF'],
  '--canvas-veil': [CANVAS_VEIL, CANVAS_VEIL],
  '--accent-rim': ['#2F4467', '#2563EB'],
  '--action': ['#2B70E6', '#2563EB'],
  '--action-hover': ['#2765D0', '#1D4ED8'],
  '--on-action': ['#FFFFFF', null],
  '--glow': ['color-mix(in srgb, var(--accent) 17%, transparent)', 'transparent'],
  '--elev-glow': ['0 0 20px var(--glow)', 'none'],
  '--tail': ['#8B9CFF', '#2563EB'],
  '--positive-edge': ['#244439', '#CFE8D7'],
  '--negative-edge': ['#502D37', '#F6D3C2'],
  '--warning-edge': ['#524024', '#F3DDB3'],
  '--r-card': ['11px', '4px'],
  '--q-bg': ['#1A1629', '#F5F3FF'],
  '--q-bg-2': ['#201B33', '#F5F3FF'],
  '--q-edge': ['#393052', '#DDD6FE'],
  '--q-ink': ['#E3DFF0', '#374151'],
  '--q-mark': ['#BA97FF', '#6D28D9'],
  '--q-link': ['#C4AAFF', '#6D28D9'],
  ...Object.fromEntries(CAL_PAINTS.map((color): [string, [string, string]] => [`--cal-${color}-soft`, [calSoft(color), calSoft(color)]])),
}
// 새 색 토큰 가운데 Tailwind 색 이름이 되는 것(--canvas-veil · --glow · --tail · --q-bg-2는 장식 선택자 안에서만 쓴다)
const NEW_COLOR_NAMES = ['raised', 'accent-rim', 'action', 'action-hover', 'on-action', 'positive-edge', 'negative-edge', 'warning-edge', 'q-bg', 'q-edge', 'q-ink', 'q-mark', 'q-link', ...CAL_PAINTS.map((color) => `cal-${color}-soft`)]
// ui-mockb 새 토큰(specs/ui-mockb design.md §1 · §2, ADR-094): 이름 → [어두운 값(:root), 밝은 값(울타리) 또는 null(울타리에 적지 않음)].
// 글자 크기 · 줄 높이 · 로그인 자간은 울타리 안에서 쓰지 않아 다시 적지 않는다. 빛 색(--shine · --spark · --done-*)은 울타리 안에서 transparent라 장식이 사라진다
const MOCKB_TOKENS: Record<string, [string, string | null]> = {
  '--ls-body': ['-0.018em', 'normal'],
  '--ls-title': ['-0.035em', 'normal'],
  '--ls-login': ['-0.058em', null],
  '--fs-headline': ['clamp(40px, 3.46vw, 62px)', null],
  '--lh-headline': ['1.23', null],
  '--fs-headline-page': ['32px', null],
  '--lh-headline-page': ['40px', null],
  '--fs-login': ['clamp(58px, 5.08vw, 87px)', null],
  '--lh-login': ['1.16', null],
  '--fs-card-title': ['19px', null],
  '--lh-card-title': ['24px', null],
  '--r-tag': ['5px', '4px'],
  '--r-input': ['6px', '4px'],
  '--r-seg': ['8px', '4px'],
  '--r-tile': ['10px', '4px'],
  '--r-toast': ['13px', '8px'],
  '--elev-toast': ['0 8px 24px rgb(0 0 0 / 0.53)', 'none'],
  '--elev-tip': ['0 4px 12px rgb(0 0 0 / 0.4)', 'none'],
  '--field': ['#1C1C21', '#FFFFFF'],
  '--hover': ['#222229', '#F7F8FA'],
  '--well': ['#0F0F13', '#F7F8FA'],
  '--tag': ['#25252D', '#F7F8FA'],
  '--tag-ink': ['#CCCCD9', '#374151'],
  '--toast-bg': ['#27272E', '#FFFFFF'],
  '--toast-edge': ['#47474E', '#D1D5DB'],
  '--tip-bg': ['#24242C', '#FFFFFF'],
  '--alert': ['#C32E40', null],
  '--shine': ['#FFFFFF96', 'transparent'],
  '--spark': ['#FFFFFF', 'transparent'],
  '--done-glow': ['#6BFFB047', 'transparent'],
  '--done-ring': ['#77FFA7AB', 'transparent'],
  '--done-edge': ['#77FFBA88', 'transparent'],
  '--checked-bg': ['#16422E', '#ECF7EF'],
}
// ui-mockb 새 색 가운데 Tailwind 색 이름이 되는 아홉과, 장식 선택자 · 키프레임 안에서만 쓰는 여섯
const MOCKB_COLOR_NAMES = ['field', 'hover', 'well', 'tag', 'tag-ink', 'toast-bg', 'toast-edge', 'tip-bg', 'alert']
const MOCKB_DECOR_COLORS = ['shine', 'spark', 'done-glow', 'done-ring', 'done-edge', 'checked-bg']
// ui-mockb 새 글자 단계: 이름 → 자간 토큰(크기 · 줄 높이는 --fs-이름 · --lh-이름)
const MOCKB_TYPE: Record<string, 'display' | 'login' | 'title'> = { headline: 'display', 'headline-page': 'display', login: 'login', 'card-title': 'title' }
// layer 밖 :root 전부(어두운 값)
const ROOT_TOKENS: Record<string, string> = {
  ...PRE_TOKENS,
  ...DARK_CHANGED,
  ...Object.fromEntries(Object.entries(NEW_TOKENS).map(([name, [dark]]) => [name, dark])),
  ...Object.fromEntries(Object.entries(MOCKB_TOKENS).map(([name, [dark]]) => [name, dark])),
}
// 밝은 울타리([data-paper] · 인쇄 :root)의 이름 · 값: 바뀐 옛 토큰은 옛 값, 섞은 옛 토큰(--leave-*-soft)은 같은 식, 새 토큰은 밝은 값
const PAPER_TOKENS: Record<string, string> = {
  ...Object.fromEntries(Object.keys(DARK_CHANGED).map((name) => [name, PRE_TOKENS[name]!])),
  ...Object.fromEntries(Object.entries(LEAVE_SOFT_TOKENS).map(([name, value]) => [`--${name}`, value])),
  ...Object.fromEntries(Object.entries(NEW_TOKENS).flatMap(([name, [, light]]) => (light === null ? [] : [[name, light]]))),
  ...Object.fromEntries(Object.entries(MOCKB_TOKENS).flatMap(([name, [, light]]) => (light === null ? [] : [[name, light]]))),
}

// 16진수만 대문자로(글꼴 이름 같은 글자는 그대로 비교한다)
const upperHex = (value: string) => value.replace(/#[0-9a-f]{3,8}\b/gi, (hex) => hex.toUpperCase())
const normalized = (entries: Array<[string, string]> | Record<string, string>) =>
  Object.fromEntries((Array.isArray(entries) ? entries : Object.entries(entries)).map(([name, value]) => [name, upperHex(value)]))

// 글자 단계 하나의 @theme 선언: 크기·줄 높이(+ 자간). 자간은 표 값(시안 B 새 단계는 MOCKB_TYPE), 옛 별칭은 null을 준다
const spacingOf = (step: string): string | null => (step in MOCKB_TYPE ? MOCKB_TYPE[step]! : TYPE[step]![2])
const textTheme = (name: string, step: string, spacing: string | null = spacingOf(step)): Array<[string, string]> => {
  return [
    [`--text-${name}`, `var(--fs-${step})`],
    [`--text-${name}--line-height`, `var(--lh-${step})`],
    ...(spacing ? ([[`--text-${name}--letter-spacing`, `var(--ls-${spacing})`]] as Array<[string, string]>) : []),
  ]
}

// layer 밖 :root 규칙들의 몸통
const rootBodies = () =>
  rules(outsideLayers(globals()))
    .filter(([s]) => s === ':root')
    .map(([, body]) => body)
// layer 밖 맨 위 규칙 가운데 머리가 head인 것의 몸통 전부
const topBodies = (head: string) =>
  rules(outsideLayers(globals()))
    .filter(([s]) => s.replace(/\s+/g, ' ') === head)
    .map(([, body]) => body)
// 밝은 울타리 블록(ui-glow AC-17102.1): layer 밖 [data-paper] 하나. 없으면 빈 글
const paperBody = () => topBodies('[data-paper]')[0] ?? ''
// 인쇄 블록 안의 규칙들(AC-17102.2)
const printRules = () => rules(topBodies('@media print')[0] ?? '').map(([sel, body]): [string, string] => [sel.replace(/\s+/g, ' '), body])
// '속성: 값' 가운데 변수가 아닌 것(color-scheme 같은)
const plainDecls = (body: string) =>
  body
    .split(';')
    .map((d) => d.trim().replace(/\s+/g, ' '))
    .filter((d) => d && !d.startsWith('--'))

// @theme 블록들: [머리('@theme inline' 등), 몸통]
function themeBlocks(): Array<[string, string]> {
  const css = globals()
  const out: Array<[string, string]> = []
  const head = /@theme\b[^{;]*\{/g
  for (let m = head.exec(css); m !== null; m = head.exec(css)) {
    const body = blockBody(css.slice(m.index), /@theme\b[^{;]*\{/)
    if (body !== null) out.push([m[0].slice(0, -1).trim().replace(/\s+/g, ' '), body])
  }
  return out
}
const themeDecls = () => themeBlocks().flatMap(([, body]) => declarations(body))

// globals.css를 실제 Tailwind(postcss)로 돌린다. extra는 inline으로 더 만들 클래스
async function tailwindCss(extra: string[] = []): Promise<string> {
  const { default: postcss } = await import('postcss')
  const { default: tailwind } = await import('@tailwindcss/postcss')
  const source = extra.length > 0 ? `${read('src/app/globals.css')}\n@source inline("${extra.join(' ')}");\n` : read('src/app/globals.css')
  const result = await postcss([tailwind({ base: ROOT, optimize: false })]).process(source, {
    from: join(ROOT, 'src/app/globals.css'),
  })
  return result.css
}
// 만든 CSS에서 클래스 하나의 규칙 몸통(공백을 하나로). 없으면 null
const utility = (css: string, selector: string) =>
  css.replace(/\s+/g, ' ').match(new RegExp(`(?:^|[\\s}])${selector.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')} \\{([^}]*)\\}`))?.[1] ?? null

describe('AC-013.1: Tailwind 불러오기 (Preflight 없음)', () => {
  it('AC-013.1: globals.css 맨 앞은 layer 순서 선언이고, Tailwind는 theme·utilities만 layer로 불러온다', () => {
    const css = globals()
    expect(css.trimStart().startsWith('@layer theme, base, components, utilities;'), 'layer 순서 선언이 맨 앞이 아니다').toBe(true)
    const imports = [...css.matchAll(/@import\s+[^;]+;/g)].map((m) => m[0].replace(/'/g, '"').replace(/\s+/g, ' '))
    expect(imports).toEqual([
      '@import "tailwindcss/theme.css" layer(theme);',
      '@import "tailwindcss/utilities.css" layer(utilities) source("../");',
    ])
  })

  it('AC-013.1: Tailwind는 src/ 안 소스만 보고 시험 파일(*.test.ts·*.test.tsx)은 보지 않는다 — 문서·명세·시험 글자에만 있는 클래스를 만들지 않는다', async () => {
    const css = globals()
    expect(css).toContain('@source not "../**/*.test.ts";')
    expect(css).toContain('@source not "../**/*.test.tsx";')
    // 실제 Tailwind로 돌려 본다(저장소 뿌리를 base로 줘도 src/만 본다)
    const { default: postcss } = await import('postcss')
    const { default: tailwind } = await import('@tailwindcss/postcss')
    const result = await postcss([tailwind({ base: ROOT, optimize: false })]).process(read('src/app/globals.css'), {
      from: join(ROOT, 'src/app/globals.css'),
    })
    const out = result.css
    // 앱 화면이 쓰는 클래스는 그대로 만든다(개편 뒤에도 남는 것만 고른다, b2b-redesign design.md)
    for (const cls of ['.max-md\\:hidden', '.flex-\\[1_1_160px\\]', '.shadow-float']) {
      expect(out, cls).toContain(cls)
    }
    // 시험 글자(hasNone의 'overflow-hidden')·문서·시안(rounded-2xl·text-4xl)에만 있는 클래스는 만들지 않는다
    for (const cls of ['.overflow-hidden {', '.rounded-2xl {', '.text-4xl {']) expect(out, cls).not.toContain(cls)
  }, 30_000)

  it('AC-013.1: Preflight(기본 초기화)를 불러오지 않는다', () => {
    const css = globals()
    expect(css).not.toMatch(/preflight/i)
    expect(css).not.toMatch(/@import\s+["']tailwindcss["']/)
    expect(css).not.toMatch(/@tailwind\b/)
  })
})

describe('AC-202.2: @theme inline은 토큰을 var()로만 가리킨다', () => {
  it('AC-202.2: @theme 블록은 @theme inline 하나이고, 값은 var(--토큰)과 기본값 지우기(initial) 네 줄뿐이다 — 16진수·px·em을 직접 쓰지 않는다', () => {
    const blocks = themeBlocks()
    expect(blocks.map(([head]) => head)).toEqual(['@theme inline'])
    const [, body] = blocks[0]
    expect(body, '@theme inline 안에 16진수·px·em 값이 있다').not.toMatch(/#[0-9a-f]{3,8}\b|\d(px|r?em)\b/i)
    const decls = declarations(body)
    for (const [name, value] of decls) {
      if (name.endsWith('-*')) expect(value, name).toBe('initial')
      else expect(value, name).toMatch(/^var\(--[\w-]+\)$/)
    }
    // 가리키는 변수는 모두 :root 토큰이다(별칭을 다시 가리키지 않는다). ui-glow 새 토큰(AC-17101.2) 포함
    for (const [name, value] of decls.filter(([n]) => !n.endsWith('-*'))) {
      expect(Object.keys(ROOT_TOKENS), `${name}: ${value}`).toContain(value.slice(4, -1))
    }
  })

  it('AC-202.2: --color-*·--radius-*·--shadow-*·--text-*: initial 네 줄이 있고, 각 이름 공간의 다른 선언보다 앞에 있다', () => {
    const decls = themeDecls()
    const wipes = decls.filter(([name]) => name.endsWith('-*')).map(([name]) => name)
    expect(wipes.sort()).toEqual(['--color-*', '--radius-*', '--shadow-*', '--text-*'])
    for (const wipe of wipes) {
      const prefix = wipe.slice(0, -1)
      const first = decls.findIndex(([name]) => name.startsWith(prefix))
      expect(decls[first][0], `${wipe}가 ${prefix} 선언보다 뒤에 있다`).toBe(wipe)
    }
  })

  it('AC-202.2·AC-4416.1·AC-8503.1·AC-17101.2: 색은 :root 색 토큰 전부(차트·항목 색, 통계 화면 st-* 31색(inj-week AC-8403.2 오름 빨강 둘 · stats-board AC-10048.1 원장님 색 12가지 포함), 예약 색판 cal-* 11색·글자색·기본 색, 직원·지도 전용 색, ui-glow 새 색(올림 · 기본 단추 · 테두리 · Q 띠 · 예약 옅은 바탕 열둘) 포함)를 같은 이름으로 가리키고, 옛 색 별칭(ok·danger·warn)은 남지 않는다', () => {
    const colors = themeDecls().filter(([name]) => name.startsWith('--color-') && name !== '--color-*')
    const names = colors.map(([name]) => name)
    expect(names.length, '같은 색 이름을 두 번 선언했다').toBe(new Set(names).size)
    expect(Object.fromEntries(colors)).toEqual({
      ...Object.fromEntries(Object.keys(COLOR_TOKENS).map((name) => [`--color-${name}`, `var(--${name})`])),
      ...Object.fromEntries(Object.entries(OLD_COLORS).map(([old, token]) => [`--color-${old}`, `var(--${token})`])),
      ...Object.fromEntries(Object.keys(ST_COLOR_TOKENS).map((name) => [`--color-${name}`, `var(--${name})`])),
      ...Object.fromEntries(Object.keys(CAL_ALL).map((name) => [`--color-${name}`, `var(--${name})`])),
      ...Object.fromEntries(NEW_COLOR_NAMES.map((name) => [`--color-${name}`, `var(--${name})`])),
      ...Object.fromEntries(MOCKB_COLOR_NAMES.map((name) => [`--color-${name}`, `var(--${name})`])),
    })
    // 장식 선택자 안에서만 쓰는 넷(+ ui-mockb 빛 색 여섯)은 Tailwind 이름이 없다
    for (const name of ['canvas-veil', 'glow', 'tail', 'q-bg-2', ...MOCKB_DECOR_COLORS]) expect(names, name).not.toContain(`--color-${name}`)
  })

  it('AC-202.2·AC-4416.1·AC-17101.2: 모서리는 control·float(+ 카드 모서리 card는 새 --r-card)와 통계 화면 st·st-sm, 그림자는 float · glow(--elev-glow)와 통계 화면 카드(st-card)다', () => {
    const decls = themeDecls()
    const radii = decls.filter(([name]) => name.startsWith('--radius-') && name !== '--radius-*')
    expect(Object.fromEntries(radii)).toEqual({
      '--radius-control': 'var(--r-control)',
      '--radius-float': 'var(--r-float)',
      // ui-mockb(ADR-094): 꼬리표 · 입력 · 나눔 단추 홈 · 숫자 카드 · 알림 띠 모서리
      ...Object.fromEntries(['tag', 'input', 'seg', 'tile', 'toast'].map((name) => [`--radius-${name}`, `var(--r-${name})`])),
      ...Object.fromEntries(Object.entries(OLD_RADII).map(([old, token]) => [`--radius-${old}`, `var(--${token})`])),
      '--radius-st': 'var(--st-r)',
      '--radius-st-sm': 'var(--st-r-sm)',
    })
    const shadows = decls.filter(([name]) => name.startsWith('--shadow-') && name !== '--shadow-*')
    expect(shadows).toEqual([
      ['--shadow-float', 'var(--elev-float)'],
      ['--shadow-glow', 'var(--elev-glow)'],
      ['--shadow-st-card', 'var(--st-card-shadow)'],
    ])
  })

  it('AC-202.2·AC-4416.1·AC-17201.3: 글자는 11단계(크기·줄 높이, heading·heading-m·metric은 --ls-heading, display·display-m은 --ls-display, title·subtitle은 --ls-title)와 시안 B 넷(headline · headline-page · login · card-title), 통계 화면 크기 여섯(st-15·17·18·22·34·40, 크기만)이고, 옛 별칭은 표의 단계 크기 · 줄 높이를 그대로 가리킨다(자간 없음)', () => {
    const texts = themeDecls().filter(([name]) => name.startsWith('--text-') && name !== '--text-*')
    const names = texts.map(([name]) => name)
    expect(names.length, '같은 글자 이름을 두 번 선언했다').toBe(new Set(names).size)
    expect(Object.fromEntries(texts)).toEqual(
      Object.fromEntries([
        ...Object.keys(TYPE).flatMap((step) => textTheme(step, step)),
        ...Object.keys(MOCKB_TYPE).flatMap((step) => textTheme(step, step)),
        ...Object.entries(OLD_TEXT).flatMap(([old, step]) => textTheme(old, step, null)),
        ...ST_TEXT_SIZES.map((size) => [`--text-st-${size}`, `var(--fs-st-${size})`]),
      ]),
    )
  })

  it('AC-4416.1: 통계 화면 이름은 @theme inline 안에서 시간 토큰(--st-t-*)·휴대폰 값을 가리키지 않는다 — 시간은 globals.css 움직임 규칙만 쓴다', () => {
    const themeText = themeBlocks().map(([, body]) => body).join('\n')
    expect(themeText).not.toContain('--st-t-')
    expect(themeText).not.toMatch(/@media/)
  })

  it('AC-4416.1: 실제 Tailwind로 돌리면 통계 화면 클래스(bg-st-f90·text-st-34·border-st-line·rounded-st·rounded-st-sm·shadow-st-card)는 var(토큰)을 쓰고, 표에 없는 이름(text-st-16·bg-st-blue)은 만들어지지 않는다', async () => {
    const css = await tailwindCss([
      ...Object.keys(ST_COLOR_TOKENS).map((name) => `bg-${name}`),
      ...ST_TEXT_SIZES.map((size) => `text-st-${size}`),
      'text-st-ink',
      'border-st-line',
      'rounded-st',
      'rounded-st-sm',
      'shadow-st-card',
      'rounded-full',
      'text-st-16',
      'bg-st-blue',
      'rounded-st-lg',
      'shadow-st',
    ])
    for (const name of Object.keys(ST_COLOR_TOKENS)) expect(utility(css, `.bg-${name}`), name).toContain(`background-color: var(--${name})`)
    for (const size of ST_TEXT_SIZES) {
      const rule = utility(css, `.text-st-${size}`)
      expect(rule, `.text-st-${size}가 없다`).not.toBeNull()
      expect(rule).toContain(`font-size: var(--fs-st-${size})`)
    }
    expect(utility(css, '.text-st-ink')).toContain('color: var(--st-ink)')
    expect(utility(css, '.border-st-line')).toContain('border-color: var(--st-line)')
    expect(utility(css, '.rounded-st')).toContain('border-radius: var(--st-r)')
    expect(utility(css, '.rounded-st-sm')).toContain('border-radius: var(--st-r-sm)')
    expect(utility(css, '.shadow-st-card')).toContain('--tw-shadow: var(--st-card-shadow)')
    // 스위치·꼬리표의 둥근 끝(rounded-full)은 Tailwind 기본 이름이 그대로 만든다(토큰 없음)
    expect(utility(css, '.rounded-full')).not.toBeNull()
    for (const gone of ['.text-st-16', '.bg-st-blue', '.rounded-st-lg', '.shadow-st']) expect(utility(css, gone), gone).toBeNull()
  }, 30_000)

  // ui-glow(AC-17101.1 · AC-17102.1): :root는 어두운 원장님 색 열둘, 시안 밝은 값은 [data-paper] · 인쇄 :root에 그대로
  it('AC-10048.1·AC-17101.1·AC-17102.1: 원장님 색 12가지 — layer 밖 :root에 --st-doc-1~12가 차례로 어두운 값 한 번씩, [data-paper]에 시안 밝은 값 한 번씩, @theme inline에 --color-st-doc-{n}: var(--st-doc-{n}) 열둘이 차례로 있다(16진수는 토큰 블록에만)', () => {
    const want = ['#2563EB', '#0D9488', '#EA580C', '#9F1239', '#C026D3', '#65A30D', '#7C3AED', '#B7791F', '#0284C7', '#92400E', '#DB2777', '#15803D']
    expect(ST_DOC).toEqual(want.map((_, k) => `st-doc-${k + 1}`))
    const root = declarations(rootBodies().join('\n')).filter(([name]) => name.startsWith('--st-doc-'))
    expect(root.map(([name, value]) => [name, upperHex(value)])).toEqual(ST_DOC_DARK.map((hex, k) => [`--st-doc-${k + 1}`, hex]))
    const paper = declarations(paperBody()).filter(([name]) => name.startsWith('--st-doc-'))
    expect(paper.map(([name, value]) => [name, upperHex(value)])).toEqual(want.map((hex, k) => [`--st-doc-${k + 1}`, hex]))
    const theme = themeDecls().filter(([name]) => name.startsWith('--color-st-doc-'))
    expect(theme).toEqual(want.map((_, k) => [`--color-st-doc-${k + 1}`, `var(--st-doc-${k + 1})`]))
    // 이 명세 전 토큰 값은 울타리 안에 그대로다
    const all = Object.fromEntries(declarations(paperBody()).map(([name, value]) => [name, upperHex(value)]))
    expect([all['--accent'], all['--st-f90'], all['--cat-1'], all['--cat-2'], all['--cat-3'], all['--cat-4'], all['--cat-5']]).toEqual(['#2563EB', '#0D9488', '#2563EB', '#0F766E', '#B45309', '#6D28D9', '#6B7280'])
  })

  it('AC-10048.1: 실제 Tailwind로 돌리면 bg-st-doc-1 · text-st-doc-12 · stroke-st-doc-10 · fill-st-doc-10이 var(--st-doc-…)를 쓰고, 없는 열셋째(text-st-doc-13)는 만들어지지 않는다', async () => {
    const css = await tailwindCss(['bg-st-doc-1', 'text-st-doc-12', 'stroke-st-doc-10', 'fill-st-doc-10', 'text-st-doc-13'])
    expect(utility(css, '.bg-st-doc-1')).toContain('background-color: var(--st-doc-1)')
    expect(utility(css, '.text-st-doc-12')).toContain('color: var(--st-doc-12)')
    expect(utility(css, '.stroke-st-doc-10')).toContain('stroke: var(--st-doc-10)')
    expect(utility(css, '.fill-st-doc-10')).toContain('fill: var(--st-doc-10)')
    expect(utility(css, '.text-st-doc-13')).toBeNull()
  }, 30_000)

  it('AC-202.2: 글꼴은 --font-sans: var(--font-ui) 하나다', () => {
    const fonts = themeDecls().filter(([name]) => name.startsWith('--font-'))
    expect(fonts).toEqual([['--font-sans', 'var(--font-ui)']])
  })

  it('AC-202.2·AC-17106.4: 실제 Tailwind로 돌리면 토큰 클래스는 var(토큰)을 쓰고(rounded-card는 --r-card), 지운 기본 이름(text-sm·rounded-lg·shadow-md·bg-blue-500)은 만들어지지 않는다', async () => {
    const steps = [...Object.keys(TYPE), ...Object.keys(MOCKB_TYPE)]
    const olds = Object.keys(OLD_TEXT)
    const css = await tailwindCss([
      ...steps.map((s) => `text-${s}`),
      ...olds.map((s) => `text-${s}`),
      'bg-ink',
      'bg-chart-3',
      'rounded-control',
      'rounded-float',
      'rounded-card',
      'shadow-float',
      'font-sans',
      'text-sm',
      'rounded-lg',
      'shadow-md',
      'bg-blue-500',
    ])
    const small = utility(css, '.text-small')
    expect(small, '.text-small이 없다').not.toBeNull()
    expect(small).toContain('font-size: var(--fs-small)')
    expect(small).toMatch(/line-height: [^;]*var\(--lh-small\)/)
    // 옛 별칭(table · panel · title-sm)은 크기 · 줄 높이만 가리킨다
    for (const [name, step, spacing] of [...steps.map((s) => [s, s, spacingOf(s)]), ...Object.entries(OLD_TEXT).map(([old, s]) => [old, s, null])] as Array<[string, string, string | null]>) {
      const rule = utility(css, `.text-${name}`)
      expect(rule, `.text-${name}가 없다`).not.toBeNull()
      expect(rule, name).toContain(`font-size: var(--fs-${step})`)
      expect(rule, name).toMatch(new RegExp(`line-height: [^;]*var\\(--lh-${step}\\)`))
      if (spacing) expect(rule, name).toMatch(new RegExp(`letter-spacing: [^;]*var\\(--ls-${spacing}\\)`))
      else expect(rule, name).not.toContain('letter-spacing')
    }
    expect(utility(css, '.bg-ink')).toContain('background-color: var(--ink)')
    expect(utility(css, '.bg-chart-3')).toContain('background-color: var(--chart-3)')
    expect(utility(css, '.rounded-control')).toContain('border-radius: var(--r-control)')
    expect(utility(css, '.rounded-float')).toContain('border-radius: var(--r-float)')
    expect(utility(css, '.rounded-card')).toContain('border-radius: var(--r-card)')
    expect(utility(css, '.shadow-float')).toContain('--tw-shadow: var(--elev-float)')
    expect(utility(css, '.font-sans')).toContain('font-family: var(--font-ui)')
    for (const gone of ['.text-sm', '.rounded-lg', '.shadow-md', '.bg-blue-500']) expect(utility(css, gone), gone).toBeNull()
    // .app-ui 초기화가 쓰는 --color-canvas·--color-ink는 theme 층에 만들어져 토큰을 가리킨다(화면 바탕이 비지 않는다)
    const flat = css.replace(/\s+/g, ' ')
    expect(flat).toContain('--color-canvas: var(--canvas);')
    expect(flat).toContain('--color-ink: var(--ink);')
  }, 30_000)
})

// ---------- google-link AC-8503.1: 예약 색판 = 구글 일정 11색 + 캘린더 기본 색 (design.md 10-1 '색 표') ----------
describe('AC-8503.1: 예약 색판 --cal-* 11색·글자색·캘린더 기본 색은 :root에 있고 Tailwind 색 이름이 된다', () => {
  it('AC-8503.1: 색 이름은 types/calendar.ts CAL_COLORS 11개(구글 colorId 1~11 차례)와 같은 차례다', () => {
    expect(Object.keys(CAL_COLOR_TOKENS)).toHaveLength(11)
    expect(Object.keys(CAL_COLOR_TOKENS)).toEqual(CAL_COLORS.map((color) => `cal-${color}`))
    expect(Object.keys(CAL_ON_TOKENS)).toEqual(CAL_COLORS.map((color) => `cal-${color}-on`))
  })

  // ui-glow(AC-17101.4 · AC-17102.1): :root의 -on은 모두 var(--ink)이고, 옛 검정 · 흰 글자색은 [data-paper]에 그대로 있다
  it('AC-8503.1·AC-17101.4·AC-17102.1: :root에 11색이 design.md 색 표 hex 그대로, 캘린더 기본 색은 #4285F4로 한 번씩 있고, 글자색(-on)은 :root에서 모두 var(--ink), [data-paper]에서 옛 검정(var(--ink))·흰(#FFFFFF)이다', () => {
    const root = Object.fromEntries(declarations(rootBodies().join('\n')).map(([name, value]) => [name, upperHex(value)]))
    const paper = Object.fromEntries(declarations(paperBody()).map(([name, value]) => [name, upperHex(value)]))
    for (const [name, value] of Object.entries(CAL_TOKENS)) expect(name in DARK_CHANGED ? paper[name] : root[name], name).toBe(upperHex(value))
    for (const name of Object.keys(CAL_TOKENS).filter((n) => n in DARK_CHANGED)) expect(root[name], name).toBe(upperHex(DARK_CHANGED[name]!))
    expect(root['--cal-tomato']).toBe('#D50000')
    expect(root['--cal-banana-on']).toBe('var(--ink)')
    expect(root['--cal-blueberry-on']).toBe('var(--ink)')
    expect(paper['--cal-banana-on']).toBe('var(--ink)')
    expect(paper['--cal-blueberry-on']).toBe('#FFFFFF')
    // 옅은 바탕을 섞는 값은 :root 토큰만 가리킨다(16진수를 다시 쓰지 않는다)
    for (const name of Object.keys(LEAVE_SOFT_TOKENS)) expect(root[`--${name}`], name).not.toMatch(/#/)
  })

  // ui-glow(AC-17101.4): 예약 칸은 옅은 바탕 + 색 테두리로 바뀌어 cal-*-soft 열둘이 생겼다(옛 20색 이름은 그대로 없다)
  it('AC-8503.1·AC-17101.4: 옛 20색 이름(cal-blue 등)은 :root·@theme inline 어디에도 없고, 예약 색 옅은 바탕(cal-*-soft)은 11색 + 기본 색 열둘뿐이다', () => {
    const names = [...declarations(rootBodies().join('\n')), ...themeDecls()].map(([name]) => name)
    expect(names.filter((name) => name.startsWith('--cal-') && name.endsWith('-soft'))).toEqual(CAL_PAINTS.map((color) => `--cal-${color}-soft`))
    expect(names.filter((name) => name.startsWith('--color-cal-') && name.endsWith('-soft'))).toEqual(CAL_PAINTS.map((color) => `--color-cal-${color}-soft`))
    for (const old of OLD_CAL) expect(names.filter((name) => name === `--cal-${old}` || name === `--color-cal-${old}` || name === `--cal-${old}-soft`), old).toEqual([])
  })

  it('AC-8503.1·AC-17101.4: 실제 Tailwind로 돌리면 11색과 기본 색의 bg-cal-*·text-cal-*-on·bg-cal-*-soft는 var(토큰)을 쓰고, 옛 이름(bg-cal-blue·bg-cal-blue-soft·bg-cal-gold)은 만들어지지 않는다', async () => {
    const paints = [...CAL_COLORS, 'default']
    const css = await tailwindCss([
      ...paints.flatMap((color) => [`bg-cal-${color}`, `text-cal-${color}-on`, `bg-cal-${color}-soft`]),
      'bg-cal-blue',
      'bg-cal-blue-soft',
      'bg-cal-gold',
    ])
    for (const color of paints) {
      expect(utility(css, `.bg-cal-${color}`), color).toContain(`background-color: var(--cal-${color})`)
      expect(utility(css, `.text-cal-${color}-on`), color).toContain(`color: var(--cal-${color}-on)`)
      expect(utility(css, `.bg-cal-${color}-soft`), color).toContain(`background-color: var(--cal-${color}-soft)`)
    }
    for (const gone of ['.bg-cal-blue', '.bg-cal-blue-soft', '.bg-cal-gold']) expect(utility(css, gone), gone).toBeNull()
  }, 30_000)

  // ui-glow(AC-17101.1): 값은 어두운 값으로 바뀌었다(옛 값은 [data-paper] — AC-17102.1 시험). 여기서는 Tailwind 이름만 본다
  it('AC-8503.1·AC-17101.1: 직원·지도 전용 토큰(--leave-*·--staff-dot·--map-other*)은 Tailwind 색 이름이 된다', async () => {
    const css = await tailwindCss(['bg-leave-annual-soft', 'text-leave-unpaid', 'border-leave-sick', 'bg-staff-dot', 'bg-map-other', 'ring-map-other-ring'])
    expect(utility(css, '.bg-leave-annual-soft')).toContain('background-color: var(--leave-annual-soft)')
    expect(utility(css, '.text-leave-unpaid')).toContain('color: var(--leave-unpaid)')
    expect(utility(css, '.border-leave-sick')).toContain('border-color: var(--leave-sick)')
    expect(utility(css, '.bg-staff-dot')).toContain('background-color: var(--staff-dot)')
    expect(utility(css, '.bg-map-other')).toContain('background-color: var(--map-other)')
  }, 30_000)
})

describe('AC-11302.4: 카톡 말풍선 색 셋은 시안 값이고 TalkBubble만 쓴다', () => {
  it('AC-11302.4: :root에 --talk-bg·--talk-head·--talk-mark가 시안 값으로 한 번씩 있고 Tailwind 색 이름이 된다', async () => {
    for (const [name, value] of Object.entries(TALK_TOKENS)) expect(globals().split(`--${name}: ${value};`).length - 1, name).toBe(1)
    const css = await tailwindCss(Object.keys(TALK_TOKENS).map((name) => `bg-${name}`))
    for (const name of Object.keys(TALK_TOKENS)) expect(utility(css, `.bg-${name}`)).toContain(`background-color: var(--${name})`)
  }, 30_000)

  it('AC-11302.4: 화면 소스에서 talk-* 색을 쓰는 파일은 TalkBubble.tsx 하나다', () => {
    const files = readdirSync(join(ROOT, 'src'), { recursive: true, encoding: 'utf8' })
      .map((name) => `src/${name.replace(/\\/g, '/')}`)
      .filter((name) => /\.(tsx?|css)$/.test(name) && !/\.test\.tsx?$/.test(name) && name !== 'src/app/globals.css')
    expect(files.filter((name) => /\btalk-(bg|head|mark)\b/.test(read(name)))).toEqual(['src/components/kakao/TalkBubble.tsx'])
  }, 30_000)
})

describe('AC-013.1: 앱 초기화는 .app-ui 안에만', () => {
  const base = () => {
    const bodies = layerBodies(globals(), 'base')
    expect(bodies.length, '@layer base 블록이 없다').toBeGreaterThan(0)
    return bodies.flatMap(rules)
  }
  const find = (selector: RegExp) => base().find(([s]) => splitSelectors(s).some((part) => selector.test(part)))?.[1] ?? ''

  it('AC-013.1·AC-17102.3: @layer base는 .app-ui로 시작하는 앱 초기화(+ 랜딩 a, 밝은 울타리 [data-paper] 한 줄)뿐이고, layer 밖에는 .app-ui가 없다', () => {
    const appRules = base().filter(([s]) => !(s in LANDING_BASE) && s !== '[data-paper]')
    expect(appRules.length).toBeGreaterThan(0)
    for (const [s] of appRules) {
      for (const part of splitSelectors(s)) expect(part, part).toMatch(/^\.app-ui(?![\w-])/)
    }
    expect(outsideLayers(globals())).not.toContain('.app-ui')
  })

  it('AC-013.1: 뿌리는 바탕 canvas·고정폭 숫자·keep-all', () => {
    const root = find(/^\.app-ui$/)
    expect(root).toMatch(/background(-color)?:\s*var\(--color-canvas\)/)
    expect(root).toMatch(/font-variant-numeric:\s*tabular-nums/)
    expect(root).toMatch(/word-break:\s*keep-all/)
  })

  it('AC-013.1: 안쪽 요소는 border-box·여백 0, 단추·입력란은 글꼴·색 상속', () => {
    const all = find(/^\.app-ui \*$/)
    expect(all).toMatch(/box-sizing:\s*border-box/)
    expect(all).toMatch(/margin:\s*0/)
    const controls = find(/^\.app-ui (:where\()?button\b/)
    expect(controls).toMatch(/font:\s*inherit/)
    expect(controls).toMatch(/color:\s*inherit/)
    expect(base().find(([s]) => /input/.test(s)), '입력란 초기화가 없다').toBeDefined()
  })
})

describe('AC-202.1·AC-17102.1: 토큰 값은 layer 밖 :root(어두운 값)와 밝은 울타리 · 인쇄 블록', () => {
  it('AC-202.1·AC-4416.1·AC-17101.3·AC-17102.2: layer 밖 :root는 하나이고 변수 선언과 color-scheme: dark만 있다 — 그 밖의 :root는 통계 화면 휴대폰 값 한 곳(@media (max-width: 767.98px))과 인쇄 블록 한 곳뿐이다', () => {
    const bodies = rootBodies()
    expect(bodies.length, 'layer 밖 :root는 하나다').toBe(1)
    expect(plainDecls(bodies[0]), ':root에 변수 말고 다른 선언이 있다').toEqual(['color-scheme: dark'])
    // layer 안이나 다른 곳에 :root를 또 두지 않는다(휴대폰 값 블록 · 인쇄 블록 하나씩만 더 있다)
    expect([...globals().matchAll(/:root\b/g)].length, 'globals.css의 :root 개수').toBe(3)
    expect(printRules().filter(([sel]) => sel === ':root')).toHaveLength(1)
    const phone = rules(outsideLayers(globals())).filter(([s]) => s.replace(/\s+/g, ' ') === ST_PHONE_HEAD)
    expect(phone.length, `${ST_PHONE_HEAD} 블록은 하나다`).toBe(1)
    expect(rules(phone[0][1]).map(([s]) => s)).toEqual([':root'])
  })

  it('AC-4416.1: 768px 미만에서 바뀌는 통계 화면 값은 --st-r 12px·--fs-st-34 28px·--fs-st-40 34px 셋뿐이고, 지금 토큰은 휴대폰에서도 바꾸지 않는다', () => {
    const phone = rules(outsideLayers(globals())).find(([s]) => s.replace(/\s+/g, ' ') === ST_PHONE_HEAD)
    expect(phone, `${ST_PHONE_HEAD} 블록이 없다`).toBeDefined()
    const [[, body]] = rules(phone![1])
    const statements = body.split(';').map((d) => d.trim()).filter(Boolean)
    expect(statements.filter((d) => !d.startsWith('--')), '휴대폰 :root에 변수 말고 다른 선언이 있다').toEqual([])
    expect(Object.fromEntries(declarations(body))).toEqual(ST_PHONE)
    // 바뀌는 이름은 모두 :root에 PC 값이 있는 통계 화면 토큰이다
    for (const name of Object.keys(ST_PHONE)) expect(Object.keys(ST_TOKENS), name).toContain(name)
  })

  // ui-glow(AC-17102.1): 이 명세 전 값은 바뀐 이름이면 [data-paper]에, 바뀌지 않은 이름(글자 크기 · 간격 · 글꼴 · 시간 · talk · cal 11색)이면 :root에 글자 그대로 있다
  it('AC-4416.1·AC-17102.1: 이 명세 전 토큰 값은 그대로 남는다 — 통계 화면 이름(--st-*·--fs-st-*)은 지금 토큰 이름과 겹치지 않는다', () => {
    const current = Object.keys(TOKENS).filter((name) => !(name in ST_TOKENS))
    expect(current.length, '지금 토큰 표').toBeGreaterThan(40)
    for (const name of Object.keys(ST_TOKENS)) expect(name, name).toMatch(/^--(?:st|fs-st)-[\w-]+$/)
    expect(current.filter((name) => /^--(?:st|fs-st)-/.test(name))).toEqual([])
    const root = Object.fromEntries(declarations(rootBodies().join('\n')).map(([name, value]) => [name, upperHex(value)]))
    const paper = Object.fromEntries(declarations(paperBody()).map(([name, value]) => [name, upperHex(value)]))
    for (const name of Object.keys(PRE_TOKENS)) expect(name in PAPER_TOKENS ? paper[name] : root[name], name).toBe(upperHex(PRE_TOKENS[name]!))
    // 신환은 --accent, 옅은 노랑은 --warning-soft를 그대로 쓴다(울타리 안 값)
    expect(paper['--accent']).toBe('#2563EB')
    expect(paper['--warning-soft']).toBe('#FDF4E3')
    expect(root['--fs-body']).toBe('14px')
  })

  it('AC-202.1·AC-007.1·AC-4416.1·AC-17101.1·AC-17101.2: :root에 어두운 토큰 표(통계 화면 토큰 · ui-glow 새 토큰 포함)의 이름·값이 한 번씩 있고, 그 밖에는 design.md 랜딩 별칭과 업무일지 양식 색 넷만 있다(16진수는 대소문자 무시)', () => {
    const decls = declarations(rootBodies().join('\n'))
    const names = decls.map(([name]) => name)
    expect(names.length, '같은 변수를 두 번 선언했다').toBe(new Set(names).size)
    expect(normalized(decls)).toEqual(normalized({ ...ROOT_TOKENS, ...LANDING_ALIASES, ...WORKLOG_SHEET_TOKENS }))
  })

  it('AC-202.1: 랜딩 별칭 값은 :root 토큰 하나를 가리키는 var()뿐이다(16진수·섞은 색·숫자 값 없음)', () => {
    const root = Object.fromEntries(declarations(rootBodies().join('\n')))
    for (const name of Object.keys(LANDING_ALIASES)) {
      expect(Object.keys(ROOT_TOKENS), `${name}는 토큰 이름과 겹치면 안 된다`).not.toContain(name)
      const value = root[name]
      expect(value, `:root에 ${name}가 없다`).toBeDefined()
      expect(value, name).toMatch(/^var\(--[\w-]+\)$/)
      expect(Object.keys(ROOT_TOKENS), `${name}: ${value}`).toContain(value.slice(4, -1))
    }
  })
})

// ---------- worklog AC-007.1: 업무일지 양식 색 넷 (design.md 12절) ----------

describe('AC-007.1: 업무일지 양식 색 넷은 :root에만 있고 Tailwind 색 이름이 되지 않는다', () => {
  it('AC-007.1: :root에 넷이 값까지 그대로 한 번씩 있다', () => {
    const decls = declarations(rootBodies().join('\n'))
    for (const [name, value] of Object.entries(WORKLOG_SHEET_TOKENS)) {
      expect(decls.filter(([n]) => n === name).map(([, v]) => upperHex(v)), name).toEqual([upperHex(value)])
    }
  })

  it('AC-007.1: @theme inline은 넷을 가리키지 않는다(--xl- 글자가 없다)', () => {
    const themeText = themeBlocks().map(([, body]) => body).join('\n')
    expect(themeText.length, '빈 검사가 아니다').toBeGreaterThan(0)
    expect(themeText).not.toContain('xl-ink')
    expect(themeText).not.toContain('xl-lav')
    expect(themeText).not.toContain('xl-gray')
    expect(themeText).not.toContain('xl-focus')
  })

  it('AC-007.1: 실제 Tailwind로 돌려도 넷의 색 클래스(bg-xl-lav 같은)는 만들어지지 않는다', async () => {
    const classes = ['bg-xl-ink', 'bg-xl-lav', 'bg-xl-gray', 'bg-xl-focus', 'text-xl-ink', 'border-xl-ink', 'outline-xl-focus']
    const css = await tailwindCss(classes)
    for (const name of classes) expect(utility(css, `.${name}`), name).toBeNull()
    // 빈 검사가 아니다: 토큰 색 클래스는 같은 방식으로 만들어진다
    expect(utility(await tailwindCss(['bg-ink']), '.bg-ink')).not.toBeNull()
  }, 30_000)
})

// ---------- AC-202.3: 색 글자가 있는 곳 ----------

// 16진수 색(# + 3·4·6·8자리)과 함수 색. '#top'·'#features' 같은 링크 조각은 잡지 않는다
const HEX = /#(?:[0-9a-f]{8}|[0-9a-f]{6}|[0-9a-f]{3,4})(?![\w-])/gi
const COLOR_FN = /\b(?:rgba?|hsla?|color-mix)\(/gi
// 16진수 색을 둘 수 있는 파일: 로고 두 색, 구글 상표 네 색,
// 휴진 안내문 그림(인쇄물이라 테마 색을 직접 쓴다 — ADR-028): 그림 글자색·흰색, 테마 강조색 23개,
// 환자 안내문 그림(ADR-028 덧붙임, specs/forms-guide AC-4510.2): 로고색 다섯 값과 AI 그림 색 이름 표,
// 서식 글씨·로고 색(specs/form-style design.md 4절): 휴진 안내 글자 지금 색 둘(noticeColors)과 기본 색 16가지(colorChoices)
const HEX_FILES = [
  'src/components/common/LogoMark.tsx',
  'src/components/common/GoogleMark.tsx',
  'src/components/forms/Poster.tsx',
  'src/lib/forms/themes.ts',
  'src/components/forms/guideColors.ts',
  'src/components/forms/noticeColors.ts',
  'src/components/forms/colorChoices.ts',
]
// 파일 전체가 아니라 그 값·그 횟수만 허용하는 16진수 색(spec google-link TASK-23 (가)):
// types/gcal.ts GCAL_DEFAULT_HEX '#4285F4'는 구글이 캘린더 색을 주지 않을 때 DB(gcal_links.default_hex)에 적는 자료 값이다(design.md 2절 표 9).
// 화면 색이 아니라 화면은 이 값을 그리지 않고 var(--cal-default) 토큰을 쓴다. 같은 파일에 다른 색·두 번째 값이 생기면 다시 잡는다
const HEX_VALUES_ALLOWED: Record<string, Record<string, number>> = { 'src/types/gcal.ts': { '#4285F4': 1 } }
/** 그 파일의 16진수 색이 허용한 값·횟수와 꼭 같은가 */
const onlyAllowedHex = (rel: string, hits: readonly string[]) => {
  const allowed = HEX_VALUES_ALLOWED[rel]
  if (allowed === undefined) return false
  const total = Object.values(allowed).reduce((sum, n) => sum + n, 0)
  return hits.length === total && Object.entries(allowed).every(([hex, n]) => hits.filter((hit) => hit === hex).length === n)
}
// rgb(를 둘 수 있는 곳: 안내문 그림 카드 그림자 한 곳 (ADR-028)
const COLOR_FN_ALLOWED: Record<string, number> = { 'src/components/forms/Poster.tsx': 1 }

// 시험 파일 밖 src/의 *.css·*.ts·*.tsx(상대 경로)
function colorSources(dir = 'src'): string[] {
  return readdirSync(join(ROOT, dir), { withFileTypes: true }).flatMap((entry) => {
    const rel = `${dir}/${entry.name}`
    if (entry.isDirectory()) return colorSources(rel)
    return /\.(css|tsx?)$/.test(entry.name) && !/\.test\.tsx?$/.test(entry.name) ? [rel] : []
  })
}
// 파일 글자(주석 포함). globals.css는 토큰 블록 넷(:root · [data-paper] · 인쇄 :root · [data-cal-root], ui-glow AC-17103.1)을 뺀 나머지
const TOKEN_BLOCK_HEADS = [/(^|\n)\s*:root\s*\{/, /(^|\n)\s*\[data-paper\]\s*\{/, /(^|\n)\s*\[data-cal-root\]\s*\{/]
const colorText = (rel: string) => (rel === 'src/app/globals.css' ? TOKEN_BLOCK_HEADS.reduce((text, head) => removeBlocks(text, head), read(rel)) : read(rel))

describe('AC-202.3: 색 글자는 토큰 블록(과 로고·구글 마크)에만', () => {
  it('AC-202.3: 검사 규칙 자체가 잡아야 할 것을 잡는다', () => {
    for (const bad of ['#fff', '#2563EB', '#2563eb80', 'color: #F7F8FA;', 'fill="#EA4335"']) expect(bad.match(HEX), bad).not.toBeNull()
    for (const ok of ['href="#top"', 'href="#features"', 'href="#ai"', 'href="#how"', 'var(--ink)']) expect(ok.match(HEX), ok).toBeNull()
    for (const bad of ['rgb(17 24 39)', 'rgba(0,0,0,.1)', 'hsl(0 0% 0%)', 'color-mix(in srgb, red, blue)']) {
      expect(bad.match(COLOR_FN), bad).not.toBeNull()
    }
    expect('var(--accent)'.match(COLOR_FN)).toBeNull()
    // globals.css에서 토큰 블록을 빼도 나머지는 남는다(빈 검사가 아니다)
    const rest = colorText('src/app/globals.css')
    expect(rest).toContain('@theme inline')
    expect(rest).toContain('[data-loadbar]')
    for (const head of TOKEN_BLOCK_HEADS) expect(rest).not.toMatch(head)
    expect(read('src/app/globals.css').match(HEX)?.length ?? 0, '토큰 블록에 16진수 색이 있다').toBeGreaterThan(20)
  })

  it('AC-202.3·AC-17103.1: 시험 파일 밖 src/의 16진수 색은 globals.css 토큰 블록(:root · [data-paper] · 인쇄 :root · [data-cal-root])·LogoMark·GoogleMark·안내문 그림(Poster·themes·guideColors·noticeColors·colorChoices)에만 있다', () => {
    const files = colorSources()
    expect(files).toEqual(expect.arrayContaining(['src/app/globals.css', 'src/components/common/LogoMark.tsx', 'src/components/landing/base.module.css']))
    const allowed = new Set(HEX_FILES)
    const found = files
      .filter((rel) => !allowed.has(rel))
      .flatMap((rel) => {
        const hits = colorText(rel).match(HEX) ?? []
        return onlyAllowedHex(rel, hits) ? [] : hits.map((hex) => `${rel}: ${hex}`)
      })
    expect(found).toEqual([])
  })

  it('AC-202.3: 값·횟수로 묶은 허용은 types/gcal.ts의 캘린더 기본 색 자료 값 #4285F4 한 번뿐이다 — 값이 다르거나 두 번이면 잡는다', () => {
    expect(HEX_VALUES_ALLOWED).toEqual({ 'src/types/gcal.ts': { '#4285F4': 1 } })
    expect(colorText('src/types/gcal.ts').match(HEX)).toEqual(['#4285F4'])
    expect(onlyAllowedHex('src/types/gcal.ts', ['#4285F4'])).toBe(true)
    expect(onlyAllowedHex('src/types/gcal.ts', ['#4285F4', '#4285F4'])).toBe(false)
    expect(onlyAllowedHex('src/types/gcal.ts', ['#4285f4'])).toBe(false)
    expect(onlyAllowedHex('src/types/gcal.ts', ['#4285F4', '#FFFFFF'])).toBe(false)
    expect(onlyAllowedHex('src/types/calendar.ts', ['#4285F4'])).toBe(false)
  })

  it('AC-202.3·AC-17103.1: rgb(·hsl(·color-mix(는 globals.css 토큰 블록 밖에는 안내문 그림 그림자 한 곳(Poster의 rgb( 하나)뿐이다', () => {
    const found = colorSources().flatMap((rel) => {
      const hits = (colorText(rel).match(COLOR_FN) ?? []).map((fn) => `${rel}: ${fn}`)
      return hits.length === COLOR_FN_ALLOWED[rel] ? [] : hits
    })
    expect(found).toEqual([])
  })
})

// 환자 안내문 그림의 색 자리 (specs/forms-guide REQ-4510 AC-4510.2, design.md 5절·13절)
describe('AC-4510.2: 환자 안내문 그림 색은 components/forms/guideColors.ts 한 곳에만', () => {
  const GUIDE_PICTURE_FILES = ['src/components/forms/GuidePoster.tsx', 'src/components/forms/guidePictures.tsx']

  it('AC-4510.2: 16진수 색 허용 파일은 원래 넷에 src/components/forms/guideColors.ts와 서식 글씨·로고 색 둘(noticeColors·colorChoices, form-style)만 더한 것이고, rgb( 허용은 휴진 안내 그림자 한 곳 그대로다', () => {
    expect(HEX_FILES).toEqual([
      'src/components/common/LogoMark.tsx',
      'src/components/common/GoogleMark.tsx',
      'src/components/forms/Poster.tsx',
      'src/lib/forms/themes.ts',
      'src/components/forms/guideColors.ts',
      'src/components/forms/noticeColors.ts',
      'src/components/forms/colorChoices.ts',
    ])
    expect(COLOR_FN_ALLOWED).toEqual({ 'src/components/forms/Poster.tsx': 1 })
  })

  it('AC-4510.2: noticeColors.ts의 16진수 색은 휴진 안내 글자 지금 색 둘(#262626·#3a3a3a), colorChoices.ts는 기본 색 16가지뿐이고 rgb(류 색 함수가 없다 (form-style AC-6803.1·AC-6801.3)', () => {
    const notice = read('src/components/forms/noticeColors.ts')
    expect([...new Set(notice.match(HEX))].sort()).toEqual(['#262626', '#3a3a3a'])
    expect(notice.match(COLOR_FN)).toBeNull()
    const choices = read('src/components/forms/colorChoices.ts')
    expect([...new Set(choices.match(HEX))].sort()).toEqual(
      ['#111111', '#3a3a3a', '#6b7280', '#ffffff', '#1f2a44', '#2563eb', '#0ea5e9', '#0d9488', '#16a34a', '#65a30d', '#eab308', '#f97316', '#dc2626', '#db2777', '#7c3aed', '#92400e'].sort(),
    )
    expect(choices.match(COLOR_FN)).toBeNull()
  })

  it('AC-4510.2: guideColors.ts의 16진수 색은 로고색 다섯 값(#E6E006·#2e2e2e·#fff·#d6d6d6·#000)뿐이고 rgb(류 색 함수가 없다', () => {
    const text = read('src/components/forms/guideColors.ts')
    expect([...new Set(text.match(HEX))].sort()).toEqual(['#000', '#2e2e2e', '#d6d6d6', '#E6E006', '#fff'].sort())
    expect(text.match(COLOR_FN)).toBeNull()
  })

  it('AC-4510.2: 환자 안내문 그림을 그리는 두 파일(GuidePoster·guidePictures)은 색을 guideColors.ts에서 가져오고 16진수 색·rgb(를 직접 쓰지 않는다', () => {
    const files = colorSources()
    expect(files).toEqual(expect.arrayContaining([...GUIDE_PICTURE_FILES, 'src/components/forms/guideColors.ts']))
    for (const rel of GUIDE_PICTURE_FILES) {
      const text = read(rel)
      expect(text.match(HEX), rel).toBeNull()
      expect(text.match(COLOR_FN), rel).toBeNull()
      expect(text, rel).toMatch(/from '\.\/guideColors'/)
    }
  })
})

// ---------- AC-221.1: 옛 이름 정리 (b2b-redesign REQ-221, design.md '옛 이름 별칭'·'대시보드 본문 빼기') ----------

// 대시보드 두 폴더는 이 명세가 고치지 않는다 → 옛 이름 검사에서 뺀다(다음 대시보드 명세 몫). 16진수 색 검사(AC-202.3)는 두 폴더도 본다
const DASHBOARD_DIRS = ['src/components/dashboard/', 'src/app/(app)/dashboard/']
const inDashboard = (rel: string) => DASHBOARD_DIRS.some((dir) => rel.startsWith(dir))
// 옛 Tailwind 이름: 글자·모서리 별칭과 옛 상태 색(ok·danger·warn)을 쓰는 색 유틸리티(변형 접두사가 붙어도).
// 앞 글자가 낱말·-이면 잡지 않는다(@theme의 --text-table 같은 선언, text-warning 같은 새 이름)
// ui-glow(AC-17106.3 · AC-17106.4): rounded-card는 새 토큰 --r-card(카드 11px)라 옛 이름이 아니다 — rounded-chip만 남는다
const OLD_CLASS =
  /(?<![\w-])(?:text-(?:table|tab|panel|logo|title-sm|kpi-sm|kpi)|rounded-chip|(?:bg|text|border(?:-[trblxyse])?|outline|ring(?:-offset)?|fill|stroke|divide|decoration|accent|caret|shadow|placeholder|from|via|to)-(?:ok-soft|ok|danger-soft|danger|warn))(?:\/\d+)?(?![\w-])/g
// 옛 랜딩 :root 변수를 쓰는 곳. --field는 ui-mockb가 새 토큰(입력 · 단추 바탕, design.md §1, ADR-094)으로 다시 쓰는 이름이라 뺀다
const OLD_VAR = /var\(\s*--(?:ok-soft|ok|danger-soft|danger|accent-tint|content-max|font-sans)\s*\)/g
// 대시보드 빈 자리가 쓰는 ui 세 키의 값(classes.ts 안 글자)은 이 검사에서 뺀다
const KEPT_UI_VALUES = [ui.card, ui.panel, ui.panelTitle]
// 검사할 글자: globals.css는 @theme 블록(별칭 선언 자체는 아래 시험이 본다)을, classes.ts는 남는 ui 세 키 값을 뺀 나머지
function oldNameText(rel: string): string {
  let text = read(rel)
  if (rel === 'src/app/globals.css') text = removeBlocks(text, /@theme\b[^{;]*\{/)
  if (rel === 'src/components/ui/classes.ts') for (const value of KEPT_UI_VALUES) text = text.split(`'${value}'`).join("''")
  return text
}
const oldNames = (text: string) => [...(text.match(OLD_CLASS) ?? []), ...(text.match(OLD_VAR) ?? [])]

// @theme에서 지운 옛 별칭과 남는 넷(줄 높이 포함, 값 그대로)
const GONE_THEME = [
  '--color-ok',
  '--color-ok-soft',
  '--color-danger',
  '--color-danger-soft',
  '--color-warn',
  '--radius-chip',
  '--text-tab',
  '--text-tab--line-height',
  '--text-logo',
  '--text-logo--line-height',
  '--text-kpi-sm',
  '--text-kpi-sm--line-height',
  '--text-kpi-sm--letter-spacing',
  '--text-kpi',
  '--text-kpi--line-height',
  '--text-kpi--letter-spacing',
]
const KEPT_THEME: Record<string, string> = {
  '--radius-card': 'var(--r-card)', // ui-glow AC-17106.4: 새 --r-card를 가리킨다
  '--text-table': 'var(--fs-small)',
  '--text-table--line-height': 'var(--lh-small)',
  '--text-panel': 'var(--fs-subtitle)',
  '--text-panel--line-height': 'var(--lh-subtitle)',
  '--text-title-sm': 'var(--fs-title)',
  '--text-title-sm--line-height': 'var(--lh-title)',
}
// --field는 ui-mockb 새 토큰(입력 · 단추 바탕, ADR-094)이라 옛 별칭 목록에서 뺀다 — 값은 MOCKB_TOKENS가 본다
const GONE_ROOT = ['--ok', '--ok-soft', '--danger', '--danger-soft', '--accent-tint', '--content-max', '--font-sans']

describe('AC-221.1: 옮기는 동안 둔 옛 이름이 없다(대시보드 두 폴더 빼고)', () => {
  it('AC-221.1: 검사 규칙 자체가 잡아야 할 것을 잡고, 새 이름·@theme 선언은 잡지 않는다', () => {
    for (const bad of [
      'text-table',
      'text-tab',
      'text-panel',
      'text-logo',
      'text-title-sm',
      'max-md:text-title-sm',
      'text-kpi',
      'text-kpi-sm',
      'rounded-chip',
      'text-ok',
      'bg-ok-soft',
      'bg-danger-soft',
      'aria-invalid:border-danger',
      'border-danger/50',
      'text-warn',
      'const c = `h-8 ${x} text-table`',
      'color: var(--danger);',
      'max-width: var( --content-max );',
      'font-family: var(--font-sans);',
    ]) {
      expect(oldNames(bad), bad).not.toEqual([])
    }
    for (const ok of [
      '--text-table: var(--fs-small);',
      '--radius-card: var(--r-card);',
      'rounded-card',
      'text-small',
      'text-title',
      'text-warning',
      'bg-warning-soft',
      'text-negative',
      'bg-positive-soft',
      'rounded-control',
      'tabular-nums',
      'border-line',
      'color: var(--negative);',
      'font-family: var(--font-ui);',
      'var(--fs-lead)',
    ]) {
      expect(oldNames(ok), ok).toEqual([])
    }
  })

  it('AC-221.1: 시험 파일 밖 src/(대시보드 두 폴더 빼고)에 옛 Tailwind 이름·옛 랜딩 변수가 없다 — 남는 ui 세 키 값과 @theme 선언은 뺀다', () => {
    const files = colorSources().filter((rel) => !inDashboard(rel))
    expect(files).toEqual(expect.arrayContaining(['src/app/globals.css', 'src/components/ui/classes.ts', 'src/components/landing/base.module.css', 'src/components/shell/AppShell.tsx']))
    expect(files.filter(inDashboard)).toEqual([])
    const found = files.flatMap((rel) => oldNames(oldNameText(rel)).map((name) => `${rel}: ${name}`))
    expect(found).toEqual([])
  })

  it('AC-221.1·AC-17106.4: @theme의 옛 별칭은 대시보드 빈 자리가 쓰는 넷(--radius-card·--text-table·--text-panel·--text-title-sm, 글자 셋은 줄 높이까지)만 남고 값은 그대로다(--radius-card만 새 --r-card)', () => {
    const decls = Object.fromEntries(themeDecls())
    expect(GONE_THEME.filter((name) => name in decls)).toEqual([])
    expect(Object.fromEntries(Object.keys(KEPT_THEME).map((name) => [name, decls[name]]))).toEqual(KEPT_THEME)
  })

  it('AC-221.1: :root에 옛 랜딩 별칭(--ok·--ok-soft·--danger·--danger-soft·--accent-tint·--content-max·--font-sans)이 없다(--field는 시안 B 새 토큰)', () => {
    const names = declarations(rootBodies().join('\n')).map(([name]) => name)
    expect(GONE_ROOT.filter((name) => names.includes(name))).toEqual([])
  })
})

// ---------- AC-202.4: 장식 없음 · body ----------

// 모든 선언 '속성: 값;'(주석 뺀 globals.css)
const allDeclarations = (css: string) =>
  [...css.matchAll(/([\w-]+)\s*:\s*([^;{}]+);/g)].map((m) => [m[1], m[2].trim().replace(/\s+/g, ' ')] as [string, string])

// ui-glow(ADR-093): 허용 장식 여섯(design.md §3). 그라데이션 · 흐림은 이 선택자 안에만, 그림자는 --elev-glow만 쓴다
const GRADIENT_SELECTORS = ['[data-loadbar]', '[data-qband]', '[data-login-glow]', '[data-drift]']
const BLUR_SELECTORS = ['[data-app-header]::before']
const GLOW_SHADOW_SELECTORS = ['[data-loadbar]', '[data-tab-runner]']
const GLOW_RULES = ['[data-loadbar]', '[data-qband]', '[data-login-glow]', '[data-drift]', '[data-app-header]', '[data-app-header]::before', '[data-tab-runner]']
// ui-mockb(ADR-094): 시안 B 장식 열일곱의 layer 밖 맨 위 규칙(design.md §2 '장식 선택자 목록')과 숫자 변수 @property 둘, 파일 차례
const MOCKB_RULES = [
  '@property --charge',
  '@property --typed',
  '[data-progress]',
  '[data-progress][data-loading]::after',
  '[data-current]',
  '[data-sheen]::after',
  '[data-track]:hover::before',
  '[data-track]:hover::after',
  '[data-featured]',
  '[data-scrim]',
  '[data-roam]',
  '[data-veil]',
  '[data-veil] [data-mark]',
  '[data-expand]',
  '[data-arrival]',
  '[data-ray]',
  '[data-word-light]::after',
  '[data-line-grad]',
  '[data-glint]::after',
  '[data-done]::before',
  '[data-done]::after',
  '[data-ring]',
  '[data-toast]',
  '[data-tip]',
]
// 그 가운데 그라데이션을 가진 것 · 흐림을 가진 것 · 빛 그림자(drop-shadow)를 가진 것 · box-shadow를 가진 것
const MOCKB_GRADIENTS = ['[data-progress]', '[data-progress][data-loading]::after', '[data-sheen]::after', '[data-track]:hover::before', '[data-track]:hover::after', '[data-featured]', '[data-roam]', '[data-expand]', '[data-arrival]', '[data-ray]', '[data-word-light]::after', '[data-glint]::after', '[data-done]::before', '[data-ring]']
const MOCKB_BLURS = ['[data-scrim]']
const MOCKB_DROP_SHADOWS = ['[data-progress][data-loading]::after', '[data-veil] [data-mark]', '[data-word-light]::after', '[data-line-grad]']
const MOCKB_BOX_SHADOWS = ['[data-progress]', '[data-expand]', '[data-toast]', '[data-tip]']
// 움직임을 켠 기기 블록 안 키프레임 가운데 흐림 · 빛 그림자 · box-shadow를 움직이는 단계: [키프레임, 단계]
const NO_PREF = '@media (prefers-reduced-motion: no-preference)'
const frame = ([name, step]: [string, string]): [string[], string] => [[NO_PREF, `@keyframes ${name}`], step]
// ui-dissolve 끝 단계의 흐림은 뺐다(motion-smooth AC-17402.1) — 키프레임 안 흐림은 없다
const MOCKB_BLUR_FRAMES: Array<[string, string]> = []
const MOCKB_DROP_FRAMES: Array<[string, string]> = [['ui-verify', '46%']]
const MOCKB_BOX_FRAMES: Array<[string, string]> = [['ui-expand', 'to'], ['ui-ring-wave', 'from'], ['ui-ring-wave', 'to'], ['ui-halo', '35%']]
// 토큰 블록 넷(AC-17102.1 · AC-17102.2 · AC-17101.4)
const TOKEN_BLOCKS = [':root', '[data-paper]', '@media print', '[data-cal-root]']
// 모든 규칙(중첩 포함): [머리 이어 붙인 것, 몸통의 바로 아래 선언 글]
function allRulesOf(css: string, at: string[] = []): Array<[string[], string, string]> {
  return rules(css).flatMap(([sel, body]): Array<[string[], string, string]> => {
    const head = sel.replace(/\s+/g, ' ')
    if (/[{}]/.test(body)) return allRulesOf(body, [...at, head])
    return [[at, head, body]]
  })
}
const SHADOW_LIKE = /(?:^|,\s*)-?\d+(?:px)?\s+-?\d+(?:px)?\s+-?\d+px/

describe('AC-202.4·AC-17103.1·AC-17103.2: globals.css 장식은 정한 선택자에만 있고 body는 토큰 글꼴', () => {
  it('AC-17103.1·AC-17201.2: gradient(은 정한 넷([data-loadbar] · [data-qband] · [data-login-glow] · [data-drift])과 시안 B 장식 맨 위 규칙 안에만, backdrop-filter는 [data-app-header]::before · [data-scrim] 안에만, blur(는 그 둘에만 있고(ui-dissolve 흐림은 motion-smooth AC-17402.1로 뺌), 그 안 색은 var(토큰)뿐이다', () => {
    const all = allRulesOf(globals())
    const where = (pattern: RegExp) => all.filter(([, , body]) => pattern.test(body))
    const gradients = where(/gradient\(/i)
    expect(gradients.filter(([at, head]) => !(at.length === 0 && [...GRADIENT_SELECTORS, ...MOCKB_GRADIENTS].includes(head))).map(([at, head]) => [at, head])).toEqual([])
    // 불러오기 줄 · Q 띠 · 로그인 바탕 빛과 시안 B 장식은 실제로 그라데이션이다(빈 검사가 아니다)
    expect(gradients.map(([, head]) => head)).toEqual(expect.arrayContaining(['[data-loadbar]', '[data-qband]', '[data-login-glow]', ...MOCKB_GRADIENTS]))
    expect(where(/backdrop-filter/i).map(([at, head]) => [at, head])).toEqual([...BLUR_SELECTORS, ...MOCKB_BLURS].map((head) => [[], head]))
    expect(where(/blur\(/i).map(([at, head]) => [at, head])).toEqual([...[...BLUR_SELECTORS, ...MOCKB_BLURS].map((head): [string[], string] => [[], head]), ...MOCKB_BLUR_FRAMES.map(frame)])
    // 장식 선택자(맨 위 규칙)의 색은 var(토큰)뿐이다(시안 B 장식에는 색 없이 투명도 · 자리만 가진 것도 있다)
    for (const [, head, body] of all.filter(([at, h]) => at.length === 0 && [...GRADIENT_SELECTORS, ...BLUR_SELECTORS, ...MOCKB_RULES].includes(h))) {
      expect(body.match(HEX), head).toBeNull()
      expect(body.match(COLOR_FN), head).toBeNull()
      if (!MOCKB_RULES.includes(head)) expect(body, head).toMatch(/var\(--[\w-]+\)/)
    }
    // 장식 선택자는 layer 밖 맨 위에 한 번씩이다(움직임 블록 안 같은 선택자는 움직임만 가진다 — globals.test가 본다)
    const top = rules(outsideLayers(globals())).map(([sel]) => sel.replace(/\s+/g, ' '))
    for (const sel of [...GLOW_RULES, ...MOCKB_RULES]) expect(top.filter((s) => s === sel), sel).toHaveLength(1)
  })

  it('AC-202.4·AC-4416.1·AC-17103.2·AC-17201.2: 그림자 값은 토큰 --elev-float · --st-card-shadow · --elev-glow · --elev-toast · --elev-tip(와 그 밝은 값)뿐이고, box-shadow는 [data-loadbar] · [data-tab-runner]와 시안 B 장식 넷 · 키프레임 넷 단계뿐, text-shadow는 [data-current] 하나, drop-shadow는 시안 B 장식 넷과 ui-verify 한 단계뿐이다', () => {
    // @theme inline의 이름(--shadow-*)은 토큰을 가리키기만 한다(AC-202.2 시험) — 값 자리만 본다
    const css = removeBlocks(globals(), /@theme\b[^{;]*\{/)
    const all = allRulesOf(css)
    const at = (pattern: RegExp) => all.filter(([, , body]) => pattern.test(body)).map(([where, head]) => [where, head])
    expect(at(/text-shadow\s*:/i)).toEqual([[[], '[data-current]']])
    expect(at(/drop-shadow/i)).toEqual([...MOCKB_DROP_SHADOWS.map((head): [string[], string] => [[], head]), ...MOCKB_DROP_FRAMES.map(frame)])
    const shadowLike = allDeclarations(css).filter(([prop, value]) => /shadow|^--elev-/.test(prop) || SHADOW_LIKE.test(value) || /rgba?\(/.test(value))
    const props = [...new Set(shadowLike.map(([prop]) => prop))].sort()
    expect(props).toEqual(['--elev-float', '--elev-glow', '--elev-tip', '--elev-toast', '--st-card-shadow', 'box-shadow', 'text-shadow'])
    const valuesOf = (prop: string) => [...new Set(shadowLike.filter(([p]) => p === prop).map(([, value]) => value))].sort()
    expect(valuesOf('--elev-float')).toEqual([ELEV_FLOAT_DARK, ELEV_FLOAT].sort())
    expect(valuesOf('--st-card-shadow')).toEqual([ST_CARD_SHADOW_DARK, ST_CARD_SHADOW].sort())
    expect(valuesOf('--elev-glow')).toEqual(['0 0 20px var(--glow)', 'none'].sort())
    expect(valuesOf('--elev-toast')).toEqual([MOCKB_TOKENS['--elev-toast']![0], 'none'].sort())
    expect(valuesOf('--elev-tip')).toEqual([MOCKB_TOKENS['--elev-tip']![0], 'none'].sort())
    expect(valuesOf('text-shadow')).toEqual(['0 0 14px var(--glow)'])
    // box-shadow 값의 색은 토큰(var)이나 transparent뿐이다
    for (const value of valuesOf('box-shadow')) {
      expect(value.match(HEX), value).toBeNull()
      expect(value.match(COLOR_FN), value).toBeNull()
      expect(value, value).toMatch(/var\(--[\w-]+\)|transparent/)
    }
    // 토큰은 :root · [data-paper] · 인쇄 :root에 한 번씩
    for (const prop of ['--elev-float', '--st-card-shadow', '--elev-glow', '--elev-toast', '--elev-tip']) expect(shadowLike.filter(([p]) => p === prop), prop).toHaveLength(3)
    expect(at(/box-shadow\s*:/)).toEqual([...[...GLOW_SHADOW_SELECTORS, ...MOCKB_BOX_SHADOWS].map((head): [string[], string] => [[], head]), ...MOCKB_BOX_FRAMES.map(frame)])
  })

  it('AC-202.4·AC-17101.3: body는 하나이고 바탕 canvas·글자 ink·글꼴 var(--font-ui)·keep-all·가로 넘침 clip이다', () => {
    const bodies = rules(outsideLayers(globals())).filter(([s]) => s === 'body')
    expect(bodies.length, 'body 규칙은 하나다').toBe(1)
    const body = bodies[0][1]
    expect(body).toMatch(/(^|[;\s])background:\s*var\(--canvas\)\s*;/)
    expect(body).toMatch(/(^|[;\s])color:\s*var\(--ink\)\s*;/)
    expect(body).toMatch(/font-family:\s*var\(--font-ui\)\s*;/)
    expect(body).toMatch(/word-break:\s*keep-all\s*;/)
    expect(body).toMatch(/overflow-x:\s*clip\s*;/)
  })

  // 비트 읽는 표시 둘(bit-dashboard AC-601.17, UI_GUIDE '움직임 › 비트 읽는 표시'). 이름 하나까지 이 목록뿐이다. 값은 globals.test.ts가 본다
  const BIT_READ_RULES = ['.bit-read-bar', '.bit-read-bar::after', '@keyframes bit-read-bar', '.bit-read-spin', '@keyframes bit-read-spin']
  // 통계 화면 움직임(first90 AC-4417.1·AC-4417.2·AC-4417.4, design.md 5-3)과 휴대폰 토큰 값(AC-4416.1). 값은 globals.test.ts가 본다
  const ST_RULES = [
    '.st-donut .seg',
    '@keyframes st-donut',
    '.st-move-period',
    '.st-move-heat',
    '.st-move-toggle',
    '.st-rise',
    '@keyframes st-rise',
    '.st-tag-in',
    '@keyframes st-in',
    '@media (prefers-reduced-motion: no-preference)',
  ]

  // 폰 앱 틀(specs/phone-app REQ-19301): 아래 메뉴 높이 · 위쪽 띠가 붙지 않음
  const PHONE_APP = '@media screen and (width < 48rem)'

  it('AC-202.4·AC-601.17·AC-4417.4·AC-17103.1·AC-17201.2: layer 밖 선택자는 토큰 블록 넷(:root · [data-paper] · 인쇄 · [data-cal-root])·body·모션 줄이기 블록과 비트 읽는 표시 둘(과 그 @keyframes), 통계 화면 움직임·휴대폰 값, 허용 장식 선택자(시안 B 장식 · @property 둘 포함)뿐이고, 모션 줄이기는 모든 animation·transition을 끈다', () => {
    const outside = outsideLayers(globals())
    const selectors = rules(outside).map(([s]) => s.replace(/\s+/g, ' '))
    const allowed = new Set([...TOKEN_BLOCKS, 'body', '@media (prefers-reduced-motion: reduce)', ...BIT_READ_RULES, ...ST_RULES, ST_PHONE_HEAD, ...GLOW_RULES, ...MOCKB_RULES, PHONE_APP])
    expect(selectors.filter((s) => !allowed.has(s))).toEqual([])
    expect(selectors.filter((s) => BIT_READ_RULES.includes(s))).toEqual(BIT_READ_RULES)
    expect(selectors.filter((s) => ST_RULES.includes(s))).toEqual(ST_RULES)
    expect(selectors.filter((s) => TOKEN_BLOCKS.includes(s))).toEqual(TOKEN_BLOCKS)
    expect(selectors.filter((s) => GLOW_RULES.includes(s))).toEqual(GLOW_RULES)
    expect(selectors.filter((s) => MOCKB_RULES.includes(s))).toEqual(MOCKB_RULES)
    // 움직임을 켠 기기 블록(no-preference, 통계 화면 바탕 강조)과 헷갈리지 않게 reduce 블록을 찾는다
    const motion = rules(outside).find(([s]) => /prefers-reduced-motion:\s*reduce/.test(s))?.[1] ?? ''
    expect(motion).toMatch(/\*\s*,\s*\*::before\s*,\s*\*::after\s*\{/)
    expect(motion).toMatch(/animation:\s*none\s*!important/)
    expect(motion).toMatch(/transition:\s*none\s*!important/)
    // 모션 줄이기 블록도 전체 끄기와 멈춘 막대 모양뿐이다
    expect(rules(motion).map(([s]) => s.replace(/\s+/g, ' '))).toEqual(['*, *::before, *::after', '.bit-read-bar::after'])
  })

  it('AC-19301.6·AC-19301.7: 폰 앱 틀 블록은 화면의 768px 미만 한 곳이고 아래 메뉴 높이와 위쪽 띠의 층 · 자리 셋뿐이다', () => {
    const phone = rules(outsideLayers(globals())).filter(([s]) => s.replace(/\s+/g, ' ') === PHONE_APP)
    expect(phone).toHaveLength(1)
    expect(rules(phone[0]![1]).map(([s]) => s.replace(/\s+/g, ' '))).toEqual([':has(> [data-app-header])', '[data-app-header]', '[data-app-header]:not(:has([data-view-band]))'])
  })

  it('AC-202.4·AC-601.17: 다른 이름의 @keyframes·.bit-read-* 규칙이 layer 안에 숨어 있지 않다', () => {
    const css = globals()
    const inLayers = (['theme', 'base', 'components', 'utilities'] as const).flatMap((name) => layerBodies(css, name)).join('\n')
    expect(inLayers).not.toMatch(/@keyframes|\banimation\b|bit-read/)
  })
})

// ---------- ui-glow: 어두운 :root · 밝은 울타리 · 인쇄 · 예약 색 뿌리 (REQ-17101 · REQ-17102, design.md §1, ADR-093) ----------
describe('AC-17101.1~.4 · AC-17102.1~.3: 어두운 앱 토큰과 밝은 울타리', () => {
  it('AC-17101.1: :root 값은 토큰 표의 어두운 값 그대로이고, 표에 없는 토큰(글자 크기 · 간격 · 글꼴 · 시간 · --talk-* · --xl-*)은 이 명세 전 값 그대로다', () => {
    const root = Object.fromEntries(declarations(rootBodies().join('\n')).map(([name, value]) => [name, upperHex(value)]))
    for (const [name, value] of Object.entries(DARK_CHANGED)) expect(root[name], name).toBe(upperHex(value))
    for (const [name, [dark]] of Object.entries(NEW_TOKENS)) expect(root[name], name).toBe(upperHex(dark))
    for (const [name, [dark]] of Object.entries(MOCKB_TOKENS)) expect(root[name], name).toBe(upperHex(dark))
    const untouched = Object.keys(PRE_TOKENS).filter((name) => !(name in DARK_CHANGED))
    expect(untouched).toEqual(expect.arrayContaining(['--fs-body', '--lh-body', '--w-app', '--gutter', '--font-ui', '--st-t-toggle', '--talk-bg', '--cal-sage', '--cal-default', '--leave-annual-soft']))
    for (const name of untouched) expect(root[name], name).toBe(upperHex(PRE_TOKENS[name]!))
    for (const [name, value] of Object.entries(WORKLOG_SHEET_TOKENS)) expect(root[name], name).toBe(upperHex(value))
  })

  it('AC-17101.2: 새 토큰(--raised · --canvas-veil · --accent-rim · --action 셋 · --glow · --elev-glow · --tail · -edge 셋 · --q-* 여섯 · --cal-*-soft 열둘 · --r-card)이 :root에 있다', () => {
    const names = declarations(rootBodies().join('\n')).map(([name]) => name)
    expect(Object.keys(NEW_TOKENS)).toHaveLength(19 + 12)
    for (const name of Object.keys(NEW_TOKENS)) expect(names, name).toContain(name)
    expect(Object.keys(NEW_TOKENS).filter((name) => name.startsWith('--q-'))).toHaveLength(6)
  })

  it('AC-17101.2: 실제 Tailwind로 돌리면 bg-action · text-on-action · bg-raised · border-accent-rim · rounded-card · shadow-glow · bg-cal-sage-soft가 var(…)를 쓰고, 장식 전용 넷(bg-glow · bg-tail · bg-canvas-veil · bg-q-bg-2)은 만들어지지 않는다', async () => {
    const css = await tailwindCss(['bg-action', 'hover:bg-action-hover', 'text-on-action', 'bg-raised', 'border-accent-rim', 'rounded-card', 'shadow-glow', 'bg-cal-sage-soft', 'border-positive-edge', 'bg-q-bg', 'text-q-mark', 'bg-glow', 'bg-tail', 'bg-canvas-veil', 'bg-q-bg-2'])
    expect(utility(css, '.bg-action')).toContain('background-color: var(--action)')
    expect(utility(css, '.text-on-action')).toContain('color: var(--on-action)')
    expect(utility(css, '.bg-raised')).toContain('background-color: var(--raised)')
    expect(utility(css, '.border-accent-rim')).toContain('border-color: var(--accent-rim)')
    expect(utility(css, '.rounded-card')).toContain('border-radius: var(--r-card)')
    expect(utility(css, '.shadow-glow')).toContain('--tw-shadow: var(--elev-glow)')
    expect(utility(css, '.bg-cal-sage-soft')).toContain('background-color: var(--cal-sage-soft)')
    expect(utility(css, '.border-positive-edge')).toContain('border-color: var(--positive-edge)')
    expect(utility(css, '.bg-q-bg')).toContain('background-color: var(--q-bg)')
    expect(utility(css, '.text-q-mark')).toContain('color: var(--q-mark)')
    for (const gone of ['.bg-glow', '.bg-tail', '.bg-canvas-veil', '.bg-q-bg-2']) expect(utility(css, gone), gone).toBeNull()
  }, 30_000)

  it('AC-17101.4: --cal-*-on 열둘은 :root에서 모두 var(--ink), --cal-*-soft 열둘은 24% 섞은 식이고, 구글 11색 · 기본 색은 지금 값 그대로다. [data-cal-root] 블록 하나가 --cal-default-soft만 같은 식으로 다시 적는다', () => {
    const root = Object.fromEntries(declarations(rootBodies().join('\n')))
    for (const color of CAL_PAINTS) {
      expect(root[`--cal-${color}-on`], color).toBe('var(--ink)')
      expect(root[`--cal-${color}-soft`], color).toBe(calSoft(color))
    }
    for (const [name, value] of Object.entries({ ...CAL_COLOR_TOKENS, 'cal-default': CAL_DEFAULT_TOKENS['cal-default']! })) expect(upperHex(root[`--${name}`] ?? ''), name).toBe(upperHex(value))
    const calRoot = topBodies('[data-cal-root]')
    expect(calRoot).toHaveLength(1)
    expect(declarations(calRoot[0]!)).toEqual([['--cal-default-soft', calSoft('default')]])
    expect(plainDecls(calRoot[0]!)).toEqual([])
  })

  it('AC-17102.1: layer 밖 [data-paper] 블록 하나가 밝은 값 칸의 토큰 전부를 그 값으로 다시 적고(이름 모음이 표와 똑같다) color-scheme: light를 가진다', () => {
    expect(topBodies('[data-paper]')).toHaveLength(1)
    const decls = declarations(paperBody())
    const names = decls.map(([name]) => name)
    expect(names.length, '같은 변수를 두 번 선언했다').toBe(new Set(names).size)
    expect(normalized(decls)).toEqual(normalized(PAPER_TOKENS))
    expect(plainDecls(paperBody())).toEqual(['color-scheme: light'])
    // 옛 토큰의 밝은 값은 이 명세 전 :root 값과 글자 그대로 같다(16진수 대소문자만 무시)
    for (const name of Object.keys(PAPER_TOKENS).filter((n) => n in PRE_TOKENS)) expect(upperHex(Object.fromEntries(decls)[name]!), name).toBe(upperHex(PRE_TOKENS[name]!))
  })

  it('AC-17102.1: 섞은 값(var()를 쓰는 :root 토큰)은 울타리에 모두 다시 적힌다 — 그래야 울타리 안 밝은 --surface · --ink로 다시 셈한다(글꼴 --font-ui만 뺀다)', () => {
    const root = declarations(rootBodies().join('\n'))
    const mixed = root.filter(([name, value]) => /var\(--/.test(value) && name !== '--font-ui').map(([name]) => name)
    expect(mixed.length).toBeGreaterThan(30)
    const paperNames = declarations(paperBody()).map(([name]) => name)
    expect(mixed.filter((name) => !paperNames.includes(name))).toEqual([])
  })

  it('AC-17102.2: @media print 안 :root는 [data-paper]와 같은 이름 · 같은 값에 color-scheme: light이고, 인쇄 때 body 바탕은 var(--surface)다', () => {
    const printBlocks = topBodies('@media print')
    expect(printBlocks).toHaveLength(1)
    const inside = printRules()
    expect(inside.map(([sel]) => sel)).toEqual([':root', 'body'])
    const [, printRoot] = inside[0]!
    expect(declarations(printRoot)).toEqual(declarations(paperBody()))
    expect(plainDecls(printRoot)).toEqual(['color-scheme: light'])
    expect(plainDecls(inside[1]![1])).toEqual(['background: var(--surface)'])
    // 같은 세기의 공통 body 규칙(바탕 var(--canvas))이 인쇄 블록보다 뒤에 있으면 인쇄에서도 그것이 이긴다 → 공통 규칙이 앞에 있어야 한다
    const css = globals()
    const plainBody = css.search(/^body \{/m)
    expect(plainBody, '공통 body 규칙').toBeGreaterThan(-1)
    expect(plainBody, '공통 body 규칙은 @media print보다 앞').toBeLessThan(css.indexOf('@media print {'))
  })

  it('AC-17102.3: @layer base에 [data-paper] { color: var(--ink); background-color: var(--surface) } 한 줄이 있다(layer 안이라 그 요소의 Tailwind class가 이긴다)', () => {
    const base = layerBodies(globals(), 'base').flatMap(rules).filter(([sel]) => sel === '[data-paper]')
    expect(base).toHaveLength(1)
    expect(plainDecls(base[0]![1])).toEqual(['color: var(--ink)', 'background-color: var(--surface)'])
    // layer 밖 [data-paper]는 토큰 블록(변수 + color-scheme)뿐이다
    expect(plainDecls(paperBody())).toEqual(['color-scheme: light'])
  })
})

describe('AC-102.3: @layer base의 랜딩 링크 색', () => {
  it('AC-102.3: @layer base의 랜딩 요소 규칙은 a { color: var(--accent) } 하나뿐이고 a:hover 규칙이 없다(.app-ui 초기화는 AC-013.1 시험이 본다)', () => {
    const baseRules = layerBodies(globals(), 'base').flatMap(rules)
    const landing = baseRules.filter(([s]) => s !== '[data-paper]' && !splitSelectors(s).every((part) => /^\.app-ui(?![\w-])/.test(part)))
    expect(landing.map(([s]) => s.replace(/\s+/g, ' '))).toEqual(['a'])
    expect(landing[0][1]).toMatch(LANDING_BASE.a)
    expect(globals()).not.toMatch(/(^|[^\w-])a:hover/)
  })
})

describe('AC-013.1: PostCSS 설정과 패키지', () => {
  it('AC-013.1: postcss.config.mjs의 플러그인은 @tailwindcss/postcss 하나다', async () => {
    const config = (await import(pathToFileURL(join(ROOT, 'postcss.config.mjs')).href)).default
    expect(Object.keys(config.plugins)).toEqual(['@tailwindcss/postcss'])
  })

  it('AC-013.1: tailwindcss·@tailwindcss/postcss·postcss는 버전을 고정한 개발 패키지다(Tailwind 둘은 같은 4.x)', () => {
    const pkg = JSON.parse(read('package.json'))
    const lock = JSON.parse(read('package-lock.json'))
    for (const name of ['tailwindcss', '@tailwindcss/postcss', 'postcss']) {
      const version = pkg.devDependencies?.[name]
      expect(version, name).toMatch(/^\d+\.\d+\.\d+$/)
      expect(pkg.dependencies?.[name], `${name}는 개발 패키지여야 한다`).toBeUndefined()
      expect(lock.packages?.[`node_modules/${name}`]?.version, `${name} lock 버전`).toBe(version)
    }
    expect(pkg.devDependencies.tailwindcss).toMatch(/^4\./)
    expect(pkg.devDependencies['@tailwindcss/postcss']).toBe(pkg.devDependencies.tailwindcss)
  })
})
