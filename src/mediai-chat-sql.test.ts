import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// MediAi 대화로 묻기 SQL 글 (spec mediai-chat AC-13909.4, design.md 5-1절). 파일을 글자로만 가볍게 본다.
// 실제로 돌려 보는 시험(판 하나 · 실행 권한 · 두 번 실행)은 supabase/mediai-chat.rls.test.ts가 PGlite로 한다
const PATH = join(process.cwd(), 'supabase/migrations/20261218090000_mediai_chat.sql')
const TEXT = existsSync(PATH) ? readFileSync(PATH, 'utf8') : ''
// 주석을 뺀 문장들(한 줄로 펴서)
const SQL = TEXT.split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
const FLAT = SQL.replace(/\s+/g, ' ')
const at = (sentence: string) => FLAT.indexOf(sentence)

// 매개변수가 바뀌는 둘: [옛 판 인자, 새 판 이름 · 인자, 새 판 인자 타입]
const CHANGED: [string, string, string][] = [
  ['mediai_ask(text)', "mediai_ask(p_text text, p_context text default '')", 'mediai_ask(text, text)'],
  ['mediai_answer(uuid, text, text, jsonb)', "mediai_answer(p_id uuid, p_kind text, p_answer text, p_cites jsonb, p_heard text default '')", 'mediai_answer(uuid, text, text, jsonb, text)'],
]

describe('AC-13909.4 매개변수가 바뀌는 함수의 SQL 글', () => {
  it('AC-13909.4: 파일이 있고 줄 끝이 LF이며 머리 주석에 무엇 · 실행 · 두 번 · 관문 · 명세 · ADR 번호가 있다', () => {
    expect(TEXT).not.toBe('')
    expect(TEXT).not.toContain('\r')
    const lines = TEXT.split('\n')
    const head = lines.slice(0, lines.findIndex((line) => !/^(--|\s*$)/.test(line))).join('\n')
    for (const word of ['mediai-chat', 'REQ-13909', 'ADR-079', '20261213170000_mediai_less.sql', '두 번 돌려도 그대로다', '관문', '환자']) expect(head, word).toContain(word)
  })

  it.each(CHANGED)('AC-13909.4: %s는 옛 판을 지우고 새 판을 만든 뒤 실행 권한을 모두 거두고 authenticated에만 준다', (old, created, args) => {
    const name = old.slice(0, old.indexOf('('))
    const drop = at(`drop function if exists public.${old};`)
    const create = at(`create or replace function public.${created}`)
    const revoke = at(`revoke all on function public.${args} from public, anon, authenticated;`)
    const grant = at(`grant execute on function public.${args} to authenticated;`)
    expect([drop, create, revoke, grant].every((place) => place >= 0), JSON.stringify({ drop, create, revoke, grant })).toBe(true)
    expect(drop).toBeLessThan(create)
    expect(create).toBeLessThan(revoke)
    expect(revoke).toBeLessThan(grant)
    // 그 이름의 판을 만드는 문장은 하나뿐이고, 다른 판에 권한을 주지 않는다
    expect(FLAT.match(new RegExp(`create (or replace )?function public\\.${name}\\(`, 'g'))).toHaveLength(1)
    expect([...FLAT.matchAll(new RegExp(`grant [^;]*public\\.${name}\\(([^)]*)\\)`, 'g'))].map((m) => m[1])).toEqual([args.slice(name.length + 1, -1)])
  })

  it('AC-13909.4: 지우는 문장은 옛 판 둘과 답 종류 제약뿐이고 줄 · 표 · 칸을 지우지 않는다', () => {
    expect(SQL).not.toMatch(/\b(truncate|delete\s+from|drop\s+table|drop\s+column|execute\s+format)\b/i)
    expect(FLAT.match(/\bdrop \w+ if exists [\w.]+(\([^)]*\))?/gi)).toEqual([
      'drop constraint if exists mediai_questions_kind_check',
      'drop function if exists public.mediai_ask(text)',
      'drop function if exists public.mediai_answer(uuid, text, text, jsonb)',
    ])
  })

  it('AC-13909.4: 매개변수가 그대로인 다섯은 바꿔 쓰기만 하고(지우지 않음) 권한 문장을 새로 두지 않는다', () => {
    for (const same of ['mediai_tidy()', 'mediai_drop(p_id uuid)', 'mediai_leave(p_id uuid, p_text text)', 'mediai_next(p_take boolean)', 'mediai_my(p_id uuid)']) {
      expect(FLAT, same).toContain(`create or replace function public.${same}`)
      const name = same.slice(0, same.indexOf('('))
      expect(FLAT, same).not.toMatch(new RegExp(`(revoke|grant) [^;]*public\\.${name}\\(`))
    }
  })
})
