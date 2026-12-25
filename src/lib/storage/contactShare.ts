import type { ShareHead, SharePush } from '@/types/claimShare'
import type { DateRange } from '@/types/dates'
import { putShareItems, putShareWraps, readShareHead, readShareItems, startShare, type ShareClient, type ShareTables } from './claimShare'

// 컴퓨터끼리 연락 표시 맞추기의 서버 읽기 · 쓰기(specs/account-share design.md 6절, ADR-113). 브라우저 → Supabase, 하는 일은 claimShare.ts와 같고 표만 다르다:
// 잠긴 글과 알아볼 수 없는 번호만 지나고, 던지지 않으며, 권한은 RLS가 막는다(그 병원 원장 · 데스크)

const CONTACT: ShareTables = {
  heads: (sb) => sb.from('contact_share_heads'),
  items: (sb) => sb.from('contact_share_items'),
  start: (sb, args) => sb.rpc('contact_share_start', args),
  day: 'marked_on',
}

export const readMarkHead = (sb: ShareClient) => readShareHead(sb, CONTACT)
export const startMarkShare = (sb: ShareClient, head: ShareHead, mark: string) => startShare(sb, head, mark, CONTACT)
export const putMarkWraps = (sb: ShareClient, head: ShareHead) => putShareWraps(sb, head, CONTACT)
export const readMarkItems = (sb: ShareClient, range: DateRange, since: string | null = null, settled = false) => readShareItems(sb, range, since, settled, CONTACT)
export const putMarkRows = (sb: ShareClient, kid: string, rows: readonly SharePush[]) => putShareItems(sb, kid, rows, CONTACT)
