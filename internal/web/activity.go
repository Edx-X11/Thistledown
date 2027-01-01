package web

import (
	"encoding/base64"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"os/exec"
	"path"
	"regexp"
	"strings"
	"sync"
	"time"
)

// Activity finds out what somebody is doing, for their own window to show if they've asked for that. Three ways: games
// that announce it themselves, programs on a list the page gives, and the music player. Only what matches is passed on.

// watching is what the page wants to know. Programs look like "VRChat.exe", or "java~net.minecraft" when the
// program's own name says too little.
type watching struct {
	Games    bool     `json:"games"`
	Music    bool     `json:"music"`
	Programs []string `json:"programs"`
}

func (p *page) watch(data string, games *Games) {
	var w watching
	if json.Unmarshal([]byte(data), &w) != nil || len(w.Programs) > 500 {
		return
	}
	p.mu.Lock()
	if p.pipes == nil {
		p.mu.Unlock()
		return
	}
	if p.stop != nil {
		close(p.stop)
	}
	stop := make(chan bool)
	again := make(chan bool, 1)
	p.stop, p.again = stop, again
	p.mu.Unlock()
	games.Want(p, w.Games)
	if len(w.Programs) == 0 && !w.Music {
		return
	}
	go func() {
		var program string
		var song song
		for {
			if len(w.Programs) > 0 {
				if now := match(w.Programs, programs()); now != program {
					program = now
					p.tell(note{Op: "activity", ID: "program", Data: now})
				}
			}
			if w.Music {
				if now := music(); !now.same(song) {
					song = now
					b := []byte{}
					if now.Title != "" {
						now.Art = cover(now.Art)
						b, _ = json.Marshal(now)
					}
					p.tell(note{Op: "activity", ID: "music", Data: string(b)})
				}
			}
			select {
			case <-stop:
				return
			case <-again:
			case <-time.After(8 * time.Second):
			}
		}
	}()
}

// song is what's playing. Start and End are times, so nobody has to be told again every second.
type song struct {
	Title  string `json:"title"`
	Artist string `json:"artist"`
	Album  string `json:"album"`
	Player string `json:"player"`
	URL    string `json:"url"`
	Art    string `json:"art"` // an address on the way in, the picture itself on the way out
	Start  int64  `json:"start"`
	End    int64  `json:"end"`
}

func (a song) same(b song) bool {
	d := a.Start - b.Start
	return a.Title == b.Title && a.Artist == b.Artist && a.Player == b.Player && d > -4000 && d < 4000 // further off means somebody skipped
}

// at works out when it began from how far in it is. Both are in milliseconds.
func (a *song) at(position, length int64) {
	if length > 0 && position >= 0 && position <= length+2000 {
		a.Start = time.Now().UnixMilli() - position
		a.End = a.Start + length
	}
}

var spotifyTrack = regexp.MustCompile(`^(?:spotify:track:|/com/spotify/track/|https://open\.spotify\.com/track/)([A-Za-z0-9]{10,40})`)

func (a *song) link(s string) {
	if m := spotifyTrack.FindStringSubmatch(s); m != nil {
		a.URL, a.Player = "https://open.spotify.com/track/"+m[1], "Spotify"
	}
}

// cover fetches the small cover from Spotify's own picture server, as Spotify itself does, so that friends don't have to.
func cover(u string) string {
	p, err := url.Parse(u)
	if err != nil || p.Scheme != "https" || p.Host != "i.scdn.co" {
		return ""
	}
	p.Path = strings.Replace(p.Path, "ab67616d0000b273", "ab67616d00004851", 1)
	r, err := (&http.Client{Timeout: 6 * time.Second}).Get(p.String())
	if err != nil {
		return ""
	}
	defer r.Body.Close()
	b, err := io.ReadAll(io.LimitReader(r.Body, 300<<10))
	if err != nil || r.StatusCode != 200 || !strings.HasPrefix(r.Header.Get("Content-Type"), "image/") {
		return ""
	}
	return "data:image/jpeg;base64," + base64.StdEncoding.EncodeToString(b)
}

// process is a running program: the program itself, and the whole line that started it.
type process struct{ exe, line string }

func named(exe, line string) process {
	exe = strings.ToLower(exe)
	return process{strings.TrimSuffix(path.Base(strings.ReplaceAll(exe, `\`, "/")), ".exe"), strings.ToLower(line)}
}

// match gives the first wanted program that's running; the list is in order of interest. Only the program itself counts,
// since an editor or a terminal may well have a game's name somewhere in its line. "java~net.minecraft" asks for both.
func match(want []string, running []process) string {
	for _, w := range want {
		exe, text, both := strings.Cut(strings.ToLower(w), "~")
		exe = strings.TrimSuffix(exe, ".exe")
		for _, r := range running {
			if both && (exe == "" || strings.HasPrefix(r.exe, exe)) && strings.Contains(r.line, text) || !both && r.exe == exe {
				return w
			}
		}
	}
	return ""
}

func output(name string, args ...string) string {
	c := exec.Command(name, args...)
	quietly(c)
	t := time.AfterFunc(5*time.Second, func() {
		if c.Process != nil {
			c.Process.Kill()
		}
	})
	defer t.Stop()
	b, _ := c.Output()
	return string(b)
}

// Games listens where Discord would, so a game that already announces itself there can be shown here. It never takes
// Discord's place: if Discord is open it has the first address, and games talk to it.
type Games struct {
	mu   sync.Mutex
	want map[*page]bool
	l    listener
	now  map[io.ReadWriteCloser]string
}

type listener interface {
	Accept() (io.ReadWriteCloser, error)
	Close() error
}

func (g *Games) Want(p *page, on bool) {
	g.mu.Lock()
	defer g.mu.Unlock()
	if on {
		g.want[p] = true
	} else {
		delete(g.want, p)
	}
	if len(g.want) > 0 && g.l == nil {
		l, err := gameSocket()
		if err != nil {
			return
		}
		g.l = l
		go func() {
			for {
				c, err := l.Accept()
				if err != nil {
					return
				}
				go g.talk(c)
			}
		}()
	} else if len(g.want) == 0 && g.l != nil {
		g.l.Close()
		g.l = nil
		for c := range g.now {
			c.Close()
		}
	}
}

func (g *Games) set(c io.ReadWriteCloser, data string) {
	g.mu.Lock()
	if data == "" {
		delete(g.now, c)
		for _, d := range g.now { // another game is still going
			data = d
			break
		}
	} else {
		g.now[c] = data
	}
	var to []*page
	for p := range g.want {
		to = append(to, p)
	}
	g.mu.Unlock()
	for _, p := range to {
		p.tell(note{Op: "activity", ID: "game", Data: data})
	}
}

func frame(c io.Writer, op uint32, v any) error {
	b, _ := json.Marshal(v)
	h := binary.LittleEndian.AppendUint32(nil, op)
	_, err := c.Write(append(binary.LittleEndian.AppendUint32(h, uint32(len(b))), b...))
	return err
}

func readFrame(c io.Reader) (uint32, []byte, error) {
	var h [8]byte
	if _, err := io.ReadFull(c, h[:]); err != nil {
		return 0, nil, err
	}
	n := binary.LittleEndian.Uint32(h[4:])
	if n > 64<<10 {
		return 0, nil, errors.New("too long")
	}
	b := make([]byte, n)
	_, err := io.ReadFull(c, b)
	return binary.LittleEndian.Uint32(h[:]), b, err
}

func (g *Games) talk(c io.ReadWriteCloser) {
	defer func() { c.Close(); g.set(c, "") }()
	app := ""
	for {
		op, b, err := readFrame(c)
		if err != nil || op == 2 {
			return
		}
		if op == 3 {
			if frame(c, 4, json.RawMessage(b)) != nil {
				return
			}
			continue
		}
		if op == 0 {
			var h struct {
				ID string `json:"client_id"`
			}
			json.Unmarshal(b, &h)
			app = h.ID
			if frame(c, 1, map[string]any{"cmd": "DISPATCH", "evt": "READY", "nonce": nil, "data": map[string]any{"v": 1, "config": map[string]string{"cdn_host": "cdn.discordapp.com", "api_endpoint": "//discord.com/api", "environment": "production"}, "user": map[string]any{"id": "0", "username": "thistledown", "discriminator": "0", "global_name": "Thistledown", "avatar": nil, "bot": false, "flags": 0}}}) != nil {
				return
			}
			continue
		}
		var q struct {
			Cmd   string `json:"cmd"`
			Nonce any    `json:"nonce"`
			Args  struct {
				PID      int             `json:"pid"`
				Activity json.RawMessage `json:"activity"`
			} `json:"args"`
		}
		if json.Unmarshal(b, &q) != nil {
			return
		}
		a := map[string]any{"cmd": q.Cmd, "evt": nil, "nonce": q.Nonce, "data": map[string]any{}}
		if q.Cmd == "SET_ACTIVITY" {
			if s := string(q.Args.Activity); s == "" || s == "null" {
				g.set(c, "")
			} else {
				d, _ := json.Marshal(map[string]any{"app": app, "program": programName(q.Args.PID), "activity": q.Args.Activity})
				g.set(c, string(d))
				a["data"] = q.Args.Activity
			}
		}
		if frame(c, 1, a) != nil {
			return
		}
	}
}
