import { describe, expect, it } from 'vitest'
import { DEFAULT_RUNTIME } from '../src/lib/mediai/config'
import { assertResumeRuntime, parseAccuracyArgs } from './mediai-accuracy-options'

const QUALITY = { model: 'example/local:8b', profile: 'quality' } as const

describe('MediAi 정확도 시험 실행 설정', () => {
  it.each(['A', 'B', 'C', 'A01'])('기존 %s 선택과 기본 모델을 유지한다', (input) => {
    expect(parseAccuracyArgs([input])).toEqual({ input, output: null, find: false, runtime: DEFAULT_RUNTIME })
  })

  it('파일과 출력 경로 사이에 설정을 넣어도 위치 인자가 밀리지 않는다', () => {
    expect(parseAccuracyArgs(['questions.json', '--model', QUALITY.model, '--profile', 'quality', 'answers.json'])).toEqual({
      input: 'questions.json', output: 'answers.json', find: false, runtime: QUALITY,
    })
    expect(parseAccuracyArgs(['--profile', 'quality', '--model', QUALITY.model, 'questions.json'])).toMatchObject({
      output: 'questions-answers.json', runtime: QUALITY,
    })
  })

  it('찾기만 하는 모드와 모델 또는 실행 방식 하나만 고르는 것을 지원한다', () => {
    expect(parseAccuracyArgs(['A', '--find', '--model', QUALITY.model])).toMatchObject({ find: true, runtime: { ...DEFAULT_RUNTIME, model: QUALITY.model } })
    expect(parseAccuracyArgs(['A', '--profile', 'quality'])).toMatchObject({ runtime: { ...DEFAULT_RUNTIME, profile: 'quality' } })
  })

  it.each([
    [], ['A', '--model'], ['A', '--model', '--profile', 'quality'], ['A', '--profile'],
    ['A', '--profile', 'fast'], ['A', '--model', 'remote-cloud'], ['A', '--model', '../model'],
    ['A', '--model', 'model one'], ['A', '--unknown'], ['A', '--find', '--find'],
    ['A', '--model', 'one', '--model', 'two'], ['A', '--profile', 'quality', '--profile', 'standard'],
    ['A', 'unused.json'], ['questions.json', 'one.json', 'two.json'], ['questions.json', '--find'],
    ['questions.json', 'questions.json'],
  ])('잘못되거나 모호한 인자를 실행 전에 거부한다: %j', (...args) => {
    expect(() => parseAccuracyArgs(args)).toThrow()
  })
})

describe('MediAi 정확도 결과 이어받기', () => {
  it('빈 배열과 모든 행의 실행 설정이 같은 결과만 허용한다', () => {
    expect(() => assertResumeRuntime([], QUALITY)).not.toThrow()
    const rows = [{ id: 'fake-1', runtime: { ...QUALITY } }, { id: 'fake-2', runtime: { ...QUALITY } }]
    const before = JSON.stringify(rows)
    expect(() => assertResumeRuntime(rows, QUALITY)).not.toThrow()
    expect(JSON.stringify(rows)).toBe(before)
  })

  it.each([
    [{ id: 'fake-1' }],
    [{ runtime: { model: QUALITY.model } }],
    [{ runtime: { ...QUALITY, model: 'another:8b' } }],
    [{ runtime: { ...QUALITY, profile: 'standard' } }],
    [{ runtime: QUALITY }, { runtime: DEFAULT_RUNTIME }],
    [null],
  ])('모델·실행 방식이 없거나 다른 행이 하나라도 있으면 새 출력 경로를 안내한다: %j', (...rows) => {
    expect(() => assertResumeRuntime(rows, QUALITY)).toThrow('새 출력 파일 경로')
  })

  it('메타데이터 없는 예전 결과는 기본 모델로도 추측해서 잇지 않는다', () => {
    expect(() => assertResumeRuntime([{ id: 'fake-1' }], DEFAULT_RUNTIME)).toThrow('새 출력 파일 경로')
  })

  it.each([null, {}, 'not an array'])('배열이 아닌 결과는 거부한다: %j', (rows) => {
    expect(() => assertResumeRuntime(rows, QUALITY)).toThrow('새 출력 파일 경로')
  })
})
