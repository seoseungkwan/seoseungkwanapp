import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 대화는 화면 메모리에만 있다(specs/mediai-chat AC-13901.4). MediAi 화면 · 대화 두뇌 코드에 브라우저 저장소를 쓰는 길이 없다는 시험

const ROOTS = ['src/components/mediai', 'src/lib/mediai/chat']
const STORES = /\b(?:localStorage|sessionStorage|indexedDB)\b/

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    return statSync(path).isDirectory() ? files(path) : /\.(?:ts|tsx)$/.test(name) && !/\.test\.tsx?$/.test(name) ? [path] : []
  })
}

describe('AC-13901.4: 쌓인 대화를 브라우저 저장소에 쓰지 않는다', () => {
  it('AC-13901.4: MediAi 화면과 대화 두뇌 코드에 localStorage · sessionStorage · IndexedDB가 없다', () => {
    const all = ROOTS.flatMap(files)
    expect(all).toContain(join('src/components/mediai', 'useAsk.ts'))
    expect(all).toContain(join('src/lib/mediai/chat', 'turn.ts'))
    expect(all.filter((path) => STORES.test(readFileSync(path, 'utf8')))).toEqual([])
  })
})
