package platform

import (
	"archive/zip"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"syscall"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
	"golang.org/x/sys/windows/registry"
)

// The game's program files. SMAPI comes next to them and renames nothing.
const (
	systemName      = "windows"
	smapiBinary     = "StardewModdingAPI.exe"
	gameBinary      = "Stardew Valley.exe"
	installerBinary = "internal/windows/SMAPI.Installer.exe" // In SMAPI's download.
)

// DirsFor returns the folders of the user whose home folder this is. The data is
// in Local and not in Roaming, because a library of mods can be large: some
// companies and schools copy Roaming to a server.
func DirsFor(home string) Dirs {
	return Dirs{Home: home, Data: filepath.Join(home, `AppData\Local\Starpatch`), Games: storeFolders}
}

// SMAPILog is where SMAPI writes what happened in the last game.
func (d Dirs) SMAPILog() string {
	return filepath.Join(d.Home, `AppData\Roaming\StardewValley\ErrorLogs\SMAPI-latest.txt`)
}

// storeFolders asks the registry where Steam and GOG installed the game. SMAPI's
// own installer looks in the same places (GameScanner.cs).
func storeFolders() []Place {
	var places []Place
	add := func(source, path string) {
		if path != "" {
			places = append(places, Place{source, path})
		}
	}
	const inLibrary = `steamapps\common\Stardew Valley`
	add("steam", registryText(registry.LOCAL_MACHINE,
		`SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall\Steam App 413150`, "InstallLocation"))
	if steam := registryText(registry.CURRENT_USER, `Software\Valve\Steam`, "SteamPath"); steam != "" {
		add("steam", filepath.Join(steam, inLibrary))
		vdf, _ := os.ReadFile(filepath.Join(steam, `steamapps\libraryfolders.vdf`)) // No file: empty.
		for _, library := range steamLibraries(string(vdf)) {
			add("steam", filepath.Join(library, inLibrary))
		}
	}
	add("gog", registryText(registry.LOCAL_MACHINE,
		`SOFTWARE\WOW6432Node\GOG.com\Games\1453375253`, "PATH"))
	for _, programs := range []string{`C:\Program Files (x86)`, `C:\Program Files`} {
		add("steam", filepath.Join(programs, "Steam", inLibrary))
		add("gog", filepath.Join(programs, `GOG Galaxy\Games\Stardew Valley`))
	}
	add("gog", `C:\GOG Games\Stardew Valley`)
	return places
}

// registryText returns a text from the registry, or "" if it isn't there.
func registryText(root registry.Key, path, name string) string {
	key, err := registry.OpenKey(root, path, registry.QUERY_VALUE|registry.WOW64_64KEY)
	if err != nil {
		return ""
	}
	defer key.Close()
	text, _, _ := key.GetStringValue(name)
	return text
}

// programFolders are the places in a chosen folder where the game's programs can
// be. People may also point at the folder that the game's folder is in.
var programFolders = []string{".", "Stardew Valley"}

// vanilla finds the program that starts the game without mods.
func vanilla(game string, _ bool) *string { return fileIn(game, gameBinary) }

// prepare sets what only Windows needs to start the game. See start for input.
func prepare(game *exec.Cmd, input *os.File) error {
	handle := windows.Handle(input.Fd())
	if err := windows.SetHandleInformation(handle, windows.HANDLE_FLAG_INHERIT, windows.HANDLE_FLAG_INHERIT); err != nil {
		return err
	}
	game.SysProcAttr = &syscall.SysProcAttr{
		// SMAPI has a console. It can write to it, but nobody has to look at it.
		CreationFlags:              windows.CREATE_NO_WINDOW,
		AdditionalInheritedHandles: []syscall.Handle{syscall.Handle(handle)},
	}
	return nil
}

// isJunction reports whether this is a junction, Windows' link to a folder. Go
// calls it "irregular" and not a folder. Files in OneDrive are irregular too, but
// for Windows those are no folders.
func isJunction(info fs.FileInfo) bool {
	data, ok := info.Sys().(*syscall.Win32FileAttributeData)
	return ok && info.Mode()&fs.ModeIrregular != 0 && !info.IsDir() &&
		data.FileAttributes&windows.FILE_ATTRIBUTE_DIRECTORY != 0
}

// Link makes path a junction to the folder target. Windows also has symbolic
// links, but those need an administrator or "developer mode".
func Link(target, path string) error {
	target, err := filepath.Abs(target)
	if err != nil {
		return err
	}
	if err := os.Mkdir(path, 0o755); err != nil {
		return err
	}
	if err := makeJunction(path, target); err != nil {
		os.Remove(path)
		return fmt.Errorf("Could not link %s: %w", target, err)
	}
	return nil
}

// makeJunction turns an empty folder into a junction. Go has no function for it.
// What Windows wants is in its documentation at REPARSE_DATA_BUFFER.
func makeJunction(folder, target string) error {
	real, err := windows.UTF16FromString(`\??\` + target) // For Windows itself.
	if err != nil {
		return err
	}
	shown, err := windows.UTF16FromString(target) // For people.
	if err != nil {
		return err
	}
	// All numbers are 16 bits, and sizes are in bytes: 2 for each. The texts end
	// with a zero, which their own size leaves out.
	size := func(words []uint16) uint16 { return uint16(2 * len(words)) }
	body := []uint16{0, size(real) - 2, size(real), size(shown) - 2}
	body = append(append(body, real...), shown...)
	const tag = windows.IO_REPARSE_TAG_MOUNT_POINT
	data := append([]uint16{tag & 0xffff, tag >> 16, size(body), 0}, body...)
	if len(data)*2 > windows.MAXIMUM_REPARSE_DATA_BUFFER_SIZE {
		return errors.New("the path is too long")
	}

	name, err := windows.UTF16PtrFromString(folder)
	if err != nil {
		return err
	}
	handle, err := windows.CreateFile(name, windows.GENERIC_WRITE, 0, nil, windows.OPEN_EXISTING,
		windows.FILE_FLAG_OPEN_REPARSE_POINT|windows.FILE_FLAG_BACKUP_SEMANTICS, 0)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(handle)
	var written uint32
	return windows.DeviceIoControl(handle, windows.FSCTL_SET_REPARSE_POINT,
		(*byte)(unsafe.Pointer(&data[0])), uint32(2*len(data)), nil, 0, &written, nil)
}

// open shows a folder in File Explorer, or opens a file in its own app.
func open(path string) error {
	file, err := windows.UTF16PtrFromString(path)
	if err != nil {
		return err
	}
	return windows.ShellExecute(0, nil, file, nil, nil, windows.SW_SHOWNORMAL)
}

// IsFile reports whether this is a normal file: not a folder, link or device.
// Files in OneDrive are normal too, but Go calls them "irregular".
func IsFile(mode fs.FileMode) bool { return mode&fs.ModeType&^fs.ModeIrregular == 0 }

// CopyFile copies one file to a new place.
func CopyFile(from, to string) error { return copyContents(from, to) }

// Rename moves a file or folder on the same disk. Windows refuses that while a
// program has something in it open, and antivirus programs open every new file
// for a moment. So try again for two seconds.
func Rename(from, to string) error {
	for wait := time.Millisecond; ; wait *= 2 {
		err := os.Rename(from, to)
		busy := errors.Is(err, windows.ERROR_ACCESS_DENIED) || errors.Is(err, windows.ERROR_SHARING_VIOLATION)
		if !busy || wait > time.Second {
			return err
		}
		time.Sleep(wait)
	}
}

func unpack(archive, dest string) error {
	if strings.EqualFold(filepath.Ext(archive), ".zip") {
		err := unzip(archive, dest, fromSystemLetters)
		// Go knows the two usual ways to compress. Windows' tar knows a few more.
		if !errors.Is(err, zip.ErrAlgorithm) {
			return err
		}
	}
	system, err := windows.GetSystemDirectory()
	if err != nil {
		return err
	}
	// The full path, because Git for Windows has another tar that reads less.
	tar := exec.Command(filepath.Join(system, "tar.exe"))
	tar.SysProcAttr = &syscall.SysProcAttr{CreationFlags: windows.CREATE_NO_WINDOW}
	return untar(tar, archive, dest)
}

// fromSystemLetters reads text in the letters that this Windows uses for old
// programs. For a Korean Windows that is code page 949.
func fromSystemLetters(text string) string {
	const systemCodePage = 0 // CP_ACP
	in := []byte(text)
	out := make([]uint16, len(in)) // Never more letters than bytes.
	n, err := windows.MultiByteToWideChar(systemCodePage, 0, &in[0], int32(len(in)), &out[0], int32(len(out)))
	if err != nil {
		return strings.ToValidUTF8(text, "_")
	}
	return windows.UTF16ToString(out[:n])
}

// runInstaller runs SMAPI's installer in a console that nobody sees. The
// installer clears its console a few times, which fails when its output goes to
// us instead. So here we can't pass on the lines that it writes.
//
// Go note: exec.Command always connects the output of a program to something,
// so this starts it with Windows' own function.
func runInstaller(installer string, args []string, _ func(string)) error {
	line, err := windows.UTF16PtrFromString(windows.ComposeCommandLine(append([]string{installer}, args...)))
	if err != nil {
		return err
	}
	folder, err := windows.UTF16PtrFromString(filepath.Dir(installer))
	if err != nil {
		return err
	}
	startup := windows.StartupInfo{Flags: windows.STARTF_USESHOWWINDOW, ShowWindow: windows.SW_HIDE}
	startup.Cb = uint32(unsafe.Sizeof(startup))
	var process windows.ProcessInformation
	err = windows.CreateProcess(nil, line, nil, nil, false, windows.CREATE_NEW_CONSOLE, nil, folder, &startup, &process)
	if err != nil {
		return err
	}
	defer windows.CloseHandle(process.Process)
	defer windows.CloseHandle(process.Thread)
	// After some errors the installer waits for a key, which nobody can press here.
	const limit = 5 * time.Minute
	event, err := windows.WaitForSingleObject(process.Process, uint32(limit.Milliseconds()))
	if err != nil {
		return err
	}
	if event != windows.WAIT_OBJECT_0 {
		windows.TerminateProcess(process.Process, 1)
		return errors.New("the installer didn't finish")
	}
	var code uint32
	if err := windows.GetExitCodeProcess(process.Process, &code); err != nil {
		return err
	}
	if code != 0 {
		return fmt.Errorf("the installer stopped with code %d", code)
	}
	return nil
}
