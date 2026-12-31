<#
.SYNOPSIS
    Safely initialize or repair Restora's PostgreSQL role and database on Windows
    without deleting existing data or volumes.
#>
[CmdletBinding()]
param(
    [string]$EnvFile = (Join-Path (Resolve-Path "$PSScriptRoot\..\..") ".env"),
    [string]$PgAdminUser = "postgres"
)

$ErrorActionPreference = "Stop"

$pgService = Get-Service -Name "*postgres*" -ErrorAction SilentlyContinue | Select-Object -First 1
if (-not $pgService) {
    throw "No PostgreSQL Windows service was found. Install PostgreSQL 18 or start your PostgreSQL server."
}
if ($pgService.Status -ne "Running") {
    throw "PostgreSQL service '$($pgService.Name)' is currently '$($pgService.Status)'. Start it with: Start-Service '$($pgService.Name)'"
}
Write-Host "Detected running PostgreSQL service: $($pgService.Name)"

if (-not (Test-Path $EnvFile)) {
    throw "Environment file not found: $EnvFile. Copy .env.example to .env first."
}

$envMap = @{}
Get-Content $EnvFile | ForEach-Object {
    $line = $_.Trim()
    if ($line -and -not $line.StartsWith("#") -and $line.Contains("=")) {
        $parts = $line.Split("=", 2)
        $envMap[$parts[0].Trim()] = $parts[1].Trim().Trim('"').Trim("'")
    }
}

$pgHost = if ($envMap["POSTGRES_HOST"]) { $envMap["POSTGRES_HOST"] } else { "localhost" }
$pgPort = if ($envMap["POSTGRES_PORT"]) { $envMap["POSTGRES_PORT"] } else { "5432" }
$pgDb = if ($envMap["POSTGRES_DB"]) { $envMap["POSTGRES_DB"] } else { "restora_db" }
$pgUser = if ($envMap["POSTGRES_USER"]) { $envMap["POSTGRES_USER"] } else { "restora_user" }
$pgPass = $envMap["POSTGRES_PASSWORD"]

if (-not $pgPass -or $pgPass -like "*change-me*") {
    $sec = Read-Host "Enter desired password for PostgreSQL user '$pgUser'" -AsSecureString
    $bstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec)
    try {
        $pgPass = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($bstr)
    } finally {
        [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($bstr)
    }
}

$psql = Get-ChildItem "C:\Program Files\PostgreSQL\*\bin\psql.exe" -ErrorAction SilentlyContinue |
    Sort-Object FullName -Descending |
    Select-Object -First 1 -ExpandProperty FullName

if (-not $psql) {
    $psqlCmd = Get-Command psql -ErrorAction SilentlyContinue
    if ($psqlCmd) { $psql = $psqlCmd.Source }
}

if (-not $psql) {
    throw "psql.exe was not found. Install PostgreSQL 16+ or ensure psql is on PATH."
}

$adminSec = Read-Host "Enter PostgreSQL superuser ('$PgAdminUser') password" -AsSecureString
$adminBstr = [System.Runtime.InteropServices.Marshal]::SecureStringToBSTR($adminSec)
try {
    $env:PGPASSWORD = [System.Runtime.InteropServices.Marshal]::PtrToStringAuto($adminBstr)
} finally {
    [System.Runtime.InteropServices.Marshal]::ZeroFreeBSTR($adminBstr)
}

try {
    $escapedPass = $pgPass.Replace("'", "''")
    $roleExists = & $psql -h $pgHost -p $pgPort -U $PgAdminUser -d postgres -tAc "SELECT 1 FROM pg_roles WHERE rolname = '$pgUser'"
    if ($LASTEXITCODE -ne 0) {
        throw "Failed to authenticate to PostgreSQL as '$PgAdminUser' (exit code $LASTEXITCODE)."
    }
    if ($roleExists -eq "1") {
        Write-Host "Updating password for existing role '$pgUser' (preserving all data)..."
        & $psql -h $pgHost -p $pgPort -U $PgAdminUser -d postgres -v ON_ERROR_STOP=1 -c "ALTER USER ""$pgUser"" WITH PASSWORD '$escapedPass';" | Out-Null
    } else {
        Write-Host "Creating role '$pgUser'..."
        & $psql -h $pgHost -p $pgPort -U $PgAdminUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE USER ""$pgUser"" WITH PASSWORD '$escapedPass';" | Out-Null
    }
    if ($LASTEXITCODE -ne 0) { throw "Failed creating/updating role '$pgUser'." }

    $dbExists = & $psql -h $pgHost -p $pgPort -U $PgAdminUser -d postgres -tAc "SELECT 1 FROM pg_database WHERE datname = '$pgDb'"
    if ($dbExists -ne "1") {
        Write-Host "Creating database '$pgDb' owned by '$pgUser'..."
        & $psql -h $pgHost -p $pgPort -U $PgAdminUser -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE ""$pgDb"" OWNER ""$pgUser"";" | Out-Null
    } else {
        Write-Host "Database '$pgDb' already exists; ensuring ownership and schema privileges..."
    }
    if ($LASTEXITCODE -ne 0) { throw "Failed creating database '$pgDb'." }

    & $psql -h $pgHost -p $pgPort -U $PgAdminUser -d $pgDb -v ON_ERROR_STOP=1 -c "GRANT ALL PRIVILEGES ON DATABASE ""$pgDb"" TO ""$pgUser""; GRANT USAGE, CREATE ON SCHEMA public TO ""$pgUser"";" | Out-Null
    if ($LASTEXITCODE -ne 0) { throw "Failed granting privileges on '$pgDb'." }
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}

# Verify application user connection without printing credentials
$env:PGPASSWORD = $pgPass
try {
    & $psql -h $pgHost -p $pgPort -U $pgUser -d $pgDb -tAc "SELECT 1;" | Out-Null
    if ($LASTEXITCODE -ne 0) {
        throw "Verification failed for '$pgUser' on '$pgDb'."
    }
    Write-Host "PostgreSQL verification succeeded for user '$pgUser' on database '$pgDb'."
} finally {
    Remove-Item Env:PGPASSWORD -ErrorAction SilentlyContinue
}
