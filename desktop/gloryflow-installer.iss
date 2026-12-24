; GLORYFLOW AI — Inno Setup 6 Installer Script
; Uses DiskSpanning=yes to support 1.6+ GB offline Whisper AI payloads without hitting 2 GiB PE/NSIS limits.

#ifndef MyAppVersion
  #define MyAppVersion "1.0.0"
#endif

[Setup]
AppId={{B7D2F9A4-8E1C-4C3A-9D5E-1A2B3C4D5E6F}
AppName=GLORYFLOW AI
AppVersion={#MyAppVersion}
AppPublisher=GLORYFLOW AI
CloseApplications=force
RestartApplications=yes
DefaultDirName={autopf}\GLORYFLOW AI
DefaultGroupName=GLORYFLOW AI
AllowNoIcons=yes
OutputDir=..\release\installer
OutputBaseFilename=GLORYFLOW-AI-Windows-Setup
Compression=lzma2/fast
SolidCompression=no
DiskSpanning=yes
DiskSliceSize=1450000000
ArchitecturesAllowed=x64
ArchitecturesInstallIn64BitMode=x64
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DisableProgramGroupPage=yes
WizardStyle=modern
SetupIconFile=..\desktop\icon.ico
UninstallDisplayIcon={app}\icon.ico

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"

[Files]
Source: "..\release\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\desktop\icon.ico"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{autoprograms}\GLORYFLOW AI"; Filename: "{app}\GLORYFLOW AI.exe"; IconFilename: "{app}\icon.ico"
Name: "{autodesktop}\GLORYFLOW AI"; Filename: "{app}\GLORYFLOW AI.exe"; IconFilename: "{app}\icon.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\GLORYFLOW AI.exe"; Description: "{cm:LaunchProgram,GLORYFLOW AI}"; Flags: nowait postinstall skipifsilent
