# ==============================================================================
# pack-zip.ps1 - builds the marketplace submission ZIP for Equity.AI
#
# Layout produced (staging folder -> one ZIP):
#   README.md  HowToSetup.md  CLAUDE.md  CHANGELOG.md  LICENSE-NOTE.md
#   .env.example  docker-compose.yml
#   database/schema.sql, seed.sql, upgrade-<version>.sql   (for the SQL Editor)
#   docs/*                       (optional documentation)
#   Project/*                    (full application source, no build artifacts)
#   Project/database/*           (identical copy, so `bun run db:schema:check`
#                                 and `bun run db:verify` work inside Project/)
#
# The ONE place for the real .env is Project/.env (every target reads it there).
# Secrets are NEVER included: .env and .dev.vars are excluded and the script
# fails if any real-credentials file named .env sneaks into the staging tree.
# ==============================================================================

param(
  [string]$OutZip = ".\Equity.AI.Submission.V1.0.7.zip"
)

$ErrorActionPreference = 'Stop'
$root    = $PSScriptRoot
$staging = Join-Path $root '.package-staging'

# --- pre-flight: never package a tree that fails its own checks ----------------
Push-Location $root
try {
  bun test
  if ($LASTEXITCODE -ne 0) { throw "bun test failed - fix tests before packaging" }
  bun run db:schema:check
  if ($LASTEXITCODE -ne 0) { throw "database/*.sql is stale - run: bun run db:schema" }
  bun run db:verify
  if ($LASTEXITCODE -ne 0) { throw "db:verify failed - schema/seed/upgrade scripts do not run on a clean database" }
} finally { Pop-Location }

if (Test-Path $staging) { Remove-Item $staging -Recurse -Force }
if (Test-Path $OutZip)  { Remove-Item $OutZip  -Force }
New-Item -ItemType Directory -Path $staging | Out-Null

function Copy-Top([string]$Name) {
  $src = Join-Path $root $Name
  if (Test-Path $src) { Copy-Item $src (Join-Path $staging $Name) -Force }
}

# --- top-level documents ------------------------------------------------------
foreach ($f in @('README.md','HowToSetup.md','CLAUDE.md','CHANGELOG.md','LICENSE-NOTE.md','.env.example','docker-compose.yml')) {
  Copy-Top $f
}

# --- database install + seed + upgrade ----------------------------------------
$version = (Get-Content (Join-Path $root 'package.json') -Raw | ConvertFrom-Json).version
$dbFiles = @('schema.sql', 'seed.sql', "upgrade-$version.sql")
New-Item -ItemType Directory -Path (Join-Path $staging 'database') | Out-Null
foreach ($f in $dbFiles) {
  $src = Join-Path $root "database\$f"
  if (-not (Test-Path $src)) { throw "Missing database\$f - cannot package" }
  Copy-Item $src (Join-Path $staging "database\$f") -Force
}

# --- docs ---------------------------------------------------------------------
if (Test-Path (Join-Path $root 'docs')) {
  robocopy (Join-Path $root 'docs') (Join-Path $staging 'docs') /E /NFL /NDL /NJH /NJS
  if ($LASTEXITCODE -ge 8) { throw "robocopy failed on docs (exit $LASTEXITCODE)" }
}

# --- application source (Project/) -------------------------------------------
$project = Join-Path $staging 'Project'
New-Item -ItemType Directory -Path $project | Out-Null

# robocopy /XD dirs: never ship build artifacts, deps, VCS or secrets.
# database/ IS copied, so Project/ is self-contained for db:schema:check/db:verify.
robocopy $root $project /E `
  /XD node_modules dist .tanstack .wrangler .git .github .idea .vscode .claude .package-staging docs screenshots `
  /XF .env .env.local .dev.vars *.log audit-prod*.json fix_prod_rls.sql 51daedb83305ec8bc54176f109051c59.png image.png pack-zip.ps1 *.zip settings.local.json `
  README.md CLAUDE.md HowToSetup.md CHANGELOG.md LICENSE-NOTE.md docker-compose.yml `
  /NFL /NDL /NJH /NJS
if ($LASTEXITCODE -ge 8) { throw "robocopy failed on Project (exit $LASTEXITCODE)" }

# Project/.env.example is the template for the one real config file, Project/.env
Copy-Item (Join-Path $root '.env.example') (Join-Path $project '.env.example') -Force

# Project/database must be byte-identical to the top-level database/ copy
foreach ($f in $dbFiles) {
  $a = Get-FileHash (Join-Path $staging "database\$f")
  $b = Get-FileHash (Join-Path $project "database\$f")
  if ($a.Hash -ne $b.Hash) { throw "database\$f differs from Project\database\$f" }
}

# --- safety checks ------------------------------------------------------------
$must = @(
  'README.md','HowToSetup.md','CLAUDE.md','CHANGELOG.md','LICENSE-NOTE.md','.env.example',
  'docker-compose.yml','database\schema.sql','database\seed.sql',"database\upgrade-$version.sql",
  'Project\.env.example','Project\database\schema.sql','Project\database\seed.sql',"Project\database\upgrade-$version.sql",
  'Project\package.json','Project\bun.lock','Project\supabase\migrations',
  'Project\src','Project\wrangler.jsonc','Project\vite.config.ts',
  'Project\vercel.json','Project\tests','Project\scripts\build-schema.mjs','Project\scripts\verify-db.ts',
  'docs\screenshots\dashboard.png'
)
foreach ($m in $must) {
  if (-not (Test-Path (Join-Path $staging $m))) { throw "Staging is missing required path: $m" }
}

# no local tooling settings or scratch images
$junk = Get-ChildItem $staging -Recurse -Force |
  Where-Object { $_.Name -eq '.claude' -or $_.Name -eq 'settings.local.json' -or $_.FullName -like '*\Project\screenshots*' }
if ($junk) { throw ($junk.FullName | ForEach-Object { "LOCAL FILE PRESENT: $_" } | Out-String) }

# no secrets anywhere in the staging tree
$envFiles = Get-ChildItem $staging -Recurse -Force -File |
  Where-Object { $_.Name -eq '.env' -or $_.Name -eq '.env.local' -or $_.Name -eq '.dev.vars' }
if ($envFiles) { throw ($envFiles.FullName | ForEach-Object { "SECRET FILE PRESENT: $_" } | Out-String) }

# report the un-compressed staging size
$totalBytes = (Get-ChildItem $staging -Recurse -Force -File | Measure-Object Length -Sum).Sum
Write-Host ("Staging size: {0:N1} MB" -f ($totalBytes / 1MB))

$zipPath = Join-Path $root $OutZip
# Use bsdtar (ships with Windows 10+) instead of Compress-Archive:
# Compress-Archive (PS 5.1) writes backslash entry separators, which violates
# the ZIP spec and breaks extraction on Linux/macOS unzip tools.
tar -a -cf $zipPath -C $staging .
Write-Host ("Created {0} ({1:N1} MB)" -f $zipPath, ((Get-Item $zipPath).Length / 1MB))

# keep the staging tree for inspection; remove if you prefer:
# Remove-Item $staging -Recurse -Force
