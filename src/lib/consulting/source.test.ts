import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 컨설팅 셈 폴더 규칙(AC-13205.4): 순수 함수만 둔다 — supabase · lib/storage · React · Next · 네트워크 · 브라우저 저장소 · console · 시계 없음
const DIR = join(process.cwd(), 'src/lib/consulting')
const files = readdirSync(DIR).filter((name) => name.endsWith('.ts') && !name.endsWith('.test.ts'))
const codeOf = (name: string) => readFileSync(join(DIR, name), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:\\])\/\/[^\n]*/g, '$1')
const BAD_IMPORT = /from\s+['"](?:react|next|@supabase|@\/lib\/(?:storage|supabase|auth|bridge|parsers)|@\/workers|@\/components|@\/app|node:)/
const BAD_CODE = /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource|localStorage|sessionStorage|indexedDB|console|document|window|navigator)\b|Date\.now|new Date\(\)|Math\.random|todayInKorea/

describe('컨설팅 셈 폴더', () => {
  it('AC-13205.4: 순수 함수만 있다', () => {
    expect(files.length).toBeGreaterThan(2)
    for (const name of files) {
      const code = codeOf(name)
      expect(code, name).not.toMatch(BAD_IMPORT)
      expect(code, name).not.toMatch(BAD_CODE)
    }
  })
})
