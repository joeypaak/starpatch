package mods

import (
	"cmp"
	"io/fs"
	"os"
	"path/filepath"
	"slices"
	"strings"
)

// Pack is one folder with mods. Its ID is the name of the folder.
type Pack struct {
	ID          string   `json:"id"`
	FolderName  string   `json:"folder_name"`
	Name        string   `json:"name"`
	Version     string   `json:"version"`
	Author      string   `json:"author"`
	Description string   `json:"description"`
	UniqueIDs   []string `json:"unique_ids"`
	SubMods     []SubMod `json:"sub_mods"`
}

// hidden is for files that aren't part of a mod: ".DS_Store", and the folder
// that macOS adds to ZIP files.
func hidden(name string) bool {
	return strings.HasPrefix(name, ".") || name == "__MACOSX"
}

// Scan returns the packs in a folder, sorted by name. Folders without a manifest
// are left out, and a folder that doesn't exist has no packs.
func Scan(dir string) []Pack {
	packs := []Pack{}
	entries, _ := os.ReadDir(dir)
	for _, entry := range entries {
		if hidden(entry.Name()) || !entry.IsDir() {
			continue
		}
		if pack, ok := Inspect(filepath.Join(dir, entry.Name())); ok {
			packs = append(packs, pack)
		}
	}
	slices.SortStableFunc(packs, func(a, b Pack) int {
		return cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name))
	})
	return packs
}

// Inspect reads the pack in a folder. It returns false if there is no manifest.
func Inspect(root string) (Pack, bool) {
	var subMods []SubMod
	filepath.WalkDir(root, func(path string, entry fs.DirEntry, err error) error {
		switch {
		case err != nil:
			return fs.SkipDir // Leave out a folder that we can't open.
		case path != root && hidden(entry.Name()):
			if entry.IsDir() {
				return fs.SkipDir
			}
		case entry.Type().IsRegular() && strings.EqualFold(entry.Name(), "manifest.json"):
			if mod, ok := readManifest(path, root); ok {
				subMods = append(subMods, mod)
			}
		}
		return nil
	})
	if len(subMods) == 0 {
		return Pack{}, false
	}

	// The mod closest to the top of the pack speaks for all of it.
	depth := func(m SubMod) int {
		if m.RelativePath == "." {
			return 0
		}
		return len(m.RelativePath)
	}
	primary := slices.MinFunc(subMods, func(a, b SubMod) int {
		return cmp.Or(
			cmp.Compare(depth(a), depth(b)),
			cmp.Compare(strings.ToLower(a.Name), strings.ToLower(b.Name)),
		)
	})
	id := filepath.Base(root)
	pack := Pack{
		ID:          id,
		FolderName:  id,
		Name:        id,
		Version:     primary.Version,
		Author:      primary.Author,
		Description: primary.Description,
		UniqueIDs:   []string{},
		SubMods:     subMods,
	}
	if len(subMods) == 1 {
		pack.Name = primary.Name
	}
	for _, m := range subMods {
		if !slices.Contains(pack.UniqueIDs, m.UniqueID) {
			pack.UniqueIDs = append(pack.UniqueIDs, m.UniqueID)
		}
	}
	return pack, true
}

// MissingDependency is a mod that an enabled pack needs and that isn't enabled.
// If it is in the library, the last two fields say where.
type MissingDependency struct {
	ModID            string  `json:"mod_id"`
	ModName          string  `json:"mod_name"`
	RequiredUniqueID string  `json:"required_unique_id"`
	AvailableModID   *string `json:"available_mod_id"`
	AvailableModName *string `json:"available_mod_name"`
}

// Missing finds what the enabled packs need and don't have. With builtins, the
// two mods that come with SMAPI count as enabled.
func Missing(packs []Pack, enabled []string, builtins bool) []MissingDependency {
	provided := map[string]bool{} // Unique ids in lower case.
	if builtins {
		provided["smapi.consolecommands"] = true
		provided["smapi.savebackup"] = true
	}
	available := map[string]*Pack{}
	for i := range packs {
		for _, uid := range packs[i].UniqueIDs {
			key := strings.ToLower(uid)
			if available[key] == nil {
				available[key] = &packs[i]
			}
			if slices.Contains(enabled, packs[i].ID) {
				provided[key] = true
			}
		}
	}

	missing := []MissingDependency{}
	for _, id := range enabled {
		i := slices.IndexFunc(packs, func(p Pack) bool { return p.ID == id })
		if i < 0 {
			continue
		}
		seen := map[string]bool{} // Mention each dependency once for a pack.
		for _, m := range packs[i].SubMods {
			for _, d := range m.Dependencies {
				key := strings.ToLower(d.UniqueID)
				if !d.IsRequired || provided[key] || seen[key] {
					continue
				}
				seen[key] = true
				entry := MissingDependency{ModID: id, ModName: packs[i].Name, RequiredUniqueID: d.UniqueID}
				if pack := available[key]; pack != nil {
					entry.AvailableModID, entry.AvailableModName = &pack.ID, &pack.Name
				}
				missing = append(missing, entry)
			}
		}
	}
	return missing
}
