// @vitest-environment jsdom
import type { SupabaseClient } from '@supabase/supabase-js'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { ConsultFile } from '@/types/consulting'
import { ConsultStoreError } from './consulting'
import { CONSULT_FILE_MAX_BYTES, deleteConsultFile, downloadConsultFile, isConsultImage, openConsultImage, uploadConsultFile } from './consultingFiles'

// 컨설팅 파일(spec consulting REQ-13204 AC-13204.5). 실제 Supabase에 붙지 않는다 — 가짜 바구니와 표가 나간 차례를 적어 둔다.
// 바구니 정책 · 표 권한은 supabase/consulting.rls.test.ts가 증명한다. 파일 내용 · 이름은 지어낸 것이다

type Reply = { data: unknown; error: unknown }
type Step = { at: string; args: unknown[] }
type Answers = Partial<Record<'upload' | 'insert' | 'remove' | 'sign' | 'download' | 'delete', () => Reply | Promise<Reply>>>

const RAW = 'new row violates row-level security policy (secret detail)'
const H1 = '11111111-1111-4111-8111-111111111111'
const T1 = '33333333-3333-4333-8333-333333333333'
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/
const AT = '2026-12-13T01:02:03+00:00'
const ok = (data: unknown): Reply => ({ data, error: null })
const fails = (over: object = {}): Reply => ({ data: null, error: { message: RAW, ...over } })
const throws = () => Promise.reject<Reply>(new TypeError(RAW))

function fake(answers: Answers = {}) {
  const steps: Step[] = []
  const run = async (at: keyof Answers, args: unknown[], usual: () => Reply): Promise<Reply> => {
    steps.push({ at, args })
    return (answers[at] ?? usual)()
  }
  const bucket = (name: string) => ({
    upload: (path: string, body: unknown, options: unknown) => run('upload', [name, path, body, options], () => ok({ path })),
    remove: (paths: string[]) => run('remove', [name, paths], () => ok([])),
    createSignedUrl: (path: string, seconds: number, ...rest: unknown[]) =>
      run('sign', [name, path, seconds, ...rest], () => ok({ signedUrl: `https://db.example/storage/v1/object/sign/${name}/${path}?token=t` })),
    download: (path: string) => run('download', [name, path], () => ok(new Blob(['x'], { type: 'application/octet-stream' }))),
  })
  const table = (name: string) => ({
    insert: (body: Record<string, unknown>) => ({ select: () => ({ single: () => run('insert', [name, body], () => ok({ ...body, created_at: AT })) }) }),
    delete: () => ({ eq: (column: string, value: unknown) => ({ select: () => run('delete', [name, column, value], () => ok([{ id: value }])) }) }),
  })
  return { steps, at: () => steps.map((step) => step.at), client: { from: table, storage: { from: bucket } } as unknown as Pick<SupabaseClient, 'from' | 'storage'> }
}

async function caught(work: Promise<unknown>): Promise<ConsultStoreError> {
  try {
    await work
  } catch (error) {
    expect(error).toBeInstanceOf(ConsultStoreError)
    expect(String(error)).not.toContain('secret')
    return error as ConsultStoreError
  }
  throw new Error('실패해야 하는데 답이 왔다')
}

const pdf = (name = '견적서 #1.pdf', type = 'application/pdf') => new File(['hello'], name, { type })
const sized = (size: number) => Object.defineProperty(pdf(), 'size', { value: size })
const ask = (file: File) => ({ clinicId: H1, taskId: T1, visitId: null, file })
const saved: ConsultFile = { id: '66666666-6666-4666-8666-666666666666', clinicId: H1, taskId: T1, visitId: null, name: '견적서 #1 & 50%.pdf', mime: 'application/pdf', size: 5, createdAt: AT }

afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

describe('AC-13204.5 uploadConsultFile(): 바구니 먼저, 그다음 줄', () => {
  it('AC-13204.5: uuid 이름으로 바구니 consulting-files에 올린 뒤 같은 id로 줄을 넣고 그 줄을 돌려준다', async () => {
    const { client, steps, at } = fake()
    const file = pdf()
    const row = await uploadConsultFile(client, ask(file))
    expect(at()).toEqual(['upload', 'insert'])
    const [bucket, path, body, options] = steps[0]!.args
    expect(bucket).toBe('consulting-files')
    expect(path).toMatch(UUID)
    expect(body).toBe(file)
    expect(options).toEqual({ contentType: 'application/pdf', upsert: false })
    expect(steps[1]!.args).toEqual(['consulting_files', { id: path, hospital_id: H1, task_id: T1, visit_id: null, name: '견적서 #1.pdf', mime: 'application/pdf', size: 5 }])
    expect(row).toEqual({ id: path, clinicId: H1, taskId: T1, visitId: null, name: '견적서 #1.pdf', mime: 'application/pdf', size: 5, createdAt: AT })
  })

  it('AC-13204.5: 종류를 모르면 octet-stream, 200자 넘는 이름은 확장자를 남기고 줄인다', async () => {
    const { client, steps } = fake()
    await uploadConsultFile(client, ask(pdf(`${'가'.repeat(230)}.hwp`, '')))
    const sent = steps[1]!.args[1] as { name: string; mime: string }
    expect(sent.mime).toBe('application/octet-stream')
    expect([...sent.name]).toHaveLength(200)
    expect(sent.name.endsWith('가.hwp')).toBe(true)
  })

  it('AC-13204.5: 줄 넣기가 실패하면 올린 파일을 지우고 E-CONSULT-FILE이다(지우기까지 실패해도 같은 번호)', async () => {
    const first = fake({ insert: () => fails({ code: '42501' }) })
    expect(await caught(uploadConsultFile(first.client, ask(pdf())))).toMatchObject({ code: 'E-CONSULT-FILE', cause: { message: RAW } })
    expect(first.at()).toEqual(['upload', 'insert', 'remove'])
    expect(first.steps[2]!.args).toEqual(['consulting-files', [first.steps[0]!.args[1]]])

    const second = fake({ insert: throws, remove: throws })
    expect((await caught(uploadConsultFile(second.client, ask(pdf())))).code).toBe('E-CONSULT-FILE')
    expect(second.at()).toEqual(['upload', 'insert', 'remove'])
  })

  it('AC-13204.5: 올리기가 실패하면 줄을 넣지 않는다', async () => {
    for (const upload of [() => fails(), throws]) {
      const { client, at } = fake({ upload })
      expect((await caught(uploadConsultFile(client, ask(pdf())))).code).toBe('E-CONSULT-FILE')
      expect(at()).toEqual(['upload'])
    }
  })

  it('AC-13204.5: 20MB를 넘거나 빈 파일은 보내지 않는다. 서버가 크다고 한 파일도 같은 번호다', async () => {
    const { client, steps } = fake()
    expect(CONSULT_FILE_MAX_BYTES).toBe(20_971_520)
    expect((await caught(uploadConsultFile(client, ask(sized(CONSULT_FILE_MAX_BYTES + 1))))).code).toBe('E-CONSULT-FILE-SIZE')
    expect((await caught(uploadConsultFile(client, ask(sized(0))))).code).toBe('E-CONSULT-FILE')
    expect(steps).toEqual([])
    await uploadConsultFile(client, ask(sized(CONSULT_FILE_MAX_BYTES)))
    expect(steps).toHaveLength(2)
    for (const error of [{ status: 413 }, { status: 400, statusCode: '413' }]) {
      expect((await caught(uploadConsultFile(fake({ upload: () => fails(error) }).client, ask(pdf())))).code).toBe('E-CONSULT-FILE-SIZE')
    }
  })
})

describe('AC-13204.5 downloadConsultFile(): 60초 서명 주소 · 원래 이름', () => {
  it('AC-13204.5: 60초 서명 주소에 원래 이름을 한 번만 붙여 숨은 링크를 한 번 누르고 링크를 치운다', async () => {
    const seen: { href: string; shown: boolean }[] = []
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      seen.push({ href: this.href, shown: !this.isConnected || !this.hidden })
    })
    const { client, steps } = fake()
    await downloadConsultFile(client, saved)
    expect(steps).toEqual([{ at: 'sign', args: ['consulting-files', saved.id, 60] }])
    expect(seen).toHaveLength(1)
    expect(seen[0]!.shown).toBe(false)
    const url = new URL(seen[0]!.href)
    expect(url.searchParams.getAll('download')).toEqual([saved.name])
    expect(url.searchParams.get('token')).toBe('t')
    expect(document.querySelector('a')).toBeNull()
  })

  it('AC-13204.5: 실패하면 누르지 않고 E-CONSULT-DOWNLOAD다', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined)
    for (const sign of [() => fails(), () => ok({ signedUrl: '' }), () => ok({ signedUrl: 'javascript:alert(1)' }), () => ok(null), throws]) {
      expect((await caught(downloadConsultFile(fake({ sign }).client, saved))).code).toBe('E-CONSULT-DOWNLOAD')
    }
    expect(click).not.toHaveBeenCalled()
  })
})

describe('AC-13204.5 openConsultImage(): 앱 안에서 그림 보기', () => {
  const image = { id: saved.id, mime: 'image/png' }

  it('AC-13204.5: 내려받은 그림을 그 종류의 Blob 주소로 준다(서명 주소는 CSP img-src가 막음)', async () => {
    const made: Blob[] = []
    vi.stubGlobal('URL', { createObjectURL: (blob: Blob) => (made.push(blob), 'blob:x') })
    const { client, steps } = fake()
    expect(await openConsultImage(client, image)).toBe('blob:x')
    expect(steps).toEqual([{ at: 'download', args: ['consulting-files', saved.id] }])
    expect(made.map(({ type, size }) => [type, size])).toEqual([['image/png', 1]])
  })

  it('AC-13204.5: 그림이 아니거나 글자로 된 그림(svg)은 열지 않고, 실패는 E-CONSULT-DOWNLOAD다', async () => {
    expect(['image/png', 'image/jpeg', 'image/webp', 'image/gif'].every((mime) => isConsultImage({ mime }))).toBe(true)
    expect(['image/svg+xml', 'application/pdf', 'text/html', ''].some((mime) => isConsultImage({ mime }))).toBe(false)
    const { client, steps } = fake()
    expect((await caught(openConsultImage(client, { ...image, mime: 'image/svg+xml' }))).code).toBe('E-CONSULT-DOWNLOAD')
    expect(steps).toEqual([])
    for (const download of [() => fails(), () => ok(null), throws]) {
      expect((await caught(openConsultImage(fake({ download }).client, image))).code).toBe('E-CONSULT-DOWNLOAD')
    }
  })
})

describe('AC-13204.5 deleteConsultFile(): 바구니 먼저, 그다음 줄', () => {
  it('AC-13204.5: 바구니에서 지운 뒤 줄을 지운다(바구니에 이미 없어도 줄은 지움)', async () => {
    const { client, steps } = fake()
    await deleteConsultFile(client, saved)
    expect(steps).toEqual([
      { at: 'remove', args: ['consulting-files', [saved.id]] },
      { at: 'delete', args: ['consulting_files', 'id', saved.id] },
    ])
  })

  it('AC-13204.5: 바구니 지우기가 실패하면 줄을 남기고, 지운 줄이 없어도 E-CONSULT-DELETE다', async () => {
    const first = fake({ remove: () => fails() })
    expect((await caught(deleteConsultFile(first.client, saved))).code).toBe('E-CONSULT-DELETE')
    expect(first.at()).toEqual(['remove'])
    for (const answer of [() => ok([]), () => fails(), throws]) {
      expect((await caught(deleteConsultFile(fake({ delete: answer }).client, saved))).code).toBe('E-CONSULT-DELETE')
    }
  })
})
