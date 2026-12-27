; Installer additions. electron-builder includes build/installer.nsh by itself.
;
; Voice pack ("spoken item names"): an optional page adds the TTS clips to
; Documents\My Games\Path of Exile 2, where the game reads custom alert sounds
; and the loot filter designer looks for them (it then speaks those names in
; filters it saves). Only clips the player doesn't already have are copied,
; and each one is recorded under HKCU\Software\PoE2 Price Checker\Voice pack,
; so the uninstaller can offer to take back exactly those.
;
; The clip list comes from build/voice-pack.nsh, which scripts/voice-pack.mjs
; writes (npm run dist:win runs it). Without it there is no voice pack page.
;
; Switches: /voicepack or /novoicepack set the choice for silent installs,
; /voicedir=<folder> puts the clips somewhere else (tests). The uninstaller
; asks before removing clips; a silent one keeps them unless given
; /removevoicepack.

!include LogicLib.nsh
!include nsDialogs.nsh
!include FileFunc.nsh
!include /NONFATAL "voice-pack.nsh"
!ifndef VOICE_PACK_COUNT
  !define VOICE_PACK_COUNT 0
!endif

; The app's name until 0.1.18, kept so updates still find the choice and the
; clips an older installer recorded.
!define VOICE_PACK_PARENT "Software\PoE2 Price Checker"
!define VOICE_PACK_KEY "${VOICE_PACK_PARENT}\Voice pack"
!define VOICE_PACK_GAME_DIR "$DOCUMENTS\My Games\Path of Exile 2"

!if ${VOICE_PACK_COUNT} > 0

!ifndef BUILD_UNINSTALLER
  Var voicePackOn     ; "1" to add the clips
  Var voicePackBox    ; the page's checkbox
  Var voicePackAdded  ; how many clips were new
  Var voicePackDir    ; where the clips go

  ; Starts from the last install's choice (off the first time).
  !macro customInit
    ReadRegStr $voicePackOn HKCU "${VOICE_PACK_KEY}" "Enabled"
    ${GetParameters} $R0
    ClearErrors
    ${GetOptions} $R0 "/voicepack" $R1
    ${IfNot} ${Errors}
      StrCpy $voicePackOn "1"
    ${EndIf}
    ClearErrors
    ${GetOptions} $R0 "/novoicepack" $R1
    ${IfNot} ${Errors}
      StrCpy $voicePackOn "0"
    ${EndIf}
    ClearErrors
    ${GetOptions} $R0 "/voicedir=" $voicePackDir
  !macroend

  ; Shown after the folder page, before installing.
  !macro customPageAfterChangeDir
    Page custom voicePackPageShow voicePackPageLeave

    Function voicePackPageShow
      ${If} ${isUpdated}
        Abort
      ${EndIf}
      !insertmacro MUI_HEADER_TEXT "Spoken item names" "Optional voice pack"
      nsDialogs::Create 1018
      Pop $0
      ${If} $0 == error
        Abort
      ${EndIf}

      ${NSD_CreateLabel} 0 0 100% 24u "Hear valuable drops called out by name (Divine Orb, Mirror of Kalandra...) instead of a beep."
      Pop $0

      ${NSD_CreateCheckbox} 0 32u 100% 12u "&Install the voice pack (${VOICE_PACK_COUNT} clips, ${VOICE_PACK_SIZE_MB} MB)"
      Pop $voicePackBox
      ${If} $voicePackOn == "1"
        ${NSD_Check} $voicePackBox
      ${EndIf}

      ${NSD_CreateLabel} 12u 50u -12u 36u "Clips go to Documents\My Games\Path of Exile 2. The loot filter designer adds them to filters you save, and you can turn them off there."
      Pop $0

      nsDialogs::Show
    FunctionEnd

    Function voicePackPageLeave
      ${NSD_GetState} $voicePackBox $0
      ${If} $0 == ${BST_CHECKED}
        StrCpy $voicePackOn "1"
      ${Else}
        StrCpy $voicePackOn "0"
      ${EndIf}
    FunctionEnd
  !macroend

  !macro customInstall
    ; The game folder and HKCU belong to the player, also in an all-users install.
    ${If} $installMode == "all"
      SetShellVarContext current
    ${EndIf}

    ${If} $voicePackOn == "1"
      ${If} $voicePackDir == ""
        StrCpy $voicePackDir "${VOICE_PACK_GAME_DIR}"
      ${EndIf}
      DetailPrint "Adding spoken item names to $voicePackDir"
      CreateDirectory "$voicePackDir"
      StrCpy $voicePackAdded 0
      !insertmacro voicePackAdd "$voicePackDir" "${VOICE_PACK_KEY}" $voicePackAdded
      DetailPrint "Added $voicePackAdded voice clips (others were already there)"
      WriteRegStr HKCU "${VOICE_PACK_KEY}" "Enabled" "1"
      WriteRegStr HKCU "${VOICE_PACK_KEY}" "Folder" "$voicePackDir"
    ${Else}
      WriteRegStr HKCU "${VOICE_PACK_KEY}" "Enabled" "0"
    ${EndIf}

    ${If} $installMode == "all"
      SetShellVarContext all
    ${EndIf}
  !macroend
!endif

!ifdef BUILD_UNINSTALLER
  ; Not on updates: the next version's installer keeps or adds clips itself.
  !macro customUnInstall
    ${IfNot} ${isUpdated}
      ${If} $installMode == "all"
        SetShellVarContext current
      ${EndIf}

      ReadRegStr $R1 HKCU "${VOICE_PACK_KEY}" "Folder"
      ${If} $R1 == ""
        StrCpy $R1 "${VOICE_PACK_GAME_DIR}"
      ${EndIf}
      ${GetParameters} $R2
      ClearErrors
      ${GetOptions} $R2 "/removevoicepack" $R3
      ${If} ${Errors}
        StrCpy $R3 "ask"
      ${Else}
        StrCpy $R3 "yes"
      ${EndIf}

      ClearErrors
      EnumRegValue $R0 HKCU "${VOICE_PACK_KEY}\Files" 0
      ${IfNot} ${Errors}
      ${AndIf} $R0 != ""
        ${If} $R3 == "ask"
          MessageBox MB_YESNO|MB_ICONQUESTION "Also remove the spoken item names (voice clips) that ${PRODUCT_NAME} added to your Path of Exile 2 folder?$\r$\n$\r$\nLoot filters that use them will stop saying those names." /SD IDNO IDNO +2
          StrCpy $R3 "yes"
        ${EndIf}
        ${If} $R3 == "yes"
          DetailPrint "Removing spoken item names from $R1"
          !insertmacro voicePackRemove "$R1" "${VOICE_PACK_KEY}"
        ${EndIf}
      ${EndIf}
      DeleteRegKey HKCU "${VOICE_PACK_KEY}"
      DeleteRegKey /ifempty HKCU "${VOICE_PACK_PARENT}"

      ${If} $installMode == "all"
        SetShellVarContext all
      ${EndIf}
    ${EndIf}
  !macroend
!endif

!endif ; VOICE_PACK_COUNT > 0
