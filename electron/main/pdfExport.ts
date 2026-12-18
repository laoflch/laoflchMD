import { ipcMain, dialog, BrowserWindow } from 'electron'
import { writeFileSync } from 'fs'
import { createS3Client, type S3Config } from './s3'

/**
 * 导出 PDF（pandoc / xelatex 版）
 *
 * 走本机 laoflchmd-mcp（127.0.0.1:8124）的 md2pdf 工具转换，比 Chromium 的
 * printToPDF 更接近正式文档：中文由 Noto CJK 排版、支持目录/章节编号、
 * 代码块与表格按 LaTeX 版式输出。
 *
 * 转换产物先落到 MCP 那边的 tmp 桶，这里再决定去处：
 *   - download：弹保存对话框写本地文件
 *   - s3：用应用自己的 S3 配置直接 PutObject（可保留中文文件名）
 */
const DEFAULT_MCP_ENDPOINT = 'http://127.0.0.1:8124/mcp'

/** 地址容错：允许只填 http://host:port，自动补 /mcp */
function normalizeEndpoint(endpoint?: string): string {
  const raw = (endpoint || '').trim() || DEFAULT_MCP_ENDPOINT
  const withScheme = /^https?:\/\//i.test(raw) ? raw : `http://${raw}`
  const trimmed = withScheme.replace(/\/+$/, '')
  return /\/mcp$/i.test(trimmed) ? trimmed : `${trimmed}/mcp`
}

/** 从端点里取出 host:port，仅用于报错文案 */
function endpointLabel(endpoint: string): string {
  return endpoint.replace(/^https?:\/\//i, '').replace(/\/mcp$/i, '')
}

interface McpPdfOptions {
  /** 不带扩展名的文件名，用作保存对话框默认名 / S3 key */
  baseName: string
  /** MCP 端点（设置 → 扩展里配置），缺省 http://127.0.0.1:8124/mcp */
  endpoint?: string
  mode: 'download' | 's3'
  /** mode==='s3' 时必填 */
  s3?: { config: S3Config; bucket: string; key: string }
  /** 是否生成目录 */
  toc?: boolean
}

interface McpPdfOutcome {
  /** 本地保存路径（mode='download' 且用户确认后） */
  path?: string
  /** S3 位置（mode='s3'） */
  bucket?: string
  key?: string
  /** PDF 字节数 */
  size: number
  /** 转换耗时（秒） */
  elapsed?: number
  /** md 里存在容器读不到的相对图片时给出的提示 */
  warnings?: string[]
}

function asciiKey(ext: string): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `laoflchmd-export-${Date.now().toString(36)}-${rand}.${ext}`
}

/**
 * md 里写的 127.0.0.1 / localhost 在 pandoc 容器内部指向容器自己，
 * 需要换成 host.docker.internal 才能取到本机的图片服务（8080 / 19001 等）。
 */
function rewriteLocalHosts(md: string): string {
  return md.replace(
    /(https?:\/\/)(127\.0\.0\.1|localhost)(:\d+)/g,
    (_match, scheme: string, _host: string, port: string) => `${scheme}host.docker.internal${port}`
  )
}

/** 找出 md 里编辑器能显示、但容器拿不到的相对图片（仅用于提示，不阻断导出） */
function findUnreachableImages(md: string): string[] {
  const found: string[] = []
  const re = /!\[[^\]]*\]\(([^)\s]+)/g
  let m: RegExpExecArray | null
  while ((m = re.exec(md))) {
    const src = m[1]
    if (/^(https?:|data:|s3:)/i.test(src)) continue
    found.push(src)
  }
  return found.slice(0, 5)
}

/** 调一次 MCP 工具，返回工具结果里的 JSON（失败抛错） */
async function callMcpTool(
  name: string,
  args: Record<string, unknown>,
  endpoint: string,
  timeoutMs = 300000
): Promise<any> {
  let res: Response
  try {
    res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json, text/event-stream'
      },
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'tools/call',
        params: { name, arguments: args }
      }),
      signal: AbortSignal.timeout(timeoutMs)
    })
  } catch (e: any) {
    if (e?.name === 'TimeoutError') {
      throw new Error(`调用 laoflchmd-mcp 超时（>${Math.round(timeoutMs / 1000)}s），请稍后重试`)
    }
    throw new Error(
      `连不上 laoflchmd-mcp（${endpointLabel(endpoint)}）：${e?.message || e}\n请确认 laoflchmd-mcp 已启动，或在「设置 → 扩展」里改服务地址`
    )
  }

  if (!res.ok) throw new Error(`laoflchmd-mcp（${endpointLabel(endpoint)}）返回 HTTP ${res.status}`)

  const raw = await res.text()
  // streamable HTTP 可能返回 SSE（data: {...}）也可能直接返回 JSON
  const dataLines = raw
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line.startsWith('data:'))
  const payload = dataLines.length ? dataLines[dataLines.length - 1].slice(5).trim() : raw

  let data: any
  try {
    data = JSON.parse(payload)
  } catch {
    throw new Error(`无法解析 laoflchmd-mcp 响应：${payload.slice(0, 200)}`)
  }
  if (data.error) throw new Error(data.error.message || 'laoflchmd-mcp 调用失败')

  const text = data.result?.content?.[0]?.text ?? ''
  try {
    return JSON.parse(text)
  } catch {
    return { success: false, message: text || 'laoflchmd-mcp 没有返回内容' }
  }
}

/** md → pdf，返回 PDF 字节与 MCP 侧的临时位置 */
async function convertMarkdownToPdf(
  markdown: string,
  baseName: string,
  endpoint: string,
  toc = false
): Promise<{ buffer: Buffer; key: string; elapsed?: number }> {
  const key = asciiKey('pdf')
  const result = await callMcpTool('md2pdf', {
    // 中文 key 会让 MCP 的签名器报 SignatureDoesNotMatch，这里始终用 ASCII 临时 key
    file_content: Buffer.from(rewriteLocalHosts(markdown), 'utf-8').toString('base64'),
    file_name: 'document.md',
    key,
    bucket: 'tmp',
    title: baseName,
    toc
  }, endpoint, 300000)

  if (!result?.success) {
    throw new Error(result?.message || result?.error || 'PDF 转换失败')
  }

  const url: string = result.url
  if (!url) throw new Error('转换成功但没有返回 PDF 地址')

  const pdfRes = await fetch(url)
  if (!pdfRes.ok) throw new Error(`下载转换结果失败：HTTP ${pdfRes.status}`)
  const buffer = Buffer.from(await pdfRes.arrayBuffer())
  return { buffer, key: result.key || key, elapsed: result.elapsed_seconds }
}

export function registerPdfExportHandlers(): void {
  ipcMain.handle(
    'export:mcpPdf',
    async (
      event,
      markdown: string,
      options: McpPdfOptions
    ): Promise<McpPdfOutcome | null> => {
      const baseName = (options?.baseName || 'document').replace(/[\\/:*?"<>|]/g, '_')
      const endpoint = normalizeEndpoint(options?.endpoint)
      const warnings = findUnreachableImages(markdown)

      const { buffer, elapsed } = await convertMarkdownToPdf(
        markdown,
        baseName,
        endpoint,
        options?.toc
      )

      if (options.mode === 's3') {
        if (!options.s3) throw new Error('缺少 S3 保存参数')
        const client = createS3Client(options.s3.config)
        const { PutObjectCommand } = require('@aws-sdk/client-s3')
        await client.send(
          new PutObjectCommand({
            Bucket: options.s3.bucket,
            Key: options.s3.key,
            Body: buffer,
            ContentType: 'application/pdf'
          })
        )
        return {
          bucket: options.s3.bucket,
          key: options.s3.key,
          size: buffer.length,
          elapsed,
          warnings
        }
      }

      const win = BrowserWindow.fromWebContents(event.sender) || undefined
      const result = win
        ? await dialog.showSaveDialog(win, {
            defaultPath: `${baseName}.pdf`,
            filters: [{ name: 'PDF', extensions: ['pdf'] }]
          })
        : await dialog.showSaveDialog({
            defaultPath: `${baseName}.pdf`,
            filters: [{ name: 'PDF', extensions: ['pdf'] }]
          })

      if (result.canceled || !result.filePath) return null
      writeFileSync(result.filePath, buffer)
      return { path: result.filePath, size: buffer.length, elapsed, warnings }
    }
  )

  // 探活：导出前先确认 MCP 与 pandoc 都在，能给出更直接的报错
  ipcMain.handle('export:mcpPdfHealth', async (_event, endpointRaw?: string) => {
    const endpoint = normalizeEndpoint(endpointRaw)
    try {
      const result = await callMcpTool('pandoc_health', {}, endpoint, 8000)
      return { ok: Boolean(result?.success ?? true), detail: result, endpoint }
    } catch (e: any) {
      return { ok: false, detail: e?.message || String(e), endpoint }
    }
  })
}
