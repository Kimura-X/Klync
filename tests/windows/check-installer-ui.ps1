# Inspect compiled MSI tables and Windows Installer's actual condition and
# component selection logic. No installation, AppSearch or executable actions.
param([Parameter(Mandatory = $true)][string]$Path)

$ErrorActionPreference = 'Stop'
$file = (Get-Item -LiteralPath $Path).FullName
$installer = New-Object -ComObject WindowsInstaller.Installer
$installer.UILevel = 2
$database = $installer.OpenDatabase($file, 0)

function Get-KlyncMsiValue([string]$query) {
    $view = $database.OpenView($query)
    try {
        [void]$view.Execute()
        $row = $view.Fetch()
        if (!$row -or $view.Fetch()) { throw "Expected exactly one result for $query" }
        return $row.StringData(1)
    } finally { [void]$view.Close() }
}

function Test-KlyncCondition($session, [string]$condition, [bool]$expected) {
    if ($session.EvaluateCondition($condition) -ne [int]$expected) {
        throw "Expected $expected for MSI condition $condition"
    }
}

$launch = Get-KlyncMsiValue 'SELECT `Condition` FROM `ControlEvent` WHERE `Event` = ''DoAction'' AND `Argument` = ''LaunchKlync'' AND `Dialog_` = ''KlyncComplete'' AND `Control_` = ''Finish'''
$start = Get-KlyncMsiValue 'SELECT `Component_` FROM `Shortcut` WHERE `Directory_` = ''ProgramMenuFolder'''
$desktop = Get-KlyncMsiValue 'SELECT `Component_` FROM `Shortcut` WHERE `Directory_` = ''DesktopFolder'''
$pages = @{}
foreach ($dialog in 'KlyncOptions', 'KlyncProgress', 'KlyncComplete', 'KlyncFailed', 'KlyncCancelled') {
    $pages[$dialog] = Get-KlyncMsiValue ('SELECT `Condition` FROM `InstallUISequence` WHERE `Action` = ''{0}''' -f $dialog)
}

foreach ($choice in '', '1') {
    # MSIOPENPACKAGEFLAGS_IGNOREMACHINESTATE restricts this session to inspection.
    $session = $installer.OpenPackage($file, 1)
    try {
        if ($session.Property('KLYNC_DESKTOP') -or $session.Property('KlyncLaunch') -ne '1') {
            throw 'Unexpected desktop or launch default'
        }
        foreach ($level in '2', '3', '4', '5') {
            $session.Property('UILevel') = $level
            foreach ($page in $pages.Values) { Test-KlyncCondition $session $page ($level -eq '5') }
            Test-KlyncCondition $session $launch ($level -eq '5')
        }
        foreach ($guard in 'Installed', 'REMOVE', 'REINSTALL', 'PATCH', 'RESUME', 'ReplacedInUseFiles') {
            $session.Property($guard) = '1'
            Test-KlyncCondition $session $launch $false
            $session.Property($guard) = ''
        }
        $session.Property('KlyncLaunch') = ''
        Test-KlyncCondition $session $launch $false
        $session.Property('KLYNC_DESKTOP') = $choice
        foreach ($action in 'CostInitialize', 'FileCost', 'CostFinalize') {
            if ($session.DoAction($action) -ne 1) { throw "MSI costing failed at $action" }
        }
        # INSTALLSTATE_LOCAL = 3. The Start shortcut must be independent.
        if ($session.ComponentRequestState($start) -ne 3 -or
            ($session.ComponentRequestState($desktop) -eq 3) -ne ($choice -eq '1')) {
            throw "Incorrect shortcut selection for desktop option '$choice'"
        }
    } finally {
        [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($session)
    }
}
Write-Output 'PASS compiled MSI UI levels, finish guards and optional per-user desktop shortcut'
