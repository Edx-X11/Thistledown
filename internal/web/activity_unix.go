//go:build !windows

package web

import (
	"errors"
	"fmt"
	"io"
	"net"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"time"
)

type unixGames struct{ net.Listener }

func (u unixGames) Accept() (io.ReadWriteCloser, error) { return u.Listener.Accept() }

func gameSocket() (listener, error) {
	dir := "/tmp"
	for _, v := range []string{"XDG_RUNTIME_DIR", "TMPDIR", "TMP", "TEMP"} {
		if d := os.Getenv(v); d != "" {
			dir = d
			break
		}
	}
	for i := 0; i < 10; i++ {
		p := filepath.Join(dir, fmt.Sprintf("discord-ipc-%d", i))
		if c, err := net.DialTimeout("unix", p, time.Second); err == nil { // somebody's home
			c.Close()
			continue
		}
		if s, err := os.Lstat(p); err == nil {
			if s.Mode()&os.ModeSocket == 0 || os.Remove(p) != nil { // left behind after a crash
				continue
			}
		}
		if l, err := net.Listen("unix", p); err == nil {
			os.Chmod(p, 0o600)
			return unixGames{l}, nil
		}
	}
	return nil, errors.New("no free address for games")
}

func quietly(*exec.Cmd) {}

func programs() (out []process) {
	if runtime.GOOS == "linux" {
		ds, _ := os.ReadDir("/proc")
		for _, d := range ds {
			if _, err := strconv.Atoi(d.Name()); err != nil {
				continue
			}
			if b, err := os.ReadFile("/proc/" + d.Name() + "/cmdline"); err == nil && len(b) > 0 {
				exe, _, _ := strings.Cut(string(b), "\x00")
				if exe == string(b) { // some programs rewrite their own line, without the marks between
					exe, _, _ = strings.Cut(exe, " --")
				}
				out = append(out, named(exe, strings.ReplaceAll(string(b), "\x00", " ")))
			}
		}
		return out
	}
	// "comm" is the whole path on a Mac, spaces and all, and "command" begins with it
	for _, l := range strings.Split(output("ps", "-axo", "pid=,comm="), "\n") {
		if pid, exe, ok := strings.Cut(strings.TrimSpace(l), " "); ok {
			out = append(out, process{exe: strings.TrimSpace(exe), line: pid})
		}
	}
	lines := map[string]string{}
	for _, l := range strings.Split(output("ps", "-axo", "pid=,command="), "\n") {
		if pid, line, ok := strings.Cut(strings.TrimSpace(l), " "); ok {
			lines[pid] = line
		}
	}
	for i, p := range out {
		out[i] = named(p.exe, lines[p.line])
	}
	return out
}

func programName(pid int) string {
	if pid <= 0 {
		return ""
	}
	return filepath.Base(strings.TrimSpace(output("ps", "-p", strconv.Itoa(pid), "-o", "comm=")))
}

// A player is only asked if it's already open: asking would start it otherwise. Spotify counts in milliseconds.
const macMusic = `on run
set t to tab
repeat with n in {"Spotify", "Music"}
if application n is running then
using terms from application "Music"
tell application n
if player state is playing then
set k to current track
set o to (n as text) & t & (name of k) & t & (artist of k) & t & (album of k) & t & ((player position) as text) & t & ((duration of k) as text) & t & ((id of k) as text)
try
set o to o & t & («property aUrl» of k as text)
end try
return o
end if
end tell
end using terms from
end if
end repeat
return ""
end run`

func number(s string) float64 {
	f, _ := strconv.ParseFloat(strings.Replace(strings.TrimSpace(s), ",", ".", 1), 64) // some languages write 1,5
	return f
}

func music() (a song) {
	if runtime.GOOS == "darwin" {
		return macSong(output("/usr/bin/osascript", "-e", macMusic))
	}
	return linuxSong(output("playerctl", "-a", "metadata", "--format", "{{status}}\t{{playerName}}\t{{title}}\t{{artist}}\t{{album}}\t{{position}}\t{{mpris:length}}\t{{mpris:trackid}}\t{{xesam:url}}\t{{mpris:artUrl}}"))
}

func macSong(out string) (a song) {
	p := strings.Split(strings.TrimRight(out, "\n"), "\t")
	if len(p) < 7 {
		return a
	}
	a = song{Title: p[1], Artist: p[2], Album: p[3], Player: p[0]}
	long := number(p[5])
	if p[0] == "Music" {
		long *= 1000
	}
	a.at(int64(number(p[4])*1000), int64(long))
	a.link(p[6])
	if len(p) > 7 {
		a.Art = p[7]
	}
	return a
}

func linuxSong(out string) (a song) {
	for _, l := range strings.Split(out, "\n") {
		p := strings.Split(l, "\t")
		if len(p) < 10 || p[0] != "Playing" || p[2] == "" {
			continue
		}
		a = song{Title: p[2], Artist: p[3], Album: p[4], Player: strings.ToUpper(p[1][:min(1, len(p[1]))]) + p[1][min(1, len(p[1])):], Art: p[9]}
		a.at(int64(number(p[5])/1000), int64(number(p[6])/1000))
		a.link(p[7])
		a.link(p[8])
		return a
	}
	return a
}

// control presses play, next or previous on whatever is playing.
func control(what string) {
	word := map[string]string{"play": "playpause", "next": "next track", "prev": "previous track"}[what]
	if word == "" {
		return
	}
	if runtime.GOOS == "darwin" {
		output("/usr/bin/osascript", "-e", `repeat with n in {"Spotify", "Music"}
if application n is running then
using terms from application "Music"
tell application n to `+word+`
end using terms from
exit repeat
end if
end repeat`)
		return
	}
	output("playerctl", map[string]string{"play": "play-pause", "next": "next", "prev": "previous"}[what])
}
