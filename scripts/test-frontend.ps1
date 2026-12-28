# Пуска всички проверки на сайта: правила в кода, типове, проби и пълна подготовка.
# Спира на първата проверка, която не мине.

. (Join-Path $PSScriptRoot "common.ps1")

Initialize-Node
Initialize-NodeModules

Set-Location $Frontend
$checks = @(
    @("lint", "Правила в кода"),
    @("typecheck", "Типове"),
    @("test", "Проби"),
    @("build", "Подготовка на сайта")
)
foreach ($check in $checks) {
    Write-Step $check[1]
    & npm.cmd run $check[0]
    if ($LASTEXITCODE -ne 0) { Stop-WithError "Не мина: $($check[1]). Грешката е в редовете горе." }
}

Write-Host ""
Write-Host "Всички проверки на сайта минаха." -ForegroundColor Green
