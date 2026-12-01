[CmdletBinding()]
param([switch]$Remove)

$ErrorActionPreference = 'Stop'
$install = 'D:\Projekt\Omnira\Verifiering\office-dashboard-launcher\app'
$key = 'HKCU:\Software\Classes\omnira-office-current'
$effective = 'Registry::HKEY_CLASSES_ROOT\omnira-office-current'
$python = (Get-Command pythonw.exe -CommandType Application).Source
$command = '"{0}" -I -B "{1}\office_current.py" "%1"' -f $python, $install
$owner = 'Omnira.CurrentOffice.v1'

foreach ($path in @($effective, $key)) {
    if (Test-Path $path) {
        if ((Get-Item $path).GetValue('OmniraOwner') -ne $owner -or
            (Get-Item "$path\shell\open\command").GetValue('') -ne $command) {
            throw 'A different application owns this URL scheme.'
        }
    }
}
if ($Remove) {
    if (Test-Path $key) { Remove-Item -LiteralPath $key -Recurse }
    return
}
New-Item -ItemType Directory -Force -Path $install | Out-Null
foreach ($file in @('office_launcher.py', 'office_current.py')) {
    Copy-Item -LiteralPath (Join-Path $PSScriptRoot $file) -Destination "$install\$file.new"
    Move-Item -Force -LiteralPath "$install\$file.new" -Destination "$install\$file"
}
New-Item -Path "$key\shell\open\command" -Force | Out-Null
Set-Item -Path "$key\shell\open\command" -Value $command
Set-Item -Path $key -Value 'URL:Omnira Office'
New-ItemProperty -Path $key -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
New-ItemProperty -Path $key -Name 'OmniraOwner' -Value $owner -PropertyType String -Force | Out-Null
