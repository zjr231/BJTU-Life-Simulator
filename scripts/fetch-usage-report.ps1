<#
.SYNOPSIS
    下载线上匿名使用报告，只取六个汇总文件。

.DESCRIPTION
    通过现有 SSH 身份在服务器执行 /usr/local/sbin/bjtu-usage-report，
    该命令以 bjtu-npc 身份只读打开 playthroughs.sqlite，把汇总文件写进
    一个临时目录。本脚本用一次 tar 流把六个文件打包取回，再请求服务器
    删除该临时目录。

    不会下载 SQLite、game_saves.jsonl、player_events.jsonl 或反馈正文。
    脚本不含密码、密钥和硬编码私钥路径，沿用本机 ~/.ssh/config 与 ssh agent。

.EXAMPLE
    .\scripts\fetch-usage-report.ps1 -Server 47.83.147.12 -RemoteUser bjtu-maint -Show
#>
[CmdletBinding()]
param(
    [Parameter(Mandatory = $true)][string]$Server,
    [Parameter(Mandatory = $true)][string]$RemoteUser,
    [string]$OutputDir = '.\usage-report',
    [string]$RemoteHelper = '/usr/local/sbin/bjtu-usage-report',
    [string]$SshExe = 'ssh',
    [switch]$DryRun,
    [switch]$Show
)

$ErrorActionPreference = 'Stop'
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch {}

$files = @(
    'usage-report.md',
    'usage-summary.csv',
    'usage-daily.csv',
    'usage-funnel.csv',
    'usage-retention.csv',
    'usage-report.json'
)
$target = "$RemoteUser@$Server"
$sshArgs = @('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', '-o', 'ServerAliveInterval=20')
$remoteCommand = "sudo -n -u bjtu-npc $RemoteHelper"

if ($DryRun) {
    Write-Host "ssh $target `"$remoteCommand`""
    Write-Host "ssh $target `"tar -czf - -C <remoteDir> $($files -join ' ')`" > usage-report.tar.gz"
    Write-Host "tar -xzf usage-report.tar.gz -C $OutputDir"
    Write-Host "ssh $target `"sudo -n -u bjtu-npc $RemoteHelper --clean <remoteDir>`""
    return
}

$remoteDir = $null
$archive = Join-Path ([System.IO.Path]::GetTempPath()) ('bjtu-usage-' + [guid]::NewGuid().ToString('N') + '.tar.gz')
$errorFile = "$archive.err"
try {
    $output = & $SshExe @sshArgs $target $remoteCommand 2>&1
    if ($LASTEXITCODE -ne 0) { throw "远程执行失败：$output" }
    $remoteDir = ($output | Where-Object { $_ -match '^/tmp/bjtu-usage\.' } | Select-Object -Last 1)
    if (-not $remoteDir) { throw "没有拿到临时目录：$output" }
    $remoteDir = $remoteDir.Trim()
    Write-Host "服务器报告目录：$remoteDir"

    if (-not (Test-Path -LiteralPath $OutputDir)) {
        New-Item -ItemType Directory -Path $OutputDir -Force | Out-Null
    }
    # One SSH connection carries all six files; repeated scp connections were slow.
    $list = ($files | ForEach-Object { "'" + $_ + "'" }) -join ' '
    $pack = Start-Process -FilePath $SshExe -NoNewWindow -Wait -PassThru `
        -ArgumentList (@('-o', 'BatchMode=yes', '-o', 'ConnectTimeout=10', $target, "tar -czf - -C '$remoteDir' $list")) `
        -RedirectStandardOutput $archive -RedirectStandardError $errorFile
    if ($pack.ExitCode -ne 0) { throw "打包下载失败：$(Get-Content -LiteralPath $errorFile -Raw)" }
    & tar -xzf $archive -C $OutputDir
    if ($LASTEXITCODE -ne 0) { throw '解压报告失败（需要系统自带 tar）' }
    Write-Host "已下载 $($files.Count) 个文件到 $(Resolve-Path -LiteralPath $OutputDir)"

    $summary = Join-Path $OutputDir 'usage-summary.csv'
    if (Test-Path -LiteralPath $summary) { Get-Content -LiteralPath $summary }
    if ($Show) {
        $markdown = Join-Path $OutputDir 'usage-report.md'
        if (Test-Path -LiteralPath $markdown) {
            Write-Host ''
            Get-Content -LiteralPath $markdown -Encoding UTF8 | Write-Host
        }
    }
}
catch {
    Write-Error $_.Exception.Message
    Write-Host ''
    Write-Host '如果提示权限不足，请让服务器管理员执行：' -ForegroundColor Yellow
    Write-Host '  install -m 755 scripts/bjtu-usage-report.sh /usr/local/sbin/bjtu-usage-report'
    Write-Host '  printf ''%bjtu-maint ALL=(bjtu-npc) NOPASSWD: /usr/local/sbin/bjtu-usage-report\n'' >/etc/sudoers.d/bjtu-usage-report'
    Write-Host '  chmod 440 /etc/sudoers.d/bjtu-usage-report && visudo -c'
    exit 1
}
finally {
    Remove-Item -LiteralPath $archive -Force -ErrorAction SilentlyContinue
    Remove-Item -LiteralPath $errorFile -Force -ErrorAction SilentlyContinue
    if ($remoteDir) {
        & $SshExe @sshArgs $target "sudo -n -u bjtu-npc $RemoteHelper --clean $remoteDir" 2>$null | Out-Null
    }
}
exit 0
