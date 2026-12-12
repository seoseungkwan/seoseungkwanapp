import type { SectionDraft } from '@/types/mediai'
import { FILE_MAX, ReadError, type ReadProblem } from './types'

// 화면이 부르는 메뉴얼 파일 읽기(specs/mediai AC-13002.4, design.md 4절). 읽기와 나누기는 일꾼(worker.ts)이 한다:
// 깨진 hwp · xls는 SheetJS 안에서 끝없이 돌 수 있어, 화면이 멈추지 않게 따로 돌리고 60초가 넘으면 끊는다

export const READ_MS = 60_000

/** 일꾼의 답. ready는 부품을 받아 읽을 차비가 됨, problem null은 부품을 못 받음 */
export type ReadReply = { step: 'ready' } | { step: 'done'; sections: SectionDraft[] } | { step: 'failed'; problem: ReadProblem | null }

/** 파일 하나 읽기. 읽지 못하면 ReadError, 부품을 못 받았으면 그 밖의 오류다. stop을 부르면 끊고 done은 끝나지 않는다 */
export function readManual(file: File): { done: Promise<SectionDraft[]>; stop(): void } {
  let stop = () => {}
  const done = new Promise<SectionDraft[]>((resolve, reject) => {
    if (file.size > FILE_MAX) throw new ReadError('big')
    const worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' })
    let ready = false
    let over = false
    const end = (then: () => void) => {
      if (over) return
      over = true
      clearTimeout(timer)
      worker.terminate()
      then()
    }
    const fail = (problem: ReadProblem | null) => end(() => reject(problem ? new ReadError(problem) : new Error('읽는 부품을 받지 못함')))
    // 읽을 차비가 되기 전에 멈춘 것은 파일 탓이 아니다
    const broken = () => fail(ready ? 'kind' : null)
    const timer = setTimeout(broken, READ_MS)
    const crash = (event: Event) => {
      event.preventDefault()
      broken()
    }
    worker.addEventListener('error', crash)
    worker.addEventListener('messageerror', crash)
    worker.addEventListener('message', ({ data }: MessageEvent<ReadReply>) => {
      if (data.step === 'ready') ready = true
      else if (data.step === 'done') end(() => resolve(data.sections))
      else if (data.step === 'failed') fail(data.problem)
      // 그 밖의 글은 PDF 부품(pdf.js)이 Worker 안에서 스스로 보내는 인사말이다
    })
    stop = () => end(() => {})
    worker.postMessage(file)
  })
  return { done, stop: () => stop() }
}
