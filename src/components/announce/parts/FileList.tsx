import { DownloadIcon, FileIcon } from '@/components/library/icons'
import { look } from '@/components/library/look'
import { sizeText } from '@/lib/library/files'

// 공지 붙은 파일 칸 (spec announce REQ-2755 AC-2755.4, design.md 5절, 승인 시안 filesHtml·popHtml의 .files·.fl).
// 화면 읽기 이름 '붙은 파일' 구역 · 머리 '붙은 파일 {n}개'(글 읽기 h2 · 뜨는 창 h3) · 줄마다 파일 그림 · 이름 · 크기 · [받기]('{이름} 받기').
// 파일이 없으면 아무것도 그리지 않는다. busyId인 파일의 [받기]는 기다림(aria-busy)이고 다시 눌러도 onDownload를 또 부르지 않는다.
// compact는 뜨는 창(.pop .files: 머리 13px, 줄 44px, 줄어들지 않음). 바깥 여백(글 읽기 위 24px)은 놓는 쪽이 className으로 준다.
// 크기 글자는 자료실과 같은 sizeText, 그림은 자료실 그림, [받기] 모양은 자료실 작은 단추(폰 전용 클래스 뺀 것)

type ListFile = { id: string; name: string; size: number }

type FileListProps<F extends ListFile> = {
  files: readonly F[]
  busyId: string | null
  onDownload(file: F): void
  heading: 'h2' | 'h3'
  compact?: boolean
  className?: string
}

const SECTION = 'min-w-0 rounded-control border border-line bg-surface'
const HEAD = 'flex items-baseline gap-2 border-b border-line px-5 py-3 text-body font-semibold text-ink'
const HEAD_COMPACT = 'flex items-baseline gap-2 border-b border-line px-4 py-2 text-small font-semibold text-ink'
const ROW = 'flex min-h-13 items-center gap-2 border-b border-line px-5 py-2 last:border-b-0'
const ROW_COMPACT = 'flex min-h-11 items-center gap-2 border-b border-line py-1.5 pr-2 pl-4 last:border-b-0'

export function FileList<F extends ListFile>({ files, busyId, onDownload, heading: Heading, compact = false, className }: FileListProps<F>) {
  if (files.length === 0) return null
  const section = [SECTION, compact ? 'shrink-0' : '', className ?? ''].filter(Boolean).join(' ')
  return (
    <section aria-label="붙은 파일" className={section}>
      <Heading className={compact ? HEAD_COMPACT : HEAD}>
        붙은 파일 <span className="text-small font-medium text-muted">{`${files.length}개`}</span>
      </Heading>
      <ul className="m-0 list-none p-0">
        {files.map((file) => {
          const busy = file.id === busyId
          return (
            <li key={file.id} className={compact ? ROW_COMPACT : ROW}>
              <FileIcon className="shrink-0 text-muted" />
              <span className="min-w-0 flex-1 text-body font-medium wrap-anywhere text-ink">{file.name}</span>
              <span className="text-small whitespace-nowrap text-muted">{sizeText(file.size)}</span>
              <button
                type="button"
                aria-label={`${file.name} 받기`}
                aria-busy={busy || undefined}
                onClick={() => {
                  if (!busy) onDownload(file)
                }}
                className={look.buttonSmall}
              >
                <DownloadIcon />
                받기
              </button>
            </li>
          )
        })}
      </ul>
    </section>
  )
}
