// Package store keeps everything on the device, encrypted with AES-256-GCM. File names give nothing away either.
package store

import (
	"crypto/aes"
	"crypto/cipher"
	"crypto/hmac"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"encoding/hex"
	"encoding/json"
	"errors"
	"io"
	"os"
	"path/filepath"
	"strings"
	"sync"
)

type Store struct {
	dir  string
	key  []byte
	aead cipher.AEAD
	mu   sync.Mutex
}

var ErrNone = errors.New("nothing saved under that name")

func Open(dir string, key []byte) (*Store, error) {
	if len(key) != 32 {
		return nil, errors.New("the storage key should be 32 bytes")
	}
	sub := func(use string) []byte { m := hmac.New(sha256.New, key); m.Write([]byte(use)); return m.Sum(nil) }
	b, err := aes.NewCipher(sub("thistledown data"))
	if err != nil {
		return nil, err
	}
	a, err := cipher.NewGCM(b)
	if err != nil {
		return nil, err
	}
	for _, d := range []string{"", "data", "files"} {
		if err := os.MkdirAll(filepath.Join(dir, d), 0o700); err != nil {
			return nil, err
		}
	}
	return &Store{dir: dir, key: sub("thistledown names"), aead: a}, nil
}

// Files (names starting "files/") are checked piece by piece when they arrive, so they are not flushed one at a time.
func (s *Store) path(name string) string {
	m := hmac.New(sha256.New, s.key)
	m.Write([]byte(name))
	d := "data"
	if strings.HasPrefix(name, "files/") {
		d = "files"
	}
	return filepath.Join(s.dir, d, hex.EncodeToString(m.Sum(nil)[:20]))
}

func (s *Store) Write(name string, b []byte) error {
	n := make([]byte, s.aead.NonceSize(), s.aead.NonceSize()+len(b)+16)
	rand.Read(n)
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.path(name)
	f, err := os.OpenFile(p+".new", os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	_, err = f.Write(s.aead.Seal(n, n, b, []byte(name)))
	if err == nil && !strings.HasPrefix(name, "files/") {
		err = f.Sync()
	}
	if e := f.Close(); err == nil {
		err = e
	}
	if err != nil {
		os.Remove(p + ".new")
		return err
	}
	return os.Rename(p+".new", p)
}

func (s *Store) Read(name string) ([]byte, error) {
	b, err := os.ReadFile(s.path(name))
	if errors.Is(err, os.ErrNotExist) {
		return nil, ErrNone
	}
	if err != nil {
		return nil, err
	}
	n := s.aead.NonceSize()
	if len(b) < n {
		return nil, errors.New("a saved file is damaged")
	}
	o, err := s.aead.Open(nil, b[:n], b[n:], []byte(name))
	if err != nil {
		return nil, errors.New("a saved file can't be unlocked: it's damaged, or the key has changed")
	}
	return o, nil
}

// Has says whether something is kept under that name.
func (s *Store) Has(name string) bool { _, err := os.Stat(s.path(name)); return err == nil }

func (s *Store) Put(name string, v any) error {
	b, err := json.Marshal(v)
	if err != nil {
		return err
	}
	return s.Write(name, b)
}

func (s *Store) Get(name string, v any) error {
	b, err := s.Read(name)
	if err != nil {
		return err
	}
	return json.Unmarshal(b, v)
}

func (s *Store) Remove(name string) { os.Remove(s.path(name)) }

// Append adds one record to a log, sealed on its own, so a long chat never has to be written again to add a line.
func (s *Store) Append(name string, b []byte) error {
	n := make([]byte, 4+s.aead.NonceSize(), 4+s.aead.NonceSize()+len(b)+16)
	rand.Read(n[4:])
	rec := s.aead.Seal(n, n[4:], b, []byte("log:"+name))
	binary.BigEndian.PutUint32(rec, uint32(len(rec)-4))
	s.mu.Lock()
	defer s.mu.Unlock()
	f, err := os.OpenFile(s.path("log:"+name), os.O_CREATE|os.O_RDWR, 0o600)
	if err != nil {
		return err
	}
	defer f.Close()
	end, err := f.Seek(0, io.SeekEnd)
	if err != nil {
		return err
	}
	if _, err = f.Write(rec); err != nil {
		f.Truncate(end) // a full disk must not leave half a record in front of the next one
		return err
	}
	return f.Sync()
}

// Log gives every record in order. Half a record at the end, from a power cut, is left out and cut off.
func (s *Store) Log(name string) ([][]byte, error) {
	s.mu.Lock()
	defer s.mu.Unlock()
	p := s.path("log:" + name)
	b, err := os.ReadFile(p)
	if errors.Is(err, os.ErrNotExist) {
		return nil, nil
	}
	if err != nil {
		return nil, err
	}
	var out [][]byte
	at, ns := 0, s.aead.NonceSize()
	for at+4 <= len(b) {
		n := int(binary.BigEndian.Uint32(b[at:]))
		if n < ns || at+4+n > len(b) {
			break
		}
		rec := b[at+4 : at+4+n]
		if o, err := s.aead.Open(nil, rec[:ns], rec[ns:], []byte("log:"+name)); err == nil {
			out = append(out, o)
		}
		at += 4 + n
	}
	if at < len(b) {
		os.Truncate(p, int64(at))
	}
	return out, nil
}

// Forget removes a log.
func (s *Store) Forget(name string) { s.Remove("log:" + name) }
