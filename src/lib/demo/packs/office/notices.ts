import { addDays, addMonths, monthOf, weekStartOf } from '@/lib/analytics/dates'
import type { NoticeSource } from '@/types/notices'
import { DemoError } from '../../store'
import type { DemoDb, DemoPack, DemoWorld, Row } from '../../types'
import { at, idOf } from './common'
import { NOTE, NOTICES, WEEKS, type NoticeText } from './noticeTexts'

// 고시 · 공지: 지어낸 글(noticeTexts.ts)과 읽음 · 별표 · 메모 · 낱말, 목록 · 찾기 함수.
// 점검 규칙 판정(rule_changes)은 '그대로'와 '직접 확인'만 있다 — 저절로 바뀐 판(change)은 두지 않아 청구 점검 결과가 달라지지 않는다

const FIRST_PAGE: Record<NoticeSource, string> = { hira_notice: 'https://www.hira.or.kr/', hira_crtr: 'https://www.hira.or.kr/', mohw_rss: 'https://www.mohw.go.kr/' }
const KEYWORDS = ['관절강내주사', '신경차단'] as const
const KEYWORDS_MAX = 30
export const ASKS_MAX = 20

const noticeId = (one: NoticeText) => idOf(`notice:${one.key}`)
const dayOf = (w: DemoWorld, one: NoticeText) => addDays(weekStartOf(w.today), -7 * one.week + one.weekday - 1)
const longDay = (day: string) => `${Number(day.slice(0, 4))}년 ${Number(day.slice(5, 7))}월 ${Number(day.slice(8, 10))}일`
/** 글 안의 {일+N} · {달+N}을 올라온 날 기준의 날짜로 */
const dated = (text: string, posted: string) =>
  text.replace(/\{(일|달)\+(\d+)\}/g, (_all, unit: string, n: string) => longDay(unit === '일' ? addDays(posted, Number(n)) : `${addMonths(monthOf(posted), Number(n))}-01`))
const norm = (text: unknown) => String(text ?? '').normalize('NFKC').toLowerCase().replace(/\s+/g, '')
const isRow = (value: unknown): value is Row => typeof value === 'object' && value !== null && !Array.isArray(value)

const textOf = (row: Row): string => {
  const summary = isRow(row.summary) ? row.summary : {}
  return [row.title, row.body, row.attach_text, summary.what, summary.when, summary.who, summary.forUs].join(' ')
}

/** 글마다 맞은 낱말(내 병원 낱말 목록의 차례) */
function wordHits(db: DemoDb): (row: Row) => string[] {
  const words = db.rows('notice_keywords').map((row) => String(row.word))
  return (row) => {
    const text = norm(textOf(row))
    return words.filter((word) => text.includes(norm(word)))
  }
}
const marksOf = (db: DemoDb) => new Map(db.rows('notice_marks').map((row) => [row.notice_id, row]))
const newest = (rows: readonly Row[]) => [...rows].sort((a, b) => (`${b.posted_on} ${b.created_at}` < `${a.posted_on} ${a.created_at}` ? -1 : 1))
const isUnread = (w: DemoWorld, row: Row, mark: Row | undefined) => String(row.posted_on) > addDays(w.today, -14) && mark?.read_at == null

function list(args: Row, db: DemoDb, w: DemoWorld) {
  const marks = marksOf(db)
  const hits = wordHits(db)
  const posts = db.rows('notice_posts')
  const sources = Array.isArray(args.p_sources) ? new Set(args.p_sources) : null
  const ids = Array.isArray(args.p_ids) ? new Set(args.p_ids) : null
  const picked = newest(db.rows('notices'))
    .map((row) => ({ row, mark: marks.get(row.id), words: hits(row), own: posts.filter((post) => post.notice_id === row.id) }))
    .filter(
      ({ row, mark, words, own }) =>
        (args.p_related !== true || row.related !== false || row.state !== 'done' || words.length > 0) &&
        (!sources || own.some((post) => sources.has(post.source))) &&
        (args.p_starred !== true || mark?.starred === true) &&
        (!ids || ids.has(row.id)) &&
        (args.p_unread_only !== true || isUnread(w, row, mark)),
    )
  const limit = Math.min(50, Math.max(1, Number(args.p_limit ?? 50)))
  const offset = Math.max(0, Number(args.p_offset ?? 0))
  return {
    total: picked.length,
    unread: picked.filter(({ row, mark }) => isUnread(w, row, mark)).length,
    rows: picked.slice(offset, offset + limit).map(({ row, mark, words, own }) => ({
      id: row.id,
      title: row.title,
      kind: row.kind,
      postedOn: row.posted_on,
      noticeNo: row.notice_no,
      related: row.related,
      summary: row.summary,
      readMode: row.read_mode,
      state: row.state,
      ruleHits: row.rule_hits,
      posts: own.map((post) => ({ source: post.source, title: post.title, url: post.url, postedOn: post.posted_on, attachments: post.attachments })),
      mark: { readAt: mark?.read_at ?? null, starred: mark?.starred ?? false, memo: mark?.memo ?? '', memoAt: mark?.memo_at ?? null, rulesCheckedAt: mark?.rules_checked_at ?? null },
      keywords: words,
      unread: isUnread(w, row, mark),
    })),
  }
}

const alertOf = (db: DemoDb, verdict: 'human' | 'change', open: (change: Row, notice: Row) => boolean, count: string) =>
  newest(db.rows('notices')).flatMap((notice) => {
    const n = db.rows('rule_changes').filter((change) => change.notice_id === notice.id && change.verdict === verdict && change.state === 'live' && open(change, notice)).length
    return n > 0 ? [{ id: notice.id, notice_no: notice.notice_no, title: notice.title, [count]: n }] : []
  })

/** 오늘 남은 묻기 수(한국 날짜가 바뀌면 다시 스무 번) */
export const asksLeft = (db: DemoDb, w: DemoWorld): number => {
  const used = db.get('notice_asks') as { day: string; n: number } | undefined
  return Math.max(0, ASKS_MAX - (used?.day === w.today ? used.n : 0))
}
export const countAsk = (db: DemoDb, w: DemoWorld) => db.set('notice_asks', { day: w.today, n: ASKS_MAX - asksLeft(db, w) + 1 })

export const noticesPack: DemoPack = {
  tables: (w) => ({
    notices: NOTICES.map((one) => ({
      id: noticeId(one),
      group_key: one.no ? `no:2026-${one.no}` : `demo:${one.key}`,
      title: one.title,
      kind: one.kind,
      posted_on: dayOf(w, one),
      notice_no: one.no ? `${dayOf(w, one).slice(0, 4)}-${one.no}` : null,
      body: dated([NOTE, ...one.body].join('\n\n'), dayOf(w, one)),
      attach_text: '',
      read_mode: one.files ? 'full' : 'body',
      related: one.related,
      summary: { related: one.related, what: one.what, when: dated(one.when, dayOf(w, one)), who: one.who, forUs: one.forUs, amends: [] },
      rule_hits: (one.rules ?? []).map(({ id, title }) => ({ id, title })),
      rule_count: one.rules?.length ?? 0,
      state: 'done',
      tries: 1,
      created_at: at(dayOf(w, one), '18:30'),
    })),
    notice_posts: NOTICES.flatMap((one) =>
      one.sources.map((source, i) => ({
        id: idOf(`post:${one.key}:${source}`),
        notice_id: noticeId(one),
        source,
        source_key: `demo-${one.key}`,
        title: one.title,
        url: FIRST_PAGE[source],
        posted_on: dayOf(w, one),
        attachments: i === 0 ? (one.files ?? []).map((name) => ({ name, url: FIRST_PAGE[source] })) : [],
        created_at: at(dayOf(w, one), '18:30'),
      })),
    ),
    notice_sources: (['hira_notice', 'hira_crtr', 'mohw_rss'] as const).map((source) => ({
      source,
      state: 'ok',
      error_code: null,
      checked_at: at(addDays(w.today, -1), '21:00'),
      last_ok_at: at(addDays(w.today, -1), '21:00'),
      stopped_since: null,
      cursor: {},
      backfill_done: true,
    })),
    notice_weeks: WEEKS.map(({ week, top3 }) => {
      const start = addDays(weekStartOf(w.today), -7 * week)
      return { week_start: start, top3: top3.map((one) => ({ ...one })), created_at: at(addDays(start, 6), '20:00') }
    }),
    notice_marks: NOTICES.filter((one) => one.mark).map((one) => {
      const { read, starred = false, memo = '', checked } = one.mark!
      const when = at(addDays(dayOf(w, one), 1), '08:50')
      return { notice_id: noticeId(one), read_at: read ? when : null, starred, memo, memo_at: memo ? when : null, rules_checked_at: checked ? when : null }
    }),
    notice_keywords: KEYWORDS.map((word, i) => ({ word, word_norm: norm(word), created_at: at(addDays(w.today, -40), `10:0${i}`) })),
    rule_changes: NOTICES.flatMap((one) =>
      (one.rules ?? []).map((rule) => ({
        id: idOf(`rule-change:${one.key}:${rule.id}`),
        notice_id: noticeId(one),
        rule_id: rule.id,
        base_version: '1',
        verdict: rule.verdict,
        by_ai: true,
        check_code: null,
        why: rule.why,
        before_text: '',
        after_text: '',
        effective_from: null,
        rule: null,
        state: 'live',
        created_at: at(dayOf(w, one), '18:40'),
      })),
    ),
  }),
  rules: {
    notice_posts: { unique: [['source', 'source_key', 'notice_id']] },
    notice_sources: { key: ['source'] },
    notice_weeks: { key: ['week_start'] },
    notice_marks: { key: ['hospital_id', 'notice_id'], defaults: () => ({ read_at: null, starred: false, memo: '', memo_at: null, rules_checked_at: null }) },
    notice_keywords: {
      key: ['hospital_id', 'word_norm'],
      before: (row, _old, db) => {
        if (db.rows('notice_keywords').length >= KEYWORDS_MAX) throw new DemoError('23514', 'notice keywords limit 30')
        return { ...row, word_norm: norm(row.word) }
      },
    },
    rule_change_marks: { key: ['hospital_id', 'change_id'], defaults: () => ({ seen_at: null, reverted: false, reverted_at: null }) },
  },
  rpc: {
    notice_list: list,
    notice_search(args, db) {
      const words = String(args.p_q ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean).slice(0, 5)
      if (words.length === 0) return []
      return newest(db.rows('notices')).filter((row) => words.every((word) => textOf(row).toLowerCase().includes(word))).map((row) => row.id)
    },
    notice_unread_count: (_args, db, w) => list({ p_related: true }, db, w).unread,
    notice_rule_alerts(_args, db) {
      const marks = marksOf(db)
      return alertOf(db, 'human', (_change, notice) => marks.get(notice.id)?.rules_checked_at == null, 'rule_count')
    },
    notice_ask_left: (_args, db, w) => asksLeft(db, w),
    rule_change_alerts(_args, db) {
      const marks = new Map(db.rows('rule_change_marks').map((row) => [row.change_id, row]))
      return alertOf(db, 'change', (change) => marks.get(change.id)?.seen_at == null && marks.get(change.id)?.reverted !== true, 'change_count')
    },
    see_rule_changes: () => 0,
  },
}
