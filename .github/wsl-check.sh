#!/bin/bash
# GitHub runs this in WSL, in the checked out folder. It follows the README's
# steps for a PC, and then changes a Go file while `wails3 dev` runs.
set -euo pipefail
checkout=$PWD

apt-get update -q
apt-get install -yq git nsis
snap wait system seed.loaded
snap install go --classic
snap install node --classic --channel=24
export PATH=$PATH:/snap/bin:~/go/bin
CGO_ENABLED=0 go install github.com/wailsapp/wails/v3/cmd/wails3@v3.1.0

# In the Linux file system, like on a real PC.
git config --global --add safe.directory '*'
git clone "$checkout" ~/starpatch
cd ~/starpatch
wails3 task lint
wails3 task test
wails3 package

# The number that Windows gave the running app, or nothing.
app() { tasklist.exe /FO CSV /NH /FI "IMAGENAME eq Starpatch.exe" | tr -d '\r"' | awk -F, '/^Starpatch/ { print $2 }'; }
# Runs a test every second until it is true, at most two minutes.
wait_until() {
  for _ in {1..120}; do
    if "$@"; then return; fi
    sleep 1
  done
  echo "This never happened: $*"
  exit 1
}
is_open() { [ -n "$(app)" ]; }
is_closed() { [ -z "$(app)" ]; }
has_restarted() { is_open && [ "$(app)" != "$first" ]; }

setsid wails3 dev &
dev=$!
wait_until is_open
first=$(app)
sleep 15
[ "$(app)" = "$first" ] || { echo "The app closed again."; exit 1; }
powershell.exe -NoProfile -Command '
  Add-Type -AssemblyName System.Windows.Forms, System.Drawing
  $screen = [Windows.Forms.Screen]::PrimaryScreen.Bounds
  $picture = [Drawing.Bitmap]::new($screen.Width, $screen.Height)
  [Drawing.Graphics]::FromImage($picture).CopyFromScreen(0, 0, 0, 0, $picture.Size)
  $picture.Save("$env:TEMP\starpatch-screen.png")
  Write-Output "$env:TEMP\starpatch-screen.png"' | tr -d '\r' > /tmp/picture
cp "$(wslpath "$(cat /tmp/picture)")" "$checkout/screen.png"

echo "// A change." >> internal/app/service.go
wait_until has_restarted
echo "The app restarted: it was $first and is now $(app)."

# Like Ctrl+C in the terminal.
kill -INT -- "-$dev"
wait_until is_closed
echo "The app closed together with wails3 dev."
