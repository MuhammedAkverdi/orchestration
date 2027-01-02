# The icon near the clock (Windows). Started by "ekip tray on"; draws three people, tells its parent about clicks on standard output, and takes one-word orders on standard input.
param([string]$Open = 'My team', [string]$Quit = 'Remove this icon')
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -Namespace Ekip -Name Win -MemberDefinition '[System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool DestroyIcon(System.IntPtr h); [System.Runtime.InteropServices.DllImport("user32.dll")] public static extern bool SetProcessDPIAware();'
[Ekip.Win]::SetProcessDPIAware() | Out-Null
$size = [Math]::Max(16, [System.Windows.Forms.SystemInformation]::SmallIconSize.Width)
function New-Frame([double]$a, [double]$b, [double]$c, [bool]$dot) {
  $bmp = New-Object System.Drawing.Bitmap $size, $size; $g = [System.Drawing.Graphics]::FromImage($bmp); $g.SmoothingMode = 'AntiAlias'; $g.ScaleTransform([float]($size / 30.0), [float]($size / 30.0))
  foreach ($p in @(@(7, (11 - $a), 4.4, 7, '#ff9248'), @(23, (11 - $b), 4.4, 7, '#3fd39b'), @(15, (10 - $c), 6, 9.5, '#62a8ff'))) {
    $f = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml($p[4])); $x = [float]$p[0]; $y = [float]$p[1]; $r = [float]$p[2]; $w = [float]$p[3]
    $g.FillEllipse($f, $x - $r, $y - $r, 2 * $r, 2 * $r); $g.FillPie($f, $x - $w, $y + $r + 1, 2 * $w, 2 * $w, 180, 180); $f.Dispose()
  }
  if ($dot) { $f = New-Object System.Drawing.SolidBrush ([System.Drawing.ColorTranslator]::FromHtml('#ffd84d')); $g.FillEllipse($f, 20, 0, 10, 10); $f.Dispose() }
  $g.Dispose(); $h = $bmp.GetHicon(); $i = [System.Drawing.Icon]::FromHandle($h).Clone(); [Ekip.Win]::DestroyIcon($h) | Out-Null; $bmp.Dispose(); $i
}
$calm = New-Frame 0 0 0 $false
$hop = @((New-Frame 3 0 0 $true), (New-Frame 5 0 2 $true), (New-Frame 2 2 5 $true), (New-Frame 0 5 3 $true), (New-Frame 0 3 0 $true), (New-Frame 0 0 0 $true), (New-Frame 0 0 0 $true), (New-Frame 0 0 0 $true), (New-Frame 0 0 0 $true))
$icon = New-Object System.Windows.Forms.NotifyIcon; $icon.Icon = $calm; $icon.Text = $Open
$menu = New-Object System.Windows.Forms.ContextMenuStrip
$menu.Items.Add($Open).add_Click({ [Console]::Out.WriteLine('open') }); $menu.Items.Add($Quit).add_Click({ [Console]::Out.WriteLine('off') }); $icon.ContextMenuStrip = $menu
$icon.add_MouseClick({ if ($_.Button -eq [System.Windows.Forms.MouseButtons]::Left) { [Console]::Out.WriteLine('open') } })
$state = @{ hop = $false; n = 0 }; $reader = New-Object System.IO.StreamReader ([Console]::OpenStandardInput()); $in = $reader.ReadLineAsync();      # [Console]::In would block the whole script here
 $icon.Visible = $true; [Console]::Out.WriteLine('ready')
$timer = New-Object System.Windows.Forms.Timer; $timer.Interval = 130
$timer.add_Tick({
  while ($in.IsCompleted) { $l = $in.Result; if ($null -eq $l -or $l -eq 'quit') { $icon.Visible = $false; $icon.Dispose(); [System.Windows.Forms.Application]::Exit(); return }; if ($l -eq 'hop') { $state.hop = $true }; if ($l -eq 'calm') { $state.hop = $false; $icon.Icon = $calm }; if ($l.StartsWith('text ')) { $icon.Text = $l.Substring(5, [Math]::Min(60, $l.Length - 5)) }; $script:in = $reader.ReadLineAsync() }
  if ($state.hop) { $state.n++; $icon.Icon = $hop[$state.n % $hop.Count] }
})
$timer.Start(); [System.Windows.Forms.Application]::Run()
