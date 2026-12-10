param([Parameter(Mandatory=$true)][string]$SandboxRoot)
$ErrorActionPreference = 'Stop'
$root = [IO.Path]::GetFullPath($SandboxRoot)
$package = [IO.Path]::GetFullPath((Join-Path $root 'output/sandbox-uat-20261210-r15'))
if (-not $package.StartsWith($root.TrimEnd('\') + '\', [StringComparison]::OrdinalIgnoreCase)) { throw 'Invalid package path.' }
$overlay = Join-Path $package 'frontend-overlay'
$server = Join-Path $root 'tmp/r17-native-20261204/serve-sandbox-r17.cjs'
& 'C:/Program Files/nodejs/node.exe' $server --overlay $overlay --verify-only
if ($LASTEXITCODE -ne 0) { throw 'Sandbox manifest verification failed.' }
$listeners = @(Get-NetTCPConnection -LocalPort 59514 -State Listen -ErrorAction SilentlyContinue)
if ($listeners.Count -gt 1) { throw 'Unknown listener count; no process stopped.' }
if ($listeners.Count -eq 1) {
    $ownerId = $listeners[0].OwningProcess
    $current = Get-CimInstance Win32_Process -Filter "ProcessId=$ownerId"
    $oldOverlay = Join-Path $root 'output/sandbox-uat-20261209-r14/frontend-overlay'
    $known = $current.CommandLine -like "*$oldOverlay*" -or $current.CommandLine -like "*$overlay*"
    if (-not $known -or $current.CommandLine -notlike "*$server*" -or $current.CommandLine -notmatch '--port 59514(?:\s|$)') { throw 'Unknown listener; no process stopped.' }
    & "$env:SystemRoot/System32/taskkill.exe" /PID $ownerId /F
    if ($LASTEXITCODE -ne 0) { throw 'Verified old Sandbox process could not be stopped.' }
    Start-Sleep -Milliseconds 300
}
$launch = Get-Content -LiteralPath (Join-Path $root 'output/sandbox-frontend-c2-20261124/launch-paths.json') -Raw | ConvertFrom-Json
$pinPath = $launch.owner_existing_pin_path
if ([IO.Path]::GetFileName($pinPath) -ne 'sandbox-pin.local.js') { throw 'Owner pin path required.' }
$arguments = @('"' + $server + '"', '--overlay', '"' + $overlay + '"', '--pin-from', '"' + $pinPath + '"', '--port', '59514')
$process = Start-Process -FilePath 'C:/Program Files/nodejs/node.exe' -ArgumentList $arguments -WorkingDirectory $root -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $package 'server.stdout.log') -RedirectStandardError (Join-Path $package 'server.stderr.log')
$ready = $false
for ($attempt=0; $attempt -lt 30; $attempt++) {
    try {
        $response = Invoke-WebRequest 'http://127.0.0.1:59514/assets/js/pages/request-order.js' -UseBasicParsing -TimeoutSec 2
        if ($response.StatusCode -eq 200 -and $response.Content -match 'function _roSiteInventoryCell_') { $ready=$true; break }
    } catch { }
    Start-Sleep -Milliseconds 200
}
if (-not $ready) { throw 'R15 readiness failed.' }
@{pid=$process.Id;port=59514;url='http://127.0.0.1:59514/';frontend='R15';backend_deployed=$false} | ConvertTo-Json | Set-Content -LiteralPath (Join-Path $package 'server.process.json') -Encoding UTF8
Write-Output ('Started Sandbox R15 PID ' + $process.Id + ' on http://127.0.0.1:59514/')
