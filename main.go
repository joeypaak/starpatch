// Starpatch is a mod manager for Stardew Valley.
//
// The app itself is in internal/. This file has to be here, next to frontend/:
// Go can only embed files from the folder it is in, or from below.
package main

import (
	"embed"
	"log"

	"github.com/joeypaak/starpatch/internal/desktop"
)

// The built frontend is inside the program file, so the app is one binary.
//
//go:embed all:frontend/dist
var frontend embed.FS

func main() {
	if err := desktop.Run(frontend); err != nil {
		log.Fatal(err)
	}
}
