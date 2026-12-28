# Dosyaların herkes için geçerli bir Authenticode imzası taşıdığını denetler. Windows'un "Valid" demesi yetmez:
# yalnızca bu bilgisayarda elle güvenilir yapılmış veya kendinden imzalı sertifikalar da reddedilir.
# Kullanım: powershell -File verify-signature.ps1 <dosya> [<dosya> ...]
param([Parameter(Mandatory = $true, ValueFromRemainingArguments = $true)][string[]]$Files)

[Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$failed = $false
foreach ($file in $Files) {
  $problem = $null
  $signature = Get-AuthenticodeSignature -LiteralPath $file
  $certificate = $signature.SignerCertificate
  if ($null -eq $certificate) { $problem = 'imza yok' }
  elseif ($certificate.Subject -eq $certificate.Issuer) { $problem = 'kendinden imzalı sertifika; güvenilir değildir' }
  elseif ($signature.Status -ne 'Valid') { $problem = "imza geçersiz ($($signature.Status))" }
  elseif ($null -eq $signature.TimeStamperCertificate) { $problem = 'zaman damgası yok; sertifika süresi dolunca imza geçersiz olur' }
  else {
    $chain = New-Object System.Security.Cryptography.X509Certificates.X509Chain
    [void]$chain.Build($certificate)
    $root = $chain.ChainElements[$chain.ChainElements.Count - 1].Certificate
    # AuthRoot, Microsoft'un kök sertifika programındaki otoriteleri tutar; Microsoft'un kendi kökleri Root deposundadır.
    $public = (Test-Path "Cert:\LocalMachine\AuthRoot\$($root.Thumbprint)") -or
      ($root.Subject -match 'O=Microsoft Corporation' -and (Test-Path "Cert:\LocalMachine\Root\$($root.Thumbprint)"))
    if (-not $public) { $problem = "kök sertifika herkese açık bir otoriteye ait değil: $($root.Subject)" }
  }
  if ($problem) {
    $failed = $true
    Write-Output "RED     $file : $problem"
  } else {
    Write-Output "GEÇERLİ $file : $($certificate.GetNameInfo('SimpleName', $false))"
  }
}
if ($failed) { exit 1 }
