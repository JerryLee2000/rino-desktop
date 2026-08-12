import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'

import type { PlanEntry, TimelineItem, ToolCard } from '../../shared/types.js'
import { parseJsonDocument } from './json-document.js'

export interface TaskTranscript {
  projectionVersion?: 2
  timeline: TimelineItem[]
  tools: Record<string, ToolCard>
  plan: PlanEntry[]
  updatedAt: string
}

interface TranscriptDoc {
  version: 1
  transcripts: Record<string, TaskTranscript>
}

const EMPTY_DOC: TranscriptDoc = { version: 1, transcripts: {} }

/**
 * Durable UI projection for each task. Grok remains the source of truth for the
 * agent session; this cache makes task switching instant because ACP session/load
 * does not replay prior updates back to the renderer.
 */
export class TranscriptStore {
  private writeQueue: Promise<void> = Promise.resolve()
  private cache?: TranscriptDoc

  constructor(private readonly filePath: string) {}

  async get(taskId: string): Promise<TaskTranscript | undefined> {
    await this.writeQueue
    return (await this.read()).transcripts[taskId]
  }

  async set(taskId: string, transcript: Omit<TaskTranscript, 'updatedAt'>): Promise<void> {
    return this.enqueue(async () => {
      const doc = await this.read()
    doc.transcripts[taskId] = {
        projectionVersion: 2,
        timeline: transcript.timeline.slice(-400),
        tools: transcript.tools,
        plan: transcript.plan,
        updatedAt: new Date().toISOString(),
      }
      await this.write(doc)
    })
  }

  async remove(taskId: string): Promise<void> {
    return this.enqueue(async () => {
      const doc = await this.read()
      if (!doc.transcripts[taskId]) return
      delete doc.transcripts[taskId]
      await this.write(doc)
    })
  }

  private enqueue(operation: () => Promise<void>): Promise<void> {
    const next = this.writeQueue.then(operation)
    this.writeQueue = next.catch(() => undefined)
    return next
  }

  private async read(): Promise<TranscriptDoc> {
    if (this.cache) return this.cache
    try {
      const parsed = parseJsonDocument<TranscriptDoc>(await readFile(this.filePath, 'utf8'))
      this.cache = parsed.version === 1 && parsed.transcripts && typeof parsed.transcripts === 'object'
        ? parsed
        : { ...EMPTY_DOC, transcripts: {} }
      return this.cache
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
        this.cache = { ...EMPTY_DOC, transcripts: {} }
        return this.cache
      }
      throw error
    }
  }

  private async write(doc: TranscriptDoc): Promise<void> {
    this.cache = doc
    await mkdir(dirname(this.filePath), { recursive: true })
    const tmp = `${this.filePath}.tmp`
    await writeFile(tmp, `${JSON.stringify(doc, null, 2)}\n`, 'utf8')
    await rename(tmp, this.filePath)
  }
}

export function defaultTranscriptDbPath(userData: string): string {
  return join(userData, 'task-transcripts.json')
}
