$ErrorActionPreference='Stop'
Set-Location -LiteralPath $PSScriptRoot
$env:PYTHONPATH=Join-Path $PSScriptRoot 'python'
$puertos=[Net.NetworkInformation.IPGlobalProperties]::GetIPGlobalProperties().GetActiveTcpListeners().Port
if(8989 -notin $puertos -and 8990 -notin $puertos -and !(Get-CimInstance Win32_Process -Filter "Name='java.exe'" | Where-Object CommandLine -Match 'motor.jar server ourense.yml')){
  $java=Get-ChildItem -Path '.\jdk-*-jre\bin\java.exe' | Select-Object -First 1
  Start-Process -FilePath $java.FullName -WindowStyle Hidden -ArgumentList '-Xmx3g -Ddw.graphhopper.datareader.file=zona.osm.pbf -jar motor.jar server ourense.yml' -RedirectStandardOutput ourense.log -RedirectStandardError ourense.err
}
if(7070 -notin $puertos){
  Start-Process -FilePath (Get-Command python.exe).Source -WindowStyle Hidden -ArgumentList 'local.py' -RedirectStandardError local.err
}
