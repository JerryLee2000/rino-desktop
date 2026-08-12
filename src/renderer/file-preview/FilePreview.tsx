import { useEffect, useMemo, useRef, useState } from 'react'
import {
  ArrowClockwise,
  ArrowsInSimple,
  ArrowsOutSimple,
  CaretDown,
  CaretRight,
  File,
  FolderOpen,
  HighlighterCircle,
  NotePencil,
  PaperPlaneTilt,
  SpinnerGap,
  Trash,
  WarningCircle,
} from '@phosphor-icons/react'

import type { FilePreviewResult, FilePreviewSuccess } from '../../shared/types.js'
import { AnnotationLayer, AnnotationTray, useStoredAnnotations } from './AnnotationLayer.js'
import { FileRenderer } from './renderers.js'
import type { PreviewAnnotation } from './types.js'

export function FilePreview(props: {
  targetPath: string
  label?: string
  result: FilePreviewResult | null
  reloading: boolean
  expanded: boolean
  onRefresh: () => void
  onToggleExpanded: () => void
  onOpenExternal: (path: string) => void
  onReveal: (path: string) => void
  onSendFeedback: (prompt: string) => Promise<boolean>
}) {
  const file = props.result?.ok ? props.result : undefined
  const [annotate, setAnnotate] = useState(false)
  const [annotationMode, setAnnotationMode] = useState<'region' | 'semantic'>('region')
  const [activeAnnotation, setActiveAnnotation] = useState<string>()
  const [annotations, setAnnotations] = useStoredAnnotations(file)
  const [sent, setSent] = useState(false)
  const [openMenu, setOpenMenu] = useState(false)
  const menuRef = useRef<HTMLDivElement>(null)

  useEffect(() => {
    setActiveAnnotation(undefined)
    setSent(false)
    setOpenMenu(false)
  }, [file?.path])

  useEffect(() => {
    if (!openMenu) return
    const close = (event: MouseEvent) => {
      if (!menuRef.current?.contains(event.target as Node)) setOpenMenu(false)
    }
    window.addEventListener('pointerdown', close)
    return () => window.removeEventListener('pointerdown', close)
  }, [openMenu])

  const title = file?.name || props.label || pathBase(props.targetPath)
  const description = file?.path || props.targetPath
  const pathParts = useMemo(() => splitPath(description), [description])
  const currentPath = file?.path || props.targetPath
  const semanticSelection = (locator: PreviewAnnotation['locator'], selectedText?: string) => {
    if (!file || !annotate) return
    const existing = annotations.find(item =>
      item.locator.sheet === locator.sheet && item.locator.cell === locator.cell &&
      item.locator.lineStart === locator.lineStart && item.locator.lineEnd === locator.lineEnd)
    if (existing) { setActiveAnnotation(existing.id); return }
    const annotation: PreviewAnnotation = {
      id: crypto.randomUUID(),
      targetType: 'file',
      target: { path: file.path },
      fileType: file.kind,
      locator,
      selectedText,
      comment: '',
      createdAt: Date.now(),
    }
    setAnnotations([...annotations, annotation])
    setActiveAnnotation(annotation.id)
  }

  const sendFeedback = async () => {
    if (!file) return
    const usable = annotations.filter(annotation => annotation.comment.trim())
    if (!usable.length) return
    const prompt = buildFeedbackPrompt(file, usable)
    if (await props.onSendFeedback(prompt)) {
      setSent(true)
      window.setTimeout(() => setSent(false), 2200)
    }
  }

  return (
    <section className={`file-preview-shell ${props.expanded ? 'expanded' : ''}`}>
      <header className="file-preview-commandbar">
        <div className="file-preview-breadcrumb" title={`${description}${file ? ` · ${file.kind} · ${formatBytes(file.size)}` : ''}`}>
          <File size={16} />
          {props.expanded ? pathParts.map((part, index) => (
            <span className={index === pathParts.length - 1 ? 'current' : ''} key={`${part}-${index}`}>
              {index ? <CaretRight size={12} /> : null}<b>{part}</b>
            </span>
          )) : <span className="compact-path"><b>{title}</b><small>{parentPath(description)}</small></span>}
        </div>
        <div className="file-preview-command-actions">
          <button type="button" className={annotate ? 'active' : ''} onClick={() => setAnnotate(value => !value)} title={annotate ? '停止标注' : '标注文件'}><NotePencil size={16} /></button>
          <button type="button" onClick={props.onRefresh} title="刷新预览"><ArrowClockwise size={16} className={props.reloading ? 'spin' : ''} /></button>
          {props.expanded ? <div className="file-open-menu-anchor" ref={menuRef}>
            <button type="button" className="file-open-trigger" onClick={() => setOpenMenu(value => !value)} aria-expanded={openMenu} aria-haspopup="menu">
              <FolderOpen size={16} weight="fill" /><span>打开</span><CaretDown size={13} />
            </button>
            {openMenu ? <div className="file-open-menu" role="menu" aria-label="打开文件">
              <button type="button" role="menuitem" onClick={() => { setOpenMenu(false); props.onOpenExternal(currentPath) }}>
                <FolderOpen size={16} weight="fill" /><span>Default app</span>
              </button>
              <div className="file-open-menu-separator" />
              <button type="button" role="menuitem" onClick={() => { setOpenMenu(false); props.onReveal(currentPath) }}>
                <span>打开所在文件夹</span>
              </button>
            </div> : null}
          </div> : null}
          <button type="button" onClick={props.onToggleExpanded} title={props.expanded ? '还原预览面板' : '扩展预览面板'} aria-pressed={props.expanded}>
            {props.expanded ? <ArrowsInSimple size={16} /> : <ArrowsOutSimple size={16} />}
          </button>
        </div>
      </header>

      {annotate && file ? <div className="file-annotation-toolbar">
        <span><HighlighterCircle size={15} />正在标注</span>
        <div className="annotation-mode-switch" role="group" aria-label="标注工具">
          <button type="button" className={annotationMode === 'region' ? 'active' : ''} onClick={() => setAnnotationMode('region')}>框选</button>
          {(file.kind === 'code' || file.kind === 'text' || file.kind === 'spreadsheet') ? <button type="button" className={annotationMode === 'semantic' ? 'active' : ''} onClick={() => setAnnotationMode('semantic')}>{file.kind === 'spreadsheet' ? '单元格' : '文字'}</button> : null}
        </div>
        <small>{annotationMode === 'region' ? '拖动框选需要修改的区域' : file.kind === 'spreadsheet' ? '点击需要修改的单元格' : '选中需要修改的代码或文字'}</small>
        {annotations.length ? <button type="button" onClick={() => setAnnotations([])}><Trash size={13} />清空</button> : null}
        <button type="button" className="send-all" onClick={() => void sendFeedback()} disabled={!annotations.some(item => item.comment.trim())}>
          <PaperPlaneTilt size={13} />{sent ? '已发送' : `发送${annotations.length || ''}条标注`}
        </button>
      </div> : null}

      <div className="file-preview-stage">
        {!props.result ? <div className="file-preview-state"><SpinnerGap size={20} className="spin" /><strong>正在打开预览…</strong></div> : null}
        {props.result && !props.result.ok ? <div className="file-preview-state error"><WarningCircle size={24} /><strong>无法预览</strong><span>{props.result.error}</span><small>已同时在当前 Workspace Root 中搜索该文件。</small><button type="button" onClick={props.onRefresh}>重试</button></div> : null}
        {file ? <div className="file-preview-renderer"><FileRenderer file={file} annotate={annotate && annotationMode === 'semantic'} onSemanticSelection={semanticSelection} /></div> : null}
        {file ? <AnnotationLayer file={file} enabled={annotate && annotationMode === 'region'} annotations={annotations} activeId={activeAnnotation} onActive={setActiveAnnotation} onChange={setAnnotations} /> : null}
        {file && annotate && activeAnnotation ? <AnnotationTray annotations={annotations} activeId={activeAnnotation} onActive={setActiveAnnotation} onChange={setAnnotations} onSend={() => void sendFeedback()} /> : null}
      </div>
    </section>
  )
}

function buildFeedbackPrompt(file: FilePreviewSuccess, annotations: PreviewAnnotation[]): string {
  const items = annotations.map((annotation, index) => {
    const location = [
      annotation.locator.page ? `第 ${annotation.locator.page} 页` : '',
      annotation.locator.sheet ? `Sheet: ${annotation.locator.sheet}` : '',
      annotation.locator.cell ? `单元格: ${annotation.locator.cell}` : '',
      annotation.locator.lineStart ? `行: ${annotation.locator.lineStart}${annotation.locator.lineEnd && annotation.locator.lineEnd !== annotation.locator.lineStart ? `-${annotation.locator.lineEnd}` : ''}` : '',
      annotation.locator.timestamp !== undefined ? `时间: ${annotation.locator.timestamp}s` : '',
      annotation.locator.rect ? `相对区域: x=${annotation.locator.rect.x.toFixed(4)}, y=${annotation.locator.rect.y.toFixed(4)}, width=${annotation.locator.rect.width.toFixed(4)}, height=${annotation.locator.rect.height.toFixed(4)}` : '',
    ].filter(Boolean).join('；')
    return [
      `标注 ${index + 1}:`,
      location ? `位置：${location}` : '',
      annotation.selectedText ? `选中内容：${annotation.selectedText}` : '',
      `用户要求：${annotation.comment.trim()}`,
    ].filter(Boolean).join('\n')
  }).join('\n\n')
  return [
    '用户对当前 Workspace Root 中的文件进行了标注，请直接修改对应文件并在完成后说明变更。',
    `文件：${file.path}`,
    `文件类型：${file.kind}`,
    '',
    items,
    '',
    '修改必须保存在当前 Workspace Root 内；完成后请触发文件刷新，以便 Rino 重新预览。',
  ].join('\n')
}

function pathBase(path: string): string {
  return path.replace(/\\/g, '/').split('/').pop() || path
}

function parentPath(path: string): string {
  const normalized = path.replace(/\//g, '\\')
  const index = normalized.lastIndexOf('\\')
  return index > 0 ? normalized.slice(0, index) : normalized
}

function splitPath(path: string): string[] {
  return path.replace(/\//g, '\\').split('\\').filter(Boolean)
}

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`
}
