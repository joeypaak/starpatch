package platform

import (
	"bufio"
	"io"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"

	"golang.org/x/sys/unix"
)

// The game's program files. When SMAPI installs itself it renames the game's
// own "StardewValley" to "StardewValley-original".
const (
	systemName      = "macos"
	smapiBinary     = "StardewModdingAPI"
	originalBinary  = "StardewValley-original"
	gameBinary      = "StardewValley"
	installerBinary = "internal/macOS/SMAPI.Installer" // In SMAPI's download.
)

// DirsFor returns the folders of the user whose home folder this is.
func DirsFor(home string) Dirs {
	support := filepath.Join(home, "Library/Application Support")
	return Dirs{
		Home: home,
		Data: filepath.Join(support, "Starpatch"),
		Games: func() []Place {
			return []Place{
				{"steam", filepath.Join(support, "Steam/steamapps/common/Stardew Valley")},
				{"gog", "/Applications/Stardew Valley.app"},
			}
		},
	}
}

// SMAPILog is where SMAPI writes what happened in the last game.
func (d Dirs) SMAPILog() string {
	return filepath.Join(d.Home, ".config/StardewValley/ErrorLogs/SMAPI-latest.txt")
}

// programFolders are the places in a chosen folder where the game's programs can
// be. People may point at that folder itself, at the app, or at the folder the
// app is in.
var programFolders = []string{".", "Contents/MacOS", "Stardew Valley.app/Contents/MacOS"}

// vanilla finds the program that starts the game without mods.
func vanilla(game string, smapiInstalled bool) *string {
	if smapiInstalled {
		if original := fileIn(game, originalBinary); original != nil {
			return original
		}
	}
	return fileIn(game, gameBinary)
}

// prepare sets what only macOS needs to start the game. See start for input.
func prepare(game *exec.Cmd, input *os.File) error {
	game.ExtraFiles = []*os.File{input}
	game.Stdout, game.Stderr = os.Stdout, os.Stderr
	return nil
}

// isJunction: only Windows has those.
func isJunction(fs.FileInfo) bool { return false }

// Link makes path a link to the folder target.
func Link(target, path string) error { return os.Symlink(target, path) }

// open shows a folder in Finder, or opens a file in its own app.
func open(path string) error { return exec.Command("/usr/bin/open", path).Run() }

// IsFile reports whether this is a normal file: not a folder, link or device.
func IsFile(mode fs.FileMode) bool { return mode.IsRegular() }

// CopyFile copies one file to a new place. On the same disk macOS can make a
// "clone", which is instant and takes no space until one of the two changes.
func CopyFile(from, to string) error {
	if unix.Clonefile(from, to, unix.CLONE_NOFOLLOW) == nil {
		return nil
	}
	return copyContents(from, to)
}

// Rename moves a file or folder on the same disk.
func Rename(from, to string) error { return os.Rename(from, to) }

func unpack(archive, dest string) error {
	return untar(exec.Command("/usr/bin/tar"), archive, dest)
}

// runInstaller runs SMAPI's installer and passes on each line that it writes.
func runInstaller(installer string, args []string, line func(string)) error {
	cmd := exec.Command(installer, args...)
	cmd.Dir = filepath.Dir(installer)
	cmd.Stderr = os.Stderr
	output, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	if err := cmd.Start(); err != nil {
		return err
	}
	lines := bufio.NewScanner(output)
	for lines.Scan() {
		line(lines.Text())
	}
	// If a line was too long for the Scanner, keep reading: the installer would
	// wait forever for someone to take its output.
	io.Copy(io.Discard, output)
	return cmd.Wait()
}
