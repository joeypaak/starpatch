package store

import (
	"fmt"
	"path/filepath"
	"slices"
)

// Settings are the user's choices.
type Settings struct {
	SchemaVersion           int     `json:"schema_version"`
	GameDirOverride         *string `json:"game_dir_override"` // nil: look for the game ourselves.
	IncludeSMAPIBuiltins    bool    `json:"include_smapi_builtins"`
	Theme                   string  `json:"theme"`
	ColorScheme             string  `json:"color_scheme"`
	Design                  string  `json:"design"`     // "soft" is Soft 3D.
	Animations              string  `json:"animations"` // "vivid" or "reduced"
	Language                string  `json:"language"`
	ShowInMenuBar           bool    `json:"show_in_menu_bar"`
	DismissedFirstRunImport bool    `json:"dismissed_first_run_import"`
}

// SettingsPatch is a change to some of the settings. Fields that are nil stay
// as they are. The game folder has its own methods in internal/app.
type SettingsPatch struct {
	IncludeSMAPIBuiltins *bool   `json:"include_smapi_builtins,omitempty"`
	Theme                *string `json:"theme,omitempty"`
	ColorScheme          *string `json:"color_scheme,omitempty"`
	Design               *string `json:"design,omitempty"`
	Animations           *string `json:"animations,omitempty"`
	Language             *string `json:"language,omitempty"`
	ShowInMenuBar        *bool   `json:"show_in_menu_bar,omitempty"`
}

// Apply returns the settings with the change made.
func (p SettingsPatch) Apply(s Settings) Settings {
	set(&s.IncludeSMAPIBuiltins, p.IncludeSMAPIBuiltins)
	set(&s.Theme, p.Theme)
	set(&s.ColorScheme, p.ColorScheme)
	set(&s.Design, p.Design)
	set(&s.Animations, p.Animations)
	set(&s.Language, p.Language)
	set(&s.ShowInMenuBar, p.ShowInMenuBar)
	return s
}

// set copies value into field, unless value is nil.
//
// Go note: [T any] makes this one function for bools, strings and all other
// types, like <T> in TypeScript.
func set[T any](field, value *T) {
	if value != nil {
		*field = *value
	}
}

func (s Settings) validate() error {
	choices := []struct {
		name, value string
		allowed     []string
	}{
		{"theme", s.Theme, []string{"system", "light", "dark"}},
		{"color_scheme", s.ColorScheme, []string{"default", "rosepine", "everforest", "gruvbox", "nord"}},
		{"design", s.Design, []string{"soft", "flat"}},
		{"animations", s.Animations, []string{"vivid", "reduced"}},
		{"language", s.Language, []string{"en", "ko"}},
	}
	for _, c := range choices {
		if !slices.Contains(c.allowed, c.value) {
			return fmt.Errorf("Invalid setting: %s", c.name)
		}
	}
	if s.GameDirOverride != nil && !filepath.IsAbs(*s.GameDirOverride) {
		return fmt.Errorf("Invalid setting: game_dir_override")
	}
	return nil
}

// Settings returns the saved settings, or the default ones.
func (s Store) Settings() (Settings, error) {
	settings := Settings{
		SchemaVersion:        schemaVersion,
		IncludeSMAPIBuiltins: true,
		Theme:                "system",
		ColorScheme:          "default",
		Design:               "soft",
		Animations:           "vivid",
		Language:             "en",
	}
	if _, err := read(s.settingsFile(), &settings); err != nil {
		return Settings{}, err
	}
	return settings, settings.validate()
}

// SaveSettings checks the settings and writes them.
func (s Store) SaveSettings(settings Settings) error {
	if err := settings.validate(); err != nil {
		return err
	}
	return save(s.settingsFile(), settings)
}
