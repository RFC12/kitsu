; Kitsu · instalador inteligente
; - Detecta si Kitsu ya está instalado y avisa de que se actualizará conservando tus datos.
; - Comprueba el espacio libre del disco elegido.
; - Al terminar, Kitsu se abre y su asistente revisa e instala lo que falte (Ollama, modelo, motores…).

!macro customInit
  ReadRegStr $0 HKCU "Software\Microsoft\Windows\CurrentVersion\Uninstall\${UNINSTALL_APP_KEY}" "DisplayVersion"
  StrCmp $0 "" kitsuInitDone
  IfSilent kitsuInitDone
  MessageBox MB_OK|MB_ICONINFORMATION "Kitsu $0 ya está instalado en este equipo.$\r$\n$\r$\nSe actualizará a la versión ${VERSION} conservando tus proyectos, ajustes, conversaciones y modelos de IA."
  kitsuInitDone:
!macroend

!macro customInstall
  ; Marca para que el asistente sepa que viene del instalador
  WriteRegStr HKCU "Software\Kitsu" "InstalledVersion" "${VERSION}"
  WriteRegStr HKCU "Software\Kitsu" "InstallDir" "$INSTDIR"
!macroend
