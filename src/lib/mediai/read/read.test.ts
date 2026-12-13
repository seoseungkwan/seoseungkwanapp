import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { strToU8 } from 'fflate'
import { encode } from 'iconv-lite'
import { splitSections } from '../split'
import { readBlocks, ReadError, type Block } from './index'
import { tableBlocks, type GridCell } from './table'
import {
  cfbOf,
  docx,
  docxFiles,
  hp,
  ht,
  htable,
  hwpx,
  hwpxFiles,
  lieSize,
  run,
  wcells,
  workbook,
  wp,
  wpart,
  wtable,
  wtc,
  zip,
} from './samples.test.data'

// 메뉴얼 파일 읽기(specs/mediai REQ-13002, design 4절). 파일은 모두 여기서 만든 지어낸 것이다

const lines = (blocks: readonly Block[]) => blocks.map((b) => `${b.kind}|${b.text}`)
const read = async (name: string, bytes: Uint8Array) => lines(await readBlocks(name, bytes))
const problem = (name: string, bytes: Uint8Array) =>
  readBlocks(name, bytes).then(
    () => '읽힘',
    (e: unknown) => (e instanceof ReadError ? e.problem : `다른 오류 ${String(e)}`),
  )

beforeEach(() => {
  // 파일을 밖으로 보내지 않는다: 부르면 바로 실패한다
  vi.stubGlobal('fetch', () => {
    throw new Error('네트워크를 썼다')
  })
})
afterEach(() => vi.unstubAllGlobals())

describe('AC-13002.1 워드(docx)', () => {
  it('AC-13002.1: 제목 모양 · 문단 · 표 줄이 문서 차례로 나온다', async () => {
    const body =
      wp(run('새봄의원 접수 메뉴얼'), '<w:pStyle w:val="a3"/>') +
      wp(run('접수 시간'), '<w:pStyle w:val="1"/>') +
      wp(run('평일은 ') + run('아홉 시부터') + run(' 받아요.')) +
      wp('') +
      wp(run('토요일'), '<w:pStyle w:val="2"/>') +
      wcells([
        ['구분', '시작', '끝'],
        ['오전', '9시', '1시'],
      ]) +
      wp(run('큰 제목을 따온 모양'), '<w:pStyle w:val="my"/>') +
      wp(run('모양 없이 단계만'), '<w:outlineLvl w:val="2"/>') +
      wp(run('끝이에요.'))
    const blocks = await readBlocks('접수.docx', docx(body))
    expect(lines(blocks)).toEqual([
      'head|새봄의원 접수 메뉴얼',
      'head|접수 시간',
      'para|평일은 아홉 시부터 받아요.',
      'head|토요일',
      'row|구분: 오전, 시작: 9시, 끝: 1시',
      'head|큰 제목을 따온 모양',
      'head|모양 없이 단계만',
      'para|끝이에요.',
    ])
    expect(blocks.filter((b) => b.kind === 'head').map((b) => b.level)).toEqual([0, 1, 2, 1, 3])
  })

  it('AC-13002.1: 저절로 붙는 번호와 글머리표도 글로 나온다', async () => {
    const num = (text: string, id: number, level = 0) => wp(run(text), `<w:numPr><w:ilvl w:val="${level}"/><w:numId w:val="${id}"/></w:numPr>`)
    const body = num('접수', 1) + num('초진', 1, 1) + num('재진', 1, 1) + num('수납', 1) + num('현금', 1, 1) + num('신분증', 2) + num('다시 처음부터', 3)
    expect(await read('a.docx', docx(body))).toEqual([
      'para|1. 접수',
      'para|가) 초진',
      'para|나) 재진',
      'para|2. 수납',
      'para|가) 현금',
      'para|• 신분증',
      'para|1. 다시 처음부터',
    ])
  })

  it('AC-13002.1: 지운 글 · 숨긴 글 · 차례 · 필드 코드는 빼고, 넣은 글 · 링크 · 글상자는 넣는다', async () => {
    const box = (text: string) => `<w:txbxContent>${wp(run(text))}</w:txbxContent>`
    const body =
      wp(run('1. 접수 ') + run('3'), '<w:pStyle w:val="10"/>') +
      wp(
        run('예약은 ') +
          `<w:del><w:r><w:delText>메일로 </w:delText></w:r></w:del>` +
          `<w:moveFrom>${run('옮긴 옛 글')}</w:moveFrom>` +
          `<w:ins>${run('전화로 ')}</w:ins>` +
          `<w:hyperlink r:id="x">${run('원무과')}</w:hyperlink>` +
          `<w:r><w:instrText>PAGE</w:instrText></w:r>` +
          run('비밀', '<w:vanish/>') +
          run('에<w:tab/>해요.&lt;꼭&gt; &amp; &#49;번'),
      ) +
      wp(
        run('그림 옆 글') +
          `<w:r><mc:AlternateContent><mc:Choice Requires="wps"><w:drawing><wp:posOffset>123</wp:posOffset>${box('글상자 안 글')}</w:drawing></mc:Choice><mc:Fallback><w:pict>${box('글상자 안 글')}</w:pict></mc:Fallback></mc:AlternateContent></w:r>`,
      ) +
      wp(run('윗줄<w:br/>아랫줄'))
    // 글 안의 탭과 줄바꿈은 run 안에 있는 모양으로 바꾼다
    const xml = body.replace(/<w:t xml:space="preserve">([^<]*)<w:(tab|br)\/>([^<]*)<\/w:t>/g, '<w:t>$1</w:t><w:$2/><w:t>$3</w:t>')
    expect(await read('a.docx', docx(xml))).toEqual(['para|예약은 전화로 원무과에 해요.<꼭> & 1번', 'para|그림 옆 글', 'para|글상자 안 글', 'para|윗줄', 'para|아랫줄'])
  })

  it('AC-13002.1: 각주는 쓰인 문단 바로 뒤, 머리말과 꼬리말은 맨 뒤 따로 나온다', async () => {
    const note = `<w:r><w:footnoteReference w:id="2"/></w:r>`
    const body = wp(run('초진은 신분증을') + note + run(' 확인해요.')) + wp(run('다음 문단.'))
    const bytes = docx(body, {
      'word/footnotes.xml': wpart('footnotes', `<w:footnote w:type="separator" w:id="0">${wp(run('가름줄'))}</w:footnote><w:footnote w:id="2">${wp(run('모바일 신분증도 돼요.'))}</w:footnote>`),
      'word/header1.xml': wpart('hdr', wp(run('새봄의원 안에서만 봄'))),
      'word/header2.xml': wpart('hdr', wp(run('새봄의원 안에서만 봄'))),
      'word/footer1.xml': wpart('ftr', wp(run('- 3 -')) + wp(run('문의는 내선 12번'))),
    })
    expect(await read('a.docx', bytes)).toEqual([
      'para|초진은 신분증을 확인해요.',
      'para|각주: 모바일 신분증도 돼요.',
      'para|다음 문단.',
      'head|머리말과 꼬리말',
      'para|새봄의원 안에서만 봄',
      'para|문의는 내선 12번',
    ])
  })

  it('AC-13002.1: 본문 파일 이름이 다른 docx도 읽는다', async () => {
    const files = docxFiles(wp(run('본문')))
    const { 'word/document.xml': main, ...rest } = files
    const bytes = zip({ ...rest, '_rels/.rels': files['_rels/.rels'].replace('word/document.xml', '/word/document2.xml'), 'word/document2.xml': main })
    expect(await read('a.docx', bytes)).toEqual(['para|본문'])
  })
})

describe('AC-13002.1 한글(hwpx)', () => {
  it('AC-13002.1: 구역 번호 차례로 개요 · 번호 · 문단이 나온다', async () => {
    const secPr = '<hp:secPr id="" outlineShapeIDRef="1"><hp:startNum pageStartsOn="BOTH"/></hp:secPr>'
    const first = hp(secPr + '<hp:ctrl><hp:colPr id=""/></hp:ctrl>' + ht('새봄의원 메뉴얼'), 0, 2) + hp(ht('접수'), 1, 1) + hp(ht('아홉 시<hp:tab width="1"/>부터<hp:fwSpace/>받아요.'))
    const second = hp(ht('번호 하나'), 2) + hp(ht('속 번호'), 3) + hp(ht('번호 둘'), 2) + hp(ht('네모'), 4)
    const blocks = await readBlocks('a.hwpx', hwpx([first, second]))
    expect(lines(blocks)).toEqual([
      'head|새봄의원 메뉴얼',
      'head|1. 접수',
      'para|아홉 시 부터 받아요.',
      'para|1. 번호 하나',
      'para|가. 속 번호',
      'para|2. 번호 둘',
      'para|■ 네모',
    ])
  })

  it('AC-13002.1: 각주 · 글상자 · 머리말 · 지운 글을 제자리에 둔다', async () => {
    const sub = (text: string) => `<hp:subList id="">${hp(ht(text))}</hp:subList>`
    const body =
      hp(
        '<hp:ctrl><hp:header id="1" applyPageType="BOTH">' +
          sub('새봄의원 안에서만 봄') +
          '</hp:header></hp:ctrl><hp:ctrl><hp:footer id="2"><hp:subList>' +
          hp(ht('- ') + '<hp:ctrl><hp:autoNum num="1" numType="PAGE"/></hp:ctrl>' + ht(' -')) +
          '</hp:subList></hp:footer></hp:ctrl>' +
          ht('초진은 신분증을') +
          `<hp:ctrl><hp:footNote number="1">${sub('모바일도 돼요.')}</hp:footNote></hp:ctrl>` +
          ht(' 봐요.<hp:deleteBegin Id="1"/>지운 글<hp:deleteEnd Id="1"/> 꼭이요.'),
      ) +
      hp(`<hp:rect id="1"><hp:drawText><hp:subList>${hp(ht('글상자 안 글'))}</hp:subList></hp:drawText></hp:rect><hp:t/>`) +
      hp('<hp:ctrl><hp:hiddenComment>' + sub('숨은 설명') + '</hp:hiddenComment></hp:ctrl>' + ht('마지막'))
    expect(await read('a.hwpx', hwpx([body]))).toEqual([
      'para|초진은 신분증을 봐요. 꼭이요.',
      'para|각주: 모바일도 돼요.',
      'para|글상자 안 글',
      'para|마지막',
      'head|머리말과 꼬리말',
      'para|새봄의원 안에서만 봄',
    ])
  })
})

describe('AC-13002.1 엑셀 · 글 파일 · 종류 알아보기', () => {
  it('AC-13002.1: 엑셀은 시트 이름이 제목이고 첫 채운 줄이 머리 줄이다. 숨긴 시트는 뺀다', async () => {
    const bytes = workbook([
      { name: '가격', rows: [[], [null, '시술', '가격'], [null, '도수치료 40분', 70000], [null, '주사', 10000]] },
      { name: '옛것', rows: [['옛 가격', 1]], hidden: true },
      { name: '안내', rows: [['1. 접수'], ['신분증을 봐요.'], ['요일', '담당'], ['월', '김하늘'], [null, '이바다']], merges: ['A4:A5'] },
    ])
    expect(await read('a.xlsx', bytes)).toEqual([
      'head|가격',
      'row|시술: 도수치료 40분, 가격: 70000',
      'row|시술: 주사, 가격: 10000',
      'head|안내',
      'para|1. 접수',
      'para|신분증을 봐요.',
      'row|요일: 월, 담당: 김하늘',
      'row|요일: 월, 담당: 이바다',
    ])
  })

  it('AC-13002.1: 옛 엑셀(xls)도 읽는다', async () => {
    const bytes = workbook([{ name: '가격', rows: [['시술', '가격'], ['주사', 10000]] }], 'xls')
    expect(await read('a.xls', bytes)).toEqual(['head|가격', 'row|시술: 주사, 가격: 10000'])
  })

  it('AC-13002.1: 글 파일은 UTF-8 · CP949 · UTF-16 어느 것이든 줄마다 읽는다', async () => {
    // node의 euc-kr 풀이는 '똠' 같은 넓힌 글자를 모른다(브라우저는 안다) → 시험은 두 곳이 같은 글자로 한다
    const text = '# 접수\r\n김하늘 씨는\t아홉 시에 와요.\r\n\r\n=====\r\n끝'
    const want = ['head|접수', 'para|김하늘 씨는 아홉 시에 와요.', 'para|끝']
    const utf16 = Uint8Array.from([0xff, 0xfe, ...Array.from(text).flatMap((c) => [c.charCodeAt(0) & 255, c.charCodeAt(0) >> 8])])
    expect(await read('a.txt', strToU8(text))).toEqual(want)
    expect(await read('a.TXT', strToU8(`\ufeff${text}`))).toEqual(want)
    expect(await read('a.txt', new Uint8Array(encode(text, 'cp949')))).toEqual(want)
    expect(await read('a.txt', utf16)).toEqual(want)
  })

  it('AC-13002.1: 이름이 아니라 속을 보고 종류를 정한다', async () => {
    expect(await read('메뉴얼.txt', docx(wp(run('워드 글'))))).toEqual(['para|워드 글'])
    expect(await read('메뉴얼.hwp', hwpx([hp(ht('한글 글'))]))).toEqual(['para|한글 글'])
    expect(await read('메뉴얼', workbook([{ name: '표', rows: [['가', '나'], ['다', '라']] }]))).toEqual(['head|표', 'row|가: 다, 나: 라'])
  })

  it('AC-13002.1: 글자를 원문 그대로 두되 저장할 수 없는 글자(NUL · 제어 글자 · 짝 잃은 글자)는 뺀다', async () => {
    const [block] = await readBlocks('a.txt', strToU8('가\u0007나\u200b다 ①②㎎ 1,000원 “꼭” 😀\ue000'))
    expect(block.text).toBe('가나다 ①②㎎ 1,000원 “꼭” 😀•')
    const [odd] = await readBlocks('a.docx', docx(wp(run('앞&#0;&#xD800;뒤'))))
    expect(odd.text).toBe('앞뒤')
  })

  it('AC-13002.1: 읽기 코드는 네트워크 · 브라우저 저장소 · 콘솔 · node 전용 기능을 쓰지 않는다', () => {
    const dir = fileURLToPath(new URL('.', import.meta.url))
    const sources = [...readdirSync(dir).filter((f) => !f.includes('.test.')).map((f) => dir + f), fileURLToPath(new URL('../split.ts', import.meta.url))]
    expect(sources.length).toBeGreaterThanOrEqual(11)
    for (const path of sources) {
      expect(readFileSync(path, 'utf8'), path).not.toMatch(/\bfetch\(|XMLHttpRequest|WebSocket|localStorage|sessionStorage|indexedDB|\bconsole\b|\bBuffer\b|from 'node:|require\(|supabase/)
    }
  })
})

describe('AC-13002.2 표 → 줄마다 글 한 줄', () => {
  const p = (text: string): Block => ({ kind: 'para', text })
  const grid = (rows: readonly (readonly string[])[], looks?: readonly (readonly string[])[]): GridCell[] =>
    rows.flatMap((r, row) => r.map((text, col) => ({ row, col, rows: 1, cols: 1, blocks: text ? [p(text)] : [], look: looks?.[row][col] })))
  const texts = (cells: readonly GridCell[]) => tableBlocks(cells).map((b) => b.text)

  it('AC-13002.2: 머리 줄이 있으면 `머리글: 값`, 빈 칸은 건너뛴다', () => {
    expect(tableBlocks(grid([['시술', '시간', '가격'], ['도수치료', '40분', '70,000원'], ['주사', '', '10,000원'], ['', '', '']]))).toEqual([
      { kind: 'row', text: '시술: 도수치료, 시간: 40분, 가격: 70,000원' },
      { kind: 'row', text: '시술: 주사, 가격: 10,000원' },
    ])
  })

  it('AC-13002.2: 때나 횟수의 범위를 적은 칸도 아래가 금액이면 열 이름이다', () => {
    expect(texts(grid([['수당', '2025년', '2026년 1 ~ 6월'], ['밤근무비', '57,300', '61,800']]))).toEqual(['수당: 밤근무비, 2025년: 57,300, 2026년 1 ~ 6월: 61,800'])
    expect(texts(grid([['치료', '1 ~ 5회', '6 ~ 10회'], ['도수', '90,000원', '80,000원']]))).toEqual(['치료: 도수, 1 ~ 5회: 90,000원, 6 ~ 10회: 80,000원'])
    // 아래도 때이면 값이다
    expect(texts(grid([['평일', '9 ~ 18시', '점심 13 ~ 14시'], ['토요일', '9 ~ 13시', '점심 없음']]))).toEqual(['평일 / 9 ~ 18시 / 점심 13 ~ 14시', '토요일 / 9 ~ 13시 / 점심 없음'])
  })

  it('AC-13002.2: 머리 줄이 없으면(첫 줄부터 값) 칸을 ` / `로 잇는다', () => {
    expect(texts(grid([['접수', '09:00', '원무과'], ['점심', '13:00', '쉼']]))).toEqual(['접수 / 09:00 / 원무과', '점심 / 13:00 / 쉼'])
    // 두 칸 표는 이름과 값일 때가 많다: 머리글다운 말이 아니면 머리 줄로 보지 않는다
    expect(texts(grid([['담당자', '김하늘'], ['대신', '이바다']]))).toEqual(['담당자 / 김하늘', '대신 / 이바다'])
    expect(texts(grid([['시술', '걸리는 시간'], ['도수치료', '40분']]))).toEqual(['시술: 도수치료, 걸리는 시간: 40분'])
    // 한 줄뿐이면 머리 줄이 아니다
    expect(texts(grid([['시술', '시간', '가격']]))).toEqual(['시술 / 시간 / 가격'])
  })

  it('AC-13002.2: 칸 바탕색으로 머리 줄과 이름 칸을 가린다', () => {
    const dark = '#ddd'
    expect(texts(grid([['증상', '대처'], ['어지러움', '눕힌다']], [[dark, dark], ['', '']]))).toEqual(['증상: 어지러움, 대처: 눕힌다'])
    expect(texts(grid([['이름', '김하늘', '부서'], ['전화', '내선', '원무']], [[dark, '', ''], [dark, '', '']]))).toEqual(['이름 / 김하늘 / 부서', '전화 / 내선 / 원무'])
  })

  it('AC-13002.2: 합친 칸은 덮는 줄마다 · 덮는 칸의 머리글과 함께 나온다', () => {
    const cell = (row: number, col: number, text: string, rows = 1, cols = 1): GridCell => ({ row, col, rows, cols, blocks: [p(text)] })
    const cells = [
      cell(0, 0, '진료 시간표', 1, 3),
      cell(1, 0, '요일', 2, 1),
      cell(1, 1, '평일', 1, 2),
      cell(2, 1, '오전'),
      cell(2, 2, '오후'),
      cell(3, 0, '월', 2, 1),
      cell(3, 1, '김하늘'),
      cell(3, 2, '이바다'),
      cell(4, 1, '쉼', 1, 2),
      cell(5, 0, '공휴일은 쉬어요', 1, 3),
    ]
    expect(tableBlocks(cells)).toEqual([
      { kind: 'para', text: '진료 시간표' },
      { kind: 'row', text: '요일: 월, 평일 오전: 김하늘, 평일 오후: 이바다' },
      { kind: 'row', text: '요일: 월, 평일 오전·평일 오후: 쉼' },
      { kind: 'row', text: '공휴일은 쉬어요' },
    ])
  })

  it('AC-13002.2: 글 상자처럼 쓴 한 칸 표 · 한 줄기 표는 속 글을 그대로 풀고, 표 안의 표는 괄호로 묶는다', () => {
    const inner: Block[] = [{ kind: 'head', text: '1. 접수' }, p('신분증을 봐요.'), { kind: 'row', text: '가: 1, 나: 2' }]
    expect(tableBlocks([{ row: 0, col: 0, rows: 1, cols: 1, blocks: inner }])).toEqual(inner)
    const cells: GridCell[] = [...grid([['일', '방법', '비고']]), { row: 1, col: 0, rows: 1, cols: 1, blocks: [p('접수')] }, { row: 1, col: 1, rows: 1, cols: 1, blocks: inner }]
    expect(texts(cells)).toEqual(['일: 접수, 방법: 1. 접수 신분증을 봐요. (가: 1, 나: 2)', '일 / 방법 / 비고'].reverse())
  })

  it('AC-13002.2: 쪽마다 되풀이된 머리 줄은 한 번만, 값이 없는 머리글은 잃지 않는다', () => {
    const rows = [['시술', '시간', '비고'], ['주사', '5분', ''], ['시술', '시간', '비고'], ['도수', '40분', '']]
    expect(texts(grid(rows))).toEqual(['시술 / 시간 / 비고', '시술: 주사, 시간: 5분', '시술: 도수, 시간: 40분'])
  })

  it('AC-13002.2: 워드 표 — 합친 칸 · 되풀이 머리 줄 표시 · 표 안의 표 · 한 칸 표', async () => {
    const c = (text: string, props = '') => wtc(wp(run(text)), props)
    const merged = wtable([
      [c('요일'), c('오전'), c('오후')],
      [c('월', '<w:vMerge w:val="restart"/>'), c('김하늘'), c('이바다')],
      [c('', '<w:vMerge/>'), c('쉼', '<w:gridSpan w:val="2"/>')],
    ])
    const marked = wcells([['증상', '대처'], ['어지러움', '눕힌다']]).replace('<w:tr>', '<w:tr><w:trPr><w:tblHeader/></w:trPr>')
    const nested = wtable([[wtc(wp(run('바깥'))), wtc(wcells([['가', '나'], ['다', '라']]) + wp('')), wtc(wp(run('끝')))]])
    const box = wtable([[wtc(wp(run('접수'), '<w:pStyle w:val="1"/>') + wp(run('첫 줄.')) + wp(run('둘째 줄.')))]])
    expect(await read('a.docx', docx(merged + wp(run('사이')) + marked + nested + box))).toEqual([
      'row|요일: 월, 오전: 김하늘, 오후: 이바다',
      'row|요일: 월, 오전·오후: 쉼',
      'para|사이',
      'row|증상: 어지러움, 대처: 눕힌다',
      'row|바깥 / (가 / 나) (다 / 라) / 끝',
      'head|접수',
      'para|첫 줄.',
      'para|둘째 줄.',
    ])
  })

  it('AC-13002.2: 한글(hwpx) 표 — 설명 글 · 합친 칸 · 제목 칸 · 바탕색', async () => {
    const cells = htable(
      [
        { at: [0, 0], inner: hp(ht('증상')), head: true },
        { at: [0, 1], inner: hp(ht('대처')), head: true },
        { at: [1, 0], span: [2, 1], inner: hp(ht('어지러움')) },
        { at: [1, 1], inner: hp(ht('눕힌다')) + hp(ht('물을 준다')) },
        { at: [2, 1], inner: hp(ht('원장님을 부른다')) },
      ],
      hp(ht('표 ') + '<hp:ctrl><hp:autoNum num="2" numType="TABLE"/></hp:ctrl>' + ht('. 응급')),
    )
    const filled = htable([
      { at: [0, 0], inner: hp(ht('물건')), fill: 2 },
      { at: [0, 1], inner: hp(ht('자리')), fill: 2 },
      { at: [1, 0], inner: hp(ht('거즈')) },
      { at: [1, 1], inner: hp(ht('둘째 서랍')) },
    ])
    expect(await read('a.hwpx', hwpx([hp(ht('아래 표대로 해요.') + cells) + hp(filled + '<hp:t/>')]))).toEqual([
      'para|아래 표대로 해요.',
      'para|표 2. 응급',
      'row|증상: 어지러움, 대처: 눕힌다 물을 준다',
      'row|증상: 어지러움, 대처: 원장님을 부른다',
      'row|물건: 거즈, 자리: 둘째 서랍',
    ])
  })
})

describe('AC-13002.4 읽지 못하는 파일은 까닭 하나로 멈춘다', () => {
  const body = docxFiles(wp(run('글')))

  it('AC-13002.4: 빈 파일 · 글자 없는 문서 → empty', async () => {
    expect(await problem('a.txt', new Uint8Array(0))).toBe('empty')
    expect(await problem('a.txt', strToU8(' \r\n\t\n----\n'))).toBe('empty')
    expect(await problem('a.docx', docx(wp('')))).toBe('empty')
    // 본문이 비었으면 머리말만으로 읽혔다고 하지 않는다
    expect(await problem('a.docx', docx(wp(''), { 'word/header1.xml': wpart('hdr', wp(run('새봄의원'))) }))).toBe('empty')
    expect(await problem('a.xlsx', workbook([{ name: 'Sheet1', rows: [[]] }]))).toBe('empty')
  })

  it('AC-13002.4: 모르는 종류 · 깨진 파일 → kind', async () => {
    expect(await problem('a.png', Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3]))).toBe('kind')
    expect(await problem('a.csv', strToU8('가,나'))).toBe('kind')
    expect(await problem('a.txt', Uint8Array.from([0, 1, 2, 0, 5, 0xff, 0xff]))).toBe('kind')
    expect(await problem('a.zip', zip({ 'a.txt': '글' }))).toBe('kind')
    expect(await problem('a.hwp', strToU8('HWP Document File V3.00 \u001a\u0001\u0002'))).toBe('kind')
    expect(await problem('a.doc', cfbOf({ '/WordDocument': new Uint8Array(5000) }))).toBe('kind')
    const whole = docx(wp(run('글 '.repeat(3000))))
    expect(await problem('a.docx', whole.subarray(0, whole.length - 400))).toBe('kind')
    // 속 XML이 중간에서 끊김: 읽힌 데까지만 주지 않는다
    expect(await problem('a.docx', zip({ ...body, 'word/document.xml': body['word/document.xml'].replace('</w:body></w:document>', '') }))).toBe('kind')
    const hwpxBody = hwpxFiles([hp(ht('글')) + '<hp:p><hp:run>'])
    expect(await problem('a.hwpx', zip(hwpxBody))).toBe('kind')
    // 개요 단계가 터무니없이 커도 멈추거나 기억을 다 쓰지 않는다
    const files = hwpxFiles([hp(ht('접수'), 1) + hp(ht('가.'))])
    const deep = files['Contents/header.xml'].replace('type="OUTLINE" idRef="0" level="0"', 'type="OUTLINE" idRef="0" level="900000000"')
    expect(deep).toContain('level="900000000"')
    expect(await read('a.hwpx', zip({ ...files, 'Contents/header.xml': deep }))).toEqual(['head|접수', 'para|가.'])
    // 눌러 담은 글의 한 바이트가 바뀜
    const broken = zip({ ...body, 'word/document.xml': body['word/document.xml'].replace('글', '가나다라마바사아자차카타파하'.repeat(40)) })
    const at = broken.findIndex((_, i) => String.fromCharCode(...broken.subarray(i, i + 17)) === 'word/document.xml')
    broken[at + 17 + 60] ^= 0x55
    expect(await problem('a.docx', broken)).toBe('kind')
  })

  it('AC-13002.4: 암호 걸린 워드 · 엑셀 · 한글 · zip → locked', async () => {
    expect(await problem('a.docx', cfbOf({ '/EncryptionInfo': new Uint8Array(64), '/EncryptedPackage': new Uint8Array(5000) }))).toBe('locked')
    const locked = '<odf:manifest><odf:file-entry odf:full-path="Contents/section0.xml"><odf:encryption-data/></odf:file-entry></odf:manifest>'
    expect(await problem('a.hwpx', hwpx([hp(ht('글'))], { 'META-INF/manifest.xml': locked }))).toBe('locked')
    const flagged = docx(wp(run('글')))
    for (let i = 0; i < flagged.length - 4; i++) {
      if (flagged[i] !== 0x50 || flagged[i + 1] !== 0x4b) continue
      if (flagged[i + 2] === 3) flagged[i + 6] |= 1
      if (flagged[i + 2] === 1) flagged[i + 8] |= 1
    }
    expect(await problem('a.docx', flagged)).toBe('locked')
  })

  it('AC-13002.4: 20MB를 넘는 파일 · 풀면 200MB를 넘는 zip → big', async () => {
    const limit = 20 * 1024 * 1024
    expect(await problem('a.txt', new Uint8Array(limit + 1).fill(97))).toBe('big')
    // 목록에 적힌 크기로, 풀기 전에
    expect(await problem('a.docx', lieSize(zip(body), 'word/styles.xml', 201 * 1024 * 1024))).toBe('big')
    expect(await problem('a.xlsx', lieSize(workbook([{ name: '가', rows: [['나']] }]), 'xl/workbook.xml', 0xffffffff))).toBe('big')
  })

  it('AC-13002.4: 목록에 작게 적어 둔 거짓 크기는 풀면서 잡는다', async () => {
    const huge = new Uint8Array(201 * 1024 * 1024).fill(32)
    const bomb = zip({ ...body, 'word/document.xml': huge })
    expect(bomb.length).toBeLessThan(2 * 1024 * 1024)
    expect(await problem('a.docx', lieSize(bomb, 'word/document.xml', 1000))).toBe('big')
    // 크기가 조금만 달라도(끊긴 글) 읽힌 데까지만 주지 않는다
    expect(await problem('a.docx', lieSize(zip(body), 'word/document.xml', 100))).toBe('kind')
    expect(await problem('a.xlsx', lieSize(workbook([{ name: '가', rows: [['나']] }]), 'xl/worksheets/sheet1.xml', 100))).toBe('kind')
  }, 60_000)

  it('AC-13002.4: 글이 너무 많으면(꼭지 1,000개를 넘음) long', async () => {
    const sections = (n: number) => strToU8(Array.from({ length: n }, (_, i) => `# 제목 ${i}\n글 ${i}`).join('\n'))
    expect(splitSections(await readBlocks('a.txt', sections(1000)), '메뉴얼')).toHaveLength(1000)
    const blocks = await readBlocks('a.txt', sections(1001))
    expect(() => splitSections(blocks, '메뉴얼')).toThrow(expect.objectContaining({ problem: 'long' }))
    // 꼭지로 나누기 전에도 넘을 것이 뻔하면 바로 멈춘다
    expect(await problem('a.txt', strToU8('가나다라마바사아자차 '.repeat(100_000)))).toBe('long')
  })
})
