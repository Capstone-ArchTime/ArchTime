<#
.SYNOPSIS
  Runs ONE independent, read-only Codex CLI review for an ArchTime task (Claude Code <-> Codex collaboration).

.DESCRIPTION
  Wraps the command verified on this machine (13/12/2026):
      $null | codex exec --sandbox read-only -m <model> -o <output-file> "<prompt>"
  Guarantees:
    - Sandbox is always read-only. No bypass / full-auto / extra pass-through flags exist in this script.
    - Never reads or prints Codex authentication files. The only file read under ~/.codex is models_cache.json,
      and only its "slug" values, to list alternatives when the requested model fails.
    - Refuses to run inside a Codex sandbox or inside another review run (no recursion; Codex cannot call Claude
      or this script back).
    - At most 3 review cycles per task id (counted in the transient state folder); stops instead of looping.
    - Transient prompt, log, raw response and metadata go OUTSIDE the repository (%TEMP%\archtime-ai\<TaskId>).
    - A sanitized copy (secrets, e-mail addresses and user-profile paths redacted) is written next to the raw one;
      only that copy may be published into docs/ai-collaboration/responses (switch -Publish).
    - Records the reviewed commit, branch, upstream and working-tree scope.
    - If the model is unavailable, reports the error and the available model slugs; never switches model silently.

.EXAMPLE
  .\scripts\ai\invoke-codex-review.ps1 -TaskId DF-20261213-01 -Mode design -Cycle 1 `
      -PromptFile docs\ai-collaboration\tasks\DF-20261213-01.md `
      -ContextFiles docs\design-finalization\13-critical-path-and-realtime.md, docs\design-finalization\prototypes\critical-path

.EXAMPLE
  .\scripts\ai\invoke-codex-review.ps1 -TaskId DF-20261213-01 -Mode design -Prompt "Re-check BR-TSK-05" -DryRun

  Exit codes: 0 OK, 2 invalid input / refused, 3 empty response, 4 model error, 5 codex error, 6 timeout, 7 codex missing
#>
[CmdletBinding()]
param(
  [Parameter(Mandatory = $true)]
  [ValidatePattern('^[A-Za-z0-9][A-Za-z0-9._-]{2,63}$')]
  [string]$TaskId,

  [ValidateSet('design', 'development', 'research', 'documentation')]
  [string]$Mode = 'design',

  [ValidateRange(1, 3)]
  [int]$Cycle = 1,

  [string]$Prompt,
  [string]$PromptFile,
  [string[]]$ContextFiles = @(),

  [ValidatePattern('^[A-Za-z0-9._-]{2,64}$')]
  [string]$Model = 'gpt-6.3-astra',

  [ValidateRange(60, 3600)]
  [int]$TimeoutSeconds = 1800,

  [ValidateSet('read-only')]
  [string]$Sandbox = 'read-only',

  [string]$StateRoot = (Join-Path $env:TEMP 'archtime-ai'),

  [switch]$Publish,
  [switch]$DryRun
)

Set-StrictMode -Version 2.0
$ErrorActionPreference = 'Stop'

function Write-Status([string]$Message) { Write-Host "[codex-review] $Message" }
function Stop-Review([int]$Code, [string]$Message) { Write-Host "[codex-review] ERROR: $Message" -ForegroundColor Red; exit $Code }

# ---------- 1. Recursion guards ----------
if ($env:CODEX_SANDBOX -or $env:CODEX_SANDBOX_NETWORK_DISABLED) {
  Stop-Review 2 'Running inside a Codex sandbox. Codex must not start another review or call Claude.'
}
if ($env:ARCHTIME_AI_REVIEW_ACTIVE) {
  Stop-Review 2 "A review is already running (ARCHTIME_AI_REVIEW_ACTIVE=$($env:ARCHTIME_AI_REVIEW_ACTIVE)). Nested reviews are not allowed."
}

# ---------- 2. Repository and inputs ----------
$repoRoot = (& git rev-parse --show-toplevel 2>$null)
if (-not $repoRoot) { Stop-Review 2 'Not inside a Git repository.' }
$repoRoot = (Resolve-Path -LiteralPath $repoRoot).Path
Set-Location -LiteralPath $repoRoot

if ([string]::IsNullOrWhiteSpace($Prompt) -and [string]::IsNullOrWhiteSpace($PromptFile)) {
  Stop-Review 2 'Give -Prompt or -PromptFile.'
}
$body = ''
if ($PromptFile) {
  $pf = $PromptFile
  if (-not [System.IO.Path]::IsPathRooted($pf)) { $pf = Join-Path $repoRoot $pf }
  if (-not (Test-Path -LiteralPath $pf -PathType Leaf)) { Stop-Review 2 "Prompt file not found: $PromptFile" }
  $body = [System.IO.File]::ReadAllText($pf, [System.Text.Encoding]::UTF8)
}
if ($Prompt) { $body = ($body + "`n" + $Prompt).Trim() }

$forbidden = @('auth.json', '.codex\auth', '.codex/auth', 'id_token', 'refresh_token', 'access_token')
foreach ($f in $forbidden) {
  if ($body.ToLowerInvariant().Contains($f)) { Stop-Review 2 "The prompt references '$f'. Authentication material must never be part of a review." }
}

$ctx = @()
foreach ($c in $ContextFiles) {
  foreach ($part in ($c -split ',')) {
    $p = $part.Trim()
    if (-not $p) { continue }
    $full = $p
    if (-not [System.IO.Path]::IsPathRooted($full)) { $full = Join-Path $repoRoot $p }
    if (-not (Test-Path -LiteralPath $full)) { Stop-Review 2 "Context path not found: $p" }
    $resolved = (Resolve-Path -LiteralPath $full).Path
    if (-not $resolved.StartsWith($repoRoot, [System.StringComparison]::OrdinalIgnoreCase)) { Stop-Review 2 "Context path is outside the repository: $p" }
    $ctx += $resolved.Substring($repoRoot.Length).TrimStart('\', '/').Replace('\', '/')
  }
}

# ---------- 3. Cycle limit (absolute maximum 3 per task) ----------
$taskDir = Join-Path $StateRoot $TaskId
New-Item -ItemType Directory -Force -Path $taskDir | Out-Null
$done = @(Get-ChildItem -LiteralPath $taskDir -Filter 'cycle-*.meta.json' -ErrorAction SilentlyContinue | Where-Object {
    try { (Get-Content -LiteralPath $_.FullName -Raw | ConvertFrom-Json).status -ne 'DRY_RUN' } catch { $true }
  })
if ($done.Count -ge 3) { Stop-Review 2 "Task $TaskId already has $($done.Count) review cycle(s). The absolute maximum is 3." }
if (Test-Path -LiteralPath (Join-Path $taskDir "cycle-$Cycle.meta.json")) {
  $prev = Get-Content -LiteralPath (Join-Path $taskDir "cycle-$Cycle.meta.json") -Raw | ConvertFrom-Json
  if ($prev.status -ne 'DRY_RUN') { Stop-Review 2 "Cycle $Cycle of $TaskId was already run (status $($prev.status)). Use the next cycle number." }
}

# ---------- 4. Git scope ----------
$head = (& git rev-parse HEAD).Trim()
$branch = (& git rev-parse --abbrev-ref HEAD).Trim()
$upstream = ''
# A local branch without an upstream is normal; in Windows PowerShell 5.1 git's stderr would stop the script under
# ErrorActionPreference Stop, so this lookup runs with errors tolerated.
$upstreamRef = $null
try {
  $ErrorActionPreference = 'Continue'
  $upstreamRef = (& git rev-parse --abbrev-ref --symbolic-full-name '@{u}' 2>$null)
  if ($LASTEXITCODE -ne 0) { $upstreamRef = $null }
} catch { $upstreamRef = $null } finally { $ErrorActionPreference = 'Stop' }
if ($upstreamRef) { $upstream = ((& git rev-parse '@{u}').Trim() + " ($upstreamRef)") } else { $upstream = '(no upstream)' }
$porcelain = @(& git status --porcelain)
$modified = @($porcelain | Where-Object { $_ -notmatch '^\?\?' }).Count
$untracked = @($porcelain | Where-Object { $_ -match '^\?\?' }).Count

# ---------- 5. Prompt ----------
$modeText = @{
  design        = 'DESIGN MODE: Claude proposed the design in the files below. Evaluate it independently.'
  development   = 'DEVELOPMENT MODE: review the actual Git diff (git diff, git diff --staged) and the related code.'
  research      = 'RESEARCH MODE: verify consistency of research questions, dataset versions, evaluation scripts, results, reproducibility, statistical claims, limitations and source-code correspondence.'
  documentation = 'DOCUMENTATION MODE: check consistency across source code, business rules, database, API contracts, diagrams, reports and the research paper.'
}[$Mode]

$ctxText = 'none (use the task description)'
if ($ctx.Count -gt 0) { $ctxText = ($ctx | ForEach-Object { "- $_" }) -join "`n" }

$header = @"
You are Codex CLI acting as the INDEPENDENT reviewer for the ArchTime repository, per AGENTS.md.
Task id: $TaskId | Cycle: $Cycle of max 3 | $modeText
Reviewed commit: $head on branch $branch; upstream: $upstream; working tree: $modified modified/staged, $untracked untracked paths (untracked docs ARE part of the review scope).
Hard rules: read-only; do not modify, create or delete any file; do not run git commands that change state; do not call claude, this script or any other AI agent; do not read authentication or credential files; do not use the network beyond what the sandbox allows.
Focus on these paths and their direct dependencies only (do not audit the whole repository):
$ctxText
Output, in Vietnamese: for every finding give ID, severity (Critical/High/Medium/Low), claim, evidence as file:line, why it matters, and a recommendation. Mark your confidence. Say explicitly when something is RESOLVED. End with a one-line verdict.
--- TASK ---
"@
$fullPrompt = $header + "`n" + $body
# Windows PowerShell 5.1 mangles embedded double quotes when passing arguments to native programs: use single quotes.
$fullPrompt = $fullPrompt.Replace('"', "'")
if ($fullPrompt.Length -gt 24000) { Stop-Review 2 "Prompt is $($fullPrompt.Length) characters; keep it under 24000 and reference files instead of pasting them." }

$promptPath = Join-Path $taskDir "cycle-$Cycle.prompt.md"
$logPath = Join-Path $taskDir "cycle-$Cycle.log"
$rawPath = Join-Path $taskDir "cycle-$Cycle.response.md"
$cleanPath = Join-Path $taskDir "cycle-$Cycle.response.sanitized.md"
$metaPath = Join-Path $taskDir "cycle-$Cycle.meta.json"
$exitPath = Join-Path $taskDir "cycle-$Cycle.exitcode"
[System.IO.File]::WriteAllText($promptPath, $fullPrompt, (New-Object System.Text.UTF8Encoding($false)))
$sha = (Get-FileHash -LiteralPath $promptPath -Algorithm SHA256).Hash

$meta = [ordered]@{
  taskId = $TaskId; cycle = $Cycle; mode = $Mode; model = $Model; sandbox = $Sandbox; timeoutSeconds = $TimeoutSeconds
  headCommit = $head; branch = $branch; upstream = $upstream; workingTree = @{ modifiedOrStaged = $modified; untracked = $untracked }
  contextFiles = $ctx; promptSha256 = $sha; promptChars = $fullPrompt.Length
  startedAt = (Get-Date).ToUniversalTime().ToString('o'); finishedAt = $null; durationSeconds = $null
  exitCode = $null; status = $null; responseFile = $rawPath; sanitizedFile = $cleanPath; logFile = $logPath
}
function Save-Meta { ($meta | ConvertTo-Json -Depth 5) | Set-Content -LiteralPath $metaPath -Encoding UTF8 }

# ---------- 6. Codex availability ----------
$codexCmd = Get-Command codex -ErrorAction SilentlyContinue
if (-not $codexCmd) { $meta.status = 'CODEX_MISSING'; Save-Meta; Stop-Review 7 'codex is not on PATH. Install: npm install -g @openai/codex' }
$version = (& codex --version 2>$null | Select-Object -First 1)
$meta.codexVersion = "$version"
Write-Status "Codex: $version | model: $Model | task: $TaskId cycle $Cycle | commit $($head.Substring(0, 7)) on $branch"
Write-Status "Transient files: $taskDir"

if ($DryRun) {
  $meta.status = 'DRY_RUN'; $meta.finishedAt = (Get-Date).ToUniversalTime().ToString('o'); Save-Meta
  Write-Status "Dry run: prompt written to $promptPath ($($fullPrompt.Length) chars). Codex was NOT called."
  exit 0
}

# ---------- 7. Run (one model invocation) ----------
$started = Get-Date
$job = Start-Job -ScriptBlock {
  param($repo, $model, $sandbox, $out, $prompt, $log, $exitFile, $task)
  Set-Location -LiteralPath $repo
  $env:ARCHTIME_AI_REVIEW_ACTIVE = $task
  $null | & codex exec --sandbox $sandbox -m $model -o $out $prompt 2>&1 | Out-File -LiteralPath $log -Encoding utf8
  Set-Content -LiteralPath $exitFile -Value $LASTEXITCODE
} -ArgumentList $repoRoot, $Model, $Sandbox, $rawPath, $fullPrompt, $logPath, $exitPath, $TaskId

$finished = Wait-Job -Job $job -Timeout $TimeoutSeconds
if (-not $finished) {
  Stop-Job -Job $job; Remove-Job -Job $job -Force
  $meta.status = 'TIMEOUT'; $meta.finishedAt = (Get-Date).ToUniversalTime().ToString('o'); Save-Meta
  Stop-Review 6 "Codex did not finish within $TimeoutSeconds s. Check for a leftover node/codex process. Log: $logPath"
}
Receive-Job -Job $job -ErrorAction SilentlyContinue | Out-Null
Remove-Job -Job $job -Force

$exitCode = -1
if (Test-Path -LiteralPath $exitPath) { $exitCode = [int]((Get-Content -LiteralPath $exitPath -Raw).Trim()) }
$meta.exitCode = $exitCode
$meta.finishedAt = (Get-Date).ToUniversalTime().ToString('o')
$meta.durationSeconds = [int]((Get-Date) - $started).TotalSeconds
$log = ''
if (Test-Path -LiteralPath $logPath) { $log = Get-Content -LiteralPath $logPath -Raw }

# ---------- 8. Classify the outcome ----------
if ($log -match "model is not supported|Model metadata for .* not found|unknown model|model_not_found|does not exist or you do not have access") {
  $meta.status = 'MODEL_ERROR'; Save-Meta
  $cache = Join-Path $env:USERPROFILE '.codex\models_cache.json'
  $slugs = @()
  if (Test-Path -LiteralPath $cache) {
    $slugs = @([regex]::Matches((Get-Content -LiteralPath $cache -Raw), '"slug"\s*:\s*"([^"]+)"') | ForEach-Object { $_.Groups[1].Value } | Select-Object -Unique)
  }
  $line = ($log -split "`n" | Where-Object { $_ -match 'ERROR' } | Select-Object -First 1)
  Write-Host "[codex-review] Codex error: $line"
  if ($slugs.Count) { Write-Host "[codex-review] Models listed in the local Codex cache: $($slugs -join ', ')" }
  Stop-Review 4 "Model '$Model' failed. No other model was tried. Re-run with -Model <slug> after choosing one."
}
if ($exitCode -ne 0) {
  $meta.status = 'CODEX_ERROR'; Save-Meta
  $line = ($log -split "`n" | Where-Object { $_ -match 'ERROR' } | Select-Object -First 3) -join ' | '
  Stop-Review 5 "codex exited with $exitCode. $line Log: $logPath"
}
if (-not (Test-Path -LiteralPath $rawPath) -or ((Get-Item -LiteralPath $rawPath).Length -lt 20)) {
  $meta.status = 'EMPTY_RESPONSE'; Save-Meta
  Stop-Review 3 "Codex exited 0 but returned no final message. Log: $logPath"
}

# ---------- 9. Sanitize ----------
$text = [System.IO.File]::ReadAllText($rawPath, [System.Text.Encoding]::UTF8)
$rules = @(
  @('(?i)\b(sk|rk|pk)-[A-Za-z0-9_-]{16,}', '[REDACTED-KEY]'),
  @('\bgh[pousr]_[A-Za-z0-9]{20,}', '[REDACTED-GITHUB-TOKEN]'),
  @('\bgithub_pat_[A-Za-z0-9_]{20,}', '[REDACTED-GITHUB-TOKEN]'),
  @('\bxox[abprs]-[A-Za-z0-9-]{10,}', '[REDACTED-SLACK-TOKEN]'),
  @('\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}', '[REDACTED-JWT]'),
  @('(?i)(bearer\s+)[A-Za-z0-9._~+/=-]{16,}', '$1[REDACTED]'),
  @('(?i)((password|passwd|secret|api[_-]?key|token)\s*[:=]\s*)\S{6,}', '$1[REDACTED]'),
  @('mongodb(\+srv)?://[^\s''"]+', 'mongodb://[REDACTED]'),
  @('[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}', '[REDACTED-EMAIL]'),
  @('(?i)[A-Z]:\\Users\\[^\\\s]+', '%USERPROFILE%')
)
$redactions = 0
foreach ($r in $rules) {
  $count = ([regex]::Matches($text, $r[0])).Count
  if ($count) { $redactions += $count; $text = [regex]::Replace($text, $r[0], $r[1]) }
}
$banner = "<!-- Sanitized Codex response. task=$TaskId cycle=$Cycle model=$Model commit=$head redactions=$redactions. Raw output stays outside the repository. -->`n"
[System.IO.File]::WriteAllText($cleanPath, $banner + $text, (New-Object System.Text.UTF8Encoding($false)))
$meta.redactions = $redactions
$meta.status = 'OK'
Save-Meta

if ($Publish) {
  $destDir = Join-Path $repoRoot 'docs\ai-collaboration\responses'
  New-Item -ItemType Directory -Force -Path $destDir | Out-Null
  $dest = Join-Path $destDir "$TaskId-cycle$Cycle.md"
  Copy-Item -LiteralPath $cleanPath -Destination $dest -Force
  Write-Status "Published sanitized response: $($dest.Substring($repoRoot.Length + 1))"
}

Write-Status "OK in $($meta.durationSeconds) s, exit 0, redactions $redactions."
Write-Status "Response (raw, transient): $rawPath"
Write-Status "Response (sanitized):      $cleanPath"
exit 0
