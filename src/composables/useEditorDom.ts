import { shallowRef } from 'vue'

// ——— 编辑器 DOM 句柄（模块级单例） ———
// 应用内只有一个编辑器实例：Editor.vue 负责登记/注销自己的 DOM 节点，
// Pinia store 与 Outline 等外部代码一律通过本句柄访问，避免全局 querySelector 直查。
// 使用 shallowRef：仅替换节点引用，不深追踪 DOM 内部结构。

const textareaEl = shallowRef<HTMLTextAreaElement | null>(null)
const previewScrollEl = shallowRef<HTMLElement | null>(null)
const editableEl = shallowRef<HTMLElement | null>(null)
const codeEditorEl = shallowRef<CodeEditorHandle | null>(null)

export interface EditorDomRefs {
  /** 编辑/实时预览模式下的 textarea */
  textarea?: HTMLTextAreaElement | null
  /** 可滚动的预览容器（预览模式 .preview-scroll / 实时模式 .preview-pane） */
  previewScroll?: HTMLElement | null
  /** 预览模式下可编辑的 .preview-content[contenteditable="true"] */
  editable?: HTMLElement | null
}

/** CodeMirror 编辑器句柄：与 textarea 能力对齐，供 store / Outline 统一调用 */
export interface CodeEditorHandle {
  /** 在选区插入 before/after，返回插入后的完整文本；无选区能力时返回 null */
  insertAtSelection(before: string, after: string, current: string): string | null
  /** 当前光标字符偏移 */
  getSelectionOffset(): number
  /** 设置光标位置 */
  setSelection(pos: number): void
  focus(): void
  hasFocus(): boolean
  /** 滚动信息：滚动位置 / 内容总高 / 可视高度 */
  getScrollMetrics(): { top: number; height: number; clientHeight: number }
  setScrollTop(top: number): void
  /** 把指定行滚动到可视区域并定位光标 */
  scrollToLine(line: number, content: string): void
  /** 把当前查找匹配滚动到可视区域 */
  scrollToMatch(): void
}

function register(refs: EditorDomRefs): void {
  textareaEl.value = refs.textarea ?? null
  previewScrollEl.value = refs.previewScroll ?? null
  editableEl.value = refs.editable ?? null
}

function unregister(): void {
  textareaEl.value = null
  previewScrollEl.value = null
  editableEl.value = null
}

/** CodeMirror 组件挂载/卸载时登记句柄（与 textarea 句柄相互独立） */
function registerCodeEditor(handle: CodeEditorHandle | null): void {
  codeEditorEl.value = handle
}

/**
 * 在编辑器当前选区插入 before/after（CodeMirror 优先，其次 textarea）。
 * 返回插入后的完整文本；无可用编辑器节点时返回 null。
 */
function insertAtSelection(before: string, after: string, current: string): string | null {
  const code = codeEditorEl.value
  if (code) return code.insertAtSelection(before, after, current)

  const ta = textareaEl.value
  if (!ta) return null

  const start = ta.selectionStart
  const end = ta.selectionEnd
  const selectedText = current.substring(start, end)
  const result =
    current.substring(0, start) + before + selectedText + after + current.substring(end)

  // 光标定位到插入内容的末尾
  requestAnimationFrame(() => {
    ta.focus()
    ta.selectionStart = ta.selectionEnd = start + before.length + selectedText.length
  })
  return result
}

/** 读取预览模式可编辑内容的 HTML；无可用节点时返回 null */
function getEditableHtml(): string | null {
  const el = editableEl.value
  if (!el) return null
  // 代码块工具条属于预览 UI，不属于文档内容，读取时剔除
  if (!el.querySelector('.code-block-bar')) return el.innerHTML
  const clone = el.cloneNode(true) as HTMLElement
  clone.querySelectorAll('.code-block-bar').forEach((bar) => bar.remove())
  return clone.innerHTML
}

/**
 * 大纲跳转：滚动预览区到对应标题（若存在），并将编辑区光标/滚动定位到指定行。
 */
function scrollToHeading(headingId: string, line: number, content: string): void {
  const container = previewScrollEl.value
  if (container) {
    const heading = container.querySelector(`#${headingId}`) as HTMLElement | null
    if (heading) {
      heading.scrollIntoView({ behavior: 'smooth', block: 'start' })
    }
  }
  scrollEditorToLine(line, content)
}

function scrollEditorToLine(line: number, content: string): void {
  const code = codeEditorEl.value
  if (code) {
    code.scrollToLine(line, content)
    return
  }

  const ta = textareaEl.value
  if (!ta) return

  const lines = content.split('\n')
  let charIndex = 0
  for (let i = 0; i < line; i++) {
    charIndex += lines[i].length + 1
  }

  // 将光标定位到标题行
  ta.selectionStart = ta.selectionEnd = charIndex
  ta.focus()

  // 用临时元素精确测量行高（考虑 padding）
  const lineHeight = parseFloat(getComputedStyle(ta).lineHeight) || 22
  const paddingTop = parseFloat(getComputedStyle(ta).paddingTop) || 0
  const targetTop = line * lineHeight + paddingTop
  ta.scrollTop = targetTop - ta.clientHeight / 3
}

/** 工具栏格式化动作：编辑态写成 Markdown 标记，预览态直接作用于 contenteditable DOM */
export type EditorFormatKind =
  | 'bold'
  | 'italic'
  | 'strike'
  | 'hr'
  | 'h2'
  | 'quote'
  | 'ul'
  | 'ol'
  | 'code'
  | 'table'
  | 'link'
  | 'image'
  | 'task'

/** 当前是否有可插入文本的编辑器（CodeMirror 或 textarea） */
function hasTextEditor(): boolean {
  return Boolean(codeEditorEl.value || textareaEl.value)
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
}

/**
 * 预览模式下按格式化动作改写 contenteditable DOM。
 * 走浏览器原生 execCommand，保存时再由 HTML→Markdown 逆转换回语法，
 * 这样「预览里选中文字点粗体」也能真正生效，而不是把 ** 追加到文末。
 */
function formatInPreview(kind: EditorFormatKind): boolean {
  const root = editableEl.value
  if (!root || root.getAttribute('contenteditable') !== 'true') return false

  const selection = window.getSelection()
  if (!selection) return false

  // 没有落在预览区内的选区时，把光标移到末尾，保证插入类动作有落点
  const ensureRange = (): Range => {
    const current = selection.rangeCount > 0 ? selection.getRangeAt(0) : null
    if (current && root.contains(current.commonAncestorContainer)) return current
    root.focus()
    const r = document.createRange()
    r.selectNodeContents(root)
    r.collapse(false)
    selection.removeAllRanges()
    selection.addRange(r)
    return r
  }

  const exec = (command: string, value?: string) => document.execCommand(command, false, value)

  /**
   * 直接在光标处插入 DOM 片段。
   * 不走 execCommand('insertHTML')：实测在预览 contenteditable 里会丢字符
   * （中英文本被吞掉，只剩空节点），用 Range 手工插入更可靠。
   */
  const insertHtml = (html: string) => {
    const range = ensureRange()
    const frag = range.createContextualFragment(html)
    const last = frag.lastChild
    range.deleteContents()
    range.insertNode(frag)
    if (last) {
      const after = document.createRange()
      after.setStartAfter(last)
      after.collapse(true)
      selection.removeAllRanges()
      selection.addRange(after)
    }
    root.focus()
  }

  /** 块级插入：不塞进光标所在段落内部，而是插到该段落之后（HTML 里块不能嵌在 p 里） */
  const insertBlockHtml = (html: string) => {
    const range = ensureRange()
    let node: Node | null =
      range.startContainer.nodeType === Node.TEXT_NODE
        ? range.startContainer.parentNode
        : range.startContainer
    while (node && node.parentNode !== root) node = node.parentNode
    const frag = range.createContextualFragment(html)
    const last = frag.lastChild
    if (node) root.insertBefore(frag, node.nextSibling)
    else root.appendChild(frag)
    if (last) {
      const after = document.createRange()
      after.setStartAfter(last)
      after.collapse(true)
      selection.removeAllRanges()
      selection.addRange(after)
    }
    root.focus()
  }

  /** 找光标所在的块级元素（p / h1-h6 / blockquote / li / div） */
  const closestBlock = (): Element | null => {
    const range = ensureRange()
    let node: Node | null = range.startContainer
    if (node.nodeType === Node.TEXT_NODE) node = node.parentNode
    while (node && node !== root) {
      const tag = (node as Element).tagName?.toLowerCase()
      if (tag && /^(p|h[1-6]|blockquote|li|div)$/.test(tag)) return node as Element
      node = node.parentNode
    }
    return null
  }

  /** 把光标所在块换成指定标签；光标不在块内时插入一个占位块 */
  const setBlockTag = (tag: string, fallbackText: string) => {
    const block = closestBlock()
    if (!block) {
      insertBlockHtml(`<${tag}>${escapeHtml(fallbackText)}</${tag}>`)
      return
    }
    const el = document.createElement(tag)
    while (block.firstChild) el.appendChild(block.firstChild)
    block.replaceWith(el)
    if (!el.textContent?.trim()) el.textContent = fallbackText
    const r = document.createRange()
    r.selectNodeContents(el)
    r.collapse(false)
    selection.removeAllRanges()
    selection.addRange(r)
    root.focus()
  }

  /**
   * 列表：自己造 ul/ol，不用 execCommand('insertUnorderedList')，
   * 后者会产出 <p><ul> 这种非法嵌套，保存时容易丢层级。
   */
  const setBlockList = (tag: 'ul' | 'ol') => {
    const block = closestBlock()
    // 已在列表项里再点一次 → 退回普通段落
    if (block && block.tagName.toLowerCase() === 'li') {
      const list = block.parentElement
      const p = document.createElement('p')
      while (block.firstChild) p.appendChild(block.firstChild)
      if (list && list.children.length === 1) {
        // 只剩这一项：整张列表换成段落，避免出现 <ul><p> 这种非法嵌套
        list.replaceWith(p)
      } else {
        block.remove()
        if (list) list.after(p)
      }
      const r = document.createRange()
      r.selectNodeContents(p)
      r.collapse(false)
      selection.removeAllRanges()
      selection.addRange(r)
      root.focus()
      return
    }
    const li = document.createElement('li')
    if (block) {
      while (block.firstChild) li.appendChild(block.firstChild)
      if (!li.textContent?.trim()) li.textContent = '列表项'
    } else {
      li.textContent = '列表项'
    }
    const list = document.createElement(tag)
    list.appendChild(li)
    if (block) block.replaceWith(list)
    else insertBlockHtml(list.outerHTML)
    const r = document.createRange()
    r.selectNodeContents(li)
    r.collapse(false)
    selection.removeAllRanges()
    selection.addRange(r)
    root.focus()
  }

  const selected = selection.toString()
  const textOr = (fallback: string) => escapeHtml(selected || fallback)

  switch (kind) {
    case 'bold':
      ensureRange()
      exec('bold')
      break
    case 'italic':
      ensureRange()
      exec('italic')
      break
    case 'strike':
      ensureRange()
      exec('strikeThrough')
      break
    case 'hr':
      insertBlockHtml('<hr>')
      break
    case 'h2':
      setBlockTag('h2', '标题')
      break
    case 'quote':
      setBlockTag('blockquote', '引用')
      break
    case 'ul':
      setBlockList('ul')
      break
    case 'ol':
      setBlockList('ol')
      break
    case 'code':
      // 带 code-block 类：命中 HTML→Markdown 的代码块规则，正文不会被丢掉
      insertBlockHtml(`<pre class="code-block"><code>${textOr('代码')}</code></pre>`)
      break
    case 'table':
      insertBlockHtml(
        '<table><thead><tr><th>标题</th><th>内容</th></tr></thead>' +
          '<tbody><tr><td>单元格</td><td>单元格</td></tr></tbody></table>'
      )
      break
    case 'link':
      insertHtml(`<a href="https://example.com">${textOr('链接文本')}</a>`)
      break
    case 'image':
      insertHtml('<img src="placeholder.png" alt="图片描述">')
      break
    case 'task':
      // 与 markdown-it-task-lists 的渲染结构保持一致，插入后立刻显示为复选框
      insertBlockHtml(
        '<ul class="contains-task-list">' +
          '<li class="task-list-item"><input class="task-list-item-checkbox" type="checkbox"> 待办事项</li>' +
          '</ul>'
      )
      break
    default:
      return false
  }

  // execCommand 通常已派发 input，这里兜底一次，确保 Editor 标记「未保存」
  root.dispatchEvent(new InputEvent('input', { bubbles: true }))
  return true
}

export function useEditorDom() {
  return {
    register,
    unregister,
    registerCodeEditor,
    insertAtSelection,
    hasTextEditor,
    formatInPreview,
    getEditableHtml,
    scrollToHeading
  }
}
