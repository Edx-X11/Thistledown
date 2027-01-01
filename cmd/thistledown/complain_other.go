//go:build !windows

package main

import (
	"fmt"
	"os"
)

func complain(err error) { fmt.Fprintln(os.Stderr, "Thistledown: "+err.Error()) }
