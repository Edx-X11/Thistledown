package web

import (
	"encoding/csv"
	"errors"
	"fmt"
	"io"
	"os"
	"os/exec"
	"strconv"
	"strings"
	"sync"
	"syscall"
	"unsafe"
)

var (
	kernel     = syscall.NewLazyDLL("kernel32.dll")
	createPipe = kernel.NewProc("CreateNamedPipeW")
	connect    = kernel.NewProc("ConnectNamedPipe")
	disconnect = kernel.NewProc("DisconnectNamedPipe")
)

type pipe struct {
	h    syscall.Handle
	once sync.Once
}

func (p *pipe) Read(b []byte) (int, error) {
	n, err := syscall.Read(p.h, b)
	if err == nil && n == 0 {
		err = io.EOF
	}
	return n, err
}
func (p *pipe) Write(b []byte) (int, error) { return syscall.Write(p.h, b) }
func (p *pipe) Close() error {
	p.once.Do(func() { disconnect.Call(uintptr(p.h)); syscall.CloseHandle(p.h) })
	return nil
}

type pipeGames struct {
	name string
	next syscall.Handle
	mu   sync.Mutex
	shut bool
}

func makePipe(name string, first bool) (syscall.Handle, error) {
	n, err := syscall.UTF16PtrFromString(name)
	if err != nil {
		return 0, err
	}
	open := uintptr(3) // both ways
	if first {
		open |= 0x00080000 // fails if Discord already has it
	}
	h, _, err := createPipe.Call(uintptr(unsafe.Pointer(n)), open, 8, 255, 65536, 65536, 0, 0) // bytes, waiting, this computer only
	if syscall.Handle(h) == syscall.InvalidHandle {
		return 0, err
	}
	return syscall.Handle(h), nil
}

func gameSocket() (listener, error) {
	for i := 0; i < 10; i++ {
		name := fmt.Sprintf(`\\.\pipe\discord-ipc-%d`, i)
		if h, err := makePipe(name, true); err == nil {
			return &pipeGames{name: name, next: h}, nil
		}
	}
	return nil, errors.New("no free address for games")
}

func (g *pipeGames) Accept() (io.ReadWriteCloser, error) {
	h := g.next
	ok, _, err := connect.Call(uintptr(h), 0)
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.shut || ok == 0 && err != syscall.Errno(535) { // 535: it connected before we asked
		syscall.CloseHandle(h)
		return nil, io.EOF
	}
	if g.next, err = makePipe(g.name, false); err != nil {
		syscall.CloseHandle(h)
		return nil, err
	}
	return &pipe{h: h}, nil
}

func (g *pipeGames) Close() error {
	g.mu.Lock()
	g.shut = true
	g.mu.Unlock()
	if f, err := os.OpenFile(g.name, os.O_RDWR, 0); err == nil { // wakes Accept up
		f.Close()
	}
	return nil
}

func quietly(c *exec.Cmd) {
	c.SysProcAttr = &syscall.SysProcAttr{HideWindow: true, CreationFlags: 0x08000000}
}

func tasks(args ...string) (out []string) {
	r := csv.NewReader(strings.NewReader(output("tasklist", append(args, "/fo", "csv", "/nh")...)))
	r.FieldsPerRecord = -1
	all, _ := r.ReadAll()
	for _, l := range all {
		if len(l) > 1 {
			out = append(out, l[0])
		}
	}
	return out
}

func programs() (out []process) {
	for _, t := range tasks() {
		out = append(out, named(t, t))
	}
	return out
}

func programName(pid int) string {
	if pid > 0 {
		if t := tasks("/fi", "PID eq "+strconv.Itoa(pid)); len(t) > 0 {
			return t[0]
		}
	}
	return ""
}

// Windows has no plain way to ask what's playing, but Spotify puts "Artist - Song" in its window's title.
func music() (a song) {
	r := csv.NewReader(strings.NewReader(output("tasklist", "/v", "/fi", "IMAGENAME eq Spotify.exe", "/fo", "csv", "/nh")))
	r.FieldsPerRecord = -1
	all, _ := r.ReadAll()
	for _, l := range all {
		if len(l) > 8 {
			if who, what, ok := strings.Cut(l[len(l)-1], " - "); ok {
				return song{Title: what, Artist: who, Player: "Spotify"}
			}
		}
	}
	return a
}

// control presses the keyboard's own media keys.
func control(what string) {
	k := map[string]uintptr{"play": 0xB3, "next": 0xB0, "prev": 0xB1}[what]
	if k == 0 {
		return
	}
	press := syscall.NewLazyDLL("user32.dll").NewProc("keybd_event")
	press.Call(k, 0, 1, 0)
	press.Call(k, 0, 3, 0)
}
