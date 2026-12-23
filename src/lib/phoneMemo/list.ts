/**
 * 폰 목록 만들기(specs/phone-memo design.md 4-2, AC-19107.6). PC Worker가 그날 넣을 줄로 부른다.
 * 실명 · 차트번호 · 내원 열쇠는 싣지 않는다: 이름은 가리고, 사람은 내원 열쇠 해시(id)로만 가리킨다.
 */
import type { ChartLine, VisitExtra } from '@/types/precheck'
import type { PhoneItem } from '@/types/phoneMemo'
import { contentHash, itemId, type HashNote } from './crypto'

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

export async function phoneItem(row: PhoneSource): Promise<PhoneItem> {
  const memo = row.send.only ? '' : row.send.memo
  return {
    id: await itemId(row.visitKey),
    c: await contentHash({ ...row.send, memo }),
    name: maskName(row.name),
    date: row.date,
    rx: [...new Set(row.rxNames)].join(' · '),
    memo,
    only: row.send.only,
    on: row.warns.length === 0,
    warns: [...row.warns],
    ...(row.extra ? { extra: row.extra } : {}),
    today: row.today,
    manual: row.manual,
    chart: row.chart.map((line) => ({ kind: line.kind, text: line.text })),
  }
}

export const phoneItems = (rows: readonly PhoneSource[]) => Promise.all(rows.map(phoneItem))
