// Package platform is everything Starpatch asks of the system: where folders
// are, finding and starting the game, opening archives and installing SMAPI.
//
// Go note: files that end in _darwin.go are only built for macOS, and those in
// _windows.go only for Windows. system_darwin.go and system_windows.go have the
// same functions, each for its own system. The other files work on both.
package platform

import (
	"fmt"
	"os"
	"path/filepath"
)

// Dirs are the folders and files Starpatch uses.
type Dirs struct {
	Home string
	Data string
	// Games lists where stores put the game. It is a function because the user may
	// install the game while Starpatch is open. Tests have their own, so that they
	// never find (and start) the real game.
	Games func() []Place
}

// Place is a folder that may have the game in it.
type Place struct{ Source, Path string }

// Library holds Starpatch's own copy of every imported mod.
func (d Dirs) Library() string { return filepath.Join(d.Data, "library") }

// Staging holds links to the mods of the profile that was launched last.
func (d Dirs) Staging() string { return filepath.Join(d.Data, "staging") }

// Reveal opens one of Starpatch's or the game's places in Finder or File
// Explorer.
func Reveal(status Status, kind string) error {
	var target string
	switch kind {
	case "game":
		if status.GameDir == nil {
			return fmt.Errorf("Path unavailable")
		}
		target = *status.GameDir
	case "smapi_log":
		target = status.SMAPILogPath
	case "library":
		target = status.LibraryDir
	case "staging":
		target = status.StagingDir
	case "app_data":
		target = status.AppDataDir
	default:
		return fmt.Errorf("Unknown path")
	}
	// Our own folders may not exist yet.
	if kind == "library" || kind == "staging" || kind == "app_data" {
		if err := os.MkdirAll(target, 0o755); err != nil {
			return err
		}
	}
	if err := open(target); err != nil {
		return fmt.Errorf("Could not open %s", target)
	}
	return nil
}
