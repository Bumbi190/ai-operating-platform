param([Parameter(Mandatory)][ValidateRange(100000,999999)][int]$Code)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms
Add-Type -AssemblyName UIAutomationClient
Add-Type -AssemblyName UIAutomationTypes
[Windows.Forms.Application]::EnableVisualStyles()

# Prefer the visible Omnira window. A single ultrawide display can hold several apps.
$point = [Windows.Forms.Cursor]::Position
$area = [Windows.Forms.Screen]::FromPoint($point).WorkingArea
$x = $point.X + 32
$y = $point.Y + 70
$width = 438
$height = 262
try {
    $root = [Windows.Automation.AutomationElement]::RootElement
    $windows = $root.FindAll([Windows.Automation.TreeScope]::Children,[Windows.Automation.Condition]::TrueCondition)
    foreach ($window in $windows) {
        if ($window.Current.Name -notmatch '^Omnira .*Brave$' -or $window.Current.IsOffscreen) { continue }
        $bounds = $window.Current.BoundingRectangle
        if ($bounds.Width -lt 240 -or $bounds.Height -lt 200) { continue }
        $center = [Drawing.Point]::new([int]($bounds.Left + $bounds.Width / 2), [int]($bounds.Top + $bounds.Height / 2))
        $area = [Windows.Forms.Screen]::FromPoint($center).WorkingArea
        $x = $center.X + 224
        if ($x + $width -gt $area.Right) { $x = $center.X - 224 - $width }
        $y = $center.Y - 100
        if ($x -lt $area.Left) { $x = $center.X - 220; $y = $center.Y + 16 }
        break
    }
} catch { } # Placement must not grant access or prevent a decision.
$form = [Windows.Forms.Form]::new()
$timer = [Windows.Forms.Timer]::new()
try {
    $form.Text = 'Atlas på Hultgren'
    $form.FormBorderStyle = 'FixedDialog'
    $form.Font = [Drawing.Font]::new('Segoe UI', 10)
    $form.StartPosition = 'Manual'
    $form.Size = [Drawing.Size]::new($width, $height)
    $form.Location = [Drawing.Point]::new([Math]::Max($area.Left,[Math]::Min([int]$x,$area.Right-$width)), [Math]::Max($area.Top,[Math]::Min([int]$y,$area.Bottom-$height)))
    $form.MaximizeBox = $false
    $form.MinimizeBox = $false
    $form.TopMost = $true
    $title = [Windows.Forms.Label]::new()
    $title.SetBounds(18,12,386,34)
    $title.Font = [Drawing.Font]::new('Segoe UI', 15, [Drawing.FontStyle]::Bold)
    $title.Text = "Atlas Live   $Code"
    $body = [Windows.Forms.Label]::new()
    $body.SetBounds(18,53,388,117)
    $body.Text = 'Godkänn bara om app.omniraos.se visar samma kod. Atlas får öppna valda program, styra ljud och läsa upp mejl i högst tio minuter. Andra personer i närheten kan ge röstkommandon och höra mejlen.'
    $no = [Windows.Forms.Button]::new()
    $no.SetBounds(18,171,120,36)
    $no.Text = 'Nej'
    $no.DialogResult = 'No'
    $yes = [Windows.Forms.Button]::new()
    $yes.SetBounds(176,171,226,36)
    $yes.Text = 'Ja, anslut Hultgren'
    $yes.DialogResult = 'Yes'
    $form.Controls.AddRange(@($title,$body,$no,$yes))
    $form.CancelButton = $no
    $form.AcceptButton = $no
    $form.ActiveControl = $no
    $form.Add_Shown({ $form.Activate() })
    $timer.Interval = 60000
    $timer.Add_Tick({ $timer.Stop(); $form.DialogResult = 'Abort' })
    $timer.Start()
    $result = $form.ShowDialog()
    if ($result -eq [Windows.Forms.DialogResult]::Yes) { Write-Output 'accepted' }
    elseif ($result -eq [Windows.Forms.DialogResult]::Abort) { Write-Output 'expired' }
    else { Write-Output 'declined' }
} finally {
    $timer.Dispose()
    $form.Dispose()
}
