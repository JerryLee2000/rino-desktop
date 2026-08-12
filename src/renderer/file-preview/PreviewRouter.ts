import type { FilePreviewKind } from '../../shared/types.js'

const extensionKinds: Record<string, FilePreviewKind> = {
  pdf: 'pdf',
  docx: 'document',
  xlsx: 'spreadsheet',
  xls: 'spreadsheet',
  csv: 'spreadsheet',
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  svg: 'image',
  md: 'markdown',
  mdx: 'markdown',
  txt: 'text',
  log: 'text',
  mp4: 'video',
  webm: 'video',
  mov: 'video',
  mp3: 'audio',
  wav: 'audio',
  ogg: 'audio',
}

const codeExtensions = new Set([
  'ts', 'tsx', 'js', 'jsx', 'json', 'jsonl', 'css', 'scss', 'less', 'html', 'htm',
  'xml', 'yaml', 'yml', 'toml', 'ini', 'env', 'py', 'rs', 'go', 'java', 'c', 'h',
  'cpp', 'hpp', 'cs', 'php', 'rb', 'swift', 'kt', 'kts', 'sql', 'sh', 'ps1', 'bat', 'cmd',
])

export function resolvePreviewKind(path: string): FilePreviewKind {
  const extension = path.split('.').pop()?.toLowerCase() || ''
  return extensionKinds[extension] || (codeExtensions.has(extension) ? 'code' : 'system')
}

export function monacoLanguage(extension: string): string {
  return ({
    ts: 'typescript', tsx: 'typescript', js: 'javascript', jsx: 'javascript',
    json: 'json', jsonl: 'json', css: 'css', scss: 'scss', less: 'less',
    html: 'html', htm: 'html', xml: 'xml', yaml: 'yaml', yml: 'yaml',
    md: 'markdown', mdx: 'markdown', py: 'python', rs: 'rust', go: 'go',
    java: 'java', c: 'c', h: 'c', cpp: 'cpp', hpp: 'cpp', cs: 'csharp',
    php: 'php', rb: 'ruby', swift: 'swift', kt: 'kotlin', kts: 'kotlin',
    sql: 'sql', sh: 'shell', ps1: 'powershell', bat: 'bat', cmd: 'bat',
  } as Record<string, string>)[extension.toLowerCase()] || 'plaintext'
}
