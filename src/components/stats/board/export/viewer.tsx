import { createRoot } from 'react-dom/client'
import { cleanPicks } from '../groupPick'
import { unpackPayload, type ExportPayload } from './html'
import { ReportView } from './ReportView'

// 받은 파일 안 보기 꾸러미의 시작점(spec stats-board AC-10022.1 · AC-10022.3, design.md §9 보기 꾸러미).
// scripts/build-board-viewer.mjs가 이 파일을 IIFE 하나로 묶고(public/board-viewer.js), 꾸러미는 mountViewer(document)를 부른다.
// 파일 안 <script type="application/json" id="board-data">를 읽어 #board-root에 ReportView를 그린다. 네트워크 · 저장소를 쓰지 않는다.
// 자료가 깨졌으면 던지지 않고 한 줄 안내를 보인다. 원장님 체크 칸 뺀 목록(skip, AC-10044.7)은 글자 배열로 거른다 — 칸이 없는 옛 파일 ·
// 배열이 아니면 빈 목록, 배열 안 글자 아닌 칸은 버린다. 원장님 탭 묶음 고르기(picks, AC-10053.15)는 기억 읽기와 같은 규칙(groupPick.ts cleanPicks)으로
// 거른다 — 칸이 없는 옛 파일 · 객체가 아니면 빈 객체. groupPick.ts에서 cleanPicks만 가져와 저장소를 쓰는 함수는 꾸러미에서 버려진다

export const BAD_FILE = '파일 안 자료를 읽지 못했어요 · 웹앱 보고 탭에서 [HTML로 받기]를 다시 눌러 주세요'

const isObject = (value: unknown): value is Record<string, unknown> => value !== null && typeof value === 'object' && !Array.isArray(value)

/** 파일 안 skip 칸 → 이름 글자 배열(아니면 빈 목록) */
function skipOf(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((name): name is string => typeof name === 'string') : []
}

function isPayload(value: unknown): value is Omit<ExportPayload, 'skip' | 'picks'> & { skip?: unknown; picks?: unknown } {
  if (!isObject(value) || value.v !== 1 || !isObject(value.template) || !Array.isArray(value.periods) || value.periods.length === 0) return false
  if (typeof value.template.name !== 'string' || !Array.isArray(value.template.items) || typeof value.start !== 'string') return false
  if (!isObject(value.codeNames) || !(value.keep === null || Array.isArray(value.keep))) return false
  return value.periods.every(
    (one) => isObject(one) && isObject(one.period) && typeof one.period.key === 'string' && isObject(one.clinic) && Array.isArray(one.clinic.doctors) && Array.isArray(one.clinic.groups) && isObject(one.slices),
  )
}

/** 파일 안 자료(모양이 틀리면 null) */
export function readPayload(doc: Document): ExportPayload | null {
  const text = doc.getElementById('board-data')?.textContent ?? ''
  if (text.trim() === '') return null
  try {
    const value: unknown = JSON.parse(text)
    return isPayload(value) ? unpackPayload({ ...value, skip: skipOf(value.skip), picks: cleanPicks(value.picks) }) : null
  } catch {
    return null
  }
}

/** #board-root에 받은 화면을 그린다. 돌려주는 함수로 걷는다 */
export function mountViewer(doc: Document): () => void {
  const host = doc.getElementById('board-root')
  if (host === null) return () => undefined
  const payload = readPayload(doc)
  if (payload === null) {
    const note = doc.createElement('p')
    note.className = 'bv-bad-file'
    note.textContent = BAD_FILE
    host.replaceChildren(note)
    return () => host.replaceChildren()
  }
  const root = createRoot(host)
  root.render(<ReportView payload={payload} />)
  return () => root.unmount()
}
