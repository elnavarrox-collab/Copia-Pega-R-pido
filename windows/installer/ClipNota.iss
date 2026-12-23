#define AppName "ClipNota"
#define AppVersion "0.1.0"
#define AppPublisher "ClipNota"

[Setup]
AppId={{A6C1D5F2-9B24-4E18-AC37-0B4D2A7E915C}
AppName={#AppName}
AppVersion={#AppVersion}
AppPublisher={#AppPublisher}
DefaultDirName={localappdata}\Programs\ClipNota
DefaultGroupName={#AppName}
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesInstallIn64BitMode=x64
OutputDir=..\..\artifacts
OutputBaseFilename=ClipNota-Setup-{#AppVersion}
SetupIconFile=
Compression=lzma2
SolidCompression=yes
WizardStyle=modern
UninstallDisplayIcon={app}\ClipNota.exe

[Files]
Source: "..\..\publish\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "MicrosoftEdgeWebview2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Icons]
Name: "{autoprograms}\ClipNota"; Filename: "{app}\ClipNota.exe"
Name: "{autodesktop}\ClipNota"; Filename: "{app}\ClipNota.exe"; Tasks: desktopicon

[Tasks]
Name: "desktopicon"; Description: "Crear acceso directo en el escritorio"; GroupDescription: "Accesos directos:"

[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Comprobando el componente de Microsoft Edge WebView2..."; Flags: waituntilterminated
Filename: "{app}\ClipNota.exe"; Description: "Abrir ClipNota"; Flags: postinstall nowait skipifsilent

[Code]
function InitializeSetup(): Boolean;
begin
  Result := IsWin64;
  if not Result then
    MsgBox('ClipNota requiere Windows de 64 bits.', mbError, MB_OK);
end;
