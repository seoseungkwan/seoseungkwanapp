'use client'

import { useEffect, useRef, useState, type DragEvent } from 'react'

const ACCEPT = '.xls,.xlsx,.csv'

/**
 * 엑셀을 끌어다 놓기 · 고르기(대시보드 의사랑 올리기 칸 UisUpload와 같은 길). 막힌 동안(off)에는 받지 않는다.
 * 고르기 창은 누를 때 만든다(화면 안에 파일 칸을 두지 않음).
 * accept = 고르기 창에 보일 확장자. 빈 글이면 가리지 않는다(SAM점검 청구 파일)
 */
export function useFileDrop(off: boolean, onFiles: (files: File[]) => void, accept = ACCEPT) {
  const [dragging, setDragging] = useState(false)
  const latest = useRef({ off, onFiles })
  useEffect(() => {
    latest.current = { off, onFiles }
  })
  // 창이 닫힐 때까지 잡아 둔다(놓치면 고른 뒤 change가 오지 않을 수 있다)
  const picker = useRef<HTMLInputElement | null>(null)

  const give = (files: FileList | null | undefined) => {
    const chosen = [...(files ?? [])]
    if (chosen.length > 0 && !latest.current.off) latest.current.onFiles(chosen)
  }
  const openPicker = () => {
    if (off) return
    const input = document.createElement('input')
    input.type = 'file'
    input.multiple = true
    input.accept = accept
    input.addEventListener(
      'change',
      () => {
        if (picker.current === input) picker.current = null
        give(input.files)
      },
      { once: true },
    )
    picker.current = input
    input.click()
  }
  const zone = {
    onDragOver(event: DragEvent<HTMLElement>) {
      event.preventDefault() // 브라우저가 파일을 열지 않게
      if (!off) setDragging(true)
    },
    onDragLeave(event: DragEvent<HTMLElement>) {
      if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false)
    },
    onDrop(event: DragEvent<HTMLElement>) {
      event.preventDefault()
      setDragging(false)
      give(event.dataTransfer.files)
    },
  }
  return { dragging: dragging && !off, zone, openPicker }
}
