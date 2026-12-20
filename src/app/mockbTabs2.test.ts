import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import ts from 'typescript'
import { expect, it } from 'vitest'

const folders = [
  'inventory', 'contacts', 'forms', 'library', 'staff', 'settings', 'ai-report',
  'consulting', 'location', 'admin', 'clinic', 'install', 'autoUpload', 'preview',
]

// TASK-2의 병원 정보와 시험 파일은 읽기 전에 제외한다.
const roots = folders.map((folder) => `src/components/${folder}/`)
const tracked = execFileSync('git', ['ls-files', '-z', '--', ...roots], { cwd: process.cwd(), encoding: 'utf8' }).split('\0')
const files = tracked.filter((file) =>
  roots.some((root) => file.startsWith(root)) && file.endsWith('.tsx') &&
  !/\.(test|spec)\.tsx$/.test(file) && file !== 'src/components/settings/ClinicProfileCard.tsx'
)

// 한 상자 안에서만 찾는다. 가운데 뜨는 확인 창과 오른쪽 고정 판은 알림 띠가 아니다.
function bottomCenter(classes: string) {
  const tokens = new Set(classes.split(/[\s"'`{}]+/))
  return tokens.has('fixed') && [...tokens].some((t) => t.startsWith('bottom-')) && (
    tokens.has('left-1/2') ||
    (tokens.has('inset-x-0') && tokens.has('mx-auto'))
  )
}

function inspect(file: string) {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.Latest)
  const boxes: string[] = []
  const imports = new Set<string>()
  const rendered = new Set<string>()
  function visit(node: ts.Node) {
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier)) {
      const path = node.moduleSpecifier.text
      if (path !== '@/components/ui/Toast' && resolve(dirname(file), path) !== resolve('src/components/ui/Toast')) return
      const bindings = node.importClause?.namedBindings
      if (bindings && ts.isNamedImports(bindings)) {
        for (const spec of bindings.elements) {
          if ((spec.propertyName ?? spec.name).text === 'Toast') imports.add(spec.name.text)
        }
      }
    }
    if (ts.isJsxOpeningElement(node) || ts.isJsxSelfClosingElement(node)) rendered.add(node.tagName.getText(source))
    // className 대신 따로 둔 모양 상수도 검사한다.
    const attr = ts.isJsxAttribute(node) && node.name.getText(source) === 'className'
    const constant = ts.isVariableDeclaration(node) && node.initializer &&
      (ts.isStringLiteralLike(node.initializer) || ts.isTemplateExpression(node.initializer))
    if ((attr || constant) && node.initializer) {
      if (bottomCenter(node.initializer.getText(source))) {
        const { line } = source.getLineAndCharacterOfPosition(node.getStart(source))
        boxes.push(`${file}:${line + 1}`)
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return { file, boxes, toast: [...imports].some((name) => rendered.has(name)) }
}

const screens = files.map(inspect)

it('AC-17209.2 묶음 2의 화면에는 아래 가운데에 고정한 자체 알림 띠가 없다', () => {
  // clinic에는 현재 ts 파일만 있다. tsx가 생기면 같은 검사에 들어간다.
  for (const root of roots) expect(tracked.some((file) => file.startsWith(root)), root).toBe(true)
  expect(screens.flatMap((screen) => screen.boxes)).toEqual([])
})

// 알림을 지우거나 import만 남겨도 실패해야 한다. 화면이 전용 알림 부품을 거쳐도 된다.
it.each(['contacts', 'library', 'staff/leave', 'ai-report'])('AC-17209.2 %s 알림 띠는 공용 Toast를 그린다', (folder) => {
  expect(screens.some(({ file, toast }) => file.startsWith(`src/components/${folder}/`) && toast)).toBe(true)
})
