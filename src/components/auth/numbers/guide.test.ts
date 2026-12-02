import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// UI 기준 문서가 로그인 숫자 슬라이드쇼를 적는다 (specs/login-numbers AC-9801.2)
const guide = readFileSync(join(process.cwd(), 'docs/UI_GUIDE.md'), 'utf8')

// '## 이름' 절(제목 줄부터 다음 '## ' 제목 앞까지)
const section = (title: string) => {
  const start = guide.indexOf(`\n${title}`)
  if (start < 0) return ''
  const end = guide.indexOf('\n## ', start + title.length + 1)
  return guide.slice(start, end < 0 ? undefined : end)
}

describe('AC-9801.2: UI_GUIDE에 로그인 숫자 슬라이드쇼', () => {
  it('AC-9801.2: `### 로그인 숫자 슬라이드쇼` 절이 움직임 절 안에 있고 src/components/auth/numbers·ln-*·ln-pulse·모션 줄이기를 적는다', () => {
    const motion = section('## 움직임')
    const start = motion.indexOf('### 로그인 숫자 슬라이드쇼')
    expect(start).toBeGreaterThan(0)
    const part = motion.slice(start)
    for (const word of ['src/components/auth/numbers', '`ln-*`', 'ln-pulse', '모션 줄이기']) expect(part, word).toContain(word)
  })

  it('AC-9801.2·AC-9805.4: (2판) 슬라이드쇼 절은 4초마다·0.7초·진행 칸 없음·큰 화면 키우기(`.ln-zoom`)를 적고, 옛 6.5초·1.1초는 없다', () => {
    const motion = section('## 움직임')
    const part = motion.slice(motion.indexOf('### 로그인 숫자 슬라이드쇼'))
    const end = part.indexOf('\n### ', 1)
    const body = end < 0 ? part : part.slice(0, end)
    for (const word of ['4초마다', '0.7초', '진행 칸', '`.ln-zoom`']) expect(body, word).toContain(word)
    for (const word of ['6.5초', '1.1초']) expect(body, word).not.toContain(word)
  })

  it('AC-9801.2: 인증 화면 두 칸 설명은 `LoginAside`(소개 한 줄 + `NumbersShow`)다', () => {
    const auth = section('## 인증 화면')
    expect(auth).toContain('`LoginAside`(소개 한 줄 + `NumbersShow`)')
    expect(auth).not.toContain('`LoginAside`(소개 한 줄 + `DashboardPreview`)')
  })

  it("AC-9801.2: '하지 마라'와 '움직임'의 @keyframes 목록에 `ln-pulse`가 있다", () => {
    const dont = section('## 하지 마라').split('\n').filter((line) => line.includes('@keyframes'))
    const motion = section('## 움직임').split('\n').filter((line) => line.includes('`@keyframes`는') && line.includes('밖에 없다'))
    expect(dont.length).toBeGreaterThan(0)
    expect(motion.length).toBeGreaterThan(0)
    for (const line of [...dont, ...motion]) expect(line).toContain('`ln-pulse`')
  })
})
