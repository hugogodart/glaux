; Crochets de l'installeur Windows (NSIS), branchés par tauri.conf.json › bundle › windows ›
; nsis › installerHooks.
;
; Après l'installation, y compris par la mise à jour automatique : les raccourcis existants
; (menu Démarrer, bureau) reçoivent l'identifiant actuel de l'app (io.github.hugogodart.glaux).
; Windows s'en sert pour afficher les notifications de Glaux, et la mise à jour automatique ne
; recrée pas les raccourcis : sans ce crochet, ceux d'une version au premier identifiant
; garderaient l'ancien et les notifications ne s'afficheraient plus.

!macro NSIS_HOOK_POSTINSTALL
  ${If} ${FileExists} "$SMPROGRAMS\${PRODUCTNAME}.lnk"
    !insertmacro SetLnkAppUserModelId "$SMPROGRAMS\${PRODUCTNAME}.lnk"
  ${EndIf}
  ${If} ${FileExists} "$DESKTOP\${PRODUCTNAME}.lnk"
    !insertmacro SetLnkAppUserModelId "$DESKTOP\${PRODUCTNAME}.lnk"
  ${EndIf}
!macroend
