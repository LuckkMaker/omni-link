import { mkdtempSync, rmSync, writeFileSync } from 'fs'
import { tmpdir } from 'os'
import { join } from 'path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  cliExecutableCandidates,
  linkBackendDataDir,
  parseManagedLinkBackend,
  withUserBundleHome
} from './cli-backend'

describe('CLI-managed Link backend', () => {
  const tempDirs: string[] = []

  afterEach(() => {
    for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true })
  })

  it('prefers explicit CLI path and deduplicates candidates', () => {
    const home = 'C:\\Users\\test'
    const candidates = cliExecutableCandidates(
      {
        OMNI_CLI_EXE: 'D:\\Tools\\omni.exe',
        LOCALAPPDATA: home,
        PATH: [`${home}\\Programs\\OMNI CLI\\bin`, 'D:\\Tools'].join(';')
      },
      'win32'
    )
    expect(candidates[0]).toBe('D:\\Tools\\omni.exe')
    expect(candidates.filter((item) => item === 'D:\\Tools\\omni.exe')).toHaveLength(1)
    expect(candidates).toContain(`${home}\\Programs\\OMNI CLI\\bin\\omni.exe`)
  })

  it('finds only existing executable in PATH', () => {
    const dir = mkdtempSync(join(tmpdir(), 'omni-cli-path-'))
    tempDirs.push(dir)
    writeFileSync(join(dir, 'omni'), '')
    const candidates = cliExecutableCandidates({ PATH: dir }, 'linux')
    expect(candidates).toContain(join(dir, 'omni'))
  })

  it('accepts only link protocol 2 resolve JSON', () => {
    const valid = JSON.stringify({
      service: 'link',
      version: '1.0.1',
      protocol: 2,
      executable: 'C:\\Omni\\omni-link-backend.exe',
      bundlePath: 'C:\\Bundles\\link\\1.0.1',
      sha256: 'a'.repeat(64)
    })
    const parsed = parseManagedLinkBackend(valid)
    expect(parsed?.version).toBe('1.0.1')
    expect(parsed?.executable).toContain('omni-link-backend.exe')
    expect(parseManagedLinkBackend('not-json')).toBeNull()
    expect(
      parseManagedLinkBackend(valid.replace('"service":"link"', '"service":"bus"'))
    ).toBeNull()
    expect(
      parseManagedLinkBackend(valid.replace('"protocol":2', '"protocol":1'))
    ).toBeNull()
    expect(
      parseManagedLinkBackend(valid.replace(/"executable":"[^"]+"/, '"executable":""'))
    ).toBeNull()
  })

  it('keeps link user data outside the shared bundle store', () => {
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

  it('falls back to the user-level OMNI_BACKEND_HOME without overriding an explicit value', () => {
    const base = { PATH: 'C:\\Tools' }
    expect(withUserBundleHome(base, () => 'D:\\OMNI_WK\\backend')).toEqual({
      PATH: 'C:\\Tools',
      OMNI_BACKEND_HOME: 'D:\\OMNI_WK\\backend'
    })
    expect(
      withUserBundleHome(
        { ...base, OMNI_BACKEND_HOME: 'E:\\explicit\\backend' },
        () => 'D:\\OMNI_WK\\backend'
      )
    ).toEqual({ ...base, OMNI_BACKEND_HOME: 'E:\\explicit\\backend' })
    expect(withUserBundleHome(base, () => null)).toEqual(base)
  })
})
