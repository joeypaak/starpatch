// Package platform is everything Starpatch asks of macOS: where folders are,
// finding and starting the game, opening archives and installing SMAPI.
// Another system would need its own version of this package and little else.
package platform

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
)

// Dirs are the folders and files Starpatch uses.
type Dirs struct {
	Home string
	Data string
}

// DirsFor returns the folders of the user whose home folder this is.
func DirsFor(home string) Dirs {
	return Dirs{Home: home, Data: filepath.Join(home, "Library/Application Support/Starpatch")}
}

// Library holds Starpatch's own copy of every imported mod.
func (d Dirs) Library() string { return filepath.Join(d.Data, "library") }

// Staging holds links to the mods of the profile that was launched last.
func (d Dirs) Staging() string { return filepath.Join(d.Data, "staging") }

// SMAPILog is where SMAPI writes what happened in the last game.
func (d Dirs) SMAPILog() string {
	return filepath.Join(d.Home, ".config/StardewValley/ErrorLogs/SMAPI-latest.txt")
}

// Reveal opens one of Starpatch's or the game's places in Finder.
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
	if err := exec.Command("/usr/bin/open", target).Run(); err != nil {
		return fmt.Errorf("Could not open %s", target)
	}
	return nil
}
