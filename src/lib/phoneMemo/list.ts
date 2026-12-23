/**
 * 폰 목록 만들기(specs/phone-memo design.md 4-2, AC-19107.6). PC Worker가 그날 넣을 줄로 부른다.
 * 실명 · 차트번호 · 내원 열쇠는 싣지 않는다: 이름은 가리고, 사람은 내원 열쇠 해시(id)로만 가리킨다.
 */
import type { ChartLine, VisitExtra } from '@/types/precheck'
import type { PhoneItem } from '@/types/phoneMemo'
import { contentHash, itemId, type HashNote } from './crypto'
import { ITEM_LIMITS } from './messages'

/** 이름 가운데 가리기 '김○수' · '이○'. 이름이 없으면 '○○'(lib/kakao/view maskName과 같은 꼴) */
export function maskName(name: string): string {
  const chars = [...name.trim()]
  if (chars.length === 0) return '○○'
  if (chars.length === 1) return '○'
  return chars.length === 2 ? `${chars[0]}○` : `${chars[0]}${'○'.repeat(chars.length - 2)}${chars.at(-1)}`
}

/** 목록 한 사람의 재료: 지금 [비트에 입력]이 보낼 줄(send, replaces · appends 없이) + 보일 것 */
export type PhoneSource = {
  visitKey: string
  name: string
  date: string
  rxNames: readonly string[]
  send: { only: boolean; memo: string; notes: readonly HashNote[]; dx: readonly string[] }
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
 * 한 사람. 넣을 내용(c · 메모)은 보낼 줄 그대로이고, 보이기만 하는 칸(가린 이름 · 처방 이름 · 경고 · 차트 줄 · 특정내역 이름)은 폰 글 모양 한도 안으로 자른다:
 * 한 사람 글이 길다고 그날 목록 전체를 보내지 못하면 안 된다(messages.ts ITEM_LIMITS)
 */
export async function phoneItem(row: PhoneSource): Promise<PhoneItem> {
  const memo = row.send.only ? '' : row.send.memo
  return {
    id: await itemId(row.visitKey),
    c: await contentHash({ ...row.send, memo }),
    name: cut(maskName(row.name), ITEM_LIMITS.name),
    date: row.date,
    rx: cut([...new Set(row.rxNames)].join(' · '), ITEM_LIMITS.rx),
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
