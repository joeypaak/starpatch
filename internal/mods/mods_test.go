package mods

import (
	"archive/zip"
	"errors"
	"os"
	"path/filepath"
	"slices"
	"strings"
	"testing"

	"github.com/joeypaak/starpatch/internal/platform"
)

func addMod(t *testing.T, dir, manifest string) string {
	t.Helper()
	if err := os.MkdirAll(dir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(dir, "manifest.json"), []byte(manifest), 0o644); err != nil {
		t.Fatal(err)
	}
	return dir
}

func inspect(t *testing.T, manifest string) SubMod {
	t.Helper()
	pack, ok := Inspect(addMod(t, filepath.Join(t.TempDir(), "Folder"), manifest))
	if !ok {
		t.Fatalf("not a mod: %s", manifest)
	}
	return pack.SubMods[0]
}

func TestManifestsAreReadLikeSMAPIDoes(t *testing.T) {
	mod := inspect(t, "\ufeff{ // a comment\n /* and another */ 'name': 'Farm', UNIQUEID: \"Test.Farm\", \"Version\": \"1.2\",\n"+
		"ContentPackFor: {UniqueID: 'Test.Loader', MinimumVersion: '2.0'},\n"+
		"Dependencies: [{UniqueID: 'Extra', IsRequired: false}, {UniqueID: 'Needed'}, {}, 5],}")
	if mod.Name != "Farm" || mod.UniqueID != "Test.Farm" || mod.Version != "1.2" || mod.RelativePath != "." {
		t.Errorf("got %+v", mod)
	}
	var got []string
	for _, d := range mod.Dependencies {
		if d.IsRequired {
			got = append(got, d.UniqueID)
		}
	}
	if len(mod.Dependencies) != 3 || !slices.Equal(got, []string{"Needed", "Test.Loader"}) || *mod.Dependencies[2].MinimumVersion != "2.0" {
		t.Errorf("got %+v", mod.Dependencies)
	}

	if mod := inspect(t, "{}"); mod.Name != "Folder" || mod.UniqueID != "Folder" {
		t.Errorf("without a name: %+v", mod)
	}
	if mod := inspect(t, "{Name:'My  Mod',ContentPackFor:{UniqueID:'a'},Dependencies:[{UniqueID:'A'}]}"); mod.UniqueID != "My.Mod" || len(mod.Dependencies) != 1 {
		t.Errorf("without an id: %+v", mod)
	}
	for manifest, want := range map[string]string{
		"{Version:{MajorVersion:1,MinorVersion:2,PatchVersion:3}}":                      "1.2.3",
		"{Version:{MajorVersion:1,MinorVersion:2,PatchVersion:3,Build:'beta'}}":         "1.2.3-beta",
		"{Version:{MajorVersion:1,Build:4}}":                                            "1.0.0-4",
		"{Version:{majorversion:1,minorversion:0,patchversion:0,build:0}, x: undefine}": "",
	} {
		pack, ok := Inspect(addMod(t, filepath.Join(t.TempDir(), "Folder"), manifest))
		if ok != (want != "") || pack.Version != want {
			t.Errorf("%s: got %q, %v", manifest, pack.Version, ok)
		}
	}
	for _, broken := range []string{"", "null", "[]", "'text'", "{", "{Name:}", "\xff"} {
		if _, ok := Inspect(addMod(t, filepath.Join(t.TempDir(), "Folder"), broken)); ok {
			t.Errorf("accepted %q", broken)
		}
	}
}

func TestPacksWithSeveralMods(t *testing.T) {
	dir := t.TempDir()
	addMod(t, filepath.Join(dir, "Pack/Long name"), "{Name:'A',UniqueID:'a',Version:'1'}")
	addMod(t, filepath.Join(dir, "Pack/B"), "{Name:'B',UniqueID:'b',Version:'2'}")
	addMod(t, filepath.Join(dir, "Pack/.hidden"), "{Name:'C'}")
	addMod(t, filepath.Join(dir, "Pack/__MACOSX"), "{Name:'D'}")
	addMod(t, filepath.Join(dir, "Alone"), "{Name:'zebra'}")
	addMod(t, filepath.Join(dir, ".trash"), "{Name:'E'}")
	if err := platform.Link(filepath.Join(dir, "Alone"), filepath.Join(dir, "Link")); err != nil {
		t.Fatal(err)
	}
	packs := Scan(dir)
	if len(packs) != 2 || packs[0].Name != "Pack" || packs[1].Name != "zebra" || packs[1].ID != "Alone" {
		t.Fatalf("got %+v", packs)
	}
	if packs[0].Version != "2" || !slices.Equal(packs[0].UniqueIDs, []string{"b", "a"}) {
		t.Errorf("got %+v", packs[0])
	}
	if Scan(filepath.Join(dir, "nothing here")) == nil {
		t.Error("a missing folder gives nil, which is null in JSON")
	}
}

func TestMissing(t *testing.T) {
	dir := t.TempDir()
	addMod(t, filepath.Join(dir, "Pack/A"), "{Name:'A',Dependencies:[{UniqueID:'SMAPI.SaveBackup'},{UniqueID:'Loader'},{UniqueID:'b'}]}")
	addMod(t, filepath.Join(dir, "Pack/B"), "{Name:'B',ContentPackFor:{UniqueID:'loader'},Dependencies:[{UniqueID:'Unknown'}]}")
	addMod(t, filepath.Join(dir, "Loader"), "{Name:'Loader'}")
	packs := Scan(dir)

	missing := Missing(packs, []string{"Pack", "gone"}, true)
	if len(missing) != 2 || missing[0].RequiredUniqueID != "Loader" || *missing[0].AvailableModID != "Loader" ||
		missing[1].RequiredUniqueID != "Unknown" || missing[1].AvailableModID != nil {
		t.Errorf("got %+v", missing)
	}
	if missing := Missing(packs, []string{"Pack", "Loader"}, false); len(missing) != 2 || missing[0].RequiredUniqueID != "SMAPI.SaveBackup" {
		t.Errorf("without the built-in mods: %+v", missing)
	}
	if missing := Missing(packs, nil, true); missing == nil || len(missing) != 0 {
		t.Errorf("nothing enabled: %+v", missing)
	}
}

func importMods(t *testing.T, library string, replace bool, sources ...string) Report {
	t.Helper()
	report, err := Import(library, sources, replace)
	if err != nil {
		t.Fatal(err)
	}
	// Whatever happened, no work folder may be left.
	entries, _ := os.ReadDir(library)
	for _, e := range entries {
		if strings.HasPrefix(e.Name(), ".") {
			t.Errorf("left behind: %s", e.Name())
		}
	}
	return report
}

func TestImportReplaceAndRemove(t *testing.T) {
	dir := t.TempDir()
	library := filepath.Join(dir, "library")
	folder := addMod(t, filepath.Join(dir, "original/Weather"), "{Name:'Weather',UniqueID:'test.Weather',Version:'1'}")
	archive := filepath.Join(dir, "weather-1.0.ZIP")
	file, err := os.Create(archive)
	if err != nil {
		t.Fatal(err)
	}
	writer := zip.NewWriter(file)
	if err := errors.Join(writer.AddFS(os.DirFS(filepath.Join(dir, "original"))), writer.Close(), file.Close()); err != nil {
		t.Fatal(err)
	}

	report := importMods(t, library, false, archive)
	if len(report.Imported) != 1 || report.Imported[0].ID != "Weather" {
		t.Fatalf("got %+v", report)
	}

	update := addMod(t, filepath.Join(dir, "Weather2"), "{Name:'Rain',UniqueID:'Test.weather',Version:'2'}")
	report = importMods(t, library, false, update)
	if len(report.Conflicts) != 1 || report.Conflicts[0].ExistingModID != "Weather" || Scan(library)[0].Version != "1" {
		t.Fatalf("got %+v", report)
	}
	report = importMods(t, library, true, report.Conflicts[0].SourcePath)
	if len(report.Replaced) != 1 || report.Replaced[0].Version != "2" || report.Replaced[0].ID != "Weather" {
		t.Fatalf("got %+v", report)
	}

	// The same folder name with another mod in it.
	other := addMod(t, filepath.Join(dir, "other/Weather"), "{Name:'Other'}")
	if report := importMods(t, library, false, other); len(report.Imported) != 1 || report.Imported[0].ID != "Weather (2)" {
		t.Errorf("got %+v", report)
	}

	forget := func() error { return nil }
	if Remove(library, "../Weather", forget) == nil {
		t.Error("removed something outside of the library")
	}
	if err := Remove(library, "Weather", func() error { return errors.New("disk full") }); err == nil || len(Scan(library)) != 2 {
		t.Errorf("a failed removal must keep the mod: %v", err)
	}
	if err := Remove(library, "Weather", forget); err != nil || len(Scan(library)) != 1 {
		t.Errorf("got %v, %+v", err, Scan(library))
	}
	for _, original := range []string{folder, update, other, archive} {
		if _, err := os.Stat(original); err != nil {
			t.Errorf("the original is gone: %v", err)
		}
	}
}

func TestImportRefuses(t *testing.T) {
	dir := t.TempDir()
	library := filepath.Join(dir, "data/library")
	linked := addMod(t, filepath.Join(dir, "linked"), "{Name:'Linked'}")
	if err := platform.Link(dir, filepath.Join(linked, "unsafe")); err != nil {
		t.Fatal(err)
	}
	empty := filepath.Join(dir, "empty")
	text := filepath.Join(dir, "notes.txt")
	if err := errors.Join(os.Mkdir(empty, 0o755), os.WriteFile(text, nil, 0o644)); err != nil {
		t.Fatal(err)
	}
	report := importMods(t, library, false, linked, dir, empty, text, filepath.Join(dir, "missing"))
	for i, want := range []string{"Unsupported link", "parent of the library", "No valid SMAPI", "Unsupported archive type", "missing"} {
		if i >= len(report.Errors) || !strings.Contains(report.Errors[i], want) {
			t.Fatalf("error %d should say %q: %v", i, want, report.Errors)
		}
	}
	if len(Scan(library)) != 0 {
		t.Error("something was imported")
	}

	// A pack in the library can't be replaced with itself.
	installed := addMod(t, filepath.Join(library, "Mod"), "{Name:'Mod'}")
	if report := importMods(t, library, true, installed); len(report.Errors) != 1 || len(Scan(library)) != 1 {
		t.Errorf("got %+v", report)
	}
	// One that overlaps with two packs is for the user to sort out.
	addMod(t, filepath.Join(library, "Mod B"), "{Name:'B'}")
	both := filepath.Join(dir, "both")
	addMod(t, filepath.Join(both, "1"), "{Name:'Mod'}")
	addMod(t, filepath.Join(both, "2"), "{Name:'B'}")
	if report := importMods(t, library, true, both); len(report.Errors) != 1 || len(Scan(library)) != 2 {
		t.Errorf("got %+v", report)
	}
}
