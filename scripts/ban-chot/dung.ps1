# Dung lai ban chot: anh so do (docs/so-do/anh, len git) + ban-chot/LearnOps-tai-lieu-dot-1.docx/.pdf (khong len git).
# Can: Node, Python, Microsoft Word, Edge. Cai cong cu 1 lan: cd scripts/ban-chot; npm install --ignore-scripts
# Chay tu goc repo: powershell -ExecutionPolicy Bypass -File scripts/ban-chot/dung.ps1
param([string]$Tools = "$PSScriptRoot\node_modules", [string]$Ten = 'LearnOps-tai-lieu-dot-1')
$ErrorActionPreference = 'Stop'
$Repo = (Resolve-Path "$PSScriptRoot\..\..").Path
$Tam = Join-Path $env:TEMP 'learnops-ban-chot'
$Anh = Join-Path $Repo 'docs\so-do\anh'
$Mmdc = Join-Path $Tools '.bin\mmdc.cmd'
$Pp = Join-Path $PSScriptRoot 'puppeteer.json'
Remove-Item -Recurse -Force $Tam -ErrorAction SilentlyContinue
New-Item -ItemType Directory -Force $Tam, $Anh, (Join-Path $Repo 'ban-chot') | Out-Null

# 1. Tach khoi mermaid va dung ERD dang mermaid
python "$PSScriptRoot\tach.py" $Repo $Tam
if ($LASTEXITCODE) { throw 'tach.py loi' }
node "$PSScriptRoot\erd2mmd.cjs" (Join-Path $Tools '@dbml\core') (Join-Path $Repo 'docs\erd.dbml') $Tam
if ($LASTEXITCODE) { throw 'erd2mmd loi' }
# 2. Xuat PNG
Get-ChildItem $Tam -Filter *.mmd | ForEach-Object {
  # Ảnh tam-* (spec API, STRIDE) chỉ dùng cho DOCX: để trong thư mục tạm, không đưa lên git
  $Dich = if ($_.BaseName.StartsWith('tam-')) { $Tam } else { $Anh }
  & $Mmdc -q -p $Pp -i $_.FullName -o (Join-Path $Dich ($_.BaseName + '.png')) -b white -s 2 | Out-Null
  if ($LASTEXITCODE) { throw "mmdc loi: $($_.Name)" }
}
# 3. Chup wireframe
node "$PSScriptRoot\chup.cjs" $Tools $Repo
if ($LASTEXITCODE) { throw 'chup wireframe loi' }
# 4. Gop HTML, Word luu DOCX + PDF
$Html = Join-Path $Tam "$Ten.html"
node "$PSScriptRoot\dung-html.cjs" (Join-Path $Tools 'marked') $Repo (Join-Path $Tam 'danh-sach.json') $Html
if ($LASTEXITCODE) { throw 'dung-html loi' }
& powershell -NoProfile -ExecutionPolicy Bypass -File "$PSScriptRoot\word.ps1" -Html $Html -Docx (Join-Path $Repo "ban-chot\$Ten.docx") -Pdf (Join-Path $Repo "ban-chot\$Ten.pdf")
