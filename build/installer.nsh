; OMNI Link NSIS hooks — Electron app + OMNI CLI artifact + link backend bundle.
;
; 应用安装器只负责：
;   1. 确保 OMNI CLI 可用（缺失时静默安装嵌入的 CLI 安装器）；
;   2. 用 CLI 的 `backend install` 把嵌入的离线 bundle zip 登记到用户级 store。
; 不再把 backend 复制进应用 resources，也不做旧 backend 的保留/覆盖。
; backend bundle 版本由应用仓库的 omni-artifacts.lock.json 锁定，构建时校验。

!include "${BUILD_RESOURCES_DIR}\omni-artifacts.nsh"
!include "LogicLib.nsh"

!macro OmniInstallBundle LABEL BUNDLE_PATH
  ReadEnvStr $R9 "OMNI_BACKEND_HOME"
  ${If} $R9 == ""
    ReadRegStr $R9 HKCU "Environment" "OMNI_BACKEND_HOME"
  ${EndIf}
  ${If} $R9 != ""
    System::Call 'Kernel32::SetEnvironmentVariable(t "OMNI_BACKEND_HOME", t "$R9")i'
  ${EndIf}
  DetailPrint "正在登记 ${LABEL} backend bundle..."
  nsExec::ExecToStack '"$R8\bin\omni.exe" backend install "${PROJECT_DIR}\${BUNDLE_PATH}"'
  Pop $0
  Pop $1
  ${If} $0 != 0
    ; 旧版 CLI（或无 backend install 命令）先更新到软件包内嵌的 CLI，再重试一次。
    DetailPrint "现有 OMNI CLI 无法登记 ${LABEL} bundle，正在更新 CLI..."
    ExecWait '"$PLUGINSDIR\omni-cli-setup.exe" /S' $0
    ${If} $0 != 0
      MessageBox MB_OK|MB_ICONSTOP "OMNI CLI 更新失败（退出码 $0），无法登记 ${LABEL} backend bundle。" /SD IDOK
      Abort
    ${EndIf}
    ReadRegStr $R8 HKCU "Software\OMNI\CLI" "InstallDir"
    ${If} $R8 == ""
      StrCpy $R8 "$LOCALAPPDATA\Programs\OMNI CLI"
    ${EndIf}
    nsExec::ExecToStack '"$R8\bin\omni.exe" backend install "${PROJECT_DIR}\${BUNDLE_PATH}"'
    Pop $0
    Pop $1
    ${If} $0 != 0
      MessageBox MB_OK|MB_ICONSTOP "登记 ${LABEL} backend bundle 失败（退出码 $0）。请检查 OMNI CLI 安装后重试。" /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}
  DetailPrint "已登记 ${LABEL} backend bundle"
!macroend

!macro customInstall
  SetDetailsPrint both
  InitPluginsDir
  DetailPrint "正在准备 OMNI CLI 与 link/esp backend bundle..."
  File /oname=$PLUGINSDIR\omni-cli-setup.exe "${PROJECT_DIR}\${OMNI_CLI_SETUP_FILE}"
  File /oname=$PLUGINSDIR\omni-link-bundle.zip "${PROJECT_DIR}\${OMNI_LINK_BUNDLE_FILE}"
  File /oname=$PLUGINSDIR\omni-esp-bundle.zip "${PROJECT_DIR}\${OMNI_ESP_BUNDLE_FILE}"

  StrCpy $R8 ""
  ReadRegStr $R8 HKCU "Software\OMNI\CLI" "InstallDir"
  ${If} $R8 == ""
    StrCpy $R8 "$LOCALAPPDATA\Programs\OMNI CLI"
  ${EndIf}
  ${IfNot} ${FileExists} "$R8\bin\omni.exe"
    DetailPrint "未检测到 OMNI CLI，正在安装 OMNI CLI ${OMNI_CLI_VERSION}..."
    ExecWait '"$PLUGINSDIR\omni-cli-setup.exe" /S' $0
    ${If} $0 != 0
      MessageBox MB_OK|MB_ICONSTOP "OMNI CLI 安装失败（退出码 $0）。OMNI Link 依赖 OMNI CLI 管理 backend。" /SD IDOK
      Abort
    ${EndIf}
    ReadRegStr $R8 HKCU "Software\OMNI\CLI" "InstallDir"
    ${If} $R8 == ""
      StrCpy $R8 "$LOCALAPPDATA\Programs\OMNI CLI"
    ${EndIf}
    ${IfNot} ${FileExists} "$R8\bin\omni.exe"
      MessageBox MB_OK|MB_ICONSTOP "OMNI CLI 安装后仍找不到 omni.exe。" /SD IDOK
      Abort
    ${EndIf}
  ${EndIf}

  !insertmacro OmniInstallBundle "link" "${OMNI_LINK_BUNDLE_FILE}"
  !insertmacro OmniInstallBundle "esp" "${OMNI_ESP_BUNDLE_FILE}"
  DetailPrint "OMNI Link 安装完成，link/esp backend 由 OMNI CLI 管理。"
!macroend
