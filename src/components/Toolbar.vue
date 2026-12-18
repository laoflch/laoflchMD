<script setup lang="ts">
import { ref, onBeforeUnmount, onMounted } from 'vue'
import { useEditorStore, type ViewMode } from '../stores/editor'
import { type EditorFormatKind } from '../composables/useEditorDom'
import { useFindReplace } from '../composables/useFindReplace'
import { useSettingsStore } from '../stores/settings'
import { usePdfExport } from '../composables/usePdfExport'

const store = useEditorStore()
const findReplace = useFindReplace()
const settings = useSettingsStore()
const pdfExport = usePdfExport()

// 导出下拉：主按钮直接导到本地，箭头展开「本地 / S3」两种去处
const exportMenuOpen = ref(false)
const exportMenuRef = ref<HTMLElement | null>(null)
const exportDropdownRef = ref<HTMLElement | null>(null)
// 工具栏是 overflow 滚动容器，会裁掉绝对定位的下拉，所以用 Teleport + fixed 定位
const exportMenuPos = ref({ top: 0, left: 0 })

function toggleExportMenu() {
  if (exportMenuOpen.value) {
    exportMenuOpen.value = false
    return
  }
  const el = exportMenuRef.value
  if (!el) return
  const rect = el.getBoundingClientRect()
  const width = 268
  exportMenuPos.value = {
    top: rect.bottom + 6,
    left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 12))
  }
  exportMenuOpen.value = true
}

function runExport(mode: 'download' | 's3') {
  exportMenuOpen.value = false
  void pdfExport.exportPdf(mode)
}

function onDocClick(e: MouseEvent) {
  if (!exportMenuOpen.value) return
  const target = e.target as Node
  if (exportMenuRef.value?.contains(target) || exportDropdownRef.value?.contains(target)) return
  exportMenuOpen.value = false
}

onMounted(() => document.addEventListener('click', onDocClick))
onBeforeUnmount(() => document.removeEventListener('click', onDocClick))

defineProps<{
  showSidebar: boolean
  showSearch: boolean
}>()

defineEmits<{
  'toggle-sidebar': []
  'toggle-search': []
  'about': []
}>()

const viewModes: { value: ViewMode; label: string; icon: string }[] = [
  { value: 'edit', label: '编辑', icon: '✏️' },
  { value: 'live', label: '实时预览', icon: '👁' },
  { value: 'preview', label: '预览', icon: '📖' }
]

// 每个动作带一个 kind：编辑态写成 Markdown 标记，预览态直接改可编辑预览的 DOM
const formattingTools: { label: string; icon: string; kind: EditorFormatKind; style?: string }[] = [
  { label: '粗体', icon: 'B', kind: 'bold', style: 'font-weight: 700' },
  { label: '斜体', icon: 'I', kind: 'italic', style: 'font-style: italic' },
  { label: '删除线', icon: 'S', kind: 'strike', style: 'text-decoration: line-through' },
  { label: '分隔符', icon: '—', kind: 'hr' },
  { label: '标题', icon: 'H', kind: 'h2' },
  { label: '引用', icon: '❝', kind: 'quote' },
  { label: '无序列表', icon: '•', kind: 'ul' },
  { label: '有序列表', icon: '1.', kind: 'ol' },
  { label: '代码块', icon: '</>', kind: 'code' },
  { label: '表格', icon: '⊞', kind: 'table' },
  { label: '链接', icon: '🔗', kind: 'link' },
  { label: '图片', icon: '🖼', kind: 'image' },
  { label: '任务列表', icon: '☑', kind: 'task' }
]

async function handleNew() {
  store.newFile()
}

async function handleOpen() {
  await store.openFile()
}

async function handleSave() {
  await store.saveFile()
}

async function handleSaveAs() {
  await store.saveFileAs()
}

// 工具栏查找按钮：再点一次则关闭查找栏
function toggleFind() {
  if (findReplace.isOpen.value) {
    findReplace.close()
  } else {
    findReplace.openFind()
  }
}
</script>

<template>
  <div class="toolbar">
    <div class="toolbar-group">
      <button class="tool-btn sidebar-toggle" :class="{ active: showSidebar }" title="导航 (Ctrl+Shift+L)" @click="$emit('toggle-sidebar')">
        <span class="tool-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor">
            <path d="M2 2a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V3a1 1 0 0 0-1-1H2zm0 1h12v10H2V3zm2 2v6h2V5H4zm3 0v6h6V5H7z"/>
          </svg>
        </span>
      </button>
    </div>

    <div class="toolbar-divider"></div>

    <div class="toolbar-group">
      <button class="tool-btn" title="新建 (Ctrl+N)" @click="handleNew">
        <span class="tool-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#569cd6" stroke-width="1.5">
            <rect x="2" y="3" width="12" height="10" rx="1"/>
            <path d="M8 6v4M6 8h4"/>
          </svg>
        </span>
        <span class="tool-label">新建</span>
      </button>
      <button class="tool-btn" title="打开 (Ctrl+O)" @click="handleOpen">
        <span class="tool-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#569cd6" stroke-width="1.5">
            <path d="M1 4.5A1.5 1.5 0 0 1 2.5 3H6a1 1 0 0 1 .7.3l2 1.4a1 1 0 0 0 .7.3h5.1a.5.5 0 0 1 .5.5V12a2 2 0 0 1-2 2H3a2 2 0 0 1-2-2V4.5Z"/>
          </svg>
        </span>
        <span class="tool-label">打开</span>
      </button>
      <button class="tool-btn" title="保存 (Ctrl+S)" @click="handleSave">
        <span class="tool-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#569cd6" stroke-width="1.5">
            <path d="M14.5 4.25V12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4.5a1.5 1.5 0 0 1 1.5-1.5H8l1.5 1.5h3a2 2 0 0 1 2 2.25Z"/>
            <path d="M4 5h5v4H4z"/>
          </svg>
        </span>
        <span class="tool-label">保存</span>
      </button>
      <button class="tool-btn" title="另存为 (Ctrl+Shift+S)" @click="handleSaveAs">
        <span class="tool-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#569cd6" stroke-width="1.5">
            <path d="M14.5 4.25V12a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V4.5a1.5 1.5 0 0 1 1.5-1.5H8l1.5 1.5h3a2 2 0 0 1 2 2.25Z"/>
            <path d="M7 10V8h2v2h-2z"/>
            <path d="M3.5 8h.01"/>
          </svg>
        </span>
        <span class="tool-label">另存为</span>
      </button>

      <div ref="exportMenuRef" class="export-group">
        <button
          class="tool-btn export-main"
          :class="{ 'mcp-off': pdfExport.mcpUnavailable.value }"
          :disabled="pdfExport.busy.value || !pdfExport.enabled.value"
          :title="
            !pdfExport.enabled.value
              ? 'laoflchmd-mcp 已关闭，请在「设置 → 扩展」中启用'
              : pdfExport.busy.value
                ? '正在转换 PDF…'
                : pdfExport.mcpUnavailable.value
                  ? `laoflchmd-mcp 未运行（${pdfExport.mcpEndpoint.value}），导出 PDF 暂不可用`
                  : '导出 PDF（pandoc）'
          "
          @click="runExport('download')"
        >
          <span class="tool-icon">
            <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#569cd6" stroke-width="1.5">
              <path d="M4 1.5h5l3 3V13a1.5 1.5 0 0 1-1.5 1.5h-6A1.5 1.5 0 0 1 3 13V3a1.5 1.5 0 0 1 1.5-1.5Z"/>
              <path d="M9 1.5V5h3"/>
              <path d="M5.5 8.5h2.2a1.1 1.1 0 0 1 0 2.2H5.5V8.5Zm0 0v4.2"/>
              <path d="M10 8.5h1v4"/>
            </svg>
          </span>
          <span class="tool-label">导出 PDF</span>
        </button>
        <button
          class="tool-btn export-caret"
          :class="{ 'mcp-off': pdfExport.mcpUnavailable.value }"
          :disabled="pdfExport.busy.value || !pdfExport.enabled.value"
          :title="pdfExport.mcpUnavailable.value ? 'laoflchmd-mcp 未运行，导出 PDF 暂不可用' : '选择导出方式'"
          @click.stop="toggleExportMenu"
        >
          <span class="tool-icon">▾</span>
        </button>
        <Teleport to="body">
        <div
          v-if="exportMenuOpen"
          ref="exportDropdownRef"
          class="export-dropdown"
          :style="{ top: exportMenuPos.top + 'px', left: exportMenuPos.left + 'px' }"
        >
          <div v-if="pdfExport.mcpUnavailable.value" class="export-banner">
            <span class="export-banner-title">laoflchmd-mcp 未运行</span>
            <span class="export-banner-hint">导出 PDF 暂不可用：请先启动服务（{{ pdfExport.mcpEndpoint.value }}）</span>
          </div>
          <button class="export-item" @click="runExport('download')">
            <span class="export-item-title">导出 PDF 到本地…</span>
            <span class="export-item-hint">pandoc / xelatex 排版，中文用 Noto CJK</span>
          </button>
          <button
            class="export-item"
            :class="{ warn: !pdfExport.s3Ready.value }"
            @click="runExport('s3')"
          >
            <span class="export-item-title">导出 PDF 并保存到 S3</span>
            <span class="export-item-hint">
              {{
                pdfExport.s3Ready.value
                  ? `目标：${pdfExport.s3TargetLabel.value}`
                  : '需先登录 S3：左侧「S3」标签页连接成功后可用'
              }}
            </span>
          </button>
        </div>
        </Teleport>
      </div>
    </div>

    <div class="toolbar-divider"></div>

    <div class="toolbar-group formatting-group">
      <button
        v-for="tool in formattingTools"
        :key="tool.label"
        class="tool-btn formatting-btn"
        :title="tool.label"
        @mousedown.prevent
        @click="store.applyFormat(tool.kind)"
      >
        <span class="tool-icon" :style="tool.style">{{ tool.icon }}</span>
      </button>
    </div>

    <div class="toolbar-divider"></div>

    <div class="toolbar-group view-mode-group">
      <button
        v-for="mode in viewModes"
        :key="mode.value"
        class="tool-btn view-mode-btn"
        :class="{ active: store.viewMode === mode.value }"
        :title="mode.label"
        @click="store.setViewMode(mode.value)"
      >
        <span class="tool-icon">{{ mode.icon }}</span>
        <span class="tool-label">{{ mode.label }}</span>
      </button>
    </div>

    <div class="toolbar-spacer"></div>

    <div class="toolbar-group">
      <button class="tool-btn" :class="{ active: findReplace.isOpen.value }" title="查找 (Ctrl+F)" @click="toggleFind">
        <span class="tool-icon">
          <svg class="find-icon" width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#569cd6" stroke-width="1.5">
            <circle cx="7" cy="7" r="4.5"/>
            <path d="M10.5 10.5 14 14"/>
          </svg>
        </span>
      </button>
      <button class="tool-btn" title="切换主题 (Ctrl+Shift+T)" @click="store.toggleTheme()">
        <span class="tool-icon">{{ store.isDarkTheme ? '☀️' : '🌙' }}</span>
        <span class="tool-label">{{ store.isDarkTheme ? '亮色' : '暗色' }}</span>
      </button>
      <button class="tool-btn" title="关于 (Ctrl+Shift+A)" @click="$emit('about')">
        <span class="tool-icon">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#569cd6" stroke-width="1.5">
            <circle cx="8" cy="8" r="6.5"/>
            <path d="M8 7.5V11M8 5.2v.01"/>
          </svg>
        </span>
        <span class="tool-label">关于</span>
      </button>
      <button
        v-if="settings.indexEnabled"
        class="tool-btn search-toggle"
        :class="{ active: showSearch }"
        :title="showSearch ? '关闭索引面板' : '打开索引面板'"
        @click="$emit('toggle-search')"
      >
        <span class="tool-icon search-arrow">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="#569cd6" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">
            <path d="M6 3.5 11.5 8 6 12.5"/>
          </svg>
        </span>
        <span class="tool-label">索引</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.toolbar {
  display: flex;
  align-items: center;
  height: 42px;
  padding: 0 8px;
  background: var(--bg-toolbar);
  border-bottom: 1px solid var(--border-color);
  gap: 2px;
  flex-shrink: 0;
  overflow-x: auto;
  -webkit-app-region: no-drag;
}

.toolbar::-webkit-scrollbar {
  height: 2px;
}

.toolbar-group {
  display: flex;
  align-items: center;
  gap: 1px;
  flex-shrink: 0;
}

.toolbar-divider {
  width: 1px;
  height: 24px;
  background: var(--border-color);
  margin: 0 4px;
  flex-shrink: 0;
}

.toolbar-spacer {
  flex: 1;
}

.tool-btn {
  display: flex;
  align-items: center;
  gap: 4px;
  padding: 4px 8px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  cursor: pointer;
  border-radius: 4px;
  font-size: 12px;
  white-space: nowrap;
  transition: all 0.15s ease;
  height: 30px;
}

.tool-btn:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

.tool-btn:active {
  transform: scale(0.95);
}

.tool-btn.active {
  background: var(--accent-color);
  color: #ffffff;
}

/* 查找按钮：打开时高亮 active（accent 背景），图标颜色随之反转为背景色（白色） */
.tool-btn.active .find-icon {
  stroke: #ffffff;
}

.formatting-btn {
  padding: 4px 6px;
  min-width: 28px;
  justify-content: center;
}

.tool-icon {
  font-size: 14px;
  line-height: 1;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.tool-label {
  font-size: 12px;
  line-height: 1;
}

.formatting-btn .tool-icon {
  font-size: 13px;
}

/* 展开索引右侧边栏的箭头按钮：active 时箭头反向 */
.search-toggle.active .search-arrow {
  transform: rotate(180deg);
}

/* 索引箭头图标：打开时与查找按钮一致，颜色反转为底色（白色） */
.search-toggle.active .search-arrow svg {
  stroke: #ffffff;
}

.search-arrow {
  display: inline-flex;
  transition: transform 0.2s ease;
}

/* 导出 PDF：主按钮 + 下拉箭头，展开后选「本地 / S3」 */
.export-group {
  position: relative;
  display: flex;
  align-items: center;
}

.export-caret {
  padding: 4px 2px;
  min-width: 16px;
  justify-content: center;
  color: var(--text-secondary);
}

.export-caret .tool-icon {
  font-size: 10px;
  line-height: 1;
}

.tool-btn:disabled {
  opacity: 0.5;
  cursor: default;
  transform: none;
}

.export-dropdown {
  position: fixed;
  z-index: 3000;
  width: 268px;
  padding: 6px;
  border: 1px solid var(--border-color);
  border-radius: 8px;
  background: var(--bg-secondary);
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.35);
}

.export-item {
  display: flex;
  flex-direction: column;
  gap: 2px;
  width: 100%;
  padding: 7px 9px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--text-primary);
  text-align: left;
  cursor: pointer;
}

.export-item:hover {
  background: var(--bg-tertiary);
}

.export-item-title {
  font-size: 12px;
}

.export-item.warn .export-item-title {
  color: var(--text-secondary);
}

.export-item.warn .export-item-hint {
  color: #d29922;
}

.export-item-hint {
  font-size: 11px;
  color: var(--text-secondary);
  word-break: break-all;
}

/* laoflchmd-mcp 未运行：按钮置灰（仍可点，点了会先探活并给出提示） */
.tool-btn.mcp-off {
  opacity: 0.45;
  color: var(--text-secondary);
}

.tool-btn.mcp-off .tool-icon svg {
  stroke: var(--text-secondary);
}

.export-banner {
  display: flex;
  flex-direction: column;
  gap: 2px;
  margin: 0 0 4px;
  padding: 7px 9px;
  border-radius: 6px;
  background: rgba(210, 153, 34, 0.12);
  border: 1px solid rgba(210, 153, 34, 0.35);
}

.export-banner-title {
  font-size: 12px;
  color: #d29922;
}

.export-banner-hint {
  font-size: 11px;
  color: var(--text-secondary);
  word-break: break-all;
}
</style>