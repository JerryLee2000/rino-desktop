import { lazy, Suspense, useEffect, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent, type WheelEvent as ReactWheelEvent } from 'react'
import { ArrowClockwise, Minus, Plus, SpinnerGap, WarningCircle } from '@phosphor-icons/react'
import ReactMarkdown from 'react-markdown'
import remarkGfm from 'remark-gfm'

import type { FilePreviewSuccess } from '../../shared/types.js'
import { monacoLanguage } from './PreviewRouter.js'
import { decodeBase64, type FileRendererProps } from './types.js'

const MonacoEditor = lazy(async () => {
  const [reactMonaco, monaco] = await Promise.all([
    import('@monaco-editor/react'),
    import('monaco-editor'),
  ])
  reactMonaco.loader.config({ monaco })
  return { default: reactMonaco.default }
})

export function FileRenderer(props: FileRendererProps) {
  switch (props.file.kind) {
    case 'pdf': return <PdfPreview file={props.file} />
    case 'document': return <DocxPreview file={props.file} />
    case 'spreadsheet': return <SpreadsheetPreview file={props.file} annotate={props.annotate} onSemanticSelection={props.onSemanticSelection} />
    case 'image': return <ImagePreview file={props.file} />
    case 'video': return <VideoPreview file={props.file} />
    case 'audio': return <AudioPreview file={props.file} />
    case 'markdown': return <MarkdownPreview file={props.file} />
    case 'code':
    case 'text':
      return <CodePreview file={props.file} annotate={props.annotate} onSemanticSelection={props.onSemanticSelection} />
    default: return <PreviewFailure message="This format does not have an in-app renderer yet." />
  }
}

const MIN_IMAGE_SCALE = 1
const MAX_IMAGE_SCALE = 8
const IMAGE_ZOOM_STEP = 1.2
const IMAGE_PAN_STEP = 48

interface ImageOffset {
  x: number
  y: number
}

interface ImageDrag {
  pointerId: number
  startX: number
  startY: number
  origin: ImageOffset
}

function ImagePreview({ file }: { file: FilePreviewSuccess }) {
  const viewportRef = useRef<HTMLDivElement>(null)
  const imageRef = useRef<HTMLImageElement>(null)
  const dragRef = useRef<ImageDrag | null>(null)
  const scaleRef = useRef(MIN_IMAGE_SCALE)
  const offsetRef = useRef<ImageOffset>({ x: 0, y: 0 })
  const [scale, setScale] = useState(MIN_IMAGE_SCALE)
  const [offset, setOffset] = useState<ImageOffset>({ x: 0, y: 0 })
  const [dragging, setDragging] = useState(false)

  const clampOffset = (next: ImageOffset, targetScale: number): ImageOffset => {
    const viewport = viewportRef.current
    const image = imageRef.current
    if (!viewport || !image) return next

    const viewportRect = viewport.getBoundingClientRect()
    const viewportWidth = viewport.clientWidth || viewportRect.width
    const viewportHeight = viewport.clientHeight || viewportRect.height
    const imageRect = image.getBoundingClientRect()
    const baseWidth = image.offsetWidth || image.clientWidth || imageRect.width / Math.max(scaleRef.current, MIN_IMAGE_SCALE)
    const baseHeight = image.offsetHeight || image.clientHeight || imageRect.height / Math.max(scaleRef.current, MIN_IMAGE_SCALE)
    const maxX = Math.max(0, (baseWidth * targetScale - viewportWidth) / 2)
    const maxY = Math.max(0, (baseHeight * targetScale - viewportHeight) / 2)
    return {
      x: Math.max(-maxX, Math.min(maxX, next.x)),
      y: Math.max(-maxY, Math.min(maxY, next.y)),
    }
  }

  const syncOffset = () => {
    const next = clampOffset(offsetRef.current, scaleRef.current)
    offsetRef.current = next
    setOffset(next)
  }

  const reset = () => {
    scaleRef.current = MIN_IMAGE_SCALE
    offsetRef.current = { x: 0, y: 0 }
    setScale(MIN_IMAGE_SCALE)
    setOffset({ x: 0, y: 0 })
    dragRef.current = null
    setDragging(false)
  }

  const changeScale = (requestedScale: number, anchor?: { clientX: number; clientY: number }) => {
    const currentScale = scaleRef.current
    const nextScale = Math.max(MIN_IMAGE_SCALE, Math.min(MAX_IMAGE_SCALE, requestedScale))
    if (nextScale === currentScale) return

    let nextOffset = offsetRef.current
    if (anchor && viewportRef.current) {
      const bounds = viewportRef.current.getBoundingClientRect()
      const pointerX = anchor.clientX - (bounds.left + bounds.width / 2)
      const pointerY = anchor.clientY - (bounds.top + bounds.height / 2)
      const ratio = nextScale / currentScale
      nextOffset = {
        x: pointerX - (pointerX - nextOffset.x) * ratio,
        y: pointerY - (pointerY - nextOffset.y) * ratio,
      }
    }
    nextOffset = clampOffset(nextOffset, nextScale)
    scaleRef.current = nextScale
    offsetRef.current = nextOffset
    setScale(nextScale)
    setOffset(nextOffset)
  }

  useEffect(() => {
    reset()
  }, [file.dataUrl])

  useEffect(() => {
    const viewport = viewportRef.current
    if (!viewport) return
    syncOffset()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(syncOffset)
    observer.observe(viewport)
    return () => observer.disconnect()
  }, [file.dataUrl])

  const isControlTarget = (target: EventTarget | null): boolean => target instanceof Element && Boolean(target.closest('button'))

  const onWheel = (event: ReactWheelEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || isControlTarget(event.target) || !event.deltaY) return
    const delta = Math.max(-160, Math.min(160, event.deltaY))
    const nextScale = scaleRef.current * Math.exp(-delta * 0.0015)
    const clampedScale = Math.max(MIN_IMAGE_SCALE, Math.min(MAX_IMAGE_SCALE, nextScale))
    if (clampedScale === scaleRef.current) return
    event.preventDefault()
    changeScale(clampedScale, { clientX: event.clientX, clientY: event.clientY })
  }

  const onPointerDown = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.defaultPrevented || event.button !== 0 || scaleRef.current <= MIN_IMAGE_SCALE || isControlTarget(event.target)) return
    const target = event.currentTarget
    dragRef.current = {
      pointerId: event.pointerId,
      startX: event.clientX,
      startY: event.clientY,
      origin: offsetRef.current,
    }
    target.setPointerCapture(event.pointerId)
    setDragging(true)
    event.preventDefault()
  }

  const onPointerMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId || event.defaultPrevented) return
    const next = clampOffset({
      x: drag.origin.x + event.clientX - drag.startX,
      y: drag.origin.y + event.clientY - drag.startY,
    }, scaleRef.current)
    offsetRef.current = next
    setOffset(next)
    event.preventDefault()
  }

  const endPointerDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current
    if (!drag || drag.pointerId !== event.pointerId) return
    if (event.currentTarget.hasPointerCapture(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId)
    dragRef.current = null
    setDragging(false)
  }

  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return
    if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      changeScale(scaleRef.current * IMAGE_ZOOM_STEP)
      return
    }
    if (event.key === '-' || event.key === '_') {
      event.preventDefault()
      changeScale(scaleRef.current / IMAGE_ZOOM_STEP)
      return
    }
    if (event.key === '0' || event.key === 'Home') {
      event.preventDefault()
      reset()
      return
    }
    const directions: Record<string, ImageOffset> = {
      ArrowLeft: { x: -IMAGE_PAN_STEP, y: 0 },
      ArrowRight: { x: IMAGE_PAN_STEP, y: 0 },
      ArrowUp: { x: 0, y: -IMAGE_PAN_STEP },
      ArrowDown: { x: 0, y: IMAGE_PAN_STEP },
    }
    const movement = directions[event.key]
    if (!movement) return
    event.preventDefault()
    const next = clampOffset({ x: offsetRef.current.x + movement.x, y: offsetRef.current.y + movement.y }, scaleRef.current)
    offsetRef.current = next
    setOffset(next)
  }

  const resetDisabled = scale === MIN_IMAGE_SCALE && offset.x === 0 && offset.y === 0
  return (
    <div
      ref={viewportRef}
      className={`native-image-preview ${dragging ? 'is-dragging' : ''}`}
      role="group"
      tabIndex={0}
      aria-label={`Image preview for ${file.name}. Use mouse wheel to zoom, drag to pan, and double-click or press 0 to reset.`}
      aria-keyshortcuts="+ - 0 Home ArrowUp ArrowDown ArrowLeft ArrowRight"
      onWheel={onWheel}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={endPointerDrag}
      onPointerCancel={endPointerDrag}
      onDoubleClick={event => {
        if (event.defaultPrevented || isControlTarget(event.target)) return
        event.preventDefault()
        reset()
      }}
      onKeyDown={onKeyDown}
    >
      <img
        ref={imageRef}
        src={file.dataUrl}
        alt={file.name}
        draggable={false}
        onLoad={syncOffset}
        style={{ transform: `translate3d(${offset.x}px, ${offset.y}px, 0) scale(${scale})` }}
      />
      <div className="native-image-controls" role="group" aria-label="Image zoom controls" onPointerDown={event => event.stopPropagation()}>
        <button type="button" onClick={() => changeScale(scaleRef.current / IMAGE_ZOOM_STEP)} disabled={scale <= MIN_IMAGE_SCALE} aria-label="Zoom out" title="Zoom out"><Minus size={14} /></button>
        <output aria-live="polite">{Math.round(scale * 100)}%</output>
        <button type="button" onClick={() => changeScale(scaleRef.current * IMAGE_ZOOM_STEP)} disabled={scale >= MAX_IMAGE_SCALE} aria-label="Zoom in" title="Zoom in"><Plus size={14} /></button>
        <button type="button" onClick={reset} disabled={resetDisabled} aria-label="Reset image view" title="Reset image view"><ArrowClockwise size={14} /></button>
      </div>
    </div>
  )
}

function VideoPreview({ file }: { file: FilePreviewSuccess }) {
  return <div className="native-video-preview"><video src={file.dataUrl} controls preload="metadata" /></div>
}

function AudioPreview({ file }: { file: FilePreviewSuccess }) {
  return <div className="native-audio-preview"><audio src={file.dataUrl} controls preload="metadata" /><strong>{file.name}</strong></div>
}

function MarkdownPreview({ file }: { file: FilePreviewSuccess }) {
  return <article className="markdown-file-preview"><ReactMarkdown remarkPlugins={[remarkGfm]}>{file.text || ''}</ReactMarkdown></article>
}

function CodePreview(props: FileRendererProps) {
  const extension = props.file.extension
  return (
    <Suspense fallback={<PreviewLoading label="Loading Monaco…" />}>
      <div className="monaco-file-preview">
        <MonacoEditor
          path={props.file.path}
          language={monacoLanguage(extension)}
          value={props.file.text || ''}
          theme={document.documentElement.dataset.theme === 'dark' ? 'vs-dark' : 'light'}
          options={{
            readOnly: true,
            minimap: { enabled: false },
            fontFamily: '"Cascadia Code", Consolas, monospace',
            fontSize: 12,
            lineHeight: 20,
            lineNumbersMinChars: 3,
            renderLineHighlight: 'line',
            scrollBeyondLastLine: false,
            wordWrap: props.file.kind === 'text' ? 'on' : 'off',
            automaticLayout: true,
            padding: { top: 14, bottom: 14 },
            selectionHighlight: true,
            contextmenu: true,
          }}
          onMount={editor => {
            editor.onDidChangeCursorSelection(event => {
              if (!props.annotate) return
              const model = editor.getModel()
              const selectedText = model?.getValueInRange(event.selection)
              if (!selectedText?.trim()) return
              props.onSemanticSelection?.({
                lineStart: event.selection.startLineNumber,
                lineEnd: event.selection.endLineNumber,
              }, selectedText)
            })
          }}
        />
      </div>
    </Suspense>
  )
}

function PdfPreview({ file }: { file: FilePreviewSuccess }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [zoom, setZoom] = useState(1)
  const [pages, setPages] = useState(0)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    const container = containerRef.current
    if (!container || !file.dataBase64) return
    container.replaceChildren()
    setError('')
    void (async () => {
      try {
        const pdfjs = await import('pdfjs-dist')
        pdfjs.GlobalWorkerOptions.workerSrc = './pdf.worker.min.mjs'
        const pdfDocument = await pdfjs.getDocument({ data: decodeBase64(file.dataBase64) }).promise
        if (cancelled) return
        setPages(pdfDocument.numPages)
        for (let pageNumber = 1; pageNumber <= pdfDocument.numPages; pageNumber += 1) {
          if (cancelled) break
          const page = await pdfDocument.getPage(pageNumber)
          const viewport = page.getViewport({ scale: 1.25 * zoom })
          const wrapper = window.document.createElement('section')
          wrapper.className = 'pdf-page'
          wrapper.dataset.page = String(pageNumber)
          const label = window.document.createElement('span')
          label.textContent = `${pageNumber}`
          const canvas = window.document.createElement('canvas')
          canvas.width = Math.floor(viewport.width)
          canvas.height = Math.floor(viewport.height)
          canvas.style.width = `${viewport.width}px`
          canvas.style.height = `${viewport.height}px`
          wrapper.append(canvas, label)
          container.append(wrapper)
          const context = canvas.getContext('2d')
          if (context) await page.render({ canvas, canvasContext: context, viewport }).promise
        }
      } catch (reason) {
        if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason))
      }
    })()
    return () => { cancelled = true }
  }, [file.dataBase64, zoom])

  return (
    <div className="pdf-file-preview">
      <div className="pdf-preview-toolbar">
        <span>{pages ? `${pages} pages` : 'PDF'}</span>
        <div><button type="button" onClick={() => setZoom(value => Math.max(.5, value - .15))}>−</button><b>{Math.round(zoom * 100)}%</b><button type="button" onClick={() => setZoom(value => Math.min(2.5, value + .15))}>+</button></div>
      </div>
      {error ? <PreviewFailure message={error} /> : <div ref={containerRef} className="pdf-pages"><PreviewLoading label="Rendering PDF…" /></div>}
    </div>
  )
}

function DocxPreview({ file }: { file: FilePreviewSuccess }) {
  const containerRef = useRef<HTMLDivElement>(null)
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    const container = containerRef.current
    if (!container || !file.dataBase64) return
    container.replaceChildren()
    setError('')
    void import('docx-preview').then(async module => {
      if (cancelled) return
      await module.renderAsync(decodeBase64(file.dataBase64).buffer, container, undefined, {
        className: 'rino-docx',
        inWrapper: true,
        breakPages: true,
        renderHeaders: true,
        renderFooters: true,
        renderFootnotes: true,
        ignoreWidth: false,
        ignoreHeight: false,
      })
    }).catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason)) })
    return () => { cancelled = true }
  }, [file.dataBase64])
  return error ? <PreviewFailure message={error} /> : <div className="docx-file-preview" ref={containerRef}><PreviewLoading label="Rendering Word document…" /></div>
}

function SpreadsheetPreview(props: FileRendererProps) {
  const [workbook, setWorkbook] = useState<{ names: string[]; rows: unknown[][] } | null>(null)
  const [sheet, setSheet] = useState('')
  const [error, setError] = useState('')
  useEffect(() => {
    let cancelled = false
    setWorkbook(null)
    setError('')
    void import('xlsx').then(XLSX => {
      const book = XLSX.read(decodeBase64(props.file.dataBase64), { type: 'array', cellDates: true })
      const first = book.SheetNames[0] || ''
      const rows = first ? XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[first], { header: 1, raw: false, defval: '' }) : []
      if (!cancelled) {
        setSheet(first)
        setWorkbook({ names: book.SheetNames, rows })
        ;(window as any).__rinoWorkbook = book
      }
    }).catch(reason => { if (!cancelled) setError(reason instanceof Error ? reason.message : String(reason)) })
    return () => { cancelled = true; delete (window as any).__rinoWorkbook }
  }, [props.file.dataBase64])

  const switchSheet = async (name: string) => {
    const book = (window as any).__rinoWorkbook
    if (!book) return
    const XLSX = await import('xlsx')
    setSheet(name)
    setWorkbook(current => current ? { ...current, rows: XLSX.utils.sheet_to_json<unknown[]>(book.Sheets[name], { header: 1, raw: false, defval: '' }) } : current)
  }
  if (error) return <PreviewFailure message={error} />
  if (!workbook) return <PreviewLoading label="Opening spreadsheet…" />
  const rows = workbook.rows.slice(0, 500)
  const columnCount = Math.min(100, rows.reduce((max, row) => Math.max(max, row.length), 0))
  return (
    <div className="spreadsheet-file-preview">
      <div className="sheet-tabs">{workbook.names.map(name => <button type="button" className={name === sheet ? 'active' : ''} key={name} onClick={() => void switchSheet(name)}>{name}</button>)}</div>
      <div className="sheet-grid">
        <table>
          <thead><tr><th className="sheet-corner" />{Array.from({ length: columnCount }, (_, index) => <th key={index}>{columnName(index)}</th>)}</tr></thead>
          <tbody>{rows.map((row, rowIndex) => <tr key={rowIndex}><th>{rowIndex + 1}</th>{Array.from({ length: columnCount }, (_, columnIndex) => {
            const value = row[columnIndex]
            const cell = `${columnName(columnIndex)}${rowIndex + 1}`
            return <td key={columnIndex} tabIndex={0} onClick={() => props.annotate && props.onSemanticSelection?.({ sheet, cell }, String(value ?? ''))}>{String(value ?? '')}</td>
          })}</tr>)}</tbody>
        </table>
        {workbook.rows.length > rows.length ? <div className="sheet-limit-note">Showing the first 500 rows</div> : null}
      </div>
    </div>
  )
}

function columnName(index: number): string {
  let result = ''
  for (let value = index + 1; value > 0; value = Math.floor((value - 1) / 26)) result = String.fromCharCode(65 + ((value - 1) % 26)) + result
  return result
}

function PreviewLoading({ label }: { label: string }) {
  return <div className="preview-renderer-loading"><SpinnerGap size={18} className="spin" />{label}</div>
}

function PreviewFailure({ message }: { message: string }) {
  return <div className="preview-renderer-error"><WarningCircle size={22} /><strong>Preview could not be rendered</strong><span>{message}</span></div>
}
