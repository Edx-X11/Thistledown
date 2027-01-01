//go:build android

// Thistledown's engine as a library for the Android app, which loads it and shows its page. (android/)
package main

/*
#include <stdlib.h>
*/
import "C"

import (
	"encoding/base64"
	"encoding/json"
	"os"
	"path/filepath"
	"strings"
	"sync"
	"unsafe"

	"github.com/Edx-X11/Thistledown/internal/store"
	"github.com/Edx-X11/Thistledown/internal/web"
)

var (
	version = "dev"
	mu      sync.Mutex
	s       *web.Server
)

func answer(k, v string) *C.char {
	b, _ := json.Marshal(map[string]string{k: v})
	return C.CString(string(b))
}

// TDStart opens everything once, and gives {"url":...} or {"error":...}. Called again, it makes sure the page's address
// still answers: Android can take it away while the phone sleeps.
//
//export TDStart
func TDStart(dir, key *C.char) *C.char {
	mu.Lock()
	defer mu.Unlock()
	if s != nil {
		if err := s.Awake(); err != nil {
			return answer("error", err.Error())
		}
		return answer("url", s.URL())
	}
	d := C.GoString(dir)
	k, err := base64.StdEncoding.DecodeString(C.GoString(key))
	if err != nil {
		return answer("error", err.Error())
	}
	st, err := store.Open(d, k)
	if err != nil {
		return answer("error", err.Error())
	}
	n := web.New(st, web.Info{Version: version, Key: "Android Keystore"})
	last := "127.0.0.1:0"
	at := filepath.Join(d, "address")
	if b, err := os.ReadFile(at); err == nil && strings.HasPrefix(string(b), "127.0.0.1:") {
		last = string(b)
	}
	if n.Start(last) != nil {
		if err := n.Start("127.0.0.1:0"); err != nil {
			return answer("error", err.Error())
		}
	}
	os.WriteFile(at, []byte(n.Address()), 0o600)
	s = n
	return answer("url", s.URL())
}

//export TDLink
func TDLink(u *C.char) {
	mu.Lock()
	defer mu.Unlock()
	if s != nil {
		s.Link(C.GoString(u))
	}
}

//export TDFree
func TDFree(p *C.char) { C.free(unsafe.Pointer(p)) }

func main() {}
