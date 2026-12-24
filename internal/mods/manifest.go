// Package mods reads the library of mods: what is in it, what each mod needs,
// and how new mods get in.
//
// A "pack" is one folder in the library, which the user turns on or off as a
// whole. It can hold several SMAPI mods, each with its own manifest.json.
package mods

import (
	"fmt"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"unicode/utf8"
)

// Dependency is another mod that a mod works with.
type Dependency struct {
	UniqueID       string  `json:"unique_id"`
	IsRequired     bool    `json:"is_required"`
	MinimumVersion *string `json:"minimum_version"`
}

// SubMod is what one manifest.json says.
type SubMod struct {
	Name         string       `json:"name"`
	UniqueID     string       `json:"unique_id"`
	Version      string       `json:"version"`
	Author       string       `json:"author"`
	Description  string       `json:"description"`
	RelativePath string       `json:"relative_path"` // Its folder inside the pack, or ".".
	Dependencies []Dependency `json:"dependencies"`
}

// object is a JSON object of which we don't know the fields beforehand.
type object map[string]any

// get finds a field. SMAPI doesn't care about upper and lower case, so "Name",
// "name" and "NAME" are all fine. If there are several, the exact one wins.
func (o object) get(key string) any {
	if v, ok := o[key]; ok {
		return v
	}
	var found []string
	for k := range o {
		if strings.EqualFold(k, key) {
			found = append(found, k)
		}
	}
	if len(found) == 0 {
		return nil
	}
	// Go note: a map has no fixed order, so without Min the answer could be
	// another one each time.
	return o[slices.Min(found)]
}

// text returns a field that is a string, or "".
//
// Go note: v.(string) asks "is v a string?". If not, s is "" and _ is false.
func (o object) text(key string) string {
	s, _ := o.get(key).(string)
	return strings.TrimSpace(s)
}

func (o object) object(key string) object {
	m, _ := o.get(key).(map[string]any)
	return m
}

// readManifest reads one manifest.json in the pack at root. It returns false if
// the file is not a manifest that we can read.
func readManifest(path, root string) (SubMod, bool) {
	data, err := os.ReadFile(path)
	if err != nil || !utf8.Valid(data) {
		return SubMod{}, false
	}
	// SMAPI allows comments, trailing commas and more, which JSON5 does too.
	value, err := parseJSON5(string(data))
	fields, isObject := value.(map[string]any)
	if err != nil || !isObject {
		return SubMod{}, false
	}
	m := object(fields)

	folder := filepath.Dir(path)
	relative, err := filepath.Rel(root, folder)
	if err != nil {
		return SubMod{}, false
	}
	mod := SubMod{
		Name:         m.text("Name"),
		UniqueID:     m.text("UniqueID"),
		Version:      version(m),
		Author:       m.text("Author"),
		Description:  m.text("Description"),
		RelativePath: filepath.ToSlash(relative),
		Dependencies: dependencies(m),
	}
	if mod.Name == "" {
		mod.Name = filepath.Base(folder)
	}
	if mod.UniqueID == "" {
		mod.UniqueID = strings.Join(strings.Fields(mod.Name), ".")
	}
	return mod, true
}

// dependencies lists what a mod needs. A content pack also needs the mod that
// it is content for.
func dependencies(m object) []Dependency {
	result := []Dependency{}
	list, _ := m.get("Dependencies").([]any)
	for _, item := range list {
		fields, _ := item.(map[string]any)
		d := object(fields)
		id := d.text("UniqueID")
		if id == "" {
			continue
		}
		required, isBool := d.get("IsRequired").(bool)
		result = append(result, Dependency{
			UniqueID:       id,
			IsRequired:     required || !isBool, // Required unless it says no.
			MinimumVersion: minimumVersion(d),
		})
	}

	loader := m.object("ContentPackFor")
	id := loader.text("UniqueID")
	listed := slices.ContainsFunc(result, func(d Dependency) bool { return strings.EqualFold(d.UniqueID, id) })
	if id != "" && !listed {
		result = append(result, Dependency{UniqueID: id, IsRequired: true, MinimumVersion: minimumVersion(loader)})
	}
	return result
}

func minimumVersion(d object) *string {
	if v, ok := d.get("MinimumVersion").(string); ok {
		return &v
	}
	return nil
}

// version returns "1.2.3". Very old manifests write it as an object:
// {"MajorVersion": 1, "MinorVersion": 2, "PatchVersion": 3, "Build": "beta"}.
func version(m object) string {
	v := m.object("Version")
	if v == nil {
		return m.text("Version")
	}
	number := func(key string) int {
		n, _ := v.get(key).(float64) // parseJSON5 makes every number a float.
		return int(max(0, n))
	}
	result := fmt.Sprintf("%d.%d.%d", number("MajorVersion"), number("MinorVersion"), number("PatchVersion"))
	switch build := v.get("Build").(type) {
	case string:
		if build != "" {
			result += "-" + build
		}
	case float64:
		if build != 0 {
			result += fmt.Sprintf("-%v", build)
		}
	}
	return result
}
