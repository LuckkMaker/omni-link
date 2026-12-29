import { execFile, execFileSync } from 'child_process'
import { existsSync } from 'fs'
import { delimiter, join } from 'path'

/** CLI `backend resolve <service> --json` 的最小契约（字段由 CLI 0.70.0+ 固定）。 */
export interface ManagedBackend {
  service: string
  executable: string
  version: string
  protocol: number
  bundlePath: string
  sha256: string
}

function runCommand(
  file: string,
  args: string[],
  timeout: number,
  env: NodeJS.ProcessEnv = process.env
): Promise<{ stdout: string }> {
  return new Promise((resolve, reject) => {
    execFile(
      file,
      args,
      { encoding: 'utf8', timeout, windowsHide: true, maxBuffer: 1024 * 1024, env },
      (error, stdout) => {
        if (error) {
          reject(error)
          return
        }
        resolve({ stdout: String(stdout) })
      }
    )
  })
}

let cachedUserBundleHome: string | null | undefined

function userBundleHome(): string | null {
  if (cachedUserBundleHome !== undefined) return cachedUserBundleHome
  if (process.platform !== 'win32') {
    cachedUserBundleHome = null
    return null
  }
  try {
    const output = execFileSync(
      'reg',
      ['query', 'HKCU\\Environment', '/v', 'OMNI_BACKEND_HOME'],
      { encoding: 'utf8', windowsHide: true, timeout: 2000 }
    )
    const match = output.match(/OMNI_BACKEND_HOME\s+REG_(?:SZ|EXPAND_SZ)\s+(.+)/i)
    cachedUserBundleHome = match ? match[1].trim() : null
  } catch {
    cachedUserBundleHome = null
  }
  return cachedUserBundleHome
}

/**
 * A process launched before the user-level environment changed (or without
 * Explorer's environment) still needs to honour OMNI_BACKEND_HOME. Explicit
 * values always win; otherwise fall back to HKCU\Environment once.
 */
export function withUserBundleHome(
  env: NodeJS.ProcessEnv,
  lookup: () => string | null = userBundleHome
): NodeJS.ProcessEnv {
  if (env.OMNI_BACKEND_HOME) return env
  const fallback = lookup()
  return fallback ? { ...env, OMNI_BACKEND_HOME: fallback } : env
}

export function applyUserBundleHomeToProcess(): void {
  const resolved = withUserBundleHome(process.env)
  if (resolved !== process.env && resolved.OMNI_BACKEND_HOME) {
    process.env.OMNI_BACKEND_HOME = resolved.OMNI_BACKEND_HOME
  }
}

/** 按固定候选顺序给出 omni 可执行文件路径（不包括注册表查询；便于跨平台单测）。 */
export function cliExecutableCandidates(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): string[] {
  const candidates: string[] = []
  const seen = new Set<string>()
  const add = (value: string | undefined): void => {
    if (!value) return
    const normalized = value.replace(/^"(.*)"$/, '$1')
    const key = platform === 'win32' ? normalized.toLowerCase() : normalized
    if (seen.has(key)) return
    seen.add(key)
    candidates.push(normalized)
  }

  add(env.OMNI_CLI_EXE)
  if (platform === 'win32') {
    if (env.LOCALAPPDATA) {
      add(join(env.LOCALAPPDATA, 'Programs', 'OMNI CLI', 'bin', 'omni.exe'))
    }
    const names = ['omni.exe', 'omni.cmd', 'omni.bat']
    for (const entry of (env.PATH ?? env.Path ?? '').split(delimiter)) {
      for (const name of names) add(entry ? join(entry.replace(/^"(.*)"$/, '$1'), name) : '')
    }
  } else {
    for (const entry of (env.PATH ?? '').split(delimiter)) {
      if (entry) add(join(entry, 'omni'))
    }
  }
  return candidates
}

async function registryCliExecutable(): Promise<string[]> {
  if (process.platform !== 'win32') return []
  try {
    const { stdout } = await runCommand(
      'reg',
      ['query', 'HKCU\\Software\\OMNI\\CLI', '/v', 'InstallDir'],
      3000
    )
    const match = stdout.match(/InstallDir\s+REG_\w+\s+(.+)\r?\n/i)
    const dir = match?.[1]?.trim()
    return dir ? [join(dir, 'bin', 'omni.exe')] : []
  } catch {
    return []
  }
}

export async function findCliExecutable(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): Promise<string | null> {
  const candidates = cliExecutableCandidates(env, platform)
  // 用户明确指定时只认它，避免测试/便携部署被机器上另一份 CLI 干扰。
  if (env.OMNI_CLI_EXE) {
    return existsSync(candidates[0]) ? candidates[0] : null
  }
  for (const candidate of candidates) {
    if (existsSync(candidate)) return candidate
  }
  if (platform === 'win32') {
    for (const candidate of await registryCliExecutable()) {
      if (existsSync(candidate)) return candidate
    }
  }
  return null
}

/**
 * link 用户库/Pack 的可写目录，与 CLI `settings.backend_data_dir('link')` 对齐。
 * 绝不能落在 CLI 管理的版本化 bundle 目录里，也不要覆盖用户显式的 OMNI_DATA_DIR。
 */
export function linkBackendDataDir(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): string | null {
  if (env.OMNI_DATA_DIR) return env.OMNI_DATA_DIR
  let stateRoot = env.OMNI_STATE_DIR
  if (!stateRoot) {
    if (platform === 'win32') {
      const base = env.LOCALAPPDATA || env.USERPROFILE
      if (base) stateRoot = join(base, 'omni-link')
    } else {
      const base = env.XDG_STATE_HOME || (env.HOME ? join(env.HOME, '.local', 'state') : '')
      if (base) stateRoot = join(base, 'omni-link')
    }
  }
  return stateRoot ? join(stateRoot, 'data') : null
}

/** 解析 CLI JSON；不合法、服务不符或协议不符都返回 null（调用方回退私有后端）。 */
export function parseManagedBackend(
  output: string,
  service: string,
  protocol: number
): ManagedBackend | null {
  let value: unknown
  try {
    value = JSON.parse(output.trim())
  } catch {
    return null
  }
  if (!value || typeof value !== 'object') return null
  const obj = value as Record<string, unknown>
  if (obj.service !== service || obj.protocol !== protocol) return null
  if (typeof obj.executable !== 'string' || !obj.executable) return null
  if (typeof obj.version !== 'string' || typeof obj.bundlePath !== 'string') return null
  if (typeof obj.sha256 !== 'string') return null
  return {
    service,
    executable: obj.executable,
    version: obj.version,
    protocol: obj.protocol,
    bundlePath: obj.bundlePath,
    sha256: obj.sha256
  }
}

export function parseManagedLinkBackend(output: string): ManagedBackend | null {
  return parseManagedBackend(output, 'link', 2)
}

/**
 * 通过 OMNI CLI 解析它管理的一个服务 bundle。
 * 任何失败（未装 CLI、旧 CLI 不支持命令、无匹配 bundle、输出不合法）都返回 null，
 * 由调用方回退到随包 backend；这里不抛异常，不阻止 GUI 启动。
 */
export async function resolveManagedBackend(
  service: string,
  protocol: number,
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): Promise<ManagedBackend | null> {
  const effectiveEnv = withUserBundleHome(env)
  const cli = await findCliExecutable(effectiveEnv, platform)
  if (!cli) return null
  try {
    const { stdout } = await runCommand(
      cli,
      ['backend', 'resolve', service, '--protocol', String(protocol), '--json'],
      10000,
      effectiveEnv
    )
    const resolved = parseManagedBackend(stdout, service, protocol)
    if (!resolved || !existsSync(resolved.executable)) {
      console.warn(
        `[PythonBridge] OMNI CLI 未返回可用的 ${service} bundle，回退随包后端`
      )
      return null
    }
    return resolved
  } catch (error) {
    console.warn(
      '[PythonBridge] OMNI CLI resolve 失败，回退随包后端:',
      error instanceof Error ? error.message : String(error)
    )
    return null
  }
}

export function resolveManagedLinkBackend(
  env: NodeJS.ProcessEnv = process.env,
  platform: NodeJS.Platform = process.platform
): Promise<ManagedBackend | null> {
  return resolveManagedBackend('link', 2, env, platform)
}
