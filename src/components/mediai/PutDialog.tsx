'use client'

import { useEffect, useState } from 'react'
import { look } from '@/components/library/look'
import { ReadError } from '@/lib/mediai/read/types'
import { putDoc } from '@/lib/storage/mediai'
import type { DocRow, SectionDraft } from '@/types/mediai'
import { Dialog, Failure, useSave } from './SmallDialogs'
import { AGAIN, READ_FAILED, READ_PROBLEM, READING } from './texts'

// 메뉴얼 넣기 · 새 파일로 바꾸기 창(specs/mediai AC-13006.2 · AC-13006.3, design.md 7절 PutDialog).
// 고른 파일을 이 브라우저 안에서 읽어 꼭지로 나눠 먼저 보이고, [넣기]를 눌러야 저장한다. 읽는 동안에도 닫을 수 있고 닫은 뒤 온 결과는 버린다.
// 읽는 부품은 파일을 고를 때 받는다. 부품을 못 받은 것(인터넷 끊김)은 파일 탓이 아니라 '불러오지 못했어요'이고, 같은 파일을 다시 읽을 수 있다

const NAME_MAX = 200

type View = { step: 'reading' } | { step: 'bad'; text: string; again: boolean } | { step: 'ready'; sections: SectionDraft[] }

async function readSections(file: File, name: string): Promise<SectionDraft[]> {
  const [{ FILE_MAX, readBlocks }, { splitSections }] = await Promise.all([import('@/lib/mediai/read'), import('@/lib/mediai/split')])
  if (file.size > FILE_MAX) throw new ReadError('big')
  const bytes = new Uint8Array(await file.arrayBuffer())
  // 큰 한글 · PDF는 읽는 동안 화면이 멈춘다 → '읽는 중이에요'가 먼저 그려지게 한 번 쉰다
  await new Promise((resolve) => setTimeout(resolve, 20))
  const sections = splitSections(await readBlocks(file.name, bytes), name.replace(/\.[^.]+$/, '') || name)
  if (sections.length === 0) throw new ReadError('empty')
  return sections
}

type PutDialogProps = {
  file: File
  /** 갈아 끼울 메뉴얼. 새로 넣는 것이면 null */
  replace: DocRow | null
  onDone(): void
  onClose(): void
}

export function PutDialog({ file, replace, onDone, onClose }: PutDialogProps) {
  const name = Array.from(file.name.normalize('NFC')).slice(0, NAME_MAX).join('')
  const [view, setView] = useState<View>({ step: 'reading' })
  const [turn, setTurn] = useState(0)
  const { busy, failure, save } = useSave(onDone)
  const waiting = busy !== null

  useEffect(() => {
    let live = true
    readSections(file, name).then(
      (sections) => {
        if (live) setView({ step: 'ready', sections })
      },
      (error: unknown) => {
        if (!live) return
        const known = error instanceof ReadError
        setView({ step: 'bad', text: known ? READ_PROBLEM[error.problem] : READ_FAILED, again: !known })
      },
    )
    return () => {
      live = false
    }
  }, [file, name, turn])

  function again() {
    setView({ step: 'reading' })
    setTurn((n) => n + 1)
  }

  return (
    <Dialog title={replace ? '새 파일로 바꾸기' : '메뉴얼 넣기'} width="w-140" busy={waiting} onClose={onClose}>
      <div className="grid gap-1">
        <p className="font-medium wrap-anywhere text-ink">{name}</p>
        <p role="status" className="text-small text-muted empty:hidden">
          {view.step === 'reading' && READING}
          {view.step === 'ready' && `꼭지 ${view.sections.length}개를 찾았어요. 넣기 전에 잘 나뉘었는지 봐 주세요.`}
        </p>
      </div>
      {view.step === 'bad' && <Failure text={view.text} />}
      {view.step === 'ready' && (
        <ul tabIndex={0} aria-label="꼭지" className="max-h-96 list-none overflow-y-auto rounded-control border border-line p-0 focus-visible:outline-2 focus-visible:outline-accent">
          {view.sections.map(({ title, body }, i) => (
            <li key={i} className="border-b border-line px-4 py-2 last:border-b-0">
              <p className="font-medium wrap-anywhere text-ink">{title}</p>
              <p className="truncate text-small text-muted">{body.split('\n', 1)[0]}</p>
            </li>
          ))}
        </ul>
      )}
      {failure && <Failure text={failure} />}
      <div className="flex justify-end gap-2">
        <button type="button" aria-disabled={waiting || undefined} onClick={() => !waiting && onClose()} className={look.button}>
          취소
        </button>
        {view.step === 'bad' && view.again && (
          <button type="button" onClick={again} className={look.button}>
            {AGAIN}
          </button>
        )}
        {view.step === 'ready' && (
          <button type="button" aria-busy={waiting || undefined} onClick={() => void save('put', () => putDoc(name, view.sections, replace?.id ?? null))} className={look.primary}>
            {waiting ? '넣는 중이에요' : '넣기'}
          </button>
        )}
      </div>
    </Dialog>
  )
}
