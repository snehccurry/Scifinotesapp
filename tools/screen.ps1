# The slide and the screen capture behind tools/screen.mjs. Reads one command a line: a file to save, 'kind <name>' or 'quit'.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
Add-Type -ReferencedAssemblies System.Windows.Forms, System.Drawing -TypeDefinition @'
using System; using System.Drawing; using System.Drawing.Drawing2D; using System.Windows.Forms; using System.Runtime.InteropServices;
public class Slide : Form {
  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();
  public string Kind = "light";
  public Slide() { FormBorderStyle = FormBorderStyle.None; StartPosition = FormStartPosition.Manual; ShowInTaskbar = false; DoubleBuffered = true; }
  protected override bool ShowWithoutActivation { get { return true; } }
  protected override CreateParams CreateParams { get { var p = base.CreateParams; p.ExStyle |= 0x08000088; return p; } }
  protected override void OnPaint(PaintEventArgs e) {
    var g = e.Graphics; g.SmoothingMode = SmoothingMode.AntiAlias; g.TextRenderingHint = System.Drawing.Text.TextRenderingHint.AntiAliasGridFit;
    if (Kind == "red" || Kind == "black") { g.Clear(Kind == "red" ? Color.Red : Color.Black); return; }
    bool dark = Kind == "dark"; g.Clear(dark ? Color.FromArgb(12, 16, 22) : Color.White);
    var ink = new SolidBrush(dark ? Color.FromArgb(235, 240, 244) : Color.FromArgb(17, 20, 24));
    g.DrawString("Lecture 4", new Font("Segoe UI", 20), ink, 40, 26);
    g.DrawString("Waves & Oscillations", new Font("Segoe UI Semibold", 44), ink, 34, 66);
    using (var pen = new Pen(Color.FromArgb(194, 65, 12), 9)) {
      var pts = new PointF[Width / 4]; for (int i = 0; i < pts.Length; i++) pts[i] = new PointF(i * 4, (float)(Height * .58 + Height * .22 * Math.Exp(-i / 200.0) * Math.Sin(i / 16.0)));
      g.DrawCurve(pen, pts); g.DrawLine(new Pen(pen.Color, 5), 42, 158, 480, 158); }
    g.DrawString("Every oscillation loses a little energy each cycle", new Font("Segoe UI Light", 20), ink, 40, Height - 74);
  }
}
'@
[void][Slide]::SetProcessDPIAware()
$f = New-Object Slide
$b = $env:SLIDE_BOX.Split(',') | ForEach-Object { [int]$_ }
$f.Kind = $env:SLIDE_KIND; $f.Bounds = New-Object System.Drawing.Rectangle $b[0], $b[1], $b[2], $b[3]
$t = New-Object System.Windows.Forms.Timer; $t.Interval = 30; $script:age = 0
# Not [Console]::In: its ReadLineAsync waits for a line, and the slide would never appear.
$in = New-Object System.IO.StreamReader ([Console]::OpenStandardInput())
$script:next = $in.ReadLineAsync()
$t.Add_Tick({
  $script:age++; if ($script:age -gt 6000) { $f.Close(); return }
  if (-not $script:next.IsCompleted) { return }
  $line = $script:next.Result; if ($null -eq $line -or $line -eq 'quit') { $f.Close(); return }
  $script:next = $in.ReadLineAsync()
  if ($line.StartsWith('kind ')) { $f.Kind = $line.Substring(5); $f.Refresh(); [Console]::Out.WriteLine('ok'); return }
  $bmp = New-Object System.Drawing.Bitmap $b[2], $b[3]; $g = [System.Drawing.Graphics]::FromImage($bmp)
  $g.CopyFromScreen($b[0], $b[1], 0, 0, $bmp.Size); $g.Dispose()
  $c = $bmp.GetPixel([int]($b[2] / 2), $b[3] - 60); $bmp.Save($line, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  [Console]::Out.WriteLine("$($c.R),$($c.G),$($c.B)")
})
$f.Add_Shown({ $t.Start(); [Console]::Out.WriteLine('ready') })
[System.Windows.Forms.Application]::Run($f)
