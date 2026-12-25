// Package app is what the frontend can ask of Starpatch. Wails turns every
// exported method of Service into a TypeScript function: return values become
// JSON and errors become rejected promises.
//
// Most methods change something and then return the whole AppState, so that the
// frontend never has to work out what else changed.
package app

import (
	"errors"
	"os/exec"
	"path/filepath"
	"slices"
	"sync"

	"github.com/joeypaak/starpatch/internal/mods"
	"github.com/joeypaak/starpatch/internal/platform"
	"github.com/joeypaak/starpatch/internal/store"
)

// Version is the app's version. When it changes, change it in build/config.yml,
// build/darwin/*.plist, build/windows and frontend/package.json too (a test
// compares them).
const Version = "1.0.0"

// Host is what internal/desktop does for this package, so that it doesn't depend
// on Wails and its tests run without a window.
type Host struct {
	Emit            func(eventType string, payload any)
	PickFolder      func() (string, error)   // "" if the user cancelled.
	PickArchives    func() ([]string, error) // Empty if the user cancelled.
	SettingsChanged func(store.Settings)
	StateChanged    func(AppState)
}

// Error is an error with a code that the frontend can act on. Wails sends it as
// the "cause" of the JavaScript error.
type Error struct {
	Code    string `json:"code"`
	Message string `json:"message"`
	err     error
}

func (e *Error) Error() string { return e.Message }
func (e *Error) Unwrap() error { return e.err }

func fail(code string, err error) error { return &Error{Code: code, Message: err.Error(), err: err} }

// GameState says whether a game that Starpatch started is still running.
type GameState struct {
	Running   bool    `json:"running"`
	ProfileID *string `json:"profile_id"`
	PID       *int    `json:"pid"`
}

// AppState is everything the main window shows.
type AppState struct {
	Status                   platform.Status          `json:"status"`
	Settings                 store.Settings           `json:"settings"`
	Profiles                 []store.Profile          `json:"profiles"`
	ActiveProfileID          string                   `json:"active_profile_id"`
	Mods                     []mods.Pack              `json:"mods"`
	MissingDependencies      []mods.MissingDependency `json:"missing_dependencies"`
	GameState                GameState                `json:"game_state"`
	ExistingDefaultModsCount int                      `json:"existing_default_mods_count"`
}

// AboutState is what the About window shows.
type AboutState struct {
	Settings store.Settings  `json:"settings"`
	Status   platform.Status `json:"status"`
}

// Service is the Go side of the app.
type Service struct {
	dirs  platform.Dirs
	store store.Store
	host  Host

	// mu lets one method at a time read and change the files and the two fields
	// below. Don't hold it while the user is choosing a file or during a
	// download: the rest of the app would have to wait.
	mu         sync.Mutex
	game       GameState
	installing bool
}

// New makes a Service that works in these folders.
func New(dirs platform.Dirs, host Host) *Service {
	return &Service{dirs: dirs, store: store.New(dirs.Data), host: host}
}

// ------------------------------------------------------------------- State

// state reads everything again. The caller holds s.mu.
func (s *Service) state() (AppState, error) {
	settings, err := s.store.Settings()
	if err != nil {
		return AppState{}, fail("STATE_LOAD_FAILED", err)
	}
	registry, err := s.store.Registry()
	if err != nil {
		return AppState{}, fail("STATE_LOAD_FAILED", err)
	}
	status := s.detect(settings)
	packs := mods.Scan(s.dirs.Library())
	state := AppState{
		Status:              status,
		Settings:            settings,
		Profiles:            registry.Profiles,
		ActiveProfileID:     registry.ActiveProfileID,
		Mods:                packs,
		MissingDependencies: mods.Missing(packs, registry.Active().EnabledModIDs, settings.IncludeSMAPIBuiltins),
		GameState:           s.game,
	}
	if len(packs) == 0 && !settings.DismissedFirstRunImport {
		state.ExistingDefaultModsCount = len(defaultMods(status))
	}
	s.host.StateChanged(state)
	return state, nil
}

func (s *Service) detect(settings store.Settings) platform.Status {
	status := platform.Detect(s.dirs, settings.GameDirOverride)
	status.AppVersion = Version
	return status
}

// status reads the settings and looks for the game. The caller holds s.mu.
func (s *Service) status() (platform.Status, error) {
	settings, err := s.store.Settings()
	if err != nil {
		return platform.Status{}, fail("STATE_LOAD_FAILED", err)
	}
	return s.detect(settings), nil
}

// defaultMods are the user's mods in the game's own Mods folder.
func defaultMods(status platform.Status) []string {
	if status.GameDir == nil {
		return nil
	}
	folder := filepath.Join(*status.GameDir, "Mods")
	var paths []string
	for _, pack := range mods.Scan(folder) {
		if !slices.Contains(platform.SMAPIBuiltins, pack.ID) {
			paths = append(paths, filepath.Join(folder, pack.ID))
		}
	}
	return paths
}

func (s *Service) GetAppState() (AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.state()
}

// GetAboutState reads less than GetAppState, so that the About window opens fast.
func (s *Service) GetAboutState() (AboutState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	settings, err := s.store.Settings()
	if err != nil {
		return AboutState{}, fail("STATE_LOAD_FAILED", err)
	}
	return AboutState{Settings: settings, Status: s.detect(settings)}, nil
}

// RevealPath opens a place in Finder or File Explorer: "game", "library", "staging", "app_data"
// or "smapi_log".
func (s *Service) RevealPath(kind string) error {
	s.mu.Lock()
	status, err := s.status()
	s.mu.Unlock()
	if err != nil {
		return err
	}
	if err := platform.Reveal(status, kind); err != nil {
		return fail("REVEAL_FAILED", err)
	}
	return nil
}

// ---------------------------------------------------------------- Profiles

// editProfiles reads the profiles, lets edit change them and saves the result.
// If edit fails, nothing is saved.
func (s *Service) editProfiles(edit func(*store.Registry) error) (AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	registry, err := s.store.Registry()
	if err == nil {
		err = edit(registry)
	}
	if err == nil {
		err = s.store.SaveRegistry(registry)
	}
	if err != nil {
		return AppState{}, fail("PROFILE_ERROR", err)
	}
	return s.state()
}

func (s *Service) SelectProfile(id string) (AppState, error) {
	return s.editProfiles(func(r *store.Registry) error { return r.Select(id) })
}

// CreateProfile adds a profile and selects it. emoji can be "".
func (s *Service) CreateProfile(name, emoji string) (AppState, error) {
	return s.editProfiles(func(r *store.Registry) error { return r.Create(name, emoji) })
}

func (s *Service) RenameProfile(id, name string) (AppState, error) {
	return s.editProfiles(func(r *store.Registry) error { return r.Rename(id, name) })
}

// SetProfileEmoji changes the emoji of a profile. "" removes it.
func (s *Service) SetProfileEmoji(id, emoji string) (AppState, error) {
	return s.editProfiles(func(r *store.Registry) error { return r.SetEmoji(id, emoji) })
}

func (s *Service) ReorderProfiles(ids []string) (AppState, error) {
	return s.editProfiles(func(r *store.Registry) error { return r.Reorder(ids) })
}

func (s *Service) DuplicateProfile(id string) (AppState, error) {
	return s.editProfiles(func(r *store.Registry) error { return r.Duplicate(id) })
}

func (s *Service) DeleteProfile(id string) (AppState, error) {
	return s.editProfiles(func(r *store.Registry) error { return r.Delete(id) })
}

func (s *Service) ToggleMod(profileID, modID string, enabled bool) (AppState, error) {
	return s.editProfiles(func(r *store.Registry) error { return r.SetMod(profileID, modID, enabled) })
}

// EnableMissingDependencies turns on what the enabled mods need, as far as it is
// in the library. With a modID it only looks at what that mod needs.
func (s *Service) EnableMissingDependencies(profileID, modID string) (AppState, error) {
	return s.editProfiles(func(r *store.Registry) error {
		settings, err := s.store.Settings()
		if err != nil {
			return err
		}
		profile, err := r.Get(profileID)
		if err != nil {
			return err
		}
		if profile.IsBuiltin {
			return errors.New("Vanilla is read-only")
		}
		packs := mods.Scan(s.dirs.Library())
		for _, d := range mods.Missing(packs, profile.EnabledModIDs, settings.IncludeSMAPIBuiltins) {
			if d.AvailableModID == nil || modID != "" && modID != d.ModID {
				continue
			}
			if err := r.SetMod(profileID, *d.AvailableModID, true); err != nil {
				return err
			}
		}
		return nil
	})
}

// ---------------------------------------------------------------- Settings

// editSettings is editProfiles for settings.
func (s *Service) editSettings(edit func(store.Settings) store.Settings) (AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	settings, err := s.store.Settings()
	if err == nil {
		settings = edit(settings)
		err = s.store.SaveSettings(settings)
	}
	if err != nil {
		return AppState{}, fail("SETTINGS_ERROR", err)
	}
	s.host.SettingsChanged(settings)
	return s.state()
}

func (s *Service) UpdateSettings(patch store.SettingsPatch) (AppState, error) {
	return s.editSettings(patch.Apply)
}

func (s *Service) setGameDir(path *string) (AppState, error) {
	return s.editSettings(func(settings store.Settings) store.Settings {
		settings.GameDirOverride = path
		return settings
	})
}

// ResetGameDir goes back to looking for the game ourselves.
func (s *Service) ResetGameDir() (AppState, error) { return s.setGameDir(nil) }

// PickedState is the answer to a method that first lets the user choose a file or
// folder. If they cancelled, the rest is empty.
type PickedState struct {
	Cancelled bool         `json:"cancelled"`
	Result    *mods.Report `json:"result"` // Only for an import.
	State     *AppState    `json:"state"`
}

// PickGameDir lets the user choose the game's folder.
func (s *Service) PickGameDir() (PickedState, error) {
	path, err := s.host.PickFolder()
	if err != nil {
		return PickedState{}, fail("SETTINGS_ERROR", err)
	}
	if path == "" {
		return PickedState{Cancelled: true}, nil
	}
	if platform.Detect(s.dirs, &path).GameSource != "custom" {
		return PickedState{}, fail("SETTINGS_ERROR", errors.New("Invalid Stardew Valley folder"))
	}
	state, err := s.setGameDir(&path)
	if err != nil {
		return PickedState{}, err
	}
	return PickedState{State: &state}, nil
}

// DismissFirstRunImport stops offering to import the mods in the game's folder.
func (s *Service) DismissFirstRunImport() (AppState, error) {
	return s.editSettings(func(settings store.Settings) store.Settings {
		settings.DismissedFirstRunImport = true
		return settings
	})
}

// -------------------------------------------------------------------- Mods

// ImportedState is what an import did, and the state after it.
type ImportedState struct {
	Result mods.Report `json:"result"`
	State  AppState    `json:"state"`
}

// ImportModPaths copies archives and folders into the library. Without replace,
// mods that are already there are reported as conflicts.
func (s *Service) ImportModPaths(paths []string, replace bool) (ImportedState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	return s.importMods(paths, replace)
}

// importMods is ImportModPaths for callers that hold s.mu.
func (s *Service) importMods(paths []string, replace bool) (ImportedState, error) {
	report, err := mods.Import(s.dirs.Library(), paths, replace)
	if err != nil {
		return ImportedState{}, fail("IMPORT_FAILED", err)
	}
	state, err := s.state()
	return ImportedState{Result: report, State: state}, err
}

// PickAndImportMod lets the user choose what to import. mode is "archive" or
// "folder".
func (s *Service) PickAndImportMod(mode string) (PickedState, error) {
	var paths []string
	var err error
	if mode == "folder" {
		var folder string
		if folder, err = s.host.PickFolder(); folder != "" {
			paths = []string{folder}
		}
	} else {
		paths, err = s.host.PickArchives()
	}
	if err != nil {
		return PickedState{}, fail("IMPORT_FAILED", err)
	}
	if len(paths) == 0 {
		return PickedState{Cancelled: true}, nil
	}
	imported, err := s.ImportModPaths(paths, false)
	if err != nil {
		return PickedState{}, err
	}
	return PickedState{Result: &imported.Result, State: &imported.State}, nil
}

// ImportExistingDefaultMods copies the mods from the game's own Mods folder, and
// doesn't offer that again.
func (s *Service) ImportExistingDefaultMods() (ImportedState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	settings, err := s.store.Settings()
	if err != nil {
		return ImportedState{}, fail("IMPORT_FAILED", err)
	}
	report, err := mods.Import(s.dirs.Library(), defaultMods(s.detect(settings)), false)
	if err != nil {
		return ImportedState{}, fail("IMPORT_FAILED", err)
	}
	settings.DismissedFirstRunImport = true
	if err := s.store.SaveSettings(settings); err != nil {
		return ImportedState{}, fail("IMPORT_FAILED", err)
	}
	state, err := s.state()
	return ImportedState{Result: report, State: state}, err
}

// RemoveMod deletes a pack from the library and from every profile.
func (s *Service) RemoveMod(id string) (AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	registry, err := s.store.Registry()
	if err == nil {
		err = mods.Remove(s.dirs.Library(), id, func() error {
			registry.ForgetMod(id)
			return s.store.SaveRegistry(registry)
		})
	}
	if err != nil {
		return AppState{}, fail("REMOVE_FAILED", err)
	}
	return s.state()
}

// -------------------------------------------------------------------- Game

// idleGame returns where the game is, or an error if it is running, SMAPI is
// being installed or there is no game. The caller holds s.mu.
func (s *Service) idleGame() (platform.Status, error) {
	if s.game.Running {
		return platform.Status{}, fail("GAME_ALREADY_RUNNING", errors.New("Stardew Valley is already running"))
	}
	if s.installing {
		return platform.Status{}, fail("SMAPI_INSTALL_IN_PROGRESS", errors.New("Installation in progress"))
	}
	status, err := s.status()
	if err == nil && !status.GameFound {
		err = fail("GAME_NOT_FOUND", errors.New("Locate Stardew Valley in System"))
	}
	return status, err
}

// LaunchProfile starts the game with the mods of a profile, or of the active one
// if profileID is "". It doesn't wait for the game to end: a "game_exited" event
// follows.
func (s *Service) LaunchProfile(profileID string) (AppState, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	status, err := s.idleGame()
	if err != nil {
		return AppState{}, err
	}
	registry, err := s.store.Registry()
	if err != nil {
		return AppState{}, fail("PROFILE_ERROR", err)
	}
	if profileID == "" {
		profileID = registry.ActiveProfileID
	}
	profile, err := registry.Get(profileID)
	if err != nil {
		return AppState{}, fail("PROFILE_ERROR", err)
	}

	var game *exec.Cmd
	if profile.ID == store.VanillaID {
		if status.VanillaExecutable == nil {
			return AppState{}, fail("VANILLA_NOT_FOUND", errors.New("Missing vanilla executable"))
		}
		game, err = platform.LaunchVanilla(status)
	} else {
		if !status.SMAPIInstalled {
			return AppState{}, fail("SMAPI_NOT_INSTALLED", errors.New("Install SMAPI in System before launching modded profiles"))
		}
		var folders []string
		if folders, err = s.modFolders(status, profile); err == nil {
			game, err = platform.LaunchModded(s.dirs, status, folders)
		}
	}
	if err != nil {
		return AppState{}, fail("LAUNCH_FAILED", err)
	}

	pid := game.Process.Pid
	s.game = GameState{Running: true, ProfileID: &profileID, PID: &pid}
	go s.waitForGame(game, profileID)
	return s.state()
}

// modFolders lists the folders of the mods that a profile uses.
func (s *Service) modFolders(status platform.Status, profile *store.Profile) ([]string, error) {
	settings, err := s.store.Settings()
	if err != nil {
		return nil, err
	}
	var folders []string
	if settings.IncludeSMAPIBuiltins {
		for _, name := range platform.SMAPIBuiltins {
			folders = append(folders, filepath.Join(*status.GameDir, "Mods", name))
		}
	}
	for _, pack := range mods.Scan(s.dirs.Library()) {
		if slices.Contains(profile.EnabledModIDs, pack.ID) {
			folders = append(folders, filepath.Join(s.dirs.Library(), pack.ID))
		}
	}
	return folders, nil
}

// GameExited is the payload of "game_exited".
type GameExited struct {
	ExitCode  int    `json:"exit_code"` // -1 if the game was killed.
	ProfileID string `json:"profile_id"`
}

// waitForGame runs in its own goroutine for as long as the game is open.
func (s *Service) waitForGame(game *exec.Cmd, profileID string) {
	game.Wait() // The exit code says enough, so its error isn't needed.
	s.mu.Lock()
	s.game = GameState{}
	s.mu.Unlock()
	s.host.Emit("game_exited", GameExited{ExitCode: game.ProcessState.ExitCode(), ProfileID: profileID})
}

// InstalledState is the version of SMAPI that was installed, and the state after.
type InstalledState struct {
	Version string   `json:"version"`
	State   AppState `json:"state"`
}

// InstallSMAPI downloads and installs SMAPI. "smapi_install_progress" events
// tell how far it is.
func (s *Service) InstallSMAPI() (InstalledState, error) {
	status, err := s.beginInstall()
	if err != nil {
		return InstalledState{}, err
	}
	version, err := platform.InstallSMAPI(*status.GameDir, func(p platform.Progress) {
		s.host.Emit("smapi_install_progress", p)
	})

	s.mu.Lock()
	defer s.mu.Unlock()
	s.installing = false
	if err != nil {
		return InstalledState{}, fail("SMAPI_INSTALL_FAILED", err)
	}
	state, err := s.state()
	return InstalledState{Version: version, State: state}, err
}

func (s *Service) beginInstall() (platform.Status, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	status, err := s.idleGame()
	if err == nil && status.SMAPIInstalled {
		err = fail("SMAPI_INSTALL_FAILED", errors.New("SMAPI is already installed"))
	}
	if err == nil {
		s.installing = true
	}
	return status, err
}
