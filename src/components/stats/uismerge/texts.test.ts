import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { runInNewContext } from 'node:vm'
import { describe, expect, it } from 'vitest'
import {
  UM_COL_FILE,
  UM_COL_WHERE,
  UM_COPY,
  UM_COPY_FAILED,
  UM_COPY_HINT,
  UM_DROP,
  UM_DROPPING,
  UM_ERP,
  UM_FILES,
  UM_FOLDED,
  UM_GUIDE_CLOSE,
  UM_GUIDE_OPEN,
  UM_HAP,
  UM_HAP_BUTTON,
  UM_HAP_LINE,
  UM_HAP_NONE,
  UM_HAP_STATUS,
  UM_HELP,
  UM_HELP_CLOSE,
  UM_HELP_OPEN,
  UM_LATER,
  UM_LATER_CAP,
  UM_LATER_STATUS,
  UM_LATER_TAG,
  UM_MEMORY,
  UM_MISSING_DESC,
  UM_MISSING_HEAD,
  UM_PICK,
  UM_PRIVACY,
  UM_STATUS,
  UM_STEP_MARKS,
  UM_TITLE,
  stepParts,
  umAllHave,
  umCopied,
  umCopyReady,
  umGuideHead,
  umHapDone,
  umListCap,
  umReading,
  umResultCounts,
  umResultHead,
} from './texts'

// 올리기 칸 글(spec uis-merge requirements '화면 글자')을 승인 시안 docs/mockups/uis-merge/index.html의 T · FILES · LATER · HAP과 한 글자씩 견준다.
// 시안 파일은 고치지 않고 읽기만 한다: <script>의 T부터 HAP까지(글자와 글 만드는 함수뿐)를 node:vm 빈 곳에서 돌려 값을 꺼낸다

const read = (path: string) => readFileSync(fileURLToPath(new URL(`../../../../${path}`, import.meta.url)), 'utf8')
const MOCK = read('docs/mockups/uis-merge/index.html')
const SPEC = read('specs/uis-merge/requirements.md')

type MockFile = { k: string; name: string; uis: string; where: string; steps: string[]; once?: boolean; optional?: boolean; copy?: boolean }
type Mock = {
  T: Record<string, unknown> & {
    listCap: (p: string) => string
    colHave: (p: string) => string
    hapDone: (name: string) => string
    allHaveFold: (p: string) => string
    reading: (n: number) => string
    resHead: (n: number) => string
    st: { all: string; none: string; part: (n: number, m: number) => string; list: (n: number) => string; opt: string; later: string }
  }
  FILES: MockFile[]
  LATER: Array<{ k: string; name: string; where: string; use: string }>
  HAP: { k: string; name: string; uis: string; where: string }
}

function mockTexts(): Mock {
  const start = MOCK.indexOf('const T = {')
  const end = MOCK.indexOf('const HAVE = {')
  if (start < 0 || end < start) throw new Error('시안에서 T ~ HAP 글을 찾지 못했다')
  return runInNewContext(`${MOCK.slice(start, end)}\n;({ T, FILES, LATER, HAP })`) as Mock
}
const M = mockTexts()
const plain = (step: string) => step.replace(/<\/?em>/g, '')
const strongOf = (step: string) => [...step.matchAll(/<em>(.*?)<\/em>/g)].map((hit) => hit[1])

describe('AC-11101.1 · AC-11102.6 올리기 칸 글이 시안 T와 같다', () => {
  it('AC-11101.1: 제목 · 안내 · 표 제목 · 머리 · 다음 단계 줄 · ERP · 끌어 놓기 · 개인정보', () => {
    expect(UM_TITLE).toBe(M.T.title)
    expect(UM_HELP).toBe(M.T.help)
    expect(umListCap('11월 한 달')).toBe(M.T.listCap('11월 한 달'))
    expect(umListCap('최근 30일')).toBe('넣을 파일 · 최근 30일에 있는지')
    expect(UM_COL_FILE).toBe(M.T.colFile)
    expect(UM_COL_WHERE).toBe(M.T.colWhere)
    expect(M.T.colHave('11월 한 달')).toBe('11월 한 달') // 셋째 머리는 기간 이름 그대로
    expect(UM_LATER_CAP).toBe(M.T.laterCap)
    expect(UM_LATER_TAG).toBe(M.T.st.later)
    expect(MOCK).toContain(`<td class="st">${UM_LATER_STATUS}</td>`)
    // ERP 줄만 시안 뒤에 바뀌었다: ERP 마감 탭이 생겨 마감일지 도우미 안내를 뺐다(specs/erp-tab AC-11420.4)
    expect(UM_ERP).toBe('ERP 마감 탭에는 같은 엑셀을 다시 놓으면 돼요.')
    expect(UM_DROP).toBe(M.T.drop)
    expect(UM_PICK).toBe(M.T.pick)
    expect(UM_PRIVACY).toBe(M.T.privacy)
  })

  it('AC-11102.6 · AC-11102.7: 접힌 모양 글 · [넣을 파일 보기]/[넣을 파일 접기] · 확인 줄', () => {
    expect(UM_FOLDED).toBe(M.T.folded)
    expect(UM_HELP_OPEN).toBe(M.T.helpOpen)
    expect(UM_HELP_CLOSE).toBe(M.T.helpClose)
    expect(umAllHave('11월 한 달')).toBe(M.T.allHaveFold('11월 한 달'))
  })

  it('AC-11102.1: 끄는 중 · 읽는 중 글', () => {
    expect(UM_DROPPING).toBe(M.T.dropping)
    expect(umReading(7)).toBe(M.T.reading(7))
    expect(umReading(25)).toBe('파일 25개를 이 PC 안에서 읽고 합치는 중이에요.')
  })
})

describe('AC-11101.1 넣을 파일 일곱 줄 · 다음 단계 셋 · 합본 줄이 시안 FILES · LATER · HAP과 같다', () => {
  it('AC-11101.1: 일곱 줄 차례 · 이름 · 아래 글(의사랑 표) · 뽑는 곳 · 꼬리표', () => {
    expect(UM_FILES.map((file) => file.key)).toEqual(M.FILES.map((file) => file.k))
    expect(UM_FILES.map((file) => file.key)).toEqual(['rxlog', 'paid', 'dayppl', 'codes', 'daysum', 'rxqty', 'paysum'])
    UM_FILES.forEach((file, i) => {
      const mock = M.FILES[i]!
      expect(file.name, file.key).toBe(mock.name)
      expect(file.uis, file.key).toBe(mock.uis)
      expect(file.where, file.key).toBe(mock.where)
      expect(file.tag, file.key).toBe(mock.once ? '처음 한 번' : mock.optional ? '없어도 돼요' : null)
    })
    // 꼬리표 글은 시안 fileTable()의 칩 글 그대로
    expect(MOCK).toContain('<span class="chip neutral">처음 한 번</span>')
    expect(MOCK).toContain('<span class="chip neutral">없어도 돼요</span>')
  })

  it('AC-11101.1: 다음 단계 셋 — 이름 · 아래 글 · 뽑는 곳', () => {
    expect(UM_LATER.map(({ name, use, where }) => ({ name, use, where }))).toEqual(M.LATER.map(({ name, use, where }) => ({ name, use, where })))
  })

  it('AC-11101.1 · AC-11101.2: 합본 줄 — 이름 · 아래 글 · 뽑는 곳 · 상태 글', () => {
    expect(UM_HAP).toEqual({ name: M.HAP.name, uis: M.HAP.uis, where: M.HAP.where })
    expect(MOCK).toContain(`<span style="color:var(--muted)">${UM_HAP_STATUS}</span>`)
  })
})

describe('AC-11101.3 · AC-11101.4 뽑는 법 · 처방 코드 복사 글', () => {
  it('AC-11101.3: [뽑는 법]/[뽑는 법 접기] · 제목 `의사랑에서 이렇게 뽑아요 · {의사랑 표 이름}` · 번호 ①②③④', () => {
    expect(UM_GUIDE_OPEN).toBe(M.T.guideOpen)
    expect(UM_GUIDE_CLOSE).toBe(M.T.guideClose)
    for (const file of UM_FILES) expect(umGuideHead(file.uis)).toBe(`${M.T.guideHead as string} · ${file.uis}`)
    expect(UM_STEP_MARKS.join('')).toBe('①②③④')
    expect(MOCK).toContain("'①②③④⑤'[i]")
  })

  it('AC-11101.3: 줄마다 단계 글이 시안 그대로이고, 시안이 강조한 글(Ctrl+F · 엑셀출력)만 강조 조각이다', () => {
    UM_FILES.forEach((file, i) => {
      const mock = M.FILES[i]!
      expect(file.steps, file.key).toEqual(mock.steps.map(plain))
      expect(file.steps.length, file.key).toBeLessThanOrEqual(UM_STEP_MARKS.length)
      file.steps.forEach((step, at) => {
        const parts = stepParts(step)
        expect(parts.map((part) => part.text).join(''), `${file.key} ${at}`).toBe(step)
        expect(
          parts.filter((part) => part.strong).map((part) => part.text),
          `${file.key} ${at}`,
        ).toEqual(strongOf(mock.steps[at]!))
      })
    })
  })

  it('AC-11101.4: [처방 코드 복사]는 처방 기록 줄에만 · 옆 글 둘', () => {
    expect(M.FILES.filter((file) => file.copy).map((file) => file.k)).toEqual(['rxlog'])
    expect(UM_COPY).toBe(M.T.copyCodes)
    expect(UM_COPY_HINT).toBe(M.T.copyHint)
    expect(umCopyReady(412)).toBe(M.T.copyReady)
    expect(umCopyReady(3)).toBe('처방 코드 3개를 복사할 수 있어요.')
  })

  it('AC-11101.5: 복사 뒤 알림 글(시안에 없어 명세가 정한 글)', () => {
    expect(umCopied(412)).toBe('처방 코드 412개를 복사했어요.')
    expect(UM_COPY_FAILED).toBe('복사하지 못했어요. 다시 눌러 주세요.')
    expect(SPEC).toContain('`처방 코드 {n}개를 복사했어요.`')
    expect(SPEC).toContain(`\`${UM_COPY_FAILED}\``)
  })
})

describe('AC-11101.6 · AC-11101.7 표 상태 글', () => {
  it('AC-11101.6 · AC-11101.7: 모두 있어요 · 없어요 · {n}일 가운데 {m}일 있어요 · 있어요 · 처방 {n}개 · 환자별 수납 합으로 채워요', () => {
    expect(UM_STATUS.all).toBe(M.T.st.all)
    expect(UM_STATUS.none).toBe(M.T.st.none)
    expect(UM_STATUS.part(25, 21)).toBe(M.T.st.part(25, 21))
    expect(UM_STATUS.part(25, 21)).toBe('25일 가운데 21일 있어요')
    expect(UM_STATUS.list(412)).toBe(M.T.st.list(412))
    expect(UM_STATUS.byPaid).toBe(M.T.st.opt)
  })
})

describe('AC-11102.2 · AC-11102.4 · AC-11102.5 결과 · 아직 없는 파일 · 메모리 글', () => {
  it('AC-11102.2: 결과 머리 `방금 넣은 파일 {n}개` · 셈 글(0인 것 빼고)', () => {
    expect(umResultHead(5)).toBe(M.T.resHead(5))
    expect(umResultCounts(25, 0, 0)).toBe('저장 25개')
    expect(umResultCounts(3, 1, 2)).toBe('저장 3개 · 받지 않음 1개 · 건너뜀 2개')
    expect(umResultCounts(0, 2, 0)).toBe('받지 않음 2개')
  })

  it('AC-11102.4 · AC-11102.5: 아직 없는 파일 머리 · 설명 · 메모리 줄', () => {
    expect(UM_MISSING_HEAD).toBe(M.T.missHead)
    expect(UM_MISSING_DESC).toBe(M.T.missDesc)
    expect(UM_MEMORY).toBe(M.T.memory)
  })
})

describe('AC-11113.1 합본 단추 글', () => {
  it('AC-11113.1 · AC-11113.2: 단추 · 한 문장 · 못 누를 때 · 받은 뒤', () => {
    expect(UM_HAP_BUTTON).toBe(M.T.hapBtn)
    expect(UM_HAP_LINE).toBe(M.T.hapLine)
    expect(UM_HAP_NONE).toBe(M.T.hapNone)
    const name = '의사랑합본_20261101-20261130.xlsx'
    expect(umHapDone(name)).toBe(M.T.hapDone(name))
  })
})
