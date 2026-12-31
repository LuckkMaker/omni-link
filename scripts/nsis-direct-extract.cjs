// 打包前对 electron-builder 26.18 做的两处 NSIS 定制：
//   1. 把模板的 installSection.nsh 换成 scripts/nsis/installSectionDirect.nsh：
//      原模板先把 app-64.7z 解到 $PLUGINSDIR\7z-out，再用 CopyFiles 复制进安装目录
//      （整包写两遍、删一遍，耗时接近翻倍）；替换后用 nsis7z 直接解到 $INSTDIR
//      （仍保留 7z/LZMA 包体），并带解压进度与产物校验。
//   2. 覆盖安装器/卸载器的 FileDescription：electron-builder 默认用 package.json 的
//      description（“一站式嵌入式工作平台”）作为它，任务管理器会把它显示成进程名。
//      这里只把安装器显示为“OMNI Link 安装程序”、卸载器显示为“OMNI Link 卸载程序”，
//      不改应用本体与 package.json description。
//
// 这是对 electron-builder 内部模板的最小替换：只动一个文件，且严格校验版本与
// 原始文件哈希；升级 electron-builder 后若模板变化会在打包开始时直接报错，
// 提示对照上游同步 scripts/nsis/installSectionDirect.nsh 后再更新下面的基线。

const crypto = require('node:crypto')
const fs = require('node:fs')
const path = require('node:path')

const SUPPORTED_VERSION = '26.18.0'
const UPSTREAM_SHA256 = '74c4dbb4163cdd90ca4850b75d304e916235c882d6af7b5cdad63bffbc977072'
const REPLACEMENT_PATH = path.resolve(__dirname, 'nsis', 'installSectionDirect.nsh')
const INSTALLER_DESCRIPTION = 'OMNI Link 安装程序'
const UNINSTALLER_DESCRIPTION = 'OMNI Link 卸载程序'

let isVersionInfoPatched = false

function sha256(text) {
  return crypto.createHash('sha256').update(text).digest('hex')
}

function patchNsisVersionInfo(appBuilderLibDir) {
  if (isVersionInfoPatched) {
    return
  }
  const { NsisTarget } = require(path.join(appBuilderLibDir, 'out', 'targets', 'nsis', 'NsisTarget.js'))
  const originalExecuteMakensis = NsisTarget.prototype.executeMakensis
  NsisTarget.prototype.executeMakensis = function executeMakensis(defines, commands, script, opts) {
    // electron-builder 编译卸载器时会传入 BUILD_UNINSTALLER；安装器没有这个 define。
    // 不能只看 computeVersionKey(short)：0.5.21 这类版本 shortVersion 为 null，
    // 卸载器也会走 short=false 的分支。
    const isUninstaller = Object.prototype.hasOwnProperty.call(defines, 'BUILD_UNINSTALLER')
    if (Array.isArray(commands.VIAddVersionKey)) {
      const description = isUninstaller ? UNINSTALLER_DESCRIPTION : INSTALLER_DESCRIPTION
      // commandsUninstaller 可能与 commands 共享数组，这里必须返回新数组而不是原地修改。
      commands.VIAddVersionKey = commands.VIAddVersionKey.map(key =>
        key.replace(/(FileDescription ")[^"]*(")/, `$1${description}$2`)
      )
    }
    return originalExecuteMakensis.call(this, defines, commands, script, opts)
  }
  isVersionInfoPatched = true
}

module.exports = async function patchNsisDirectExtract(context) {
  if (context.electronPlatformName !== 'win32') {
    return
  }
  if (!context.targets.some(target => target.name === 'nsis')) {
    return
  }

  const appBuilderLibDir = path.dirname(require.resolve('app-builder-lib/package.json'))
  const version = JSON.parse(fs.readFileSync(path.join(appBuilderLibDir, 'package.json'), 'utf8')).version
  if (version !== SUPPORTED_VERSION) {
    throw new Error(
      `NSIS 直接解压补丁基于 electron-builder ${SUPPORTED_VERSION}，当前为 ${version}。` +
        '请对照上游 templates/nsis/installSection.nsh 与 installSectionDirect.nsh，' +
        '同步后更新 scripts/nsis-direct-extract.cjs 中的版本与哈希基线。'
    )
  }

  patchNsisVersionInfo(appBuilderLibDir)

  const templatePath = path.join(appBuilderLibDir, 'templates', 'nsis', 'installSection.nsh')
  const current = fs.readFileSync(templatePath, 'utf8')
  const replacement = fs.readFileSync(REPLACEMENT_PATH, 'utf8')

  if (current === replacement) {
    return
  }
  // 之前构建留下的旧版补丁：直接换成当前版本，便于迭代 installSectionDirect.nsh。
  const isOurPatch = current.includes('OMNI_LINK_DIRECT_EXTRACT_PATCH')
  if (!isOurPatch && sha256(current) !== UPSTREAM_SHA256) {
    throw new Error(
      `electron-builder ${version} 的 NSIS installSection.nsh 与补丁基线不一致：${templatePath}。` +
        '请对照上游同步 scripts/nsis/installSectionDirect.nsh 后，' +
        '更新 scripts/nsis-direct-extract.cjs 中的哈希基线。'
    )
  }

  fs.writeFileSync(templatePath, replacement)
  console.log('[nsis-direct-extract] 已启用：应用包直接解压到安装目录（不再解到临时目录后复制）')
}
