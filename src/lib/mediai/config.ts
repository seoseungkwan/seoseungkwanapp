/** 이 컴퓨터의 실행 설정만 다룬다. 질문 · 답 · 메뉴얼과 별개이며 저장이나 통신을 하지 않는다. */
export type RuntimeConfig = Readonly<{ model: string; profile: 'standard' | 'quality' }>

export const DEFAULT_RUNTIME: RuntimeConfig = Object.freeze({ model: 'qwen3.5:4b', profile: 'standard' })

export function validRuntime(input: unknown): RuntimeConfig | null {
  if (typeof input !== 'object' || input === null || Array.isArray(input)) return null
  const fields = Object.keys(input)
  if (fields.length !== 2 || !fields.includes('model') || !fields.includes('profile')) return null
  const { model, profile } = input as Record<string, unknown>
  if (typeof model !== 'string' || model.length > 120 || !/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/.test(model)) return null
  if (model.includes('..') || model.includes('//') || /(?:^|[-:])cloud(?:$|[-:])/i.test(model)) return null
  if (profile !== 'standard' && profile !== 'quality') return null
  return { model, profile }
}

/** 켜기 파일이 만든 # 뒤 설정만 읽는다. 이 부분은 HTTP 요청에 실리지 않고 새로 고쳐도 유지된다. */
export function configOf(hash: string): RuntimeConfig | null {
  if (hash === '' || hash === '#') return { ...DEFAULT_RUNTIME }
  if (!hash.startsWith('#') || hash.length > 512) return null
  const params = new URLSearchParams(hash.slice(1))
  const entries = [...params.entries()]
  if (entries.length !== 2 || params.getAll('model').length !== 1 || params.getAll('profile').length !== 1) return null
  return validRuntime({ model: params.get('model'), profile: params.get('profile') })
}
