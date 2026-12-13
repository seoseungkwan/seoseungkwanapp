import { withRuleUpdates } from '@/lib/precheck/ruleUpdates'
import { checkSam } from '@/lib/precheck/sam/check'
import { samWorkbook } from '@/lib/precheck/sam/excel'
import { findNeeds } from '@/lib/precheck/sam/needs'
import { readNotice } from '@/lib/precheck/sam/notice'
import { parseSam } from '@/lib/precheck/sam/parse'
import { samNames } from '@/lib/precheck/sam/rules'
import type { ErrorCode } from '@/types/errors'
import type { SamAnswers, SamChecked, SamFile, SamOptions, SamReply, SamRequest, SamResult } from '@/types/sam'
import { loadTables } from './precheck/tables'

// SAM점검 Worker가 하는 일(specs/sam-check) [환자 자료 구역]. 읽은 명세서는 이 메모리에만 있다: 비우기나 화면을 떠나면 사라진다.
// 예외 글에는 파일 조각이 섞일 수 있어 번호만 돌려준다

class Refused extends Error {
  constructor(readonly code: ErrorCode) {
    super(code)
  }
}

export function createSamJobs(load: typeof loadTables = loadTables): (request: SamRequest) => Promise<SamReply> {
  let files: SamFile[] = []
  let result: SamResult | null = null
  let notice: Uint8Array | null = null

  const tables = async () => {
    const loaded = await load()
    if (!loaded.ok) throw new Refused('E-RULES-LOAD-FAILED')
    return loaded.value
  }
  const check = async (list: SamFile[], { settings, updates, sam }: SamOptions, bad: number[]): Promise<SamChecked> => {
    const next = checkSam(list, withRuleUpdates(await tables(), updates).tables, settings, sam)
    files = list
    result = next
    return { result: next, bad }
  }

  async function run(request: SamRequest): Promise<SamAnswers[keyof SamAnswers]> {
    if (request.kind === 'check') {
      const read = request.files.map((bytes) => parseSam(new Uint8Array(bytes)))
      const good = read.filter((file) => file !== null)
      if (!good.length) throw new Refused('E-SAM-NOT-CLAIM')
      return check(good, request.options, read.flatMap((file, index) => (file ? [] : [index])))
    }
    if (request.kind === 'recheck') {
      if (!files.length) throw new Refused('E-SAM-FAILED')
      return check(files, request.options, [])
    }
    if (request.kind === 'needs') return findNeeds(await tables(), request.query)
    if (request.kind === 'notice') {
      if (request.file) notice = new Uint8Array(request.file)
      const read = notice && readNotice(notice, request.pick, files.flatMap((file) => file.claims), samNames(await tables()))
      if (!read) throw new Refused('E-SAM-NOTICE')
      return read
    }
    if (request.kind === 'excel') {
      if (!result) throw new Refused('E-SAM-FAILED')
      return samWorkbook(result)
    }
    files = []
    result = null
    notice = null
    return null
  }

  return async (request) => {
    try {
      return { id: request.id, ok: true, value: await run(request) }
    } catch (error) {
      return { id: request.id, ok: false, code: error instanceof Refused ? error.code : 'E-SAM-FAILED' }
    }
  }
}
