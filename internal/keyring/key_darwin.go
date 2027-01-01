package keyring

import (
	"encoding/hex"
	"errors"
	"os/exec"
	"strings"
)

const place = "Keychain"

func load(dir string) ([]byte, bool, error) {
	out, err := exec.Command("/usr/bin/security", "find-generic-password", "-s", "Thistledown", "-a", dir, "-w").Output()
	if err != nil {
		var x *exec.ExitError
		if errors.As(err, &x) && x.ExitCode() == 44 { // not there
			return nil, false, nil
		}
		return nil, false, errors.New("the Keychain didn't give Thistledown its key, so your chats can't be unlocked")
	}
	return parse(string(out))
}

func save(dir string, k []byte) error {
	if strings.ContainsAny(dir, "\"\\\n") {
		return errors.New("unusual folder name")
	}
	c := exec.Command("/usr/bin/security", "-i") // read from a pipe, so the key never shows in the list of programs
	c.Stdin = strings.NewReader(`add-generic-password -s "Thistledown" -a "` + dir + `" -w ` + hex.EncodeToString(k) + "\n")
	return c.Run()
}
