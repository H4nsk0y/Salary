param([Parameter(Mandatory=$true)][string]$Path)
$root=[IO.Path]::GetFullPath((Join-Path $PSScriptRoot '..\vendor\templates'))
$target=[IO.Path]::GetFullPath($Path)
if([IO.Path]::GetDirectoryName($target) -ne $root){throw 'Only the generated HR template asset may be normalized.'}
$copy=Join-Path $root 'hr-timesheet-native.xlsx'
$excel=$null
$book=$null
try {
  $excel=New-Object -ComObject Excel.Application
  $excel.Visible=$false
  $excel.DisplayAlerts=$false
  $excel.EnableEvents=$false
  $excel.AutomationSecurity=3
  $book=$excel.Workbooks.Open($target,0,$true)
  if($book.Worksheets.Count -ne 6){throw 'Unexpected sheet count.'}
  if($book.Worksheets.Item('пример').Range('C9').Value2){throw 'The HR template still contains a sample employee.'}
  $book.SaveAs($copy,51)
  $book.Close($false)
  [void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($book)
  $book=$null
} finally {
  if($book){$book.Close($false);[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($book)}
  if($excel){$excel.Quit();[void][Runtime.InteropServices.Marshal]::FinalReleaseComObject($excel)}
}
Move-Item -LiteralPath $copy -Destination $target -Force
Write-Output 'HR template verified and normalized by Microsoft Excel.'
