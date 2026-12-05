; At install time, keep a copy of this installer in AZWAH's update cache so the NEXT update downloads only the
; changed parts (a small delta), even if the downloaded Setup.exe is later deleted. AZWAH re-checks the copy's
; size and SHA-256 against the release before ever using it (electron/update-download.js adoptInstaller), fetches
; the matching block map, and removes older cached copies. The path is also written for the in-app update path.
; The copy is best-effort: if it cannot be written (e.g. no disk space), the install still succeeds and the next
; update simply falls back to a full download.
!macro customInstall
  FileOpen $0 "$INSTDIR\installer-source.txt" w
  FileWriteUTF16LE $0 "$EXEPATH"
  FileClose $0
  CreateDirectory "$APPDATA\azwah-multi-browser-ultimate\update-cache"
  CopyFiles /SILENT "$EXEPATH" "$APPDATA\azwah-multi-browser-ultimate\update-cache\Azwah-Setup-x64-${VERSION}.exe"
!macroend
