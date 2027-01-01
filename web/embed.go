// Package web is the page itself, built into the program.
package web

import "embed"

//go:embed *.html *.css *.js *.svg *.png *.webmanifest thistle fonts starters moods themes
var Files embed.FS
