#!/usr/bin/env node
/**
 * WarisMu Figma Audit Logger & Approval Gate for Antigravity CLI (`agy`).
 *
 * Dual mode:
 * 1. Lifecycle Hook mode (stdin JSON -> stdout JSON):
 *    - SessionStart: injects current Figma link status & pending UI sync count.
 *    - PreToolUse:   enforces `force_ask` per-action approval on Figma write tools.
 *    - PostToolUse:  logs tracked UI/token edits & Figma MCP calls to
 *                    `.agents/audit-log.jsonl` and `docs/audit/FIGMA_SYNC_AUDIT.md`.
 *
 * 2. CLI Utility mode:
 *    - node .agents/scripts/figma-audit-logger.mjs --status
 *    - node .agents/scripts/figma-audit-logger.mjs --check-drift
 *    - node .agents/scripts/figma-audit-logger.mjs --mark-synced <path> [--node-id <id>] [--note "<text>"]
 */

import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url))
const AGENTS_DIR = path.resolve(SCRIPT_DIR, '..')
const PROJECT_ROOT = path.resolve(AGENTS_DIR, '..')

const MAP_PATH = path.join(AGENTS_DIR, 'figma-map.json')
const LOG_PATH = path.join(AGENTS_DIR, 'audit-log.jsonl')
const AUDIT_DOC_PATH = path.join(PROJECT_ROOT, 'docs', 'audit', 'FIGMA_SYNC_AUDIT.md')

const AUTO_LOG_END_MARKER = '<!-- AUTO_AUDIT_LOG_END -->'

const FILE_EDIT_TOOLS = new Set([
  'write_file',
  'edit_file',
  'replace_file_content',
  'multi_replace_file_content',
])

const ALWAYS_WRITE_FIGMA_RE =
  /(create_new_file|generate_figma_design|send_code_to_figma|upload_assets|create_branch|generate_diagram|generate_image|generate_vector_illustration|add_code_connect_map|send_code_connect_mappings|create_shader|update_shader|create_generative_plugin|update_generative_plugin|weave_build_workflow|weave_upload_asset|weave_run_tool|weave_run_model|weave_cancel_tool_run)$/i

const SAFE_READ_ONLY_FIGMA_RE =
  /(whoami|create_session|get_design_context|get_screenshot|get_metadata|get_variable_defs|get_comments|get_motion_context|get_figjam|get_libraries|search_design_system|get_code_connect_map|get_code_connect_suggestions|get_context_for_code_connect|download_assets|export_video|list_file_shaders|list_shaders|get_shader|list_generative_plugins|get_generative_plugin|weave_list_tools|weave_get_tool_inputs|weave_get_tool_run_output|weave_find_model|weave_get_model_run_output|weave_get_workflow|weave_search_workspace|weave_get_node_catalog|weave_request_report)$/i

const READ_FIGMA_AUDIT_DOC_RE =
  /(get_design_context|get_screenshot|get_metadata|get_variable_defs|get_comments|get_motion_context|get_figjam|use_figma|create_new_file|create_branch|generate_figma_design|send_code_to_figma|upload_assets|generate_diagram|generate_image|generate_vector_illustration|add_code_connect_map|send_code_connect_mappings|create_shader|update_shader|create_generative_plugin|update_generative_plugin|weave_build_workflow|weave_upload_asset|weave_run_tool|weave_run_model|weave_cancel_tool_run)$/i

const KNOWN_FIGMA_TOOL_RE =
  /(use_figma|create_new_file|create_session|create_branch|generate_figma_design|send_code_to_figma|upload_assets|download_assets|export_video|generate_diagram|generate_image|generate_vector_illustration|get_design_context|get_screenshot|get_metadata|get_variable_defs|get_comments|get_motion_context|get_figjam|get_libraries|search_design_system|get_code_connect_map|add_code_connect_map|get_code_connect_suggestions|send_code_connect_mappings|get_context_for_code_connect|list_file_shaders|list_shaders|get_shader|create_shader|update_shader|list_generative_plugins|get_generative_plugin|create_generative_plugin|update_generative_plugin|weave_[a-z_]+|whoami)$/i

const TRACKED_PREFIXES = ['src/pages/', 'src/components/', 'src/styles/']
const TRACKED_EXACT = new Set([
  'src/App.vue',
  'src/router/index.js',
  'tailwind.config.js',
  'docs/design/DESIGN_SYSTEM.md',
  'index.html',
])

const IGNORED_SELF_FILES = new Set([
  'docs/audit/FIGMA_SYNC_AUDIT.md',
  '.agents/audit-log.jsonl',
  '.agents/figma-map.json',
  '.agents/hooks.json',
  '.agents/scripts/figma-audit-logger.mjs',
])

function toPosix(p) {
  return String(p || '').replace(/\\/g, '/')
}

function toRelativeProjectPath(inputPath) {
  if (!inputPath || typeof inputPath !== 'string') return null
  const resolved = path.isAbsolute(inputPath)
    ? path.resolve(inputPath)
    : path.resolve(PROJECT_ROOT, inputPath)
  const rel = path.relative(PROJECT_ROOT, resolved)
  if (!rel || rel.startsWith('..') || path.isAbsolute(rel)) return null
  return toPosix(rel)
}

function readJsonSafe(filePath) {
  try {
    return JSON.parse(fs.readFileSync(filePath, 'utf8'))
  } catch {
    return null
  }
}

function readAuditLogEntries() {
  if (!fs.existsSync(LOG_PATH)) return []
  const lines = fs
    .readFileSync(LOG_PATH, 'utf8')
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
  const out = []
  for (const line of lines) {
    try {
      out.push(JSON.parse(line))
    } catch {
      // Ignore malformed trailing line
    }
  }
  return out
}

function appendJsonl(entry) {
  fs.mkdirSync(path.dirname(LOG_PATH), { recursive: true })
  fs.appendFileSync(LOG_PATH, `${JSON.stringify(entry)}\n`, 'utf8')
}

function escapeMdCell(value) {
  return String(value ?? '-')
    .replace(/\r?\n/g, ' ')
    .replace(/\|/g, '\\|')
    .trim()
}

function formatShortTimestamp(iso) {
  return String(iso || new Date().toISOString()).replace('T', ' ').slice(0, 19) + 'Z'
}

function appendAuditDocRow({ timestamp, direction, tool, target, figmaRef, status, note }) {
  if (!fs.existsSync(AUDIT_DOC_PATH)) return
  const content = fs.readFileSync(AUDIT_DOC_PATH, 'utf8')
  const markerIdx = content.indexOf(AUTO_LOG_END_MARKER)
  if (markerIdx === -1) return

  const row = `| ${escapeMdCell(formatShortTimestamp(timestamp))} | ${escapeMdCell(direction)} | \`${escapeMdCell(tool)}\` | \`${escapeMdCell(target)}\` | ${escapeMdCell(figmaRef)} | ${escapeMdCell(status)} | ${escapeMdCell(note)} |\n`
  const updated = content.slice(0, markerIdx) + row + content.slice(markerIdx)
  fs.writeFileSync(AUDIT_DOC_PATH, updated, 'utf8')
}

function stripJsComments(code) {
  return String(code || '')
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1')
}

function normalizeArgsObject(value) {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value
  if (typeof value === 'string' && value.trim()) {
    try {
      const parsed = JSON.parse(value)
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed
    } catch {
      // Ignore malformed serialized JSON
    }
  }
  return {}
}

function resolveToolCall(payload) {
  const rawName = String(payload?.toolCall?.name || '')
  const rawArgs = normalizeArgsObject(payload?.toolCall?.args)

  if (/^(call_mcp_tool|mcp_tool)$/i.test(rawName)) {
    const serverName = String(rawArgs.ServerName || rawArgs.serverName || rawArgs.server_name || '')
    const innerTool = String(rawArgs.ToolName || rawArgs.toolName || rawArgs.tool_name || '')
    const innerArgs = normalizeArgsObject(rawArgs.Arguments ?? rawArgs.arguments)
    const isFigmaServer = /figma/i.test(serverName)
    const isFigmaContext = isFigmaServer || (!serverName && KNOWN_FIGMA_TOOL_RE.test(innerTool))

    return {
      isMcpWrapper: true,
      rawToolName: rawName,
      serverName,
      toolName: innerTool || rawName,
      args: innerArgs,
      isFigmaServer,
      isFigmaContext,
    }
  }

  const isFigmaContext = /figma/i.test(rawName) || KNOWN_FIGMA_TOOL_RE.test(rawName)
  return {
    isMcpWrapper: false,
    rawToolName: rawName,
    serverName: '',
    toolName: rawName,
    args: rawArgs,
    isFigmaServer: /figma/i.test(rawName),
    isFigmaContext,
  }
}

function detectUseFigmaMutation(code) {
  if (typeof code !== 'string' || !code.trim()) {
    return { isWrite: true, reason: 'Kode use_figma kosong atau tidak dapat diverifikasi sebagai read-only.' }
  }
  const cleaned = stripJsComments(code)

  const writePatterns = [
    { re: /\bfigma\.create[A-Z]\w*\s*\(/, label: 'figma.create*' },
    { re: /\bfigma\.variables\.(create|extend)[A-Z]\w*\s*\(/, label: 'figma.variables write' },
    {
      re: /\bfigma\.spec(?:\.\w+)*\.(create\w*|set\w*|edit\w*|update\w*|delete\w*|remove\w*|reply\w*|resolve\w*|add\w*|append\w*|insert\w*)\s*\(/,
      label: 'figma.spec write',
    },
    {
      re: /\bfigma\.(importComponentByKeyAsync|importComponentSetByKeyAsync|importStyleByKeyAsync|importVariableByKeyAsync|combineAsVariants|group|ungroup|flatten|union|subtract|intersect|exclude|moveLocal\w+|commitUndo)\s*\(/,
      label: 'figma mutation API',
    },
    {
      re: /\.(appendChild|insertChild|remove|removeChild|resize|resizeWithoutConstraints|rescale|clone|detachInstance|swapComponent|setProperties|addComponentProperty|editComponentProperty|deleteComponentProperty|resetOverrides|setBoundVariable\w*|setValueForMode|setExplicitVariableModeForCollection|setRelaunchData|setPluginData|setSharedPluginData|addMode|renameMode|removeMode|deleteCharacters|insertCharacters|setRange\w+|setFillStyleIdAsync|setStrokeStyleIdAsync|setTextStyleIdAsync|setEffectStyleIdAsync|setGridStyleIdAsync|setReactionsAsync|setVectorNetworkAsync|setVectorPathsAsync|createInstance)\s*\(/,
      label: 'node mutation method',
    },
    {
      re: /\bObject\.(assign|definePropert(?:y|ies))\s*\(/,
      label: 'Object mutation helper',
    },
    {
      re: /\bdelete\s+[A-Za-z_$][\w$]*\s*(?:\.|\[)/,
      label: 'property delete',
    },
    {
      re: /\.([A-Za-z_$][\w$]*)\s*([+\-*/]?=)(?!=)/,
      label: 'property assignment',
    },
  ]

  for (const pattern of writePatterns) {
    if (pattern.re.test(cleaned)) {
      return { isWrite: true, reason: `Terdeteksi operasi mutasi (${pattern.label}) pada use_figma.` }
    }
  }
  return { isWrite: false, reason: 'Hanya inspeksi read-only.' }
}

function buildMapIndex(figmaMap) {
  const byPath = new Map()
  if (!figmaMap) return byPath
  const groups = [
    ['page', figmaMap.pages || []],
    ['component', figmaMap.components || []],
    ['token', figmaMap.tokens || []],
    ['layout', figmaMap.layout || []],
  ]
  for (const [kind, list] of groups) {
    for (const item of list) {
      if (item?.sourcePath) {
        byPath.set(toPosix(item.sourcePath), { kind, item })
      }
    }
  }
  return byPath
}

function isTrackedUiPath(relPath, mapIndex) {
  if (!relPath || IGNORED_SELF_FILES.has(relPath)) return false
  if (mapIndex.has(relPath)) return true
  if (TRACKED_EXACT.has(relPath)) return true
  return TRACKED_PREFIXES.some((prefix) => relPath.startsWith(prefix))
}

function computePendingCodeSync(entries) {
  const latestByTarget = new Map()
  for (const e of entries) {
    if (!e?.target) continue
    if (e.status === 'needs_figma_sync') {
      latestByTarget.set(e.target, e)
    } else if (e.status === 'synced') {
      latestByTarget.delete(e.target)
    }
  }
  return Array.from(latestByTarget.values())
}

function handleSessionStart() {
  const figmaMap = readJsonSafe(MAP_PATH)
  const entries = readAuditLogEntries()
  const pending = computePendingCodeSync(entries)

  const fileStatus = figmaMap?.figma?.fileKey
    ? `terhubung (${figmaMap.figma.fileUrl || figmaMap.figma.fileKey})`
    : 'belum ada file baru (status: pending_new_file — gunakan skill figma-audit untuk bootstrap file Figma baru)'

  const pendingText =
    pending.length === 0
      ? '0 file UI/token tertunda.'
      : `${pending.length} file UI/token perlu diaudit ke Figma: ${pending.map((p) => p.target).join(', ')}.`

  const message =
    `[WarisMu Figma Audit Aktif] Link Figma: ${fileStatus}. ` +
    `Mode kebijakan: ${figmaMap?.policy?.mode || 'write-with-per-action-approval'} (setiap aksi tulis ke Figma wajib persetujuan per-aksi). ` +
    `Antrean sinkronisasi: ${pendingText}`

  return {
    injectSteps: [
      {
        systemMessage: {
          systemMessage: message,
        },
      },
    ],
  }
}

function handlePreToolUse(payload) {
  const figmaMap = readJsonSafe(MAP_PATH)
  if (figmaMap?.policy?.enforceHookGate === false) {
    return { decision: 'allow' }
  }

  const resolved = resolveToolCall(payload)
  if (!resolved.isFigmaContext) {
    return { decision: 'allow' }
  }

  const { toolName, args, serverName, isFigmaServer } = resolved
  const fileKey = args.fileKey || args.file_key || figmaMap?.figma?.fileKey || 'file-baru'

  if (ALWAYS_WRITE_FIGMA_RE.test(toolName)) {
    const targetDesc = args.fileName
      ? `fileName="${args.fileName}"`
      : `fileKey=${fileKey}${args.nodeId || args.node_id ? ` node=${args.nodeId || args.node_id}` : ''}`
    return {
      decision: 'force_ask',
      reason: `Persetujuan per-aksi Figma Audit: tool ${toolName} akan membuat/mengubah aset di Figma (${targetDesc}).`,
    }
  }

  if (/use_figma$/i.test(toolName)) {
    const check = detectUseFigmaMutation(args.code)
    if (check.isWrite) {
      return {
        decision: 'force_ask',
        reason: `Persetujuan per-aksi Figma Audit: ${check.reason} Target fileKey=${fileKey}.`,
      }
    }
    return {
      decision: 'allow',
      reason: `Inspeksi read-only Figma (${toolName}) diizinkan untuk audit.`,
    }
  }

  if (SAFE_READ_ONLY_FIGMA_RE.test(toolName)) {
    return {
      decision: 'allow',
      reason: `Aksi baca Figma (${toolName}) diizinkan untuk audit.`,
    }
  }

  if (isFigmaServer) {
    return {
      decision: 'force_ask',
      reason: `Persetujuan per-aksi Figma Audit: tool "${toolName}" pada server "${serverName || 'figma'}" tidak termasuk daftar read-only yang diverifikasi.`,
    }
  }

  return { decision: 'allow' }
}

function handlePostToolUse(payload) {
  const figmaMap = readJsonSafe(MAP_PATH)
  const mapIndex = buildMapIndex(figmaMap)
  const resolved = resolveToolCall(payload)
  const rawToolName = resolved.rawToolName
  const rawArgs = normalizeArgsObject(payload?.toolCall?.args)
  const toolError = payload?.error ? String(payload.error) : ''
  const timestamp = new Date().toISOString()
  const conversationId = payload?.conversationId || ''

  // Case 1: Code file write/edit
  if (FILE_EDIT_TOOLS.has(rawToolName)) {
    const rawPath = rawArgs.Path || rawArgs.path || rawArgs.TargetFile || rawArgs.file_path || ''
    const relPath = toRelativeProjectPath(rawPath)
    if (!isTrackedUiPath(relPath, mapIndex)) {
      return {}
    }

    const mapped = mapIndex.get(relPath)
    const figmaRef = mapped?.item?.figmaNodeId
      ? `node \`${mapped.item.figmaNodeId}\``
      : mapped?.item?.figmaFrameName || mapped?.item?.figmaComponentName || 'Unlinked (pending file baru)'

    const entry = {
      timestamp,
      direction: 'code->figma',
      tool: rawToolName,
      target: relPath,
      entityId: mapped?.item?.id || null,
      figmaFileKey: figmaMap?.figma?.fileKey || null,
      figmaNodeId: mapped?.item?.figmaNodeId || null,
      status: toolError ? 'tool_error' : 'needs_figma_sync',
      error: toolError || null,
      conversationId,
      note: toolError
        ? `Gagal edit file: ${toolError.slice(0, 120)}`
        : 'Perubahan kode UI/token tercatat; perlu audit/sync ke Figma.',
    }

    appendJsonl(entry)
    appendAuditDocRow({
      timestamp,
      direction: 'Code -> Figma',
      tool: rawToolName,
      target: relPath,
      figmaRef,
      status: toolError ? 'Error' : 'Pending Audit Figma',
      note: entry.note,
    })
    return {}
  }

  // Case 2: Figma MCP tool (direct or wrapped in call_mcp_tool)
  if (resolved.isFigmaContext) {
    const { toolName, args, serverName, isMcpWrapper, isFigmaServer } = resolved
    let isWrite = ALWAYS_WRITE_FIGMA_RE.test(toolName)
    if (/use_figma$/i.test(toolName)) {
      isWrite = detectUseFigmaMutation(args.code).isWrite
    } else if (!isWrite && isFigmaServer && !SAFE_READ_ONLY_FIGMA_RE.test(toolName)) {
      isWrite = true
    }

    const fileKey = args.fileKey || args.file_key || figmaMap?.figma?.fileKey || '-'
    const nodeId = args.nodeId || args.node_id || '-'
    const target = args.fileName || (nodeId !== '-' ? `${fileKey}#${nodeId}` : fileKey)

    const entry = {
      timestamp,
      direction: isWrite ? 'code->figma' : 'figma->code',
      tool: toolName,
      mcpServer: serverName || null,
      viaMcpWrapper: isMcpWrapper,
      actionType: isWrite ? 'figma-write' : 'figma-read',
      target,
      figmaFileKey: fileKey === '-' ? null : fileKey,
      figmaNodeId: nodeId === '-' ? null : nodeId,
      status: toolError ? 'tool_error' : isWrite ? 'figma_updated' : 'figma_inspected',
      error: toolError || null,
      conversationId,
      note: toolError
        ? `Tool Figma error: ${toolError.slice(0, 120)}`
        : isWrite
          ? 'Mutasi Figma dijalankan setelah persetujuan per-aksi.'
          : 'Inspeksi Figma untuk audit/referensi.',
    }

    appendJsonl(entry)

    if (isWrite || toolError || READ_FIGMA_AUDIT_DOC_RE.test(toolName)) {
      appendAuditDocRow({
        timestamp,
        direction: isWrite ? 'Code -> Figma' : 'Figma -> Code',
        tool: toolName,
        target,
        figmaRef: nodeId !== '-' ? `node \`${nodeId}\`` : `file \`${fileKey}\``,
        status: toolError ? 'Error' : isWrite ? 'Figma Updated (Approved)' : 'Inspected',
        note: entry.note,
      })
    }
  }

  return {}
}

function runCliStatus() {
  const figmaMap = readJsonSafe(MAP_PATH)
  if (!figmaMap) {
    console.error('Gagal membaca .agents/figma-map.json')
    process.exit(1)
  }
  const entries = readAuditLogEntries()
  const pending = computePendingCodeSync(entries)

  const pages = figmaMap.pages || []
  const comps = figmaMap.components || []
  const tokens = figmaMap.tokens || []
  const linkedPages = pages.filter((p) => Boolean(p.figmaNodeId)).length
  const linkedComps = comps.filter((c) => Boolean(c.figmaNodeId)).length
  const lastFigmaEvent = [...entries].reverse().find((e) => e.actionType?.startsWith('figma-'))

  console.log('=== WarisMu Figma Audit Status ===')
  console.log(`Status File Figma : ${figmaMap.figma.status}`)
  console.log(`File Key          : ${figmaMap.figma.fileKey || '(belum dibuat - pending_new_file)'}`)
  console.log(`File URL          : ${figmaMap.figma.fileUrl || '-'}`)
  console.log(`Kebijakan Tulis   : ${figmaMap.policy.mode}`)
  console.log(`Halaman Terpetakan: ${pages.length} total (${linkedPages} linked nodeId)`)
  console.log(`Komponen Terpeta  : ${comps.length} total (${linkedComps} linked nodeId)`)
  console.log(`Sumber Token      : ${tokens.length} total`)
  console.log(`Event Log Total   : ${entries.length}`)
  console.log(
    `Aktivitas Figma   : ${lastFigmaEvent ? `${lastFigmaEvent.timestamp} (${lastFigmaEvent.tool} - ${lastFigmaEvent.status})` : 'belum ada'}`
  )
  console.log('')
  if (pending.length === 0) {
    console.log('Antrean Pending Audit Figma: 0 file (bersih).')
  } else {
    console.log(`Antrean Pending Audit Figma (${pending.length} file):`)
    for (const p of pending) {
      console.log(`  - ${p.target} (diubah ${p.timestamp} via ${p.tool})`)
    }
  }
}

function extractTailwindTokens() {
  const twPath = path.join(PROJECT_ROOT, 'tailwind.config.js')
  if (!fs.existsSync(twPath)) return {}
  const src = fs.readFileSync(twPath, 'utf8')
  const matchHex = (group, key) => {
    const groupRe = new RegExp(`${group}\\s*:\\s*\\{([\\s\\S]*?)\\}`, 'm')
    const gm = src.match(groupRe)
    if (!gm) return null
    const keyRe = new RegExp(`['"]?${key}['"]?\\s*:\\s*['"](#[0-9a-fA-F]{3,8})['"]`)
    const km = gm[1].match(keyRe)
    return km ? km[1].toLowerCase() : null
  }
  const matchRoot = (key) => {
    const re = new RegExp(`\\b${key}\\s*:\\s*['"](#[0-9a-fA-F]{3,8})['"]`)
    const m = src.match(re)
    return m ? m[1].toLowerCase() : null
  }
  return {
    'forest-900': matchHex('forest', '900'),
    'forest-800': matchHex('forest', '800'),
    'forest-950': matchHex('forest', '950'),
    'sage-600': matchHex('sage', '600'),
    'sage-100': matchHex('sage', '100'),
    'sage-50': matchHex('sage', '50'),
    canvas: matchRoot('canvas'),
    surface: matchRoot('surface'),
    'ink-900': matchHex('ink', '900'),
    'ink-700': matchHex('ink', '700'),
    'ink-500': matchHex('ink', '500'),
    'dalil-500': matchHex('dalil', '500'),
    danger: matchHex('danger', 'DEFAULT'),
    'danger-soft': matchHex('danger', 'soft'),
  }
}

function extractDesignDocTokens() {
  const docPath = path.join(PROJECT_ROOT, 'docs', 'design', 'DESIGN_SYSTEM.md')
  if (!fs.existsSync(docPath)) return {}
  const src = fs.readFileSync(docPath, 'utf8')
  const matchVar = (cssVar) => {
    const re = new RegExp(`\`${cssVar}\`\\s*\\|\\s*\`(#[0-9a-fA-F]{3,8})\``)
    const m = src.match(re)
    return m ? m[1].toLowerCase() : null
  }
  return {
    'forest-900': matchVar('--color-forest-900'),
    'forest-800': matchVar('--color-forest-800'),
    'forest-950': matchVar('--color-forest-950'),
    'sage-600': matchVar('--color-sage-600'),
    'sage-100': matchVar('--color-sage-100'),
    'sage-50': matchVar('--color-sage-50'),
    canvas: matchVar('--color-bg-canvas'),
    surface: matchVar('--color-surface'),
    'ink-900': matchVar('--color-ink-900'),
    'ink-700': matchVar('--color-ink-700'),
    'ink-500': matchVar('--color-ink-500'),
    'dalil-500': matchVar('--color-dalil-amber'),
    danger: matchVar('--color-danger'),
    'danger-soft': matchVar('--color-danger-bg'),
  }
}

function runCliCheckDrift() {
  const figmaMap = readJsonSafe(MAP_PATH)
  if (!figmaMap) {
    console.error('Gagal membaca .agents/figma-map.json')
    process.exit(1)
  }

  const listVue = (dir) => {
    const abs = path.join(PROJECT_ROOT, dir)
    if (!fs.existsSync(abs)) return []
    return fs
      .readdirSync(abs)
      .filter((f) => f.endsWith('.vue'))
      .map((f) => toPosix(path.join(dir, f)))
      .sort()
  }

  const diskPages = listVue('src/pages')
  const diskComps = listVue('src/components')
  const mappedPages = new Set((figmaMap.pages || []).map((p) => toPosix(p.sourcePath)))
  const mappedComps = new Set((figmaMap.components || []).map((c) => toPosix(c.sourcePath)))

  const unmappedPages = diskPages.filter((f) => !mappedPages.has(f))
  const missingPages = [...mappedPages].filter((f) => !diskPages.includes(f))
  const unmappedComps = diskComps.filter((f) => !mappedComps.has(f))
  const missingComps = [...mappedComps].filter((f) => !diskComps.includes(f))

  console.log('=== WarisMu Local Drift Check ===')
  console.log(`Pages (${diskPages.length} di disk / ${mappedPages.size} di map):`)
  console.log(`  - Belum dipetakan: ${unmappedPages.length ? unmappedPages.join(', ') : 'tidak ada'}`)
  console.log(`  - Hilang di disk : ${missingPages.length ? missingPages.join(', ') : 'tidak ada'}`)
  console.log(`Components (${diskComps.length} di disk / ${mappedComps.size} di map):`)
  console.log(`  - Belum dipetakan: ${unmappedComps.length ? unmappedComps.join(', ') : 'tidak ada'}`)
  console.log(`  - Hilang di disk : ${missingComps.length ? missingComps.join(', ') : 'tidak ada'}`)

  const tw = extractTailwindTokens()
  const doc = extractDesignDocTokens()
  const diffs = []
  for (const key of Object.keys(tw)) {
    if (tw[key] && doc[key] && tw[key] !== doc[key]) {
      diffs.push({ token: key, tailwind: tw[key], designDoc: doc[key] })
    }
  }

  console.log('')
  console.log(`Token Drift (tailwind.config.js vs docs/design/DESIGN_SYSTEM.md): ${diffs.length} selisih`)
  for (const d of diffs) {
    console.log(`  - ${d.token}: tailwind=${d.tailwind} vs DESIGN_SYSTEM.md=${d.designDoc}`)
  }
}

function runCliMarkSynced(argv) {
  const targetArg = argv[0]
  if (!targetArg) {
    console.error('Penggunaan: --mark-synced <relativePath> [--node-id <id>] [--note "<ringkasan>"]')
    process.exit(1)
  }
  const relPath = toRelativeProjectPath(targetArg) || toPosix(targetArg)

  let nodeId = null
  let note = 'Terverifikasi sinkron antara kode dan Figma.'
  for (let i = 1; i < argv.length; i += 1) {
    if (argv[i] === '--node-id' && argv[i + 1]) {
      nodeId = argv[i + 1]
      i += 1
    } else if (argv[i] === '--note' && argv[i + 1]) {
      note = argv[i + 1]
      i += 1
    }
  }

  const timestamp = new Date().toISOString()
  const figmaMap = readJsonSafe(MAP_PATH)
  if (figmaMap) {
    const allGroups = [figmaMap.pages, figmaMap.components, figmaMap.tokens, figmaMap.layout].filter(Boolean)
    for (const group of allGroups) {
      for (const item of group) {
        if (toPosix(item.sourcePath) === relPath) {
          if (nodeId) item.figmaNodeId = nodeId
          item.syncStatus = 'synced'
          item.lastAuditedAt = timestamp
        }
      }
    }
    figmaMap.figma.lastFullSyncAt = figmaMap.figma.lastFullSyncAt || timestamp
    fs.writeFileSync(MAP_PATH, `${JSON.stringify(figmaMap, null, 2)}\n`, 'utf8')
  }

  const entry = {
    timestamp,
    direction: 'bidirectional',
    tool: 'figma-audit-cli',
    target: relPath,
    figmaFileKey: figmaMap?.figma?.fileKey || null,
    figmaNodeId: nodeId,
    status: 'synced',
    error: null,
    note,
  }
  appendJsonl(entry)
  appendAuditDocRow({
    timestamp,
    direction: 'Bidirectional',
    tool: 'figma-audit-cli',
    target: relPath,
    figmaRef: nodeId ? `node \`${nodeId}\`` : '-',
    status: 'Synced',
    note,
  })

  console.log(`Berhasil menandai synced: ${relPath}${nodeId ? ` (node ${nodeId})` : ''}`)
}

async function readStdinText() {
  const chunks = []
  for await (const chunk of process.stdin) {
    chunks.push(chunk)
  }
  return Buffer.concat(chunks).toString('utf8').trim()
}

async function main() {
  const args = process.argv.slice(2)
  if (args[0] === '--status') {
    runCliStatus()
    return
  }
  if (args[0] === '--check-drift') {
    runCliCheckDrift()
    return
  }
  if (args[0] === '--mark-synced') {
    runCliMarkSynced(args.slice(1))
    return
  }

  if (process.stdin.isTTY) {
    console.log('WarisMu Figma Audit Logger (agy CLI hook + utility)')
    console.log('Opsi CLI:')
    console.log('  --status                                     Ringkasan link Figma & antrean pending sync')
    console.log('  --check-drift                                Cek file Vue tak terpetakan & drift token warna')
    console.log('  --mark-synced <path> [--node-id id] [--note] Tandai target sudah terverifikasi sinkron')
    return
  }

  const raw = await readStdinText()
  if (!raw) {
    process.stdout.write('{}\n')
    return
  }

  let payload
  try {
    payload = JSON.parse(raw)
  } catch {
    process.stdout.write('{}\n')
    return
  }

  const eventName = payload?.hookEventName || ''
  let output = {}
  if (eventName === 'SessionStart') {
    output = handleSessionStart(payload)
  } else if (eventName === 'PreToolUse') {
    output = handlePreToolUse(payload)
  } else if (eventName === 'PostToolUse') {
    output = handlePostToolUse(payload)
  }

  process.stdout.write(`${JSON.stringify(output)}\n`)
}

main().catch((err) => {
  // Never crash the agent loop on unexpected hook failure; fail-safe on PreToolUse.
  const fallback = {
    error: String(err?.message || err),
  }
  process.stderr.write(`[figma-audit-logger] ${fallback.error}\n`)
  process.stdout.write('{}\n')
  process.exit(0)
})
