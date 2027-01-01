package store

import (
	"bytes"
	"os"
	"testing"
)

func TestLog(t *testing.T) {
	dir := t.TempDir()
	s, err := Open(dir, make([]byte, 32))
	if err != nil {
		t.Fatal(err)
	}
	for _, x := range []string{"one", "two", "three"} {
		if err := s.Append("chat", []byte(x)); err != nil {
			t.Fatal(err)
		}
	}
	// a power cut in the middle of the next one
	p := s.path("log:chat")
	b, _ := os.ReadFile(p)
	if bytes.Contains(b, []byte("two")) {
		t.Fatal("readable on the disk")
	}
	os.WriteFile(p, append(b, 0, 0, 0, 90, 1, 2, 3), 0o600)
	l, err := s.Log("chat")
	if err != nil || len(l) != 3 || string(l[2]) != "three" {
		t.Fatal(l, err)
	}
	s.Append("chat", []byte("four"))
	if l, _ = s.Log("chat"); len(l) != 4 || string(l[3]) != "four" {
		t.Fatal("lost after a repair", l)
	}
	other, _ := Open(dir, bytes.Repeat([]byte{1}, 32))
	if l, _ := other.Log("chat"); len(l) != 0 {
		t.Fatal("opened with the wrong key")
	}
}
