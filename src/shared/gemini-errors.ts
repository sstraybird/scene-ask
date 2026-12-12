export function redactSecrets(text: string, secrets: string[]): string {
  let output = text
  for (const secret of secrets) {
    const trimmed = secret.trim()
    if (trimmed.length < 4) continue
    output = output.split(trimmed).join('***')
  }
  return output.replace(/([?&]key=)[^&\s]+/gi, '$1***')
}

export function isMissingFileError(status: number, message: string): boolean {
  const text = message.toLowerCase()
  if (/api[ _-]?key|unauthenticated|api_key_invalid|permission denied: consumer/.test(text)) {
    return false
  }
  if (/models\/|model[^\n]{0,40}not found|is not found[^\n]{0,40}model/.test(text) && !/file/.test(text)) {
    return false
  }
  if (status === 404 && /requested entity was not found/.test(text) && !/model/.test(text)) {
    return true
  }
  if (/file/.test(text) && /not found|does not exist|no longer|expired|denied|permission|invalid/.test(text)) {
    return true
  }
  if (/requested entity was not found/.test(text) && !/model/.test(text)) return true
  return false
}
