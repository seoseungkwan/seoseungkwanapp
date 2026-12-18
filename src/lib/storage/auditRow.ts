import type { SupabaseClient } from '@supabase/supabase-js'

// 실사 대비가 병원마다 한 줄씩 두는 표의 읽기 · 저장(브라우저 → Supabase RLS): audit_prep · audit_own.
// 보내는 것은 clean이 남긴 칸뿐이다. 병원 번호는 거르지도 보내지도 않는다(DB 기본값 · 정책)

const TRIES = 3

type Row = Record<string, unknown> & { updated_at: string }
type Reply = { data: Row | null; error: { code?: string } | null }

export function auditRow<T extends Record<keyof T & string, unknown>>(table: string, clean: (value: unknown) => T, fail: (options?: ErrorOptions) => Error) {
  const columns = [...Object.keys(clean(null)), 'updated_at'].join(', ')
  async function ask(run: () => PromiseLike<unknown>): Promise<Reply> {
    try {
      return (await run()) as Reply
    } catch (cause) {
      throw fail({ cause })
    }
  }
  async function readRow(sb: SupabaseClient): Promise<Row | null> {
    const { data, error } = await ask(() => sb.from(table).select(columns).maybeSingle())
    if (error) throw fail({ cause: error })
    return data
  }
  return {
    async read(sb: SupabaseClient): Promise<T> {
      return clean(await readRow(sb))
    },
    /** 지금 저장된 것에 change를 적용해 저장하고 저장된 것을 돌려준다. 그 사이 다른 컴퓨터가 바꿨으면 다시 읽어 합친다 */
    async save(sb: SupabaseClient, change: (now: T) => T): Promise<T> {
      for (let i = 0; i < TRIES; i++) {
        const row = await readRow(sb)
        const next = clean(change(clean(row)))
        const body: Record<string, unknown> = next
        const { data, error } = await ask(() =>
          row ? sb.from(table).update(body).eq('updated_at', row.updated_at).select(columns).maybeSingle() : sb.from(table).insert(body).select(columns).maybeSingle(),
        )
        if (error && !(row === null && error.code === '23505')) throw fail({ cause: error })
        if (!error && data) return next
      }
      throw fail()
    },
  }
}
