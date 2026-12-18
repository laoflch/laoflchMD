import { defineStore } from 'pinia'
import { computed, ref, watch } from 'vue'
import { useSettingsStore } from './settings'

/**
 * laoflchmd-mcp 在线状态
 *
 * 导出 PDF 依赖服务端 pandoc 转换，服务没启动时导出不可用。
 * 这里按固定间隔探活（默认 15s，窗口重新获得焦点时立即探一次），
 * 供工具栏按钮、导出下拉与设置面板显示「服务未运行」。
 */
export const useMcpStatusStore = defineStore('mcpStatus', () => {
  const settings = useSettingsStore()

  const online = ref(false)
  const checking = ref(false)
  const detail = ref('')
  const checkedAt = ref(0)

  let timer: ReturnType<typeof setInterval> | null = null

  const endpoint = computed(() => settings.mcpEndpoint)
  const enabled = computed(() => settings.mcpEnabled)
  // 扩展启用但服务连不上 → 导出不可用
  const unavailable = computed(() => enabled.value && !online.value)

  async function refresh(): Promise<boolean> {
    if (!enabled.value) {
      online.value = false
      detail.value = '扩展已关闭'
      checkedAt.value = Date.now()
      return false
    }
    if (checking.value) return online.value
    const target = settings.mcpEndpoint
    checking.value = true
    try {
      const r = await window.api.exportPdfMcpHealth(target)
      // 探测期间端点被改掉，丢弃这次结果
      if (settings.mcpEndpoint !== target) return online.value
      online.value = Boolean(r?.ok)
      detail.value = r?.detail || ''
      checkedAt.value = Date.now()
      return online.value
    } catch (e: any) {
      if (settings.mcpEndpoint !== target) return online.value
      online.value = false
      detail.value = String(e?.message || e)
      checkedAt.value = Date.now()
      return false
    } finally {
      checking.value = false
    }
  }

  function start(intervalMs = 15000): void {
    stop()
    void refresh()
    timer = setInterval(() => void refresh(), intervalMs)
    window.addEventListener('focus', onFocus)
  }

  function onFocus(): void {
    if (enabled.value) void refresh()
  }

  function stop(): void {
    if (timer) clearInterval(timer)
    timer = null
    window.removeEventListener('focus', onFocus)
  }

  // 开关或地址变化后立即重新探测
  watch(
    () => [settings.mcpEnabled, settings.mcpEndpoint] as const,
    () => void refresh()
  )

  return { online, checking, detail, checkedAt, endpoint, enabled, unavailable, refresh, start, stop }
})
