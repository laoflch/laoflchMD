<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, watch, nextTick } from 'vue'
import { useEditorStore } from '../stores/editor'
import { useSettingsStore } from '../stores/settings'
import { useToastStore } from '../stores/toast'
import type { FileEntry, RaftConfig, IndexSearchResult } from '../types'
import TreeNodeItem from './TreeNodeItem.vue'
import IndexInfoDialog from './IndexInfoDialog.vue'

const store = useEditorStore()
const settings = useSettingsStore()
const toastStore = useToastStore()

const emit = defineEmits<{
  close: []
}>()

const rootDir = ref<string | null>(null)
const treeData = ref<FileEntry[]>([])

// —— 文件名搜索（当前目录及子目录，前缀匹配） ——
const searchOpen = ref(false)
const searchKeyword = ref('')
const searchResults = ref<Array<{ name: string; path: string; relativePath: string }>>([])
const searchLoading = ref(false)
// 是否手动收起下拉列表（按 Esc 收起，再次输入时重新展开）
const dropdownClosed = ref(false)
let searchSeq = 0
let searchTimer: ReturnType<typeof setTimeout> | null = null

// 搜索输入框元素：打开搜索时自动聚焦
const searchInputEl = ref<HTMLInputElement | null>(null)

function toggleSearch() {
  searchOpen.value = !searchOpen.value
  if (!searchOpen.value) {
    if (searchTimer) clearTimeout(searchTimer)
    searchKeyword.value = ''
    searchResults.value = []
    dropdownClosed.value = false
  } else {
    nextTick(() => searchInputEl.value?.focus())
  }
}

function clearSearch() {
  if (searchTimer) clearTimeout(searchTimer)
  searchKeyword.value = ''
  searchResults.value = []
  dropdownClosed.value = false
}

async function runSearch() {
  const q = searchKeyword.value.trim()
  if (!rootDir.value || !q) {
    searchResults.value = []
    return
  }
  const seq = ++searchSeq
  searchLoading.value = true
  try {
    const res = await window.api.searchFiles(rootDir.value, q)
    if (seq === searchSeq) searchResults.value = res
  } catch {
    if (seq === searchSeq) searchResults.value = []
  } finally {
    if (seq === searchSeq) searchLoading.value = false
  }
}

function onSearchInput() {
  dropdownClosed.value = false
  if (searchTimer) clearTimeout(searchTimer)
  searchTimer = setTimeout(() => {
    void runSearch()
  }, 150)
}

// 搜索区域根元素：点击外部时关闭下拉列表并清空输入
const searchEl = ref<HTMLElement | null>(null)

function onDocumentClick(e: MouseEvent) {
  if (!searchOpen.value) return
  const el = searchEl.value
  if (el && e.target instanceof Node && el.contains(e.target)) return
  clearSearch()
}

// Esc：收起已展开的搜索下拉列表（输入内容保留）
function onDocumentKeydown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return
  if (!searchOpen.value) return
  if (!searchKeyword.value.trim() || dropdownClosed.value) return
  e.preventDefault()
  dropdownClosed.value = true
}

onMounted(() => {
  document.addEventListener('click', onDocumentClick)
  document.addEventListener('keydown', onDocumentKeydown)
  // 挂载前到达的打开请求（双击 .md 启动时侧栏可能还没展开）
  const pending = store.consumeOpenDir()
  if (pending) void openExplicitDir(pending)
})

onUnmounted(() => {
  document.removeEventListener('click', onDocumentClick)
  document.removeEventListener('keydown', onDocumentKeydown)
})

// 已挂载时收到新的打开请求（二次启动复用窗口）
watch(
  () => store.pendingOpenDir,
  (dir) => {
    if (dir) void openExplicitDir(dir)
  }
)

/** 逐级展开文件所在的所有子目录 */
async function expandToPath(filePath: string) {
  if (!rootDir.value) return
  const root = rootDir.value.replace(/\/+$/, '')
  if (!filePath.startsWith(root + '/')) return
  const parts = filePath.slice(root.length + 1).split('/').slice(0, -1)
  const next = new Set(expanded.value)
  let current = root
  for (const part of parts) {
    if (!part) continue
    current = `${current}/${part}`
    next.add(current)
  }
  expanded.value = next
  await nextTick()
}

async function openSearchResult(result: { name: string; path: string }) {
  try {
    await expandToPath(result.path)
    const content = await window.api.readFile(result.path)
    if (content !== null) {
      store.loadFile(content, result.path, null)
      selectedPath.value = result.path
    }
    clearSearch()
  } catch (e) {
    console.error('Failed to open search result:', e)
  }
}

// 切换根目录时重置搜索
watch(rootDir, () => {
  searchKeyword.value = ''
  searchResults.value = []
})
const expanded = ref<Set<string>>(new Set())
const selectedPath = ref<string | null>(null)
const loading = ref(false)

// Template refs for TreeNodeItem instances
const renamingPath = ref<string | null>(null)

// Context menu state
const contextMenu = ref<{
  visible: boolean
  x: number
  y: number
  targetPath: string
  isDirectory: boolean
  isMarkdown: boolean
}>({
  visible: false,
  x: 0,
  y: 0,
  targetPath: '',
  isDirectory: false,
  isMarkdown: false
})

// 右键菜单根元素：用于测量高度，底部超出可视区时整体上移
const contextMenuEl = ref<HTMLElement | null>(null)

async function loadDir(dirPath: string): Promise<FileEntry[]> {
  try {
    return await window.api.readDir(dirPath)
  } catch {
    return []
  }
}

async function openDir(dirPath: string) {
  rootDir.value = dirPath
  loading.value = true
  treeData.value = await loadDir(dirPath)
  loading.value = false
  // 持久化上次打开的目录：主进程写文件（可靠），localStorage 作为兼容回退
  localStorage.setItem('lastOpenedDir', dirPath)
  void window.api.setAppState('lastOpenedDir', dirPath)
  checkIndexed(treeData.value)
}

async function openDirectory() {
  const dir = await window.api.openDirectory()
  if (dir) {
    await openDir(dir)
  }
}

// 外部要求打开目录（启动参数、二次启动、文件管理器双击）：
// 直接以该目录为根刷新树，并选中/展开当前正在编辑的文件
let explicitDirOpened = false
async function openExplicitDir(dir: string) {
  explicitDirOpened = true
  store.consumeOpenDir()
  await openDir(dir)
  if (store.filePath) {
    selectedPath.value = store.filePath
    void expandToPath(store.filePath)
  }
}

async function selectNode(entry: FileEntry) {
  if (entry.isDirectory) {
    // 点击目录：选中并展开/收起
    selectedPath.value = entry.path
    toggleExpand(entry)
    return
  }

  if (!entry.fileType) return

  // Open file directly
  try {
    const content = await window.api.readFile(entry.path)
    if (content !== null) {
      store.loadFile(content, entry.path, null)
      selectedPath.value = entry.path
    }
  } catch (err) {
    console.error('Failed to open file:', err)
  }
}

// 展开/收起目录（双击行或点击三角号触发）
function toggleExpand(entry: FileEntry) {
  if (!entry.isDirectory) return
  const newExpanded = new Set(expanded.value)
  if (newExpanded.has(entry.path)) {
    newExpanded.delete(entry.path)
  } else {
    newExpanded.add(entry.path)
  }
  expanded.value = newExpanded
}

async function refreshTree() {
  if (rootDir.value) {
    const currentDir = rootDir.value
    const wasExpanded = new Set(expanded.value)
    expanded.value = new Set()
    await openDir(currentDir)
    // Restore expanded state
    expanded.value = new Set(wasExpanded)
  }
}

// Watch for store file path changes to update selection
watch(() => store.filePath, (newPath) => {
  if (newPath) {
    selectedPath.value = newPath
  }
})

// 全文索引功能是否关闭（索引服务总开关 / 全文索引子开关）
const fulltextOff = computed(() => !settings.indexEnabled || !settings.fulltextEnabled)
// 向量索引功能是否关闭（索引服务总开关 / 向量文本索引子开关）
const vectorOff = computed(() => !settings.indexEnabled || !settings.vectorTextEnabled)
// 右键目标为 YAML / HTML 文件时，索引相关菜单项禁用（索引服务暂只支持 Markdown）
const indexTargetUnsupported = computed(() => !contextMenu.value.isDirectory && !contextMenu.value.isMarkdown)

// 开关变化时同步刷新「全文」「向量」标签：关闭清空，重新打开时重新检测
watch(
  [
    () => settings.indexEnabled,
    () => settings.fulltextEnabled,
    () => settings.vectorTextEnabled,
    () => settings.raftEnabled
  ],
  () => {
    if (fulltextOff.value) indexedPaths.value = new Set()
    if (vectorOff.value) vectorIndexedPaths.value = new Set()
    if (rootDir.value) checkIndexed(treeData.value)
  }
)

// 保存后重建索引完成：重新检测当前目录的「全文」「向量」标签
watch(() => store.indexRefreshVersion, () => {
  if (rootDir.value) {
    checkIndexed(treeData.value)
  }
})

// 索引详情弹窗状态
const indexInfoOpen = ref(false)
const indexInfoDoc = ref<IndexSearchResult | null>(null)
const indexInfoEntry = ref<FileEntry | null>(null)

// 点击「全文」标签：查询并展示索引详细信息
async function showIndexInfo(entry: FileEntry) {
  indexInfoEntry.value = entry
  try {
    const res = await window.api.indexGetDoc('local', entry.path, undefined, undefined, undefined, raftCfg())
    if (!res.ok || !res.doc) {
      toastStore.pushToast('err', res.message || '获取索引详情失败')
      return
    }
    indexInfoDoc.value = res.doc
    indexInfoOpen.value = true
  } catch (e) {
    toastStore.pushToast('err', e instanceof Error ? e.message : '获取索引详情失败')
  }
}

// 索引项被删除后：移除对应文件的「全文」标签
function onIndexInfoDeleted() {
  const entry = indexInfoEntry.value
  if (entry) {
    const next = new Set(indexedPaths.value)
    next.delete(entry.path)
    indexedPaths.value = next
  }
  indexInfoEntry.value = null
}

// Context menu handlers
async function showContextMenu(event: MouseEvent, entry: FileEntry) {
  event.preventDefault()
  contextMenu.value = {
    visible: true,
    x: event.clientX,
    y: event.clientY,
    targetPath: entry.path,
    isDirectory: entry.isDirectory,
    isMarkdown: entry.isMarkdown
  }
  await nextTick()
  const el = contextMenuEl.value
  if (!el) return
  const margin = 8
  const maxTop = window.innerHeight - el.offsetHeight - margin
  if (contextMenu.value.y > maxTop) {
    contextMenu.value = { ...contextMenu.value, y: Math.max(margin, maxTop) }
  }
}

function closeContextMenu() {
  contextMenu.value.visible = false
}

// 索引服务暂只支持 Markdown 文件：YAML / HTML 文件不可索引
function indexUnsupported(): boolean {
  const { isDirectory, isMarkdown } = contextMenu.value
  if (isDirectory || isMarkdown) return false
  toastStore.pushToast('err', '索引服务暂只支持 Markdown 文件')
  return true
}

async function handleNewFile() {
  closeContextMenu()
  const parentDir = contextMenu.value.isDirectory
    ? contextMenu.value.targetPath
    : rootDir.value
  if (!parentDir) return

  await window.api.newFile(parentDir)
  await refreshTree()
}

async function handleNewFolder() {
  closeContextMenu()
  const parentDir = contextMenu.value.isDirectory
    ? contextMenu.value.targetPath
    : rootDir.value
  if (!parentDir) return

  await window.api.newFolder(parentDir)
  await refreshTree()
}

async function handleDelete() {
  closeContextMenu()
  const targetPath = contextMenu.value.targetPath
  const success = await window.api.delete(targetPath)
  if (success) {
    if (store.filePath === targetPath) {
      store.newFile()
    }
    await refreshTree()
  }
}

async function handleRename() {
  const targetPath = contextMenu.value.targetPath
  closeContextMenu()
  await nextTick()
  renamingPath.value = targetPath
}

async function handleRenameComplete(oldPath: string, newPath: string | null) {
  renamingPath.value = null
  if (newPath) {
    // If the renamed file was open, update the store file path
    if (store.filePath === oldPath) {
      store.setFilePath(newPath)
    }
    await refreshTree()
  }
}

// 全文检索：生成索引
const indexing = ref(false)

async function handleIndex() {
  closeContextMenu()
  const targetPath = contextMenu.value.targetPath
  const isDir = contextMenu.value.isDirectory
  if (!targetPath) return
  if (indexUnsupported()) return
  // 索引服务关闭时禁用全文索引功能
  if (!settings.indexEnabled || !settings.fulltextEnabled) {
    toastStore.pushToast(
      'err',
      settings.indexEnabled ? '全文索引服务已关闭，请在全局设置中启用' : '索引服务已关闭，请在全局设置中启用'
    )
    return
  }
  indexing.value = true
  const protocol = settings.indexProtocol
  const host = protocol === 'grpc' ? settings.grpcHost : settings.restHost
  const port = protocol === 'grpc' ? settings.grpcPort : settings.restPort
  try {
    if (isDir) {
      // 目录：逐文件建索引，每个文件独立一条进度提示（堆叠显示，8 秒后自动消失）
      const unsubscribe = window.api.onIndexProgress((p) => {
        toastStore.pushToast('progress', `正在索引 ${p.done}/${p.total}: ${p.fileName}`, true, 8000)
      })
      try {
        const res = await window.api.indexDir(protocol, host, port, settings.indexName, targetPath, raftCfg())
        toastStore.pushToast(res.ok ? 'ok' : 'err', res.message)
        if (res.ok) checkIndexed(treeData.value)
      } finally {
        unsubscribe()
      }
    } else {
      const res = await window.api.indexLocalFile(protocol, host, port, settings.indexName, targetPath, raftCfg())
      toastStore.pushToast(res.ok ? 'ok' : 'err', res.message)
      // 仅真正索引成功（跳过空文件时 docId 为空）才标记「全文」
      if (res.ok && res.docId !== undefined) {
        const next = new Set(indexedPaths.value)
        next.add(targetPath)
        indexedPaths.value = next
      }
    }
  } catch (e: unknown) {
    toastStore.pushToast('err', e instanceof Error ? e.message : '生成索引失败')
  } finally {
    indexing.value = false
  }
}

// 索引状态检查：统一查询「全文」+「向量」两个状态（按 BLAKE3 摘要精确匹配）
const indexedPaths = ref<Set<string>>(new Set())
const vectorIndexedPaths = ref<Set<string>>(new Set())
let checkSeq = 0

// Raft KV 连接参数：索引状态的唯一真源
function raftCfg(): RaftConfig {
  return {
    protocol: settings.raftProtocol,
    host: settings.raftHost,
    port: settings.raftProtocol === 'grpc' ? settings.raftGrpcPort : settings.raftRestPort,
    group: settings.raftGroup
  }
}

async function checkIndexed(files: FileEntry[]) {
  // 索引服务关闭、或 Raft 索引状态关闭（状态无从查询）时不检测，清空「全文」「向量」标签
  if (!settings.indexEnabled || !settings.raftEnabled) {
    indexedPaths.value = new Set()
    vectorIndexedPaths.value = new Set()
    return
  }
  const mdFiles = files.filter((f) => f.isMarkdown && !f.isDirectory)
  if (mdFiles.length === 0) return
  const seq = ++checkSeq
  try {
    const res = await window.api.indexCheckFiles(
      mdFiles.map((f) => f.path),
      raftCfg()
    )
    if (seq !== checkSeq) return // 丢弃过期结果
    if (!res.ok) return
    const nextFt = new Set(indexedPaths.value)
    const nextVec = new Set(vectorIndexedPaths.value)
    for (const [p, st] of Object.entries(res.results)) {
      if (st.hasFulltext) nextFt.add(p)
      else nextFt.delete(p)
      if (st.hasVector) nextVec.add(p)
      else nextVec.delete(p)
    }
    // 子开关关闭时不显示对应标签
    if (!settings.fulltextEnabled) nextFt.clear()
    if (!settings.vectorTextEnabled) nextVec.clear()
    indexedPaths.value = nextFt
    vectorIndexedPaths.value = nextVec
  } catch {
    // 服务不可达等静默忽略，标签不显示
  }
}

function handleChildrenLoaded(entries: FileEntry[]) {
  checkIndexed(entries)
}

// 向量索引：生成向量索引（仅 gRPC，复用 grpc 地址/端口）
const vectorIndexing = ref(false)

async function handleVectorIndex() {
  closeContextMenu()
  const targetPath = contextMenu.value.targetPath
  const isDir = contextMenu.value.isDirectory
  if (!targetPath) return
  if (indexUnsupported()) return
  // 索引服务关闭时禁用向量索引功能
  if (!settings.indexEnabled || !settings.vectorTextEnabled) {
    toastStore.pushToast(
      'err',
      settings.indexEnabled ? '向量文本索引服务已关闭，请在全局设置中启用' : '索引服务已关闭，请在全局设置中启用'
    )
    return
  }
  vectorIndexing.value = true
  try {
    const chunkSize = settings.vectorChunkSize
    const overlap = settings.vectorChunkOverlap
    if (isDir) {
      // 目录：逐文件建向量索引，每个文件独立一条进度提示
      const unsubscribe = window.api.onVectorProgress((p) => {
        toastStore.pushToast('progress', `正在向量索引 ${p.done}/${p.total}: ${p.fileName}`, true, 8000)
      })
      try {
        const res = await window.api.vectorIndexDir(
          raftCfg(),
          settings.grpcHost,
          settings.grpcPort,
          settings.vectorIndexName,
          settings.vectorModelName,
          targetPath,
          chunkSize,
          overlap
        )
        toastStore.pushToast(res.ok ? 'ok' : 'err', res.message)
        if (res.ok) checkIndexed(treeData.value)
      } finally {
        unsubscribe()
      }
    } else {
      const res = await window.api.vectorIndexLocal(
        raftCfg(),
        settings.grpcHost,
        settings.grpcPort,
        settings.vectorIndexName,
        settings.vectorModelName,
        targetPath,
        chunkSize,
        overlap
      )
      toastStore.pushToast(res.ok ? 'ok' : 'err', res.message)
      // 仅真正索引成功（跳过空文件时 count 为 0）才标记「向量」
      if (res.ok && res.count > 0) {
        const next = new Set(vectorIndexedPaths.value)
        next.add(targetPath)
        vectorIndexedPaths.value = next
      }
    }
  } catch (e: unknown) {
    toastStore.pushToast('err', e instanceof Error ? e.message : '生成向量索引失败')
  } finally {
    vectorIndexing.value = false
  }
}

// 向量索引：删除目标文件/目录的向量索引
async function handleVectorDelete() {
  closeContextMenu()
  const targetPath = contextMenu.value.targetPath
  if (!targetPath) return
  if (indexUnsupported()) return
  try {
    const res = await window.api.vectorDeleteFile(
      raftCfg(),
      settings.grpcHost,
      settings.grpcPort,
      settings.vectorIndexName,
      'local',
      targetPath
    )
    toastStore.pushToast(res.ok ? 'ok' : 'err', res.message)
    if (res.ok) {
      const next = new Set(vectorIndexedPaths.value)
      next.delete(targetPath)
      vectorIndexedPaths.value = next
    }
  } catch (e: unknown) {
    toastStore.pushToast('err', e instanceof Error ? e.message : '删除向量索引失败')
  }
}

// ———————— 组合索引操作（全文 / 向量 / 重新索引） ————————

function fulltextCfg() {
  const protocol = settings.indexProtocol
  return {
    protocol,
    host: protocol === 'grpc' ? settings.grpcHost : settings.restHost,
    port: protocol === 'grpc' ? settings.grpcPort : settings.restPort,
    indexName: settings.indexName
  }
}

function vectorCfg() {
  return {
    host: settings.grpcHost,
    port: settings.grpcPort,
    indexName: settings.vectorIndexName,
    modelName: settings.vectorModelName,
    chunkSize: settings.vectorChunkSize,
    overlap: settings.vectorChunkOverlap
  }
}

/** 收集目标下的 Markdown 文件（单文件直接返回；目录递归） */
async function collectMarkdownPaths(targetPath: string, isDir: boolean): Promise<string[]> {
  if (!isDir) return [targetPath]
  const out: string[] = []
  async function walk(dir: string) {
    const entries = await loadDir(dir)
    for (const e of entries) {
      if (e.isDirectory) await walk(e.path)
      else if (e.name.toLowerCase().endsWith('.md')) out.push(e.path)
    }
  }
  await walk(targetPath)
  return out
}

/** 删除单个文件的全文索引；无索引视为已达成目标 */
async function deleteFulltextOf(filePath: string): Promise<boolean> {
  const ft = fulltextCfg()
  try {
    const doc = await window.api.indexGetDoc('local', filePath, undefined, undefined, undefined, raftCfg())
    if (!doc.ok || !doc.doc) return true
    const id = String(doc.doc.docId ?? '')
    if (!/^\d+$/.test(id)) return true
    const res = await window.api.indexDeleteDoc(
      ft.protocol,
      ft.host,
      ft.port,
      ft.indexName,
      id,
      { ...doc.doc.fields },
      raftCfg()
    )
    return res.ok
  } catch {
    return false
  }
}

/** 删除单个文件的向量索引；无索引时保持静默 */
async function deleteVectorOf(filePath: string): Promise<boolean> {
  const v = vectorCfg()
  try {
    await window.api.vectorDeleteFile(raftCfg(), v.host, v.port, v.indexName, 'local', filePath)
    return true
  } catch {
    return false
  }
}

/** 生成全文 & 向量索引（依次执行，沿用各自子开关） */
async function handleIndexBoth() {
  await handleIndex()
  await handleVectorIndex()
}

/** 删除全文索引（文件或目录） */
async function handleFulltextDelete() {
  closeContextMenu()
  const { targetPath, isDirectory } = contextMenu.value
  if (!targetPath) return
  if (indexUnsupported()) return
  if (!settings.indexEnabled || !settings.fulltextEnabled) {
    toastStore.pushToast(
      'err',
      settings.indexEnabled ? '全文索引服务已关闭，请在全局设置中启用' : '索引服务已关闭，请在全局设置中启用'
    )
    return
  }
  try {
    const files = await collectMarkdownPaths(targetPath, isDirectory)
    let done = 0
    for (const f of files) {
      if (await deleteFulltextOf(f)) done++
    }
    toastStore.pushToast('ok', `已删除 ${done} 个文件的全文索引`)
    const next = new Set(indexedPaths.value)
    for (const f of files) next.delete(f)
    indexedPaths.value = next
    checkIndexed(treeData.value)
  } catch (e: unknown) {
    toastStore.pushToast('err', e instanceof Error ? e.message : '删除全文索引失败')
  }
}

/** 删除全文和向量索引（文件或目录） */
async function handleAllDelete() {
  closeContextMenu()
  const { targetPath, isDirectory } = contextMenu.value
  if (!targetPath) return
  if (indexUnsupported()) return
  if (!settings.indexEnabled) {
    toastStore.pushToast('err', '索引服务已关闭，请在全局设置中启用')
    return
  }
  try {
    const files = await collectMarkdownPaths(targetPath, isDirectory)
    let done = 0
    for (const f of files) {
      const okFt = await deleteFulltextOf(f)
      const okVec = await deleteVectorOf(f)
      if (okFt && okVec) done++
    }
    toastStore.pushToast('ok', `已删除 ${done} 个文件的全文和向量索引`)
    const nextFt = new Set(indexedPaths.value)
    const nextVec = new Set(vectorIndexedPaths.value)
    for (const f of files) {
      nextFt.delete(f)
      nextVec.delete(f)
    }
    indexedPaths.value = nextFt
    vectorIndexedPaths.value = nextVec
    checkIndexed(treeData.value)
  } catch (e: unknown) {
    toastStore.pushToast('err', e instanceof Error ? e.message : '删除索引失败')
  }
}

/** 重新索引：仅更新已有索引，原本没有索引的文件不新增 */
async function handleReindex() {
  closeContextMenu()
  const { targetPath, isDirectory } = contextMenu.value
  if (!targetPath) return
  if (indexUnsupported()) return
  if (!settings.indexEnabled) {
    toastStore.pushToast('err', '索引服务已关闭，请在全局设置中启用')
    return
  }
  try {
    const files = await collectMarkdownPaths(targetPath, isDirectory)
    const ft = { ...fulltextCfg(), regenerate: settings.fulltextEnabled }
    const vc = { ...vectorCfg(), regenerate: settings.vectorTextEnabled }
    let updated = 0
    let failed = 0
    for (const f of files) {
      const res = await window.api.indexRefreshAfterSave(
        raftCfg(),
        'local',
        f,
        undefined,
        undefined,
        undefined,
        ft,
        vc,
        true
      )
      if (res?.ok) {
        if (res.message) updated++
      } else {
        failed++
      }
    }
    if (failed > 0) {
      toastStore.pushToast('err', `重新索引完成：更新 ${updated} 个，失败 ${failed} 个`)
    } else if (updated > 0) {
      toastStore.pushToast('ok', `已重新索引 ${updated} 个文件（无索引的文件已跳过）`)
    } else {
      toastStore.pushToast('ok', '没有已建立索引的文件，已跳过')
    }
    checkIndexed(treeData.value)
  } catch (e: unknown) {
    toastStore.pushToast('err', e instanceof Error ? e.message : '重新索引失败')
  }
}

// Click outside context menu to close it
if (typeof document !== 'undefined') {
  document.addEventListener('click', (e) => {
    if (contextMenu.value.visible) {
      const target = e.target as HTMLElement
      if (!target.closest('.context-menu')) {
        closeContextMenu()
      }
    }
  })
}

onMounted(async () => {
  // 恢复上次打开的目录：优先主进程持久化，回退 localStorage
  let lastDir: string | null = null
  try {
    lastDir = await window.api.getAppState('lastOpenedDir')
  } catch {
    lastDir = null
  }
  if (!lastDir) lastDir = localStorage.getItem('lastOpenedDir')
  // 外部已经指定了要打开的目录（启动参数/文件管理器），不要再拿上次的目录覆盖
  if (explicitDirOpened) return
  if (lastDir) {
    await openDir(lastDir)
  }

  // If a file was previously open, select it in the tree
  if (store.filePath) {
    selectedPath.value = store.filePath
    // If no lastDir was saved, try to open the directory of the current file
    if (!lastDir) {
      const dir = await window.api.getFileDir(store.filePath)
      if (dir) {
        await openDir(dir)
      }
    }
  }
})

defineExpose({ refreshTree, openDir })
</script>

<template>
  <div class="file-tree-sidebar" :class="{ 'dark-theme': store.isDarkTheme }" @contextmenu.prevent>
    <!-- Header: 目录名 + 打开文件夹按钮（搜索时用搜索框替换目录名显示） -->
    <div class="sidebar-header" :class="{ 'search-mode': searchOpen }">
      <!-- 文件名搜索：占用「当前文件夹」位置，不再单独占一行 -->
      <div v-if="searchOpen" ref="searchEl" class="tree-search">
        <div class="tree-search-bar">
          <input
            ref="searchInputEl"
            v-model="searchKeyword"
            class="tree-search-input"
            type="text"
            placeholder="搜索文件名"
            title="搜索当前目录及子目录的文件名"
            @input="onSearchInput"
            @keydown.enter="runSearch"
          />
          <button class="tree-search-btn" title="清空搜索" @click="clearSearch">
            <svg width="12" height="12" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
              <path d="M4 4l8 8M12 4l-8 8"/>
            </svg>
          </button>
        </div>
        <div v-if="searchKeyword.trim() && !dropdownClosed" class="tree-search-results">
          <div v-if="searchLoading" class="tree-search-empty">搜索中...</div>
          <div v-else-if="searchResults.length === 0" class="tree-search-empty">无匹配文件</div>
          <template v-else>
            <div
              v-for="result in searchResults"
              :key="result.path"
              class="tree-search-item"
              :title="result.path"
              @click="openSearchResult(result)"
            >
              <span class="tree-search-name">{{ result.name }}</span>
              <span class="tree-search-path">{{ result.relativePath }}</span>
            </div>
          </template>
        </div>
      </div>
      <!-- 搜索模式：查找图标位于行最右，点击退出搜索 -->
      <button v-if="searchOpen" class="icon-btn active" title="退出搜索" @click="toggleSearch">
        <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="7" cy="7" r="4.5"/>
          <path d="M10.5 10.5L14 14"/>
        </svg>
      </button>
      <div v-if="!searchOpen" class="root-path" :title="rootDir || ''">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path d="M1.5 3.5a1 1 0 0 1 1-1h3.172a1 1 0 0 1 .707.293L7.5 3.914H13.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V3.5Z"/>
        </svg>
        <span class="root-path-text">{{ rootDir ? rootDir.split('/').pop() || rootDir : '未打开文件夹' }}</span>
      </div>
      <div v-if="!searchOpen" class="sidebar-actions">
        <button
          class="icon-btn"
          title="搜索文件名"
          @click="toggleSearch"
          :disabled="!rootDir"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round">
            <circle cx="7" cy="7" r="4.5"/>
            <path d="M10.5 10.5L14 14"/>
          </svg>
        </button>
        <button
          class="icon-btn"
          title="刷新"
          @click="refreshTree"
          :disabled="!rootDir || loading"
        >
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" :class="{ spinning: loading }">
            <path d="M13.5 8a5.5 5.5 0 1 1-1.8-4"/>
            <path d="M13 2v3.5h-3.5"/>
          </svg>
        </button>
        <button class="icon-btn" title="打开文件夹" @click="openDirectory">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M1.5 3.5a1 1 0 0 1 1-1h3.172a1 1 0 0 1 .707.293L7.5 3.914H13.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V3.5Z"/>
          </svg>
        </button>
      </div>
    </div>

    <!-- Loading indicator -->
    <div v-if="loading" class="tree-loading">
      <span class="loading-spinner"></span>
      加载中...
    </div>

    <!-- No folder open state -->
    <div v-else-if="!rootDir" class="empty-state">
      <svg width="48" height="48" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5">
        <path d="M3 7v10a2 2 0 002 2h14a2 2 0 002-2V9a2 2 0 00-2-2h-6l-2-2H5a2 2 0 00-2 2z"/>
      </svg>
      <p>打开一个文件夹以浏览文件</p>
      <button class="open-dir-btn" @click="openDirectory">打开文件夹</button>
    </div>

    <!-- Empty folder state -->
    <div v-else-if="treeData.length === 0" class="empty-state">
      <p>文件夹为空</p>
      <button class="open-dir-btn" @click="openDirectory">重新选择文件夹</button>
    </div>

    <!-- File tree -->
    <div v-else class="tree-container">
      <TreeNodeItem
        v-for="entry in treeData"
        :key="entry.path"
        :entry="entry"
        :expanded="expanded"
        :selected-path="selectedPath"
        :renaming-path="renamingPath"
        :indexed-paths="indexedPaths"
        :vector-indexed-paths="vectorIndexedPaths"
        :depth="0"
        @select="selectNode"
        @toggle-expand="toggleExpand"
        @contextmenu="showContextMenu"
        @rename-complete="handleRenameComplete"
        @children-loaded="handleChildrenLoaded"
        @index-click="showIndexInfo"
      />
    </div>

    <!-- 索引详情弹窗 -->
    <IndexInfoDialog :open="indexInfoOpen" :doc="indexInfoDoc" @close="indexInfoOpen = false" @deleted="onIndexInfoDeleted" />

    <!-- Context menu -->
    <div
      v-if="contextMenu.visible"
      ref="contextMenuEl"
      class="context-menu"
      :style="{ left: contextMenu.x + 'px', top: contextMenu.y + 'px' }"
    >
      <div class="context-menu-item" @click="handleNewFile">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path d="M9.5 1.5a.5.5 0 0 0-1 0V4H6a.5.5 0 0 0 0 1h2.5v2.5a.5.5 0 0 0 1 0V5H12a.5.5 0 0 0 0-1H9.5V1.5Z"/>
        </svg>
        新建文件
      </div>
      <div class="context-menu-item" @click="handleNewFolder">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path d="M1.5 3.5a1 1 0 0 1 1-1h3.172a1 1 0 0 1 .707.293L7.5 3.914H13.5a1 1 0 0 1 1 1v7a1 1 0 0 1-1 1h-11a1 1 0 0 1-1-1V3.5Z"/>
        </svg>
        新建文件夹
      </div>
      <div class="context-menu-item" @click="handleRename">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path d="M12.146.146a.5.5 0 0 1 .708 0l3 3a.5.5 0 0 1 0 .708l-10 10a.5.5 0 0 1-.168.11l-5 2a.5.5 0 0 1-.65-.65l2-5a.5.5 0 0 1 .11-.168l10-10zM11.207 2.5 13.5 4.793 14.793 3.5 12.5 1.207 11.207 2.5zm1.586 3L10.5 3.207 4 9.707V10h.5a.5.5 0 0 1 .5.5v.5h.5a.5.5 0 0 1 .5.5v.5h.293l6.5-6.5zm-9.761 5.175-.106.106-1.113 2.78 2.78-1.113.106-.106A.5.5 0 0 1 5 10.5V10h-.5a.5.5 0 0 1-.5-.5V9h-.293a.5.5 0 0 1-.176-.034z"/>
        </svg>
        重命名
      </div>
      <div class="context-menu-item" :class="{ disabled: indexing || fulltextOff || indexTargetUnsupported }" @click="handleIndex">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 2.5v11M3.5 8h9"/>
        </svg>
        生成全文索引
      </div>
      <div class="context-menu-item" :class="{ disabled: vectorIndexing || vectorOff || indexTargetUnsupported }" @click="handleVectorIndex">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <circle cx="4.5" cy="5" r="1.6"/>
          <circle cx="11.5" cy="4" r="1.6"/>
          <circle cx="11" cy="11.5" r="1.6"/>
          <path d="M4.5 5l5 5M11.5 4l-3 1.8M6.6 6.4l4.4 3"/>
        </svg>
        生成向量索引
      </div>
      <div
        class="context-menu-item"
        :class="{ disabled: indexing || vectorIndexing || fulltextOff || vectorOff || indexTargetUnsupported }"
        @click="handleIndexBoth"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M8 2.5v7M4.5 6h7"/>
          <circle cx="4" cy="12.5" r="1.3"/>
          <circle cx="8" cy="12.5" r="1.3"/>
          <circle cx="12" cy="12.5" r="1.3"/>
        </svg>
        生成全文&向量索引
      </div>
      <div class="context-menu-item" :class="{ disabled: indexing || vectorIndexing || indexTargetUnsupported }" @click="handleReindex">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M13 8a5 5 0 1 1-1.5-3.5"/>
          <path d="M13 2v3h-3"/>
        </svg>
        重新索引
      </div>
      <div class="context-menu-divider"></div>
      <div class="context-menu-item" :class="{ disabled: indexing || fulltextOff || indexTargetUnsupported }" @click="handleFulltextDelete">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 1.5h4M2.5 4h11M5.5 4l.5 10h4l.5-10"/>
        </svg>
        删除全文索引
      </div>
      <div class="context-menu-item" :class="{ disabled: vectorOff || indexTargetUnsupported }" @click="handleVectorDelete">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 1.5h4M2.5 4h11M5.5 4l.5 10h4l.5-10M6.5 6.5v5M9.5 6.5v5"/>
        </svg>
        删除向量索引
      </div>
      <div
        class="context-menu-item"
        :class="{ disabled: fulltextOff || vectorOff || indexTargetUnsupported }"
        @click="handleAllDelete"
      >
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
          <path d="M6 1.5h4M2.5 4h11M5.5 4l.5 10h4l.5-10"/>
          <path d="M10.5 9.5l2 2M12.5 9.5l-2 2"/>
        </svg>
        删除全文和向量索引
      </div>
      <div class="context-menu-divider"></div>
      <div class="context-menu-item danger" @click="handleDelete">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="currentColor">
          <path d="M5.5 5.5A.5.5 0 0 1 6 6v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5Zm2.5 0a.5.5 0 0 1 .5.5v6a.5.5 0 0 1-1 0V6a.5.5 0 0 1 .5-.5Zm3 .5a.5.5 0 0 0-1 0v6a.5.5 0 0 0 1 0V6Z"/>
          <path d="M14.5 3a1 1 0 0 1-1 1H13v9a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V4h-.5a1 1 0 0 1-1-1V2a1 1 0 0 1 1-1H6a1 1 0 0 1 1-1h2a1 1 0 0 1 1 1h3.5a1 1 0 0 1 1 1v1ZM4.118 4 4 4.059V13a1 1 0 0 0 1 1h6a1 1 0 0 0 1-1V4.059L11.882 4H4.118ZM2.5 3V2h11v1h-11Z"/>
        </svg>
        删除
      </div>
    </div>
  </div>
</template>

<style scoped>
.file-tree-sidebar {
  width: 100%;
  height: 100%;
  display: flex;
  flex-direction: column;
  background: transparent;
  font-size: 13px;
  user-select: none;
  position: relative;
  overflow: hidden;
}

.sidebar-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 8px 12px;
  border-bottom: 1px solid var(--border-color);
  flex-shrink: 0;
  gap: 8px;
  position: relative;
}

/* 搜索模式：减小输入框上下与右侧边距 */
.sidebar-header.search-mode {
  padding: 4px 6px 4px 12px;
}

.sidebar-actions {
  display: flex;
  gap: 4px;
  flex-shrink: 0;
}

.icon-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  border-radius: 4px;
  cursor: pointer;
  padding: 0;
}

.icon-btn:hover:not(:disabled) {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.icon-btn:disabled {
  opacity: 0.4;
  cursor: not-allowed;
}

.icon-btn .spinning {
  animation: spin 0.8s linear infinite;
  transform-origin: center;
}

.root-path {
  display: flex;
  align-items: center;
  gap: 6px;
  color: var(--text-muted);
  font-size: 12px;
  flex: 1;
  min-width: 0;
}

.root-path-text {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-container {
  flex: 1;
  overflow-y: auto;
  overflow-x: hidden;
  padding: 4px 0;
}

/* Context menu */
.context-menu {
  position: fixed;
  z-index: 1000;
  min-width: 160px;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 6px;
  box-shadow: 0 4px 12px rgba(0, 0, 0, 0.15);
  padding: 4px 0;
}

.context-menu-item {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 6px 12px;
  cursor: pointer;
  color: var(--text-primary);
  font-size: 13px;
}

.context-menu-item:hover {
  background: var(--accent-color);
  color: #fff;
}

.context-menu-item.disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.context-menu-item.disabled:hover {
  background: transparent;
  color: var(--text-primary);
}

.context-menu-item.danger:hover {
  background: #e74c3c;
  color: #fff;
}

.context-menu-divider {
  height: 1px;
  background: var(--border-color);
  margin: 4px 8px;
}

/* Empty state */
.empty-state {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 12px;
  padding: 32px 16px;
  color: var(--text-muted);
  text-align: center;
  flex: 1;
}

.empty-state p {
  font-size: 13px;
  line-height: 1.5;
}

.open-dir-btn {
  padding: 6px 16px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  background: var(--bg-tertiary);
  color: var(--text-primary);
  cursor: pointer;
  font-size: 13px;
}

.open-dir-btn:hover {
  background: var(--accent-color);
  color: #fff;
  border-color: var(--accent-color);
}

/* Loading */
.tree-loading {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  padding: 24px;
  color: var(--text-muted);
  font-size: 13px;
}

.loading-spinner {
  width: 14px;
  height: 14px;
  border: 2px solid var(--border-color);
  border-top-color: var(--accent-color);
  border-radius: 50%;
  animation: spin 0.6s linear infinite;
  display: inline-block;
}

@keyframes spin {
  to { transform: rotate(360deg); }
}

/* —— 文件名搜索（内嵌在头部，替换「当前文件夹」显示） —— */
.tree-search {
  flex: 1;
  min-width: 0;
}

.tree-search-bar {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 0 6px;
  /* 高度 32px + 上下各 4px = 40px，与普通模式（24px 图标 + 上下 8px）等高 */
  height: 32px;
  border: 1px solid var(--border-color);
  border-radius: 4px;
  color: var(--text-secondary);
  background: var(--bg-primary);
}

.tree-search-input {
  flex: 1;
  min-width: 0;
  border: none;
  outline: none;
  background: transparent;
  color: var(--text-primary);
  font-size: 12px;
}

.tree-search-input::placeholder {
  color: var(--text-secondary);
  opacity: 0.7;
}

.tree-search-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  width: 18px;
  height: 18px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  padding: 0;
  flex-shrink: 0;
  border-radius: 3px;
}

.tree-search-btn:hover {
  color: var(--text-primary);
  background: var(--hover-bg, rgba(64, 158, 255, 0.12));
}

.tree-search-results {
  position: absolute;
  left: 12px;
  right: 6px;
  top: calc(100% - 1px);
  z-index: 40;
  max-height: 320px;
  overflow-y: auto;
  background: var(--bg-sidebar);
  border: 1px solid var(--border-color);
  border-radius: 4px;
  box-shadow: 0 6px 18px rgba(0, 0, 0, 0.25);
}

.tree-search-item {
  display: flex;
  flex-direction: column;
  gap: 1px;
  padding: 8px 10px;
  cursor: pointer;
}

.tree-search-item + .tree-search-item {
  border-top: 1px solid var(--border-color);
}

.tree-search-item:hover {
  background: var(--hover-bg, rgba(64, 158, 255, 0.12));
}

.tree-search-name {
  font-size: 13px;
  font-weight: 600;
  color: var(--text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-search-path {
  font-size: 11px;
  color: var(--text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.tree-search-empty {
  padding: 10px;
  font-size: 12px;
  color: var(--text-secondary);
  text-align: center;
}

.icon-btn.active {
  color: var(--accent-color);
  background: var(--hover-bg, rgba(64, 158, 255, 0.12));
}

.tree-search-results::-webkit-scrollbar {
  width: 6px;
}

.tree-search-results::-webkit-scrollbar-thumb {
  background: rgba(144, 147, 153, 0.3);
  border-radius: 3px;
}

.tree-search-results::-webkit-scrollbar-track {
  background: transparent;
}
</style>