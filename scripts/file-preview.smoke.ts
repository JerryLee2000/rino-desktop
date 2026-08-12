import { mkdir, realpath, rm, writeFile } from 'node:fs/promises'
import { join, normalize } from 'node:path'
import { tmpdir } from 'node:os'
import * as XLSX from 'xlsx'

import { SessionHost } from '../src/main/session-host.js'
import { ipcChannels } from '../src/main/ipc.js'

type Handler = (event?: unknown, payload?: any) => unknown

const root = join(tmpdir(), `rino-file-preview-${process.pid}`)
const workspace = join(root, 'workspace')
const userDataPath = join(root, 'state')
const handlers = new Map<string, Handler>()

const samePath = (left: string, right: string) => {
  const normalizedLeft = normalize(left)
  const normalizedRight = normalize(right)
  return process.platform === 'win32'
    ? normalizedLeft.toLocaleLowerCase('en-US') === normalizedRight.toLocaleLowerCase('en-US')
    : normalizedLeft === normalizedRight
}

try {
  await mkdir(join(workspace, 'generated', 'image-output'), { recursive: true })
  await writeFile(join(workspace, 'README.md'), '# Rino preview\n\nMarkdown renderer smoke test.')
  await writeFile(join(workspace, 'sample.ts'), 'export const preview = true\n')
  await writeFile(join(workspace, 'sample.csv'), 'name,value\nRino,1\n')
  await writeFile(join(workspace, 'sample.docx'), Buffer.from('docx-classification-smoke'))
  await writeFile(join(workspace, 'sample.pdf'), Buffer.from('%PDF-1.4\n% smoke fixture\n'))
  await writeFile(
    join(workspace, 'generated', 'image-output', 'demo-text2image.jpg'),
    Buffer.from('/9j/4AAQSkZJRgABAQEASABIAAD/2wBDAP//////////////////////////////////////////////////////////////////////////////////////2wBDAf//////////////////////////////////////////////////////////////////////////////////////wAARCAABAAEDASIAAhEBAxEB/8QAFQABAQAAAAAAAAAAAAAAAAAAAAX/xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oADAMBAAIQAxAAAAF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABBQJ//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAwEBPwF//8QAFBEBAAAAAAAAAAAAAAAAAAAAAP/aAAgBAgEBPwF//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQAGPwJ//8QAFBABAAAAAAAAAAAAAAAAAAAAAP/aAAgBAQABPyF//9oADAMBAAIAAwAAABD/xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAEDAQE/EF//xAAUEQEAAAAAAAAAAAAAAAAAAAAA/9oACAECAQE/EF//xAAUEAEAAAAAAAAAAAAAAAAAAAAA/9oACAEBAAE/EF//2Q==', 'base64'),
  )

  const workbook = XLSX.utils.book_new()
  XLSX.utils.book_append_sheet(workbook, XLSX.utils.aoa_to_sheet([
    ['Name', 'Status'],
    ['Rino', 'Ready'],
  ]), 'Overview')
  await writeFile(join(workspace, 'sample.xlsx'), XLSX.write(workbook, { type: 'buffer', bookType: 'xlsx' }))

  const host = new SessionHost({
    userDataPath,
    handle: (channel, handler) => handlers.set(channel, handler),
  })
  host.registerIpc()
  const invoke = async (channel: string, payload?: unknown) => {
    const handler = handlers.get(channel)
    if (!handler) throw new Error(`Missing handler: ${channel}`)
    return await handler(undefined, payload) as any
  }

  const selected = await invoke(ipcChannels.setWorkspace, { path: workspace })
  if (!selected.ok) throw new Error(selected.error)

  const cases = [
    ['README.md', 'markdown'],
    ['sample.ts', 'code'],
    ['sample.csv', 'spreadsheet'],
    ['sample.xlsx', 'spreadsheet'],
    ['sample.docx', 'document'],
    ['sample.pdf', 'pdf'],
    [join(workspace, 'generated', 'image-output', 'demo-text2image.jpg'), 'image'],
  ] as const

  for (const [path, expected] of cases) {
    const result = await invoke(ipcChannels.filePreview, { path })
    if (!result.ok || result.kind !== expected) {
      throw new Error(`${path}: expected ${expected}, received ${JSON.stringify(result)}`)
    }
  }

  const repaired = await invoke(ipcChannels.filePreview, {
    path: 'D:\\Augment\\Test\\rino-test\\demo-text2image.jpg',
  })
  if (!repaired.ok || repaired.resolvedFrom !== 'workspace-search' || !repaired.path.endsWith('demo-text2image.jpg')) {
    throw new Error(`Workspace path recovery failed: ${JSON.stringify(repaired)}`)
  }

  const meta = await invoke(ipcChannels.filePreviewMeta, { path: 'sample.xlsx' })
  const expectedSpreadsheetPath = await realpath(join(workspace, 'sample.xlsx'))
  if (!meta.ok || !Number.isFinite(meta.modifiedAt) || meta.modifiedAt <= 0 || !samePath(meta.path, expectedSpreadsheetPath)) {
    throw new Error(`Preview metadata failed: ${JSON.stringify(meta)}`)
  }

  await host.shutdown()
  console.log('File preview smoke test passed')
} finally {
  await rm(root, { recursive: true, force: true })
}
