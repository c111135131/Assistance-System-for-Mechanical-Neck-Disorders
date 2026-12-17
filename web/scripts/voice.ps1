$Speaker='Microsoft Hanhan Desktop'
$ErrorActionPreference = 'Stop'
Set-Location "$PSScriptRoot/.."
& .\node_modules\.bin\vite-node.cmd scripts/voice-list.ts
if ($LASTEXITCODE) {throw 'Manifest failed'}
Add-Type -AssemblyName System.Speech
$root = Join-Path (Get-Location) 'public/audio/zh-TW'
$items=Get-Content "$root/manifest.json" -Encoding UTF8 -Raw | ConvertFrom-Json
$s=New-Object System.Speech.Synthesis.SpeechSynthesizer
try {
 $s.SelectVoice($Speaker)
 if ($s.Voice.Culture.Name -ne 'zh-TW' -or $s.Voice.Gender -ne 'Female'){throw 'Select a zh-TW female voice'}
 foreach ($item in $items) {
  $path=Join-Path $root $item.file
  [void][IO.Directory]::CreateDirectory([IO.Path]::GetDirectoryName($path))
  $s.SetOutputToWaveFile($path)
  if($item.id -match '^(consent|common.preview|games.[a-zA-Z]|questionnaire)'){
   $prompt = New-Object System.Speech.Synthesis.PromptBuilder($s.Voice.Culture)
   $parts = $item.text -split '(?<=\u3002)'
   foreach($part in $parts){
    if($part){
     $prompt.AppendText($part)
     $prompt.AppendBreak([TimeSpan]::FromMilliseconds(450))
    }
   }
   $s.Speak($prompt)
  } else {$s.Speak($item.text)}
  $s.SetOutputToNull()
 }
 Write-Output "$($items.Count) WAV files, $Speaker"
} finally {$s.Dispose()}
python scripts/check-voice.py
if ($LASTEXITCODE) {throw 'Audio verification failed'}
