import { describe, expect, it } from 'vitest'
import { isMissingFileError, redactSecrets } from './gemini-errors'

describe('gemini errors', () => {
  it('redacts the api key and query secrets', () => {
    const key = 'AIza-secret-value'
    const text = redactSecrets(`bad key ${key} at https://example.test/upload?key=${key}&alt=json`, [key])
    expect(text).not.toContain(key)
    expect(text).toContain('***')
  })

  it('recognizes a missing file without treating a bad model or key as one', () => {
    expect(isMissingFileError(403, 'You do not have permission to access the File or it may not exist.')).toBe(true)
    expect(isMissingFileError(404, 'Requested entity was not found.')).toBe(true)
    expect(isMissingFileError(404, 'models/gemini-missing is not found')).toBe(false)
    expect(isMissingFileError(400, 'API key not valid. Please pass a valid API key.')).toBe(false)
  })
})
