package mods

import (
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"

	"github.com/joeypaak/starpatch/internal/platform"
)

// Conflict is an import that waits for the user: the library already has a pack
// with the same mods.
type Conflict struct {
	SourcePath           string   `json:"source_path"`
	IncomingName         string   `json:"incoming_name"`
	ExistingModID        string   `json:"existing_mod_id"`
	ExistingName         string   `json:"existing_name"`
	ConflictingUniqueIDs []string `json:"conflicting_unique_ids"`
}

// Report says what happened to each file or folder of an import.
type Report struct {
	Imported  []Pack     `json:"imported"`
	Replaced  []Pack     `json:"replaced"`
	Conflicts []Conflict `json:"conflicts"`
	Errors    []string   `json:"errors"`
}

// Import copies archives and folders into the library. The originals stay where
// they are. A problem with one of them doesn't stop the others.
func Import(library string, sources []string, replace bool) (Report, error) {
	report := Report{Imported: []Pack{}, Replaced: []Pack{}, Conflicts: []Conflict{}, Errors: []string{}}
	if err := os.MkdirAll(library, 0o755); err != nil {
		return report, err
	}
	if platform.IsLink(library) {
		return report, errors.New("Library cannot be a symbolic link")
	}
	for _, source := range sources {
		if err := importOne(library, source, replace, &report); err != nil {
			report.Errors = append(report.Errors, fmt.Sprintf("%s: %v", source, err))
		}
	}
	return report, nil
}

func importOne(library, source string, replace bool, report *Report) error {
	source, err := filepath.EvalSymlinks(source)
	if err != nil {
		return err
	}
	info, err := os.Stat(source)
	if err != nil {
		return err
	}
	if inside(library, info) {
		return errors.New("Cannot import a parent of the library")
	}

	// Work in a hidden folder in the library, which Scan skips. It is on the
	// same disk, so the finished pack can be moved into place in one step.
	tmp, err := os.MkdirTemp(library, ".import-")
	if err != nil {
		return err
	}
	keep := false
	defer func() {
		if !keep {
			os.RemoveAll(tmp)
		}
	}()

	root := filepath.Join(tmp, "pack")
	if err := os.Mkdir(root, 0o755); err != nil {
		return err
	}
	base, err := unpack(source, info, root)
	if err != nil {
		return err
	}
	candidate, err := unwrap(root)
	if err != nil {
		return err
	}
	incoming, ok := Inspect(candidate)
	if !ok {
		return errors.New("No valid SMAPI manifest.json found")
	}
	conflict, err := findConflict(library, source, incoming)
	if err != nil {
		return err
	}

	if conflict == nil {
		name := base
		if candidate != root {
			name = incoming.ID // The archive had one folder in it: use its name.
		}
		dest, err := freeFolder(library, name)
		if err != nil {
			return err
		}
		if err := platform.Rename(candidate, dest); err != nil {
			return err
		}
		pack, ok := Inspect(dest)
		if !ok {
			return errors.New("Cannot read installed mod")
		}
		report.Imported = append(report.Imported, pack)
		return nil
	}
	if !replace {
		report.Conflicts = append(report.Conflicts, *conflict)
		return nil
	}

	// The new pack takes over the folder name, which is its ID, so that it stays
	// enabled in the same profiles.
	dest := filepath.Join(library, conflict.ExistingModID)
	if existing, err := os.Stat(dest); err != nil {
		return err
	} else if os.SameFile(existing, info) {
		return errors.New("Cannot replace a pack with itself")
	}
	backup := filepath.Join(tmp, "previous")
	if err := platform.Rename(dest, backup); err != nil {
		return err
	}
	err = platform.Rename(candidate, dest)
	if err == nil {
		if pack, ok := Inspect(dest); ok {
			report.Replaced = append(report.Replaced, pack)
			return nil
		}
		err = errors.New("Cannot read installed mod")
	}

	// Put the old pack back. Until that has worked, don't delete tmp: the user's
	// only copy is in there.
	keep = true
	if e := platform.Rename(dest, filepath.Join(tmp, "failed")); e != nil && !errors.Is(e, fs.ErrNotExist) {
		return fmt.Errorf("Backup retained at %s: %w", backup, e)
	}
	if e := platform.Rename(backup, dest); e != nil {
		return fmt.Errorf("Backup retained at %s: %w", backup, e)
	}
	keep = false
	return err
}

// inside reports whether path is the folder, or somewhere in it. It compares the
// folders themselves, because one folder can be written in several ways.
func inside(path string, folder fs.FileInfo) bool {
	for {
		if info, err := os.Stat(path); err == nil && os.SameFile(info, folder) {
			return true
		}
		parent := filepath.Dir(path)
		if parent == path {
			return false
		}
		path = parent
	}
}

var archiveTypes = []string{".zip", ".tar.gz", ".tgz", ".7z", ".rar"}

// unpack puts the contents of a folder or an archive into dest and returns its
// name, without ".zip" and so on.
func unpack(source string, info fs.FileInfo, dest string) (string, error) {
	name := filepath.Base(source)
	if info.IsDir() {
		return name, copyTree(source, dest)
	}
	if !platform.IsFile(info.Mode()) {
		return "", errors.New("Expected an archive or folder")
	}
	for _, ext := range archiveTypes {
		if strings.HasSuffix(strings.ToLower(name), ext) {
			return name[:len(name)-len(ext)], platform.Extract(source, dest)
		}
	}
	return "", errors.New("Unsupported archive type")
}

func copyTree(source, dest string) error {
	return filepath.WalkDir(source, func(path string, entry fs.DirEntry, err error) error {
		if err != nil || path == source {
			return err
		}
		relative, err := filepath.Rel(source, path)
		if err != nil {
			return err
		}
		target := filepath.Join(dest, relative)
		switch {
		case entry.IsDir():
			return os.Mkdir(target, 0o755)
		case platform.IsFile(entry.Type()) && !platform.IsLink(path):
			return platform.CopyFile(path, target)
		default:
			return fmt.Errorf("Unsupported link or special file: %s", path)
		}
	})
}

// unwrap opens folders that hold nothing but one other folder, as in
// "Mod 1.2.zip/Mod 1.2/Mod/manifest.json".
func unwrap(root string) (string, error) {
	for {
		entries, err := os.ReadDir(root)
		if err != nil {
			return "", err
		}
		entries = slices.DeleteFunc(entries, func(e fs.DirEntry) bool { return hidden(e.Name()) })
		if len(entries) != 1 || !entries[0].IsDir() {
			return root, nil
		}
		root = filepath.Join(root, entries[0].Name())
	}
}

// findConflict looks for a pack that has some of the same mods. nil means none.
func findConflict(library, source string, incoming Pack) (*Conflict, error) {
	var conflict *Conflict
	for _, pack := range Scan(library) {
		var overlap []string
		for _, id := range incoming.UniqueIDs {
			if slices.ContainsFunc(pack.UniqueIDs, func(uid string) bool { return strings.EqualFold(uid, id) }) {
				overlap = append(overlap, id)
			}
		}
		if len(overlap) == 0 {
			continue
		}
		if conflict != nil {
			return nil, errors.New("Multiple installed packs overlap. Resolve the conflicts individually.")
		}
		conflict = &Conflict{
			SourcePath:           source,
			IncomingName:         incoming.Name,
			ExistingModID:        pack.ID,
			ExistingName:         pack.Name,
			ConflictingUniqueIDs: overlap,
		}
	}
	return conflict, nil
}

// freeFolder returns a path in the library that isn't used yet: "Mod", or else
// "Mod (2)".
func freeFolder(library, name string) (string, error) {
	// Windows can't have a dot or a space at the end of a name.
	name = strings.TrimRight(strings.TrimSpace(name), ". ")
	if name == "" || hidden(name) {
		return "", errors.New("Invalid pack folder name")
	}
	dest := filepath.Join(library, name)
	for n := 2; ; n++ {
		if _, err := os.Lstat(dest); errors.Is(err, fs.ErrNotExist) {
			return dest, nil
		} else if err != nil {
			return "", err
		}
		dest = filepath.Join(library, fmt.Sprintf("%s (%d)", name, n))
	}
}

// Remove deletes a pack. forget must remove it from the profiles; if that fails,
// the pack is put back.
func Remove(library, id string, forget func() error) error {
	known := slices.ContainsFunc(Scan(library), func(p Pack) bool { return p.ID == id })
	if platform.IsLink(library) || !known {
		return errors.New("Unknown mod")
	}
	trash, err := os.MkdirTemp(library, ".remove-")
	if err != nil {
		return err
	}
	target, removed := filepath.Join(library, id), filepath.Join(trash, "removed")
	if err := platform.Rename(target, removed); err != nil {
		os.Remove(trash)
		return err
	}
	if err := forget(); err != nil {
		// os.Remove only deletes empty folders, so the pack is safe if it could
		// not be moved back.
		err = errors.Join(err, platform.Rename(removed, target))
		os.Remove(trash)
		return err
	}
	return os.RemoveAll(trash)
}
