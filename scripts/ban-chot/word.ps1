param([string]$Html, [string]$Docx, [string]$Pdf)
$ErrorActionPreference = 'Stop'
$w = New-Object -ComObject Word.Application
$w.Visible = $false
$w.DisplayAlerts = 0
try {
  $d = $w.Documents.Open($Html, $false, $true)
  # Chuyen sang che do Print Layout de tinh trang dung
  $d.ActiveWindow.View.Type = 3
  # Nhung anh vao file (HTML import chi lien ket toi file ngoai)
  foreach ($s in @($d.InlineShapes)) {
    if ($s.LinkFormat -ne $null) { $s.LinkFormat.SavePictureWithDocument = $true; $s.LinkFormat.BreakLink() }
  }
  $ps = $d.PageSetup
  $ps.PaperSize = 7  # A4
  $ps.TopMargin = 56.7; $ps.BottomMargin = 56.7; $ps.LeftMargin = 56.7; $ps.RightMargin = 56.7
  # Muc luc tai cho dat [[MUC_LUC]]
  $r = $d.Content
  $f = $r.Find
  if ($f.Execute('[[MUC_LUC]]')) {
    $r.Text = ''
    $d.TablesOfContents.Add($r, $true, 1, 2) | Out-Null
  }
  # Bang co dinh do rong theo trang, lap lai dong tieu de khi sang trang
  foreach ($t in @($d.Tables)) {
    $t.AllowAutoFit = $true
    $t.PreferredWidthType = 2; $t.PreferredWidth = 100
    try { $t.Rows.Item(1).HeadingFormat = $true } catch {}
  }
  # Tieu de luon dinh voi doan ngay sau (tranh tieu de mo coi cuoi trang)
  foreach ($i in -2..-7) { $d.Styles.Item($i).ParagraphFormat.KeepWithNext = $true }
  foreach ($p in @($d.Paragraphs)) { if ($p.OutlineLevel -lt 10) { $p.KeepWithNext = $true } }
  # Hinh dinh voi chu thich ngay sau va doan dan ngay truoc (doan can giua la chu thich hinh truoc, bo qua)
  foreach ($s in @($d.InlineShapes)) {
    $p = $s.Range.Paragraphs.Item(1)
    $p.KeepWithNext = $true
    $truoc = $p.Previous()
    if ($truoc -ne $null -and $truoc.Alignment -ne 1 -and -not $truoc.Range.Information(12)) { $truoc.KeepWithNext = $true }
  }
  # So trang o chan trang
  $ft = $d.Sections.Item(1).Footers.Item(1)
  $ft.PageNumbers.Add(2, $true) | Out-Null
  $d.TablesOfContents.Item(1).Update()
  $d.SaveAs2($Docx, 16)
  $d.ExportAsFixedFormat($Pdf, 17, $false, 0, 0, 1, 1, 0, $true, $true, 1)
  "trang: " + $d.ComputeStatistics(2) + " | anh: " + $d.InlineShapes.Count + " | bang: " + $d.Tables.Count + " | link anh con lai: " + @($d.InlineShapes | Where-Object { $_.LinkFormat -ne $null }).Count
  $d.Close($false)
} finally { $w.Quit() }
