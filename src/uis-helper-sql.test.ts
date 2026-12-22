import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// uis-helper TASK-8 · design 6절. mediai-chat-sql.test.ts처럼 글자만 본다. SQL을 실행하지 않는다.
const PATH = join(process.cwd(), 'supabase/migrations/20261222120000_uis_helper.sql')
const TEXT = existsSync(PATH) ? readFileSync(PATH, 'utf8') : ''
const SQL = TEXT.replace(/\/\*[\s\S]*?\*\//g, '').split('\n')
  .map((line) => line.replace(/--.*$/, ''))
  .join('\n')
const FLAT = SQL.replace(/\s+/g, ' ').replace(/ *, */g, ', ')
// 함수 안의 문장과 표 · 정책 · 권한 문장을 섞지 않는다.
const TOP = FLAT.replace(/\$\$.*?\$\$/g, "''")
const TABLE = TOP.match(/create table if not exists public\.uis_spans \(.*?;/)?.[0] ?? ''
const KEY = '(hospital_id, span_from, span_to, part)'
const FUNCTIONS = [...FLAT.matchAll(/create or replace function public\.(\w+)\(([^)]*)\) ([^;]*?)\$\$(.*?)\$\$\s*;/g)]
const POLICIES = TOP.match(/create policy [^;]+;/g) ?? []

function functionOf(name: string) {
  const matches = FUNCTIONS.filter((match) => match[1] === name)
  expect(matches, name).toHaveLength(1)
  const [, , args, header, body] = matches[0]
  return { args, header, body: body.trim() }
}

function triggerFunction(when: RegExp) {
  const trigger = (TOP.match(/create trigger [^;]* on public\.uis_spans [^;]+;/g) ?? []).find((line) => when.test(line))
  expect(trigger).toMatch(/for each row execute function public\.\w+\(\);/)
  const name = trigger!.match(/execute function public\.(\w+)\(\)/)![1]
  const fn = functionOf(name)
  expect(fn.header).toContain('returns trigger')
  expect(TOP).toContain(`revoke all on function public.${name}() from public, anon, authenticated;`)
  return fn.body
}

function inOrder(...sentences: string[]) {
  let previous = -1
  for (const sentence of sentences) {
    const at = TOP.indexOf(sentence)
    expect(at, sentence).toBeGreaterThan(previous)
    previous = at
  }
}

describe('AC-18110.1 · AC-18110.2 고른 기간 저장본 표', () => {
  it('AC-18110.1 병원 · 양 끝 날 · 칸이 열쇠이고 의원을 지우면 함께 지워진다', () => {
    expect(TABLE).toMatch(/hospital_id uuid not null (?:default public\.my_hospital_id\(\) )?references public\.hospitals ?\(id\) on delete cascade/)
    for (const column of ['span_from date', 'span_to date', 'part text', 'as_of date', 'sig text', 'body jsonb', 'updated_at timestamptz']) {
      expect(TABLE).toContain(`${column} not null`)
    }
    expect(TABLE).toContain('updated_at timestamptz not null default now()')
    expect(TABLE).toContain(`primary key ${KEY}`)
    expect(TABLE).toContain("part in ('bit', 'split', 'rx', 'board')")
  })

  it('AC-18110.1 2020년부터 역순 없는 기간이면 길이를 막지 않는다(원하는 기간을 그대로 받는다)', () => {
    expect(TABLE).toContain("span_from >= date '2020-01-01'")
    expect(TABLE).toContain("as_of >= date '2020-01-01'")
    expect(TABLE).toMatch(/span_from <= span_to|span_to >= span_from/)
    expect(TABLE).not.toMatch(/span_to - span_from|span_from \+ \d/)
  })

  it('AC-18110.2 stats_snapshots의 서명 · 객체 · 숫자 판 1 · 칸마다 바이트 한도와 stats_board의 board 한도를 지킨다', () => {
    expect(TABLE).toContain("sig ~ '^s[0-9a-f]{16}$'")
    expect(TABLE).toMatch(/jsonb_typeof\(body\) = 'object' and body\s*->\s*'v' = '1'::jsonb and octet_length\(body::text\) <= case part .*?end\s*\) is true/)
    expect(TABLE).toContain("when 'bit' then 131072")
    expect(TABLE).toContain("when 'split' then 262144")
    expect(TABLE).toContain("when 'rx' then 1048576")
    expect(TABLE).toMatch(/when 'board' then 1048576|else 1048576 end/)
  })
})

describe('AC-18110.1 · AC-18110.3 병원 경계와 저장 함수', () => {
  it('AC-18110.3 RLS를 켜고 표에는 읽기만, 함수는 로그인 저장 입구에만 실행 권한을 준다', () => {
    expect(TOP).toContain('alter table public.uis_spans enable row level security;')
    const read = 'grant select on table public.uis_spans to authenticated;'
    const execute = 'grant execute on function public.save_uis_spans(jsonb) to authenticated;'
    inOrder('revoke all on table public.uis_spans from public, anon, authenticated;', read)
    inOrder('create or replace function public.save_uis_spans(', 'revoke all on function public.save_uis_spans(jsonb) from public, anon, authenticated;', execute)
    inOrder('create or replace function public.uis_put_spans(', 'revoke all on function public.uis_put_spans(uuid, jsonb) from public, anon, authenticated;')
    // 바구니 쓰기 정책이 부르는 함수(정책은 부르는 사람 권한으로 돈다)
    const book = 'grant execute on function public.uis_book_hospital() to authenticated;'
    inOrder('create or replace function public.uis_book_hospital(', 'revoke all on function public.uis_book_hospital() from public, anon, authenticated;', book)
    const grants = TOP.match(/\bgrant [^;]+;/g) ?? []
    expect(grants.filter((line) => line !== 'grant execute on function public.my_hospital_id() to authenticated;').sort()).toEqual([execute, book, read])
    expect(FLAT).not.toMatch(/\b(?:my_desk_hospital_id|desk_\w+|disable row level security|alter default privileges)\b/i)
  })

  it('AC-18110.3 원장은 자기 병원, 보는 중인 관리자는 그 의원만 읽는다', () => {
    const policies = POLICIES.filter((line) => line.includes(' on public.uis_spans '))
    const reads = policies.filter((line) => line.includes(' for select ') && !line.includes('as restrictive'))
    // read_hospital_id는 관리자가 보는 의원을 먼저 고른다(admin_view.sql). 별도 정책이면 원장 쪽 읽기를 함께 막아야 한다.
    if (reads.length === 1) {
      expect(reads[0]).toContain('for select to authenticated using (hospital_id = (select public.read_hospital_id()));')
    } else {
      expect(reads).toHaveLength(2)
      expect(reads.join(' ')).toContain('for select to authenticated using (hospital_id = (select public.admin_view_hospital_id()));')
      const owner = reads.find((line) => line.includes('hospital_id = (select public.my_hospital_id())'))
      expect(owner).toContain('for select to authenticated using (')
      expect(owner).not.toMatch(/\bor\b/)
      if (!owner!.includes('admin_view_hospital_id()) is null')) {
        expect(policies.join(' ')).toMatch(/as restrictive for (?:all|select) to authenticated using \(\(select public\.admin_view_hospital_id\(\)\) is null or hospital_id = \(select public\.admin_view_hospital_id\(\)\)\)/)
      }
    }
    for (const line of policies) {
      expect(line).toContain(' to authenticated ')
      expect(line).toMatch(/for (?:select|insert|update) to authenticated|as restrictive for all to authenticated/)
      expect(line).not.toMatch(/\btrue\b/)
      if (/for (insert|update)/.test(line)) {
        expect(line).toContain('with check (hospital_id = (select public.my_hospital_id()))')
        if (line.includes('for update')) expect(line).toContain('using (hospital_id = (select public.my_hospital_id()))')
        expect(line).not.toMatch(/\bor\b|= \(select public\.admin_view_hospital_id/)
      }
    }
  })

  it('AC-18110.1 · AC-18110.3 로그인 함수가 첫머리에서 병원을 정하고 원장 아님 · 보는 중을 거절한 뒤 안쪽 함수를 부른다', () => {
    const { args, header, body } = functionOf('save_uis_spans')
    expect(args).toBe('p_rows jsonb')
    expect(header).toContain("security definer set search_path = ''")
    const hospital = body.match(/^declare (\w+) uuid := public\.my_hospital_id\(\);/)?.[1]
    expect(hospital).toBeTruthy()
    const call = `public.uis_put_spans(${hospital}, p_rows)`
    expect(body).toContain(call)
    const guard = body.slice(0, body.indexOf(call))
    expect(guard).toMatch(new RegExp(`if ${hospital} is null(?: or [^;]+)? then raise exception`))
    expect(guard).toMatch(/public\.admin_view_hospital_id\(\) is not null then raise exception/)
    expect(body).not.toMatch(/\binsert into\b|\bupdate public\.|\bdelete from\b/)
  })

  it('AC-18110.1 안쪽 함수는 해당 병원의 public.clinic_profiles.emr이 uisarang일 때만 그 병원으로 넣거나 고친다', () => {
    const { args, body } = functionOf('uis_put_spans')
    expect(args).toBe('p_hospital uuid, p_rows jsonb')
    const insert = body.indexOf('insert into public.uis_spans')
    expect(insert).toBeGreaterThan(0)
    const guard = body.slice(0, insert)
    expect(guard).toMatch(/if not public\.uis_clinic\(p_hospital\) then raise exception/)
    // 병원 정보를 저장한 적 없으면 가입 때 고른 EMR로 본다(앱과 같은 규칙, 진짜 DB 시험은 supabase/uisKey.rls.test.ts)
    expect(functionOf('uis_clinic').body).toMatch(/left join public\.clinic_profiles p on p\.hospital_id = h\.id where h\.id = p_hospital and coalesce\(p\.emr, h\.emr\) = 'uisarang'/)
    expect(body).toMatch(/insert into public\.uis_spans (?:as \w+ )?\(hospital_id, span_from, span_to, part, as_of, sig, body\) (?:select |values *\()p_hospital, /)
    expect(body).toContain(`on conflict ${KEY} do update set`)
    for (const column of ['as_of', 'sig', 'body']) expect(body).toContain(`${column} = excluded.${column}`)
  })

  it('AC-18110.1 안쪽 함수는 1~4줄 배열만 받고 여섯 칸 밖의 열쇠가 있으면 쓰기 전에 거절한다', () => {
    const { body } = functionOf('uis_put_spans')
    const guard = body.split('insert into public.uis_spans')[0]
    expect(guard).toMatch(/p_rows is null or jsonb_typeof\(p_rows\) (?:<>|!=) 'array'[^;]*then raise exception|jsonb_typeof\(p_rows\) is distinct from 'array'[^;]*then raise exception/)
    expect(guard).toMatch(/jsonb_array_length\(p_rows\) (?:not between 1 and 4|< 1 or jsonb_array_length\(p_rows\) > 4)[^;]*then raise exception/)
    expect(guard).toContain('jsonb_array_elements(p_rows)')
    const keys = guard.match(/jsonb_object_keys\([^;]*?not in *\(([^)]+)\)[^;]*then raise exception/)
      ?? guard.match(/\w+ - array\[([^\]]+)\][^;]*?(?:<>|!=) '\{\}'[^;]*then raise exception/)
    expect(keys, '줄마다 여섯 열쇠 외에는 거절').not.toBeNull()
    expect(keys![1].split(', ').sort()).toEqual(["'as_of'", "'body'", "'part'", "'sig'", "'span_from'", "'span_to'"])
  })

  it('AC-18110.1 같은 서명의 이른 자료만 옛 줄과 시각을 그대로 둔다', () => {
    const body = triggerFunction(/ before update on /)
    expect(body).toMatch(/if new\.sig = old\.sig and new\.as_of < old\.as_of then return old; end if; new\.updated_at := now\(\); return new;/)
  })

  it('AC-18110.3 저장 뒤 같은 병원의 두 날짜로 묶어 마지막 저장순 60기간 밖의 줄만 지운다', () => {
    const body = triggerFunction(/ after (?:insert or update|update or insert) on /)
    expect(FLAT.match(/\bdelete from\b/gi)).toHaveLength(1)
    expect(TOP).not.toMatch(/\bdelete from\b/i)
    const cleanup = body.split(';').find((statement) => statement.includes('delete from public.uis_spans')) ?? ''
    const group = cleanup.match(/select .*? (?:offset|limit) 60\b/)?.[0] ?? ''
    expect(group).toMatch(/select (?:\w+\.)?span_from, (?:\w+\.)?span_to .*?from public\.uis_spans /)
    expect(group).toMatch(/group by (?:\w+\.)?span_from, (?:\w+\.)?span_to order by max\((?:\w+\.)?updated_at\) desc/)
    // 기간을 고르는 쪽과 줄을 지우는 쪽 각각에 병원 조건이 있어야 한다.
    const deletion = cleanup.replace(group, '')
    for (const clause of [group, deletion]) expect(clause).toMatch(/\bhospital_id = new\.hospital_id\b/)
    expect(group).not.toMatch(/\bpart\b/)
    const pair = deletion.match(/\((?:\w+\.)?span_from, (?:\w+\.)?span_to\) (not )?in *\(/)
    if (pair) {
      expect(pair[1]).toBe(group.includes('limit 60') ? 'not ' : undefined)
    } else {
      expect(group).toContain('offset 60')
      expect(deletion).toMatch(/span_from = \w+\.span_from and \w+\.span_to = \w+\.span_to/)
    }
  })
})

const MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
const FILES = POLICIES.filter((line) => line.includes(' on storage.objects '))
const books = FILES.filter((line) => line.includes("'uis-books'") && !line.includes('deleted_hospital_file('))

// 폴더 소유 검사만으로는 다른 확장자나 중첩 경로를 막지 못한다. 정책의 이름 정규식도 양 끝까지 견준다.
function checkPath(clause: string, by: 'admin' | 'my_hospital_id' | 'uis_book_hospital') {
  expect(clause).toContain("bucket_id = 'uis-books'")
  expect(clause).not.toMatch(/\bor\b/)
  const folder = '(storage.foldername(name))[1]'
  if (by === 'admin') {
    expect(clause).toMatch(/public\.admin_view_open\(\(storage\.foldername\(name\)\)\[1\]\)|\(storage\.foldername\(name\)\)\[1\] = \(select public\.admin_view_hospital_id\(\)\)::text/)
  } else {
    expect(clause).toContain(`${folder} = (select public.${by}())::text`)
    expect(clause).not.toMatch(/admin_view_open|= \(select public\.admin_view_hospital_id/)
  }
  const pattern = clause.match(/\bname ~ '(\^[^']+\$)'/)?.[1]
  expect(pattern, clause).toBeTruthy()
  const path = new RegExp(pattern!)
  const id = '10000000-0000-4000-8000-0000000000b1'
  for (const month of ['01', '09', '10', '12']) expect(`${id}/2026-${month}.xlsx`).toMatch(path)
  for (const bad of ['sub/2026-01.xlsx', '26-01.xlsx', '2026-1.xlsx', '2026-00.xlsx', '2026-13.xlsx', '2026-01Xxlsx', '2026-01.xlsx.bak']) {
    expect(`${id}/${bad}`).not.toMatch(path)
  }
}

describe('AC-18111.3 비공개 합계 엑셀 바구니', () => {
  it('AC-18111.3 uis-books를 다시 만들어도 비공개 · 5MiB · xlsx 한 종류다', () => {
    const bucket = TOP.match(/insert into storage\.buckets [^;]+;/)?.[0] ?? ''
    expect(bucket).toContain(`(id, name, public, file_size_limit, allowed_mime_types) values ('uis-books', 'uis-books', false, 5242880, array['${MIME}'])`)
    expect(bucket).toContain('on conflict (id) do update set')
    const update = bucket.split('do update set ')[1]
    expect(update).toMatch(/public = (?:false|excluded\.public)\b/)
    expect(update).toMatch(/file_size_limit = (?:5242880|excluded\.file_size_limit)\b/)
    expect(update.replace('excluded.allowed_mime_types', `array['${MIME}']`)).toContain(`allowed_mime_types = array['${MIME}']`)
  })

  it('AC-18111.3 원장 폴더는 읽기 · 넣기 · 덮어쓰기, 보는 의원 폴더는 관리자 읽기만 된다', () => {
    expect(books).toHaveLength(4)
    const read = books.filter((line) => line.includes('for select to authenticated using '))
    expect(read).toHaveLength(2)
    for (const line of read) checkPath(line, line.includes('public.my_hospital_id()') ? 'my_hospital_id' : 'admin')
    expect(read.filter((line) => line.includes('public.my_hospital_id()'))).toHaveLength(1)
    const insert = books.find((line) => line.includes('for insert to authenticated with check '))
    checkPath(insert ?? '', 'uis_book_hospital')
    const update = books.find((line) => line.includes('for update to authenticated using ')) ?? ''
    const [oldPath, newPath] = update.split(' with check ')
    checkPath(oldPath, 'uis_book_hospital')
    checkPath(newPath, 'uis_book_hospital')
  })

  it('AC-18110.1 · AC-18111.3 넣고 덮어쓰기는 내 병원이 의사랑이고 다른 의원을 보는 중이 아닐 때만이다', () => {
    const { args, header, body } = functionOf('uis_book_hospital')
    expect(args).toBe('')
    expect(header).toContain('returns uuid')
    expect(header).toContain('stable security definer')
    expect(body).toMatch(/where h\.id = public\.my_hospital_id\(\) and public\.uis_clinic\(h\.id\) and public\.admin_view_hospital_id\(\) is null$/)
  })

  it.each(['select', 'delete'])('AC-18111.3 삭제한 의원 파일 정책(%s)은 기존 다섯 바구니와 uis-books만 주 관리자에게 연다', (op) => {
    const policy = FILES.find((line) => line.includes('"삭제한 의원 파일') && line.includes(`for ${op} to authenticated`)) ?? ''
    expect(policy).toMatch(/using \( *bucket_id in \([^)]+\) and public\.deleted_hospital_file\(name\) *\);/)
    const names = policy.match(/bucket_id in \(([^)]+)\)/)?.[1].replaceAll("'", '').split(', ')
    expect(names?.sort()).toEqual(['clinic-logos', 'form-backgrounds', 'inventory-photos', 'location-photos', 'staff-files', 'uis-books'])
    expect(FILES).toHaveLength(6)
  })
})

describe('AC-18110.3 · AC-18111.3 다시 실행', () => {
  it('AC-18110.3 · AC-18111.3 정책 · 트리거는 먼저 있으면 지우고, 표 · 칸 · 저장한 자료를 비우지 않는다', () => {
    expect(TEXT).not.toBe('')
    expect(FLAT).not.toMatch(/\b(truncate|drop table|drop column|drop schema|execute format)\b/i)
    expect(TOP).not.toMatch(/\bcreate (?:table (?!if not exists)|function |(?:unique )?index (?!if not exists))|\bdrop (?!policy if exists|trigger if exists|constraint if exists)/)
    for (const [, kind, name, table] of TOP.matchAll(/create (policy|trigger) ("[^"]+"|\w+) [^;]*?\bon ([\w.]+)/g)) {
      inOrder(`drop ${kind} if exists ${name} on ${table};`, `create ${kind} ${name} `)
    }
  })
})
