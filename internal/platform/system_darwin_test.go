package platform

import (
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

const vanillaForTests = originalBinary

func TestDetectFindsTheGameInAnApp(t *testing.T) {
	dirs := testDirs(t)
	app := filepath.Join(dirs.Home, "Game.app")
	game := filepath.Join(app, "Contents/MacOS")
	for _, name := range []string{smapiBinary, originalBinary, gameBinary} {
		write(t, filepath.Join(game, name), "", 0o755)
	}
	status := Detect(dirs, &app)
	if status.GameSource != "custom" || !status.SMAPIInstalled || *status.GameDir != game {
		t.Fatalf("unexpected status: %+v", status)
	}
	if want := filepath.Join(game, originalBinary); *status.VanillaExecutable != want {
		t.Errorf("vanilla is %s, want %s", *status.VanillaExecutable, want)
	}
	// SMAPI was removed: the game has its own name again.
	if err := os.Remove(filepath.Join(game, smapiBinary)); err != nil {
		t.Fatal(err)
	}
	if status = Detect(dirs, &app); *status.VanillaExecutable != filepath.Join(game, gameBinary) {
		t.Errorf("vanilla is %s", *status.VanillaExecutable)
	}
}

func TestDetectFindsSteam(t *testing.T) {
	dirs := DirsFor(t.TempDir())
	steam := filepath.Join(dirs.Home, "Library/Application Support/Steam/steamapps/common/Stardew Valley/Contents/MacOS")
	write(t, filepath.Join(steam, gameBinary), "", 0o755)
	if status := Detect(dirs, nil); status.GameSource != "steam" || *status.GameDir != steam {
		t.Errorf("unexpected status: %+v", status)
	}
}

func TestExtractRefusesLinks(t *testing.T) {
	dir := t.TempDir()
	write(t, filepath.Join(dir, "mod/manifest.json"), "{}", 0o644)
	if err := os.Symlink("/etc", filepath.Join(dir, "mod/etc")); err != nil {
		t.Fatal(err)
	}
	for _, format := range []string{"zip", "gnutar"} {
		archive := filepath.Join(dir, "mod."+format)
		if out, err := exec.Command("/usr/bin/tar", "--format="+format, "-cf", archive, "-C", dir, "mod").CombinedOutput(); err != nil {
			t.Fatalf("%v: %s", err, out)
		}
		if err := Extract(archive, t.TempDir()); err == nil || !strings.Contains(err.Error(), "links") {
			t.Errorf("%s: got %v", format, err)
		}
	}
	if err := unzip(filepath.Join(dir, "mod.zip"), t.TempDir(), nil); err != errLinks {
		t.Errorf("got %v", err)
	}
}

func TestCopyFileKeepsTheMode(t *testing.T) {
	dir := t.TempDir()
	from := filepath.Join(dir, "from")
	write(t, from, "hello", 0o755)
	for name, copy := range map[string]func(from, to string) error{"clone": CopyFile, "copy": copyContents} {
		to := filepath.Join(dir, name)
		if err := copy(from, to); err != nil {
			t.Fatal(err)
		}
		if info, err := os.Stat(to); err != nil || info.Mode().Perm() != 0o755 {
			t.Errorf("%s: got %v, %v", name, info, err)
		}
	}
}

func TestTheInstallersLinesArePassedOn(t *testing.T) {
	installer := filepath.Join(t.TempDir(), "SMAPI.Installer")
	putProgram(t, installer)
	var lines []string
	args := []string{"--install", "--no-prompt", "--game-path", t.TempDir()}
	err := runInstaller(installer, args, func(line string) { lines = append(lines, line) })
	if err != nil || !slices.Equal(lines, []string{"working on it"}) {
		t.Errorf("got %q, %v", lines, err)
	}
	if err := runInstaller(installer, nil, func(string) {}); err == nil {
		t.Error("the installer failed, but we didn't notice")
	}
}
