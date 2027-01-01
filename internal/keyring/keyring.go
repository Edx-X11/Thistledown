// Package keyring keeps the storage key where the system keeps secrets: Keychain on a Mac, DPAPI on Windows and the
// desktop's keyring on Linux. Phones pass their own key in, from the Keystore or Keychain.
package keyring

import (
	"crypto/rand"
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"strings"
)

// Key gives the key for this folder, making one the first time. where says how it's kept.
func Key(dir string) (key []byte, where string, err error) {
	if err = os.MkdirAll(dir, 0o700); err != nil {
		return nil, "", err
	}
	file := filepath.Join(dir, "key")
	if b, err := os.ReadFile(file); err == nil { // made when no keyring was there
		k, err := hex.DecodeString(strings.TrimSpace(string(b)))
		if err != nil || len(k) != 32 {
			return nil, "", errors.New("the key file is damaged")
		}
		return k, "file", nil
	}
	k, found, err := load(dir)
	if err != nil {
		return nil, "", err // a locked keyring isn't an empty one: making a new key would lose everything
	}
	if found {
		return k, place, nil
	}
	k = make([]byte, 32)
	rand.Read(k)
	if save(dir, k) == nil {
		if got, ok, err := load(dir); err == nil && ok && string(got) == string(k) {
			return k, place, nil
		}
	}
	return k, "file", os.WriteFile(file, []byte(hex.EncodeToString(k)), 0o600)
}

func parse(s string) ([]byte, bool, error) {
	k, err := hex.DecodeString(strings.TrimSpace(s))
	if err != nil || len(k) != 32 {
		return nil, false, errors.New("the key in the system's keyring is damaged")
	}
	return k, true, nil
}
