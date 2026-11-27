export function apiDetail(body: unknown, fallback: string): string {
  if (typeof body !== 'object' || body === null || !('detail' in body)) return fallback
  if (typeof body.detail === 'string') return body.detail
  if (Array.isArray(body.detail)) {
    const messages = body.detail.flatMap((entry: unknown) => {
      if (typeof entry === 'object' && entry !== null && 'msg' in entry && typeof entry.msg === 'string') {
        return [entry.msg]
      }
      return []
    })
    if (messages.length) return messages.join('. ')
  }
  return fallback
}
