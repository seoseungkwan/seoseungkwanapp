import { hasPrivateShape } from '@/lib/payload/validate'
import { privacyProblem } from '@/lib/worklog/notes'

// 서식 AI로 보내거나 받는 글의 개인정보 모양(privacy-wide AC-17901.1, ADR-028).
// hasPrivateShape는 처방코드를 잘못 거르지 않게 좁고, 사람이 손으로 적는 글에는 업무일지와 같은 넓은 모양(privacyProblem)도 본다
export const isPrivateText = (text: string): boolean => hasPrivateShape(text) || privacyProblem(text)
