import { useEffect, useId, useState, type FormEvent } from 'react'
import { Icon } from '@/components/common/Icon'
import { ds } from '@/components/ui/classes'
import { cleanDxCode, cleanNote, MAX_EXTRA_DX, MAX_NOTE_BYTES, MAX_NOTE_CHARS, noteHoles, noteSize, noteState } from '@/lib/precheck/extras'
import type { ExtraNote, ExtraPick, VisitExtra } from '@/types/precheck'

// 고른 환자 상세의 '특정내역 메모' · '넣을 상병' 칸(specs/dx-input REQ-18502 ~ REQ-18504). 우리 메모 | 비트 메모 아래에 선다.
// 줄은 props로만 받고, 쓴 글 · 고른 상병은 콜백으로만 나간다: 화면이 Worker에 넘기고 Worker가 그 PC 도우미의 작업 파일에 둔다(서버로 가지 않는다)

const boxClass = 'flex shrink-0 flex-col gap-2 rounded-control border border-line bg-canvas px-3 py-2'
const title = 'text-small font-semibold text-ink'

/** Worker가 이 기능을 켰나. 옛 도우미면 자리를 만들지 않는다(AC-18504.2). 추천이 없어도 코드를 적어 넣게 칸은 늘 있다(AC-18503.1) */
export const hasExtra = (extra: VisitExtra | undefined): extra is VisitExtra => extra !== undefined

/** 처방코드 하나의 특정내역 글. 칸 밖을 누르면 알린다(AC-18502.2). 문구가 있는 처방이면 만든 글이 미리 들어 있다(AC-18511.4) */
function NoteBox({ note, locked, phone, onNote, onRemake }: { note: ExtraNote; locked: boolean; phone: boolean; onNote(code: string, text: string): void; onRemake?(code: string): void }) {
  /** 쓰는 중인 글. 그 글이 저장되어 오면 비우고 저장된 글을 보인다. 그사이 더 썼으면 쓰던 글을 남긴다 */
  const [draft, setDraft] = useState<string | null>(null)
  useEffect(() => setDraft((now) => (now !== null && cleanNote(now) === note.text ? null : now)), [note.text])
  const id = useId()
  const value = draft ?? note.text
  const size = noteSize(cleanNote(value))
  const state = noteState(value, note.inBit)
  const sent = note.sent === true && cleanNote(value) === note.text
  const holes = noteHoles(value)
  const kept = cleanNote(value) === note.text
  /** 비트에 다른 글이 있는데 우리 글이 비었으면 바꾸기, 고친 글이면 다시 만들기 */
  const remake = note.made !== undefined && kept && note.text !== note.made && !(note.text === '' && cleanNote(note.inBit ?? '') === note.made) ? (note.text === '' && state !== 'none' ? '문구로 바꾸기' : '문구로 다시 만들기') : null
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="text-small text-ink-2">
        <b className="font-semibold text-ink">{note.code}</b> {note.name}
      </label>
      {!phone && note.inBit !== undefined && state !== 'none' && (
        <div className="flex flex-col gap-0.5 rounded-control border border-line bg-surface px-2 py-1.5 text-caption text-ink-2">
          <i className="font-medium not-italic text-muted">비트에 있는 글</i>
          <span className="whitespace-pre-wrap break-words">{note.inBit}</span>
        </div>
      )}
      <textarea
        id={id}
        aria-label={`${note.code} 특정내역 메모`}
        value={value}
        rows={Math.max(2, value.split('\n').length)}
        readOnly={locked}
        autoComplete={phone ? 'off' : undefined}
        spellCheck={phone ? false : undefined}
        aria-invalid={phone ? size.over : undefined}
        className={phone ? `${ds.input.replace('max-md:h-11 ', '')} resize-y` : `${ds.input} resize-y`}
        // 폰에서는 상위 편집 화면이 초안을 갖고 [저장]으로 한 번에 보낸다.
        onChange={(event) => phone ? onNote(note.code, event.target.value) : setDraft(event.target.value)}
        onBlur={() => {
          if (locked || draft === null) return
          if (cleanNote(draft) === note.text) setDraft(null)
          else onNote(note.code, draft)
        }}
      />
      {!phone && state === 'same' && (
        <p className="flex items-center gap-1 text-small text-positive">
          <Icon name="check" size={12} />
          <span>비트에 들어 있어요</span>
        </p>
      )}
      {!phone && state === 'other' && <p className="text-small text-warning">{sent ? '앞서 넣은 글이 비트에서 바뀌었어요. 다시 넣으려면 글을 고쳐 주세요.' : '비트에 다른 글이 있어요. 비트에 입력하면 이 글로 바뀌고, 원래 글은 이 PC 기록에 남아요.'}</p>}
      {!phone && state === 'none' && sent && (
        <p className="flex items-center gap-1 text-small text-positive">
          <Icon name="check" size={12} />
          <span>비트에 넣었어요</span>
        </p>
      )}
      {!phone && holes.length > 0 && <p className="text-small text-warning">{holes.join(' · ')}을 채워 주세요. 채우기 전에는 비트에 넣지 않아요.</p>}
      {!phone && note.auto && kept && state === 'none' && !sent && holes.length === 0 && <p className="text-small text-positive">문구로 만든 글이에요. 고칠 수 있어요.</p>}
      {remake && onRemake && (
        <button
          type="button"
          aria-label={`${note.code} ${remake}`}
          className={`${ds.textButton} self-start`}
          disabled={locked}
          onClick={() => {
            setDraft(null)
            onRemake(note.code)
          }}
        >
          {remake}
        </button>
      )}
      {phone ? null : size.over ? (
        <p role="alert" className={ds.fieldError}>
          {MAX_NOTE_CHARS}자(한글 2바이트로 {MAX_NOTE_BYTES}바이트)까지예요. 지금 {size.chars}자 · {size.bytes}바이트라 비트에 보내지 않아요.
        </p>
      ) : (
        size.chars > 0 && (
          <p className="text-caption text-muted tabular-nums">
            {size.chars}자 / {MAX_NOTE_CHARS}자
          </p>
        )
      )}
    </div>
  )
}

function PickRow({ pick, locked, full, phone, onPick }: { pick: ExtraPick; locked: boolean; full: boolean; phone: boolean; onPick(code: string, on: boolean): void }) {
  const off = locked || pick.more === true || pick.sent === true || (full && !pick.on)
  return (
    <li>
      <label className={`flex items-start gap-2 text-small ${phone ? 'py-1.5' : ''} ${off ? 'text-ink-2' : 'cursor-pointer text-ink'}`}>
        <span className={`${ds.checkboxWrap} mt-0.5`}>
          <input type="checkbox" aria-label={`${pick.code} ${pick.name}`.trim()} className={ds.checkbox} checked={pick.on || pick.sent === true} disabled={off} onChange={(event) => onPick(pick.code, event.target.checked)} />
          <Icon name="check" size={16} className={ds.checkboxMark} />
        </span>
        <span className="min-w-0 break-words">
          <b className="font-semibold">{pick.code}</b> {pick.name}
          {pick.n > 0 && <span className="text-muted"> · 우리 의원 {pick.n}번</span>}
          {!phone && pick.more && <span className="text-muted"> · 세부 코드로 넣으세요</span>}
          {!phone && pick.sent && <span className="font-medium text-positive"> · 넣었어요</span>}
        </span>
      </label>
    </li>
  )
}

function DxBox({ picks, locked, today, phone, onPick, onTyping }: { picks: readonly ExtraPick[]; locked: boolean; today: boolean; phone: boolean; onPick(code: string, on: boolean): void | Promise<void>; onTyping?(typing: boolean): void }) {
  const [text, setText] = useState('')
  useEffect(() => onTyping?.(text !== ''), [text, onTyping])
  const [error, setError] = useState<string | null>(null)
  /** 방금 적어 넣은 코드: 답을 받고도 목록에 없으면 그 까닭을 보인다(AC-18503.4) */
  const [asked, setAsked] = useState<string | null>(null)
  const full = picks.filter((pick) => pick.on && !pick.sent).length >= MAX_EXTRA_DX
  const add = async (event: FormEvent) => {
    event.preventDefault()
    if (locked || full) return
    const code = cleanDxCode(text)
    const known = picks.find((pick) => pick.code === code)
    const wrong = code === null ? '영문 한 자로 시작하는 3~8자 코드로 적어 주세요. 예: M5456' : known?.more ? `${code}는 더 자세한 코드가 있어요. 세부 코드를 적어 주세요.` : null
    setAsked(null)
    setError(wrong)
    if (wrong !== null || code === null) return
    setText('')
    if (known?.on || known?.sent) return
    await onPick(code, true)
    setAsked(code)
  }
  return (
    <div role="group" aria-label="넣을 상병" className={boxClass}>
      <b className={title}>넣을 상병</b>
      <p className="text-small font-medium text-ink">환자에게 실제로 있는 상병일 때만 고르세요.</p>
      {today && <p className="rounded-control bg-warning-soft px-2 py-1.5 text-small text-warning">오늘 진료라 상병은 앱이 넣지 않아요. 비트에서 직접 넣어 주세요.</p>}
      {picks.length === 0 ? (
        !phone && <p className="text-small text-ink-2">추천할 상병이 없어요. 넣을 상병이 있으면 코드를 적어 주세요.</p>
      ) : (
        <ul className="flex list-none flex-col gap-1.5">
          {picks.map((pick) => (
            <PickRow key={pick.code} pick={pick} locked={locked} full={full} phone={phone} onPick={(code, on) => void onPick(code, on)} />
          ))}
        </ul>
      )}
      <form onSubmit={(event) => void add(event)} className="flex items-center gap-2">
        <input type="text" aria-label="상병 코드" placeholder="예: M5456" autoComplete="off" aria-invalid={phone ? !!error : undefined}
          className={ds.input} value={text} disabled={locked} onChange={(event) => {
            setText(event.target.value)
            if (phone) setError(null)
          }} />
        <button type="submit" className={`${ds.button.secondarySmall} shrink-0 ${phone ? 'pointer-coarse:h-11' : ''}`} disabled={locked || full}>
          코드 넣기
        </button>
      </form>
      {!phone && error && (
        <p role="alert" className={ds.fieldError}>
          {error}
        </p>
      )}
      {!phone && asked !== null && !picks.some((pick) => pick.code === asked) && <p className="text-small text-warning">{asked}: 이미 그날 상병에 있거나 지금 넣을 수 없는 코드라 더하지 않았어요.</p>}
      {!phone && full && <p className={ds.help}>한 사람에게 한 번에 {MAX_EXTRA_DX}개까지 넣어요.</p>}
    </div>
  )
}

export function ExtraBoxes({ name, extra, manual, today, locked, phone = false, wide = false, onNote, onRemake, onPick, onTyping }: {
  name: string
  extra: VisitExtra
  /** 같은 날 진료가 여럿이라(또는 도우미가 그렇다고 해서) 비트에서 직접 넣어야 하는 사람(AC-18505.2) */
  manual: boolean
  /** 오늘(또는 뒤) 진료: 도우미가 상병을 넣지 않는다(AC-18506.4) */
  today: boolean
  /** 비트에 입력하는 중 */
  locked: boolean
  /** 폰 ④-2는 작업 파일에 바로 쓰지 않고 [저장] 전까지 화면에서만 고친다. */
  phone?: boolean
  /** 태블릿 자세히(AC-19117.2): 자리가 넓으면 두 칸을 나란히 둔다 */
  wide?: boolean
  onNote(code: string, text: string): void
  /** [문구로 다시 만들기] · [문구로 바꾸기] */
  onRemake?(code: string): void
  /** 고르거나 뺀다. 답을 받은 뒤 끝나는 약속이면 [코드 넣기]가 그때 결과를 본다 */
  onPick(code: string, on: boolean): void | Promise<void>
  /** 상병 코드를 적고 [코드 넣기]를 아직 누르지 않았나(AC-19117.3) */
  onTyping?(typing: boolean): void
}) {
  return (
    <section aria-label={`${name} 특정내역 · 상병`} className={wide ? 'grid shrink-0 grid-cols-[repeat(auto-fit,minmax(16rem,1fr))] items-start gap-3' : 'flex shrink-0 flex-col gap-2'}>
      {manual && <p className="col-span-full rounded-control bg-warning-soft px-3 py-2 text-small text-warning">같은 날 진료가 여럿이라 특정내역 · 상병은 앱이 넣지 않아요. 비트에서 직접 넣어 주세요.</p>}
      {extra.notes.length > 0 && (
        <div role="group" aria-label="특정내역 메모" className={boxClass}>
          <b className={title}>특정내역 메모</b>
          {extra.notes.map((note) => (
            <NoteBox key={note.code} note={note} locked={locked} phone={phone} onNote={onNote} onRemake={onRemake} />
          ))}
        </div>
      )}
      {extra.medicaid ? (
        <p className={`${boxClass} text-small text-ink-2`}>보호환자라 상병은 앱이 넣지 않아요. 비트에서 직접 넣어 주세요.</p>
      ) : (
        <DxBox picks={extra.picks} locked={locked} today={today} phone={phone} onPick={onPick} onTyping={onTyping} />
      )}
    </section>
  )
}
