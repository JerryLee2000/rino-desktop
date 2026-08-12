/**
 * Parses an app-owned JSON document and tolerates trailing bytes left behind by
 * an interrupted/legacy write. The first complete JSON value remains the source
 * of truth, so valid task data can still boot and will be normalized on the next
 * successful store write.
 */
export function parseJsonDocument<T>(raw: string): T {
  try {
    return JSON.parse(raw) as T
  } catch (originalError) {
    const start = raw.search(/\S/)
    if (start < 0 || (raw[start] !== '{' && raw[start] !== '[')) throw originalError

    let depth = 0
    let inString = false
    let escaped = false
    for (let index = start; index < raw.length; index += 1) {
      const char = raw[index]
      if (inString) {
        if (escaped) escaped = false
        else if (char === '\\') escaped = true
        else if (char === '"') inString = false
        continue
      }

      if (char === '"') {
        inString = true
        continue
      }
      if (char === '{' || char === '[') depth += 1
      else if (char === '}' || char === ']') depth -= 1

      if (depth === 0) {
        const trailing = raw.slice(index + 1)
        if (!trailing.trim()) throw originalError
        return JSON.parse(raw.slice(start, index + 1)) as T
      }
      if (depth < 0) break
    }

    throw originalError
  }
}
