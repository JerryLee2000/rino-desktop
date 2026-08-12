import type { FilePreviewSuccess } from '../../shared/types.js'

export interface PreviewAnnotation {
  id: string
  targetType: 'file'
  target: { path: string }
  fileType: string
  locator: {
    page?: number
    sheet?: string
    cell?: string
    lineStart?: number
    lineEnd?: number
    timestamp?: number
    rect?: { x: number; y: number; width: number; height: number }
  }
  selectedText?: string
  comment: string
  createdAt: number
}

export interface FileRendererProps {
  file: FilePreviewSuccess
  annotate: boolean
  onSemanticSelection?: (locator: PreviewAnnotation['locator'], selectedText?: string) => void
}

export function decodeBase64(value = ''): Uint8Array {
  const binary = window.atob(value)
  const bytes = new Uint8Array(binary.length)
  for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index)
  return bytes
}
