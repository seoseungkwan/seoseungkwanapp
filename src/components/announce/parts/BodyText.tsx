import { Fragment, type ComponentPropsWithoutRef } from 'react'
import { ds } from '@/components/ui/classes'
import { linkParts } from './links'

// 공지 글 내용 (spec announce REQ-2755 AC-2755.4, design.md 5절, 승인 시안 .txt·linkify).
// 적은 글을 글자 노드로만 그린다(HTML 금지 — <b> 같은 글도 글자 그대로). http·https 주소만 새 창 링크(rel="noopener noreferrer").
// 줄바꿈·빈칸은 적은 그대로(white-space: pre-wrap), 긴 주소는 칸 안에서 끊는다. 글 읽기(TASK-4)와 뜨는 창(TASK-5)이 같이 쓰고,
// 창의 내용 칸처럼 tabIndex·aria-label·모양 클래스를 더 받는다

type BodyTextProps = Omit<ComponentPropsWithoutRef<'div'>, 'children' | 'dangerouslySetInnerHTML'> & { text: string }

const BODY = 'whitespace-pre-wrap wrap-anywhere text-body text-ink'
const LINK = `rounded-control text-accent underline underline-offset-3 ${ds.focusRing}`

export function BodyText({ text, className, ...rest }: BodyTextProps) {
  return (
    <div {...rest} className={className ? `${BODY} ${className}` : BODY}>
      {linkParts(text).map((part, i) =>
        part.kind === 'link' ? (
          <a key={i} href={part.text} target="_blank" rel="noopener noreferrer" className={LINK}>
            {part.text}
          </a>
        ) : (
          <Fragment key={i}>{part.text}</Fragment>
        ),
      )}
    </div>
  )
}
