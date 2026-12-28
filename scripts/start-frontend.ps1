# Пуска само сайта на този компютър, в режим за работа по него: http://localhost:3000
# Промените в кода се виждат веднага след презареждане на страницата.
# Сървърът трябва да работи в друг прозорец (.\scripts\start-backend.ps1),
# иначе страниците казват, че сървърът не отговаря.
# Спира се с Ctrl+C или със затваряне на прозореца.

. (Join-Path $PSScriptRoot "common.ps1")

if (Test-PortBusy 3000) {
    Stop-WithError "Порт 3000 вече е зает — вероятно сайтът вече работи. Затворете стария прозорец и опитайте пак."
}

Initialize-EnvFiles
Initialize-Node
Initialize-NodeModules

Write-Step "Пускам сайта на http://localhost:3000 (спира се с Ctrl+C)"
Set-Location $Frontend
& npm.cmd run dev -- -p 3000
