# Runs one heavy command at a time across every project on this laptop:
#   npm run heavy -- node scripts/speed.ts
# Waits for the Windows mutex Global\projects-heavy-job, runs the command, then hands it back.
# If a holder is killed, Windows gives the lock to the next one waiting.
$name = if ($env:HEAVY_LOCK) { $env:HEAVY_LOCK } else { 'Global\projects-heavy-job' }
$lock = New-Object Threading.Mutex($false, $name)

function Get-Lock([int]$ms) {
  try { return $lock.WaitOne($ms) } catch [Threading.AbandonedMutexException] { return $true }
}

if (-not $args.Count) { Write-Error 'Give a command to run'; exit 2 }
if (-not (Get-Lock 0)) {
  [Console]::Error.WriteLine('Waiting for another heavy job on this laptop to finish')
  while (-not (Get-Lock 1000)) { }
}
try {
  # @() keeps a single argument whole. Splatting a bare string would pass it letter by letter.
  $rest = @($args | Select-Object -Skip 1)
  & $args[0] @rest
  $code = $LASTEXITCODE
} finally {
  $lock.ReleaseMutex()
  $lock.Dispose()
}
exit $code
