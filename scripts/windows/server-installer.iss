; All-in-one offline Windows installer for patient-adt-server.
; Bundles the server binary, seed tool, setup/service scripts, and the official PostgreSQL installer.
; Built on windows-latest inside .github/workflows/release.yml.

#ifndef AppVersion
  #define AppVersion "0.1.0"
#endif

#ifndef PgInstallerPath
  #define PgInstallerPath "postgresql-setup.exe"
#endif

[Setup]
AppId={{9F6E82B4-7D1E-4C48-B3F9-8E24B5B61C01}
AppName=دخول وخروج المرضى - الخادم المركزي
AppVersion={#AppVersion}
AppPublisher=patient-systems
DefaultDirName={sd}\patient-adt-server
DisableProgramGroupPage=yes
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputBaseFilename=patient-adt-server-setup
OutputDir=..\..\target\installer
SetupIconFile=..\..\apps\client\src-tauri\icons\icon.ico
UninstallDisplayIcon={app}\patient-adt-server.exe
Compression=lzma2/fast
SolidCompression=no
WizardStyle=modern
CloseApplications=yes

[Languages]
#ifdef UseArabic
Name: "arabic"; MessagesFile: "compiler:Languages\Arabic.isl"
#else
Name: "english"; MessagesFile: "compiler:Default.isl"
#endif

[Files]
Source: "..\..\target\release\patient-adt-server.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\target\release\patient-adt-seed.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "setup-server.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "install-server-service.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "uninstall-server-service.ps1"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\.env.example"; DestDir: "{app}"; Flags: ignoreversion
; Already compressed installer — store without recompressing, then remove after setup completes.
Source: "{#PgInstallerPath}"; DestDir: "{app}"; Flags: ignoreversion nocompression deleteafterinstall

[Run]
Filename: "powershell.exe"; Parameters: "-ExecutionPolicy Bypass -File ""{app}\setup-server.ps1"" -InstallDir ""{app}"" -PauseAtEnd"; Flags: waituntilterminated runascurrentuser skipifsilent; StatusMsg: "Setting up PostgreSQL and patient-adt-server service..."
Filename: "powershell.exe"; Parameters: "-ExecutionPolicy Bypass -File ""{app}\setup-server.ps1"" -InstallDir ""{app}"""; Flags: waituntilterminated runhidden; Check: WizardSilent

[UninstallRun]
; Removes the Windows Service and Firewall rules while preserving .env, backups, and PostgreSQL data.
Filename: "powershell.exe"; Parameters: "-ExecutionPolicy Bypass -File ""{app}\uninstall-server-service.ps1"""; Flags: runhidden waituntilterminated; RunOnceId: "UninstallPatientAdtService"

[Code]
function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  ResultCode: Integer;
begin
  Result := '';
  // Stop existing Windows Service before overwriting patient-adt-server.exe during upgrades.
  Exec('sc.exe', 'stop patient-adt-server', '', SW_HIDE, ewWaitUntilTerminated, ResultCode);
  Sleep(2000);
end;
