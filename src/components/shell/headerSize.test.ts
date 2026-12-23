import { readdirSync, readFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { describe, expect, it } from 'vitest'
import { APP_HEADER_PX, UNDER_HEADER, VIEW_BAND_PX } from './headerSize'

// 머리 묶음 높이에서 나온 값 (ui-mockb AC-17202.1). 시안 B 앱 틀은 위쪽 띠 64 + 탭 줄 53 = 117px(옛 57 + 45 = 102px)이고,
// 보는 의원 띠 45px이 있으면 162px(옛 147px)이다. 머리 아래 붙는 띠 · 건너뛰기 자리 · 화면 높이 셈이 옛 102 · 147에 머물면
// 붙은 띠 위 15px이 z-10 머리 밑에 숨는다 → 쓰는 곳마다 값을 그 셈(머리 + 그 칸의 높이 · 여백)으로 다시 본다. 소스 글만 읽는다

const ROOT = process.cwd()
const H = APP_HEADER_PX
const B = VIEW_BAND_PX
/** 768px 미만: 위쪽 띠 48이 붙지 않고 함께 올라가 0이다. 보는 중 띠가 있을 때만 띠 45 + 위쪽 띠 48이 붙어 있다(specs/phone-app AC-19305.2) */
const PHONE = 0
const PHONE_VIEW = VIEW_BAND_PX + 48
/** 본문 건너뛰기 자리의 폰 값: 붙던 때(띠 48 + 탭 줄 53) 그대로 둔다 — 본문은 화면 맨 위 48px 아래라 어느 값이든 맨 위로 간다 */
const PHONE_SKIP = 48 + 53
/** Tailwind 간격 단계(4px) */
const sp = (px: number) => String(px / 4)
/** 주석을 뺀 소스(주석 속 옛 셈 글은 보지 않는다) */
const code = (file: string) =>
  readFileSync(join(ROOT, file), 'utf8')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
/** class 글 하나가 따로 있는지(앞뒤가 class 글자가 아님) */
const token = (cls: string) => new RegExp(`(?<![\\w.\\-\\[/])${cls.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')}(?![\\w.\\-])`)

describe('AC-17202.1 머리 묶음 높이 한 곳', () => {
  it('AC-17202.1: 머리 묶음은 위쪽 띠 64 + 탭 줄 53 = 117px, 보는 의원 띠는 45px이다', () => {
    expect(H).toBe(64 + 53)
    expect(B).toBe(44 + 1)
  })

  it('AC-17202.1·AC-19305.2: 머리 아래 붙는 자리(UNDER_HEADER)는 117px, 보는 중 띠가 있으면 162px이다(폰은 0 · 93px)', () => {
    expect(UNDER_HEADER).toBe(`top-${sp(H)} group-has-[[data-view-band]]/app:top-${sp(H + B)} max-md:top-${sp(PHONE)} max-md:group-has-[[data-view-band]]/app:top-${sp(PHONE_VIEW)}`)
  })

  it('AC-17202.1: 본문 건너뛰기 자리(AppShell main scroll-margin)도 같은 높이다(폰 101px · 띠 있으면 162px)', () => {
    const source = code('src/components/shell/AppShell.tsx')
    for (const cls of [`scroll-mt-${sp(H)}`, `max-md:scroll-mt-${sp(PHONE_SKIP)}`, `group-has-[[data-view-band]]/app:scroll-mt-${sp(H + B)}`]) {
      expect(source, cls).toMatch(token(cls))
    }
  })
})

// 쓰는 곳마다: 새 값(머리 117 + 그 칸의 셈)과 지워야 할 옛 값(머리 102 + 같은 셈)
const CASES: readonly { file: string; why: string; has: readonly string[]; gone: readonly string[] }[] = [
  {
    file: 'src/components/stats/board/StatsBoard.tsx',
    why: '통계 작은 탭 줄은 머리 바로 아래 붙는다',
    has: ['UNDER_HEADER'],
    gone: ['top-25.5', 'group-has-[[data-view-band]]/app:top-36.75'],
  },
  {
    file: 'src/components/stats/tabs/StatsTabBar.tsx',
    why: '옛 통계 탭 줄도 머리 바로 아래(폰 값도 UNDER_HEADER)',
    has: ['UNDER_HEADER'],
    gone: ['top-25.5', 'max-md:top-23.5', 'max-md:top-25.25'],
  },
  {
    file: 'src/components/admin/compare/stats/Picks.tsx',
    why: '의원 비교 바로가기 띠는 머리 바로 아래 붙는다',
    has: ['UNDER_HEADER'],
    gone: ['top-25.5'],
  },
  {
    file: 'src/components/admin/compare/stats/StatsTable.tsx',
    why: '의원 이름 줄 = 머리 + 바로가기 띠 53px, 자판으로 올라갈 때 = 그 줄 + 머리 칸 85px',
    has: [`top-${sp(H + 53)}`, `scroll-mt-${sp(H + 53 + 85)}`],
    gone: ['top-38.75', 'scroll-mt-60'],
  },
  {
    file: 'src/components/stats/sections/parts.tsx',
    why: '바로가기 자리 = 머리 + 띠 53px + 9px(폰 0 + 57 + 9, 보는 중 + 45)',
    has: [`scroll-mt-${sp(H + 53 + 9)}`, `max-md:scroll-mt-${sp(PHONE + 57 + 9)}`, `group-has-[[data-view-band]]/app:scroll-mt-${sp(H + 53 + 9 + B)}`],
    gone: ['scroll-mt-41', 'max-md:scroll-mt-40', 'group-has-[[data-view-band]]/app:scroll-mt-52.25'],
  },
  {
    file: 'src/components/stats/board/GroupBlock.tsx',
    why: '묶음 제목 멈춤 = 머리 + 작은 탭 줄 54px + 여백 24px(시안 180 − 102 = 78), 보는 중 + 45',
    has: [`scroll-mt-${sp(H + 78)}`, `group-has-[[data-view-band]]/app:scroll-mt-${sp(H + 78 + B)}`],
    gone: ['scroll-mt-45', 'group-has-[[data-view-band]]/app:scroll-mt-56.25'],
  },
  {
    file: 'src/components/stats/board/GroupEditCard.tsx',
    why: 'GroupBlock과 같은 멈춤',
    has: [`scroll-mt-${sp(H + 78)}`, `group-has-[[data-view-band]]/app:scroll-mt-${sp(H + 78 + B)}`],
    gone: ['scroll-mt-45', 'group-has-[[data-view-band]]/app:scroll-mt-56.25'],
  },
  {
    file: 'src/components/stats/board/report/ReportTab.tsx',
    why: '보고 체크 목록 = 머리 + 작은 탭 줄 54px + 16px, 높이는 창 − 그 자리 − 아래 16px. 보는 중이면 작은 탭 줄이 띠만큼 내려 붙으니 + 45',
    has: [
      `top-${sp(H + 54 + 16)}`,
      `max-h-[calc(100vh-${H + 54 + 16 + 16}px)]`,
      `group-has-[[data-view-band]]/app:top-${sp(H + 54 + 16 + B)}`,
      `group-has-[[data-view-band]]/app:max-h-[calc(100vh-${H + 54 + 16 + 16 + B}px)]`,
    ],
    gone: ['top-43', 'max-h-[calc(100vh-188px)]'],
  },
  {
    file: 'src/components/mediai/MediaiScreen.tsx',
    why: '물어보기 = 창 높이 − 머리',
    has: [`h-[calc(100dvh-${H}px)]`],
    gone: ['h-[calc(100dvh-102px)]'],
  },
  {
    file: 'src/components/gsheet/SunapTab.tsx',
    why: '구글 시트 칸 = 창 높이 − 머리 − 본문 위 24px − 아래 48px',
    has: [`min-h-[calc(100dvh-${H + 24 + 48}px)]`],
    gone: ['min-h-[calc(100dvh-174px)]'],
  },
  {
    file: 'src/components/consulting/simulator/SimulatorScreen.tsx',
    why: '결과 칸 = 머리 + 24px',
    has: [`top-${sp(H + 24)}`],
    gone: ['top-31.5'],
  },
  {
    file: 'src/components/consulting/analysis/common.tsx',
    why: '바로가기 멈춤 = 머리 + 26px(옛 128 − 102)',
    has: [`scroll-mt-${sp(H + 26)}`],
    gone: ['scroll-mt-32'],
  },
  {
    file: 'src/components/claim/sam/SamFiles.tsx',
    why: '오른쪽 칸을 끌어올리면 머리 + 16px 아래에 선다(옛 96px은 머리 밑에 숨었다)',
    has: [`scroll-mt-${sp(H + 16)}`],
    gone: ['scroll-mt-24'],
  },
]

describe('AC-17202.1 머리 높이에서 나온 값은 117px 셈이다', () => {
  for (const { file, why, has, gone } of CASES) {
    it(`AC-17202.1: ${file.replace('src/components/', '')} — ${why}`, () => {
      const source = code(file)
      for (const cls of has) expect(source, `${cls}가 있어야`).toMatch(token(cls))
      for (const cls of gone) expect(source, `옛 값 ${cls}`).not.toMatch(token(cls))
    })
  }

  it('AC-17202.1: 앱 화면 소스 어디에도 옛 머리(102 · 147px)에서 나온 붙는 자리 · 화면 높이 값이 없다', () => {
    const OLD = ['top-25.5', 'top-36.75', 'scroll-mt-25.5', 'scroll-mt-36.75', 'top-38.75', 'h-[calc(100dvh-102px)]', 'min-h-[calc(100dvh-174px)]', 'max-h-[calc(100vh-188px)]']
    const dir = join(ROOT, 'src/components')
    const files = readdirSync(dir, { recursive: true, encoding: 'utf8' })
      .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
      .map((f) => `src/components/${f.split(sep).join('/')}`)
    const found = files.flatMap((file) => {
      const source = code(file)
      return OLD.filter((cls) => token(cls).test(source)).map((cls) => `${file}: ${cls}`)
    })
    expect(found).toEqual([])
  }, 60_000) // 파일을 모두 읽는다 — 다른 시험과 함께 돌면 몇 초 걸린다
})
