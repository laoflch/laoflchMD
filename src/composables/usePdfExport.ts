import { computed, ref } from 'vue'
import { useEditorStore } from '../stores/editor'
import { useS3Store } from '../stores/s3'
import { useSettingsStore } from '../stores/settings'
import { useToastStore } from '../stores/toast'

/**
 * 导出 PDF（pandoc / xelatex，经 laoflchmd-mcp 转换）
 *
 * 两种去处：
 *   - download：弹保存对话框，写本地文件
 *   - s3：写到当前 S3 桶/前缀；若文档本身就是从 S3 打开的，则写回同一桶同一前缀
 */
export function usePdfExport() {
  const store = useEditorStore()
  const s3 = useS3Store()
  const settings = useSettingsStore()
  const toast = useToastStore()
  const busy = ref(false)

  function baseName(): string {
    const name = (store.fileName || '').replace(/\.(md|markdown|mdown|mdx)$/i, '')
    return name || 'document'
  }

  /**
   * 目标 S3 位置，优先级：
   * 1. 文档本身来自 S3 → 同一桶同一目录
   * 2. 设置 → 扩展里填了默认桶 → 该桶 + 默认前缀
   * 3. S3 面板当前桶 + 当前目录
   */
  function resolveS3Target(): { bucket: string; key: string; from: string } | null {
    const src = store.s3Source
    if (src?.bucket && src?.key) {
      return {
        bucket: src.bucket,
        key: src.key.replace(/\.[^./\\]+$/, '') + '.pdf',
        from: '文档来源'
      }
    }

    const prefix = settings.mcpS3Prefix.trim()
      ? settings.mcpS3Prefix.trim().replace(/\/*$/, '/')
      : s3.currentFolderKey()
    const configuredBucket = settings.mcpS3Bucket.trim()
    if (configuredBucket) {
      return { bucket: configuredBucket, key: `${prefix}${baseName()}.pdf`, from: '设置默认桶' }
    }
    if (!s3.currentBucket) return null
    return { bucket: s3.currentBucket, key: `${prefix}${baseName()}.pdf`, from: 'S3 面板当前桶' }
  }

  const s3TargetLabel = computed(() => {
    const target = resolveS3Target()
    return target
      ? `${target.bucket}/${target.key}（${target.from}）`
      : '未设置目标桶：请在 S3 面板选桶，或在「设置 → 扩展」填默认桶'
  })

  const enabled = computed(() => settings.mcpEnabled)
  // 导出到 S3 的前提：S3 面板已登录（connected），否则上传会拿不到可用配置
  const s3Ready = computed(() => s3.connected)

  async function exportPdf(mode: 'download' | 's3'): Promise<void> {
    if (!settings.mcpEnabled) {
      toast.pushToast('err', 'laoflchmd-mcp 扩展已关闭，请在「设置 → 扩展」中启用')
      return
    }
    if (!store.isMarkdownFile) {
      toast.pushToast('err', '只有 Markdown 文档支持导出 PDF')
      return
    }
    if (busy.value) return

    if (mode === 's3' && !s3.connected) {
      toast.pushToast('err', '请先登录 S3：打开左侧「S3」标签页连接成功后，再导出到 S3')
      return
    }

    const target = mode === 's3' ? resolveS3Target() : null
    if (mode === 's3' && !target) {
      toast.pushToast('err', '请先在 S3 面板选择要保存的桶')
      return
    }

    busy.value = true
    const toastId = toast.pushToast(
      'progress',
      mode === 's3' ? '正在转换 PDF 并上传 S3…' : '正在用 pandoc 转换 PDF…',
      false
    )
    try {
      const markdown = store.currentMarkdown()
      const result = await window.api.exportPdfMcp(markdown, {
        baseName: baseName(),
        endpoint: settings.mcpEndpoint,
        mode,
        ...(target ? { s3: { config: s3.plainConfig(), bucket: target.bucket, key: target.key } } : {})
      })

      if (!result) {
        toast.updateToast(toastId, '已取消导出')
      } else {
        const warn = result.warnings?.length
          ? `（${result.warnings.length} 张相对路径图片未随附，可能显示缺失）`
          : ''
        toast.updateToast(
          toastId,
          mode === 's3'
            ? `PDF 已保存到 S3：${result.bucket}/${result.key}${warn}`
            : `PDF 已保存：${result.path}${warn}`
        )
      }
    } catch (e: any) {
      toast.updateToast(toastId, `导出 PDF 失败：${e?.message || e}`)
    } finally {
      busy.value = false
      // 进度提示不会自动消失，这里统一收掉
      setTimeout(() => toast.removeToast(toastId), 6000)
    }
  }

  return { busy, enabled, s3Ready, exportPdf, s3TargetLabel }
}
