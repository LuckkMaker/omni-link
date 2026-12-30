import { existsSync } from 'fs'
import { join } from 'path'

export type BundledService = 'link' | 'bus' | 'esp' | 'motor'

export interface BackendLocationOptions {
  isDev?: boolean
  resourcesPath?: string
  projectRoot?: string
}

export function backendExecutableName(
  service: string,
  platform: NodeJS.Platform = process.platform
): string {
  return `omni-${service}-backend${platform === 'win32' ? '.exe' : ''}`
}

function findProjectRoot(startDir: string): string {
  let dir = startDir
  for (let i = 0; i < 6; i++) {
    if (existsSync(join(dir, 'package.json'))) return dir
    const parent = join(dir, '..')
    if (parent === dir) break
    dir = parent
  }
  return startDir
}

/**
 * 随应用分发的后端根目录。
 * 生产：<resources>/backends/<service>/omni-<service>-backend.exe
 * 开发：<repo>/build/omni-artifacts/backends/<service>/...
 */
export function bundledBackendsRoot(options: BackendLocationOptions = {}): string {
  const isDev = options.isDev ?? !!process.env.ELECTRON_RENDERER_URL
  if (isDev) {
    const projectRoot = options.projectRoot ?? findProjectRoot(__dirname)
    return join(projectRoot, 'build', 'omni-artifacts', 'backends')
  }
  return join(options.resourcesPath ?? process.resourcesPath, 'backends')
}

export function bundledBackendExecutable(
  service: BundledService,
  options: BackendLocationOptions = {}
): string {
  return join(
    bundledBackendsRoot(options),
    service,
    backendExecutableName(service)
  )
}

export function findBundledBackend(
  service: BundledService,
  options: BackendLocationOptions = {}
): string | null {
  const executable = bundledBackendExecutable(service, options)
  return existsSync(executable) ? executable : null
}

/**
 * link 用户库/Pack 的默认可写目录。不要落在应用安装目录或只读的随包后端里。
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
