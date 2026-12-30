import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  backendExecutableName,
  bundledBackendExecutable,
  bundledBackendsRoot,
  findBundledBackend,
  linkBackendDataDir
} from './backend-runtime'

describe('bundled backend runtime', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('resolves production backends inside resources/backends by service', () => {
    const options = { isDev: false, resourcesPath: 'C:\\Program Files\\OMNI Link\\resources' }
    expect(bundledBackendsRoot(options)).toBe(
      'C:\\Program Files\\OMNI Link\\resources\\backends'
    )
    expect(
      bundledBackendExecutable('esp', options)
    ).toBe(
      'C:\\Program Files\\OMNI Link\\resources\\backends\\esp\\' +
        backendExecutableName('esp', 'win32')
    )
  })

  it('resolves development backends inside the repo staged artifacts', () => {
    const root = mkdtempSync(join(tmpdir(), 'omni-backend-runtime-'))
    tempDirs.push(root)
    const execDir = join(root, 'build', 'omni-artifacts', 'backends', 'bus')
    mkdirSync(execDir, { recursive: true })
    writeFileSync(join(execDir, backendExecutableName('bus')), '')
    expect(findBundledBackend('bus', { isDev: true, projectRoot: root })).toBe(
      join(execDir, backendExecutableName('bus'))
    )
    expect(findBundledBackend('motor', { isDev: true, projectRoot: root })).toBeNull()
  })

  it('keeps link user data outside the read-only bundled backend', () => {
    expect(
      linkBackendDataDir({ LOCALAPPDATA: 'C:\\Users\\test' }, 'win32')
    ).toBe('C:\\Users\\test\\omni-link\\data')
    expect(
      linkBackendDataDir(
        { LOCALAPPDATA: 'C:\\Users\\test', OMNI_STATE_DIR: 'D:\\omni-state' },
        'win32'
      )
    ).toBe('D:\\omni-state\\data')
    expect(
      linkBackendDataDir(
        { OMNI_DATA_DIR: 'E:\\my-data', LOCALAPPDATA: 'C:\\Users\\test' },
        'win32'
      )
    ).toBe('E:\\my-data')
  })
})
