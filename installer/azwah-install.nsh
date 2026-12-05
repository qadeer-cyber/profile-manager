; Records where this installer ran from, so AZWAH can keep a verified copy of it for the first delta update
; (electron/update-download.js adoptInstaller). Only the path is written; AZWAH re-checks size and SHA-256 against the release.
!macro customInstall
  FileOpen $0 "$INSTDIR\installer-source.txt" w
  FileWriteUTF16LE $0 "$EXEPATH"
  FileClose $0
!macroend
