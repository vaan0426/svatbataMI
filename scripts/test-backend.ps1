# Runs all tests of the server part.
$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root ".venv\Scripts\python.exe"

Set-Location (Join-Path $root "backend")
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
}
& $py manage.py check
& $py manage.py makemigrations --check --dry-run
& $py manage.py test
