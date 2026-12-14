import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 수입지출 셈 폴더 규칙(design.md 1절 · 5절): 순수 함수만 둔다 — supabase · lib/storage · React · Next · 네트워크 · 브라우저 저장소 · console · 시계 없음.
// 날짜 셈은 lib/analytics/dates.ts만, 엑셀 꾸러미(xlsx)는 excel.ts만 쓴다(AC-13512.1 서버로 보내지 않는다)
const DIR = join(process.cwd(), 'src/lib/cashbook')
const files = readdirSync(DIR).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
const codeOf = (name: string) => readFileSync(join(DIR, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
const ALLOWED_IMPORT = /^(?:\.\/[a-z]+|@\/types\/(?:cashbook|revenue)|@\/lib\/analytics\/dates|@\/lib\/revenue\/summary)$/
const BAD_CODE =
  /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|sendBeacon|localStorage|sessionStorage|indexedDB|console|document|window|navigator|globalThis|process|require|Date|toLocaleString)\b|\bimport\s*\(|Math\.random|todayInKorea/

describe('수입지출 셈 폴더', () => {
  it('AC-13512.1: 순수 함수만 있고 네트워크 · 저장소 · React · supabase · console · 시계를 쓰지 않는다', () => {
    expect(files.sort()).toEqual(['book.ts', 'care.ts', 'excel.ts', 'fixed.ts', 'fixture.ts', 'format.ts', 'items.ts', 'month.ts'])
    for (const name of files) {
      const code = codeOf(name)
      expect(code, name).not.toMatch(BAD_CODE)
      for (const [, from] of code.matchAll(/(?:from|import)\s+['"]([^'"]+)['"]/g)) {
        if (name === 'excel.ts' && from === 'xlsx') continue
        expect(from, name).toMatch(ALLOWED_IMPORT)
      }
    }
  })
})
