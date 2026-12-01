export interface SseDecoder {
  /** Feeds the next piece of decoded text and returns the data of every event it completes. */
  push(text: string): string[]
}

// Server-sent events as DeepSeek uses them: only `data` fields matter, comments such as
// `: keep-alive` are skipped, and pieces may split lines (even CRLF) anywhere.
export function createSseDecoder(): SseDecoder {
  let buffer = ''
  let data: string[] | undefined

  function readLine(line: string, events: string[]) {
    if (line === '') {
      if (data) events.push(data.join('\n'))
      data = undefined
      return
    }
    const colon = line.indexOf(':')
    const field = colon < 0 ? line : line.slice(0, colon)
    if (field !== 'data') return
    const value = colon < 0 ? '' : line.slice(colon + 1)
    ;(data ??= []).push(value.startsWith(' ') ? value.slice(1) : value)
  }

  return {
    push(text) {
      buffer += text
      // A trailing CR may be the first half of a CRLF, so it waits for the next piece.
      const end = buffer.endsWith('\r') ? buffer.length - 1 : buffer.length
      const lines = buffer.slice(0, end).split(/\r\n|\r|\n/)
      buffer = (lines.pop() ?? '') + buffer.slice(end)
      const events: string[] = []
      for (const line of lines) readLine(line, events)
      return events
    }
  }
}
