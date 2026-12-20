'use client'

import { useId, useRef, useState } from 'react'
import { ErrorCard } from '@/components/common/ErrorCard'
import { Icon } from '@/components/common/Icon'
import { saveFile } from '@/components/patients/saveFile'
import { useViewing } from '@/components/shell/viewing'
import { ds } from '@/components/ui/classes'
import { diffPhrases, neutralPhrases, validatePhrases } from '@/lib/precheck/memo'
import type { PhraseDiff, Phrases } from '@/lib/precheck/memo/types'
import { adminSavePhrases, readHospitalSettings, writeHospitalSettings } from '@/lib/storage/claimSettings'
import { loadClinicProfile } from '@/lib/storage/clinicProfile'
import { supabaseBrowser } from '@/lib/supabase/browser'
import { keepLearning, MEMO_FILE_MAX, memoFileName, memoFileText, readMemoFile } from './file'

// 청구 탭 '메모 설정 파일' [파일 올리기] [지금 설정 받기](specs/claim-memo-file REQ-16203, 시안 docs/mockups/claim-memo-file).
// 저장은 설정 › 병원 문구 [저장]과 같은 길: 저장 직전 다시 읽은 설정 위에(학습 쪽 유지), 보는 중이면 그 의원으로, before를 넘겨 사람 칸으로 적는다

type Open =
  | { kind: 'preview'; fileName: string; fileHospital: string | null; savedAt: string | null; phrases: Phrases; diff: PhraseDiff; failed: boolean; saving: boolean }
  | { kind: 'error'; fileName: string; why: string; errors: { path: string; message: string }[] }
  | { kind: 'same'; fileName: string }

const OK_BAND = 'flex flex-wrap items-center gap-x-3 gap-y-1 rounded-control bg-positive-soft px-4 py-3 text-small text-ink'
const NOTE = 'rounded-control bg-canvas px-3 py-2 text-small text-ink-2'
const WARN_NOTE = 'rounded-control bg-warning-soft px-3 py-2 text-small text-ink-2'

/** 지금 저장된 병원 문구. 줄이 없으면 새 병원 시작값, 줄이 있는데 검사에 걸리면(망가진 줄) 던진다: 그 위에 쓰면 학습 쪽이 사라진다(설정 › 병원 문구와 같음) */
async function currentSettings(): Promise<{ phrases: Phrases; dxLinks: unknown[] }> {
  const now = await readHospitalSettings(supabaseBrowser())
  if (!now) return { phrases: neutralPhrases(), dxLinks: [] }
  const checked = validatePhrases(now.phrases)
  if (!checked.ok) throw new Error('E-SETTINGS-FAILED')
  return { phrases: checked.value, dxLinks: now.dxLinks as unknown[] }
}

export function MemoFileBar({ onSaved }: { onSaved: () => void }) {
  const viewing = useViewing()
  const input = useRef<HTMLInputElement>(null)
  const titleId = useId()
  const [open, setOpen] = useState<Open | null>(null)
  const [saved, setSaved] = useState<{ hospital: string; count: number } | null>(null)
  const [downloadFailed, setDownloadFailed] = useState(false)

  /** 저장할 병원 이름: 보는 중이면 그 의원, 아니면 병원 정보 이름(못 읽으면 없음) */
  async function hospitalName(): Promise<string | null> {
    if (viewing) return viewing.name
    try {
      const profile = await loadClinicProfile(supabaseBrowser())
      return profile && profile !== 'failed' ? profile.displayName : null
    } catch {
      return null
    }
  }
  const [targetName, setTargetName] = useState<string | null>(null)

  async function download() {
    setDownloadFailed(false)
    try {
      const [{ phrases }, name] = await Promise.all([currentSettings(), hospitalName()])
      const text = memoFileText(phrases, name, new Date())
      saveFile(new TextEncoder().encode(text).buffer as ArrayBuffer, memoFileName(name, new Date()))
    } catch {
      setDownloadFailed(true)
    }
  }

  async function picked(file: File | undefined) {
    if (input.current) input.current.value = '' // 같은 파일을 다시 골라도 바뀜이 일어나게
    if (!file) return
    setSaved(null)
    setDownloadFailed(false)
    const text = file.size > MEMO_FILE_MAX ? ' '.repeat(MEMO_FILE_MAX + 1) : await file.text()
    const read = readMemoFile(text)
    if (!read.ok) {
      setOpen({ kind: 'error', fileName: file.name, why: read.why, errors: read.errors })
      return
    }
    try {
      const [now, name] = await Promise.all([currentSettings(), hospitalName()])
      setTargetName(name)
      const next = keepLearning(read.phrases, now.phrases)
      const diff = diffPhrases(now.phrases, next)
      if (diff.length === 0) setOpen({ kind: 'same', fileName: file.name })
      else setOpen({ kind: 'preview', fileName: file.name, fileHospital: read.hospital, savedAt: read.savedAt, phrases: read.phrases, diff, failed: false, saving: false })
    } catch {
      setDownloadFailed(true)
    }
  }

  async function save() {
    if (open?.kind !== 'preview' || open.saving) return
    setOpen({ ...open, saving: true, failed: false })
    try {
      const sb = supabaseBrowser()
      // 그때 다시 읽은 값 위에 얹는다: 그사이 다른 PC가 학습한 것 · 상병 연결표를 덮지 않게
      const now = await readHospitalSettings(sb)
      const latest = now ? validatePhrases(now.phrases) : null
      if (latest && !latest.ok) throw new Error('E-SETTINGS-FAILED') // 그사이 줄이 망가졌다: 그 위에 쓰지 않는다
      const before = latest ? latest.value : neutralPhrases()
      const merged = validatePhrases(keepLearning(open.phrases, before))
      if (!merged.ok) throw new Error('invalid')
      if (viewing) await adminSavePhrases(sb, merged.value, { before })
      else await writeHospitalSettings(sb, { phrases: merged.value, dxLinks: now ? now.dxLinks : [] }, { before })
      setOpen(null)
      setSaved({ hospital: targetName ?? '', count: open.diff.length })
      onSaved()
    } catch {
      setOpen({ ...open, saving: false, failed: true })
    }
  }

  const close = () => setOpen(null)
  const pickAgain = () => {
    setOpen(null)
    input.current?.click()
  }

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-small text-muted">메모 설정 파일</span>
        {/* 시안 B(ui-mockb AC-17207.5): [⬆ 파일 올리기]는 보조 단추, [⬇ 지금 설정 받기]는 글 링크. 그림은 꾸밈이라 이름은 그대로다 */}
        <button type="button" className={ds.button.secondary} onClick={() => input.current?.click()}>
          <Icon name="upload" size={15} />
          파일 올리기
        </button>
        <button type="button" className={ds.link} onClick={() => void download()}>
          <Icon name="download" size={15} />
          지금 설정 받기
        </button>
        <input ref={input} type="file" accept=".json,application/json" className="hidden" aria-label="메모 설정 파일 고르기" onChange={(event) => void picked(event.target.files?.[0])} />
      </div>
      {downloadFailed && <ErrorCard code="E-SETTINGS-FAILED" />}
      {saved && (
        <p role="status" className={OK_BAND}>
          <b className="font-semibold text-positive">메모 설정을 바꿨어요</b>
          <span className="text-ink-2">
            {saved.hospital ? `${saved.hospital} · ` : ''}바뀐 칸 {saved.count}개 · 불러온 청구가 있으면 새 설정으로 다시 점검해요.
          </span>
        </p>
      )}

      {open && (
        <div className={`fixed inset-0 z-30 flex items-start justify-center ${ds.tone.scrim} p-4 pt-24`} onKeyDown={(event) => event.key === 'Escape' && close()}>
          <div role="dialog" aria-modal="true" aria-labelledby={titleId} className={`${ds.layer} flex max-h-full w-190 max-w-full flex-col`}>
            {open.kind === 'preview' && (
              <>
                <header className="flex shrink-0 flex-col gap-1 border-b border-line px-6 pt-5 pb-3">
                  <h2 id={titleId} className="text-subtitle font-semibold text-ink">
                    메모 설정 파일 확인
                  </h2>
                  <p className="text-small text-muted">아래 칸이 바뀌어요. 저장하기 전까지 실제 메모는 바뀌지 않아요.</p>
                </header>
                <div className="flex min-h-0 flex-col gap-3 overflow-auto px-6 py-4">
                  <dl className="grid grid-cols-[120px_1fr] gap-x-3 gap-y-1.5 text-body">
                    <dt className="text-muted">파일</dt>
                    <dd className="break-all">{open.fileName}</dd>
                    {open.fileHospital && (
                      <>
                        <dt className="text-muted">파일에 적힌 병원</dt>
                        <dd>
                          {open.fileHospital}
                          {open.savedAt ? ` · ${madeAt(open.savedAt)}에 만듦` : ''}
                        </dd>
                      </>
                    )}
                    <dt className="text-muted">저장할 병원</dt>
                    <dd>
                      <b className="font-semibold">{targetName ?? '우리 병원'}</b>
                      {viewing ? ' (관리자 보기 중인 병원)' : ''}
                    </dd>
                  </dl>
                  <table className="w-full border-collapse text-body">
                    <thead>
                      <tr>
                        <th className="h-9 w-[30%] border-b border-line px-2 text-left font-medium text-muted">바뀌는 칸</th>
                        <th className="h-9 w-[35%] border-b border-line px-2 text-left font-medium text-muted">지금</th>
                        <th className="h-9 border-b border-line px-2 text-left font-medium text-muted">바뀐 뒤</th>
                      </tr>
                    </thead>
                    <tbody>
                      {open.diff.map((row) => (
                        <tr key={row.path}>
                          <td className="border-b border-line p-2 align-top">{row.label}</td>
                          <td className="border-b border-line p-2 align-top break-all whitespace-pre-wrap text-ink-2">{row.before}</td>
                          <td className="border-b border-line p-2 align-top font-semibold break-all whitespace-pre-wrap text-ink">{row.after}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <p className={NOTE}>학습 목록(학습한 메모 고침)은 파일에 상관없이 지금 것을 그대로 둬요. 파일로 바꾼 칸은 사람이 정한 칸이 되어, 메모 설정 저절로 맞추기가 덮어쓰지 않아요.</p>
                  <p className={WARN_NOTE}>되돌리려면 저장하기 전에 [지금 설정 받기]로 지금 설정을 파일로 받아 두세요. 그 파일을 다시 올리면 지금 모양으로 돌아가요.</p>
                  {open.failed && <ErrorCard code="E-SETTINGS-FAILED" />}
                </div>
                <footer className="flex shrink-0 items-center justify-between gap-2 border-t border-line px-6 py-3">
                  <button type="button" className={ds.button.ghost} onClick={() => void download()}>
                    지금 설정 받기
                  </button>
                  <div className="flex gap-2">
                    <button type="button" className={ds.button.secondary} onClick={close}>
                      취소
                    </button>
                    <button type="button" className={ds.button.primary} disabled={open.saving} onClick={() => void save()}>
                      저장하고 메모 다시 만들기
                    </button>
                  </div>
                </footer>
              </>
            )}
            {open.kind === 'error' && (
              <>
                <header className="flex shrink-0 flex-col gap-1 border-b border-line px-6 pt-5 pb-3">
                  <h2 id={titleId} className="text-subtitle font-semibold text-ink">
                    이 파일은 쓸 수 없어요
                  </h2>
                  <p className="text-small text-muted">아래 칸을 고친 파일을 다시 올려 주세요. 지금 설정은 바뀌지 않았어요.</p>
                </header>
                <div className="flex min-h-0 flex-col gap-3 overflow-auto px-6 py-4">
                  <dl className="grid grid-cols-[120px_1fr] gap-x-3 text-body">
                    <dt className="text-muted">파일</dt>
                    <dd className="break-all">{open.fileName}</dd>
                  </dl>
                  <ul className="flex flex-col gap-1.5">
                    <li className="rounded-control bg-negative-soft px-3 py-2 text-body text-negative">{open.why}</li>
                    {open.errors.map((error, index) => (
                      <li key={`${error.path}-${index}`} className="rounded-control bg-negative-soft px-3 py-2 text-body text-negative">
                        {error.path} <span className="text-ink-2">· {error.message}</span>
                      </li>
                    ))}
                  </ul>
                  <p className={NOTE}>메모 설정 파일은 &apos;청구메모 설정 만들기&apos; 파일에서 [JSON 파일 받기]로 받은 파일이나, 여기 [지금 설정 받기]로 받은 파일이에요.</p>
                </div>
                <footer className="flex shrink-0 justify-end gap-2 border-t border-line px-6 py-3">
                  <button type="button" className={ds.button.secondary} onClick={close}>
                    닫기
                  </button>
                  <button type="button" className={ds.button.primary} onClick={pickAgain}>
                    다른 파일 고르기
                  </button>
                </footer>
              </>
            )}
            {open.kind === 'same' && (
              <>
                <header className="flex shrink-0 flex-col gap-1 border-b border-line px-6 pt-5 pb-3">
                  <h2 id={titleId} className="text-subtitle font-semibold text-ink">
                    바뀌는 칸이 없어요
                  </h2>
                  <p className="text-small text-muted">이 파일의 설정이 지금 {targetName ?? '우리 병원'} 설정과 같아요. 저장할 것이 없어요.</p>
                </header>
                <div className="px-6 py-4">
                  <dl className="grid grid-cols-[120px_1fr] gap-x-3 text-body">
                    <dt className="text-muted">파일</dt>
                    <dd className="break-all">{open.fileName}</dd>
                  </dl>
                </div>
                <footer className="flex shrink-0 justify-end border-t border-line px-6 py-3">
                  <button type="button" className={ds.button.primary} onClick={close}>
                    닫기
                  </button>
                </footer>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  )
}

/** 파일에 적힌 만든 때: 한국 시각 YYYY-MM-DD HH:MM. 읽지 못하면 받은 글 그대로 */
function madeAt(savedAt: string): string {
  const time = Date.parse(savedAt)
  if (Number.isNaN(time)) return savedAt
  const korea = new Date(time + 9 * 60 * 60 * 1000).toISOString()
  return `${korea.slice(0, 10)} ${korea.slice(11, 16)}`
}
