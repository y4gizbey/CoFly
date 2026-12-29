; CoFly kurulum eklentisi: klasör güvenliği, sistem denetimi, masaüstü kısayolu ve geri alma.
!define SETUP_KEY "Software\CoFly\Setup"
!ifdef BUILD_UNINSTALLER
  ; Şablon, özel denetim makrosu varken bunları kendisi eklemez.
  !include "getProcessInfo.nsh"
  Var pid
!endif

!macro customHeader
!ifndef BUILD_UNINSTALLER
  !include nsDialogs.nsh
  !include LogicLib.nsh
  Var DesktopBox
  Var WantDesktop
  Var OldDir
  Var PendingDir
  Var Note
  Var Prepared

  LangString pageTitle ${LANG_ENGLISH} "Ready to install"
  LangString pageTitle ${LANG_TURKISH} "Kuruluma hazır"
  LangString pageSub ${LANG_ENGLISH} "Check the details below."
  LangString pageSub ${LANG_TURKISH} "Aşağıdaki bilgileri kontrol et."
  LangString simStore ${LANG_ENGLISH} "MSFS 2024 found (Microsoft Store)."
  LangString simStore ${LANG_TURKISH} "MSFS 2024 bulundu (Microsoft Store)."
  LangString simSteam ${LANG_ENGLISH} "MSFS 2024 found (Steam)."
  LangString simSteam ${LANG_TURKISH} "MSFS 2024 bulundu (Steam)."
  LangString simNone ${LANG_ENGLISH} "MSFS 2024 was not found. You can install CoFly now and choose the simulator folder later in Settings."
  LangString simNone ${LANG_TURKISH} "MSFS 2024 bulunamadı. CoFly'ı şimdi kurup simülatör klasörünü sonra Ayarlar'dan seçebilirsin."
  LangString simSafe ${LANG_ENGLISH} "CoFly does not change simulator files or other add-ons, so the simulator can stay open."
  LangString simSafe ${LANG_TURKISH} "CoFly simülatör dosyalarına ve diğer eklentilere dokunmaz, bu yüzden simülatör açık kalabilir."
  LangString modeNew ${LANG_ENGLISH} "New installation of version ${VERSION}."
  LangString modeNew ${LANG_TURKISH} "${VERSION} sürümü ilk kez kurulacak."
  LangString modeRepair ${LANG_ENGLISH} "Version ${VERSION} is already installed and will be repaired. Your settings are kept."
  LangString modeRepair ${LANG_TURKISH} "${VERSION} sürümü zaten kurulu, onarılacak. Ayarların korunur."
  LangString modeUpgrade ${LANG_ENGLISH} "will be replaced with version ${VERSION}. Your settings are kept. If installation fails, the old version is restored."
  LangString modeUpgrade ${LANG_TURKISH} "sürümünün yerine ${VERSION} kurulacak. Ayarların korunur. Kurulum başarısız olursa eski sürüm geri yüklenir."
  LangString modeInstalled ${LANG_ENGLISH} "Version"
  LangString modeInstalled ${LANG_TURKISH} "Kurulu"
  LangString desktopLabel ${LANG_ENGLISH} "Create a desktop shortcut"
  LangString desktopLabel ${LANG_TURKISH} "Masaüstü kısayolu oluştur"
  LangString badDir ${LANG_ENGLISH} "This folder contains other files. Go back and choose an empty folder, so that uninstalling CoFly can never delete them:"
  LangString badDir ${LANG_TURKISH} "Bu klasörde başka dosyalar var. CoFly kaldırılırken silinmemeleri için geri dönüp boş bir klasör seç:"

  LangString stillOpen ${LANG_ENGLISH} "CoFly could not be closed, so nothing was changed. Close it and try again."
  LangString stillOpen ${LANG_TURKISH} "CoFly kapatılamadı, bu yüzden hiçbir şey değiştirilmedi. Uygulamayı kapatıp yeniden dene."
  LangString noBackup ${LANG_ENGLISH} "The installed version could not be backed up, so nothing was changed. Free some disk space or remove this folder, then try again:"
  LangString noBackup ${LANG_TURKISH} "Kurulu sürüm yedeklenemedi, bu yüzden hiçbir şey değiştirilmedi. Diskte yer aç veya bu klasörü kaldır, sonra yeniden dene:"

  ; Sonuç $R9: 0 uygun, 1 klasör dolu ve CoFly'a ait değil.
  Function CheckTargetDir
    StrCpy $R9 0
    ${If} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      Return
    ${EndIf}
    FindFirst $R7 $R8 "$INSTDIR\*.*"
    ${DoWhile} $R8 != ""
      ${If} $R8 != "."
      ${AndIf} $R8 != ".."
        StrCpy $R9 1
        ${ExitDo}
      ${EndIf}
      FindNext $R7 $R8
    ${Loop}
    FindClose $R7
  FunctionEnd

  Function SummaryPage
    !insertmacro MUI_HEADER_TEXT "$(pageTitle)" "$(pageSub)"
    ; Şablon, "CoFly" içermeyen yollara bu alt klasörü bir sonraki adımda ekler; denetim aynı yolu görmeli.
    ${StrContains} $0 "${APP_FILENAME}" $INSTDIR
    ${If} $0 == ""
      StrCpy $INSTDIR "$INSTDIR\${APP_FILENAME}"
    ${EndIf}
    nsDialogs::Create 1018
    Pop $0
    Call CheckTargetDir
    GetDlgItem $1 $HWNDPARENT 1
    ${If} $R9 == 1
      ${NSD_CreateLabel} 0 0 100% 40u "$(badDir)$\r$\n$\r$\n$INSTDIR"
      Pop $0
      EnableWindow $1 0
      nsDialogs::Show
      Return
    ${EndIf}
    EnableWindow $1 1
    ReadRegStr $2 SHELL_CONTEXT "${UNINSTALL_REGISTRY_KEY}" "DisplayVersion"
    ${If} $2 == ""
      StrCpy $Note "$(modeNew)"
    ${ElseIf} $2 == "${VERSION}"
      StrCpy $Note "$(modeRepair)"
    ${Else}
      StrCpy $Note "$(modeInstalled) $2 $(modeUpgrade)"
    ${EndIf}
    ${NSD_CreateLabel} 0 0 100% 26u "$Note"
    Pop $0
    ${If} ${FileExists} "$LOCALAPPDATA\Packages\Microsoft.Limitless_8wekyb3d8bbwe\LocalCache\UserCfg.opt"
      StrCpy $Note "$(simStore)"
    ${ElseIf} ${FileExists} "$APPDATA\Microsoft Flight Simulator 2024\UserCfg.opt"
      StrCpy $Note "$(simSteam)"
    ${Else}
      StrCpy $Note "$(simNone)"
    ${EndIf}
    ${NSD_CreateLabel} 0 32u 100% 44u "$Note$\r$\n$(simSafe)"
    Pop $0
    ${NSD_CreateCheckbox} 0 84u 100% 12u "$(desktopLabel)"
    Pop $DesktopBox
    ${If} $WantDesktop != 0
      ${NSD_Check} $DesktopBox
    ${EndIf}
    nsDialogs::Show
  FunctionEnd

  Function SummaryLeave
    ${NSD_GetState} $DesktopBox $WantDesktop
    ; Şablon, yönetici izniyle açılan kopyada çalışan uygulamayı denetlemez.
    ${If} ${UAC_IsInnerInstance}
      Call PrepareTarget
    ${EndIf}
  FunctionEnd

  ; Yarım kalan kurulumda yedeği geri taşır. Birden çok kez çağrılması zararsızdır.
  Function RestorePrevious
    ReadRegStr $PendingDir HKCU "${SETUP_KEY}" "PendingDir"
    ${If} $PendingDir == ""
      Return
    ${EndIf}
    ${If} ${FileExists} "$PendingDir.backup\${APP_EXECUTABLE_FILENAME}"
      CreateDirectory "$PendingDir"
      ClearErrors
      CopyFiles /SILENT "$PendingDir.backup\*.*" "$PendingDir"
      ${If} ${Errors}
        Return
      ${EndIf}
      nsExec::Exec '"$SYSDIR\reg.exe" import "$PendingDir.backup\install.reg" /reg:64'
      Pop $0
      nsExec::Exec '"$SYSDIR\reg.exe" import "$PendingDir.backup\uninstall.reg" /reg:64'
      Pop $0
      Delete "$PendingDir\install.reg"
      Delete "$PendingDir\uninstall.reg"
      CreateShortCut "$SMPROGRAMS\${SHORTCUT_NAME}.lnk" "$PendingDir\${APP_EXECUTABLE_FILENAME}"
      RMDir /r "$PendingDir.backup"
    ${EndIf}
    DeleteRegValue HKCU "${SETUP_KEY}" "PendingDir"
  FunctionEnd

  Function BackupPrevious
    ReadRegStr $OldDir SHELL_CONTEXT "${INSTALL_REGISTRY_KEY}" "InstallLocation"
    ${If} $OldDir == ""
    ${OrIfNot} ${FileExists} "$OldDir\${APP_EXECUTABLE_FILENAME}"
      Return
    ${EndIf}
    ${If} ${FileExists} "$OldDir.backup\*.*"
      ${If} ${FileExists} "$OldDir.backup\${APP_EXECUTABLE_FILENAME}"
        RMDir /r "$OldDir.backup"
      ${Else}
        Goto backupFailed
      ${EndIf}
    ${EndIf}
    ClearErrors
    CreateDirectory "$OldDir.backup"
    CopyFiles /SILENT "$OldDir\*.*" "$OldDir.backup"
    ${If} ${Errors}
      RMDir /r "$OldDir.backup"
      backupFailed:
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(noBackup)$\r$\n$\r$\n$OldDir.backup" /SD IDOK
      SetErrorLevel 4
      Call ReopenPrevious
      Quit
    ${EndIf}
    StrCpy $1 "HKCU"
    ${If} $installMode == "all"
      StrCpy $1 "HKLM"
    ${EndIf}
    nsExec::Exec '"$SYSDIR\reg.exe" export "$1\${INSTALL_REGISTRY_KEY}" "$OldDir.backup\install.reg" /y /reg:64'
    Pop $0
    nsExec::Exec '"$SYSDIR\reg.exe" export "$1\${UNINSTALL_REGISTRY_KEY}" "$OldDir.backup\uninstall.reg" /y /reg:64'
    Pop $0
    ; Elektrik kesintisi gibi durumlarda bir sonraki kurulum buradan devam eder.
    WriteRegStr HKCU "${SETUP_KEY}" "PendingDir" "$OldDir"
  FunctionEnd

  ; Kurulum klasöründen çalışan süreçler. $R8 1 ise önce pencereye kapanma isteği gider, dört saniye içinde kapanmayan durdurulur.
  ; Kurulum programı 32 bittir; Get-Process ondan 64 bit süreçlerin yolunu göremez, bu yüzden yol CIM ile okunur.
  ; Sonuç $R9: 0 çalışan yok, 1 çalışıyor.
  Function FindRunning
    System::Call 'kernel32::SetEnvironmentVariable(t "COFLY_DIR", t "$INSTDIR\")'
    System::Call 'kernel32::SetEnvironmentVariable(t "COFLY_CLOSE", t "$R8")'
    nsExec::Exec `"$SYSDIR\WindowsPowerShell\v1.0\powershell.exe" -NoProfile -NonInteractive -Command "for($$n=0;;$$n++){$$p=@(Get-CimInstance Win32_Process | Where-Object {$$_.ExecutablePath -and $$_.ExecutablePath.StartsWith($$env:COFLY_DIR,'OrdinalIgnoreCase')}); if(!$$p.Count){exit 0}; if($$env:COFLY_CLOSE -ne '1' -or $$n -ge 32){exit 1}; if($$n -eq 0){Get-Process -Id $$p.ProcessId -ErrorAction SilentlyContinue | ForEach-Object {[void]$$_.CloseMainWindow()}}; if($$n -ge 16){Stop-Process -Id $$p.ProcessId -Force -ErrorAction SilentlyContinue}; Start-Sleep -Milliseconds 250}"`
    Pop $R9
    ${If} $R9 != 0
    ${AndIf} $R9 != 1
      ; PowerShell engellenmişse tek yol görev sonlandırmadır.
      StrCpy $R9 0
      ${If} $R8 == 1
        nsExec::Exec '"$SYSDIR\taskkill.exe" /F /IM "${APP_EXECUTABLE_FILENAME}"'
        Pop $0
      ${EndIf}
    ${EndIf}
  FunctionEnd

  ; Başarısız kalan sessiz güncellemede kullanıcı CoFly'sız kalmasın diye eski sürüm yeniden açılır.
  Function ReopenPrevious
    ${If} ${isUpdated}
    ${AndIf} ${Silent}
    ${AndIf} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
      ${StdUtils.ExecShellAsUser} $0 "$INSTDIR\${APP_EXECUTABLE_FILENAME}" "open" "--updated"
    ${EndIf}
  FunctionEnd

  ; Dosyalara dokunmadan önceki denetimler: klasör, çalışan uygulama ve yedek.
  Function PrepareTarget
    ${If} $Prepared == 1
      Return
    ${EndIf}
    Call CheckTargetDir
    ${If} $R9 == 1
      MessageBox MB_OK|MB_ICONEXCLAMATION "$(badDir)$\r$\n$\r$\n$INSTDIR" /SD IDOK
      SetErrorLevel 3
      Quit
    ${EndIf}
    StrCpy $R8 0
    Call FindRunning
    ${If} $R9 == 1
      ${IfNot} ${isUpdated}
        MessageBox MB_OKCANCEL|MB_ICONEXCLAMATION "$(appRunning)" /SD IDOK IDOK closeApp
        Abort
      ${EndIf}
      closeApp:
      StrCpy $R8 1
      Call FindRunning
      ${If} $R9 == 1
        MessageBox MB_OK|MB_ICONEXCLAMATION "$(stillOpen)" /SD IDOK
        SetErrorLevel 5
        Quit
      ${EndIf}
    ${EndIf}
    Call BackupPrevious
    StrCpy $Prepared 1
  FunctionEnd

  Function .onInstFailed
    Call RestorePrevious
    Call ReopenPrevious
  FunctionEnd
  Function .onGUIEnd
    Call RestorePrevious
  FunctionEnd
!endif
!macroend

!macro customWelcomePage
  !insertmacro MUI_PAGE_WELCOME
!macroend

!macro customPageAfterChangeDir
  Page custom SummaryPage SummaryLeave
!macroend

!macro customInit
  StrCpy $WantDesktop 1
  Call RestorePrevious
  ; Tüm kullanıcılar için kurulu sürümün sessiz güncellemesi burada, yönetici izniyle açılan kopyada sürer.
  ${If} ${UAC_IsInnerInstance}
  ${AndIf} ${Silent}
    Call PrepareTarget
  ${EndIf}
!macroend

; Şablonun kendi denetimi sessiz kurulumda da mesaj kutusu açar ve yedeği geri yüklemez.
!macro customUnInstallCheck
  ${If} $R0 != 0
    MessageBox MB_OK|MB_ICONEXCLAMATION "$(uninstallFailed): $R0" /SD IDOK
    SetErrorLevel 2
    Call RestorePrevious
    Call ReopenPrevious
    Quit
  ${EndIf}
!macroend

!macro customCheckAppRunning
  !ifdef BUILD_UNINSTALLER
    !insertmacro IS_POWERSHELL_AVAILABLE
    !insertmacro _CHECK_APP_RUNNING
  !else
    Call PrepareTarget
  !endif
!macroend

!macro customInstall
  ${If} $WantDesktop == 0
    Delete "$newDesktopLink"
  ${EndIf}
  ; Dosyalar yerine konamadıysa eski sürüme dönülür.
  ${IfNot} ${FileExists} "$INSTDIR\${APP_EXECUTABLE_FILENAME}"
  ${OrIfNot} ${FileExists} "$INSTDIR\resources\app.asar"
    SetErrorLevel 6
    Call RestorePrevious
    Call ReopenPrevious
    Quit
  ${EndIf}
  ; Buraya gelindiyse kurulum tamamdır; yedeğe artık gerek yok.
  ReadRegStr $PendingDir HKCU "${SETUP_KEY}" "PendingDir"
  DeleteRegValue HKCU "${SETUP_KEY}" "PendingDir"
  ${If} $PendingDir != ""
    RMDir /r "$PendingDir.backup"
  ${EndIf}
!macroend

!macro customUnInstall
  ; Yükseltmede eski kaldırıcı da buradan geçer; geri alma kaydı o sırada silinmemeli.
  ${IfNot} ${isUpdated}
    DeleteRegKey HKCU "${SETUP_KEY}"
    DeleteRegKey /ifempty HKCU "Software\CoFly"
  ${EndIf}
!macroend
