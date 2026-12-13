import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// 컨설팅 탭 문서 시험 (specs/consulting REQ-13222 AC-13222.1, tasks.md TASK-17).
// 표 · 함수 이름은 migration에서 읽어 견준다(표를 더하고 문서를 안 고치면 여기서 걸린다)
const ROOT = process.cwd()
const read = (rel: string) => readFileSync(join(ROOT, rel), 'utf8').replace(/\r\n/g, '\n')
const SQL = read('supabase/migrations/20261213300000_consulting.sql')
const TABLES = [...SQL.matchAll(/create table if not exists public\.(consulting_\w+)/g)].map((m) => m[1]!)
const FUNCTIONS = ['consulting_series', 'consulting_facts', 'consulting_board', 'consulting_months', 'consulting_inj']

const adr = () => {
  const doc = read('docs/ADR.md')
  const at = doc.indexOf('\n### ADR-083: ')
  if (at === -1) return ''
  const next = doc.indexOf('\n### ADR-', at + 5)
  return next === -1 ? doc.slice(at) : doc.slice(at, next)
}

describe('AC-13222.1: 컨설팅 탭의 결정 · 표 · 함수 · AI 예외가 문서에 있다', () => {
  it('AC-13222.1: ADR-083은 하나이고 맥락 · 결정 · 이유 · 대안 · 트레이드오프를 적는다', () => {
    expect([...read('docs/ADR.md').matchAll(/^### ADR-083\b/gm)]).toHaveLength(1)
    for (const label of ['**맥락**', '**결정**', '**이유**', '**대안**', '**트레이드오프**']) expect(adr(), label).toContain(label)
    for (const word of ['specs/consulting', 'admins', 'consulting-files', '/api/ai/consulting', '실제 · 보정 · 추정', ...FUNCTIONS]) expect(adr(), word).toContain(word)
  })

  it('AC-13222.1: ARCHITECTURE에 폴더와 표 아홉 · 읽기 함수 다섯 · 바구니가 있다', () => {
    const doc = read('docs/ARCHITECTURE.md')
    expect(TABLES).toHaveLength(9)
    for (const name of [...TABLES, ...FUNCTIONS, 'consulting-files', 'components/consulting/', 'lib/consulting/', 'app/api/ai/consulting/']) expect(doc, name).toContain(name)
  })

  it('AC-13222.1: CLAUDE.md 예외 줄에 관리자만 · 집계만 · AI에 보내는 것이 있다', () => {
    const line = read('CLAUDE.md').split('\n').find((l) => l.startsWith('- 예외 (ADR-083): ')) ?? ''
    for (const word of ['specs/consulting', '관리자만', '읽기만', '이름 · 차트번호 · 연락처', 'app/api/ai/consulting', '의원 이름 · 원장님 이름', 'consulting-files']) expect(line, word).toContain(word)
  })

  it('AC-13222.1: plan.md와 PRD에 무엇을 하는 탭인지, UI_GUIDE에 화면 규칙이 있다', () => {
    for (const file of ['plan.md', 'docs/PRD.md']) expect(read(file), file).toContain('컨설팅 탭')
    const guide = read('docs/UI_GUIDE.md')
    const at = guide.indexOf('\n## 컨설팅 (`/consulting`')
    expect(at).toBeGreaterThan(-1)
    const section = guide.slice(at, guide.indexOf('\n## ', at + 4))
    for (const word of ['실제', '보정', '추정', 'PC', '발표 화면', 'A4']) expect(section, word).toContain(word)
    // 카드 그림자 · 큰 모서리 예외를 적는 두 줄에 이 폴더도 든다
    expect(guide.split('\n').filter((l) => l.startsWith('| ') && l.includes('src/components/consulting/**'))).toHaveLength(2)
  })

  it('AC-13222.1: 화면 폴더마다 주소가 있고 왼쪽 메뉴 아홉과 같다', () => {
    const folders = readdirSync(join(ROOT, 'src/app/(app)/consulting'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
    expect(folders.sort()).toEqual(['analysis', 'benchmark', 'journey', 'meeting', 'outcome', 'report', 'simulator', 'work'])
    const guide = read('docs/UI_GUIDE.md')
    for (const name of folders) expect(guide, name).toContain(`/consulting/${name}`)
  })
})
