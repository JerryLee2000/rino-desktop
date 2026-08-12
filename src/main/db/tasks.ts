/**
 * Lightweight task store (JSON). V0.1 — SQLite can replace later without changing Task model.
 * Product tasks map to Grok session IDs; agent history stays in Grok.
 */
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'

import type { Task, TaskStatus } from '../../shared/types.js'
import { parseJsonDocument } from './json-document.js'

interface Doc {
  version: 1
  tasks: Task[]
}

export class TaskStore {
  private mutation: Promise<void> = Promise.resolve()

  constructor(private readonly filePath: string) {}

  async list(workspace?: string, includeArchived = false): Promise<Task[]> {
    await this.mutation
    const doc = await this.read()
    const scoped = workspace
      ? doc.tasks.filter(t => workspaceKey(t.workspace) === workspaceKey(workspace))
      : doc.tasks
    const tasks = includeArchived ? scoped : scoped.filter(task => !task.archived)
    return tasks.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
  }

  async get(id: string): Promise<Task | undefined> {
    await this.mutation
    return (await this.read()).tasks.find(t => t.id === id)
  }

  async create(input: { title: string; workspace: string; titleSource?: 'auto' | 'manual'; lastPromptPreview?: string }): Promise<Task> {
    return this.mutate(async () => {
      const doc = await this.read()
      const now = new Date().toISOString()
      const task: Task = {
        id: `task-${randomUUID()}`,
        title: input.title.trim() || 'New task',
        titleSource: input.titleSource ?? 'auto',
        workspace: input.workspace,
        status: 'idle',
        lastPromptPreview: input.lastPromptPreview,
        createdAt: now,
        updatedAt: now,
      }
      doc.tasks.unshift(task)
      await this.write(doc)
      return task
    })
  }

  async update(id: string, patch: Partial<Pick<Task, 'title' | 'titleSource' | 'status' | 'grokSessionId' | 'workspace' | 'lastPromptPreview' | 'archived'>>): Promise<Task | undefined> {
    return this.mutate(async () => {
      const doc = await this.read()
      const index = doc.tasks.findIndex(t => t.id === id)
      if (index < 0) return undefined
      doc.tasks[index] = {
        ...doc.tasks[index],
        ...patch,
        updatedAt: new Date().toISOString(),
      }
      await this.write(doc)
      return doc.tasks[index]
    })
  }

  async setStatus(id: string, status: TaskStatus): Promise<void> {
    await this.update(id, { status })
  }

  async updateMeta(
    id: string,
    patch: Partial<Pick<Task, 'title' | 'titleSource' | 'status' | 'grokSessionId' | 'workspace' | 'lastPromptPreview'>>,
  ): Promise<Task | undefined> {
    return this.update(id, patch)
  }

  async remove(id: string): Promise<boolean> {
    return this.mutate(async () => {
      const doc = await this.read()
      const next = doc.tasks.filter(t => t.id !== id)
      if (next.length === doc.tasks.length) return false
      doc.tasks = next
      await this.write(doc)
      return true
    })
  }

  async archiveWorkspace(workspace: string): Promise<string[]> {
    return this.mutate(async () => {
      const doc = await this.read()
      const affected: string[] = []
      const now = new Date().toISOString()
      doc.tasks = doc.tasks.map(task => {
        if (workspaceKey(task.workspace) !== workspaceKey(workspace) || task.archived) return task
        affected.push(task.id)
        return { ...task, archived: true, status: 'cancelled', updatedAt: now }
      })
      if (affected.length) await this.write(doc)
      return affected
    })
  }

  async unlinkSession(sessionId: string): Promise<string[]> {
    return this.mutate(async () => {
      const doc = await this.read()
      const affected: string[] = []
      const now = new Date().toISOString()
      doc.tasks = doc.tasks.map(task => {
        if (task.grokSessionId !== sessionId) return task
        affected.push(task.id)
        return { ...task, grokSessionId: undefined, status: 'idle', updatedAt: now }
      })
      if (affected.length) await this.write(doc)
      return affected
    })
  }

  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutation.then(operation, operation)
    this.mutation = result.then(() => undefined, () => undefined)
    return result
  }

  private async read(): Promise<Doc> {
    try {
      const raw = await readFile(this.filePath, 'utf8')
      const parsed = parseJsonDocument<Doc>(raw)
      if (parsed.version !== 1 || !Array.isArray(parsed.tasks)) return { version: 1, tasks: [] }
      return parsed
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, tasks: [] }
      throw error
    }
  }

  private async write(doc: Doc): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    const tmp = `${this.filePath}.tmp`
    await writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8')
    await rename(tmp, this.filePath)
  }
}

export function defaultTaskDbPath(userData: string): string {
  return join(userData, 'tasks.json')
}

function workspaceKey(value: string): string {
  const normalized = resolve(value || '.').normalize('NFC').replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}
