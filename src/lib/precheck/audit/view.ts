import { addMonths, monthOf } from '@/lib/analytics/dates'
import { addQty } from '@/lib/audit/drugSheet'
import type { AuditDrug, AuditGroup, AuditView } from '@/types/audit'
import type { Tables } from '@/types/precheck'
import { GRADES } from '../tables'
import { squash } from './drugs'
import { SELF_RULES } from './items'
import type { PurchaseFile } from './purchase'
import type { MonthScan } from './scan'

// 살펴본 달들 → 화면으로 보내는 모양(AuditView) [환자 자료 구역]. 볼 때마다 새로 모아, 살펴보기와 엑셀 올리기의 차례가 달라도 된다

export type Scans = ReadonlyMap<string, MonthScan | 'empty' | 'failed'>

const ROWS = 300
const KINDS: readonly AuditGroup['kind'][] = ['self', 'rule', 'case']

/** 자료를 읽은 달(진료가 없던 달 포함), 최근부터 */
const readMonths = (scans: Scans, months: readonly string[]) => months.filter((month) => scans.has(month) && scans.get(month) !== 'failed').sort().reverse()
const zeros = (months: readonly string[]) => Object.fromEntries(months.map((month) => [month, 0]))
const byCount = (a: AuditGroup, b: AuditGroup) => KINDS.indexOf(a.kind) - KINDS.indexOf(b.kind) || b.total - a.total

/** 걸린 줄을 규칙마다 모두 모은다(엑셀도 씀). 줄은 최근 날부터고, 제목 · 고치는 법은 마지막으로 걸린 날의 판을 따른다 */
export function hitGroups(scans: Scans, months: readonly string[]): AuditGroup[] {
  const read = readMonths(scans, months)
  const groups = new Map<string, AuditGroup>()
  for (const month of read) {
    const scan = scans.get(month)
    if (typeof scan !== 'object') continue
    for (const { row, ...hit } of scan.hits) {
      const group = groups.get(hit.ruleId) ?? { ...hit, total: 0, months: zeros(read), last: month, rows: [] }
      groups.set(hit.ruleId, group)
      group.total++
      group.months[month]++
      group.rows.push(row)
      if (hit.kind === 'rule') group.kind = 'rule'
      if (GRADES.indexOf(hit.grade) < GRADES.indexOf(group.grade)) group.grade = hit.grade
    }
  }
  return [...groups.values()].sort(byCount)
}

/** 청구한 약과 산 약을 잇는다: 코드 → (표에 없는 줄만) 빈칸 지운 이름 → 이름으로 갈래를 알면 따로, 모르면 loose로 센다 */
function drugsOf(scans: Scans, months: readonly string[], files: readonly PurchaseFile[], boughtMonths: readonly string[]): { drugs: AuditDrug[]; loose: number } {
  const drugs = new Map<string, AuditDrug>()
  const shown = new Set<string>()
  // 이름이 같은 약이 둘이면 어느 것인지 몰라 null
  const byName = new Map<string, string | null>()
  const drugAt = (key: string, name: string, cls: AuditDrug['cls']) => {
    const drug = drugs.get(key) ?? { key, name, cls, claimed: zeros(months), bought: zeros(boughtMonths), unread: 0 }
    drugs.set(key, drug)
    return drug
  }
  // 고르지 않은 달의 청구도 이름을 잇는 데는 쓴다: 기간을 바꿔도 산 약이 같은 약에 붙는다
  for (const [month, scan] of scans) {
    if (typeof scan !== 'object') continue
    for (const use of scan.uses) {
      const drug = drugAt(use.key, use.names[0], use.cls)
      for (const name of use.names.map(squash)) byName.set(name, byName.has(name) && byName.get(name) !== use.key ? null : use.key)
      if (!months.includes(month)) continue
      shown.add(use.key)
      drug.claimed[month] = addQty(drug.claimed[month], use.qty)
      drug.unread += use.unread
    }
  }
  let loose = 0
  for (const line of files.flatMap((file) => file.lines)) {
    const key = line.known || drugs.has(line.key) ? line.key : (byName.get(squash(line.name)) ?? line.key)
    const cls = drugs.get(key)?.cls ?? line.cls
    if (!cls) {
      loose++
      continue
    }
    const drug = drugAt(key, line.name, cls)
    shown.add(key)
    const month = monthOf(line.day)
    drug.bought[month] = addQty(drug.bought[month], line.qty)
  }
  return { drugs: [...drugs.values()].filter((drug) => shown.has(drug.key)), loose }
}

function monthsOf({ from, to }: PurchaseFile): string[] {
  const months: string[] = []
  for (let month = monthOf(from); month <= monthOf(to); month = addMonths(month, 1)) months.push(month)
  return months
}

export function auditView(scans: Scans, months: readonly string[], files: readonly PurchaseFile[], { rules }: Pick<Tables, 'rules'>): AuditView {
  const seen = months.filter((month) => scans.has(month))
  const groups = hitGroups(scans, months)
  const read = readMonths(scans, months)
  // 자율점검 항목은 0건이어도 보인다
  for (const { id, title, message, basis, grade } of SELF_RULES.map((ruleId) => rules.rules.find((rule) => rule.id === ruleId)!)) {
    if (!groups.some((group) => group.ruleId === id)) groups.push({ ruleId: id, title, message, basis, grade, kind: 'self', total: 0, months: zeros(read), last: '', rows: [] })
  }
  const boughtMonths = [...new Set(files.flatMap(monthsOf))].sort()
  const { drugs, loose } = drugsOf(scans, read, files, boughtMonths)
  return {
    months: seen.map((month) => {
      const scan = scans.get(month)!
      return typeof scan === 'object' ? { month, state: 'done', visits: scan.visits } : { month, state: scan, visits: 0 }
    }),
    ran: [...new Set(seen.flatMap((month) => (scans.get(month) as Partial<MonthScan>).ran ?? []))],
    groups: groups.sort(byCount).map((group) => ({ ...group, rows: group.rows.slice(0, ROWS) })),
    drugs,
    purchase: { files: files.map(({ name, from, to }) => ({ name, from, to })), months: boughtMonths, loose },
  }
}
