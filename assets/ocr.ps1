# Windows' built-in OCR (Windows.Media.Ocr), used to read the Well of Souls
# reveal options. Runs as a long-lived helper: send one image path per line
# on stdin, get one JSON line back per image on stdout:
#   {"lines":[{"text":"...","x":0,"y":0,"width":0,"height":0,"words":[...]}, ...]}
# (each of a line's words has its own text, x, y, width and height)
# or {"error":"..."}. Needs Windows PowerShell 5.1 (powershell.exe), which
# ships with Windows 10/11 and still has the WinRT projection.
#
# "screen:<x>,<y>,<width>,<height>,<outWidth>,<outHeight>" instead of a path
# takes a screenshot of that part of the screen (physical pixels) here and
# reads it, scaled to outWidth x outHeight (Map history). Electron's own
# screenshot (desktopCapturer) held up the app's main process for 0.6 to 0.9 s
# at 1440p; this one takes about 40 ms in this process (Dec 19 2026). A black
# screenshot (a game in exclusive full screen, which GDI can't see) answers
# {"error":"blank"}.
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
Add-Type -AssemblyName System.Runtime.WindowsRuntime
Add-Type -AssemblyName System.Drawing
# Physical pixels, whatever the display scaling.
Add-Type -TypeDefinition 'using System.Runtime.InteropServices; public static class Poe2pcOcrDpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'
[Poe2pcOcrDpi]::SetProcessDPIAware() | Out-Null
$null = [Windows.Storage.StorageFile, Windows.Storage, ContentType = WindowsRuntime]
$null = [Windows.Media.Ocr.OcrEngine, Windows.Foundation, ContentType = WindowsRuntime]
$null = [Windows.Graphics.Imaging.BitmapDecoder, Windows.Graphics, ContentType = WindowsRuntime]
$null = [Windows.Globalization.Language, Windows.Globalization, ContentType = WindowsRuntime]

$asTask = [System.WindowsRuntimeSystemExtensions].GetMethods() | Where-Object {
  $_.Name -eq 'AsTask' -and $_.GetParameters().Count -eq 1 -and $_.GetParameters()[0].ParameterType.Name -eq 'IAsyncOperation`1'
} | Select-Object -First 1

function Await($op, [Type]$type) {
  $task = $asTask.MakeGenericMethod($type).Invoke($null, @($op))
  $task.Wait(-1) | Out-Null
  $task.Result
}

$lang = New-Object Windows.Globalization.Language 'en-US'
$engine = if ([Windows.Media.Ocr.OcrEngine]::IsLanguageSupported($lang)) {
  [Windows.Media.Ocr.OcrEngine]::TryCreateFromLanguage($lang)
} else {
  [Windows.Media.Ocr.OcrEngine]::TryCreateFromUserProfileLanguages()
}
if ($null -eq $engine) {
  [Console]::Out.WriteLine('{"error":"No OCR language is installed in Windows"}')
  exit 1
}
[Console]::Out.WriteLine('{"ready":true,"maxDimension":' + [Windows.Media.Ocr.OcrEngine]::MaxImageDimension + '}')
[Console]::Out.Flush()

# A screenshot of part of the screen, scaled to outWidth x outHeight, as an in-memory BMP stream.
function Read-Screen([int[]]$n) {
  $shot = New-Object Drawing.Bitmap $n[2], $n[3], ([Drawing.Imaging.PixelFormat]::Format32bppRgb)
  $scaled = $null
  try {
    $g = [Drawing.Graphics]::FromImage($shot)
    try { $g.CopyFromScreen($n[0], $n[1], 0, 0, (New-Object Drawing.Size $n[2], $n[3])) } finally { $g.Dispose() }
    $lit = 0
    for ($y = [int]($n[3] / 24); $y -lt $n[3]; $y += [int]($n[3] / 12)) {
      for ($x = [int]($n[2] / 24); $x -lt $n[2]; $x += [int]($n[2] / 12)) {
        $p = $shot.GetPixel($x, $y)
        if ($p.R + $p.G + $p.B -gt 30) { $lit++ }
      }
    }
    if ($lit -eq 0) { throw 'blank' }
    $image = $shot
    if ($n[4] -ne $n[2] -or $n[5] -ne $n[3]) {
      $scaled = New-Object Drawing.Bitmap $n[4], $n[5], ([Drawing.Imaging.PixelFormat]::Format32bppRgb)
      $g = [Drawing.Graphics]::FromImage($scaled)
      try {
        $g.InterpolationMode = [Drawing.Drawing2D.InterpolationMode]::HighQualityBilinear
        $g.DrawImage($shot, 0, 0, $n[4], $n[5])
      } finally { $g.Dispose() }
      $image = $scaled
    }
    $memory = New-Object IO.MemoryStream
    $image.Save($memory, [Drawing.Imaging.ImageFormat]::Bmp)
    $memory.Position = 0
    [System.IO.WindowsRuntimeStreamExtensions]::AsRandomAccessStream($memory)
  } finally {
    $shot.Dispose()
    if ($null -ne $scaled) { $scaled.Dispose() }
  }
}

while ($null -ne ($path = [Console]::In.ReadLine())) {
  if (-not $path) { continue }
  $stream = $null
  $bitmap = $null
  try {
    if ($path.StartsWith('screen:')) {
      $stream = Read-Screen ([int[]]($path.Substring(7).Split(',')))
    } else {
      $file = Await ([Windows.Storage.StorageFile]::GetFileFromPathAsync($path)) ([Windows.Storage.StorageFile])
      $stream = Await ($file.OpenAsync([Windows.Storage.FileAccessMode]::Read)) ([Windows.Storage.Streams.IRandomAccessStream])
    }
    $decoder = Await ([Windows.Graphics.Imaging.BitmapDecoder]::CreateAsync($stream)) ([Windows.Graphics.Imaging.BitmapDecoder])
    $bitmap = Await ($decoder.GetSoftwareBitmapAsync()) ([Windows.Graphics.Imaging.SoftwareBitmap])
    $result = Await ($engine.RecognizeAsync($bitmap)) ([Windows.Media.Ocr.OcrResult])
    $lines = @(foreach ($line in $result.Lines) {
      $words = @($line.Words)
      if ($words.Count -eq 0) { continue }
      $x = ($words | ForEach-Object { $_.BoundingRect.X } | Measure-Object -Minimum).Minimum
      $y = ($words | ForEach-Object { $_.BoundingRect.Y } | Measure-Object -Minimum).Minimum
      $r = ($words | ForEach-Object { $_.BoundingRect.X + $_.BoundingRect.Width } | Measure-Object -Maximum).Maximum
      $b = ($words | ForEach-Object { $_.BoundingRect.Y + $_.BoundingRect.Height } | Measure-Object -Maximum).Maximum
      # Each word too, so a row read together with more text along the same
      # line can be boxed by its item name alone.
      $boxes = @(foreach ($word in $words) {
        $wr = $word.BoundingRect
        [pscustomobject]@{ text = $word.Text; x = $wr.X; y = $wr.Y; width = $wr.Width; height = $wr.Height }
      })
      [pscustomobject]@{ text = $line.Text; x = $x; y = $y; width = $r - $x; height = $b - $y; words = $boxes }
    })
    $json = ConvertTo-Json -Compress -Depth 6 @{ lines = $lines }
    [Console]::Out.WriteLine($json)
  } catch {
    [Console]::Out.WriteLine((ConvertTo-Json -Compress @{ error = $_.Exception.Message }))
  }
  finally {
    # Let go of the image file right away, even after an error, so it can be removed.
    if ($null -ne $bitmap) { $bitmap.Dispose() }
    if ($null -ne $stream) { $stream.Dispose() }
  }
  [Console]::Out.Flush()
}
