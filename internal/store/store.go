// Package store keeps settings and profiles in two JSON files:
//
//	settings.json  what the user chose in Settings and System
//	profiles.json  the profiles, their order and the mods they use
//
// Both have "schema_version": 1. The Tauri and Python versions of Starpatch
// wrote the same files, so an existing library keeps working.
package store

import (
	"bytes"
	"encoding/json"
	"errors"
	"fmt"
	"io/fs"
	"os"
	"path/filepath"

	"github.com/joeypaak/starpatch/internal/platform"
)

const schemaVersion = 1

// Store reads and writes the files in one folder. It has no lock of its own:
// internal/app makes sure that only one change happens at a time.
type Store struct{ dir string }

// New does not touch the disk; the folder is made when something is saved.
func New(dir string) Store { return Store{dir: dir} }

func (s Store) settingsFile() string { return filepath.Join(s.dir, "settings.json") }
func (s Store) profilesFile() string { return filepath.Join(s.dir, "profiles.json") }

// read fills v from a JSON file. Values that the file doesn't have stay as they
// are in v. It returns false if there is no such file.
func read(path string, v any) (bool, error) {
	data, err := os.ReadFile(path)
	if errors.Is(err, fs.ErrNotExist) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	// The oldest files have no version. A newer Starpatch may write files that
	// this one doesn't understand, so stop before we damage them.
	header := struct {
		SchemaVersion int `json:"schema_version"`
	}{SchemaVersion: schemaVersion}
	if err := json.Unmarshal(data, &header); err != nil {
		return false, fmt.Errorf("%s: %w", path, err)
	}
	if header.SchemaVersion != schemaVersion {
		return false, fmt.Errorf("Unsupported data format in %s", path)
	}
	if err := json.Unmarshal(data, v); err != nil {
		return false, fmt.Errorf("%s: %w", path, err)
	}
	return true, nil
}

// save writes v to a new file next to path and then renames it. If the
// computer loses power halfway, the old file is still complete.
func save(path string, v any) error {
	var data bytes.Buffer
	encoder := json.NewEncoder(&data)
	encoder.SetIndent("", "  ")
	encoder.SetEscapeHTML(false)
	if err := encoder.Encode(v); err != nil {
		return err
	}
	dir := filepath.Dir(path)
	if err := os.MkdirAll(dir, 0o755); err != nil {
		return err
	}
	tmp, err := os.CreateTemp(dir, ".save-")
	if err != nil {
		return err
	}
	defer os.Remove(tmp.Name()) // Does nothing after the rename.
	_, err = tmp.Write(data.Bytes())
	if err == nil {
		err = tmp.Sync()
	}
	if err := errors.Join(err, tmp.Close()); err != nil {
		return err
	}
	return platform.Rename(tmp.Name(), path)
}
