import { describe, expect, it } from 'vitest'
import { configOf, DEFAULT_RUNTIME, validRuntime } from './config'

describe('AC-13004.10: AI 컴퓨터의 답변 모델 설정', () => {
  it('AC-13004.10: 기존 주소는 기존 기본 모델과 한도로 열린다', () => {
    expect(configOf('')).toEqual({ model: 'qwen3.5:4b', profile: 'standard' })
    expect(configOf('#')).toEqual(DEFAULT_RUNTIME)
  })

  it('AC-13004.10: 설정은 주소의 # 뒤에서만 읽고 설치된 모델 선택을 전달한다', () => {
    expect(configOf('#model=clinic%2Fanswer%3Alatest&profile=quality')).toEqual({ model: 'clinic/answer:latest', profile: 'quality' })
    expect(configOf('#profile=standard&model=qwen3.5%3A4b')).toEqual(DEFAULT_RUNTIME)
    expect(configOf('?model=clinic/answer:latest&profile=quality')).toBeNull()
  })

  it.each([
    '#model=clinic:latest', '#profile=quality', '#model=&profile=quality',
    '#model=clinic:latest&profile=fast', '#model=clinic:latest&profile=quality&extra=1',
    '#model=clinic:latest&model=qwen3.5:4b&profile=quality',
    '#model=clinic:latest&profile=quality&profile=standard',
    '#model=https%3A%2F%2Fexample.invalid&profile=quality',
    '#model=answer%3Acloud&profile=quality', '#model=answer-cloud&profile=quality',
    '#model=answer%2F..%2Fother&profile=quality', '#model=answer%2F%2Fother&profile=quality',
    '#model=answer%0Aother&profile=quality', '#model=answer%22&profile=quality',
    `#model=${'x'.repeat(121)}&profile=quality`, '#model=%E0%A4%A&profile=quality',
  ])('AC-13004.10: 잘못된 설정은 기본 모델로 바꾸지 않고 멈춘다: %s', (hash) => {
    expect(configOf(hash)).toBeNull()
  })

  it('AC-13004.10: 설정 객체는 모델 이름과 정해진 성능 선택만 받는다', () => {
    expect(validRuntime({ model: 'clinic:latest', profile: 'quality' })).toEqual({ model: 'clinic:latest', profile: 'quality' })
    for (const input of [null, [], {}, { model: 1, profile: 'standard' }, { model: 'clinic', profile: 'standard', endpoint: 'elsewhere' }]) {
      expect(validRuntime(input)).toBeNull()
    }
    const input = { model: 'clinic:latest', profile: 'quality' }
    const copy = validRuntime(input)
    input.model = 'other:cloud'
    expect(copy?.model).toBe('clinic:latest')
  })
})
