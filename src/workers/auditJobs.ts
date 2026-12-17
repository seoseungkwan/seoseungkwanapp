import { drugWorkbook, riskWorkbook } from '@/lib/precheck/audit/excel'
import { addPurchase, readPurchase, type PurchaseFile } from '@/lib/precheck/audit/purchase'
import { scanMonth, type MonthScan } from '@/lib/precheck/audit/scan'
import { auditView } from '@/lib/precheck/audit/view'
import { PrecheckError } from '@/lib/precheck/shape'
import type { AuditAnswers, AuditReply, AuditRequest, PurchaseResult } from '@/types/audit'
import type { ErrorCode } from '@/types/errors'
import { loadTables } from './precheck/tables'

// 실사 대비 Worker가 하는 일(specs/audit-ready) [환자 자료 구역]. 걸린 줄과 약 수량만 이 메모리에 쌓고 달 자료는 버린다.
// 예외 글에는 자료 조각이 섞일 수 있어 번호만 돌려준다

class Refused extends Error {
  constructor(readonly code: ErrorCode) {
    super(code)
  }
}

/** take = 통로로 온 답 여럿을 차례대로(samPort). 못 받으면 null */
export function createAuditJobs(
  load: typeof loadTables = loadTables,
  take: (streams: string[]) => Promise<unknown[] | null> = async () => null,
): (request: AuditRequest) => Promise<AuditReply> {
  const scans = new Map<string, MonthScan | 'empty' | 'failed'>()
  let files: PurchaseFile[] = []
  let names: Record<string, string> = {}

  const tables = async () => {
    const loaded = await load()
    if (!loaded.ok) throw new Refused('E-AUDIT-FAILED')
    return loaded.value
  }

  async function purchase({ name, bytes, pick }: Extract<AuditRequest, { kind: 'purchase' }>): Promise<PurchaseResult> {
    const read = readPurchase(new Uint8Array(bytes), pick, await tables())
    if (!read) throw new Refused('E-AUDIT-FILE')
    if (read.state === 'pick') return read
    const { from, to, whole, lines, count, unread } = read
    const next = addPurchase(files, { name, from, to, whole, lines })
    if ('clash' in next) return { state: 'clash', from: next.clash.from, to: next.clash.to }
    files = next.files
    return { state: 'ok', lines: count, unread, from, to, overlap: next.overlap }
  }

  async function run(request: AuditRequest): Promise<AuditAnswers[keyof AuditAnswers]> {
    if (request.kind === 'month') {
      const raw = (await take([request.stream]))?.[0]
      if (raw === undefined) throw new Refused('E-AUDIT-FAILED')
      const { rxNames, ...scan } = scanMonth(raw, request.visible, await tables(), request.options)
      names = rxNames
      scans.set(request.month, scan)
      return { visits: scan.visits }
    }
    if (request.kind === 'gone') {
      const scan = scans.get(request.month)
      const standing = new Set(typeof scan === 'object' ? scan.hits.map(({ row }) => row.key) : [])
      return request.keys.filter((key) => !standing.has(key))
    }
    if (request.kind === 'view') return auditView(scans, request.months, files, await tables(), request.own)
    if (request.kind === 'names') return names
    if (request.kind === 'purchase') return purchase(request)
    if (request.kind === 'excel') {
      if (request.what === 'drug') return drugWorkbook(auditView(scans, request.months, files, await tables()), request.months, request.inputs)
      return riskWorkbook(scans, request.months, request.marks, request.what === 'wrong' ? 'wrong' : undefined, request.own)
    }
    if (request.kind === 'mark') scans.set(request.month, request.state)
    if (request.kind === 'clear') {
      scans.clear()
      names = {}
    }
    if (request.kind === 'clear' || request.kind === 'purchaseClear') files = []
    return null
  }

  return async (request) => {
    try {
      return { id: request.id, ok: true, value: await run(request) }
    } catch (error) {
      return { id: request.id, ok: false, code: error instanceof Refused || error instanceof PrecheckError ? error.code : 'E-AUDIT-FAILED' }
    }
  }
}
