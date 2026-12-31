; OMNI Link NSIS hooks.
; 安装包只装应用本体与随应用分发的 resources\backends；不安装/更新 OMNI CLI，
; 也不向 CLI store 登记后端。后端归属与 CLI 生命周期互不影响。

; electron-builder 默认在非静默安装段开头执行 SetDetailsPrint none，进度条上方的
; 状态行因此始终为空。这里按安装阶段更新提示：准备安装 → 检查运行中的 OMNI Link
; → 解压应用文件（带百分比的实时进度，由 scripts/nsis/installSectionDirect.nsh 输出）
; → 完成安装。不打开细节列表，避免改变安装页布局。

!include "LogicLib.nsh"
!include "FileFunc.nsh"
!include "getProcessInfo.nsh"
Var /GLOBAL pid

!ifndef BUILD_UNINSTALLER
  ; 在所有内置安装段之前先给出提示，也覆盖跳过运行中检测的提权安装实例。
  Section "-omni-install-status"
    ${IfNot} ${Silent}
      SetDetailsPrint textonly
      DetailPrint "正在准备安装…"
      ; 恢复 none，避免后续 SetOutPath 等指令自动输出的“输出目录”等内部路径信息
      ; 覆盖安装阶段提示（内置安装段开头也会再设一次 none）。
      SetDetailsPrint none
    ${EndIf}
  SectionEnd
!endif

; 定义 customCheckAppRunning 会替换 electron-builder 内置的运行中应用检测，
; 所以这两个宏约定要一起迁移（参见模板 include/allowOnlyOneInstallerInstance.nsh），
; 这里显式执行同样的检测，并在检测前后输出当前步骤。
!macro customCheckAppRunning
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${Silent}
      SetDetailsPrint textonly
      DetailPrint "正在检查 OMNI Link 是否正在运行…"
    ${EndIf}
  !endif

  !insertmacro IS_POWERSHELL_AVAILABLE
  !insertmacro _CHECK_APP_RUNNING

  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${Silent}
      DetailPrint "正在安装应用文件…"
      ; 解压前先恢复 none；解压期间由 ExtractWithDetails 实时输出进度。
      SetDetailsPrint none
    ${EndIf}
  !endif
!macroend

!macro customInstall
  !ifndef BUILD_UNINSTALLER
    ${IfNot} ${Silent}
      SetDetailsPrint textonly
      DetailPrint "正在完成安装…"
      SetDetailsPrint none
    ${EndIf}
  !endif
!macroend
