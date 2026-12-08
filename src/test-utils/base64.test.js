import { fromBase64, toBase64 } from './base64.js'

describe('toBase64', () => {
  it('encodes text as base64', () => {
    expect(toBase64('hello')).toBe('aGVsbG8=')
  })
})

describe('fromBase64', () => {
  it('decodes base64 to text', () => {
    expect(fromBase64('aGVsbG8=')).toBe('hello')
  })
})
