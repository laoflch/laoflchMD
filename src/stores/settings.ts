import { defineStore } from 'pinia'
import { ref, watch } from 'vue'

export type IndexProtocol = 'grpc' | 'rest'

const SETTINGS_KEY = 'laoflchmd.settings.v1'

// laoflchdb-rust 索引服务默认配置（见 laoflchdb.yaml access_protocols）
export const DEFAULT_GRPC_HOST = '127.0.0.1'
export const DEFAULT_GRPC_PORT = '29777'
export const DEFAULT_REST_HOST = '127.0.0.1'
export const DEFAULT_REST_PORT = '38080'
export const DEFAULT_INDEX_NAME = 'md_docs'
export const DEFAULT_VECTOR_INDEX_NAME = 'text_md'
export const DEFAULT_VECTOR_MODEL_NAME = 'bge-m3'
export const DEFAULT_RAFT_HOST = '127.0.0.1'
export const DEFAULT_RAFT_GRPC_PORT = '29999'
export const DEFAULT_RAFT_REST_PORT = '18080'
export const DEFAULT_RAFT_GROUP = 'group-laoflchMD-etc'
// laoflchmd-mcp（pandoc 导出 PDF / docx / html）的 MCP 端点
export const DEFAULT_MCP_ENDPOINT = 'http://127.0.0.1:8124/mcp'

interface PersistedSettings {
  useCodeMirror: boolean
  indexEnabled: boolean
  fulltextEnabled: boolean
  indexProtocol: IndexProtocol
  grpcHost: string
  grpcPort: string
  restHost: string
  restPort: string
  indexName: string
  vectorTextEnabled: boolean
  vectorIndexName: string
  vectorModelName: string
  vectorChunkSize: number
  vectorChunkOverlap: number
  vectorSearchTopK: number
  vectorSearchMaxDistance: number
  raftEnabled: boolean
  raftHost: string
  raftProtocol: IndexProtocol
  raftGrpcPort: string
  raftRestPort: string
  raftGroup: string
  mcpEnabled: boolean
  mcpEndpoint: string
  mcpS3Bucket: string
  mcpS3Prefix: string
}

/**
 * 全局设置 store：索引配置（总开关 + 全文/向量子开关）与全文检索服务的
 * 协议、访问地址/端口、索引表名，以及向量文本索引的索引名/模型名/分块参数。
 * 持久化到 localStorage，修改即保存。
 */
export const useSettingsStore = defineStore('settings', () => {
  // 编辑器内核开关：开启使用 CodeMirror（语法高亮），关闭回退到原生 textarea
  const useCodeMirror = ref(true)
  // 索引服务总开关：关闭后所有索引功能不可用
  const indexEnabled = ref(true)
  // 全文索引子开关：关闭后全文索引（检索/生成索引/全文标签）功能关闭
  const fulltextEnabled = ref(true)
  // 向量文本索引子开关：关闭后向量文本索引功能关闭
  const vectorTextEnabled = ref(true)
  const indexProtocol = ref<IndexProtocol>('rest')
  const grpcHost = ref(DEFAULT_GRPC_HOST)
  const grpcPort = ref(DEFAULT_GRPC_PORT)
  const restHost = ref(DEFAULT_REST_HOST)
  const restPort = ref(DEFAULT_REST_PORT)
  const indexName = ref(DEFAULT_INDEX_NAME)
  const vectorIndexName = ref(DEFAULT_VECTOR_INDEX_NAME)
  const vectorModelName = ref(DEFAULT_VECTOR_MODEL_NAME)
  const vectorChunkSize = ref(800)
  const vectorChunkOverlap = ref(100)
  // 向量检索：返回结果条数上限
  const vectorSearchTopK = ref(30)
  // 向量检索：距离上限（只保留 distance < 该值的结果），0 表示不筛选
  const vectorSearchMaxDistance = ref(0.4)
  // Raft KV：保存每个文件索引状态（key 为 "INDEX" + \0 + blake3）的目标服务
  // 独立开关：关闭后不再读写 Raft 索引状态（文件树/对象列表不显示全文、向量标签）
  const raftEnabled = ref(true)
  const raftProtocol = ref<IndexProtocol>('grpc')
  const raftHost = ref(DEFAULT_RAFT_HOST)
  const raftGrpcPort = ref(DEFAULT_RAFT_GRPC_PORT)
  const raftRestPort = ref(DEFAULT_RAFT_REST_PORT)
  const raftGroup = ref(DEFAULT_RAFT_GROUP)
  // 扩展：laoflchmd-mcp 开关与端点（导出 PDF 依赖它做 pandoc 转换）
  const mcpEnabled = ref(true)
  const mcpEndpoint = ref(DEFAULT_MCP_ENDPOINT)
  // PDF 导出到 S3 的默认落点：为空表示跟随 S3 面板当前桶 / 当前目录
  const mcpS3Bucket = ref('')
  const mcpS3Prefix = ref('')

  // 初始化：从 localStorage 读取
  if (typeof localStorage !== 'undefined') {
    try {
      const raw = localStorage.getItem(SETTINGS_KEY)
      if (raw) {
        const saved = JSON.parse(raw) as Partial<PersistedSettings>
        if (typeof saved.useCodeMirror === 'boolean') useCodeMirror.value = saved.useCodeMirror
        if (typeof saved.indexEnabled === 'boolean') indexEnabled.value = saved.indexEnabled
        if (typeof saved.fulltextEnabled === 'boolean') fulltextEnabled.value = saved.fulltextEnabled
        if (typeof saved.vectorTextEnabled === 'boolean') vectorTextEnabled.value = saved.vectorTextEnabled
        if (saved.indexProtocol === 'grpc' || saved.indexProtocol === 'rest') {
          indexProtocol.value = saved.indexProtocol
        }
        if (saved.grpcHost) grpcHost.value = saved.grpcHost
        if (saved.grpcPort) grpcPort.value = saved.grpcPort
        if (saved.restHost) restHost.value = saved.restHost
        if (saved.restPort) restPort.value = saved.restPort
        if (saved.indexName) indexName.value = saved.indexName
        if (saved.vectorIndexName) vectorIndexName.value = saved.vectorIndexName
        if (saved.vectorModelName) vectorModelName.value = saved.vectorModelName
        if (typeof saved.vectorChunkSize === 'number') vectorChunkSize.value = saved.vectorChunkSize
        if (typeof saved.vectorChunkOverlap === 'number') vectorChunkOverlap.value = saved.vectorChunkOverlap
        if (typeof saved.vectorSearchTopK === 'number') vectorSearchTopK.value = saved.vectorSearchTopK
        if (typeof saved.vectorSearchMaxDistance === 'number') {
          vectorSearchMaxDistance.value = saved.vectorSearchMaxDistance
        }
        if (typeof saved.raftEnabled === 'boolean') raftEnabled.value = saved.raftEnabled
        if (saved.raftHost) raftHost.value = saved.raftHost
        if (saved.raftProtocol === 'grpc' || saved.raftProtocol === 'rest') {
          raftProtocol.value = saved.raftProtocol
        }
        if (saved.raftGrpcPort) raftGrpcPort.value = saved.raftGrpcPort
        if (saved.raftRestPort) raftRestPort.value = saved.raftRestPort
        if (saved.raftGroup) raftGroup.value = saved.raftGroup
        if (typeof saved.mcpEnabled === 'boolean') mcpEnabled.value = saved.mcpEnabled
        if (saved.mcpEndpoint) mcpEndpoint.value = saved.mcpEndpoint
        if (typeof saved.mcpS3Bucket === 'string') mcpS3Bucket.value = saved.mcpS3Bucket
        if (typeof saved.mcpS3Prefix === 'string') mcpS3Prefix.value = saved.mcpS3Prefix
      }
    } catch {
      // 忽略损坏的设置数据，使用默认值
    }
  }

  // 持久化
  watch(
    [
      useCodeMirror,
      indexEnabled,
      fulltextEnabled,
      vectorTextEnabled,
      indexProtocol,
      grpcHost,
      grpcPort,
      restHost,
      restPort,
      indexName,
      vectorIndexName,
      vectorModelName,
      vectorChunkSize,
      vectorChunkOverlap,
      vectorSearchTopK,
      vectorSearchMaxDistance,
      raftEnabled,
      raftHost,
      raftProtocol,
      raftGrpcPort,
      raftRestPort,
      raftGroup,
      mcpEnabled,
      mcpEndpoint,
      mcpS3Bucket,
      mcpS3Prefix
    ],
    () => {
      const data: PersistedSettings = {
        useCodeMirror: useCodeMirror.value,
        indexEnabled: indexEnabled.value,
        fulltextEnabled: fulltextEnabled.value,
        vectorTextEnabled: vectorTextEnabled.value,
        indexProtocol: indexProtocol.value,
        grpcHost: grpcHost.value,
        grpcPort: grpcPort.value,
        restHost: restHost.value,
        restPort: restPort.value,
        indexName: indexName.value,
        vectorIndexName: vectorIndexName.value,
        vectorModelName: vectorModelName.value,
        vectorChunkSize: vectorChunkSize.value,
        vectorChunkOverlap: vectorChunkOverlap.value,
        vectorSearchTopK: vectorSearchTopK.value,
        vectorSearchMaxDistance: vectorSearchMaxDistance.value,
        raftEnabled: raftEnabled.value,
        raftHost: raftHost.value,
        raftProtocol: raftProtocol.value,
        raftGrpcPort: raftGrpcPort.value,
        raftRestPort: raftRestPort.value,
        raftGroup: raftGroup.value,
        mcpEnabled: mcpEnabled.value,
        mcpEndpoint: mcpEndpoint.value,
        mcpS3Bucket: mcpS3Bucket.value,
        mcpS3Prefix: mcpS3Prefix.value
      }
      localStorage.setItem(SETTINGS_KEY, JSON.stringify(data))
    }
  )

  return {
    useCodeMirror,
    indexEnabled,
    fulltextEnabled,
    vectorTextEnabled,
    indexProtocol,
    grpcHost,
    grpcPort,
    restHost,
    restPort,
    indexName,
    vectorIndexName,
    vectorModelName,
    vectorChunkSize,
    vectorChunkOverlap,
    vectorSearchTopK,
    vectorSearchMaxDistance,
    raftEnabled,
    raftHost,
    raftProtocol,
    raftGrpcPort,
    raftRestPort,
    raftGroup,
    mcpEnabled,
    mcpEndpoint,
    mcpS3Bucket,
    mcpS3Prefix
  }
})
