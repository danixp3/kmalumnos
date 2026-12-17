# Lanzador local del piloto. Usa la cuenta habitual de AulaMovil.
param([switch]$Comprobar)
$ErrorActionPreference='Stop'
$raiz=Split-Path -Parent $PSScriptRoot
$electron=Join-Path $raiz 'node_modules\electron\dist\electron.exe'
$mapas='D:\AulaMovilMapas\iniciar.ps1'
foreach ($ruta in @($electron,$mapas,'D:\AulaMovilMapas\zonas.sqlite')) {
  if(!(Test-Path -LiteralPath $ruta -PathType Leaf)){throw "No se encuentra $ruta"}
}
if(Get-Process -Name AulaMovil,KMAlumnos -ErrorAction SilentlyContinue){
  throw 'Cierra AulaMovil antes de abrir el piloto con los mismos datos.'
}
if(Get-Process -Name electron -ErrorAction SilentlyContinue | Where-Object Path -EQ $electron){
  throw 'Ya hay una ventana del proyecto en marcha. Cierrala antes de abrir otra.'
}
if($Comprobar){Write-Output 'Piloto local disponible';exit 0}
& $mapas
Start-Process -FilePath $electron -WorkingDirectory $raiz -ArgumentList '.' -WindowStyle Normal
