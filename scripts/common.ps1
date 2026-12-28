# Общи помощници за скриптовете в тази папка. Сам по себе си не пуска нищо:
# другите скриптове го зареждат с ". (Join-Path $PSScriptRoot 'common.ps1')".

$ErrorActionPreference = "Stop"

$Root = Split-Path -Parent $PSScriptRoot
$Backend = Join-Path $Root "backend"
$Frontend = Join-Path $Root "frontend"
$Py = Join-Path $Root ".venv\Scripts\python.exe"
$NodeDir = "C:\Program Files\nodejs"

function Write-Step([string]$text) {
    Write-Host ""
    Write-Host "== $text" -ForegroundColor Cyan
}

function Stop-WithError([string]$text) {
    Write-Host ""
    Write-Host $text -ForegroundColor Red
    exit 1
}

# Python и пакетите на сървъра. Виртуалната среда се прави само ако я няма.
function Initialize-Python {
    if (-not (Test-Path $Py)) {
        Write-Step "Правя виртуалната среда на Python (.venv)"
        python -m venv (Join-Path $Root ".venv")
        if ($LASTEXITCODE -ne 0 -or -not (Test-Path $Py)) {
            Stop-WithError "Не можах да направя .venv. Нужен е Python 3.13 (python.org)."
        }
    }
    Write-Step "Проверявам пакетите на сървъра"
    & $Py -m pip install --quiet -r (Join-Path $Backend "requirements.txt")
    if ($LASTEXITCODE -ne 0) { Stop-WithError "Пакетите на сървъра не се инсталираха." }
}

# Node.js: ако го няма в пътя на този прозорец, добавя папката, в която се
# инсталира по подразбиране. Само за този прозорец — нищо в Windows не се сменя.
function Initialize-Node {
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        if (Test-Path (Join-Path $NodeDir "node.exe")) {
            $env:Path = "$NodeDir;" + $env:Path
        }
    }
    if (-not (Get-Command node -ErrorAction SilentlyContinue)) {
        Stop-WithError "Не намирам Node.js. Инсталирайте го от nodejs.org и пуснете скрипта пак."
    }
}

# Пакетите на сайта (папка frontend\node_modules). Инсталират се само ако ги няма.
function Initialize-NodeModules {
    if (-not (Test-Path (Join-Path $Frontend "node_modules\next"))) {
        Write-Step "Инсталирам пакетите на сайта (първия път трае няколко минути)"
        Push-Location $Frontend
        try { & npm.cmd ci } finally { Pop-Location }
        if ($LASTEXITCODE -ne 0) { Stop-WithError "Пакетите на сайта не се инсталираха." }
    }
}

function Read-TextFile([string]$path) {
    return [System.IO.File]::ReadAllText($path, [System.Text.Encoding]::UTF8)
}

function Write-TextFile([string]$path, [string]$text) {
    # UTF-8 без BOM — така ги четат и сървърът, и сайтът.
    [System.IO.File]::WriteAllText($path, $text, (New-Object System.Text.UTF8Encoding($false)))
}

# Стойността на KEY=... във файла; $null, ако редът го няма.
function Get-EnvValue([string]$text, [string]$key) {
    $m = [regex]::Match($text, "(?m)^$key=(.*)$")
    if (-not $m.Success) { return $null }
    return $m.Groups[1].Value.Trim()
}

# Слага KEY=стойност: сменя празен ред или добавя нов отдолу с бележка.
function Set-EnvValue([string]$text, [string]$key, [string]$value, [string]$note) {
    if ($null -eq (Get-EnvValue $text $key)) {
        return $text.TrimEnd() + "`n`n# $note`n$key=$value`n"
    }
    return [regex]::Replace($text, "(?m)^$key=.*$", { param($m) "$key=$value" })
}

# Нов случаен ключ (модулът secrets на Python; без .venv — генераторът на Windows).
function New-ProxyKey {
    if (Test-Path $Py) {
        $key = (& $Py -c 'import secrets; print(secrets.token_urlsafe(32))' | Out-String).Trim()
    } else {
        $bytes = New-Object byte[] 32
        [System.Security.Cryptography.RandomNumberGenerator]::Create().GetBytes($bytes)
        $key = [Convert]::ToBase64String($bytes).TrimEnd("=").Replace("+", "-").Replace("/", "_")
    }
    if (-not $key) { Stop-WithError "Не можах да направя общия ключ." }
    return $key
}

# Двата файла с местни настройки — backend\.env и frontend\.env.local.
# Не се качват в GitHub. Каквото вече е попълнено, не се пипа; добавя се само
# липсващото. Общият ключ между сайта и сървъра се измисля тук и не се показва.
# Различен ключ във frontend\.env.local също не се пипа — само се казва.
function Initialize-EnvFiles {
    $beFile = Join-Path $Backend ".env"
    $feFile = Join-Path $Frontend ".env.local"

    if (Test-Path $beFile) { $be = Read-TextFile $beFile }
    else {
        Write-Step "Правя backend\.env"
        $be = Read-TextFile (Join-Path $Backend ".env.example")
    }
    if (-not (Get-EnvValue $be "DEBUG")) {
        $be = Set-EnvValue $be "DEBUG" "true" "true = режим за проби на компютъра."
    }
    if (-not (Get-EnvValue $be "DEMO_DATA")) {
        $be = Set-EnvValue $be "DEMO_DATA" "true" "Примерните фирми и пробният профил (seed_demo)."
    }
    $key = Get-EnvValue $be "FRONTEND_PROXY_KEY"
    if (-not $key) {
        $key = New-ProxyKey
        $be = Set-EnvValue $be "FRONTEND_PROXY_KEY" $key "Общият ключ между сайта и сървъра. Същият стои във frontend\.env.local."
    }
    Write-TextFile $beFile $be

    if (Test-Path $feFile) { $fe = Read-TextFile $feFile }
    else {
        Write-Step "Правя frontend\.env.local"
        $fe = "# Настройки на сайта за този компютър. Не се качват в GitHub.`n"
    }
    if (-not (Get-EnvValue $fe "API_ORIGIN")) {
        $fe = Set-EnvValue $fe "API_ORIGIN" "http://127.0.0.1:8000" "Адресът на сървъра."
    }
    # Ключът на сайта се попълва само ако липсва или е празен. Различен ключ
    # не се пипа: може нарочно да е ключът на сървъра в Render (API_ORIGIN
    # сочи към него). Тогава само се казва, че двата файла се различават.
    $feKey = Get-EnvValue $fe "FRONTEND_PROXY_KEY"
    if (-not $feKey) {
        $fe = Set-EnvValue $fe "FRONTEND_PROXY_KEY" $key "Същият ключ като в backend\.env."
    } elseif ($feKey -ne $key) {
        Write-Host ""
        Write-Host ("Внимание: общият ключ (FRONTEND_PROXY_KEY) във frontend\.env.local не е " +
            "същият като в backend\.env. Оставям го, както е. Ако сайтът трябва да говори " +
            "със сървъра на този компютър, сложете в двата файла един и същ ключ.") -ForegroundColor Yellow
    }
    Write-TextFile $feFile $fe
}

# Стойността на DATABASE_URL от backend\.env (или от средата на прозореца);
# празно, ако я няма. Самата стойност не се показва никъде.
function Get-DatabaseUrl {
    $value = [string]$env:DATABASE_URL
    $beFile = Join-Path $Backend ".env"
    if (-not $value.Trim() -and (Test-Path $beFile)) {
        $m = [regex]::Match((Read-TextFile $beFile), "(?m)^[ \t]*(?:export[ \t]+)?DATABASE_URL[ \t]*=(.*)$")
        if ($m.Success) {
            $value = $m.Groups[1].Value
            # Бележка след стойността („ # ...“) и кавички около нея не са част от нея.
            $value = ($value -replace "[ \t]+#.*$", "").Trim().Trim('"').Trim("'")
        }
    }
    return $value.Trim()
}

# Спира скрипта, ако е зададена връзка към база извън този компютър. $what казва
# какво би направил скриптът с нея. Скриптовете тук са за работа на компютъра, с
# малката местна база (файл backend\db.sqlite3).
function Stop-IfRemoteDatabase([string]$what) {
    if (Get-DatabaseUrl) {
        Stop-WithError ("В backend\.env (или в настройките на Windows) е зададена DATABASE_URL — връзка към база извън този компютър " +
            "(например истинската база в Neon). $what " +
            "Спирам, без да съм пипнал нищо. За работа на компютъра изтрийте стойността след " +
            "DATABASE_URL= в backend\.env (редът да остане празен) и пуснете скрипта пак.")
    }
}

# Дали някоя програма вече слуша на този порт (например пуснат по-рано сайт).
function Test-PortBusy([int]$port) {
    return [bool](Get-NetTCPConnection -LocalPort $port -State Listen -ErrorAction SilentlyContinue)
}

# Чака адресът да отговори; $true, ако отговори навреме.
function Wait-Url([string]$url, [int]$seconds) {
    $deadline = (Get-Date).AddSeconds($seconds)
    while ((Get-Date) -lt $deadline) {
        try {
            $null = Invoke-WebRequest -UseBasicParsing -Uri $url -TimeoutSec 5
            return $true
        } catch {
            if ($_.Exception.Response) { return $true }
            Start-Sleep -Seconds 1
        }
    }
    return $false
}
