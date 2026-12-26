import { ds } from '@/components/ui/classes'
import { squeeze, type PageImage } from '@/lib/consulting/reportFile'
import { PAPER, type Mark, type Measure, type Tone } from '@/lib/consulting/reportPages'

// 보고서 쪽을 그림판에 그린다(spec consult-report-all AC-21603.1, design.md 2절). 이 컴퓨터 안에서만 하고 아무 데도 보내지 않는다.
// 색은 화면의 종이(ReportPaper)가 쓰는 클래스를 밝은 종이(data-paper) 안에 숨겨 둔 견본에서 읽어, 화면과 어긋나지 않는다

/** 종이 바탕 + 쪽 짜기가 쓰는 색 이름. text = 글자색, fill = 바탕색으로 읽는다 */
export const SWATCHES: Record<Tone | 'paper', { from: 'text' | 'fill'; className: string }> = {
  paper: { from: 'fill', className: 'bg-surface' },
  ink: { from: 'text', className: 'text-st-ink' },
  'ink-2': { from: 'text', className: 'text-st-ink-2' },
  muted: { from: 'text', className: 'text-st-muted' },
  line: { from: 'fill', className: 'bg-st-line' },
  bar: { from: 'text', className: 'text-accent' },
  'chip-actual': { from: 'fill', className: ds.chip.neutral },
  'on-actual': { from: 'text', className: ds.chip.neutral },
  'chip-adjusted': { from: 'fill', className: ds.chip.accent },
  'on-adjusted': { from: 'text', className: ds.chip.accent },
  'chip-estimate': { from: 'fill', className: ds.chip.warning },
  'on-estimate': { from: 'text', className: ds.chip.warning },
}

const SCALE = 2 // 인쇄해도 또렷하게 두 배로
export type Paper = { measure: Measure; paint: (marks: readonly Mark[]) => PageImage }

/** 그림판을 연다. swatches = SWATCHES 견본(data-tone)이 든 칸 */
export async function openPaper(swatches: HTMLElement): Promise<Paper> {
  const colors = new Map(
    Array.from(swatches.querySelectorAll<HTMLElement>('[data-tone]'), (one) => {
      const tone = one.dataset.tone as keyof typeof SWATCHES
      const style = getComputedStyle(one)
      return [tone, SWATCHES[tone].from === 'fill' ? style.backgroundColor : style.color] as const
    }),
  )
  const family = getComputedStyle(swatches).fontFamily
  await Promise.all([400, 500, 600].map((weight) => document.fonts.load(`${weight} 14px ${family}`, '가A1')))
  const canvas = document.createElement('canvas')
  canvas.width = PAPER.width * SCALE
  canvas.height = PAPER.height * SCALE
  // alpha를 끄면 윈도우 크롬이 글자 가장자리를 붉고 푸르게 그린다(화면용 다듬기). 종이에는 회색 가장자리로 그리게 켜 둔다. 바탕은 paint가 다 칠한다
  const pen = canvas.getContext('2d', { willReadFrequently: true })
  if (pen === null) throw new Error('그림판을 열지 못했어요')
  pen.scale(SCALE, SCALE)
  let font = ''
  const pick = (size: number, weight: number) => {
    const next = `${weight} ${size}px ${family}`
    if (next !== font) pen.font = font = next
  }
  return {
    measure: (text, size, weight) => {
      pick(size, weight)
      return pen.measureText(text).width
    },
    paint: (marks) => {
      pen.fillStyle = colors.get('paper')!
      pen.fillRect(0, 0, PAPER.width, PAPER.height)
      for (const mark of marks) {
        pen.fillStyle = colors.get(mark.tone)!
        if (mark.kind === 'text') {
          pick(mark.size, mark.weight)
          pen.textAlign = mark.align ?? 'left'
          pen.fillText(mark.text, mark.x, mark.y)
        } else {
          pen.beginPath()
          pen.roundRect(mark.x, mark.y, mark.w, mark.h, mark.round ?? 0)
          pen.fill()
        }
      }
      return { width: canvas.width, height: canvas.height, data: squeeze(pen.getImageData(0, 0, canvas.width, canvas.height).data, canvas.width) }
    },
  }
}

const REVOKE_MS = 10_000 // 내려받기가 시작된 뒤 주소를 거둔다

/** 만든 파일을 이 컴퓨터에 받는다 */
export function saveFile(bytes: Uint8Array, name: string, type: 'application/pdf' | 'application/zip'): void {
  const url = URL.createObjectURL(new Blob([bytes as Uint8Array<ArrayBuffer>], { type }))
  const link = document.createElement('a')
  link.href = url
  link.download = name
  link.rel = 'noopener'
  link.hidden = true
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), REVOKE_MS)
}
