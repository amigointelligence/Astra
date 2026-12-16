; Per-user browser registration. Windows keeps the user's chosen defaults.
; No UserChoice keys, http/https class defaults, or profile data are changed.
!include "LogicLib.nsh"

!macro customInstall
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Astra" "" "Astra"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Astra\DefaultIcon" "" '"$INSTDIR\Astra.exe",0'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Astra\shell\open\command" "" '"$INSTDIR\Astra.exe"'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Astra\Capabilities" "ApplicationName" "Astra"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Astra\Capabilities" "ApplicationDescription" "Browse the web with Astra by Amigo Intelligence."
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Astra\Capabilities" "ApplicationIcon" '"$INSTDIR\Astra.exe",0'
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Astra\Capabilities\Startmenu" "StartMenuInternet" "Astra"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Astra\Capabilities\URLAssociations" "http" "AstraHTML"
  WriteRegStr HKCU "Software\Clients\StartMenuInternet\Astra\Capabilities\URLAssociations" "https" "AstraHTML"
  WriteRegStr HKCU "Software\RegisteredApplications" "Astra" "Software\Clients\StartMenuInternet\Astra\Capabilities"

  WriteRegStr HKCU "Software\Classes\AstraHTML" "" "Astra Web Address"
  WriteRegStr HKCU "Software\Classes\AstraHTML" "AppUserModelID" "com.amigointelligence.astra"
  WriteRegStr HKCU "Software\Classes\AstraHTML" "URL Protocol" ""
  WriteRegStr HKCU "Software\Classes\AstraHTML\DefaultIcon" "" '"$INSTDIR\Astra.exe",0'
  WriteRegStr HKCU "Software\Classes\AstraHTML\shell\open\command" "" '"$INSTDIR\Astra.exe" "%1"'

  WriteRegStr HKCU "Software\Classes\Applications\Astra.exe" "FriendlyAppName" "Astra"
  WriteRegStr HKCU "Software\Classes\Applications\Astra.exe" "AppUserModelID" "com.amigointelligence.astra"
  WriteRegStr HKCU "Software\Classes\Applications\Astra.exe\shell\open\command" "" '"$INSTDIR\Astra.exe" "%1"'
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend

!macro customUnInstall
  ; An older installation must not remove registration belonging to a newer
  ; Astra installed elsewhere. Delete only entries whose command is ours.
  ReadRegStr $R0 HKCU "Software\Clients\StartMenuInternet\Astra\shell\open\command" ""
  ${If} $R0 == '"$INSTDIR\Astra.exe"'
    ReadRegStr $R1 HKCU "Software\RegisteredApplications" "Astra"
    ${If} $R1 == "Software\Clients\StartMenuInternet\Astra\Capabilities"
      DeleteRegValue HKCU "Software\RegisteredApplications" "Astra"
    ${EndIf}
    DeleteRegKey HKCU "Software\Clients\StartMenuInternet\Astra"
  ${EndIf}

  ReadRegStr $R0 HKCU "Software\Classes\AstraHTML\shell\open\command" ""
  ${If} $R0 == '"$INSTDIR\Astra.exe" "%1"'
    DeleteRegKey HKCU "Software\Classes\AstraHTML"
  ${EndIf}

  ReadRegStr $R0 HKCU "Software\Classes\Applications\Astra.exe\shell\open\command" ""
  ${If} $R0 == '"$INSTDIR\Astra.exe" "%1"'
    DeleteRegKey HKCU "Software\Classes\Applications\Astra.exe"
  ${EndIf}
  System::Call 'shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)'
!macroend
