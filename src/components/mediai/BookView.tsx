'use client'

import { useCallback, useEffect, useId, useRef, useState, type ChangeEvent, type ReactNode, type RefObject } from 'react'
import { look } from '@/components/library/look'
import { ds } from '@/components/ui/classes'
import { dayText } from '@/lib/library/files'
import { listDocs, listLeft } from '@/lib/storage/mediai'
import type { DocRow, LeftRow } from '@/types/mediai'
import { PutDialog } from './PutDialog'
import { AnswerDialog, DropDialog, Failure, NotesDialog } from './SmallDialogs'
import { AGAIN, NO_DOCS, READ_FAILED, READING } from './texts'

// 메뉴얼 관리(specs/mediai REQ-13006, design.md 7절 BookView, 시안 ?s=book). 관리자만 본다(막기는 DB 함수가 한다).
// 표 둘을 따로 읽어, 못 읽은 표만 글과 [다시 불러오기]를 보인다. 바꾼 뒤에는 다시 읽고, 누른 줄이 사라져 초점을 잃으면 그 표의 제목으로 보낸다.
// 아직 찾기 값이 없는 메뉴얼이 있으면 20초마다 조용히 다시 읽는다

const READY_EVERY = 20_000
const ACCEPT = '.hwp,.hwpx,.docx,.xlsx,.xls,.pdf,.txt,.md'

type Rows<T> = { rows: T[] | null; failed: boolean; read(quiet?: boolean): Promise<void> }

/** 목록 하나. 늦게 온 앞 답은 버린다. 조용히(quiet) 읽다 실패하면 보이던 표를 그대로 둔다 */
export function useRows<T>(load: () => Promise<T[]>): Rows<T> {
  const [rows, setRows] = useState<T[] | null>(null)
  const [failed, setFailed] = useState(false)
  const turn = useRef(0)
  const reading = useRef(false)
  const read = useCallback(
    async (quiet = false) => {
      if (quiet && reading.current) return
      const mine = ++turn.current
      reading.current = true
      try {
        const next = await load()
        if (mine !== turn.current) return
        setRows(next)
        setFailed(false)
      } catch {
        if (mine === turn.current && !quiet) setFailed(true)
      } finally {
        if (mine === turn.current) reading.current = false
      }
    },
    [load],
  )
  useEffect(() => {
    void read()
    return () => {
      turn.current += 1
    }
  }, [read])
  return { rows, failed, read }
}

type Open = { kind: 'put'; file: File; replace: DocRow | null } | { kind: 'drop'; doc: DocRow } | { kind: 'notes' } | { kind: 'answer'; left: LeftRow }

export function BookView() {
  const docs = useRows(listDocs)
  const left = useRows(listLeft)
  const [open, setOpen] = useState<Open | null>(null)
  const picker = useRef<HTMLInputElement>(null)
  /** 고르는 파일이 갈아 끼울 메뉴얼 */
  const target = useRef<DocRow | null>(null)
  const docsHead = useRef<HTMLHeadingElement>(null)
  const leftHead = useRef<HTMLHeadingElement>(null)
  /** 다시 읽은 뒤 초점을 잃었으면 갈 자리. 창이 열려 있으면 닫힐 때까지 기다리고, 한 번만 쓴다 */
  const [landing, setLanding] = useState<{ head: RefObject<HTMLElement | null> } | null>(null)
  const landed = useRef<typeof landing>(null)

  const readDocs = docs.read
  const growing = !docs.failed && (docs.rows?.some((doc) => doc.ready < doc.count) ?? false)
  useEffect(() => {
    if (!growing) return
    const timer = setInterval(() => void readDocs(true), READY_EVERY)
    return () => clearInterval(timer)
  }, [growing, readDocs])

  useEffect(() => {
    if (landing === null || landing === landed.current || open !== null) return
    landed.current = landing
    if (document.activeElement === document.body) landing.head.current?.focus()
  }, [landing, open])

  function pick(replace: DocRow | null) {
    target.current = replace
    picker.current?.click()
  }
  function picked(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0]
    event.target.value = '' // 같은 파일을 다시 골라도 바뀜이 오게
    if (file) setOpen({ kind: 'put', file, replace: target.current })
  }
  const close = () => setOpen(null)
  async function reload(head: RefObject<HTMLElement | null>, ...lists: { read(): Promise<void> }[]) {
    await Promise.all(lists.map((list) => list.read()))
    setLanding({ head })
  }
  function docsDone() {
    close()
    void reload(docsHead, docs)
  }

  return (
    <div className="mx-auto w-full max-w-7xl px-6 py-8">
      <div className="grid gap-12">
        <Table
          title="넣은 메뉴얼"
          help="넣으면 모든 병원이 함께 써요. 한글, 워드, PDF, 엑셀 파일을 넣을 수 있어요."
          headRef={docsHead}
          action={
            <button type="button" onClick={() => pick(null)} className={look.primary}>
              메뉴얼 넣기
            </button>
          }
          heads={[{ name: '이름' }, { name: '꼭지', number: true }, { name: '넣은 날' }, { name: '상태' }]}
          empty={NO_DOCS}
          list={docs}
          onAgain={() => void reload(docsHead, docs)}
          row={(doc) => {
            const ready = doc.ready >= doc.count
            return (
              <tr key={doc.id}>
                <td className={cell.name}>{doc.name}</td>
                <td className={cell.number}>{doc.count}</td>
                <td className={cell.text}>{dayText(doc.createdAt)}</td>
                <td className={`${cell.text} ${ready ? 'text-positive' : 'text-warning'}`}>{ready ? '답할 수 있어요' : READING}</td>
                <td className={cell.action}>
                  {doc.kind === 'note' ? (
                    <Link label={`${doc.name} 고치기`} onClick={() => setOpen({ kind: 'notes' })}>
                      고치기
                    </Link>
                  ) : (
                    <>
                      <Link label={`${doc.name} 새 파일로 바꾸기`} onClick={() => pick(doc)}>
                        새 파일로 바꾸기
                      </Link>
                      <Link label={`${doc.name} 빼기`} onClick={() => setOpen({ kind: 'drop', doc })}>
                        빼기
                      </Link>
                    </>
                  )}
                </td>
              </tr>
            )
          }}
        />
        <Table
          title="답을 못 찾은 질문"
          help="여기에 답을 적으면 다음부터 모든 병원에서 AI가 답해요."
          headRef={leftHead}
          heads={[{ name: '질문' }, { name: '물어본 병원' }, { name: '횟수', number: true }, { name: '마지막으로 물은 날' }]}
          empty="남긴 질문이 없어요."
          list={left}
          onAgain={() => void reload(leftHead, left)}
          row={(q) => (
            <tr key={q.id}>
              <td className={cell.name}>{q.text}</td>
              <td className={cell.name}>{q.hospitals.join(', ')}</td>
              <td className={cell.number}>{q.times}</td>
              <td className={cell.text}>{dayText(q.lastAt)}</td>
              <td className={cell.action}>
                <Link label={`${q.text} 답 적기`} onClick={() => setOpen({ kind: 'answer', left: q })}>
                  답 적기
                </Link>
              </td>
            </tr>
          )}
        />
      </div>
      <input ref={picker} type="file" accept={ACCEPT} hidden tabIndex={-1} aria-hidden="true" onChange={picked} />
      {open?.kind === 'put' && <PutDialog file={open.file} replace={open.replace} onDone={docsDone} onClose={close} />}
      {open?.kind === 'drop' && <DropDialog doc={open.doc} onDone={docsDone} onClose={close} />}
      {open?.kind === 'notes' && <NotesDialog onChanged={() => void reload(docsHead, docs)} onClose={close} />}
      {open?.kind === 'answer' && (
        <AnswerDialog
          left={open.left}
          onDone={() => {
            close()
            void reload(leftHead, left, docs)
          }}
          onClose={close}
        />
      )}
    </div>
  )
}

// ── 표 ──────────────────────────────────────────────

const pad = 'border-b border-line px-3 py-3.5 first:pl-0 last:pr-0'
const cell = {
  name: `${pad} wrap-anywhere`,
  text: `${pad} whitespace-nowrap`,
  number: `${pad} text-right whitespace-nowrap tabular-nums`,
  action: `${pad} text-right whitespace-nowrap`,
}

const Link = ({ label, onClick, children }: { label: string; onClick(): void; children: ReactNode }) => (
  <button
    type="button"
    aria-label={label}
    onClick={onClick}
    className={`cursor-pointer rounded-control font-medium text-accent transition not-first:ml-4 hover:underline hover:underline-offset-3 ${ds.focusRing}`}
  >
    {children}
  </button>
)

type TableProps<T> = {
  title: string
  help: string
  headRef: RefObject<HTMLHeadingElement | null>
  action?: ReactNode
  heads: { name: string; number?: boolean }[]
  empty: string
  list: Rows<T>
  onAgain(): void
  row(item: T): ReactNode
}

function Table<T>({ title, help, headRef, action, heads, empty, list, onAgain, row }: TableProps<T>) {
  const id = useId()
  return (
    <section aria-labelledby={id}>
      <div className="mb-3 flex items-center gap-4">
        <h2 ref={headRef} id={id} tabIndex={-1} className="text-body font-semibold whitespace-nowrap text-ink outline-hidden">
          {title}
        </h2>
        <p className="mr-auto text-small text-muted">{help}</p>
        {action}
      </div>
      {list.failed ? (
        <div className="flex items-center gap-3">
          <Failure text={READ_FAILED} />
          <button type="button" onClick={onAgain} className={look.buttonSmall}>
            {AGAIN}
          </button>
        </div>
      ) : (
        list.rows !== null &&
        (list.rows.length === 0 ? (
          <p className="text-muted">{empty}</p>
        ) : (
          <table aria-labelledby={id} className="w-full border-collapse text-body text-ink">
            <thead>
              <tr>
                {heads.map(({ name, number }) => (
                  <th
                    key={name}
                    scope="col"
                    className={`border-b border-line-strong px-3 py-2 text-small font-medium whitespace-nowrap text-muted first:pl-0 ${number ? 'text-right' : 'text-left'}`}
                  >
                    {name}
                  </th>
                ))}
                <td className="border-b border-line-strong" />
              </tr>
            </thead>
            <tbody>{list.rows.map(row)}</tbody>
          </table>
        ))
      )}
    </section>
  )
}
