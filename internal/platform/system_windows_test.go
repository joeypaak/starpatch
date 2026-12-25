package platform

import (
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"testing"
)

const vanillaForTests = gameBinary

func TestDetectFindsTheGameInTheChosenFolder(t *testing.T) {
	dirs := testDirs(t)
	game := filepath.Join(dirs.Home, "Stardew Valley")
	write(t, filepath.Join(game, gameBinary), "", 0o755)
	for _, chosen := range []string{game, dirs.Home} {
		status := Detect(dirs, &chosen)
		if !status.GameFound || *status.GameDir != game || *status.VanillaExecutable != filepath.Join(game, gameBinary) {
			t.Errorf("%s: unexpected status: %+v", chosen, status)
		}
	}
}

func TestStoreFolders(t *testing.T) {
	for _, place := range storeFolders() {
		if !filepath.IsAbs(place.Path) {
			t.Errorf("not a full path: %+v", place)
		}
	}
}

// Files in OneDrive are "irregular", and a lot of people have their desktop there.
func TestIsFile(t *testing.T) {
	for mode, want := range map[fs.FileMode]bool{
		0: true, fs.ModeIrregular: true, fs.ModeSymlink: false, fs.ModeDir: false, fs.ModeDir | fs.ModeIrregular: false,
	} {
		if got := IsFile(mode); got != want {
			t.Errorf("%v: got %v", mode, got)
		}
	}
}

func TestInstallerFailureIsNoticed(t *testing.T) {
	installer := filepath.Join(t.TempDir(), "SMAPI.Installer.exe")
	putProgram(t, installer)
	if err := runInstaller(installer, []string{"wrong"}, nil); err == nil {
		t.Error("the installer failed, but we didn't notice")
	}
}

// Windows' own tar reads 7z, but only since 2024.
func TestExtractSevenZip(t *testing.T) {
	sevenZip, err := exec.LookPath("7z")
	if err != nil {
		t.Skip("7-Zip is not installed")
	}
	dir := t.TempDir()
	write(t, filepath.Join(dir, "Mod", "manifest.json"), "hello", 0o644)
	archive := filepath.Join(dir, "mod.7z")
	if out, err := exec.Command(sevenZip, "a", archive, filepath.Join(dir, "Mod")).CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	dest := t.TempDir()
	if err := Extract(archive, dest); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(filepath.Join(dest, "Mod", "manifest.json")); err != nil || string(data) != "hello" {
		t.Errorf("got %q, %v", data, err)
	}
}

func TestNamesInOldLetters(t *testing.T) {
	// The first 128 letters are the same in every code page.
	if got := fromSystemLetters("Mod/a.txt"); got != "Mod/a.txt" {
		t.Errorf("got %q", got)
	}
}
