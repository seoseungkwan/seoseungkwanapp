'use client'

import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { dayText, koreaDay } from '@/lib/consulting/timeline'
import { sizeText } from '@/lib/library/files'
import { CONSULT_FILE_MAX_BYTES, isConsultImage } from '@/lib/storage/consultingFiles'
import type { ConsultFile } from '@/types/consulting'
import { useSave } from '../parts/fields'
import { useConsulting } from '../provider'
import type { useConfirm } from './confirm'

// 방문 · 과제에 붙인 사진과 자료(spec consulting AC-13217.5). 저장된 기록이면 고르자마자 올리고, 아직 안 적은 기록이면 저장할 때 함께 올린다.
// 올리다 실패한 파일은 목록에 남아 다시 올릴 수 있다. 사진은 Blob 주소로 앱 안에서 보고, 접거나 화면을 떠나면 주소를 거둔다

export type FileOwner = { clinicId: string; taskId: string | null; visitId: string | null }

/** 고른 파일을 쥐고 있다가 하나씩 올린다. 올라간 것은 바로 빠지므로 실패 뒤 다시 불러도 두 번 올라가지 않는다 */
export function useUploads() {
  const { save } = useConsulting()
  const [waiting, setWaiting] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const held = useRef<File[]>([])
  const running = useRef<Promise<void> | null>(null)
  const set = (next: File[]) => {
    held.current = next
    setWaiting(next)
  }
  const sendAll = async (owner: FileOwner) => {
    while (held.current.length > 0) {
      const [file] = held.current
      await save.file({ ...owner, file })
      set(held.current.filter((f) => f !== file))
    }
  }
  return {
    waiting,
    busy,
    add: (files: readonly File[]) => set([...held.current, ...files]),
    remove: (file: File) => set(held.current.filter((f) => f !== file)),
    /** 이미 올리는 중이면 그 차례를 함께 기다린다(같은 파일을 두 번 올리지 않게) */
    send: (owner: FileOwner): Promise<void> => {
      if (running.current === null) {
        setBusy(true)
        running.current = sendAll(owner).finally(() => {
          running.current = null
          setBusy(false)
        })
      }
      return running.current
    },
  }
}

const ROW = 'flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 py-1 text-small'

/** 붙인 파일 한 줄: 보기(사진만) · 받기 · 지우기. lead는 이름 앞 꼬리표 자리 */
export function FileRow({ file, ask, lead }: { file: ConsultFile; ask: ReturnType<typeof useConfirm>['ask']; lead?: ReactNode }) {
  const { store, save } = useConsulting()
  const { busy, error, save: run } = useSave('E-CONSULT-DOWNLOAD')
  const [url, setUrl] = useState<string | null>(null)
  const held = useRef<string | null>(null)
  const alive = useRef(true)
  const drop = () => {
    if (held.current !== null) URL.revokeObjectURL(held.current)
    held.current = null
  }
  useEffect(() => {
    alive.current = true
    return () => {
      alive.current = false
      drop()
    }
  }, [])
  const show = async () => {
    const next = await store.openImage(file)
    if (!alive.current) return URL.revokeObjectURL(next)
    drop()
    held.current = next
    setUrl(next)
  }
  const hide = () => {
    drop()
    setUrl(null)
  }
  const remove = () =>
    ask({
      title: '파일을 지울까요?',
      text: `‘${file.name}’을 지우면 되돌릴 수 없어요.`,
      run: () => save.deleteFile(file),
    })
  return (
    <div className="min-w-0">
      <div className={ROW}>
        {lead}
        <span title={file.name} className="min-w-0 flex-1 truncate text-st-ink">
          {file.name}
        </span>
        <span className="whitespace-nowrap text-st-muted">{`${sizeText(file.size)} · ${dayText(koreaDay(file.createdAt))}`}</span>
        <span className="flex items-center print:hidden">
          {isConsultImage(file) ? (
            <button type="button" aria-label={`${file.name} ${url === null ? '보기' : '접기'}`} aria-expanded={url !== null} aria-busy={busy || undefined} onClick={() => (url === null ? void run(show) : hide())} className={ds.button.ghostSmall}>
              {url === null ? '보기' : '접기'}
            </button>
          ) : null}
          <button type="button" aria-label={`${file.name} 받기`} aria-busy={busy || undefined} onClick={() => void run(() => store.downloadFile(file))} className={ds.button.ghostSmall}>
            받기
          </button>
          <button type="button" aria-label={`${file.name} 지우기`} onClick={remove} className={ds.button.ghostSmall}>
            지우기
          </button>
        </span>
      </div>
      {error}
      {url !== null ? (
        // eslint-disable-next-line @next/next/no-img-element -- blob: 주소(이미지 최적화 대상이 아니다)
        <img src={url} alt={file.name} className="my-2 block h-auto max-h-120 max-w-full rounded-control" />
      ) : null}
    </div>
  )
}

/** 창 안의 파일 칸. owner가 null이면 아직 저장 안 한 기록이다 */
export function Files({ owner, uploads, ask }: { owner: FileOwner | null; uploads: ReturnType<typeof useUploads>; ask: ReturnType<typeof useConfirm>['ask'] }) {
  const { notes } = useConsulting()
  const { busy, error, save: run } = useSave('E-CONSULT-FILE')
  const [big, setBig] = useState<string[]>([])
  const input = useRef<HTMLInputElement>(null)
  const files = owner === null ? [] : notes.files.filter((f) => (owner.visitId !== null ? f.visitId === owner.visitId : f.taskId === owner.taskId))
  const send = () => (owner === null ? undefined : void run(() => uploads.send(owner)))
  const choose = (list: FileList | null) => {
    const picked = [...(list ?? [])]
    setBig(picked.filter((f) => f.size > CONSULT_FILE_MAX_BYTES).map((f) => f.name))
    uploads.add(picked.filter((f) => f.size <= CONSULT_FILE_MAX_BYTES))
    if (picked.length > 0) send()
    if (input.current) input.current.value = '' // 같은 파일을 다시 고를 수 있게
  }
  return (
    <section aria-label="사진 · 자료" className="grid min-w-0 gap-2 border-t border-line pt-4">
      <div className="flex flex-wrap items-center gap-3">
        <h3 className="text-body font-semibold text-ink">사진 · 자료</h3>
        <button type="button" aria-busy={busy || undefined} onClick={() => (busy ? undefined : input.current?.click())} className={ds.button.secondarySmall}>
          <Icon name="upload" />
          파일 붙이기
        </button>
        <span className={ds.help}>{owner === null ? '저장할 때 함께 올라가요. 한 파일에 20MB까지' : '고르면 바로 올라가요. 한 파일에 20MB까지'}</span>
      </div>
      <p className={ds.help}>환자 얼굴 · 이름 · 차트가 보이는 사진은 붙이지 않아요.</p>
      <input ref={input} type="file" multiple hidden tabIndex={-1} aria-hidden="true" onChange={(e) => choose(e.target.files)} />
      {big.length > 0 ? (
        <p role="alert" className={ds.fieldError}>
          {`${big.join(' · ')}은(는) 20MB가 넘어 붙이지 못해요. 나눠서 압축하거나 더 작은 파일을 골라 주세요`}
        </p>
      ) : null}
      {uploads.waiting.length > 0 || files.length > 0 ? (
        <ul className="list-none divide-y divide-line">
          {uploads.waiting.map((file, i) => (
            <li key={`waiting-${i}-${file.name}`} className={ROW}>
              <span className="min-w-0 flex-1 truncate text-ink">{file.name}</span>
              <span className="whitespace-nowrap text-muted">{busy ? '올리는 중이에요' : owner === null ? '저장하면 올라가요' : '아직 안 올라갔어요'}</span>
              {busy ? null : (
                <button type="button" aria-label={`${file.name} 빼기`} onClick={() => uploads.remove(file)} className={ds.button.ghostSmall}>
                  빼기
                </button>
              )}
            </li>
          ))}
          {files.map((file) => (
            <li key={file.id}>
              <FileRow file={file} ask={ask} />
            </li>
          ))}
        </ul>
      ) : null}
      {error}
      {owner !== null && uploads.waiting.length > 0 && !busy ? (
        <button type="button" onClick={send} className={`${ds.button.secondarySmall} justify-self-start`}>
          다시 올리기
        </button>
      ) : null}
    </section>
  )
}
