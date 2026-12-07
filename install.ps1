param(
    [Parameter(Mandatory = $true, HelpMessage = "Obsidian 库的根目录")]
    [string]$Vault
)

$ErrorActionPreference = "Stop"
$source = $PSScriptRoot
$vaultPath = (Resolve-Path -LiteralPath $Vault).Path
$configPath = Join-Path $vaultPath ".obsidian"

if (-not (Test-Path -LiteralPath $configPath -PathType Container)) {
    throw "这个目录不是 Obsidian 库（缺少 .obsidian）：$vaultPath"
}

$target = Join-Path $configPath "plugins/sidebar-pdf-reader"
New-Item -ItemType Directory -Force -Path $target | Out-Null

foreach ($file in @("manifest.json", "main.js", "styles.css")) {
    $from = Join-Path $source $file
    if (-not (Test-Path -LiteralPath $from -PathType Leaf)) {
        throw "缺少构建产物：$from。请先运行 npm run build。"
    }
    Copy-Item -LiteralPath $from -Destination (Join-Path $target $file) -Force
}

Write-Host ""
Write-Host "已安装到：$target" -ForegroundColor Green
Write-Host "接下来在 Obsidian 中打开：设置 -> 第三方插件 -> 启用 Sidebar PDF Reader" -ForegroundColor Cyan
Write-Host "如果“第三方插件”被限制，请先关闭安全模式。" -ForegroundColor DarkGray
