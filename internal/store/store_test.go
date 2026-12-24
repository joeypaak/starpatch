package store

import (
	"encoding/json"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"
)

func writeFile(t *testing.T, dir, name, content string) {
	t.Helper()
	if err := os.WriteFile(filepath.Join(dir, name), []byte(content), 0o644); err != nil {
		t.Fatal(err)
	}
}

// edit does what internal/app does for every change: read, change, save.
func edit(t *testing.T, s Store, change func(*Registry) error) error {
	t.Helper()
	r := load(t, s)
	if err := change(r); err != nil {
		return err
	}
	return s.SaveRegistry(r)
}

func load(t *testing.T, s Store) *Registry {
	t.Helper()
	r, err := s.Registry()
	if err != nil {
		t.Fatal(err)
	}
	return r
}

func must(t *testing.T, err error) {
	t.Helper()
	if err != nil {
		t.Fatal(err)
	}
}

func ids(r *Registry) []string {
	var ids []string
	for _, p := range r.Profiles {
		ids = append(ids, p.ID)
	}
	return ids
}

func TestFirstRunDoesNotWrite(t *testing.T) {
	dir := filepath.Join(t.TempDir(), "Starpatch")
	s := New(dir)
	if r := load(t, s); !slices.Equal(ids(r), []string{"vanilla", "modded"}) || r.ActiveProfileID != "modded" {
		t.Errorf("got %+v", r)
	}
	settings, err := s.Settings()
	must(t, err)
	if settings.Theme != "system" || settings.ColorScheme != "default" || settings.Design != "soft" || settings.Animations != "vivid" || !settings.IncludeSMAPIBuiltins {
		t.Errorf("got %+v", settings)
	}
	if _, err := os.Stat(dir); !os.IsNotExist(err) {
		t.Error("reading made the data folder")
	}
}

func TestProfileLifecycle(t *testing.T) {
	s := New(t.TempDir())
	must(t, edit(t, s, func(r *Registry) error { return r.Create(" Farm! ", "🌱") }))
	must(t, edit(t, s, func(r *Registry) error { return r.SetMod("farm", "Weather", true) }))
	must(t, edit(t, s, func(r *Registry) error { return r.Duplicate("farm") }))
	must(t, edit(t, s, func(r *Registry) error { return r.Rename("farm-copy", "New") }))
	must(t, edit(t, s, func(r *Registry) error { return r.SetEmoji("vanilla", "⭐") }))

	r := load(t, s)
	created, err := r.Get("farm")
	must(t, err)
	copied, err := r.Get("farm-copy")
	must(t, err)
	vanilla, err := r.Get("vanilla")
	must(t, err)
	if created.Name != "Farm!" || r.ActiveProfileID != "farm-copy" || copied.Name != "New" {
		t.Errorf("got %+v", r)
	}
	if !slices.Equal(copied.EnabledModIDs, []string{"Weather"}) || *copied.Emoji != "🌱" || *vanilla.Emoji != "⭐" {
		t.Errorf("got %+v and %+v", copied, vanilla)
	}

	for name, change := range map[string]func(*Registry) error{
		"rename": func(r *Registry) error { return r.Rename("vanilla", "Other") },
		"delete": func(r *Registry) error { return r.Delete("vanilla") },
		"mod":    func(r *Registry) error { return r.SetMod("vanilla", "Weather", true) },
	} {
		if edit(t, s, change) == nil {
			t.Errorf("Vanilla allowed: %s", name)
		}
	}

	must(t, edit(t, s, func(r *Registry) error { return r.Delete("farm-copy") }))
	if got := load(t, s).ActiveProfileID; got != "modded" {
		t.Errorf("active is %s", got)
	}
	must(t, edit(t, s, func(r *Registry) error { return r.Delete("farm") }))
	must(t, edit(t, s, func(r *Registry) error { return r.Delete("modded") }))
	if got := load(t, s).ActiveProfileID; got != "vanilla" {
		t.Errorf("active is %s", got)
	}
}

func TestProfileIDs(t *testing.T) {
	r := load(t, New(t.TempDir()))
	for _, name := range []string{"My  Farm!", "my farm", "농장", "Vanilla"} {
		must(t, r.Create(name, ""))
	}
	want := []string{"vanilla", "modded", "my-farm", "my-farm-2", "profile", "vanilla-custom"}
	if !slices.Equal(ids(r), want) {
		t.Errorf("got %v", ids(r))
	}
	if r.Create("  ", "") == nil || r.Rename("modded", " ") == nil {
		t.Error("a profile can have no name")
	}
}

func TestReadsFilesOfOlderVersions(t *testing.T) {
	dir := t.TempDir()
	s := New(dir)
	// Without version, order or emoji.
	writeFile(t, dir, "profiles.json", `{"profiles":[{"id":"farm","name":"Farm"}],"active_profile_id":"farm"}`)
	if r := load(t, s); !slices.Equal(ids(r), []string{"vanilla", "farm"}) || r.Profiles[1].EnabledModIDs == nil {
		t.Errorf("got %+v", r)
	}
	// Written by the Tauri version; the active profile no longer exists.
	writeFile(t, dir, "profiles.json", `{"schema_version":1,"active_profile_id":"old","profiles":[{"id":"farm","name":"농장","emoji":null,"is_builtin":false,"enabled_mod_ids":["Farm"]}],"profile_order":["farm","vanilla"],"vanilla_emoji":"🌱"}`)
	r := load(t, s)
	if !slices.Equal(ids(r), []string{"farm", "vanilla"}) || r.ActiveProfileID != "farm" || *r.Profiles[1].Emoji != "🌱" {
		t.Errorf("got %+v", r)
	}
}

func TestReorderNeedsEveryProfileOnce(t *testing.T) {
	dir := t.TempDir()
	s := New(dir)
	must(t, edit(t, s, func(r *Registry) error { return r.Reorder([]string{"modded", "vanilla"}) }))
	if got := ids(load(t, s)); !slices.Equal(got, []string{"modded", "vanilla"}) {
		t.Errorf("got %v", got)
	}
	before, err := os.ReadFile(filepath.Join(dir, "profiles.json"))
	must(t, err)
	var saved map[string]any
	must(t, json.Unmarshal(before, &saved))
	if profiles := saved["profiles"].([]any); len(profiles) != 1 {
		t.Errorf("Vanilla was saved as a profile: %v", profiles)
	}
	for _, order := range [][]string{{"modded"}, {"modded", "modded"}, {"modded", "unknown"}} {
		if edit(t, s, func(r *Registry) error { return r.Reorder(order) }) == nil {
			t.Errorf("allowed %v", order)
		}
	}
	if after, _ := os.ReadFile(filepath.Join(dir, "profiles.json")); string(after) != string(before) {
		t.Error("a refused order changed the file")
	}
}

func TestSettingsAreCheckedBeforeSaving(t *testing.T) {
	s := New(t.TempDir())
	settings, err := s.Settings()
	must(t, err)
	korean, dark, nord, flat, reduced, yes := "ko", "dark", "nord", "flat", "reduced", true
	settings = SettingsPatch{Language: &korean, Theme: &dark, ColorScheme: &nord, Design: &flat, Animations: &reduced, ShowInMenuBar: &yes}.Apply(settings)
	must(t, s.SaveSettings(settings))

	wrong, relative := settings, settings
	wrong.Theme = "unknown"
	path := "Games/Stardew Valley"
	relative.GameDirOverride = &path
	for _, bad := range []Settings{wrong, relative} {
		if err := s.SaveSettings(bad); err == nil || !strings.HasPrefix(err.Error(), "Invalid setting") {
			t.Errorf("got %v", err)
		}
	}
	if got, err := s.Settings(); err != nil || got != settings {
		t.Errorf("got %+v, %v", got, err)
	}
}

func TestRefusesFilesItDoesNotUnderstand(t *testing.T) {
	for _, content := range []string{`{"schema_version":2}`, `[]`, `{"theme":`, `{"theme":"unknown"}`, `{"theme":5}`, `{"design":"round"}`, `{"animations":"none"}`} {
		dir := t.TempDir()
		writeFile(t, dir, "settings.json", content)
		if _, err := New(dir).Settings(); err == nil {
			t.Errorf("accepted %s", content)
		}
	}
	for _, content := range []string{`{"schema_version":2}`, `{"profiles":[{"id":"x"}]}`} {
		dir := t.TempDir()
		writeFile(t, dir, "profiles.json", content)
		if _, err := New(dir).Registry(); err == nil {
			t.Errorf("accepted %s", content)
		}
	}
}
