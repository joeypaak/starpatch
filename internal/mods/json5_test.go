package mods

import (
	"reflect"
	"strings"
	"testing"
)

func TestParseJSON5(t *testing.T) {
	for text, want := range map[string]any{
		`{"a": [1, true, null, "x"]}`:                      map[string]any{"a": []any{1.0, true, nil, "x"}},
		"{a_1: 'it\"s', $b: \"it's\", 한: 1,}":              map[string]any{"a_1": `it"s`, "$b": "it's", "한": 1.0},
		"\ufeff// one\r\n/* two\n */ [\u00a0]\u2028// end": []any{},
		`[+1, -2.5, .5, 5., 1e3, 2E-1, 0x1F, -0xa]`:        []any{1.0, -2.5, 0.5, 5.0, 1000.0, 0.2, 31.0, -10.0},
		"'tab\there'":               "tab\there",
		`'\x41\u0042\t\n\\\'\/'`:    "AB\t\n\\'/",
		`'\ud83c\udf31 \ud83c'`:     "🌱 \ufffd",
		"'one \\\ntwo \\\r\nthree'": "one two three",
	} {
		if got, err := parseJSON5(text); err != nil || !reflect.DeepEqual(got, want) {
			t.Errorf("%q: got %#v, %v", text, got, err)
		}
	}
	for _, text := range []string{
		"", " ", "{", "[1", "{a}", "{a:}", "{a:1 b:2}", "[1 2]", "[,]", "[1,,]", "{} {}", "'open", "'two\nlines'",
		`"\x4"`, `"\u12G4"`, `"\1"`, "/* open", "{} /* open", "undefined", "1.2.3", "0x", "-", "{1:2}", "# no",
		strings.Repeat("[", 5000) + strings.Repeat("]", 5000),
	} {
		if got, err := parseJSON5(text); err == nil {
			t.Errorf("%.40q: got %#v", text, got)
		}
	}
}

// Go note: `go test -fuzz=JSON5 ./internal/mods` invents texts for as long as you
// like. Whatever is in a file, reading it may fail but never crash.
func FuzzParseJSON5(f *testing.F) {
	f.Add(`{a:'\u0041',"b":[1,-0x2,.5e+1,],/* c */}`)
	f.Fuzz(func(t *testing.T, text string) { parseJSON5(text) })
}
