[CmdletBinding()]
param([string]$Executable = 'target/debug/focivelo.exe')

$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
Add-Type @'
using System;
using System.Runtime.InteropServices;
public static class FociveloSmokeWindow {
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr window);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr window, uint message, IntPtr wParam, IntPtr lParam);
}
'@

function Wait-For($description, [scriptblock]$probe) {
    $deadline = [Diagnostics.Stopwatch]::StartNew()
    do {
        $found = & $probe
        if ($found) { return $found }
        Start-Sleep -Milliseconds 250
    } while ($deadline.Elapsed.TotalSeconds -lt 30)
    throw "Timed out waiting for $description."
}

function Start-Focivelo {
    $launch = [Diagnostics.ProcessStartInfo]::new($binary)
    $launch.WorkingDirectory = $fixture
    $launch.UseShellExecute = $false
    $launch.CreateNoWindow = $true
    $launch.EnvironmentVariables['WEBVIEW2_USER_DATA_FOLDER'] = Join-Path $fixture 'WebView2'
    $launch.EnvironmentVariables['WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS'] = '--force-renderer-accessibility'
    [Diagnostics.Process]::Start($launch)
}

function Wait-ForMainWindow($app) {
    Wait-For 'the Focivelo window' {
        $app.Refresh()
        if ($app.HasExited) { throw "Focivelo exited with code $($app.ExitCode)." }
        if ($app.MainWindowTitle -eq 'Focivelo') { $app.MainWindowHandle }
    }
}

function Wait-ForButton([IntPtr]$handle, [string]$label) {
    $buttonName = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::NameProperty, $label)
    $buttonType = [System.Windows.Automation.PropertyCondition]::new([System.Windows.Automation.AutomationElement]::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)
    $condition = [System.Windows.Automation.AndCondition]::new($buttonName, $buttonType)
    Wait-For "the '$label' button" {
        try {
            $window = [System.Windows.Automation.AutomationElement]::FromHandle($handle)
            $button = $window.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $condition)
            if ($button -and $button.Current.IsEnabled) { $button }
        } catch [System.Windows.Automation.ElementNotAvailableException] {
            # The WebView may be recreating its accessible tree.
        }
    }
}

function Press-Button([IntPtr]$handle, [string]$label) {
    $button = Wait-ForButton $handle $label
    $button.GetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern).Invoke()
}

$source = (Resolve-Path -LiteralPath $Executable).Path
$temp = [IO.Path]::GetFullPath([IO.Path]::GetTempPath()).TrimEnd('\')
$fixture = Join-Path $temp ('focivelo-native-smoke-' + [guid]::NewGuid())
New-Item -ItemType Directory -Path $fixture | Out-Null
$binary = Join-Path $fixture 'focivelo.exe'
$app = $null
try {
    Copy-Item -LiteralPath $source -Destination $binary
    New-Item -ItemType File -Path (Join-Path $fixture 'portable.flag') | Out-Null
    $app = Start-Focivelo
    $handle = Wait-ForMainWindow $app
    Press-Button $handle 'Iniciar foco'
    Press-Button $handle 'Pausar'
    $null = Wait-ForButton $handle 'Continuar'
    if (!(Test-Path -LiteralPath (Join-Path $fixture 'Focivelo-dados/focivelo.sqlite3'))) { throw 'The portable SQLite database was not created.' }

    if (![FociveloSmokeWindow]::PostMessage($handle, 16, [IntPtr]::Zero, [IntPtr]::Zero)) { throw 'Could not close the window to the tray.' }
    $null = Wait-For 'the hidden main window' { ![FociveloSmokeWindow]::IsWindowVisible($handle) }
    $app.Refresh()
    if ($app.HasExited) { throw 'Closing the main window stopped the app instead of keeping it in the tray.' }
    $next = Start-Focivelo
    try {
        $null = Wait-For 'the original window to reopen' { [FociveloSmokeWindow]::IsWindowVisible($handle) }
        $null = Wait-ForButton $handle 'Continuar'
    } finally {
        if (!$next.WaitForExit(5000)) { $next.Kill() }
        $next.Dispose()
    }

    $app.Kill()
    if (!$app.WaitForExit(5000)) { throw 'Could not stop the fixture for the persistence check.' }
    $app.Dispose()
    $app = Start-Focivelo
    $handle = Wait-ForMainWindow $app
    $null = Wait-ForButton $handle 'Continuar'
    Write-Output 'Windows smoke passed: native WebView, timer controls, SQLite recovery, and system tray.'
} catch {
    if ($app -and !$app.HasExited) {
        $app.Refresh()
        Write-Output "Process session: $($app.SessionId). Window: $($app.MainWindowTitle)."
        Write-Output "Portable database exists: $(Test-Path -LiteralPath (Join-Path $fixture 'Focivelo-dados/focivelo.sqlite3'))."
        if ($app.MainWindowHandle -ne [IntPtr]::Zero) {
            try {
                $root = [System.Windows.Automation.AutomationElement]::FromHandle($app.MainWindowHandle)
                $nodes = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
                $nodes | Select-Object -First 25 | ForEach-Object { "$($_.Current.ControlType.ProgrammaticName) $($_.Current.Name)" }
            } catch {
                Write-Output "Could not read the Windows accessibility tree: $($_.Exception.Message)"
            }
        }
    }
    throw
} finally {
    if ($app) {
        if (!$app.HasExited) { $app.Kill(); $null = $app.WaitForExit(5000) }
        $app.Dispose()
    }
    $resolved = (Resolve-Path -LiteralPath $fixture).Path
    if ($resolved.StartsWith($temp + '\focivelo-native-smoke-', [StringComparison]::OrdinalIgnoreCase)) {
        for ($attempt = 0; $attempt -lt 4 -and (Test-Path -LiteralPath $resolved); $attempt++) {
            try { Remove-Item -LiteralPath $resolved -Recurse -Force -ErrorAction Stop }
            catch { Start-Sleep -Milliseconds 500 }
        }
    }
}
