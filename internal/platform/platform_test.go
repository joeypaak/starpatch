package platform

import (
	"encoding/json"
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func write(t *testing.T, path, content string, mode os.FileMode) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), mode); err != nil {
		t.Fatal(err)
	}
}

func TestDetectPrefersTheChosenFolderAndTheOriginalGame(t *testing.T) {
	dirs := DirsFor(t.TempDir())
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
}

func TestDetectFindsSteamWhenTheChosenFolderIsWrong(t *testing.T) {
	dirs := DirsFor(t.TempDir())
	steam := filepath.Join(dirs.Home, "Library/Application Support/Steam/steamapps/common/Stardew Valley/Contents/MacOS")
	write(t, filepath.Join(steam, gameBinary), "", 0o755)
	wrong := t.TempDir()
	status := Detect(dirs, &wrong)
	if status.GameSource != "steam" || status.SMAPIInstalled || status.SMAPIPath != nil {
		t.Errorf("unexpected status: %+v", status)
	}
}

func TestLaunchLinksOnlyTheGivenMods(t *testing.T) {
	dirs := DirsFor(t.TempDir())
	game := filepath.Join(dirs.Home, "Game")
	// These "games" write down how they were started.
	for _, name := range []string{originalBinary, smapiBinary} {
		write(t, filepath.Join(game, name), "#!/bin/sh\nprintf '%s\\n' \"$0\" \"$@\" > args\n", 0o755)
	}
	status := Detect(dirs, &game)
	started := func(cmd *exec.Cmd, err error) string {
		t.Helper()
		if err != nil {
			t.Fatal(err)
		}
		if err := cmd.Wait(); err != nil {
			t.Fatal(err)
		}
		args, err := os.ReadFile(filepath.Join(game, "args"))
		if err != nil {
			t.Fatal(err)
		}
		return string(args)
	}

	if args := started(LaunchVanilla(status)); !strings.Contains(args, originalBinary) {
		t.Errorf("vanilla started %s", args)
	}
	if _, err := os.Lstat(dirs.Staging()); !errors.Is(err, os.ErrNotExist) {
		t.Error("vanilla made a staging folder")
	}

	first, second := filepath.Join(dirs.Library(), "First"), filepath.Join(dirs.Library(), "Second")
	write(t, filepath.Join(first, "manifest.json"), "{}", 0o644)
	write(t, filepath.Join(second, "manifest.json"), "{}", 0o644)
	missing := filepath.Join(dirs.Library(), "Missing")
	args := started(LaunchModded(dirs, status, []string{first, missing}))
	if !strings.Contains(args, smapiBinary+"\n--mods-path\n"+dirs.Staging()+"\n") {
		t.Errorf("modded started %s", args)
	}
	if got := linksIn(t, dirs.Staging()); !slices.Equal(got, []string{"First"}) {
		t.Errorf("staging has %v", got)
	}
	started(LaunchModded(dirs, status, []string{second}))
	if got := linksIn(t, dirs.Staging()); !slices.Equal(got, []string{"Second"}) {
		t.Errorf("staging has %v", got)
	}
	// Clearing the old links must not have touched the mods themselves.
	if _, err := os.Stat(filepath.Join(first, "manifest.json")); err != nil {
		t.Error(err)
	}
	if left, _ := filepath.Glob(filepath.Join(dirs.Data, ".staging-*")); len(left) > 0 {
		t.Errorf("left behind: %v", left)
	}
}

func linksIn(t *testing.T, dir string) []string {
	t.Helper()
	entries, err := os.ReadDir(dir)
	if err != nil {
		t.Fatal(err)
	}
	var names []string
	for _, e := range entries {
		if !IsSymlink(filepath.Join(dir, e.Name())) {
			t.Errorf("%s is not a link", e.Name())
		}
		names = append(names, e.Name())
	}
	return names
}

func TestLaunchKeepsALinkedStagingFolder(t *testing.T) {
	dirs := DirsFor(t.TempDir())
	other := t.TempDir()
	if err := os.MkdirAll(dirs.Data, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.Symlink(other, dirs.Staging()); err != nil {
		t.Fatal(err)
	}
	if err := stage(dirs, nil); err == nil {
		t.Error("replaced a staging folder that is a link")
	}
}

func TestExtractRefusesLinks(t *testing.T) {
	dir := t.TempDir()
	write(t, filepath.Join(dir, "mod/manifest.json"), "{}", 0o644)
	if err := os.Symlink("/etc", filepath.Join(dir, "mod/etc")); err != nil {
		t.Fatal(err)
	}
	archive := filepath.Join(dir, "mod.tar.gz")
	if out, err := exec.Command("/usr/bin/tar", "-czf", archive, "-C", dir, "mod").CombinedOutput(); err != nil {
		t.Fatalf("%v: %s", err, out)
	}
	if err := Extract(archive, t.TempDir()); err == nil || !strings.Contains(err.Error(), "links") {
		t.Errorf("got %v", err)
	}
	notAnArchive := filepath.Join(dir, "mod.zip")
	write(t, notAnArchive, "hello", 0o644)
	if err := Extract(notAnArchive, t.TempDir()); err == nil {
		t.Error("extracted something that is not an archive")
	}
}

func TestCopyFileKeepsTheContentsAndMode(t *testing.T) {
	dir := t.TempDir()
	from, to := filepath.Join(dir, "from"), filepath.Join(dir, "to")
	write(t, from, "hello", 0o755)
	if err := CopyFile(from, to); err != nil {
		t.Fatal(err)
	}
	data, _ := os.ReadFile(to)
	info, err := os.Stat(to)
	if err != nil || string(data) != "hello" || info.Mode().Perm() != 0o755 {
		t.Errorf("got %q, %v, %v", data, info, err)
	}
}

// offlineRelease stands in for GitHub. Its installer is a small script.
func offlineRelease(t *testing.T, url string) func(url, dest string) error {
	folder := t.TempDir()
	write(t, filepath.Join(folder, "SMAPI/internal/macOS/SMAPI.Installer"), `#!/bin/sh
[ "$1" = "--install" ] && [ "$2" = "--no-prompt" ] && [ "$3" = "--game-path" ] || exit 2
echo working on it
touch "$4/StardewModdingAPI"
`, 0o644)
	return func(address, dest string) error {
		if address == latestRelease {
			release := map[string]any{"tag_name": "4.0.0", "assets": []map[string]string{
				{"name": "SMAPI-4.0.0-installer-for-developers.txt", "browser_download_url": "https://example.com"},
				{"name": "SMAPI-4.0.0-installer.zip", "browser_download_url": url},
			}}
			data, _ := json.Marshal(release)
			return os.WriteFile(dest, data, 0o644)
		}
		if address != url {
			return fmt.Errorf("unexpected download of %s", address)
		}
		return exec.Command("/usr/bin/tar", "--format=zip", "-cf", dest, "-C", folder, "SMAPI").Run()
	}
}

func TestInstallSMAPI(t *testing.T) {
	game := t.TempDir()
	var messages []string
	var last *int
	version, err := installSMAPI(game, func(p Progress) {
		messages = append(messages, p.Message)
		last = p.Percent
	}, offlineRelease(t, downloadPrefix+"4.0.0/SMAPI-4.0.0-installer.zip"))
	if err != nil || version != "4.0.0" {
		t.Fatalf("got %q, %v", version, err)
	}
	if !slices.Contains(messages, "working on it") || last == nil || *last != 100 {
		t.Errorf("progress was %v, last %v", messages, last)
	}
}

func TestInstallSMAPIRefusesOtherAddresses(t *testing.T) {
	_, err := installSMAPI(t.TempDir(), func(Progress) {}, offlineRelease(t, "https://example.com/installer.zip"))
	if err == nil || err.Error() != "Unexpected installer URL" {
		t.Errorf("got %v", err)
	}
}
