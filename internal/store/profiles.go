package store

import (
	"errors"
	"fmt"
	"slices"
	"strings"
)

// VanillaID is the profile that starts the game without mods. It always exists
// and can't be renamed, deleted or given mods.
const VanillaID = "vanilla"

// Profile is a named choice of mods.
type Profile struct {
	ID            string   `json:"id"`
	Name          string   `json:"name"`
	Emoji         *string  `json:"emoji"`
	IsBuiltin     bool     `json:"is_builtin"`
	EnabledModIDs []string `json:"enabled_mod_ids"`
}

// Registry is the list of profiles in the user's order, with Vanilla in it.
type Registry struct {
	ActiveProfileID string
	Profiles        []Profile
}

// profilesJSON is how a Registry looks in profiles.json. Vanilla is not stored
// as a profile, only its emoji and its place in the order.
type profilesJSON struct {
	SchemaVersion   int       `json:"schema_version"`
	ActiveProfileID string    `json:"active_profile_id"`
	Profiles        []Profile `json:"profiles"`
	ProfileOrder    []string  `json:"profile_order"`
	VanillaEmoji    *string   `json:"vanilla_emoji"`
}

// Registry reads the profiles. The first time there is one, "Modded".
func (s Store) Registry() (*Registry, error) {
	var file profilesJSON
	found, err := read(s.profilesFile(), &file)
	if err != nil {
		return nil, err
	}
	if !found {
		file.Profiles = []Profile{{ID: "modded", Name: "Modded"}}
	}

	r := &Registry{
		ActiveProfileID: file.ActiveProfileID,
		Profiles: []Profile{{
			ID: VanillaID, Name: "Vanilla", IsBuiltin: true,
			Emoji: cleanEmoji(file.VanillaEmoji), EnabledModIDs: []string{},
		}},
	}
	for _, p := range file.Profiles {
		if p.ID == VanillaID {
			continue
		}
		if p.ID == "" || p.Name == "" {
			return nil, fmt.Errorf("%s: a profile has no id or name", s.profilesFile())
		}
		p.IsBuiltin = false
		p.Emoji = cleanEmoji(p.Emoji)
		if p.EnabledModIDs == nil {
			p.EnabledModIDs = []string{} // nil would become null in JSON.
		}
		r.Profiles = append(r.Profiles, p)
	}
	if r.index(r.ActiveProfileID) < 0 {
		r.activateFallback()
	}
	r.sortBy(file.ProfileOrder)
	return r, nil
}

// SaveRegistry writes the profiles.
func (s Store) SaveRegistry(r *Registry) error {
	file := profilesJSON{
		SchemaVersion:   schemaVersion,
		ActiveProfileID: r.ActiveProfileID,
		Profiles:        []Profile{},
	}
	for _, p := range r.Profiles {
		file.ProfileOrder = append(file.ProfileOrder, p.ID)
		if p.IsBuiltin {
			file.VanillaEmoji = p.Emoji
		} else {
			file.Profiles = append(file.Profiles, p)
		}
	}
	return save(s.profilesFile(), file)
}

// index returns the position of a profile, or -1.
func (r *Registry) index(id string) int {
	return slices.IndexFunc(r.Profiles, func(p Profile) bool { return p.ID == id })
}

// Get returns a profile. It is a pointer into the Registry, so changes to it are
// saved with the Registry.
func (r *Registry) Get(id string) (*Profile, error) {
	i := r.index(id)
	if i < 0 {
		return nil, fmt.Errorf("Profile not found: %s", id)
	}
	return &r.Profiles[i], nil
}

// editable is Get for changes that Vanilla doesn't allow.
func (r *Registry) editable(id string) (*Profile, error) {
	p, err := r.Get(id)
	if err == nil && p.IsBuiltin {
		return nil, errors.New("Vanilla is read-only")
	}
	return p, err
}

// Active returns the chosen profile.
func (r *Registry) Active() *Profile { return &r.Profiles[r.index(r.ActiveProfileID)] }

// activateFallback chooses the first profile with mods, or else Vanilla.
func (r *Registry) activateFallback() {
	r.ActiveProfileID = VanillaID
	for _, p := range r.Profiles {
		if !p.IsBuiltin {
			r.ActiveProfileID = p.ID
			return
		}
	}
}

// sortBy puts the profiles in the order of ids. Those not in ids come last and
// keep their order.
func (r *Registry) sortBy(ids []string) {
	place := func(p Profile) int {
		if i := slices.Index(ids, p.ID); i >= 0 {
			return i
		}
		return len(ids)
	}
	slices.SortStableFunc(r.Profiles, func(a, b Profile) int { return place(a) - place(b) })
}

// Select makes a profile the active one.
func (r *Registry) Select(id string) error {
	p, err := r.Get(id)
	if err != nil {
		return err
	}
	r.ActiveProfileID = p.ID
	return nil
}

// Create adds a profile without mods and selects it.
func (r *Registry) Create(name, emoji string) error {
	return r.add(name, cleanEmoji(&emoji), []string{})
}

// Duplicate copies a profile, with its mods, and selects the copy.
func (r *Registry) Duplicate(id string) error {
	p, err := r.Get(id)
	if err != nil {
		return err
	}
	return r.add(p.Name+" Copy", p.Emoji, slices.Clone(p.EnabledModIDs))
}

func (r *Registry) add(name string, emoji *string, mods []string) error {
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("Profile name cannot be empty")
	}
	if mods == nil {
		mods = []string{}
	}
	id := r.newID(name)
	r.Profiles = append(r.Profiles, Profile{ID: id, Name: name, Emoji: emoji, EnabledModIDs: mods})
	r.ActiveProfileID = id
	return nil
}

// newID makes an id from a name: "My Farm!" becomes "my-farm", or "my-farm-2"
// if that one is taken.
func (r *Registry) newID(name string) string {
	words := strings.FieldsFunc(strings.ToLower(name), func(c rune) bool {
		return !(c >= 'a' && c <= 'z' || c >= '0' && c <= '9')
	})
	base := strings.Join(words, "-")
	switch base {
	case "": // For example a Korean name.
		base = "profile"
	case VanillaID:
		base = "vanilla-custom"
	}
	id := base
	for i := 2; r.index(id) >= 0; i++ {
		id = fmt.Sprintf("%s-%d", base, i)
	}
	return id
}

// Rename gives a profile another name. Its id stays the same.
func (r *Registry) Rename(id, name string) error {
	p, err := r.editable(id)
	if err != nil {
		return err
	}
	name = strings.TrimSpace(name)
	if name == "" {
		return errors.New("Profile name cannot be empty")
	}
	p.Name = name
	return nil
}

// SetEmoji changes a profile's emoji, also Vanilla's. "" removes it.
func (r *Registry) SetEmoji(id, emoji string) error {
	p, err := r.Get(id)
	if err != nil {
		return err
	}
	p.Emoji = cleanEmoji(&emoji)
	return nil
}

// Delete removes a profile. If it was the active one, another takes its place.
func (r *Registry) Delete(id string) error {
	if _, err := r.editable(id); err != nil {
		return err
	}
	r.Profiles = slices.Delete(r.Profiles, r.index(id), r.index(id)+1)
	if r.ActiveProfileID == id {
		r.activateFallback()
	}
	return nil
}

// Reorder needs every profile exactly once.
func (r *Registry) Reorder(ids []string) error {
	valid := len(ids) == len(r.Profiles)
	for _, p := range r.Profiles {
		valid = valid && slices.Contains(ids, p.ID)
	}
	if !valid {
		return errors.New("Profile order must include every profile exactly once")
	}
	r.sortBy(ids)
	return nil
}

// SetMod turns a mod on or off in one profile.
func (r *Registry) SetMod(id, mod string, enabled bool) error {
	p, err := r.editable(id)
	if err != nil {
		return err
	}
	if strings.TrimSpace(mod) == "" {
		return errors.New("Expected a mod")
	}
	if !enabled {
		p.disable(mod)
	} else if !slices.Contains(p.EnabledModIDs, mod) {
		p.EnabledModIDs = append(p.EnabledModIDs, mod)
	}
	return nil
}

// ForgetMod turns a mod off everywhere, because it is no longer in the library.
func (r *Registry) ForgetMod(mod string) {
	for i := range r.Profiles {
		r.Profiles[i].disable(mod)
	}
}

func (p *Profile) disable(mod string) {
	p.EnabledModIDs = slices.DeleteFunc(p.EnabledModIDs, func(id string) bool { return id == mod })
}

// cleanEmoji returns nil when there is no emoji. One emoji can be many
// characters (a family is 7), but not more than 16.
func cleanEmoji(emoji *string) *string {
	if emoji == nil {
		return nil
	}
	// Go note: a string is made of bytes; []rune splits it into characters.
	runes := []rune(strings.TrimSpace(*emoji))
	if len(runes) == 0 {
		return nil
	}
	clean := string(runes[:min(len(runes), 16)])
	return &clean
}
