package platform

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

// SMAPIBuiltins are the mods that come with SMAPI, in the game's Mods folder.
var SMAPIBuiltins = []string{"ConsoleCommands", "SaveBackup"}

// Status is what Starpatch found on this computer.
//
// Go note: a pointer (*string) can be nil, which becomes null in JSON. A plain
// string can only be empty.
type Status struct {
	AppVersion        string  `json:"app_version"`
	Platform          string  `json:"platform"`
	AppDataDir        string  `json:"app_data_dir"`
	LibraryDir        string  `json:"library_dir"`
	StagingDir        string  `json:"staging_dir"`
	GameFound         bool    `json:"game_found"`
	GameDir           *string `json:"game_dir"`
	GameSource        string  `json:"game_source"` // "custom", "steam", "gog" or "none".
	SMAPIInstalled    bool    `json:"smapi_installed"`
	SMAPIPath         *string `json:"smapi_path"`
	VanillaExecutable *string `json:"vanilla_executable"`
	SMAPILogPath      string  `json:"smapi_log_path"`
}

// Detect looks for the game: first in the folder the user chose (may be nil),
// then where stores put it.
func Detect(dirs Dirs, custom *string) Status {
	status := Status{
		Platform:     systemName,
		AppDataDir:   dirs.Data,
		LibraryDir:   dirs.Library(),
		StagingDir:   dirs.Staging(),
		GameSource:   "none",
		SMAPILogPath: dirs.SMAPILog(),
	}
	places := dirs.Games()
	if custom != nil {
		places = append([]Place{{"custom", *custom}}, places...)
	}
	for _, place := range places {
		game, ok := gameFolder(place.Path)
		if !ok {
			continue
		}
		status.GameFound = true
		status.GameDir = &game
		status.GameSource = place.Source
		status.SMAPIPath = fileIn(game, smapiBinary)
		status.SMAPIInstalled = status.SMAPIPath != nil
		status.VanillaExecutable = vanilla(game, status.SMAPIInstalled)
		break
	}
	return status
}

// gameFolder finds the folder with the game's programs in or near root.
func gameFolder(root string) (string, bool) {
	for _, folder := range programFolders {
		dir := filepath.Join(root, folder)
		if fileIn(dir, smapiBinary) != nil || vanilla(dir, true) != nil {
			return dir, true
		}
	}
	return "", false
}

// fileIn returns the path of a file in dir, or nil if there is no such file.
func fileIn(dir, name string) *string {
	path := filepath.Join(dir, name)
	if info, err := os.Stat(path); err != nil || !info.Mode().IsRegular() {
		return nil
	}
	return &path
}

// LaunchVanilla starts the game without mods.
func LaunchVanilla(status Status) (*exec.Cmd, error) {
	if status.VanillaExecutable == nil {
		return nil, errors.New("Vanilla executable not found")
	}
	return start(status, exec.Command(*status.VanillaExecutable))
}

// LaunchModded starts the game through SMAPI with only these mod folders.
func LaunchModded(dirs Dirs, status Status, mods []string) (*exec.Cmd, error) {
	if status.SMAPIPath == nil {
		return nil, errors.New("SMAPI is required for modded profiles")
	}
	if err := stage(dirs, mods); err != nil {
		return nil, err
	}
	return start(status, exec.Command(*status.SMAPIPath, "--mods-path", dirs.Staging()))
}

// start runs the game in its own folder. The caller must Wait for it.
//
// SMAPI reads commands from its console, and asks again right away when there is
// nothing to read. That would keep a processor core busy for the whole game. So
// it gets an input that stays open and never says anything: a pipe. The game
// holds both of its ends, so that it stays open after Starpatch has quit.
func start(status Status, cmd *exec.Cmd) (*exec.Cmd, error) {
	output, input, err := os.Pipe()
	if err != nil {
		return nil, err
	}
	defer output.Close()
	defer input.Close()
	cmd.Dir = *status.GameDir
	cmd.Stdin = output
	if err := prepare(cmd, input); err != nil {
		return nil, err
	}
	return cmd, cmd.Start()
}

// stage fills the staging folder with links to the mods. It prepares a new
// folder first and swaps it in at the end, so a failure keeps the old one.
func stage(dirs Dirs, mods []string) error {
	staging := dirs.Staging()
	if IsLink(staging) {
		return errors.New("Refusing to replace a linked staging directory")
	}
	if err := os.MkdirAll(dirs.Data, 0o755); err != nil {
		return err
	}
	tmp, err := os.MkdirTemp(dirs.Data, ".staging-")
	if err != nil {
		return err
	}
	// This deletes the links of the old staging folder, not what they point to.
	defer os.RemoveAll(tmp)

	next := filepath.Join(tmp, "next")
	if err := os.Mkdir(next, 0o755); err != nil {
		return err
	}
	for _, mod := range mods {
		if info, err := os.Stat(mod); err != nil || !info.IsDir() {
			continue
		}
		err := link(mod, filepath.Join(next, filepath.Base(mod)))
		if err != nil && !errors.Is(err, os.ErrExist) {
			return err
		}
	}
	if err := Rename(staging, filepath.Join(tmp, "old")); err != nil && !errors.Is(err, os.ErrNotExist) {
		return fmt.Errorf("Could not replace the staging directory: %w", err)
	}
	return Rename(next, staging)
}
