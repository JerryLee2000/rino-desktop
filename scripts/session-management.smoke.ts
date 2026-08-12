import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { TaskStore } from '../src/main/db/tasks.js'
import { deleteGrokSession, listGrokSessions } from '../src/main/grok/sessions.js'
import { deriveTaskTitle, generatedTaskTitle, shouldRefreshAutoTitle } from '../src/main/task-title.js'

const root = mkdtempSync(join(tmpdir(), 'grok-workbench-sessions-'))
const sessionsRoot = join(root, 'sessions')
const sessionId = '019fa63a-e40b-75a2-a7b7-97ce0342a008'
const sessionPath = join(sessionsRoot, 'workspace-group', sessionId)
const outsidePath = join(root, 'keep.txt')

try {
  mkdirSync(sessionPath, { recursive: true })
  writeFileSync(join(sessionPath, 'summary.json'), JSON.stringify({
    info: { cwd: 'D:\\project', generated_title: 'Managed session' },
  }), 'utf8')
  writeFileSync(outsidePath, 'keep', 'utf8')

  const listed = await listGrokSessions(undefined, sessionsRoot)
  assert.equal(listed.some(session => session.sessionId === sessionId), true)
  assert.equal(listed.find(session => session.sessionId === sessionId)?.title, 'Managed session')
  assert.equal(deriveTaskTitle('1. 请帮我排查桌面端启动卡顿，并修复重复启动问题'), '排查桌面端启动卡顿，并修复重复启动问题')
  assert.equal(deriveTaskTitle('Please review this project and improve the workspace layout.'), 'review this project and improve the workspace layout')
  assert.equal(generatedTaskTitle('  中文项目启动问题  '), '中文项目启动问题')

  const store = new TaskStore(join(root, 'tasks.json'))
  const task = await store.create({ title: 'Linked task', workspace: 'D:\\project' })
  assert.equal(task.titleSource, 'auto')
  assert.equal(shouldRefreshAutoTitle({ ...task, lastPromptPreview: 'Linked task' }), true)
  await store.update(task.id, { grokSessionId: sessionId, status: 'completed' })
  await store.update(task.id, { title: '手动命名', titleSource: 'manual' })
  assert.equal(shouldRefreshAutoTitle((await store.get(task.id))!), false)
  const affected = await store.unlinkSession(sessionId)
  assert.deepEqual(affected, [task.id])
  assert.equal((await store.get(task.id))?.grokSessionId, undefined)
  assert.equal((await store.get(task.id))?.status, 'idle')

  const taskFile = join(root, 'tasks.json')
  writeFileSync(taskFile, `${readFileSync(taskFile, 'utf8')}  }\n  ]\n}\n`, 'utf8')
  const recoveredStore = new TaskStore(taskFile)
  assert.equal((await recoveredStore.get(task.id))?.title, '手动命名')
  await recoveredStore.update(task.id, { title: 'Recovered task' })
  assert.doesNotThrow(() => JSON.parse(readFileSync(taskFile, 'utf8')))
  assert.equal((await recoveredStore.get(task.id))?.title, 'Recovered task')

  assert.equal(await deleteGrokSession(sessionId, sessionsRoot), true)
  assert.equal(existsSync(sessionPath), false)
  assert.equal(existsSync(outsidePath), true)
  await assert.rejects(() => deleteGrokSession('../keep.txt', sessionsRoot), /Invalid Grok session ID/)
  console.log('Session management smoke test passed')
} finally {
  rmSync(root, { recursive: true, force: true })
}
