; All-in-one silent offline Windows installer for patient-adt-server.
; Bundles trimmed portable PostgreSQL 16 binaries (private isolated cluster on port 5439),
; VC++ runtime redistributable (installed silently only if missing), and patient-adt-server.
; Runs setup hidden without PowerShell/console windows.

#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif

#ifndef PgPortableDir
  #define PgPortableDir "..\..\target\pgsql-portable"
#endif

#ifndef VcRedistPath
  #define VcRedistPath "..\..\target\vc_redist.x64.exe"
#endif

[Setup]
AppId={{9F6E82B4-7D1E-4C48-B3F9-8E24B5B61C01}
AppName=دخول وخروج المرضى - الخادم المركزي
AppVersion={#AppVersion}
AppPublisher=patient-systems
DefaultDirName={autopf}\patient-adt-server
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=patient-adt-server-setup
OutputDir=..\..\target\installer
SetupIconFile=..\..\apps\client\src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\patient-adt-server.exe
Compression=lzma2/normal
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
#ifdef UseArabic
Name: "arabic"; MessagesFile: "compiler:Languages\Arabic.isl"
#else
Name: "english"; MessagesFile: "compiler:Default.isl"
#endif

[Messages]
FinishedLabelNoIcons=تم تثبيت وتشغيل خادم «دخول وخروج المرضى» بنجاح في الخلفية.%n%nالخطوة التالية: افتح تطبيق «دخول وخروج المرضى» على هذا الجهاز أو أي جهاز استقبال لإتمام الإعداد الأولي (اسم المستشفى وحساب المدير).

[Dirs]
Name: "{commonappdata}\patient-adt"; Permissions: admins-full system-full
Name: "{commonappdata}\patient-adt\logs"; Permissions: admins-full system-full
Name: "{commonappdata}\patient-adt\backups"; Permissions: admins-full system-full
Name: "{commonappdata}\patient-adt\updates"; Permissions: admins-full system-full

[Files]
Source: "..\..\target\release\patient-adt-server.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\target\release\patient-adt-seed.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "setup-server.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "install-server-service.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "uninstall-server-service.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\.env.example"; DestDir: "{app}"; Flags: ignoreversion
; Trimmed portable PostgreSQL 16 (bin/lib/share only — no pgAdmin/StackBuilder/docs).
Source: "{#PgPortableDir}\*"; DestDir: "{app}\pgsql"; Flags: ignoreversion recursesubdirs createallsubdirs
; Microsoft Visual C++ Redistributable x64 (invoked only if vcruntime140_1.dll is absent).
Source: "{#VcRedistPath}"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Run]
; Hidden setup without console/PowerShell windows shown to the user.
Filename: "powershell.exe"; \
  Parameters: "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""{app}\setup-server.ps1"" -InstallDir ""{app}"" -DataDir ""{commonappdata}\patient-adt"" -VcRedistExe ""{tmp}\vc_redist.x64.exe"""; \
  Flags: waituntilterminated runhidden; \
  StatusMsg: "جاري تهيئة قاعدة البيانات وتشغيل خدمة الخادم..."

[UninstallRun]
; Removes Windows Services and Firewall rules while preserving hospital data in ProgramData\patient-adt.
Filename: "powershell.exe"; \
  Parameters: "-NoProfile -NonInteractive -WindowStyle Hidden -ExecutionPolicy Bypass -File ""{app}\uninstall-server-service.ps1"" -RemoveDatabaseService"; \
  Flags: runhidden waituntilterminated; \
  RunOnceId: "UninstallPatientAdtService"

[Code]
var
  SetupExitFailed: Boolean;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
  StopCmd: String;
begin
  Result := '';
  SetupExitFailed := False;
  // Clear previous success marker so upgrades cannot mask a setup failure.
  DeleteFile(ExpandConstant('{commonappdata}\patient-adt\logs\setup-ok.flag'));
  // Stop both server and private PostgreSQL services and wait until stopped
  // so Inno Setup can overwrite patient-adt-server.exe and pgsql binaries cleanly on upgrade.
  StopCmd :=
    '-NoProfile -NonInteractive -WindowStyle Hidden -Command "' +
    'foreach ($n in ''patient-adt-server'',''patient-adt-postgres'') { ' +
    '$s = Get-Service -Name $n -ErrorAction SilentlyContinue; ' +
    'if ($s -and $s.Status -ne ''Stopped'') { ' +
    'Stop-Service -Name $n -Force -ErrorAction SilentlyContinue; ' +
    'for ($i=0; $i -lt 40; $i++) { $s.Refresh(); if ($s.Status -eq ''Stopped'') { break }; Start-Sleep -Milliseconds 400 } } }"';
  Exec('powershell.exe', StopCmd, '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if CurStep = ssPostInstall then
  begin
    if not FileExists(ExpandConstant('{commonappdata}\patient-adt\logs\setup-ok.flag')) then
    begin
      SetupExitFailed := True;
      // Never block silent/unattended installs (/SILENT or /VERYSILENT) with a modal MsgBox.
      if not WizardSilent() then
      begin
        MsgBox(
          'تعذرت تهيئة الخادم تلقائيًا. يرجى مراجعة ملف السجل التالي لمعرفة السبب:' + #13#10 +
          ExpandConstant('{commonappdata}\patient-adt\logs\setup.log'),
          mbError, MB_OK);
      end;
    end;
  end;
end;

procedure CurPageChanged(CurPageID: Integer);
begin
  if (CurPageID = wpFinished) and SetupExitFailed then
  begin
    WizardForm.FinishedLabel.Caption :=
      'اكتمل نسخ الملفات، لكن تعذرت تهيئة خدمة الخادم تلقائيًا.' + #13#10 +
      'يرجى مراجعة ملف السجل: ' + ExpandConstant('{commonappdata}\patient-adt\logs\setup.log');
  end;
end;
