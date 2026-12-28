; OMNI Link NSIS 自定义安装钩子（electron-builder nsis.include）
;
; 功能：
;   1. 「安装组件」页：分别检测三个组件及已安装版本：
;        · OMNI Link 主体（安装在 $INSTDIR，必装；已安装版本更高时拒绝降级）
;        · Python 后端（随 OMNI Link 安装；已安装 >= 本次时默认保留，可手动勾选覆盖）
;        · OMNI CLI（独立目录，可安装/覆盖/保留/跳过；已安装 >= 本次时默认保留）
;   2. 安装流程（全部在主安装程序的同一个进度页/细节页内完成，子进程均静默运行）：
;        [1/4] 检测到旧版 OMNI Link 时，先执行其原卸载程序卸载
;        [2/4] 需要安装 OMNI CLI 且检测到旧版时，先执行 OMNI CLI 原卸载程序卸载
;        [3/4] 安装新版 OMNI Link（主安装段解压）
;        [4/4] 需要安装 OMNI CLI 时，调用内嵌的 OMNI CLI 独立安装包静默安装
;              到 OMNI CLI 自己的安装目录，并加入当前用户 PATH
;   3. 安装进度页默认展开安装细节（ShowInstDetails show），前置日志段在整个解压
;      之前输出步骤日志，解压后由 customInstall 输出剩余步骤及结果。
;
; 版本号来源：
;   · 本次版本由 build.ps1 生成 build/backend-version.nsh、build/omni-cli-version.nsh
;   · 已安装后端优先读取 resources\python\backend-manifest.ini（仅 service=link 有效），
;     只有旧安装没有该清单时才回退 resources\python\backend-version.txt
;   · 已安装 OMNI Link / OMNI CLI 版本读取卸载注册表 DisplayVersion

!include "${BUILD_RESOURCES_DIR}\backend-version.nsh"
!include "${BUILD_RESOURCES_DIR}\omni-cli-version.nsh"
!include "WinMessages.nsh"
!include "LogicLib.nsh"
!include "WordFunc.nsh"

!ifndef BUILD_UNINSTALLER
  !include "nsDialogs.nsh"

  Var /GLOBAL OmniDialog
  Var /GLOBAL OmniBoldFont
  Var /GLOBAL OmniBackendCheck
  Var /GLOBAL OmniCliCheck
  Var /GLOBAL OmniOldLinkDir
  Var /GLOBAL OmniOldLinkVersion
  Var /GLOBAL OmniOldLinkAllUsers
  Var /GLOBAL OmniOldBackendVersion
  Var /GLOBAL OmniOldBackendHash
  Var /GLOBAL OmniOldCliDir
  Var /GLOBAL OmniOldCliVersion
  Var /GLOBAL OmniCliTargetDir
  Var /GLOBAL OmniHasOldBackend
  Var /GLOBAL OmniKeepBackend
  Var /GLOBAL OmniCliAction
  Var /GLOBAL OmniDefaultKeepBackend
  Var /GLOBAL OmniDefaultKeepCli
  Var /GLOBAL OmniBackupDir
  Var /GLOBAL OmniMainOldText
  Var /GLOBAL OmniBackendOldText
  Var /GLOBAL OmniCliOldText
  Var /GLOBAL OmniBackendCheckText
  Var /GLOBAL OmniCliCheckText

  ; 以下辅助逻辑用宏而不是 Function：NSIS 进度条按已执行指令位置计算，
  ; 在安装段中 Call 定义在前面的函数会跳到更早的指令位置，导致进度条回退
  !macro OmniReadVersionFile
    Exch $R0
    Push $R1
    Push $R2
    StrCpy $R2 ""
    ClearErrors
    FileOpen $R1 "$R0" r
    ${IfNot} ${Errors}
      FileRead $R1 $R2
      FileClose $R1
      ${Do}
        StrLen $R1 $R2
        ${If} $R1 == 0
          ${ExitDo}
        ${EndIf}
        StrCpy $R1 $R2 1 -1
        ${If} $R1 == "$\r"
        ${OrIf} $R1 == "$\n"
        ${OrIf} $R1 == " "
        ${OrIf} $R1 == "$\t"
          StrCpy $R2 $R2 -1
        ${Else}
          ${ExitDo}
        ${EndIf}
      ${Loop}
    ${EndIf}
    StrCpy $R0 $R2
    Pop $R2
    Pop $R1
    Exch $R0
  !macroend

  ; 判断字符串是否为可解析的数字点分版本号（至少一段数字，可多段点分）。
  ; 栈顶入参，栈顶返回 "1"（可解析）或 "0"（不可解析，如“未记录”），
  ; 避免把脏版本号交给 VersionCompare 得出错误结论。
  !macro OmniIsParseableVersion
    Exch $R0
    Push $R1
    Push $R2
    Push $R3
    Push $R4
    Push $R5
    StrCpy $R3 "1"
    StrLen $R5 $R0
    ${If} $R5 == 0
      StrCpy $R3 "0"
    ${Else}
      StrCpy $R2 0
      ${Do}
        StrCpy $R1 $R0 1 $R2
        ${If} $R1 == ""
          ${ExitDo}
        ${EndIf}
        ${If} $R1 == "0"
        ${OrIf} $R1 == "1"
        ${OrIf} $R1 == "2"
        ${OrIf} $R1 == "3"
        ${OrIf} $R1 == "4"
        ${OrIf} $R1 == "5"
        ${OrIf} $R1 == "6"
        ${OrIf} $R1 == "7"
        ${OrIf} $R1 == "8"
        ${OrIf} $R1 == "9"
          ; 合法数字字符
        ${ElseIf} $R1 == "."
          ; 点不能在开头/结尾，且后面必须紧跟数字（排除连续点）
          IntOp $R4 $R2 + 1
          ${If} $R2 == 0
          ${OrIf} $R4 >= $R5
            StrCpy $R3 "0"
            ${ExitDo}
          ${EndIf}
          StrCpy $R1 $R0 1 $R4
          ${If} $R1 == "0"
          ${OrIf} $R1 == "1"
          ${OrIf} $R1 == "2"
          ${OrIf} $R1 == "3"
          ${OrIf} $R1 == "4"
          ${OrIf} $R1 == "5"
          ${OrIf} $R1 == "6"
          ${OrIf} $R1 == "7"
          ${OrIf} $R1 == "8"
          ${OrIf} $R1 == "9"
            ; 点后为数字，合法
          ${Else}
            StrCpy $R3 "0"
            ${ExitDo}
          ${EndIf}
        ${Else}
          StrCpy $R3 "0"
          ${ExitDo}
        ${EndIf}
        IntOp $R2 $R2 + 1
      ${Loop}
    ${EndIf}
    StrCpy $R0 $R3
    Pop $R5
    Pop $R4
    Pop $R3
    Pop $R2
    Pop $R1
    Exch $R0
  !macroend

  ; 后端默认保护：已安装版本 >= 本次版本时默认保留（同版本无论 hash 是否一致），
  ; 旧版本或无可解析版本记录时默认覆盖。
  !macro OmniComputeBackendDefault
    StrCpy $OmniDefaultKeepBackend "0"
    ${If} $OmniHasOldBackend == "1"
      Push "$OmniOldBackendVersion"
      !insertmacro OmniIsParseableVersion
      Pop $R0
      ${If} $R0 == "1"
        Push "${OMNI_BACKEND_VERSION}"
        !insertmacro OmniIsParseableVersion
        Pop $R1
        ${If} $R1 == "1"
          ; WordFunc VersionCompare: 0=相等, 1=第一个更新, 2=第二个更新
          ${VersionCompare} "$OmniOldBackendVersion" "${OMNI_BACKEND_VERSION}" $R0
          ${If} $R0 == 0
          ${OrIf} $R0 == 1
            StrCpy $OmniDefaultKeepBackend "1"
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !macroend

  ; CLI 默认保护：已安装版本 >= 打包内版本时默认保留；旧版本或不可解析版本
  ; （如“未记录”）按旧版本处理，默认覆盖。
  !macro OmniComputeCliDefault
    StrCpy $OmniDefaultKeepCli "0"
    ${If} $OmniOldCliDir != ""
      Push "$OmniOldCliVersion"
      !insertmacro OmniIsParseableVersion
      Pop $R0
      ${If} $R0 == "1"
        Push "${OMNI_CLI_VERSION}"
        !insertmacro OmniIsParseableVersion
        Pop $R1
        ${If} $R1 == "1"
          ${VersionCompare} "$OmniOldCliVersion" "${OMNI_CLI_VERSION}" $R0
          ${If} $R0 == 0
          ${OrIf} $R0 == 1
            StrCpy $OmniDefaultKeepCli "1"
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !macroend

  ; 禁止旧安装包把更高版本的 OMNI Link（含随包后端）降级；版本不可解析则跳过。
  ; 交互式与静默安装都会在前置段调用。
  !macro OmniCheckAppDowngrade
    ${If} $OmniOldLinkDir != ""
      Push "$OmniOldLinkVersion"
      !insertmacro OmniIsParseableVersion
      Pop $R0
      ${If} $R0 == "1"
        Push "${VERSION}"
        !insertmacro OmniIsParseableVersion
        Pop $R1
        ${If} $R1 == "1"
          ${VersionCompare} "$OmniOldLinkVersion" "${VERSION}" $R0
          ${If} $R0 == 1
            MessageBox MB_OK|MB_ICONSTOP "已安装的 OMNI Link 版本 v$OmniOldLinkVersion 高于当前安装包版本 v${VERSION}，不允许降级安装。请使用更新的安装包。" /SD IDOK
            Abort
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}
  !macroend

  ; 分别从各自注册表/安装目录检测已安装的 OMNI Link 与 OMNI CLI
  !macro OmniDetectComponents
    StrCpy $OmniOldLinkDir ""
    StrCpy $OmniOldLinkVersion ""
    StrCpy $OmniOldLinkAllUsers "0"
    StrCpy $OmniOldBackendVersion ""
    StrCpy $OmniOldBackendHash ""
    StrCpy $OmniHasOldBackend "0"
    StrCpy $OmniOldCliDir ""
    StrCpy $OmniOldCliVersion ""
    StrCpy $OmniDefaultKeepBackend "0"
    StrCpy $OmniDefaultKeepCli "0"

    ; ── OMNI Link：安装目录/版本在自身注册表项（兼容按用户 HKCU 与所有用户 HKLM）──
    ReadRegStr $0 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "InstallLocation"
    ReadRegStr $1 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
    ${If} $0 == ""
      ; 当前安装上下文里没有时，回退检查所有用户（HKLM）再检查当前用户（HKCU）
      ReadRegStr $0 HKLM "${INSTALL_REGISTRY_KEY}" "InstallLocation"
      ReadRegStr $1 HKLM "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${If} $0 != ""
        StrCpy $OmniOldLinkAllUsers "1"
      ${Else}
        ReadRegStr $0 HKCU "${INSTALL_REGISTRY_KEY}" "InstallLocation"
        ReadRegStr $1 HKCU "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
      ${EndIf}
    ${Else}
      ; 判断命中的是 HKLM 还是 HKCU，决定旧卸载程序使用 /allusers 还是 /currentuser
      ReadRegStr $2 HKLM "${INSTALL_REGISTRY_KEY}" "InstallLocation"
      ${If} $2 != ""
      ${AndIf} $2 == $0
        StrCpy $OmniOldLinkAllUsers "1"
      ${EndIf}
    ${EndIf}
    ${If} $0 != ""
      ${If} ${FileExists} "$0\${UNINSTALL_FILENAME}"
      ${OrIf} ${FileExists} "$0\${APP_EXECUTABLE_FILENAME}"
        StrCpy $OmniOldLinkDir $0
        ${If} $1 == ""
          StrCpy $OmniOldLinkVersion "未记录"
        ${Else}
          StrCpy $OmniOldLinkVersion $1
        ${EndIf}
        ${If} ${FileExists} "$OmniOldLinkDir\resources\python\omni-link-backend.exe"
          ${If} ${FileExists} "$OmniOldLinkDir\resources\python\backend-manifest.ini"
            ; 有清单时只认 [backend] service=link；service 不符不回退旧文本记录
            ReadINIStr $2 "$OmniOldLinkDir\resources\python\backend-manifest.ini" "backend" "service"
            ${If} $2 == "link"
              ReadINIStr $3 "$OmniOldLinkDir\resources\python\backend-manifest.ini" "backend" "version"
              ReadINIStr $4 "$OmniOldLinkDir\resources\python\backend-manifest.ini" "backend" "sha256"
              ${If} $3 != ""
                StrCpy $OmniOldBackendVersion $3
              ${Else}
                StrCpy $OmniOldBackendVersion "未记录"
              ${EndIf}
              StrCpy $OmniOldBackendHash $4
            ${EndIf}
          ${Else}
            ; 旧安装兼容：只有 manifest 不存在时才读 backend-version.txt
            Push "$OmniOldLinkDir\resources\python\backend-version.txt"
            !insertmacro OmniReadVersionFile
            Pop $OmniOldBackendVersion
            ${If} $OmniOldBackendVersion == ""
              StrCpy $OmniOldBackendVersion "未记录"
            ${EndIf}
          ${EndIf}
          ${If} $OmniOldBackendVersion != ""
            StrCpy $OmniHasOldBackend "1"
          ${EndIf}
        ${EndIf}
      ${EndIf}
    ${EndIf}

    ; ── OMNI CLI：使用自己的安装目录（%LOCALAPPDATA%\Programs\OMNI CLI 或自定义）──
    ReadRegStr $0 HKCU "Software\OMNI\CLI" "InstallDir"
    ${If} $0 == ""
      ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OMNI CLI" "InstallLocation"
    ${EndIf}
    ${If} $0 == ""
      ${If} ${FileExists} "$LOCALAPPDATA\Programs\OMNI CLI\bin\omni.exe"
        StrCpy $0 "$LOCALAPPDATA\Programs\OMNI CLI"
      ${EndIf}
    ${EndIf}
    ${If} $0 != ""
    ${AndIf} ${FileExists} "$0\bin\omni.exe"
      StrCpy $OmniOldCliDir $0
      ReadRegStr $1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OMNI CLI" "DisplayVersion"
      ${If} $1 == ""
        StrCpy $OmniOldCliVersion "未记录"
      ${Else}
        StrCpy $OmniOldCliVersion $1
      ${EndIf}
    ${EndIf}

    ; 安装/重装 CLI 的目标目录：已安装则沿用原目录，否则用 CLI 安装包默认目录
    ${If} $OmniOldCliDir != ""
      StrCpy $OmniCliTargetDir $OmniOldCliDir
    ${Else}
      StrCpy $OmniCliTargetDir "$LOCALAPPDATA\Programs\OMNI CLI"
    ${EndIf}

    ; 交互式默认勾选状态与静默安装共用同一保护策略
    !insertmacro OmniComputeBackendDefault
    !insertmacro OmniComputeCliDefault
  !macroend

  ; 结束旧版 OMNI Link 主进程与后端进程：应用退出后后端可能仍在运行并占用文件，
  ; 不先结束会导致旧卸载程序卸载失败（安装时提示无法关闭）
  !macro OmniStopLinkProcesses
    Push $0
    Push $1
    nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /T /IM "${APP_EXECUTABLE_FILENAME}"'
    Pop $0
    Pop $1
    nsExec::ExecToStack '"$SYSDIR\taskkill.exe" /F /T /IM "omni-link-backend.exe"'
    Pop $0
    Pop $1
    Sleep 400
    Pop $1
    Pop $0
  !macroend
!endif

; customHeader 在 MUI2 / common.nsh 之后展开，这里放全局设置与页面函数
!macro customHeader
  !ifndef BUILD_UNINSTALLER
    ShowInstDetails show

    Function OmniComponentsPageCreate
      !insertmacro MUI_HEADER_TEXT "安装组件" "选择要安装的组件"

      !insertmacro OmniDetectComponents
      StrCpy $OmniKeepBackend "0"
      StrCpy $OmniCliAction "install"

      CreateFont $OmniBoldFont "$(^Font)" "$(^FontSize)" "700"

      ${If} $OmniOldLinkDir != ""
        StrCpy $OmniMainOldText "已安装 v$OmniOldLinkVersion"
      ${Else}
        StrCpy $OmniMainOldText "未安装"
      ${EndIf}

      ${If} $OmniHasOldBackend == "1"
        StrCpy $OmniBackendOldText "已安装 v$OmniOldBackendVersion"
      ${Else}
        StrCpy $OmniBackendOldText "未安装"
      ${EndIf}

      ${If} $OmniOldCliDir != ""
        StrCpy $OmniCliOldText "已安装 v$OmniOldCliVersion"
      ${Else}
        StrCpy $OmniCliOldText "未安装"
      ${EndIf}

      ${If} $OmniHasOldBackend == "1"
        ${If} $OmniDefaultKeepBackend == "1"
          StrCpy $OmniBackendCheckText "覆盖安装（默认保留）"
        ${Else}
          StrCpy $OmniBackendCheckText "覆盖安装（默认覆盖）"
        ${EndIf}
      ${Else}
        StrCpy $OmniBackendCheckText "安装（必需）"
      ${EndIf}
      ${If} $OmniOldCliDir != ""
        ${If} $OmniDefaultKeepCli == "1"
          StrCpy $OmniCliCheckText "覆盖安装（默认保留）"
        ${Else}
          StrCpy $OmniCliCheckText "覆盖安装（默认覆盖）"
        ${EndIf}
      ${Else}
        StrCpy $OmniCliCheckText "安装（可选）"
      ${EndIf}

      nsDialogs::Create 1018
      Pop $OmniDialog
      ${If} $OmniDialog == error
        Abort
      ${EndIf}

      ; ── 行 1：OMNI Link 主体 ──
      ${NSD_CreateLabel} 4u 3u 50% 12u "OMNI Link 主体"
      Pop $0
      SendMessage $0 ${WM_SETFONT} $OmniBoldFont 1

      ${NSD_CreateLabel} 54% 3u 44% 12u "本次 v${VERSION}"
      Pop $0
      SetCtlColors $0 "0x6B6B6B" "transparent"

      ${NSD_CreateLabel} 54% 15u 44% 12u "$OmniMainOldText"
      Pop $0
      SetCtlColors $0 "0x6B6B6B" "transparent"

      ${NSD_CreateCheckBox} 4u 14u 50% 12u "覆盖安装（必需）"
      Pop $0
      ${NSD_Check} $0
      EnableWindow $0 0

      ${NSD_CreateHLine} 4u 30u 92% 1u ""
      Pop $0

      ; ── 行 2：Python 后端 ──
      ${NSD_CreateLabel} 4u 35u 50% 12u "Python 后端"
      Pop $0
      SendMessage $0 ${WM_SETFONT} $OmniBoldFont 1

      ${NSD_CreateLabel} 54% 35u 44% 12u "本次 v${OMNI_BACKEND_VERSION}"
      Pop $0
      SetCtlColors $0 "0x6B6B6B" "transparent"

      ${NSD_CreateLabel} 54% 47u 44% 12u "$OmniBackendOldText"
      Pop $0
      SetCtlColors $0 "0x6B6B6B" "transparent"

      ${NSD_CreateCheckBox} 4u 46u 50% 12u "$OmniBackendCheckText"
      Pop $OmniBackendCheck
      ${If} $OmniHasOldBackend != "1"
        ${NSD_Check} $OmniBackendCheck
        EnableWindow $OmniBackendCheck 0
      ${ElseIf} $OmniDefaultKeepBackend != "1"
        ; 旧后端更旧或版本不可解析：默认覆盖；>= 本次则默认保留（不勾选）
        ${NSD_Check} $OmniBackendCheck
      ${EndIf}

      ${NSD_CreateHLine} 4u 62u 92% 1u ""
      Pop $0

      ; ── 行 3：OMNI CLI ──
      ${NSD_CreateLabel} 4u 67u 50% 12u "OMNI CLI"
      Pop $0
      SendMessage $0 ${WM_SETFONT} $OmniBoldFont 1

      ${NSD_CreateLabel} 54% 67u 44% 12u "本次 v${OMNI_CLI_VERSION}"
      Pop $0
      SetCtlColors $0 "0x6B6B6B" "transparent"

      ${NSD_CreateLabel} 54% 79u 44% 12u "$OmniCliOldText"
      Pop $0
      SetCtlColors $0 "0x6B6B6B" "transparent"

      ${NSD_CreateCheckBox} 4u 78u 50% 12u "$OmniCliCheckText"
      Pop $OmniCliCheck
      ${If} $OmniOldCliDir == ""
        ${NSD_Check} $OmniCliCheck
      ${ElseIf} $OmniDefaultKeepCli != "1"
        ; 打包内 CLI 更新或旧版本不可解析：默认覆盖；已安装较新/相同则默认保留
        ${NSD_Check} $OmniCliCheck
      ${EndIf}

      ${NSD_CreateHLine} 4u 94u 92% 1u ""
      Pop $0

      ${NSD_CreateLabel} 4u 98u 92% 16u "取消勾选可保留已安装的版本；OMNI CLI 为可选组件。"
      Pop $0
      SetCtlColors $0 "0x6B6B6B" "transparent"

      nsDialogs::Show
    FunctionEnd

    Function OmniComponentsPageLeave
      StrCpy $OmniKeepBackend "0"
      StrCpy $OmniCliAction "install"

      ; ── Python 后端：保留旧版时仅记录选择，备份在安装开始时执行 ──
      ${If} $OmniHasOldBackend == "1"
        ${NSD_GetState} $OmniBackendCheck $0
        ${If} $0 == 0
          StrCpy $OmniKeepBackend "1"
        ${EndIf}
      ${EndIf}

      ; ── OMNI CLI：安装/覆盖、保留、跳过 ──
      ${NSD_GetState} $OmniCliCheck $0
      ${If} $0 == 0
        ${If} $OmniOldCliDir != ""
          StrCpy $OmniCliAction "keep"
        ${Else}
          StrCpy $OmniCliAction "skip"
        ${EndIf}
      ${EndIf}
    FunctionEnd

    ; 前置日志段：在 electron-builder 主安装段之前运行，负责旧的 OMNI Link / OMNI CLI
    ; 卸载并输出安装细节（主安装段内部会 SetDetailsPrint none，且解压过程无日志）。
    Section "-omni-pre-log"
      InitPluginsDir
      SetDetailsPrint both

      ; 交互式安装时组件页已检测过（且「保留旧后端」可能已把旧后端目录备份走，
      ; 此时不能再重新检测，否则会丢失旧后端版本号）；只在静默安装时补做检测。
      ${If} $OmniCliTargetDir == ""
        !insertmacro OmniDetectComponents
        StrCpy $OmniKeepBackend "0"
      ${EndIf}

      ; 防应用本体降级：旧安装包遇到更高版本的已安装 OMNI Link 时拒绝继续
      ; （放在备份/卸载旧版本之前，交互式与静默安装都会执行）
      !insertmacro OmniCheckAppDowngrade

      ; 静默安装（或跳过组件页）没有经过用户勾选：采用与组件页一致的默认保护策略。
      ; 已安装后端/CLI >= 本次版本时保留，旧版本或不可解析版本按旧版处理覆盖。
      ${If} $OmniCliAction == ""
        ${If} $OmniHasOldBackend == "1"
        ${AndIf} $OmniDefaultKeepBackend == "1"
          StrCpy $OmniKeepBackend "1"
        ${Else}
          StrCpy $OmniKeepBackend "0"
        ${EndIf}
        ${If} $OmniDefaultKeepCli == "1"
          StrCpy $OmniCliAction "keep"
        ${Else}
          StrCpy $OmniCliAction "install"
        ${EndIf}
      ${EndIf}
      ${If} $OmniCliAction == "keep"
      ${AndIf} $OmniOldCliDir == ""
        StrCpy $OmniCliAction "skip"
      ${EndIf}

      ; 内嵌的 OMNI CLI 安装包在前置段就解压到临时目录：既计入本段体积（进度准确），
      ; 也避免在主安装段末尾再解压大文件
      ${If} $OmniCliAction == "install"
        SetDetailsPrint none
        File /oname=$PLUGINSDIR\omni-cli-setup.exe "${PROJECT_DIR}\python\dist\omni-cli\OMNI-CLI-${OMNI_CLI_VERSION}-x64-setup.exe"
        SetDetailsPrint both
      ${EndIf}

      DetailPrint "正在准备安装 OMNI Link v${VERSION}..."

      ; 保留旧版后端：先结束旧版进程，再在卸载前备份旧后端目录
      ${If} $OmniKeepBackend == "1"
        !insertmacro OmniStopLinkProcesses
        StrCpy $OmniBackupDir "$PLUGINSDIR\omni-backend-keep"
        RMDir /r "$OmniBackupDir"
        ClearErrors
        Rename "$OmniOldLinkDir\resources\python" "$OmniBackupDir"
        ${If} ${Errors}
          nsExec::ExecToStack 'xcopy "$OmniOldLinkDir\resources\python" "$OmniBackupDir" /E /I /Q /H /Y'
          Pop $0
          Pop $1
          ${If} $0 == 0
            RMDir /r "$OmniOldLinkDir\resources\python"
          ${Else}
            StrCpy $OmniKeepBackend "0"
            RMDir /r "$OmniBackupDir"
            DetailPrint "无法保留现有 Python 后端，将安装本次版本"
          ${EndIf}
        ${EndIf}
      ${EndIf}

      ; ── 旧版 OMNI Link：先结束进程，再执行原卸载程序 ──
      ${If} $OmniOldLinkDir != ""
        DetailPrint "正在卸载旧版本 OMNI Link v$OmniOldLinkVersion..."
        ${If} ${FileExists} "$OmniOldLinkDir\${UNINSTALL_FILENAME}"
          SetDetailsPrint none
          CopyFiles /SILENT "$OmniOldLinkDir\${UNINSTALL_FILENAME}" "$PLUGINSDIR\omni-old-link-uninstaller.exe"
          ; 不传 --updated：--updated 会把旧安装目录整体搬到临时目录，跨盘安装时
          ; 变成大文件复制，卸载非常慢；这里直接原地删除旧文件再安装新版本
          ${If} $OmniOldLinkAllUsers == "1"
            StrCpy $R5 "/allusers"
          ${Else}
            StrCpy $R5 "/currentuser"
          ${EndIf}
          StrCpy $R6 0
          OmniUninstallOldLinkLoop:
            IntOp $R6 $R6 + 1
            !insertmacro OmniStopLinkProcesses
            ExecWait '"$PLUGINSDIR\omni-old-link-uninstaller.exe" /S /KEEP_APP_DATA $R5 _?=$OmniOldLinkDir' $0
            ${If} $0 == 0
              Goto OmniUninstallOldLinkDone
            ${EndIf}
            ${If} $R6 < 3
              Sleep 800
              Goto OmniUninstallOldLinkLoop
            ${EndIf}
          OmniUninstallOldLinkDone:
          SetDetailsPrint both
          ${If} $0 != 0
            MessageBox MB_OK|MB_ICONSTOP "无法卸载旧版本 OMNI Link。请退出 OMNI Link 后重新运行安装程序。" /SD IDOK
            Abort
          ${EndIf}
          DetailPrint "旧版本 OMNI Link 已卸载"
        ${Else}
          DetailPrint "未找到旧版本卸载程序，将直接覆盖安装"
        ${EndIf}
      ${EndIf}

      ; ── 旧版 OMNI CLI：需要安装/覆盖且检测到旧版时，先执行原卸载程序 ──
      ${If} $OmniCliAction == "install"
        ${If} $OmniOldCliDir != ""
          DetailPrint "正在卸载旧版本 OMNI CLI v$OmniOldCliVersion..."
          ${If} ${FileExists} "$OmniOldCliDir\Uninstall.exe"
            SetDetailsPrint none
            CopyFiles /SILENT "$OmniOldCliDir\Uninstall.exe" "$PLUGINSDIR\omni-old-cli-uninstaller.exe"
            ExecWait '"$PLUGINSDIR\omni-old-cli-uninstaller.exe" /S _?=$OmniOldCliDir' $0
            SetDetailsPrint both
            ${If} $0 == 0
              DetailPrint "旧版本 OMNI CLI 已卸载"
            ${Else}
              DetailPrint "旧版本 OMNI CLI 将由新版本覆盖安装"
            ${EndIf}
          ${EndIf}
        ${EndIf}
      ${EndIf}

      DetailPrint "正在安装 OMNI Link v${VERSION}..."
    SectionEnd
  !endif
!macroend

!ifndef BUILD_UNINSTALLER
  ; 在「选择目录」之后、「开始安装」之前插入组件确认页
  !macro customPageAfterChangeDir
    Page custom OmniComponentsPageCreate OmniComponentsPageLeave
  !macroend

  !macro customInstall
    SetDetailsPrint both

    DetailPrint "OMNI Link v${VERSION} 安装完成"

    ; ── Python 后端：按用户选择恢复/保留旧版 ──
    ${If} $OmniKeepBackend == "1"
      ${If} ${FileExists} "$OmniBackupDir\omni-link-backend.exe"
        ; 先把新解压的后端挪开，恢复备份成功后再删除，失败则回滚到新后端
        Rename "$INSTDIR\resources\python" "$INSTDIR\resources\python.new"
        ClearErrors
        Rename "$OmniBackupDir" "$INSTDIR\resources\python"
        ${If} ${Errors}
          nsExec::ExecToStack 'xcopy "$OmniBackupDir" "$INSTDIR\resources\python" /E /I /Q /H /Y'
          Pop $0
          Pop $1
          RMDir /r "$OmniBackupDir"
        ${EndIf}
        ${If} ${FileExists} "$INSTDIR\resources\python\omni-link-backend.exe"
          RMDir /r "$INSTDIR\resources\python.new"
          DetailPrint "已保留现有 Python 后端 v$OmniOldBackendVersion"
        ${Else}
          RMDir /r "$INSTDIR\resources\python"
          Rename "$INSTDIR\resources\python.new" "$INSTDIR\resources\python"
          DetailPrint "Python 后端 v${OMNI_BACKEND_VERSION} 安装完成"
        ${EndIf}
      ${Else}
        DetailPrint "Python 后端 v${OMNI_BACKEND_VERSION} 安装完成"
      ${EndIf}
    ${Else}
      DetailPrint "Python 后端 v${OMNI_BACKEND_VERSION} 安装完成"
    ${EndIf}

    ; ── OMNI CLI：调用内嵌的独立安装包（交互安装时使用其自身向导，静默安装时沿用 /S）──
    ${If} $OmniCliAction == "install"
      DetailPrint "正在启动 OMNI CLI 安装程序..."
      SetDetailsPrint none
      ${If} ${Silent}
        ExecWait '"$PLUGINSDIR\omni-cli-setup.exe" /S /D=$OmniCliTargetDir' $0
      ${Else}
        ExecWait '"$PLUGINSDIR\omni-cli-setup.exe" /D=$OmniCliTargetDir' $0
      ${EndIf}
      SetDetailsPrint both
      ; 以 CLI 安装包实际写入的目录为准（用户可能在向导中修改了安装目录）
      ReadRegStr $1 HKCU "Software\OMNI\CLI" "InstallDir"
      ${If} $1 == ""
        ReadRegStr $1 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\OMNI CLI" "InstallLocation"
      ${EndIf}
      ${If} $1 != ""
      ${AndIf} ${FileExists} "$1\bin\omni.exe"
        DetailPrint "OMNI CLI v${OMNI_CLI_VERSION} 安装完成，已加入环境变量 PATH"
      ${Else}
        DetailPrint "OMNI CLI 未安装，可稍后单独运行 OMNI CLI 安装包进行安装"
      ${EndIf}
    ${ElseIf} $OmniCliAction == "keep"
      DetailPrint "已保留现有 OMNI CLI v$OmniOldCliVersion"
    ${Else}
      DetailPrint "未安装 OMNI CLI"
    ${EndIf}

    DetailPrint "安装完成"
  !macroend
!endif
