import type { ErpUisFile, ErpUisRead } from '@/types/erp'

// 한 번에 넣은 엑셀 가운데 같은 날 같은 종류(specs/erp-tab design.md 4절, AC-11406.5) [환자 자료 구역]

/** 견줄 숫자. 처방은 줄 차례와 이름을 보지 않는다(표를 정렬해 저장했을 수 있다) */
function signOf(read: ErpUisRead): string {
  if (read.kind === 'rx') {
    const rows = read.rows.map(({ code, qty, amount }) => JSON.stringify([code, qty, amount])).sort()
    return JSON.stringify([rows, read.sum])
  }
  return JSON.stringify({ ...read, columns: null })
}

/** 숫자가 모두 같으면 첫 것만 쓰고 나머지는 same, 하나라도 다르면 그 날 그 종류 모두 E-UIS-TWICE. 차례 그대로, 받지 않은 것도 그대로 */
export function settleErpFiles(files: readonly ErpUisFile[]): ErpUisFile[] {
  const groups = new Map<string, { first: number; signs: Set<string> }>()
  files.forEach((file, i) => {
    if (file.status !== 'read') return
    const key = `${file.read.kind}|${file.read.date}`
    const group = groups.get(key) ?? { first: i, signs: new Set<string>() }
    group.signs.add(signOf(file.read))
    groups.set(key, group)
  })
  return files.map((file, i) => {
    if (file.status !== 'read') return file
    const { kind, date } = file.read
    const group = groups.get(`${kind}|${date}`)
    if (group === undefined || (group.first === i && group.signs.size === 1)) return file
    if (group.signs.size > 1) return { status: 'refused', code: 'E-UIS-TWICE', kind, span: { from: date, to: date } }
    return { status: 'same', kind, date }
  })
}
