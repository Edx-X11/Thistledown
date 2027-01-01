//go:build !windows && !darwin

package keyring

import (
	"bytes"
	"encoding/hex"
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

const place = "keyring"

// A note that the key went into the keyring. Without it, a keyring that's locked looks the same as an empty one.
func note(dir string) string { return filepath.Join(dir, "key-is-in-keyring") }

func load(dir string) ([]byte, bool, error) {
	_, was := os.Stat(note(dir))
	out, err := exec.Command("secret-tool", "lookup", "app", "xyz.etworks.thistledown", "folder", dir).Output()
	if err != nil || len(bytes.TrimSpace(out)) == 0 {
		if was == nil {
			return nil, false, errors.New("the desktop's keyring is locked or missing, so your chats can't be unlocked. Unlock it, then open Thistledown again")
		}
		return nil, false, nil
	}
	return parse(string(out))
}

func save(dir string, k []byte) error {
	if os.Getenv("DBUS_SESSION_BUS_ADDRESS") == "" {
		return errors.New("no desktop session")
	}
	c := exec.Command("secret-tool", "store", "--label=Thistledown", "app", "xyz.etworks.thistledown", "folder", dir)
	c.Stdin = strings.NewReader(hex.EncodeToString(k))
	if err := c.Run(); err != nil {
		return err
	}
	return os.WriteFile(note(dir), nil, 0o600)
}
