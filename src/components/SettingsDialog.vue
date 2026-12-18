<script setup lang="ts">
import { ref, watch, nextTick } from 'vue'
import { useSettingsStore, type IndexProtocol } from '../stores/settings'
import { useMcpStatusStore } from '../stores/mcpStatus'

const props = defineProps<{
  open: boolean
}>()

const emit = defineEmits<{
  close: []
}>()

const settings = useSettingsStore()
const mcpStatus = useMcpStatusStore()

// 本地草稿，取消时丢弃，保存时才写入 store
const draftUseCodeMirror = ref(true)
const draftProtocol = ref<IndexProtocol>('rest')
const draftGrpcHost = ref('')
const draftGrpcPort = ref('')
const draftRestHost = ref('')
const draftRestPort = ref('')
const draftIndexName = ref('')
const draftIndexEnabled = ref(true)
const draftFulltextEnabled = ref(true)
const draftVectorTextEnabled = ref(true)
const draftVectorIndexName = ref('')
const draftVectorModelName = ref('')
const draftVectorChunkSize = ref(800)
const draftVectorChunkOverlap = ref(100)
const draftSearchTopK = ref(30)
const draftSearchMaxDistance = ref(0.4)
const draftRaftEnabled = ref(true)
const draftRaftHost = ref('')
const draftRaftProtocol = ref<IndexProtocol>('grpc')
const draftRaftGrpcPort = ref('')
const draftRaftRestPort = ref('')
const draftRaftGroup = ref('')
const draftMcpEnabled = ref(true)
const draftMcpEndpoint = ref('')
const draftMcpS3Bucket = ref('')
const draftMcpS3Prefix = ref('')
// 扩展「测试连接」状态
const mcpTest = ref<{ state: 'idle' | 'testing' | 'ok' | 'err'; text: string }>({
  state: 'idle',
  text: ''
})
const errorMsg = ref('')

// 设置项按用途分组，不同组用 tab 分开显示
type SettingsTabKey = 'editor' | 'index' | 'raft' | 'extension'
const TABS: { key: SettingsTabKey; label: string }[] = [
  { key: 'editor', label: '编辑器' },
  { key: 'index', label: '索引服务' },
  { key: 'raft', label: 'Raft' },
  { key: 'extension', label: '扩展' }
]
const activeTab = ref<SettingsTabKey>('editor')
const bodyEl = ref<HTMLElement | null>(null)

// 切组时回到顶部，避免沿用上一组的滚动位置
function switchTab(tab: SettingsTabKey) {
  activeTab.value = tab
  // 切组后滚动条回到顶部（等 DOM 切换完成，避免滚动锚定把位置又拉回去）
  void nextTick(() => {
    if (bodyEl.value) bodyEl.value.scrollTop = 0
  })
}

// 校验不通过时把用户带到出错项所在的 tab
function fail(tab: SettingsTabKey, message: string) {
  switchTab(tab)
  errorMsg.value = message
}

// 打开时载入当前设置
watch(
  () => props.open,
  (open) => {
    if (open) {
      draftUseCodeMirror.value = settings.useCodeMirror
      draftProtocol.value = settings.indexProtocol
      draftGrpcHost.value = settings.grpcHost
      draftGrpcPort.value = settings.grpcPort
      draftRestHost.value = settings.restHost
      draftRestPort.value = settings.restPort
      draftIndexName.value = settings.indexName
      draftIndexEnabled.value = settings.indexEnabled
      draftFulltextEnabled.value = settings.fulltextEnabled
      draftVectorTextEnabled.value = settings.vectorTextEnabled
      draftVectorIndexName.value = settings.vectorIndexName
      draftVectorModelName.value = settings.vectorModelName
      draftVectorChunkSize.value = settings.vectorChunkSize
      draftVectorChunkOverlap.value = settings.vectorChunkOverlap
      draftSearchTopK.value = settings.vectorSearchTopK
      draftSearchMaxDistance.value = settings.vectorSearchMaxDistance
      draftRaftEnabled.value = settings.raftEnabled
      draftRaftHost.value = settings.raftHost
      draftRaftProtocol.value = settings.raftProtocol
      draftRaftGrpcPort.value = settings.raftGrpcPort
      draftRaftRestPort.value = settings.raftRestPort
      draftRaftGroup.value = settings.raftGroup
      draftMcpEnabled.value = settings.mcpEnabled
      draftMcpEndpoint.value = settings.mcpEndpoint
      draftMcpS3Bucket.value = settings.mcpS3Bucket
      draftMcpS3Prefix.value = settings.mcpS3Prefix
      mcpTest.value = { state: 'idle', text: '' }
      errorMsg.value = ''
    }
  }
)

function isPortValid(port: string): boolean {
  const n = Number(port)
  return Number.isInteger(n) && n >= 1 && n <= 65535
}

function save() {
  if (!draftGrpcHost.value.trim()) {
    fail('index', 'gRPC 服务地址不能为空')
    return
  }
  if (!draftRestHost.value.trim()) {
    fail('index', 'REST 服务地址不能为空')
    return
  }
  if (!isPortValid(draftGrpcPort.value.trim())) {
    fail('index', 'gRPC 端口无效（1-65535）')
    return
  }
  if (!isPortValid(draftRestPort.value.trim())) {
    fail('index', 'REST 端口无效（1-65535）')
    return
  }
  if (!draftIndexName.value.trim()) {
    fail('index', '索引名不能为空')
    return
  }
  if (draftVectorTextEnabled.value && !draftVectorIndexName.value.trim()) {
    fail('index', '向量索引名不能为空')
    return
  }
  if (draftVectorTextEnabled.value && !draftVectorModelName.value.trim()) {
    fail('index', '向量模型名不能为空')
    return
  }
  if (!Number.isInteger(draftVectorChunkSize.value) || draftVectorChunkSize.value < 100 || draftVectorChunkSize.value > 10000) {
    fail('index', '分块长度需为 100-10000 的整数')
    return
  }
  if (
    !Number.isInteger(draftVectorChunkOverlap.value) ||
    draftVectorChunkOverlap.value < 0 ||
    draftVectorChunkOverlap.value >= draftVectorChunkSize.value
  ) {
    fail('index', '重叠长度需为 0 到分块长度之间的整数')
    return
  }
  if (!Number.isInteger(draftSearchTopK.value) || draftSearchTopK.value < 1 || draftSearchTopK.value > 1000) {
    fail('index', '向量检索 TopK 需为 1-1000 的整数')
    return
  }
  if (!Number.isFinite(draftSearchMaxDistance.value) || draftSearchMaxDistance.value < 0) {
    fail('index', '向量检索距离上限需为不小于 0 的数值（0 表示不筛选）')
    return
  }
  if (draftIndexEnabled.value && draftRaftEnabled.value) {
    if (!draftRaftHost.value.trim()) {
      fail('raft', 'Raft 服务地址不能为空')
      return
    }
    const raftPort = draftRaftProtocol.value === 'grpc' ? draftRaftGrpcPort : draftRaftRestPort
    if (!isPortValid(raftPort.value.trim())) {
      fail('raft', `Raft ${draftRaftProtocol.value === 'grpc' ? 'gRPC' : 'REST'} 端口无效（1-65535）`)
      return
    }
    if (!draftRaftGroup.value.trim()) {
      fail('raft', 'Raft 组名不能为空')
      return
    }
  }
  if (draftMcpEnabled.value && !draftMcpEndpoint.value.trim()) {
    fail('extension', 'laoflchmd-mcp 服务地址不能为空')
    return
  }
  if (draftMcpEndpoint.value.trim() && /\s/.test(draftMcpEndpoint.value.trim())) {
    fail('extension', 'laoflchmd-mcp 服务地址不能包含空格')
    return
  }

  settings.useCodeMirror = draftUseCodeMirror.value
  settings.indexProtocol = draftProtocol.value
  settings.grpcHost = draftGrpcHost.value.trim()
  settings.grpcPort = draftGrpcPort.value.trim()
  settings.restHost = draftRestHost.value.trim()
  settings.restPort = draftRestPort.value.trim()
  settings.indexName = draftIndexName.value.trim()
  settings.indexEnabled = draftIndexEnabled.value
  settings.fulltextEnabled = draftFulltextEnabled.value
  settings.vectorTextEnabled = draftVectorTextEnabled.value
  settings.vectorIndexName = draftVectorIndexName.value.trim()
  settings.vectorModelName = draftVectorModelName.value.trim()
  settings.vectorChunkSize = draftVectorChunkSize.value
  settings.vectorChunkOverlap = draftVectorChunkOverlap.value
  settings.vectorSearchTopK = draftSearchTopK.value
  settings.vectorSearchMaxDistance = draftSearchMaxDistance.value
  settings.raftEnabled = draftRaftEnabled.value
  settings.raftHost = draftRaftHost.value.trim()
  settings.raftProtocol = draftRaftProtocol.value
  settings.raftGrpcPort = draftRaftGrpcPort.value.trim()
  settings.raftRestPort = draftRaftRestPort.value.trim()
  settings.raftGroup = draftRaftGroup.value.trim()
  settings.mcpEnabled = draftMcpEnabled.value
  settings.mcpEndpoint = draftMcpEndpoint.value.trim()
  settings.mcpS3Bucket = draftMcpS3Bucket.value.trim()
  settings.mcpS3Prefix = draftMcpS3Prefix.value.trim()
  emit('close')
}

// 用草稿里的地址探活（不落库，仅验证地址填得对不对）
async function testMcpConnection() {
  mcpTest.value = { state: 'testing', text: '正在连接…' }
  try {
    const r = await window.api.exportPdfMcpHealth(draftMcpEndpoint.value.trim())
    if (r.ok) {
      mcpTest.value = { state: 'ok', text: `连接正常：${r.endpoint || draftMcpEndpoint.value}` }
    } else {
      const detail = typeof r.detail === 'string' ? r.detail : JSON.stringify(r.detail)
      mcpTest.value = { state: 'err', text: `连接失败：${detail}` }
    }
  } catch (e: any) {
    mcpTest.value = { state: 'err', text: `连接失败：${e?.message || e}` }
  }
  // 顺手刷新全局状态：测试通了工具栏按钮立刻恢复可用
  void mcpStatus.refresh()
}

function cancel() {
  emit('close')
}
</script>

<template>
  <div v-if="open" class="settings-mask" @click.self="cancel">
    <div class="settings-dialog">
      <div class="settings-header">
        <div class="settings-title">全局设置</div>
        <button class="settings-close" title="关闭" @click="cancel">✕</button>
      </div>

      <div class="settings-tabs">
        <button
          v-for="tab in TABS"
          :key="tab.key"
          class="settings-tab"
          :class="{ active: activeTab === tab.key }"
          @click="switchTab(tab.key)"
        >
          {{ tab.label }}
        </button>
      </div>

      <div ref="bodyEl" class="settings-body">
        <!-- 编辑器 -->
        <div v-show="activeTab === 'editor'" class="settings-pane">
          <div class="settings-section-title">编辑器</div>

          <div class="settings-field">
            <div class="field-row">
              <div class="field-label">使用 CodeMirror 编辑器</div>
              <label class="switch" :class="{ on: draftUseCodeMirror }">
                <input v-model="draftUseCodeMirror" type="checkbox" />
                <span class="switch-slider"></span>
              </label>
            </div>
            <p class="field-hint">开启后编辑区使用 CodeMirror（带语法高亮）；关闭则回退到原来的纯文本编辑框</p>
          </div>
        </div>

        <!-- 索引服务：功能开关 + 全文检索 + 向量索引，内部用分割线区分 -->
        <div v-show="activeTab === 'index'" class="settings-pane">
          <div class="settings-section-title">索引配置</div>

          <div class="settings-field">
            <div class="field-row">
              <div class="field-label">启动索引服务</div>
              <div class="section-switch">
                <span class="section-switch-state" :class="{ on: draftIndexEnabled }">
                  {{ draftIndexEnabled ? '已开启' : '已关闭' }}
                </span>
                <label class="switch" :class="{ on: draftIndexEnabled }">
                  <input v-model="draftIndexEnabled" type="checkbox" />
                  <span class="switch-slider"></span>
                </label>
              </div>
            </div>
            <p class="field-hint">索引服务总开关，关闭后所有索引功能不可用</p>
          </div>

          <div class="settings-divider"></div>

          <div class="settings-section-head" :class="{ dimmed: !draftIndexEnabled }">
            <div class="settings-section-title">全文检索服务（laoflchdb-rust）</div>
            <div class="section-switch">
              <span class="section-switch-state" :class="{ on: draftIndexEnabled && draftFulltextEnabled }">
                {{ draftIndexEnabled && draftFulltextEnabled ? '已开启' : '已关闭' }}
              </span>
              <label class="switch" :class="{ on: draftFulltextEnabled }">
                <input v-model="draftFulltextEnabled" type="checkbox" :disabled="!draftIndexEnabled" />
                <span class="switch-slider"></span>
              </label>
            </div>
          </div>
          <p class="field-hint">关闭后全文索引（检索 / 生成索引 / 全文标签）功能关闭，为后续其它类型索引扩展预留</p>

          <div class="settings-field" :class="{ dimmed: draftProtocol !== 'grpc' || !draftIndexEnabled || !draftFulltextEnabled }">
            <div class="field-label">连接协议</div>
            <div class="radio-group">
              <label class="radio-option" :class="{ active: draftProtocol === 'grpc' }">
                <input v-model="draftProtocol" type="radio" value="grpc" />
                <span>gRPC</span>
              </label>
              <label class="radio-option" :class="{ active: draftProtocol === 'rest' }">
                <input v-model="draftProtocol" type="radio" value="rest" />
                <span>REST</span>
              </label>
            </div>
            <p class="field-hint">选择索引服务使用的访问协议，当前选择：
              <span class="hint-current">{{ draftProtocol === 'grpc' ? 'gRPC' : 'REST' }}</span>
            </p>
          </div>

          <div class="settings-field" :class="{ dimmed: draftProtocol !== 'grpc' || !draftIndexEnabled || !draftFulltextEnabled }">
            <div class="field-label">gRPC 服务地址</div>
            <div class="input-row">
              <input
                v-model="draftGrpcHost"
                class="settings-input host"
                placeholder="127.0.0.1"
              />
              <span class="port-colon">:</span>
              <input
                v-model="draftGrpcPort"
                class="settings-input port"
                placeholder="29777"
                inputmode="numeric"
              />
            </div>
          </div>

          <div class="settings-field" :class="{ dimmed: draftProtocol !== 'rest' || !draftIndexEnabled || !draftFulltextEnabled }">
            <div class="field-label">REST 服务地址</div>
            <div class="input-row">
              <input
                v-model="draftRestHost"
                class="settings-input host"
                placeholder="127.0.0.1"
              />
              <span class="port-colon">:</span>
              <input
                v-model="draftRestPort"
                class="settings-input port"
                placeholder="38080"
                inputmode="numeric"
              />
            </div>
          </div>

          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftFulltextEnabled }">
            <div class="field-label">索引名</div>
            <input
              v-model="draftIndexName"
              class="settings-input index-name"
              placeholder="md_docs"
            />
          </div>
          <p class="field-hint">全文检索使用的索引表名，默认 md_docs；字段结构升级时会自动清空重建，并重置全文索引状态</p>

          <div class="settings-divider"></div>

          <div class="settings-section-head" :class="{ dimmed: !draftIndexEnabled }">
            <div class="settings-section-title">向量文本索引服务（laoflchdb-rust, gRPC）</div>
            <div class="section-switch">
              <span class="section-switch-state" :class="{ on: draftIndexEnabled && draftVectorTextEnabled }">
                {{ draftIndexEnabled && draftVectorTextEnabled ? '已开启' : '已关闭' }}
              </span>
              <label class="switch" :class="{ on: draftVectorTextEnabled }">
                <input v-model="draftVectorTextEnabled" type="checkbox" :disabled="!draftIndexEnabled" />
                <span class="switch-slider"></span>
              </label>
            </div>
          </div>
          <p class="field-hint">关闭后向量文本索引（语义检索 / 生成向量索引 / 向量标签）功能关闭</p>

          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftVectorTextEnabled }">
            <div class="field-label">向量索引名</div>
            <input
              v-model="draftVectorIndexName"
              class="settings-input index-name"
              placeholder="text_md"
            />
          </div>
          <p class="field-hint">向量索引名，需在服务端 laoflchdb.yaml 的 embedding_index.indices 中预定义</p>

          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftVectorTextEnabled }">
            <div class="field-label">向量模型名</div>
            <input
              v-model="draftVectorModelName"
              class="settings-input index-name"
              placeholder="bge-m3"
            />
          </div>
          <p class="field-hint">生成文本向量的模型名，默认 bge-m3</p>

          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftVectorTextEnabled }">
            <div class="field-label">分块长度</div>
            <input
              v-model.number="draftVectorChunkSize"
              class="settings-input num-input"
              type="number"
              min="100"
              max="10000"
            />
          </div>
          <p class="field-hint">文档按此字符数分块，每块一条向量，默认 800</p>

          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftVectorTextEnabled }">
            <div class="field-label">重叠长度</div>
            <input
              v-model.number="draftVectorChunkOverlap"
              class="settings-input num-input"
              type="number"
              min="0"
            />
          </div>
          <p class="field-hint">相邻分块之间的重叠字符数，保留跨块语义，默认 100</p>

          <div class="settings-section-title">向量检索</div>

          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftVectorTextEnabled }">
            <div class="field-label">TopK</div>
            <input
              v-model.number="draftSearchTopK"
              class="settings-input num-input"
              type="number"
              min="1"
              max="1000"
            />
          </div>
          <p class="field-hint">每次向量检索返回的结果条数上限，默认 30</p>

          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftVectorTextEnabled }">
            <div class="field-label">距离上限</div>
            <input
              v-model.number="draftSearchMaxDistance"
              class="settings-input num-input"
              type="number"
              min="0"
              step="0.01"
            />
          </div>
          <p class="field-hint">只保留距离小于该值的结果（距离越小越相关），0 表示不筛选</p>
        </div>

        <!-- Raft 索引状态 -->
        <div v-show="activeTab === 'raft'" class="settings-pane">
          <div class="settings-section-head" :class="{ dimmed: !draftIndexEnabled }">
            <div class="settings-section-title">Raft 索引状态（laoflchdb-rust）</div>
            <div class="section-switch">
              <span class="section-switch-state" :class="{ on: draftIndexEnabled && draftRaftEnabled }">
                {{ draftIndexEnabled && draftRaftEnabled ? '已开启' : '已关闭' }}
              </span>
              <label class="switch" :class="{ on: draftRaftEnabled }">
                <input v-model="draftRaftEnabled" type="checkbox" :disabled="!draftIndexEnabled" />
                <span class="switch-slider"></span>
              </label>
            </div>
          </div>
          <p class="field-hint">索引状态（是否已生成全文 / 向量索引）保存在 Raft；关闭后不再读写 Raft，文件树与对象列表不再显示全文、向量标签</p>

          <div class="settings-field" :class="{ dimmed: !draftIndexEnabled || !draftRaftEnabled }">
            <div class="field-label">连接协议</div>
            <div class="radio-group">
              <label class="radio-option" :class="{ active: draftRaftProtocol === 'grpc' }">
                <input v-model="draftRaftProtocol" type="radio" value="grpc" />
                <span>gRPC</span>
              </label>
              <label class="radio-option" :class="{ active: draftRaftProtocol === 'rest' }">
                <input v-model="draftRaftProtocol" type="radio" value="rest" />
                <span>REST</span>
              </label>
            </div>
          </div>

          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftRaftEnabled }">
            <div class="field-label">服务地址</div>
            <input v-model="draftRaftHost" class="settings-input" type="text" placeholder="127.0.0.1" />
          </div>
          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftRaftEnabled }">
            <div class="field-label">gRPC 端口</div>
            <input
              v-model="draftRaftGrpcPort"
              class="settings-input num-input"
              type="text"
              placeholder="29999"
              :disabled="draftRaftProtocol !== 'grpc'"
            />
          </div>
          <div
            class="settings-field inline-field"
            :class="{ dimmed: !draftIndexEnabled || !draftRaftEnabled || draftRaftProtocol !== 'rest' }"
          >
            <div class="field-label">REST 端口</div>
            <input
              v-model="draftRaftRestPort"
              class="settings-input num-input"
              type="text"
              placeholder="18080"
              :disabled="draftRaftProtocol !== 'rest'"
            />
          </div>
          <div class="settings-field inline-field" :class="{ dimmed: !draftIndexEnabled || !draftRaftEnabled }">
            <div class="field-label">组名</div>
            <input v-model="draftRaftGroup" class="settings-input" type="text" placeholder="group-laoflchMD-etc" />
          </div>
          <p class="field-hint">
            文件是否已生成全文索引 / 向量索引统一保存在 Raft：key 为 INDEX + 空字符 + 文件 blake3，value 含 has_fulltext、has_vector、doc_id、row_id 与 chunk_ids
          </p>
        </div>


        <!-- 扩展：laoflchmd-mcp -->
        <div v-show="activeTab === 'extension'" class="settings-pane ext-pane">
          <div class="settings-section-head">
            <div class="settings-section-title">laoflchmd-mcp（pandoc 文档转换）</div>
            <div class="section-switch">
              <span
                class="section-switch-state"
                :class="{
                  on: draftMcpEnabled && mcpStatus.online,
                  off: draftMcpEnabled && !mcpStatus.online
                }"
              >
                {{
                  draftMcpEnabled
                    ? mcpStatus.online
                      ? '已开启 · 服务在线'
                      : '已开启 · 服务未运行'
                    : '已关闭'
                }}
              </span>
              <label class="switch" :class="{ on: draftMcpEnabled }">
                <input v-model="draftMcpEnabled" type="checkbox" />
                <span class="switch-slider"></span>
              </label>
            </div>
          </div>
          <p class="field-hint">
            启用后工具栏「导出 PDF」与文件菜单的 pandoc 导出可用；关闭只是本端停用，不影响服务本身
          </p>

          <div class="settings-field inline-field" :class="{ dimmed: !draftMcpEnabled }">
            <div class="field-label">服务地址</div>
            <input
              v-model="draftMcpEndpoint"
              class="settings-input mcp-endpoint"
              type="text"
              placeholder="http://127.0.0.1:8124/mcp"
              :disabled="!draftMcpEnabled"
            />
          </div>
          <p class="field-hint">
            MCP 端点（streamable HTTP），只填 http://host:port 时保存后会自动按 /mcp 访问；默认用本机 laoflchmd-mcp 的 8124 端口
          </p>

          <div class="settings-field inline-field">
            <div class="field-label">连通性</div>
            <div class="mcp-test-row">
              <button
                class="settings-btn compact"
                :disabled="mcpTest.state === 'testing' || !draftMcpEndpoint.trim()"
                @click="testMcpConnection"
              >
                {{ mcpTest.state === 'testing' ? '测试中…' : '测试连接' }}
              </button>
              <span v-if="mcpTest.state !== 'idle'" class="mcp-test-result" :class="mcpTest.state">
                {{ mcpTest.text }}
              </span>
            </div>
          </div>

          <div class="settings-divider"></div>

          <div class="settings-section-title">导出 PDF 到 S3 的默认落点</div>
          <p class="field-hint">
            留空表示跟随左侧 S3 面板：用当前选中的桶与当前目录；文档本身是从 S3 打开的则一律写回同一桶同一目录
          </p>

          <div class="settings-field inline-field">
            <div class="field-label">桶</div>
            <input
              v-model="draftMcpS3Bucket"
              class="settings-input mcp-endpoint"
              type="text"
              placeholder="例如 tmp（留空跟随 S3 面板）"
            />
          </div>

          <div class="settings-field inline-field">
            <div class="field-label">目录前缀</div>
            <input
              v-model="draftMcpS3Prefix"
              class="settings-input mcp-endpoint"
              type="text"
              placeholder="例如 pdf/（留空跟随当前目录）"
            />
          </div>

          <div class="settings-divider"></div>
          <p class="field-hint">
            该地址同时用于导出 PDF / docx / html 等 pandoc 转换；转换在服务端完成，需先启动 laoflchmd-mcp 容器
          </p>
        </div>

        <p v-if="errorMsg" class="settings-error">{{ errorMsg }}</p>
      </div>

      <div class="settings-actions">
        <button class="settings-btn" @click="cancel">取消</button>
        <button class="settings-btn primary" @click="save">保存</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.settings-mask {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.4);
  display: flex;
  align-items: center;
  justify-content: center;
  z-index: 300;
}

.settings-dialog {
  width: 560px;
  max-height: 80vh;
  display: flex;
  flex-direction: column;
  background: var(--bg-primary);
  border: 1px solid var(--border-color);
  border-radius: 10px;
  box-shadow: var(--shadow-sm);
  overflow: hidden;
}

.settings-header {
  flex: none;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 14px 20px;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border-color);
}

.settings-title {
  font-size: 15px;
  font-weight: 600;
  color: var(--text-primary);
}

.settings-close {
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 14px;
  cursor: pointer;
  padding: 4px 6px;
  border-radius: 4px;
}

.settings-close:hover {
  background: var(--bg-tertiary);
  color: var(--text-primary);
}

/* 分组 tab：不同组设置分开显示，避免长列表滚动 */
.settings-tabs {
  flex: none;
  display: flex;
  gap: 2px;
  padding: 8px 14px 0;
  background: var(--bg-secondary);
  border-bottom: 1px solid var(--border-color);
  overflow-x: auto;
}

.settings-tab {
  position: relative;
  flex: none;
  padding: 7px 12px 9px;
  border: none;
  background: transparent;
  color: var(--text-secondary);
  font-size: 13px;
  cursor: pointer;
  border-radius: 6px 6px 0 0;
  white-space: nowrap;
  transition: color 0.15s, background 0.15s;
}

.settings-tab:hover {
  color: var(--text-primary);
  background: var(--bg-tertiary);
}

.settings-tab.active {
  color: var(--accent-color);
  font-weight: 600;
}

.settings-tab.active::after {
  content: '';
  position: absolute;
  left: 8px;
  right: 8px;
  bottom: -1px;
  height: 2px;
  border-radius: 2px 2px 0 0;
  background: var(--accent-color);
}

.settings-pane {
  animation: settings-pane-in 0.12s ease-out;
}

.settings-pane > .settings-section-title:not(:first-child) {
  margin-top: 22px;
}

/* 同一分组内的小节之间用分割线区分 */
.settings-divider {
  height: 1px;
  background: var(--border-color);
  margin: 20px 0 18px;
}

.settings-divider + .settings-section-title {
  margin-top: 0;
}

/* 分组标题行：标题在左，右侧是「已开启 / 已关闭」状态文字 + 开关 */
.settings-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  margin-bottom: 8px;
}

.settings-pane > .settings-section-head:not(:first-child) {
  margin-top: 22px;
}

.settings-divider + .settings-section-head {
  margin-top: 0;
}

.settings-section-head .settings-section-title {
  margin-bottom: 0;
}

.section-switch {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: none;
}

.section-switch-state {
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
}

.section-switch-state.on {
  color: #67c23a;
  font-weight: 600;
}

/* 扩展已开启但服务没起来：用警示色区分「关了」和「开着但连不上」 */
.section-switch-state.off {
  color: #d29922;
  font-weight: 500;
}

/* 直接挂在面板下的说明文字（不是字段内说明）与下一项拉开距离 */
.settings-pane > .field-hint {
  margin: 6px 0 16px;
}

@keyframes settings-pane-in {
  from {
    opacity: 0;
    transform: translateY(2px);
  }
  to {
    opacity: 1;
    transform: none;
  }
}

.settings-body {
  flex: 1;
  min-height: 320px;
  overflow-y: auto;
  overflow-anchor: none;
  padding: 16px 20px;
}

.settings-section-title {
  font-size: 12px;
  font-weight: 600;
  text-transform: uppercase;
  letter-spacing: 0.5px;
  color: var(--text-muted);
  margin-bottom: 14px;
}

.settings-field {
  margin-bottom: 16px;
}

.field-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-bottom: 6px;
}

.field-row .field-label {
  margin-bottom: 0;
}

/* 开关（el-switch 风格，激活绿色） */
.switch {
  position: relative;
  display: inline-block;
  width: 40px;
  height: 20px;
  flex-shrink: 0;
}

.switch input {
  opacity: 0;
  width: 0;
  height: 0;
}

.switch-slider {
  position: absolute;
  inset: 0;
  background: #dcdfe6;
  border-radius: 10px;
  transition: background 0.2s;
  cursor: pointer;
}

.switch-slider::before {
  content: '';
  position: absolute;
  width: 16px;
  height: 16px;
  left: 2px;
  top: 2px;
  background: #fff;
  border-radius: 50%;
  transition: transform 0.2s;
  box-shadow: 0 1px 2px rgba(0, 0, 0, 0.2);
}

.switch.on .switch-slider {
  background: #67c23a;
}

.switch.on .switch-slider::before {
  transform: translateX(20px);
}

.switch input:disabled + .switch-slider {
  opacity: 0.5;
  cursor: not-allowed;
}

.settings-field.dimmed,
.settings-section-head.dimmed {
  opacity: 0.5;
}

.field-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--text-primary);
  margin-bottom: 6px;
}

/* 标签与输入框同行、向两边对齐 */
.inline-field {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.inline-field .field-label {
  margin-bottom: 0;
  flex: none;
}

.inline-field .settings-input.index-name {
  width: 180px;
}

.inline-field .settings-input.num-input {
  width: 120px;
  text-align: right;
}

.field-hint {
  font-size: 12px;
  color: var(--text-muted);
  margin-top: 6px;
}

.hint-current {
  color: var(--accent-color);
  font-weight: 600;
}

.radio-group {
  display: flex;
  gap: 16px;
}

.radio-option {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--text-secondary);
  cursor: pointer;
}

.radio-option input {
  accent-color: var(--accent-color);
}

.radio-option.active {
  color: var(--text-primary);
  font-weight: 500;
}

.input-row {
  display: flex;
  align-items: center;
  gap: 6px;
}

.settings-input {
  padding: 6px 10px;
  border: 1px solid var(--border-color);
  border-radius: 5px;
  background: var(--bg-primary);
  color: var(--text-primary);
  font-size: 13px;
  outline: none;
}

.settings-input:focus {
  border-color: var(--accent-color);
}

.settings-input.host {
  flex: 1;
}

.settings-input.port {
  width: 90px;
}

.port-colon {
  color: var(--text-muted);
}

.settings-error {
  font-size: 12px;
  color: #e74c3c;
  margin-top: 4px;
}

.settings-actions {
  flex: none;
  padding: 12px 20px;
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  border-top: 1px solid var(--border-color);
}

.settings-btn {
  padding: 6px 16px;
  border: 1px solid var(--border-color);
  border-radius: 5px;
  background: var(--bg-primary);
  color: var(--text-primary);
  cursor: pointer;
  font-size: 13px;
}

.settings-btn:hover {
  background: var(--bg-tertiary);
}

.settings-btn.primary {
  background: var(--accent-color);
  border-color: var(--accent-color);
  color: #fff;
}

.settings-btn.primary:hover {
  background: var(--accent-hover);
}

/* 扩展 tab：地址输入与测试连接 */
.mcp-endpoint {
  flex: 1;
  min-width: 0;
  font-family: var(--font-mono, monospace);
  font-size: 12px;
}

/* 扩展 tab：输入框统一长度并靠右，标签与输入框之间留出较大间距 */
.ext-pane .inline-field {
  gap: 48px;
}

.ext-pane .inline-field .mcp-endpoint {
  flex: none;
  width: 320px;
  max-width: 100%;
}

/* 连通性一行的按钮也与输入框右边对齐，结果文案放在按钮左侧 */
.ext-pane .inline-field .mcp-test-row {
  flex: none;
  width: 320px;
  justify-content: flex-end;
  flex-wrap: nowrap;
}

.ext-pane .mcp-test-row .settings-btn.compact {
  order: 2;
  flex: none;
}

.ext-pane .mcp-test-row .mcp-test-result {
  order: 1;
  flex: 1;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  text-align: right;
}

.mcp-test-row {
  display: flex;
  align-items: center;
  gap: 8px;
  flex: 1;
  min-width: 0;
  flex-wrap: wrap;
}

.settings-btn.compact {
  padding: 4px 10px;
  font-size: 12px;
}

.mcp-test-result {
  font-size: 12px;
  color: var(--text-secondary);
  word-break: break-all;
}

.mcp-test-result.ok {
  color: #3fb950;
}

.mcp-test-result.err {
  color: #f85149;
}
</style>
