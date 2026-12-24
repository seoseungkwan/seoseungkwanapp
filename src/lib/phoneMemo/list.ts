/**
 * 폰 목록 만들기(specs/phone-memo design.md 4-2, AC-19107.6). PC Worker가 그날 넣을 줄로 부른다.
 * 차트번호 · 내원 열쇠는 싣지 않는다: 사람은 내원 열쇠 해시(id)로만 가리킨다. 이름은 가리지 않는다(ADR-106 2차).
 */
import type { ChartLine, RxRow, VisitDxLine, VisitExtra } from '@/types/precheck'
import type { PhoneItem } from '@/types/phoneMemo'
import { contentHash, itemId, type HashNote } from './crypto'
import { ITEM_LIMITS } from './messages'

/** 목록 한 사람의 재료: 지금 [비트에 입력]이 보낼 줄(send, 바꾸거나 붙일 비트 글까지) + 보일 것 */
export type PhoneSource = {
  visitKey: string
  name: string
  date: string
  rx: readonly RxRow[]
  dx: readonly VisitDxLine[]
  send: { only: boolean; memo: string; notes: readonly HashNote[]; dx: readonly string[]; replaces?: string; appends?: string }
  warns: readonly string[]
  extra?: VisitExtra
  today: boolean
  manual: boolean
  chart: readonly ChartLine[]
}

const cut = (text: string, max: number) => (text.length > max ? text.slice(0, max) : text)

/** 보이기만 하는 특정내역 · 상병 글(이름 · 비트에 있는 글 · 문구로 만든 글)을 한도 안으로. 고칠 글(text)과 고를 코드는 그대로다 */
function shownExtra(extra: VisitExtra): VisitExtra {
  return {
    medicaid: extra.medicaid,
    notes: extra.notes.map((note) => ({ ...note, name: cut(note.name, ITEM_LIMITS.extraName), ...(note.inBit === undefined ? {} : { inBit: cut(note.inBit, ITEM_LIMITS.text) }), ...(note.made === undefined ? {} : { made: cut(note.made, ITEM_LIMITS.text) }) })),
    picks: extra.picks.map((pick) => ({ ...pick, name: cut(pick.name, ITEM_LIMITS.extraName) })),
  }
}

/**
 * 한 사람. 넣을 내용(c · 메모)은 보낼 줄 그대로이고, 보이기만 하는 칸(이름 · 처방내역 · 상병 · 비트에 있는 메모 · 경고 · 차트 줄 · 특정내역 이름)은 폰 글 모양 한도 안으로 자른다:
 * 한 사람 글이 길다고 그날 목록 전체를 보내지 못하면 안 된다(messages.ts ITEM_LIMITS)
 */
export async function phoneItem(row: PhoneSource): Promise<PhoneItem> {
  const memo = row.send.only ? '' : row.send.memo
  const seen = row.send.replaces ?? row.send.appends
  return {
    id: await itemId(row.visitKey),
    c: await contentHash({ ...row.send, memo }),
    name: cut(row.name.trim(), ITEM_LIMITS.name),
    date: row.date,
    rx: row.rx.slice(0, ITEM_LIMITS.rx).map((line) => ({ ...(line.code ? { code: cut(line.code, ITEM_LIMITS.rxCode) } : {}), ...(line.kind === 'proc' ? { proc: true as const } : {}), name: cut(line.short || line.name, ITEM_LIMITS.rxName), qty: line.qty, benefit: line.benefit })),
    dx: row.dx.slice(0, ITEM_LIMITS.dx).map((line) => ({ c: cut(line.c, ITEM_LIMITS.dxCode), n: cut(line.n, ITEM_LIMITS.dxName), m: line.m })),
    ...(seen === undefined ? {} : { old: { how: row.send.replaces === undefined ? 'append' as const : 'replace' as const, text: cut(seen, ITEM_LIMITS.text) } }),
    memo,
    only: row.send.only,
    on: row.warns.length === 0,
    warns: row.warns.slice(0, ITEM_LIMITS.warns).map((warn) => cut(warn, ITEM_LIMITS.warn)),
    ...(row.extra ? { extra: shownExtra(row.extra) } : {}),
    today: row.today,
    manual: row.manual,
    chart: row.chart.slice(0, ITEM_LIMITS.chart).map((line) => ({ kind: line.kind, text: cut(line.text, ITEM_LIMITS.text) })),
  }
}

export const phoneItems = (rows: readonly PhoneSource[]) => Promise.all(rows.map(phoneItem))
