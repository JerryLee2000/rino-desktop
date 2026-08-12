import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { ProjectStore, projectForWorkspace } from '../src/main/db/projects.js'
import { buildGrokLaunchArgs } from '../src/main/grok/settings.js'
import { listWorkspaceFiles, parseGitStatus } from '../src/main/workspace/fs.js'
import { DEFAULT_GROK_SESSION_SETTINGS } from '../src/shared/types.js'

const root = mkdtempSync(join(tmpdir(), 'grok-workbench-projects-'))
const firstFolder = join(root, 'project-a')
const secondFolder = join(root, 'project-a-docs')
const chineseFolder = join(root, '中文项目-研发测试')

try {
  const store = new ProjectStore(join(root, 'projects.json'))
  const migrated = await store.ensureWorkspaces([firstFolder, firstFolder])
  assert.equal(migrated.length, 1)
  assert.equal(projectForWorkspace(migrated, firstFolder)?.folders[0], firstFolder)

  const saved = await store.save({
    id: migrated[0].id,
    name: 'Project Alpha',
    folders: [firstFolder, secondFolder, firstFolder],
  })
  assert.equal(saved.name, 'Project Alpha')
  assert.equal(saved.workspaceRoot, firstFolder)
  assert.deepEqual(saved.folders, [firstFolder])
  assert.equal(projectForWorkspace(await store.list(), secondFolder), undefined)

  await store.setActiveTask(saved.id, 'task-alpha')
  assert.equal((await store.list())[0].activeTaskId, 'task-alpha')

  await assert.rejects(() => store.save({ name: 'Duplicate', folders: [firstFolder] }), /already belongs/)
  const removed = await store.remove(saved.id)
  assert.equal(removed?.name, 'Project Alpha')
  assert.equal((await store.list()).length, 0)

  mkdirSync(join(chineseFolder, '资料'), { recursive: true })
  writeFileSync(join(chineseFolder, '资料', '需求说明.md'), '# 中文项目\n', 'utf8')
  const chinese = await store.save({ name: '中文项目名称', folders: [chineseFolder] })
  assert.equal(chinese.name, '中文项目名称')
  assert.equal(chinese.workspaceRoot, chineseFolder)
  assert.equal((await store.list())[0].name, '中文项目名称')
  assert.equal(projectForWorkspace(await store.list(), chineseFolder)?.workspaceRoot, chineseFolder)

  const launchArgs = buildGrokLaunchArgs(DEFAULT_GROK_SESSION_SETTINGS, chineseFolder)
  assert.equal(launchArgs[launchArgs.indexOf('--cwd') + 1], chineseFolder)
  const files = await listWorkspaceFiles(chineseFolder)
  assert.equal(files.some(file => file.relativePath === '资料/需求说明.md'), true)
  const changes = parseGitStatus(' M 资料/需求说明.md\0R  新名字.md\0旧名字.md\0', chineseFolder)
  assert.deepEqual(changes.map(change => change.path), ['资料/需求说明.md', '新名字.md'])
  console.log('Project management smoke test passed')
} finally {
  rmSync(root, { recursive: true, force: true })
}
