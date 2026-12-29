; アプリが使う人ごとに作った登録を消す。更新では消さない。

; src/shared/app.ts のTOAST_IDと合わせる
!define /ifndef TOAST_ID "{738DFC32-40B1-49F9-A28C-3C9E2088122F}"

; 通知のために、Electronがその人のスタートメニューに作ったショートカットを消す。
; 本人が書き換えられる場所なので、管理者の権限では触らず、本人(エクスプローラーを動かしている人)の権限で消す
!macro deleteToastShortcut NAME
  System::Store S
  System::Call 'user32::GetShellWindow() p .r1'
  System::Call 'user32::GetWindowThreadProcessId(p r1, *i .r2)'
  System::Call 'kernel32::OpenProcess(i 0x1000, i 0, i r2) p .r1' ; PROCESS_QUERY_LIMITED_INFORMATION
  System::Call 'advapi32::OpenProcessToken(p r1, i 0xE, *p .r3)' ; TOKEN_DUPLICATE | TOKEN_IMPERSONATE | TOKEN_QUERY
  System::Call 'shell32::SHGetFolderPath(p 0, i 2, p r3, i 0, t .r4) i .r5' ; CSIDL_PROGRAMS
  System::Call 'advapi32::ImpersonateLoggedOnUser(p r3) i .r2'
  ${if} $2 != 0
    ${if} $5 == 0
      Delete "$4\${NAME}.lnk"
    ${endIf}
    System::Call 'advapi32::RevertToSelf()'
  ${endIf}
  System::Call 'kernel32::CloseHandle(p r3)'
  System::Call 'kernel32::CloseHandle(p r1)'
  System::Store L
  ClearErrors
!macroend

!macro customUnInstall
  ${ifNot} ${isUpdated}
    System::Store S

    ; 「Windowsと一緒に始める」と、通知の登録。
    ; 許可画面で別の管理者が許可すると、HKCUはその管理者のものになる。今Windowsに入っている人をすべて調べる
    StrCpy $1 0
    ${do}
      EnumRegKey $2 HKU "" $1
      ${if} $2 == ""
        ${exitDo}
      ${endIf}
      IntOp $1 $1 + 1
      DeleteRegValue HKU "$2\Software\Microsoft\Windows\CurrentVersion\Run" "${APP_ID}"
      DeleteRegValue HKU "$2\Software\Microsoft\Windows\CurrentVersion\Explorer\StartupApproved\Run" "${APP_ID}"
      ; 本人が書き換えられる場所なので、中身ごと消さず、Electronが作った分だけを下から消す
      DeleteRegKey /ifempty HKU "$2\Software\Classes\CLSID\${TOAST_ID}\LocalServer32"
      DeleteRegKey /ifempty HKU "$2\Software\Classes\CLSID\${TOAST_ID}"
    ${loop}
    System::Store L

    !insertmacro deleteToastShortcut "${PRODUCT_NAME}"
  ${endIf}
!macroend
