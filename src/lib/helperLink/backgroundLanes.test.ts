import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'

// 뒤에서 도는 일은 붙자마자 '다른 창'(E-BRIDGE-BUSY)을 받으면 다시 붙지 않고 지금처럼 바로 물러난다(specs/bridge-busy AC-16102.3).
// 다음 차례(30~60초)에 어차피 다시 하고, 12초 다시 붙는 동안 통로 차례를 쥐면 화면이 그만큼 기다린다
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const BACKGROUND = [
  'src/components/autoUpload/AutoUpload.tsx',
  'src/components/claim/morning/ClaimMorning.tsx',
  'src/components/gsheet/auto/GoogleSheetAuto.tsx',
  'src/components/kakao/auto/askLane.ts',
  'src/components/revisit/auto/RevisitAuto.tsx',
]

describe('AC-16102.3 뒤에서 도는 일의 통로', () => {
  it.each(BACKGROUND)('AC-16102.3: %s는 openHelper를 retryBusy: false로만 연다', (file) => {
    const text = readFileSync(join(ROOT, file), 'utf8')
    const calls = [...text.matchAll(/openHelper\(\{([^}]*)\}\)/g)].map((m) => m[1])
    expect(calls.length, file).toBeGreaterThan(0)
    // openHelper(opts) · 인자 안에 }가 든 부름처럼 위 모양에 안 맞는 부름이 조용히 빠지지 않게, 부름 수 전부와 견준다
    expect(calls.length, file).toBe(text.match(/\bopenHelper\(/g)?.length ?? 0)
    for (const args of calls) expect(args, file).toMatch(/\bretryBusy:\s*false\b/)
  })
})
