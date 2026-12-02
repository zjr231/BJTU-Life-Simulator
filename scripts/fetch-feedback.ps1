<#
.SYNOPSIS
    下载并整理玩家反馈原文。

.DESCRIPTION
    通过现有 SSH 身份执行服务器上的 bjtu-export，只复制 game_feedback.jsonl 和
    player_events.jsonl（用于把 run_id 对应到昵称），在本机生成 feedback.csv 与
    feedback.md。不会下载 game_saves.jsonl 或数据库本身。

.EXAMPLE
    .\scripts\fetch-feedback.ps1 -Server 47.83.147.12 -RemoteUser bjtu-maint -Show
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Server,
    [Parameter(Mandatory = $true)][string]$RemoteUser,
    [string]$OutputDir = '.\feedback',
    [string]$SshExe = 'ssh',
    [string]$ScpExe = 'scp',
    [switch]$DryRun,
    [switch]$Show
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$target = "$RemoteUser@$Server"
$sshArgs = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10')
$remoteCommand = 'sudo -n -u bjtu-npc /usr/local/sbin/bjtu-export'
$tempDir = Join-Path ([System.IO.Path]::GetTempPath()) ('bjtu-feedback-' + [guid]::NewGuid().ToString('N'))

if ($DryRun) {
    Write-Host "ssh $target `"$remoteCommand`""
    Write-Host "$ScpExe ${target}:<remoteDir>/game_feedback.jsonl $tempDir"
    Write-Host "$ScpExe ${target}:<remoteDir>/player_events.jsonl $tempDir"
    Write-Host "node scripts/feedback-report.js $tempDir $OutputDir"
    return
}

$remoteDir = $null
try {
    $output = & $SshExe @sshArgs $target $remoteCommand 2>&1
    if ($LASTEXITCODE -ne 0) { throw "远程导出失败：$output" }
    $remoteDir = ($output | Where-Object { $_ -match '^/tmp/bjtu-analysis-' } | Select-Object -Last 1)
    if (-not $remoteDir) { throw "没有拿到临时目录：$output" }
    $remoteDir = $remoteDir.Trim()
    Write-Host "服务器导出目录：$remoteDir"

    New-Item -ItemType Directory -Path $tempDir -Force | Out-Null
    # One SSH connection carries both files; per-file scp connections were slow.
    $archive = Join-Path ([System.IO.Path]::GetTempPath()) ('bjtu-feedback-' + [guid]::NewGuid().ToString('N') + '.tar.gz')
    $errorFile = "$archive.err"
    $pack = Start-Process -FilePath $SshExe -NoNewWindow -Wait -PassThru `
        -ArgumentList (@('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', $target,
            "tar -czf - -C '$remoteDir' game_feedback.jsonl player_events.jsonl")) `
        -RedirectStandardOutput $archive -RedirectStandardError $errorFile
    if ($pack.ExitCode -ne 0) { throw "打包下载失败：$(Get-Content -LiteralPath $errorFile -Raw)" }
    & tar -xzf $archive -C $tempDir
    Remove-Item -LiteralPath $archive -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $errorFile -Force -ErrorAction SilentlyContinue

    $script = Join-Path $PSScriptRoot 'feedback-report.js'
    & node $script $tempDir $OutputDir
    if ($LASTEXITCODE -ne 0) { throw '生成反馈报表失败' }

    if ($Show) {
        $markdown = Join-Path $OutputDir 'feedback.md'
        if (Test-Path -LiteralPath $markdown) {
            Write-Host ''
            Get-Content -LiteralPath $markdown -Encoding UTF8 | Write-Host
        }
    }
}
catch {
    Write-Error $_.Exception.Message
    Write-Host ''
    Write-Host '如果提示权限不足，请确认服务器已安装 /usr/local/sbin/bjtu-export 并授权给 bjtu-maint。' -ForegroundColor Yellow
    exit 1
}
finally {
    if (Test-Path -LiteralPath $tempDir) { Remove-Item -LiteralPath $tempDir -Recurse -Force -ErrorAction SilentlyContinue }
    if ($remoteDir) {
        # The export directory belongs to bjtu-npc; clean it quietly, root may be needed.
        & $SshExe @sshArgs $target "rm -rf $remoteDir 2>/dev/null" 2>$null | Out-Null
    }
}
exit 0
