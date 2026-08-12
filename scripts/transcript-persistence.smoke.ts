import assert from 'node:assert/strict'
import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import { TranscriptStore } from '../src/main/db/transcripts.js'
import { readGrokSessionTranscriptFile } from '../src/main/grok/sessions.js'

const root = await mkdtemp(join(tmpdir(), 'grok-transcript-smoke-'))
try {
  const store = new TranscriptStore(join(root, 'task-transcripts.json'))
  await store.set('task-a', {
    timeline: [{ id: 'one', type: 'message', role: 'user', text: 'Persist this turn' }],
    tools: {},
    plan: [{ content: 'Restore it on selection', status: 'completed' }],
  })
  const restored = await store.get('task-a')
  assert.equal(restored?.timeline[0]?.type, 'message')
  assert.equal(restored?.timeline[0]?.type === 'message' ? restored.timeline[0].text : '', 'Persist this turn')
  assert.equal(restored?.plan[0]?.content, 'Restore it on selection')
  await store.remove('task-a')
  assert.equal(await store.get('task-a'), undefined)

  const updatesPath = join(root, 'updates.jsonl')
  await writeFile(updatesPath, [
    { timestamp: 1, params: { _meta: { eventId: 'u1' }, update: { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'Older request' } } } },
    { timestamp: 2, params: { _meta: { eventId: 'a1' }, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'Restored ' } } } },
    { timestamp: 2, params: { _meta: { eventId: 'a2' }, update: { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: 'response' } } } },
    { timestamp: 3, params: { _meta: { eventId: 't1' }, update: { sessionUpdate: 'tool_call', toolCallId: 'tool-1', title: 'Inspect files' } } },
    { timestamp: 4, params: { _meta: { eventId: 't2' }, update: { sessionUpdate: 'tool_call_update', toolCallId: 'tool-1', title: 'Inspect files', status: 'completed' } } },
  ].map(row => JSON.stringify(row)).join('\n'), 'utf8')
  const imported = await readGrokSessionTranscriptFile(updatesPath)
  assert.equal(imported.timeline.length, 3)
  assert.equal(imported.timeline[1]?.type === 'message' ? imported.timeline[1].text : '', 'Restored response')
  assert.equal(imported.tools['tool-1']?.status, 'success')
  console.log('Transcript persistence smoke test passed')
} finally {
  await rm(root, { recursive: true, force: true })
}
