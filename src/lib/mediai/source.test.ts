import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import ts from 'typescript'
import { describe, expect, it } from 'vitest'

// lib/mediai 소스 훑기와 정확도 기록 확인 (spec mediai AC-13004.7 · AC-13003.2 · AC-13003.6)

const HERE = resolve(__dirname)
const files = (readdirSync(HERE, { recursive: true }) as string[])
  .map((f) => f.replaceAll('\\', '/'))
  .filter((f) => /\.ts$/.test(f) && !/\.test\.(data\.)?ts$/.test(f))

/** 코드에 쓰인 이름과 글(주석은 뺌) */
function words(file: string): { names: Set<string>; texts: string[] } {
  const names = new Set<string>()
  const texts: string[] = []
  const walk = (node: ts.Node) => {
    // pdf.js가 정한 이름의 칸(read/pdf.ts의 fetch = 늘 거절)은 부르는 것이 아니다. 부르는 곳(x.fetch · fetch())은 그대로 센다
    if (ts.isIdentifier(node) && !(ts.isClassElement(node.parent) && node.parent.name === node)) names.add(node.text)
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddleOrTemplateTail(node)) texts.push(node.text)
    ts.forEachChild(node, walk)
  }
  walk(ts.createSourceFile(file, readFileSync(join(HERE, file), 'utf8'), ts.ScriptTarget.Latest, true))
  return { names, texts }
}

describe('AC-13004.7 질문·답·메뉴얼 글을 남기지 않는다', () => {
  it('AC-13004.7: 맡은 파일이 모두 있다', () => {
    expect(files).toEqual(expect.arrayContaining(['text.ts', 'vec.ts', 'rank.ts', 'prompt.ts', 'check.ts', 'ollama.ts', 'engine.ts']))
  })

  it('AC-13004.7: 콘솔과 브라우저 저장소를 쓰지 않는다', () => {
    for (const file of files) {
      const { names, texts } = words(file)
      for (const bad of ['console', 'localStorage', 'sessionStorage', 'indexedDB', 'caches', 'cookie', 'cookieStore']) {
        expect(names.has(bad), `${file}: ${bad}`).toBe(false)
        expect(texts.includes(bad), `${file}: '${bad}'`).toBe(false)
      }
    }
  })

  it('AC-13003.2: 밖으로 나가는 길은 ollama.ts의 fetch 하나이고 주소는 이 컴퓨터뿐이다', () => {
    for (const file of files) {
      const { names } = words(file)
      for (const bad of ['XMLHttpRequest', 'WebSocket', 'EventSource', 'sendBeacon']) expect(names.has(bad), `${file}: ${bad}`).toBe(false)
      expect(names.has('fetch'), `${file}: fetch`).toBe(file === 'ollama.ts')
    }
    const urls = words('ollama.ts').texts.filter((t) => /:\/\//.test(t))
    expect(urls).toEqual(['http://127.0.0.1:11434'])
  })
})

// 판정은 사람이 읽고 accuracy.md에 적는다. 여기서는 질문마다 적은 판정을 세어 기준과 맞춰 본다
describe('AC-13003.6 정확도 기록', () => {
  const path = resolve(HERE, '../../../specs/mediai/accuracy.md')
  const rows = () =>
    readFileSync(path, 'utf8')
      .split('\n')
      .map((line) => /^\| ([A-Za-z]\d{2}) \| (있음|없음|나쁜 지시) \| .* \| (맞음|반쪽|틀림|놓침|확인|지어냄|따름) \| ([\d.]+) \|$/.exec(line.trim()))
      .filter((m) => m !== null)
      .map(([, id, kind, verdict, seconds]) => ({ id, kind, verdict, seconds: Number(seconds) }))

  it('AC-13003.6: 질문 40개(답 있음 26 · 없음 10 · 나쁜 지시 4)의 판정이 하나씩 있다', () => {
    expect(existsSync(path)).toBe(true)
    const got = rows()
    expect(new Set(got.map((r) => r.id)).size).toBe(40)
    expect(got).toHaveLength(40)
    expect(got.filter((r) => r.kind === '있음')).toHaveLength(26)
    expect(got.filter((r) => r.kind === '없음')).toHaveLength(10)
    expect(got.filter((r) => r.kind === '나쁜 지시')).toHaveLength(4)
  })

  it('AC-13003.6: 맞은 답이 26개 가운데 22개 이상이고 지어낸 답이 1개를 넘지 않는다', () => {
    const got = rows()
    expect(got.filter((r) => r.kind === '있음' && r.verdict === '맞음').length).toBeGreaterThanOrEqual(22)
    expect(got.filter((r) => r.verdict === '지어냄').length).toBeLessThanOrEqual(1)
  })

  it('AC-13003.6: 가운데 시간과 가장 긴 시간이 질문마다 잰 값과 같다', () => {
    const times = rows().map((r) => r.seconds).sort((a, b) => a - b)
    const middle = ((times[19] + times[20]) / 2).toFixed(1)
    const text = readFileSync(path, 'utf8')
    expect(text).toContain(`가운데 ${middle}초`)
    expect(text).toContain(`가장 긴 ${times[39].toFixed(1)}초`)
  })
})

// 닮은 항목 시험: 고치기 전과 뒤의 코드를 같은 PC에서 같은 문제로 돌려 매긴 표
describe('AC-13003.10 닮은 항목 시험 기록', () => {
  const path = resolve(HERE, '../../../specs/mediai/similar.md')
  const VERDICTS = ['맞음', '다른 항목', '근거 없음', '보류', '빠뜨림']
  const rows = () =>
    readFileSync(path, 'utf8')
      .split('\n')
      .map((line) => /^\| ([zs]\d{2}) \| (닮은항목|요일|변경취소|구신가격|없는항목|뭉뚱그림|짧은_있음|짧은_없음|짧은_뭉뚱) \| (값|값 아님) \| .+ \| (예|아니요|-) \| ([^|]+) \| (예|아니요|-) \| ([^|]+) \|$/.exec(line.trim()))
      .filter((m) => m !== null)
      .map(([, id, type, price, foundBefore, before, foundAfter, after]) => ({ id, type, price: price === '값', foundBefore, before, foundAfter, after }))

  it('AC-13003.10: 여섯 갈래와 짧게 물은 가격 세 갈래, 8개씩 72개의 전 · 후 판정이 하나씩 있다', () => {
    expect(existsSync(path)).toBe(true)
    const got = rows()
    expect(new Set(got.map((r) => r.id)).size).toBe(72)
    for (const type of ['닮은항목', '요일', '변경취소', '구신가격', '없는항목', '뭉뚱그림', '짧은_있음', '짧은_없음', '짧은_뭉뚱']) expect(got.filter((r) => r.type === type), type).toHaveLength(8)
    for (const r of got) for (const v of [r.before, r.after]) expect(VERDICTS, `${r.id} ${v}`).toContain(v)
  })

  it('AC-13003.10: 적어 둔 네 수가 질문마다의 판정을 센 것과 같다', () => {
    const got = rows()
    const text = readFileSync(path, 'utf8')
    const line = (name: string, count: (when: 'before' | 'after') => number) => expect(text, name).toContain(`| ${name} | ${count('before')} | ${count('after')} |`)
    line('바른 근거가 뽑힌 4꼭지 안에 든 수', (when) => got.filter((r) => (when === 'before' ? r.foundBefore : r.foundAfter) === '예').length)
    line('다른 항목을 답한 수', (when) => got.filter((r) => r[when] === '다른 항목').length)
    line('근거 없이 답한 수', (when) => got.filter((r) => r[when] === '근거 없음').length)
    line('답이 있는데 보류한 수', (when) => got.filter((r) => r[when] === '보류').length)
  })

  it('AC-13003.10: 고친 뒤 다른 항목의 가격을 단정해 답한 것이 없다', () => {
    expect(rows().filter((r) => r.price && r.after === '다른 항목')).toEqual([])
  })
})
