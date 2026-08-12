import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'

import type { WorkspaceProject } from '../../shared/types.js'
import { parseJsonDocument } from './json-document.js'

interface ProjectDoc {
  version: 1
  projects: WorkspaceProject[]
}

export interface SaveProjectInput {
  id?: string
  name: string
  folders: string[]
}

export class ProjectStore {
  private mutation: Promise<void> = Promise.resolve()

  constructor(private readonly filePath: string) {}

  async list(): Promise<WorkspaceProject[]> {
    await this.mutation
    const doc = await this.read()
    const normalized = normalizeProjects(doc.projects)
    if (normalized.changed) {
      doc.projects = normalized.projects
      await this.write(doc)
    }
    return doc.projects.sort(projectOrder)
  }

  async save(input: SaveProjectInput): Promise<WorkspaceProject> {
    return this.mutate(() => this.saveUnlocked(input))
  }

  private async saveUnlocked(input: SaveProjectInput): Promise<WorkspaceProject> {
    const doc = await this.read()
    const root = uniqueFolders(input.folders)[0]
    if (!root) throw new Error('Select a Workspace Root')
    const owner = doc.projects.find(project => (
      project.id !== input.id
      && folderKey(projectRoot(project)) === folderKey(root)
    ))
    if (owner) throw new Error(`This Workspace Root already belongs to project "${owner.name}"`)

    const now = new Date().toISOString()
    const index = input.id ? doc.projects.findIndex(project => project.id === input.id) : -1
    const previous = index >= 0 ? doc.projects[index] : undefined
    const sameRoot = previous && folderKey(projectRoot(previous)) === folderKey(root)
    const project: WorkspaceProject = previous
      ? {
          ...previous,
          name: input.name.trim() || basename(root),
          workspaceRoot: root,
          folders: [root],
          activeTaskId: sameRoot ? previous.activeTaskId : undefined,
          updatedAt: now,
        }
      : {
          id: `project-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name: input.name.trim() || basename(root),
          workspaceRoot: root,
          folders: [root],
          createdAt: now,
          updatedAt: now,
        }
    if (index >= 0) doc.projects[index] = project
    else doc.projects.unshift(project)
    await this.write(doc)
    return project
  }

  async ensureWorkspaces(workspaces: string[]): Promise<WorkspaceProject[]> {
    return this.mutate(() => this.ensureWorkspacesUnlocked(workspaces))
  }

  private async ensureWorkspacesUnlocked(workspaces: string[]): Promise<WorkspaceProject[]> {
    const doc = await this.read()
    const normalized = normalizeProjects(doc.projects)
    if (normalized.changed) doc.projects = normalized.projects
    const known = new Set(doc.projects.map(project => folderKey(projectRoot(project))))
    const now = new Date().toISOString()
    let changed = normalized.changed
    for (const workspace of uniqueFolders(workspaces)) {
      if (known.has(folderKey(workspace))) continue
      doc.projects.push({
        id: `project-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        name: basename(workspace) || 'Project',
        workspaceRoot: workspace,
        folders: [workspace],
        createdAt: now,
        updatedAt: now,
      })
      known.add(folderKey(workspace))
      changed = true
    }
    if (changed) await this.write(doc)
    return doc.projects.sort(projectOrder)
  }

  async remove(id: string): Promise<WorkspaceProject | undefined> {
    return this.mutate(async () => {
    const doc = await this.read()
    const project = doc.projects.find(item => item.id === id)
    if (!project) return undefined
    doc.projects = doc.projects.filter(item => item.id !== id)
    await this.write(doc)
    return project
    })
  }

  async setPinned(id: string, pinned: boolean): Promise<WorkspaceProject | undefined> {
    return this.mutate(async () => {
    const doc = await this.read()
    const index = doc.projects.findIndex(item => item.id === id)
    if (index < 0) return undefined
    doc.projects[index] = { ...doc.projects[index], pinned, updatedAt: new Date().toISOString() }
    await this.write(doc)
    return doc.projects[index]
    })
  }

  async setActiveTask(id: string, activeTaskId: string | undefined): Promise<WorkspaceProject | undefined> {
    return this.mutate(async () => {
    const doc = await this.read()
    const index = doc.projects.findIndex(item => item.id === id)
    if (index < 0) return undefined
    doc.projects[index] = {
      ...doc.projects[index],
      activeTaskId,
      updatedAt: new Date().toISOString(),
    }
    await this.write(doc)
    return doc.projects[index]
    })
  }

  private mutate<T>(operation: () => Promise<T>): Promise<T> {
    const result = this.mutation.then(operation, operation)
    this.mutation = result.then(() => undefined, () => undefined)
    return result
  }

  private async read(): Promise<ProjectDoc> {
    try {
      const parsed = parseJsonDocument<ProjectDoc>(await readFile(this.filePath, 'utf8'))
      if (parsed.version !== 1 || !Array.isArray(parsed.projects)) return { version: 1, projects: [] }
      return parsed
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { version: 1, projects: [] }
      throw error
    }
  }

  private async write(doc: ProjectDoc): Promise<void> {
    await mkdir(dirname(this.filePath), { recursive: true })
    const tmp = `${this.filePath}.tmp`
    await writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8')
    await rename(tmp, this.filePath)
  }
}

export function projectForWorkspace(projects: WorkspaceProject[], workspace: string): WorkspaceProject | undefined {
  const key = folderKey(workspace)
  return projects.find(project => folderKey(projectRoot(project)) === key)
}

export function projectRoot(project: WorkspaceProject): string {
  return resolve(project.workspaceRoot || project.folders[0])
}

export function defaultProjectDbPath(userData: string): string {
  return join(userData, 'projects.json')
}

function uniqueFolders(folders: string[]): string[] {
  const result: string[] = []
  const seen = new Set<string>()
  for (const folder of folders) {
    if (typeof folder !== 'string' || !folder.trim()) continue
    const normalized = resolve(folder.trim())
    const key = folderKey(normalized)
    if (seen.has(key)) continue
    seen.add(key)
    result.push(normalized)
  }
  return result
}

function folderKey(value: string): string {
  const normalized = resolve(value || '.').normalize('NFC').replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized
}

/**
 * Migrate legacy multi-folder projects into one project per root. No source data is
 * removed; a secondary legacy folder becomes its own project.
 */
function normalizeProjects(projects: WorkspaceProject[]): { projects: WorkspaceProject[]; changed: boolean } {
  const claimed = new Set<string>()
  let changed = false
  const normalized: WorkspaceProject[] = []
  for (const project of [...projects].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))) {
    const roots = uniqueFolders([
      typeof project.workspaceRoot === 'string' ? project.workspaceRoot : '',
      ...(Array.isArray(project.folders) ? project.folders : []),
    ]).filter(folder => {
      const key = folderKey(folder)
      if (claimed.has(key)) {
        changed = true
        return false
      }
      claimed.add(key)
      return true
    })
    if (!roots.length) {
      changed = true
      continue
    }
    roots.forEach((root, index) => {
      const primary = index === 0
      const next: WorkspaceProject = {
        ...project,
        id: primary ? project.id : `${project.id}-root-${index + 1}`,
        name: primary ? project.name : basename(root) || 'Project',
        workspaceRoot: root,
        folders: [root],
        activeTaskId: primary ? project.activeTaskId : undefined,
      }
      if (
        !primary
        || project.workspaceRoot !== root
        || !Array.isArray(project.folders)
        || project.folders.length !== 1
        || folderKey(project.folders?.[0] || '') !== folderKey(root)
      ) changed = true
      normalized.push(next)
    })
  }
  return { projects: normalized, changed }
}

function projectOrder(a: WorkspaceProject, b: WorkspaceProject): number {
  return Number(Boolean(b.pinned)) - Number(Boolean(a.pinned))
    || b.updatedAt.localeCompare(a.updatedAt)
}
