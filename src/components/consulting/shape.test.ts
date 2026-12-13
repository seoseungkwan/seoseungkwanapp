import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 앱에는 Tailwind 기본 초기화가 없다(globals.css 머리 글) → 화면에서만 보이고 jsdom 시험은 못 잡는 모양 셋을 글로 막는다

const ROOT = 'src/components/consulting'
const files = readdirSync(ROOT, { recursive: true, encoding: 'utf8' }).filter((f) => f.endsWith('.tsx') && !f.endsWith('.test.tsx')).map((f) => ({ name: f.replaceAll('\\', '/'), text: readFileSync(join(ROOT, f), 'utf8') }))
const found = (re: RegExp, bad: (tag: string) => boolean) => files.flatMap(({ name, text }) => [...text.matchAll(re)].flatMap(([tag]) => (bad(tag) ? [`${name}: ${tag.slice(0, 120)}`] : [])))

describe('컨설팅 화면 모양', () => {
  it('AC-13209.4: 목록(ul · ol)은 점을 없애거나 점 자리를 준다', () => {
    expect(found(/<(?:ul|ol)\b[^>]*>/g, (tag) => !/list-none|list-disc|list-decimal|\bLIST\b/.test(tag))).toEqual([])
  })
  it('AC-13209.4: hidden과 펼침 모양(grid · flex)을 한 칸에 함께 두지 않는다', () => {
    expect(found(/<\w+\b[^>]*\shidden=\{[^>]*>/g, (tag) => /\b(?:grid|flex|inline-flex|block)\b/.test(tag.replace(/grid-cols-\S+/g, '')))).toEqual([])
  })
  it('AC-13209.4: 링크는 밑줄을 정해 준다', () => {
    expect(found(/<(?:Link|a)\b[^>]*className=[^>]*>/g, (tag) => !/underline|LOOK|LINK|itemCurrent|\bds\./.test(tag))).toEqual([])
  })
})
