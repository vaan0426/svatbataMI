# Пуска целия проект на този компютър с една команда: сървъра и сайта.
# Отваря http://localhost:3000 в браузъра.
#
#   .\scripts\start-site.ps1
#
# Какво прави, по ред:
#   1. Python и пакетите на сървъра (ако липсват).
#   2. Файловете с местни настройки backend\.env и frontend\.env.local (ако липсват).
#   3. Node.js и пакетите на сайта (ако липсват).
#   4. Базата на компютъра до последната версия и примерните фирми.
#      Само местната база (файл backend\db.sqlite3): ако в backend\.env пише
#      DATABASE_URL (например базата в Neon), скриптът спира, преди да пипне нещо.
#   5. Подготвя сайта (около минута).
#   6. Пуска сървъра и сайта — всеки в свой прозорец — и отваря браузъра.

. (Join-Path $PSScriptRoot "common.ps1")

if ((Test-PortBusy 8000) -or (Test-PortBusy 3000)) {
    Stop-WithError ("Порт 8000 или 3000 вече е зает — вероятно сървърът или сайтът вече работят. " +
        "Затворете старите им прозорци и пуснете скрипта пак.")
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

if (Get-DatabaseUrl) {
    Stop-WithError ("В backend\.env (или в настройките на Windows) е зададена DATABASE_URL — връзка към база извън този компютър " +
        "(например истинската база в Neon). Този скрипт обновява базата и зарежда в нея " +
        "примерните фирми и пробния профил, а това не бива да става в истинската база. " +
        "Спирам, без да съм пипнал нищо. За работа на компютъра изтрийте стойността след " +
        "DATABASE_URL= в backend\.env (редът да остане празен) и пуснете скрипта пак.")
}

Initialize-Python
Initialize-EnvFiles
Initialize-Node
Initialize-NodeModules

Write-Step "Обновявам базата на компютъра"
Push-Location $Backend
try {
    & $Py manage.py migrate --no-input
    if ($LASTEXITCODE -ne 0) { Stop-WithError "Базата не се обнови." }
    Write-Step "Зареждам примерните фирми и пробния профил"
    & $Py manage.py seed_demo --if-enabled
    if ($LASTEXITCODE -ne 0) { Stop-WithError "Примерните данни не се заредиха." }
} finally { Pop-Location }

Write-Step "Подготвям сайта (около минута)"
Push-Location $Frontend
try { & npm.cmd run build } finally { Pop-Location }
if ($LASTEXITCODE -ne 0) { Stop-WithError "Сайтът не се подготви. Грешката е в редовете горе." }

Write-Step "Пускам сървъра и сайта"
# Всеки в свой прозорец: там се виждат заявките, а затварянето на прозореца го спира.
$serverCommand = "`$Host.UI.RawUI.WindowTitle = 'svatbataMI - сървър'; Set-Location '$Backend'; & '$Py' manage.py runserver 127.0.0.1:8000"
$siteCommand = "`$Host.UI.RawUI.WindowTitle = 'svatbataMI - сайт'; Set-Location '$Frontend'; npm.cmd run start -- -p 3000"
$null = Start-Process powershell -ArgumentList "-NoProfile", "-Command", $serverCommand -PassThru
$null = Start-Process powershell -ArgumentList "-NoProfile", "-Command", $siteCommand -PassThru

if (-not (Wait-Url "http://127.0.0.1:8000/healthz" 60)) {
    Stop-WithError "Сървърът не тръгна. Вижте прозореца „svatbataMI - сървър“."
}
if (-not (Wait-Url "http://localhost:3000/" 90)) {
    Stop-WithError "Сайтът не тръгна. Вижте прозореца „svatbataMI - сайт“."
}

Start-Process "http://localhost:3000"

Write-Host ""
Write-Host "Готово. Сайтът е отворен в браузъра: http://localhost:3000" -ForegroundColor Green
Write-Host "Пробният профил: на страницата „Вход“ натиснете „Разгледайте с пробен профил“."
Write-Host ""
Write-Host "Как се спират: затворете двата нови прозореца — „svatbataMI - сървър“ и"
Write-Host "„svatbataMI - сайт“ (или натиснете Ctrl+C във всеки от тях)."
