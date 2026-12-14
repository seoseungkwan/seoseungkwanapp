import { BadQuery, readBlob, readJson, reply, type Ask } from './restQuery'
import type { Keeper } from './store'
import type { DemoFile, Row } from './types'

// 체험 파일 저장소(specs/demo design.md 3절 5번 · 4절). 열쇠는 `<바구니>/<경로>`. 처음 파일은 묶음이 주고, 화면이 올린 파일은 이 창에만 있다.
// 올린 파일은 작은 것만 sessionStorage에 적는다(5MB를 다 쓰면 표를 못 적는다) → 큰 파일은 새로 고치면 사라진다

const KEEP = '#files'
/** 한 파일 · 모두 합쳐 적어 둘 크기(base64 글자 수) */
const KEEP_ONE = 1_400_000
const KEEP_ALL = 2_000_000
const ROOT = '/storage/v1/'
const TOKEN = 'token=demo'

type Saved = Record<string, { name: string; type: string; data: string } | null>

const failed = (code: string, message: string) => reply(400, { statusCode: code, error: message, message })
const notFound = () => failed('404', 'Object not found')

function encode(bytes: Uint8Array): string {
  let text = ''
  for (let at = 0; at < bytes.length; at += 8192) text += String.fromCharCode(...bytes.subarray(at, at + 8192))
  return btoa(text)
}
const decode = (data: string) => Uint8Array.from(atob(data), (ch) => ch.charCodeAt(0))
const sizeOf = ({ body }: DemoFile) => (typeof body === 'string' ? new TextEncoder().encode(body).length : body.length)
const blobOf = ({ body, type }: DemoFile) => new Blob([body as BlobPart], { type })

export type DemoFiles = {
  /** 저장소 주소(`/storage/v1/…`)에 온 요청 */
  answer(ask: Ask): Promise<Response>
  /** 우리 저장소 주소인가(파일이 없어도 참 → 링크를 막는다) */
  owns(url: string | URL): boolean
  /** 받기 주소의 파일과 내려받을 이름. 저장소 주소가 아니거나 없는 파일이면 null */
  open(url: string | URL): { name: string; blob: Blob } | null
}

export function createFiles(parts: { files: () => Record<string, DemoFile>; keeper: Keeper; origin: string }): DemoFiles {
  const { keeper } = parts
  let opened: Map<string, DemoFile> | null = null
  /** 올린 것 · 지운 것(올린 차례) */
  const changed = new Map<string, DemoFile | null>()

  function all(): Map<string, DemoFile> {
    if (opened) return opened
    opened = new Map(Object.entries(parts.files()))
    for (const [path, file] of Object.entries((keeper.read(KEEP) ?? {}) as Saved)) {
      put(path, file === null ? null : { name: file.name, type: file.type, body: decode(file.data) }, false)
    }
    return opened
  }

  function put(path: string, file: DemoFile | null, keep = true): void {
    const map = all()
    if (file === null) map.delete(path)
    else map.set(path, file)
    changed.delete(path)
    changed.set(path, file)
    if (!keep) return
    const saved: [string, Saved[string]][] = []
    let room = KEEP_ALL
    // 나중에 올린 것부터 자리가 있는 만큼
    for (const [name, one] of [...changed].reverse()) {
      if (one === null) {
        saved.unshift([name, null])
        continue
      }
      const size = Math.ceil(sizeOf(one) / 3) * 4
      if (size > KEEP_ONE || size > room) continue
      room -= size
      saved.unshift([name, { name: one.name, type: one.type, data: encode(typeof one.body === 'string' ? new TextEncoder().encode(one.body) : one.body) }])
    }
    keeper.write(KEEP, Object.fromEntries(saved), KEEP_ALL * 2)
  }

  async function upload({ headers, body }: Ask, path: string, over: boolean): Promise<Response> {
    if (!over && all().has(path)) return failed('409', 'The resource already exists')
    const blob = await readBlob(body)
    const type = blob.type || headers.get('content-type') || 'application/octet-stream'
    put(path, { name: path.split('/').at(-1) as string, type, body: new Uint8Array(await blob.arrayBuffer()) })
    return reply(200, { Id: path, Key: path })
  }

  function list(bucket: string, options: Row): Response {
    const prefix = [bucket, ...String(options.prefix ?? '').split('/')].filter(Boolean).join('/') + '/'
    const entries = new Map<string, Row>()
    for (const [path, file] of all()) {
      if (!path.startsWith(prefix)) continue
      const [name, ...deeper] = path.slice(prefix.length).split('/')
      if (typeof options.search === 'string' && !name.includes(options.search)) continue
      // 더 깊은 것은 폴더 한 줄(id 없음)
      entries.set(name, deeper.length > 0 ? { name, id: null, metadata: null } : { name, id: path, metadata: { size: sizeOf(file), mimetype: file.type } })
    }
    const names = [...entries.keys()].sort()
    const from = Number(options.offset ?? 0)
    return reply(200, names.slice(from, from + Number(options.limit ?? 100)).map((name) => entries.get(name)))
  }

  async function answer(ask: Ask): Promise<Response> {
    const { method, url } = ask
    const steps = decodeURIComponent(url.pathname.slice(ROOT.length)).split('/')
    const verb = `${method} ${steps.slice(0, 2).join('/')}`
    if (steps[0] !== 'object' || steps.length < 2) throw new BadQuery(`${method} ${url.pathname}`)
    const rest = steps.slice(2).join('/')
    const json = async () => ((await readJson(ask.body)) ?? {}) as Row
    if (steps[1] === 'upload' && steps[2] === 'sign') {
      const path = steps.slice(3).join('/')
      if (method === 'POST') return reply(200, { url: `/object/upload/sign/${path}?${TOKEN}` })
      if (method === 'PUT') return upload(ask, path, true)
    } else if (verb === 'POST object/sign') {
      const sign = (path: string) => (all().has(path) ? `/object/sign/${path}?${TOKEN}` : null)
      if (steps.length > 3) {
        const signed = sign(rest)
        return signed === null ? notFound() : reply(200, { signedURL: signed })
      }
      const { paths } = await json()
      if (!Array.isArray(paths)) throw new BadQuery('서명 목록')
      return reply(200, paths.map((path) => ({ path, signedURL: sign(`${rest}/${path}`), error: all().has(`${rest}/${path}`) ? null : 'Object not found' })))
    } else if (verb === 'POST object/list') {
      return list(rest, await json())
    } else if (method === 'GET') {
      const found = open(url)
      return found === null ? notFound() : new Response(found.blob, { status: 200, headers: { 'content-type': found.blob.type } })
    } else if (method === 'DELETE' && steps.length === 2) {
      const { prefixes } = await json()
      if (!Array.isArray(prefixes)) throw new BadQuery('지울 목록')
      const gone = prefixes.filter((path) => all().has(`${steps[1]}/${path}`))
      for (const path of gone) put(`${steps[1]}/${path}`, null)
      return reply(200, gone.map((path) => ({ name: path, bucket_id: steps[1] })))
    } else if ((method === 'POST' || method === 'PUT') && steps.length > 2 && !['upload', 'copy', 'move', 'info'].includes(steps[1])) {
      return upload(ask, steps.slice(1).join('/'), method === 'PUT' || ask.headers.get('x-upsert') === 'true')
    }
    throw new BadQuery(`${method} ${url.pathname}`)
  }

  function owns(given: string | URL): boolean {
    try {
      const url = new URL(String(given))
      return url.origin === parts.origin && url.pathname.startsWith(ROOT)
    } catch {
      return false
    }
  }

  function open(given: string | URL): { name: string; blob: Blob } | null {
    if (!owns(given)) return null
    const url = new URL(String(given))
    const path = decodeURIComponent(url.pathname.slice(ROOT.length)).replace(/^object\/(?:(?:sign|public|authenticated)\/)?/, '')
    const file = all().get(path)
    return file === undefined ? null : { name: url.searchParams.get('download') || file.name, blob: blobOf(file) }
  }

  return {
    owns,
    open,
    answer: (ask) => answer(ask).catch((error: unknown) => failed(error instanceof BadQuery ? '400' : '500', String(error))),
  }
}
