; OMNI_LINK_DIRECT_EXTRACT_PATCH
; 派生自 electron-builder 26.18.0 的 templates/nsis/installSection.nsh。
; 与上游的差异只有 extractUsing7za：
;   - 应用包直接解压到安装目录（整包只写一次），不再先解到 $PLUGINSDIR\7z-out
;     再 CopyFiles 到安装目录（写两遍 + 删一遍，耗时接近翻倍）；
;   - 解压进度由 Nsis7z::ExtractWithDetails 实时显示在进度条上方；
;   - Nsis7z 写盘失败不会设置错误标志，所以解压后核对关键产物与落盘大小。
; 升级 electron-builder 时，请对照上游模板同步本文件其余内容。

!include installer.nsh

; 参考 VS Code 的 Windows 安装器（Inno Setup：Solid/LZMA 压缩，直接解到安装目录）：
; 保留 electron-builder 的 7z LZMA 包体，但跳过“解到临时目录再复制”的二次落盘。
!macroundef extractUsing7za
!macro extractUsing7za FILE
  ; 先切换输出目录，再开启 textonly，避免 SetOutPath 自动输出的“输出目录: …”
  ; 覆盖状态行。
  SetOutPath "$INSTDIR"
  SetDetailsPrint textonly
  Nsis7z::ExtractWithDetails "${FILE}" "正在解压应用文件… %s"
  SetDetailsPrint none

  ; 关键产物缺失或安装目录明显小于解压后应有的大小时，视为解压失败并退出，
  ; 避免留下半套文件还提示安装成功。
  ${IfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${OrIfNot} ${FileExists} "$INSTDIR\resources\app.asar"
  ${OrIfNot} ${FileExists} "$INSTDIR\resources\backends\link\omni-link-backend.exe"
  ${OrIfNot} ${FileExists} "$INSTDIR\resources\backends\esp\omni-esp-backend.exe"
    Goto omniExtractIncomplete
  ${EndIf}

  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  IntOp $1 ${APP_64_UNPACKED_SIZE} * 99
  IntOp $1 $1 / 100
  ${If} $0 < $1
    Goto omniExtractIncomplete
  ${EndIf}

  Goto omniExtractDone

  omniExtractIncomplete:
    ${IfNot} ${Silent}
      MessageBox MB_OK|MB_ICONSTOP "OMNI Link 安装失败：应用文件没有完整写入安装目录。$\r$\n请检查磁盘空间和拦截安装的安全软件后重试。"
    ${EndIf}
    SetErrorLevel 2
    Abort "OMNI Link 应用文件解压不完整"

  omniExtractDone:
!macroend

InitPluginsDir

${IfNot} ${Silent}
  SetDetailsPrint none
${endif}

StrCpy $appExe "$INSTDIR\${APP_EXECUTABLE_FILENAME}"

# must be called before uninstallOldVersion
!insertmacro setLinkVars

!ifdef ONE_CLICK
  !ifdef HEADER_ICO
    File /oname=$PLUGINSDIR\installerHeaderico.ico "${HEADER_ICO}"
  !endif
  ${IfNot} ${Silent}
    !ifdef HEADER_ICO
      SpiderBanner::Show /MODERN /ICON "$PLUGINSDIR\installerHeaderico.ico"
    !else
      SpiderBanner::Show /MODERN
    !endif

    FindWindow $0 "#32770" "" $hwndparent
    FindWindow $0 "#32770" "" $hwndparent $0
    GetDlgItem $0 $0 1000
    SendMessage $0 ${WM_SETTEXT} 0 "STR:$(installing)"

    StrCpy $1 $hwndparent
		System::Call 'user32::ShutdownBlockReasonCreate(${SYSTYPE_PTR}r1, w "$(installing)")'
  ${endif}
  !insertmacro CHECK_APP_RUNNING
!else
  ${ifNot} ${UAC_IsInnerInstance}
    !insertmacro CHECK_APP_RUNNING
  ${endif}
!endif

Var /GLOBAL keepShortcuts
StrCpy $keepShortcuts "false"
!insertMacro setIsTryToKeepShortcuts
${if} $isTryToKeepShortcuts == "true"
  ReadRegStr $R1 SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" KeepShortcuts

  ${if} $R1 == "true"
  ${andIf} ${FileExists} "$appExe"
    StrCpy $keepShortcuts "true"
  ${endIf}
${endif}

!insertmacro uninstallOldVersion SHELL_CONTEXT
!insertmacro handleUninstallResult SHELL_CONTEXT

${if} $installMode == "all"
  !insertmacro uninstallOldVersion HKEY_CURRENT_USER
  !insertmacro handleUninstallResult HKEY_CURRENT_USER
${endIf}

SetOutPath $INSTDIR

!ifdef UNINSTALLER_ICON
  File /oname=uninstallerIcon.ico "${UNINSTALLER_ICON}"
!endif

!insertmacro installApplicationFiles
!insertmacro registryAddInstallInfo
!insertmacro addStartMenuLink $keepShortcuts
!insertmacro addDesktopLink $keepShortcuts

${if} ${FileExists} "$newStartMenuLink"
  StrCpy $launchLink "$newStartMenuLink"
${else}
  StrCpy $launchLink "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
${endIf}

!ifmacrodef registerFileAssociations
  !insertmacro registerFileAssociations
!endif

!ifmacrodef customInstall
  !insertmacro customInstall
!endif

!macro doStartApp
  # otherwise app window will be in background
  HideWindow
  !insertmacro StartApp
!macroend

!ifdef ONE_CLICK
  # https://github.com/electron-userland/electron-builder/pull/3093#issuecomment-403734568
  !ifdef RUN_AFTER_FINISH
    ${ifNot} ${Silent}
    ${orIf} ${isForceRun}
      !insertmacro doStartApp
    ${endIf}
  !else
    ${if} ${isForceRun}
      !insertmacro doStartApp
    ${endIf}
  !endif
  !insertmacro quitSuccess
!else
  # for assisted installer run only if silent, because assisted installer has run after finish option
  ${if} ${isForceRun}
  ${andIf} ${Silent}
    !insertmacro doStartApp
  ${endIf}
!endif
