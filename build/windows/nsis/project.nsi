# Starpatch's installer for Windows (NSIS, https://nsis.sourceforge.io/Docs/).
#
# It installs for the current user only, so Windows doesn't ask for an
# administrator. `wails3 task windows:package` builds it.
Unicode true

!define INFO_PROJECTNAME "Starpatch"
!define WAILS_INSTALL_SCOPE "user"
!define UNINST_KEY_NAME "sh.paak.starpatch"
# On Windows, NSIS only finds files if the whole path has "\" and no "/".
!define ARG_WAILS_AMD64_BINARY "..\..\..\bin\Starpatch.exe"
!include "wails_tools.nsh"
!include "MUI2.nsh"
!include "LogicLib.nsh"

Name "${INFO_PRODUCTNAME}"
OutFile "..\..\..\bin\Starpatch-setup.exe"
InstallDir "$LOCALAPPDATA\Programs\Starpatch"
SetCompressor /SOLID lzma
ManifestDPIAware true

VIProductVersion "${INFO_PRODUCTVERSION}.0"
VIFileVersion    "${INFO_PRODUCTVERSION}.0"
VIAddVersionKey "CompanyName"     "${INFO_COMPANYNAME}"
VIAddVersionKey "FileDescription" "${INFO_PRODUCTNAME} Installer"
VIAddVersionKey "ProductVersion"  "${INFO_PRODUCTVERSION}"
VIAddVersionKey "FileVersion"     "${INFO_PRODUCTVERSION}"
VIAddVersionKey "LegalCopyright"  "${INFO_COPYRIGHT}"
VIAddVersionKey "ProductName"     "${INFO_PRODUCTNAME}"

!define MUI_ICON "..\icon.ico"
!define MUI_UNICON "..\icon.ico"
!define MUI_ABORTWARNING
!define MUI_FINISHPAGE_RUN "$INSTDIR\${PRODUCT_EXECUTABLE}"

# There is no page to choose a folder. In the user's own folder, an update never
# needs an administrator, and the uninstaller knows that all files are ours.
!insertmacro MUI_PAGE_INSTFILES
!insertmacro MUI_PAGE_FINISH
!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES
!insertmacro MUI_LANGUAGE "English"
!insertmacro MUI_LANGUAGE "Korean"

LangString StillOpen ${LANG_ENGLISH} "Starpatch is still open. Close its window, and then try again."
LangString StillOpen ${LANG_KOREAN} "Starpatch가 아직 실행 중입니다. 창을 닫은 다음 다시 시도하세요."
LangString NeedsWindows10 ${LANG_ENGLISH} "Starpatch needs a 64-bit version of Windows 10 or later."
LangString NeedsWindows10 ${LANG_KOREAN} "Starpatch를 사용하려면 64비트 Windows 10 이상이 필요합니다."

# Windows doesn't let anybody write to a program that is running. Starpatch may
# need a moment to close, so try for 5 seconds before asking.
!macro waitUntilClosed
    ${If} ${FileExists} "$INSTDIR\${PRODUCT_EXECUTABLE}"
        StrCpy $1 0
        ${Do}
            ClearErrors
            FileOpen $0 "$INSTDIR\${PRODUCT_EXECUTABLE}" a
            ${IfNot} ${Errors}
                FileClose $0
                ${ExitDo}
            ${EndIf}
            IntOp $1 $1 + 1
            ${If} $1 > 10
                MessageBox MB_RETRYCANCEL|MB_ICONEXCLAMATION "$(StillOpen)" /SD IDCANCEL IDRETRY +2
                Abort
                StrCpy $1 0
            ${EndIf}
            Sleep 500
        ${Loop}
    ${EndIf}
!macroend

Function .onInit
    ${IfNot} ${AtLeastWin10}
    ${OrIfNot} ${RunningX64}
        MessageBox MB_OK|MB_ICONSTOP "$(NeedsWindows10)" /SD IDOK
        Abort
    ${EndIf}
FunctionEnd

Section
    SetShellVarContext current
    !insertmacro waitUntilClosed
    !insertmacro wails.webview2runtime

    SetOutPath $INSTDIR
    File "/oname=${PRODUCT_EXECUTABLE}" "${ARG_WAILS_AMD64_BINARY}"

    CreateShortcut "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk" "$INSTDIR\${PRODUCT_EXECUTABLE}"
    !insertmacro wails.writeUninstaller
SectionEnd

# The library, profiles and settings stay, as when an app is deleted on a Mac.
# They are in %LOCALAPPDATA%\Starpatch.
Section "uninstall"
    SetShellVarContext current
    !insertmacro waitUntilClosed
    Delete "$INSTDIR\${PRODUCT_EXECUTABLE}"
    Delete "$SMPROGRAMS\${INFO_PRODUCTNAME}.lnk"
    !insertmacro wails.deleteUninstaller
    RMDir "$INSTDIR" # Only if it is empty now.
SectionEnd
