import { describeFiles } from './describe-files.js'

const file = (n) => ({ name: `f${n}.pgp`, size: n })

describe('describeFiles', () => {
  it('says when there are no files', () => {
    expect(describeFiles([])).toBe('no files')
  })

  it('names one file and its size', () => {
    expect(describeFiles([file(1)])).toBe('1 file: f1.pgp (1 bytes)')
  })

  it('names each file and its size', () => {
    expect(describeFiles([file(1), file(2)])).toBe(
      '2 files: f1.pgp (1 bytes), f2.pgp (2 bytes)'
    )
  })

  it('names the first 20 files and counts the rest', () => {
    const files = Array.from({ length: 23 }, (_, i) => file(i + 1))

    const described = describeFiles(files)

    expect(described).toMatch(/^23 files: f1\.pgp \(1 bytes\), /)
    expect(described).toContain('f20.pgp (20 bytes) and 3 more')
    expect(described).not.toContain('f21.pgp')
  })
})
