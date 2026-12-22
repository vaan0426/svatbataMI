# Starts the server part on this computer: http://127.0.0.1:8000
# Admin panel: http://127.0.0.1:8000/admin/
$root = Split-Path -Parent $PSScriptRoot
$py = Join-Path $root ".venv\Scripts\python.exe"

if (-not (Test-Path $py)) {
    python -m venv (Join-Path $root ".venv")
}
& $py -m pip install --quiet -r (Join-Path $root "backend\requirements.txt")

Set-Location (Join-Path $root "backend")
if (-not (Test-Path ".env")) {
    Copy-Item ".env.example" ".env"
}
& $py manage.py migrate --no-input
& $py manage.py runserver
