import 'server-only'
import { createClient } from '@supabase/supabase-js'
import { hiddenDemoTabs, toDemoTabRows } from '@/components/shell/demoTabs'
import type { MenuPath } from '@/components/shell/menu'
import { supabaseEnv } from '@/lib/supabase/env'

// 체험 틀(app/(demo)/demo/layout)이 그리기 전에 주 관리자가 꺼 둔 탭을 읽는다 (specs/demo REQ-14009 AC-14009.5 · AC-14009.6, design.md 10절, ADR-086).
// 체험판이 서버에서 읽는 것은 이것 하나다: 공용 표 demo_tabs(경로 · 보임 참거짓 — 병원 · 사람 정보 없음, 누구나 읽기)의 두 칸.
// 쿠키 · 세션을 보지 않는다 → 로그인한 사람의 supabaseServer()가 아니라 공개 열쇠만 든 클라이언트를 따로 만든다(세션을 담지도 찾지도 않는다). 쓰지 않는다.
// 못 읽으면(오류 · 던짐 · 모양 틀림) 모두 보이는 것으로 넘기지 않고 던진다 → 화면은 E-PAGE-FAILED. 원래 오류 글은 cause에만 둔다
export class DemoTabsReadError extends Error {}

const MESSAGE = '체험판에 보이는 탭을 읽지 못했어요'

/** 체험판에서 숨길 탭. 부를 때마다 한 번 읽는다 */
export async function readHiddenDemoTabs(): Promise<MenuPath[]> {
  let result: { data: unknown; error: unknown }
  try {
    const { url, anonKey } = supabaseEnv()
    result = await createClient(url, anonKey, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } })
      .from('demo_tabs')
      .select('path, shown')
  } catch (cause) {
    throw new DemoTabsReadError(MESSAGE, { cause })
  }
  if (result.error) throw new DemoTabsReadError(MESSAGE, { cause: result.error })
  const rows = toDemoTabRows(result.data)
  if (rows === null) throw new DemoTabsReadError(MESSAGE)
  return hiddenDemoTabs(rows)
}
