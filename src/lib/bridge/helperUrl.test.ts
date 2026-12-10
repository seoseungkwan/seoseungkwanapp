// 바로 잇기 창구 주소 상수(spec helper-direct, REQ-10805 AC-10805.3): 값은 commands.json directUrl에서만 온다
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import commands from './commands.json'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SRC = path.resolve(HERE, '..', '..')

/** 시험 파일을 뺀 src 아래 .ts·.tsx (src 기준 경로, / 구분) */
function sourceFiles(): string[] {
  return readdirSync(SRC, { recursive: true, encoding: 'utf8' })
    .map((f) => f.split(path.sep).join('/'))
    .filter((f) => /\.tsx?$/.test(f) && !/\.test\.tsx?$/.test(f))
}

describe('REQ-10805 바로 잇기 주소 HELPER_URL', () => {
  it('AC-10805.3: HELPER_URL은 ws://127.0.0.1:47613이고 commands.json directUrl과 같다', async () => {
    const { HELPER_URL } = (await import('./helperUrl')) as { HELPER_URL: unknown }
    expect(HELPER_URL).toBe('ws://127.0.0.1:47613')
    expect(HELPER_URL).toBe((commands as { directUrl?: unknown }).directUrl)
  })

  it('AC-10805.3: helperUrl.ts는 commands.json에서 값을 꺼내 쓰고 주소 글자를 따로 적지 않는다', () => {
    const code = readFileSync(path.join(HERE, 'helperUrl.ts'), 'utf8')
    expect(code).toMatch(/^import commands from '\.\/commands\.json'$/m)
    expect(code).toMatch(/^export const HELPER_URL: string = commands\.directUrl$/m)
    const lines = code.split(/\r?\n/).filter((line) => !/^\s*\/\//.test(line))
    expect(lines.join('\n')).not.toMatch(/ws:\/\/|127\.0\.0\.1|47613/)
  })

  it('AC-10805.3: HELPER_URL을 정의하는 곳은 src 안에서 lib/bridge/helperUrl.ts 한 곳뿐이다', () => {
    const defines = sourceFiles().filter((file) =>
      /\b(?:const|let|var|function|class|as)\s+HELPER_URL\b/.test(readFileSync(path.join(SRC, file), 'utf8')),
    )
    expect(defines).toEqual(['lib/bridge/helperUrl.ts'])
  })
})
