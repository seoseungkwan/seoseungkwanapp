import { resolve } from 'node:path'
import { DEFAULT_RUNTIME, validRuntime, type RuntimeConfig } from '../src/lib/mediai/config'

export type AccuracyArgs = { input: string; output: string | null; find: boolean; runtime: RuntimeConfig }

const USAGE = '사용법: mediai-accuracy.ts A|B|C [--find] [--model 모델] [--profile standard|quality], 또는 질문.json [답.json]과 같은 설정'

/** 위치 인자와 실행 설정을 따로 읽는다. 잘못된 인자는 파일이나 로컬 AI를 열기 전에 거부한다. */
export function parseAccuracyArgs(args: readonly string[]): AccuracyArgs {
  const positional: string[] = []
  const seen = new Set<string>()
  const selected = { ...DEFAULT_RUNTIME }
  let find = false
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!
    if (!arg.startsWith('-')) {
      positional.push(arg)
      continue
    }
    if (!['--find', '--model', '--profile'].includes(arg) || seen.has(arg)) throw new Error(USAGE)
    seen.add(arg)
    if (arg === '--find') find = true
    else {
      const value = args[++i]
      if (value === undefined || value.startsWith('-')) throw new Error(USAGE)
      if (arg === '--model') selected.model = value
      else {
        if (value !== 'standard' && value !== 'quality') throw new Error(USAGE)
        selected.profile = value
      }
    }
  }
  const runtime = validRuntime(selected)
  const input = positional[0]
  if (runtime === null || !input) throw new Error(USAGE)
  const file = input.endsWith('.json')
  if (file ? positional.length > 2 || find : positional.length !== 1 || !/^[ABC]\d{0,2}$/.test(input)) throw new Error(USAGE)
  const output = file ? (positional[1] ?? input.replace(/\.json$/, '-answers.json')) : null
  const samePath = (path: string) => process.platform === 'win32' ? resolve(path).toLowerCase() : resolve(path)
  if (output !== null && samePath(input) === samePath(output)) throw new Error('질문 파일을 덮어쓸 수 없어요. 새 출력 파일 경로를 적어 주세요.')
  return { input, output, find, runtime }
}

/** 예전 결과를 추측해서 이어 쓰지 않는다. 모든 행의 모델과 실행 방식이 같아야 한다. */
export function assertResumeRuntime(rows: unknown, runtime: RuntimeConfig): asserts rows is { runtime: RuntimeConfig }[] {
  if (!Array.isArray(rows) || rows.some((row: unknown) => {
    const saved = typeof row === 'object' && row !== null ? validRuntime((row as Record<string, unknown>).runtime) : null
    return saved === null || saved.model !== runtime.model || saved.profile !== runtime.profile
  })) throw new Error('저장된 결과의 모델·실행 방식이 없거나 이번 설정과 달라 이어 쓸 수 없어요. 새 출력 파일 경로를 적어 주세요.')
}
