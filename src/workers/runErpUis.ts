import type { ErpUisFile } from '@/types/erp'
import { runUisarang } from './runUisarang'

// ERP 마감 탭(의사랑)이 부르는 유일한 입구(specs/erp-tab design.md 4절). 읽는 일은 Web Worker(erpUis.worker.ts)에서 한다.
// 바이트 꺼내기 · 파일 이름을 넘기지 않기 · 100개 · 50MB · 30초 + 파일마다 3초 · 실패 번호(UisRunError)는 대시보드 올리기(runUisarang)와 한 길이다.
// 결과[i]는 넣은 files[i]와 짝이다(이름은 화면이 차례로 붙여 보여 준다)

const createErpUisWorker = () => new Worker(new URL('./erpUis.worker.ts', import.meta.url), { type: 'module' })

/** opts는 runUisarang과 같다(createWorker는 시험용). reject 값은 UisRunError: E-UIS-TOO-MANY · E-ANALYZE-TIMEOUT · E-ANALYZE-FAILED */
export async function runErpUis(files: File[], opts: Parameters<typeof runUisarang>[1] = {}): Promise<ErpUisFile[]> {
  // runUisarang은 답의 수만 보고 속을 그대로 넘긴다. 여기 Worker(erpUis.worker)의 답은 ErpUisFile[]이다
  const results: unknown = await runUisarang(files, { ...opts, createWorker: opts.createWorker ?? createErpUisWorker })
  return results as ErpUisFile[]
}
