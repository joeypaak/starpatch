package platform

import (
	"archive/zip"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"slices"
	"strings"
	"testing"
	"time"
)

// TestMain runs instead of the tests, and starts them. The tests need programs
// that stand in for the game and for SMAPI's installer. Those are copies of this
// test program itself, which look at their own name to know what to do.
func TestMain(m *testing.M) {
	program, _ := os.Executable()
	switch filepath.Base(program) {
	case filepath.Base(installerBinary):
		fakeInstaller(os.Args[1:])
	case smapiBinary, filepath.Base(vanillaForTests):
		fakeGame()
	default:
		os.Exit(m.Run())
	}
}

// fakeGame writes down how it was started, and what happens when it reads its
// input: SMAPI must have to wait, and not get "nothing" back at once.
func fakeGame() {
	input := make(chan string, 1)
	go func() {
		_, err := os.Stdin.Read(make([]byte, 1))
		input <- fmt.Sprint("answered: ", err)
	}()
	answer := "silent"
	select {
	case answer = <-input:
	case <-time.After(300 * time.Millisecond):
	}
	text := strings.Join(append(os.Args, answer), "\n")
	if err := os.WriteFile("args", []byte(text), 0o644); err != nil {
		panic(err)
	}
}

func fakeInstaller(args []string) {
	if len(args) != 4 || !slices.Equal(args[:3], []string{"--install", "--no-prompt", "--game-path"}) {
		os.Exit(2)
	}
	fmt.Println("working on it")
	if err := os.WriteFile(filepath.Join(args[3], smapiBinary), nil, 0o755); err != nil {
		panic(err)
	}
}

// putProgram copies this test program to path.
func putProgram(t *testing.T, path string) {
	t.Helper()
	program, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o755), CopyFile(program, path)); err != nil {
		t.Fatal(err)
	}
}

func write(t *testing.T, path, content string, mode os.FileMode) {
	t.Helper()
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(path, []byte(content), mode); err != nil {
		t.Fatal(err)
	}
}

// testDirs are folders for one test, where no store has put a game.
func testDirs(t *testing.T) Dirs {
	dirs := DirsFor(t.TempDir())
	dirs.Games = func() []Place { return nil }
	return dirs
}

func TestDetectPrefersTheChosenFolder(t *testing.T) {
	dirs := testDirs(t)
	store, chosen := filepath.Join(dirs.Home, "Store"), filepath.Join(dirs.Home, "Chosen")
	dirs.Games = func() []Place { return []Place{{"steam", store}} }
	write(t, filepath.Join(store, gameBinary), "", 0o755)

	status := Detect(dirs, &chosen) // It isn't there yet.
	if status.GameSource != "steam" || status.SMAPIInstalled || status.SMAPIPath != nil {
		t.Errorf("unexpected status: %+v", status)
	}
	write(t, filepath.Join(chosen, gameBinary), "", 0o755)
	write(t, filepath.Join(chosen, smapiBinary), "", 0o755)
	status = Detect(dirs, &chosen)
	if status.GameSource != "custom" || !status.SMAPIInstalled || *status.GameDir != chosen {
		t.Errorf("unexpected status: %+v", status)
	}
}

func TestLaunchLinksOnlyTheGivenMods(t *testing.T) {
	dirs := testDirs(t)
	game := filepath.Join(dirs.Home, "Game")
	putProgram(t, filepath.Join(game, vanillaForTests))
	putProgram(t, filepath.Join(game, smapiBinary))
	status := Detect(dirs, &game)
	started := func(cmd *exec.Cmd, err error) []string {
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
		return strings.Split(string(args), "\n")
	}

	want := []string{filepath.Join(game, vanillaForTests), "silent"}
	if args := started(LaunchVanilla(status)); !slices.Equal(args, want) {
		t.Errorf("vanilla started as %q, want %q", args, want)
	}
	if _, err := os.Lstat(dirs.Staging()); !errors.Is(err, os.ErrNotExist) {
		t.Error("vanilla made a staging folder")
	}

	first, second := filepath.Join(dirs.Library(), "First"), filepath.Join(dirs.Library(), "두 번째 & 100%")
	write(t, filepath.Join(first, "manifest.json"), "{}", 0o644)
	write(t, filepath.Join(second, "manifest.json"), "second", 0o644)
	missing := filepath.Join(dirs.Library(), "Missing")
	want = []string{filepath.Join(game, smapiBinary), "--mods-path", dirs.Staging(), "silent"}
	if args := started(LaunchModded(dirs, status, []string{first, missing, first})); !slices.Equal(args, want) {
		t.Errorf("modded started as %q, want %q", args, want)
	}
	if got := linksIn(t, dirs.Staging()); !slices.Equal(got, []string{"First"}) {
		t.Errorf("staging has %v", got)
	}
	started(LaunchModded(dirs, status, []string{second}))
	if got := linksIn(t, dirs.Staging()); !slices.Equal(got, []string{filepath.Base(second)}) {
		t.Errorf("staging has %v", got)
	}
	// The game reads the mods through the links.
	data, err := os.ReadFile(filepath.Join(dirs.Staging(), filepath.Base(second), "manifest.json"))
	if err != nil || string(data) != "second" {
		t.Errorf("got %q, %v", data, err)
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
		if !IsLink(filepath.Join(dir, e.Name())) {
			t.Errorf("%s is not a link", e.Name())
		}
		names = append(names, e.Name())
	}
	return names
}

func TestLaunchKeepsALinkedStagingFolder(t *testing.T) {
	dirs := testDirs(t)
	if err := os.MkdirAll(dirs.Data, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := Link(t.TempDir(), dirs.Staging()); err != nil {
		t.Fatal(err)
	}
	if err := stage(dirs, nil); err == nil {
		t.Error("replaced a staging folder that is a link")
	}
	if IsLink(dirs.Data) {
		t.Error("a normal folder is not a link")
	}
}

func TestExtract(t *testing.T) {
	dir := t.TempDir()
	archive := filepath.Join(dir, "mod.zip")
	zipFolder(t, archive, map[string]string{"Mod/manifest.json": "{}", "Mod/i18n/한국어.json": "hello"})
	dest := t.TempDir()
	if err := Extract(archive, dest); err != nil {
		t.Fatal(err)
	}
	if data, err := os.ReadFile(filepath.Join(dest, "Mod/i18n/한국어.json")); err != nil || string(data) != "hello" {
		t.Errorf("got %q, %v", data, err)
	}
	notAnArchive := filepath.Join(dir, "other.zip")
	write(t, notAnArchive, "hello", 0o644)
	if err := Extract(notAnArchive, t.TempDir()); err == nil {
		t.Error("extracted something that is not an archive")
	}
}

// zipFolder makes a ZIP file with these files.
func zipFolder(t *testing.T, path string, files map[string]string) {
	t.Helper()
	out, err := os.Create(path)
	if err != nil {
		t.Fatal(err)
	}
	archive := zip.NewWriter(out)
	for name, content := range files {
		// CreateHeader and not Create, which would say that a bad name is UTF-8.
		file, err := archive.CreateHeader(&zip.FileHeader{Name: name, Method: zip.Deflate, NonUTF8: true})
		if err != nil {
			t.Fatal(err)
		}
		io.WriteString(file, content)
	}
	if err := errors.Join(archive.Close(), out.Close()); err != nil {
		t.Fatal(err)
	}
}

func TestUnzip(t *testing.T) {
	archive := filepath.Join(t.TempDir(), "mod.zip")
	decode := func(name string) string { return strings.ReplaceAll(name, "\xc7\xd1", "한") }
	zipFolder(t, archive, map[string]string{`Mod\assets\a.txt`: "a", "Mod/\xc7\xd1.txt": "b", "Mod/empty/": ""})
	dest := t.TempDir()
	if err := unzip(archive, dest, decode); err != nil {
		t.Fatal(err)
	}
	for name, want := range map[string]string{"Mod/assets/a.txt": "a", "Mod/한.txt": "b"} {
		if data, err := os.ReadFile(filepath.Join(dest, name)); err != nil || string(data) != want {
			t.Errorf("%s: got %q, %v", name, data, err)
		}
	}
	for _, name := range []string{"../out.txt", "/out.txt", `..\out.txt`, "Mod/../../out.txt"} {
		zipFolder(t, archive, map[string]string{name: "x"})
		if err := unzip(archive, t.TempDir(), decode); err == nil {
			t.Errorf("%s was allowed", name)
		}
	}
}

func TestCopyFileKeepsTheContents(t *testing.T) {
	dir := t.TempDir()
	from, to := filepath.Join(dir, "from"), filepath.Join(dir, "to")
	write(t, from, "hello", 0o755)
	if err := errors.Join(CopyFile(from, to), Rename(to, from+"2"), copyContents(from, to)); err != nil {
		t.Fatal(err)
	}
	for _, path := range []string{to, from + "2"} {
		if data, err := os.ReadFile(path); err != nil || string(data) != "hello" {
			t.Errorf("got %q, %v", data, err)
		}
	}
	if info, err := os.Stat(to); err != nil || !IsFile(info.Mode()) {
		t.Errorf("%v is not a file: %v", info, err)
	}
}

func TestSteamLibraries(t *testing.T) {
	vdf := "\"libraryfolders\"\n{\n\t\"0\"\n\t{\n\t\t\"path\"\t\t\"C:\\\\Program Files (x86)\\\\Steam\"\n\t\t\"label\"\t\t\"\"\n\t}\r\n" +
		"\t\"1\"\n\t{\n\t\t\"path\"\t\t\"D:\\\\게임\"\r\n\t\t\"apps\"\n\t\t{\n\t\t\t\"413150\"\t\t\"1\"\n\t\t}\n\t}\n}\n"
	want := []string{`C:\Program Files (x86)\Steam`, `D:\게임`}
	if got := steamLibraries(vdf); !slices.Equal(got, want) {
		t.Errorf("got %q, want %q", got, want)
	}
}

// offlineRelease stands in for GitHub. The installer in it is a fakeInstaller.
func offlineRelease(t *testing.T, url string) func(url, dest string) error {
	program, err := os.Executable()
	if err != nil {
		t.Fatal(err)
	}
	data, err := os.ReadFile(program)
	if err != nil {
		t.Fatal(err)
	}
	archive := filepath.Join(t.TempDir(), "installer.zip")
	zipFolder(t, archive, map[string]string{"SMAPI 4.0.0 installer/" + installerBinary: string(data)})
	return func(address, dest string) error {
		if address == latestRelease {
			release := map[string]any{"tag_name": "4.0.0", "assets": []map[string]string{
				{"name": "SMAPI-4.0.0-installer-double-zipped.zip", "browser_download_url": "https://example.com"},
				{"name": "SMAPI-4.0.0-installer-for-developers.zip", "browser_download_url": "https://example.com"},
				{"name": "SMAPI-4.0.0-installer.zip", "browser_download_url": url},
			}}
			data, _ := json.Marshal(release)
			return os.WriteFile(dest, data, 0o644)
		}
		if address != url {
			return fmt.Errorf("unexpected download of %s", address)
		}
		return CopyFile(archive, dest)
	}
}

func TestInstallSMAPI(t *testing.T) {
	game := filepath.Join(t.TempDir(), "My Games")
	if err := os.Mkdir(game, 0o755); err != nil {
		t.Fatal(err)
	}
	var last *int
	version, err := installSMAPI(game, func(p Progress) { last = p.Percent },
		offlineRelease(t, downloadPrefix+"4.0.0/SMAPI-4.0.0-installer.zip"))
	if err != nil || version != "4.0.0" {
		t.Fatalf("got %q, %v", version, err)
	}
	if last == nil || *last != 100 {
		t.Errorf("the last progress was %v", last)
	}
}

func TestInstallSMAPIRefusesOtherAddresses(t *testing.T) {
	_, err := installSMAPI(t.TempDir(), func(Progress) {}, offlineRelease(t, "https://example.com/installer.zip"))
	if err == nil || err.Error() != "Unexpected installer URL" {
		t.Errorf("got %v", err)
	}
}

// This one downloads the real SMAPI and runs its installer, on a folder that only
// looks like the game. It shows that the installer still works the way we use it:
//
//	STARPATCH_TEST_ONLINE=1 go test ./internal/platform -run RealSMAPI -v
func TestInstallTheRealSMAPI(t *testing.T) {
	if os.Getenv("STARPATCH_TEST_ONLINE") == "" {
		t.Skip("STARPATCH_TEST_ONLINE is not set")
	}
	game := filepath.Join(t.TempDir(), "Stardew Valley")
	for _, name := range []string{"Stardew Valley.dll", "Stardew Valley.deps.json", gameBinary} {
		write(t, filepath.Join(game, name), "{}", 0o755)
	}
	version, err := InstallSMAPI(game, func(p Progress) { t.Log(p.Message) })
	if err != nil {
		t.Fatal(err)
	}
	t.Logf("installed SMAPI %s", version)
	for _, name := range SMAPIBuiltins {
		if fileIn(filepath.Join(game, "Mods", name), "manifest.json") == nil {
			t.Errorf("there is no %s", name)
		}
	}
}
