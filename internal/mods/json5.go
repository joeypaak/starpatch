package mods

import (
	"errors"
	"fmt"
	"math"
	"strconv"
	"strings"
	"unicode"
	"unicode/utf16"
	"unicode/utf8"
)

// parseJSON5 reads JSON as people write it by hand: with comments, trailing
// commas, 'single quotes' and names without quotes (https://spec.json5.org).
// Go's own encoding/json only reads strict JSON, and the JSON5 package that we
// tried refused manifests with a tab in a text.
//
// Objects become map[string]any, lists []any, and numbers float64.
func parseJSON5(text string) (any, error) {
	p := &parser{text: text}
	value, err := p.value(0)
	if err == nil {
		err = p.skipSpace()
	}
	if err == nil && p.at < len(p.text) {
		err = errors.New("text after the end")
	}
	if err != nil {
		line := 1 + strings.Count(p.text[:p.at], "\n")
		return nil, fmt.Errorf("line %d: %w", line, err)
	}
	return value, nil
}

// maxDepth stops a file with thousands of brackets from using all memory.
const maxDepth = 1000

var errEnd = errors.New("the file ends too early")

// parser reads text from left to right. at is how far it is, in bytes.
type parser struct {
	text string
	at   int
}

// peek returns the next character without moving on; size is 0 at the end.
func (p *parser) peek() (char rune, size int) { return utf8.DecodeRuneInString(p.text[p.at:]) }

// next returns the next character and moves past it.
func (p *parser) next() (rune, error) {
	char, size := p.peek()
	if size == 0 {
		return 0, errEnd
	}
	p.at += size
	return char, nil
}

// take moves past s if that is what comes next.
func (p *parser) take(s string) bool {
	if !strings.HasPrefix(p.text[p.at:], s) {
		return false
	}
	p.at += len(s)
	return true
}

// skipSpace moves past spaces and comments.
func (p *parser) skipSpace() error {
	for {
		char, _ := p.peek()
		switch {
		case p.take("//"):
			if end := strings.IndexAny(p.text[p.at:], "\n\r\u2028\u2029"); end >= 0 {
				p.at += end
			} else {
				p.at = len(p.text)
			}
		case p.take("/*"):
			end := strings.Index(p.text[p.at:], "*/")
			if end < 0 {
				return errors.New("a comment has no end")
			}
			p.at += end + len("*/")
		case unicode.IsSpace(char), char == '\ufeff':
			p.next()
		default:
			return nil
		}
	}
}

func (p *parser) value(depth int) (any, error) {
	if depth > maxDepth {
		return nil, errors.New("too many brackets inside each other")
	}
	if err := p.skipSpace(); err != nil {
		return nil, err
	}
	char, size := p.peek()
	switch {
	case size == 0:
		return nil, errEnd
	case char == '{':
		return p.object(depth)
	case char == '[':
		return p.list(depth)
	case char == '"' || char == '\'':
		return p.quoted()
	case strings.ContainsRune("+-.0123456789", char):
		return p.number()
	}
	switch word := p.word(); word {
	case "null":
		return nil, nil
	case "true", "false":
		return word == "true", nil
	case "Infinity":
		return math.Inf(1), nil
	case "NaN":
		return math.NaN(), nil
	default:
		return nil, fmt.Errorf("unexpected %q", char)
	}
}

func (p *parser) object(depth int) (any, error) {
	result := map[string]any{}
	err := p.items('}', func() error {
		var key string
		var err error
		if char, _ := p.peek(); char == '"' || char == '\'' {
			key, err = p.quoted()
		} else if key = p.word(); key == "" {
			err = fmt.Errorf("expected a name, not %q", char)
		}
		if err != nil {
			return err
		}
		if err := p.skipSpace(); err != nil {
			return err
		}
		if !p.take(":") {
			return fmt.Errorf("expected a colon after %q", key)
		}
		result[key], err = p.value(depth + 1)
		return err
	})
	return result, err
}

func (p *parser) list(depth int) (any, error) {
	result := []any{}
	err := p.items(']', func() error {
		value, err := p.value(depth + 1)
		result = append(result, value)
		return err
	})
	return result, err
}

// items calls item for each part of an object or a list, up to the closing
// bracket. A comma after the last item is fine.
func (p *parser) items(end rune, item func() error) error {
	p.next() // The opening bracket.
	for {
		if err := p.skipSpace(); err != nil {
			return err
		}
		if p.take(string(end)) {
			return nil
		}
		if err := item(); err != nil {
			return err
		}
		if err := p.skipSpace(); err != nil {
			return err
		}
		if !p.take(",") {
			if p.take(string(end)) {
				return nil
			}
			return fmt.Errorf("expected a comma or %q", end)
		}
	}
}

// word reads a name without quotes. It returns "" if there is none.
func (p *parser) word() string {
	start := p.at
	for {
		char, size := p.peek()
		ok := char == '$' || char == '_' || unicode.IsLetter(char)
		if p.at > start { // Not as the first character.
			ok = ok || unicode.IsDigit(char) || unicode.IsMark(char) || char == '\u200c' || char == '\u200d'
		}
		if size == 0 || !ok {
			return p.text[start:p.at]
		}
		p.at += size
	}
}

func (p *parser) number() (any, error) {
	sign := 1.0
	if p.take("-") {
		sign = -1
	} else {
		p.take("+")
	}
	start := p.at
	if word := p.word(); word == "Infinity" {
		return math.Inf(int(sign)), nil
	} else if word == "NaN" {
		return math.NaN(), nil
	}
	p.at = start

	if p.take("0x") || p.take("0X") {
		start = p.at
		for p.at < len(p.text) && strings.IndexByte("0123456789abcdefABCDEF", p.text[p.at]) >= 0 {
			p.at++
		}
		n, err := strconv.ParseUint(p.text[start:p.at], 16, 64)
		return sign * float64(n), err
	}
	for p.at < len(p.text) {
		char := p.text[p.at]
		afterE := p.at > start && (p.text[p.at-1] == 'e' || p.text[p.at-1] == 'E')
		if strings.IndexByte("0123456789.eE", char) < 0 && !(afterE && (char == '+' || char == '-')) {
			break
		}
		p.at++
	}
	n, err := strconv.ParseFloat(p.text[start:p.at], 64)
	if errors.Is(err, strconv.ErrRange) {
		err = nil // Too large to store: n is infinite.
	}
	return sign * n, err
}

// quoted reads a text in single or double quotes.
func (p *parser) quoted() (string, error) {
	quote, _ := p.next()
	var result strings.Builder
	for {
		char, err := p.next()
		if err != nil {
			return "", err
		}
		switch char {
		case quote:
			return result.String(), nil
		case '\n', '\r':
			return "", errors.New("a text has no closing quote on its line")
		case '\\':
			if err := p.escape(&result); err != nil {
				return "", err
			}
		default:
			result.WriteRune(char)
		}
	}
}

// escape reads what comes after a backslash.
func (p *parser) escape(result *strings.Builder) error {
	char, err := p.next()
	if err != nil {
		return err
	}
	switch char {
	case 'b':
		char = '\b'
	case 'f':
		char = '\f'
	case 'n':
		char = '\n'
	case 'r':
		char = '\r'
	case 't':
		char = '\t'
	case 'v':
		char = '\v'
	case '0':
		char = 0
	case '1', '2', '3', '4', '5', '6', '7', '8', '9':
		return errors.New("unknown escape")
	case 'x':
		char, err = p.hex(2)
	case 'u':
		char, err = p.unicode()
	case '\r':
		p.take("\n")
		return nil
	case '\n', '\u2028', '\u2029': // The text goes on on the next line.
		return nil
	}
	result.WriteRune(char)
	return err
}

// unicode reads the digits of \uXXXX. Characters that don't fit in four digits,
// such as emoji, are written as two of those in a row.
func (p *parser) unicode() (rune, error) {
	char, err := p.hex(4)
	if err != nil || !utf16.IsSurrogate(char) {
		return char, err
	}
	before := p.at
	if p.take(`\u`) {
		second, err := p.hex(4)
		if err != nil {
			return 0, err
		}
		if both := utf16.DecodeRune(char, second); both != unicode.ReplacementChar {
			return both, nil
		}
	}
	p.at = before
	return unicode.ReplacementChar, nil
}

func (p *parser) hex(digits int) (rune, error) {
	if p.at+digits > len(p.text) {
		return 0, errEnd
	}
	n, err := strconv.ParseUint(p.text[p.at:p.at+digits], 16, 32)
	if err != nil {
		return 0, errors.New("expected hexadecimal digits")
	}
	p.at += digits
	return rune(n), nil
}
