package app

import (
	"encoding/json"
	"errors"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"github.com/joeypaak/starpatch/internal/store"
)

// fakeHost stands in for internal/desktop and remembers what it was told.
type fakeHost struct {
	events   chan string
	exits    chan GameExited
	settings []store.Settings
	folder   string
	archives []string
}

func newService(t *testing.T) (*Service, *fakeHost, string) {
	home := t.TempDir()
	host := &fakeHost{events: make(chan string, 100), exits: make(chan GameExited, 1)}
	return New(home, Host{
		Emit: func(eventType string, payload any) {
			host.events <- eventType
			if exit, ok := payload.(GameExited); ok {
				host.exits <- exit
			}
		},
		PickFolder:      func() (string, error) { return host.folder, nil },
		PickArchives:    func() ([]string, error) { return host.archives, nil },
		SettingsChanged: func(s store.Settings) { host.settings = append(host.settings, s) },
		StateChanged:    func(AppState) {},
	}), host, home
}

func write(t *testing.T, path, content string, mode os.FileMode) {
	t.Helper()
	if err := errors.Join(os.MkdirAll(filepath.Dir(path), 0o755), os.WriteFile(path, []byte(content), mode)); err != nil {
		t.Fatal(err)
	}
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func code(err error) string {
	var e *Error
	if errors.As(err, &e) {
		return e.Code
	}
	return ""
}

// The frontend uses lists without checking for null first.
func TestEmptyListsAreNotNull(t *testing.T) {
	s, _, home := newService(t)
	state, err := s.GetAppState()
	must(t, err)
	data, err := json.Marshal(state)
	must(t, err)
	var fields map[string]any
	must(t, json.Unmarshal(data, &fields))
	for _, name := range []string{"mods", "missing_dependencies", "profiles"} {
		if _, isList := fields[name].([]any); !isList {
			t.Errorf("%s is %v", name, fields[name])
		}
	}
	if strings.Contains(string(data), `"enabled_mod_ids":null`) {
		t.Error("enabled_mod_ids is null")
	}
	if _, err := os.Stat(filepath.Join(home, "Library")); !os.IsNotExist(err) {
		t.Error("reading the state wrote something")
	}

	imported, err := s.ImportModPaths([]string{}, false)
	must(t, err)
	data, err = json.Marshal(imported.Result)
	must(t, err)
	if string(data) != `{"imported":[],"replaced":[],"conflicts":[],"errors":[]}` {
		t.Errorf("got %s", data)
	}
}

func TestErrorsHaveACodeForTheFrontend(t *testing.T) {
	s, _, _ := newService(t)
	_, err := s.RenameProfile("vanilla", "Other")
	data, jsonErr := json.Marshal(&err) // What Wails does with it.
	must(t, jsonErr)
	if string(data) != `{"code":"PROFILE_ERROR","message":"Vanilla is read-only"}` {
		t.Errorf("got %s", data)
	}
	if _, err := s.EnableMissingDependencies("vanilla", ""); code(err) != "PROFILE_ERROR" {
		t.Errorf("got %v", err)
	}
	if _, err := s.RemoveMod("../x"); code(err) != "REMOVE_FAILED" {
		t.Errorf("got %v", err)
	}
	if err := s.RevealPath("elsewhere"); code(err) != "REVEAL_FAILED" {
		t.Errorf("got %v", err)
	}
}

func TestImportFromTheGameAndEnableWhatIsMissing(t *testing.T) {
	s, host, home := newService(t)
	game := filepath.Join(home, "Game")
	write(t, filepath.Join(game, "StardewValley"), "", 0o755)
	write(t, filepath.Join(game, "Mods/ConsoleCommands/manifest.json"), "{Name:'ConsoleCommands'}", 0o644)
	write(t, filepath.Join(game, "Mods/Pack/A/manifest.json"), "{Name:'A',Dependencies:[{UniqueID:'SMAPI.SaveBackup'},{UniqueID:'Loader'}]}", 0o644)
	write(t, filepath.Join(game, "Mods/Pack/B/manifest.json"), "{Name:'B',ContentPackFor:{UniqueID:'loader'}}", 0o644)

	picked, err := s.PickGameDir()
	if err != nil || !picked.Cancelled {
		t.Fatalf("no folder chosen: %+v, %v", picked, err)
	}
	host.folder = home
	if _, err := s.PickGameDir(); code(err) != "SETTINGS_ERROR" {
		t.Errorf("chose a folder without the game: %v", err)
	}
	host.folder = game
	picked, err = s.PickGameDir()
	must(t, err)
	if picked.State.Status.GameSource != "custom" || picked.State.ExistingDefaultModsCount != 1 || len(host.settings) != 1 {
		t.Fatalf("got %+v", picked.State)
	}

	imported, err := s.ImportExistingDefaultMods()
	must(t, err)
	if len(imported.State.Mods) != 1 || !imported.State.Settings.DismissedFirstRunImport {
		t.Fatalf("got %+v", imported.State)
	}
	state, err := s.ToggleMod("modded", "Pack", true)
	must(t, err)
	if len(state.MissingDependencies) != 1 || state.MissingDependencies[0].AvailableModID != nil {
		t.Fatalf("got %+v", state.MissingDependencies)
	}

	loader := filepath.Join(home, "Loader")
	write(t, filepath.Join(loader, "manifest.json"), "{Name:'Loader'}", 0o644)
	host.folder = loader
	picked, err = s.PickAndImportMod("folder")
	must(t, err)
	if len(picked.Result.Imported) != 1 {
		t.Fatalf("got %+v", picked.Result)
	}
	if state, err = s.EnableMissingDependencies("modded", "Other"); err != nil || len(state.MissingDependencies) != 1 {
		t.Errorf("got %+v, %v", state.MissingDependencies, err)
	}
	if state, err = s.EnableMissingDependencies("modded", "Pack"); err != nil || len(state.MissingDependencies) != 0 {
		t.Errorf("got %+v, %v", state.MissingDependencies, err)
	}

	state, err = s.RemoveMod("Pack")
	must(t, err)
	for _, p := range state.Profiles {
		if p.ID == "modded" && (len(p.EnabledModIDs) != 1 || p.EnabledModIDs[0] != "Loader") {
			t.Errorf("got %+v", p)
		}
	}
}

func TestLaunch(t *testing.T) {
	s, host, home := newService(t)
	if _, err := s.LaunchProfile(""); code(err) != "GAME_NOT_FOUND" {
		// On a Mac with the GOG version there is a game after all.
		t.Skipf("found a game outside of the test: %v", err)
	}
	game := filepath.Join(home, "Library/Application Support/Steam/steamapps/common/Stardew Valley/Contents/MacOS")
	// This "game" runs until there is a file called stop.
	script := "#!/bin/sh\nwhile [ ! -e stop ]; do sleep 0.05; done\nrm stop\nexit 3\n"
	write(t, filepath.Join(game, "StardewValley"), script, 0o755)
	if _, err := s.LaunchProfile("modded"); code(err) != "SMAPI_NOT_INSTALLED" {
		t.Errorf("got %v", err)
	}
	if _, err := s.LaunchProfile("unknown"); code(err) != "PROFILE_ERROR" {
		t.Errorf("got %v", err)
	}
	write(t, filepath.Join(game, "StardewValley-original"), script, 0o755)
	write(t, filepath.Join(game, "StardewModdingAPI"), script, 0o755)
	write(t, filepath.Join(game, "Mods/SaveBackup/manifest.json"), "{}", 0o644)
	write(t, filepath.Join(home, "Library/Application Support/Starpatch/library/On/manifest.json"), "{}", 0o644)
	write(t, filepath.Join(home, "Library/Application Support/Starpatch/library/Off/manifest.json"), "{}", 0o644)
	_, err := s.ToggleMod("modded", "On", true)
	must(t, err)

	for _, profile := range []string{"vanilla", ""} {
		state, err := s.LaunchProfile(profile)
		must(t, err)
		if !state.GameState.Running || *state.GameState.PID == 0 {
			t.Errorf("got %+v", state.GameState)
		}
		if _, err := s.LaunchProfile("vanilla"); code(err) != "GAME_ALREADY_RUNNING" {
			t.Errorf("started twice: %v", err)
		}
		if _, err := s.InstallSMAPI(); code(err) != "GAME_ALREADY_RUNNING" {
			t.Errorf("installed during a game: %v", err)
		}
		write(t, filepath.Join(game, "stop"), "", 0o644)
		select {
		case exit := <-host.exits:
			if exit.ExitCode != 3 || exit.ProfileID != *state.GameState.ProfileID {
				t.Errorf("got %+v", exit)
			}
		case <-time.After(10 * time.Second):
			t.Fatal("the game did not end")
		}
		if state, err = s.GetAppState(); err != nil || state.GameState.Running {
			t.Errorf("still running: %+v, %v", state.GameState, err)
		}
	}
	links, err := os.ReadDir(filepath.Join(home, "Library/Application Support/Starpatch/staging"))
	must(t, err)
	if len(links) != 2 || links[0].Name() != "On" || links[1].Name() != "SaveBackup" {
		t.Errorf("staging has %v", links)
	}
	if _, err := s.InstallSMAPI(); code(err) != "SMAPI_INSTALL_FAILED" {
		t.Errorf("installed twice: %v", err)
	}
}

// The version is written in several files that each need it in their own way.
func TestVersionIsTheSameEverywhere(t *testing.T) {
	for file, text := range map[string]string{
		"build/config.yml":            `version: "` + Version + `"`,
		"build/darwin/Info.plist":     "<string>" + Version + "</string>",
		"build/darwin/Info.dev.plist": "<string>" + Version + "</string>",
		"frontend/package.json":       `"version": "` + Version + `"`,
		"frontend/package-lock.json":  `"version": "` + Version + `"`,
	} {
		data, err := os.ReadFile(filepath.Join("../..", file))
		must(t, err)
		if !strings.Contains(string(data), text) {
			t.Errorf("%s has another version than %s", file, Version)
		}
	}
}
