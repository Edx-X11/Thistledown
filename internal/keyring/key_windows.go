package keyring

import (
	"encoding/hex"
	"errors"
	"os"
	"path/filepath"
	"syscall"
	"unsafe"
)

const place = "Windows account"

type blob struct {
	n uint32
	p *byte
}

func dpapi(name string, in []byte) ([]byte, error) {
	var out blob
	src := blob{uint32(len(in)), &in[0]}
	ok, _, err := syscall.NewLazyDLL("crypt32.dll").NewProc(name).Call(uintptr(unsafe.Pointer(&src)), 0, 0, 0, 0, 1, uintptr(unsafe.Pointer(&out)))
	if ok == 0 {
		return nil, err
	}
	b := append([]byte{}, unsafe.Slice(out.p, out.n)...)
	syscall.NewLazyDLL("kernel32.dll").NewProc("LocalFree").Call(uintptr(unsafe.Pointer(out.p)))
	return b, nil
}

func load(dir string) ([]byte, bool, error) {
	b, err := os.ReadFile(filepath.Join(dir, "key.dpapi"))
	if errors.Is(err, os.ErrNotExist) {
		return nil, false, nil
	}
	if err != nil || len(b) == 0 {
		return nil, false, errors.New("the key file can't be read")
	}
	if b, err = dpapi("CryptUnprotectData", b); err != nil {
		return nil, false, errors.New("Windows couldn't unlock the key: it only works in the account that made it")
	}
	return parse(string(b))
}

func save(dir string, k []byte) error {
	b, err := dpapi("CryptProtectData", []byte(hex.EncodeToString(k)))
	if err != nil {
		return err
	}
	return os.WriteFile(filepath.Join(dir, "key.dpapi"), b, 0o600)
}
