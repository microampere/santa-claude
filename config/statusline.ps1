# Claude Code status line: project | session | model | effort | ctx % | cost + duration | 5h % | 7d %
$ErrorActionPreference = 'SilentlyContinue'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$data = [Console]::In.ReadToEnd() | ConvertFrom-Json

$e = [char]27
function C($code, $text) { "$e[38;5;${code}m$text$e[0m" }
$sep = C 242 ' | '

# Model: derive "Opus 5.5" from ids like claude-opus-5-5 / global.anthropic.claude-opus-4-7
$model = $data.model.display_name
if ($data.model.id -match 'claude-([a-z]+)-(\d+)-(\d+)') {
    $model = (Get-Culture).TextInfo.ToTitleCase($Matches[1]) + " $($Matches[2]).$($Matches[3])"
}
if (-not $model) { $model = '--' }
# The 1M variant has the same model id, so the window size identifies it.
if ($data.context_window.context_window_size -ge 1000000) { $model += ' (1M)' }

$effort = $data.effort.level
if (-not $effort) { $effort = '--' }

# Show usage against the auto-compact trigger. At 100%, auto-compact starts.
$cw = $data.context_window
$u = $cw.current_usage
$window = $cw.context_window_size
if ($env:CLAUDE_CODE_AUTO_COMPACT_WINDOW) { $window = [math]::Min($window, [double]$env:CLAUDE_CODE_AUTO_COMPACT_WINDOW) }
$pct = if ($env:CLAUDE_AUTOCOMPACT_PCT_OVERRIDE) { [double]$env:CLAUDE_AUTOCOMPACT_PCT_OVERRIDE } else { 100 }
$ctxText = if ($u) {
    $used = $u.input_tokens + $u.cache_creation_input_tokens + $u.cache_read_input_tokens
    "ctx $([math]::Round(100 * $used / ($window * $pct / 100)))%"
} else { 'ctx --' }

$cost = $data.cost.total_cost_usd
$costText = if ($null -ne $cost) { 'Cost ${0:0.00}' -f $cost } else { 'Cost --' }
$ms = $data.cost.total_duration_ms
if ($null -ne $ms) {
    $ts = [TimeSpan]::FromMilliseconds([double]$ms)
    $dur = if ($ts.Days -gt 0) { "$($ts.Days)d $($ts.Hours)h $($ts.Minutes)m" } elseif ($ts.Hours -gt 0) { "$($ts.Hours)h $($ts.Minutes)m" } else { "$($ts.Minutes)m" }
    $costText += " $dur"
}

$fh = $data.rate_limits.five_hour
$fhText = if ($null -ne $fh.used_percentage) {
    $t = "5h $([math]::Round($fh.used_percentage))%"
    if ($fh.resets_at) { $t += ' (' + [DateTimeOffset]::FromUnixTimeSeconds([long]$fh.resets_at).ToLocalTime().ToString('HHmm') + ')' }
    $t
} else { '5h --' }

$sd = $data.rate_limits.seven_day.used_percentage
$sdText = if ($null -ne $sd) { "7d $([math]::Round($sd))%" } else { '7d --' }

$projDir = $data.workspace.project_dir
if (-not $projDir) { $projDir = $data.workspace.current_dir }
if (-not $projDir) { $projDir = $data.cwd }
$proj = if ($projDir) { Split-Path -Leaf $projDir } else { '--' }
$sess = $data.session_name
if (-not $sess -and $data.session_id) { $sess = $data.session_id.Substring(0, 8) }
if (-not $sess) { $sess = '--' }

[Console]::Write((C 51 $proj) + $sep + (C 156 $sess) + $sep + (C 117 $model) + $sep + (C 213 $effort) + $sep + (C 114 $ctxText) + $sep + (C 180 $costText) + $sep + (C 221 $fhText) + $sep + (C 209 $sdText))
