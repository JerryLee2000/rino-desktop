import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react'
import { ChatCircleDots, PaperPlaneTilt, Trash, X } from '@phosphor-icons/react'

import type { FilePreviewSuccess } from '../../shared/types.js'
import type { PreviewAnnotation } from './types.js'

interface DragPoint { x: number; y: number }

export function AnnotationLayer(props: {
  file: FilePreviewSuccess
  enabled: boolean
  annotations: PreviewAnnotation[]
  activeId?: string
  onActive: (id?: string) => void
  onChange: (annotations: PreviewAnnotation[]) => void
}) {
  const surfaceRef = useRef<HTMLDivElement>(null)
  const [start, setStart] = useState<DragPoint | null>(null)
  const [current, setCurrent] = useState<DragPoint | null>(null)

  const draft = useMemo(() => start && current ? normalizedRect(start, current) : undefined, [current, start])

  const point = (event: ReactPointerEvent<HTMLDivElement>): DragPoint => {
    const bounds = surfaceRef.current!.getBoundingClientRect()
    return {
      x: clamp((event.clientX - bounds.left) / Math.max(bounds.width, 1)),
      y: clamp((event.clientY - bounds.top) / Math.max(bounds.height, 1)),
    }
  }

  const finish = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (!start) return
    const rect = normalizedRect(start, point(event))
    setStart(null)
    setCurrent(null)
    if (rect.width < 0.012 || rect.height < 0.012) return
    const annotation: PreviewAnnotation = {
      id: crypto.randomUUID(),
      targetType: 'file',
      target: { path: props.file.path },
      fileType: props.file.kind,
      locator: { rect },
      comment: '',
      createdAt: Date.now(),
    }
    props.onChange([...props.annotations, annotation])
    props.onActive(annotation.id)
  }

  return (
    <div
      ref={surfaceRef}
      className={`file-annotation-layer ${props.enabled ? 'is-enabled' : ''}`}
      onPointerDown={event => {
        if (!props.enabled || event.button !== 0) return
        event.currentTarget.setPointerCapture(event.pointerId)
        const next = point(event)
        setStart(next)
        setCurrent(next)
        props.onActive(undefined)
      }}
      onPointerMove={event => { if (start) setCurrent(point(event)) }}
      onPointerUp={finish}
      onPointerCancel={() => { setStart(null); setCurrent(null) }}
    >
      {props.annotations.map((annotation, index) => annotation.locator.rect ? (
        <button
          key={annotation.id}
          type="button"
          className={`file-annotation-box ${props.activeId === annotation.id ? 'active' : ''}`}
          style={rectStyle(annotation.locator.rect)}
          onPointerDown={event => event.stopPropagation()}
          onClick={() => props.onActive(annotation.id)}
          aria-label={`Annotation ${index + 1}`}
        >
          <b>{index + 1}</b>
        </button>
      ) : null)}
      {draft ? <div className="file-annotation-draft" style={rectStyle(draft)} /> : null}
    </div>
  )
}

export function AnnotationTray(props: {
  annotations: PreviewAnnotation[]
  activeId?: string
  onActive: (id?: string) => void
  onChange: (annotations: PreviewAnnotation[]) => void
  onSend: () => void
}) {
  if (!props.annotations.length) return null
  const active = props.annotations.find(item => item.id === props.activeId) || props.annotations.at(-1)!
  const index = props.annotations.findIndex(item => item.id === active.id)
  const update = (comment: string) => props.onChange(props.annotations.map(item => item.id === active.id ? { ...item, comment } : item))
  const remove = () => {
    props.onChange(props.annotations.filter(item => item.id !== active.id))
    props.onActive(undefined)
  }
  return (
    <aside className="file-annotation-tray" aria-label="Annotation comment">
      <header>
        <span><ChatCircleDots size={15} /> 标注 {index + 1} / {props.annotations.length}</span>
        <button type="button" onClick={() => props.onActive(undefined)} title="Collapse annotation"><X size={14} /></button>
      </header>
      <textarea
        autoFocus
        value={active.comment}
        onChange={event => update(event.target.value)}
        placeholder="告诉 Agent 这里需要怎样修改…"
      />
      <footer>
        <button type="button" className="annotation-delete" onClick={remove}><Trash size={14} />删除</button>
        <button type="button" className="annotation-send" onClick={props.onSend} disabled={!props.annotations.some(item => item.comment.trim())}>
          <PaperPlaneTilt size={14} />发送 {props.annotations.length} 条标注
        </button>
      </footer>
    </aside>
  )
}

function normalizedRect(a: DragPoint, b: DragPoint) {
  return {
    x: Math.min(a.x, b.x),
    y: Math.min(a.y, b.y),
    width: Math.abs(a.x - b.x),
    height: Math.abs(a.y - b.y),
  }
}

function clamp(value: number): number {
  return Math.max(0, Math.min(1, value))
}

function rectStyle(rect: { x: number; y: number; width: number; height: number }) {
  return {
    left: `${rect.x * 100}%`,
    top: `${rect.y * 100}%`,
    width: `${rect.width * 100}%`,
    height: `${rect.height * 100}%`,
  }
}

export function useStoredAnnotations(file?: FilePreviewSuccess) {
  const key = file ? `rino:file-annotations:v1:${file.path.toLowerCase()}` : ''
  const [annotations, setAnnotations] = useState<PreviewAnnotation[]>([])
  useEffect(() => {
    if (!key) { setAnnotations([]); return }
    try {
      const parsed = JSON.parse(localStorage.getItem(key) || '[]')
      setAnnotations(Array.isArray(parsed) ? parsed : [])
    } catch {
      setAnnotations([])
    }
  }, [key])
  const persist = (next: PreviewAnnotation[]) => {
    setAnnotations(next)
    if (key) localStorage.setItem(key, JSON.stringify(next))
  }
  return [annotations, persist] as const
}
