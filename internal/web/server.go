// Package web serves the app's page to this device only, keeps what it saves, and lends it the two things a page can't
// do by itself: plain IRC connections and finding people on the local network.
package web

import (
	"crypto/rand"
	"crypto/subtle"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"io/fs"
	"net"
	"net/http"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"

	"github.com/Edx-X11/Thistledown/internal/store"
	"github.com/Edx-X11/Thistledown/internal/ws"
	pages "github.com/Edx-X11/Thistledown/web"
)

type Info struct {
	Version  string `json:"version"`
	Platform string `json:"platform"`
	Key      string `json:"key"` // where the storage key is kept
}

// Stay is for a copy that runs by itself and keeps a space's messages for the others.
type Stay struct {
	Name string `json:"name"`
	Join string `json:"join"`
}

type Server struct {
	S     *store.Store
	Info  Info
	Token string
	Stay  *Stay              // set when nobody is at the window
	Open  func(string) error // opens a link outside the app
	Show  func()             // brings a window up when none is open

	host  string
	lan   *Lan
	games *Games
	bots  *Bots
	mu    sync.Mutex
	pages map[*page]bool
	left  time.Time
	link  string

	waiting string // the one address a Matrix sign-in may come back to
	until   time.Time
}

func New(st *store.Store, info Info) *Server {
	b := make([]byte, 24)
	rand.Read(b)
	info.Platform = runtime.GOOS
	return &Server{S: st, Info: info, Token: hex.EncodeToString(b), pages: map[*page]bool{}, bots: newBots(), games: &Games{want: map[*page]bool{}, now: map[io.ReadWriteCloser]string{}}, left: time.Now()}
}

// Start listens on this device only. port 0 is any free one; keeping the same one keeps the browser's permissions.
func (s *Server) Start(addr string) error {
	l, err := net.Listen("tcp4", addr)
	if err != nil {
		return err
	}
	s.host = l.Addr().String()
	s.lan = NewLan(s.heard)
	go (&http.Server{Handler: s, ReadHeaderTimeout: 10 * time.Second}).Serve(l)
	return nil
}

// Awake makes sure the address still answers, and opens it again if a sleeping phone took it away.
func (s *Server) Awake() error {
	if c, err := net.DialTimeout("tcp4", s.host, 2*time.Second); err == nil {
		c.Close()
		return nil
	}
	l, err := net.Listen("tcp4", s.host)
	if err != nil {
		return err
	}
	go (&http.Server{Handler: s, ReadHeaderTimeout: 10 * time.Second}).Serve(l)
	return nil
}

func (s *Server) Address() string { return s.host }
func (s *Server) URL() string     { return "http://" + s.host + "/?k=" + s.Token }

// Alone tells how long no window has been open.
func (s *Server) Alone() time.Duration {
	s.mu.Lock()
	defer s.mu.Unlock()
	if len(s.pages) > 0 {
		return 0
	}
	return time.Since(s.left)
}

func (s *Server) heard(tag, data string) {
	s.mu.Lock()
	var to []*page
	for p := range s.pages {
		p.mu.Lock()
		if p.tags[tag] {
			to = append(to, p)
		}
		p.mu.Unlock()
	}
	s.mu.Unlock()
	for _, p := range to {
		p.tell(note{Op: "lan.heard", Tag: tag, Data: data})
	}
}

// Link hands a thistledown: link to the window, now or when it opens.
func (s *Server) Link(u string) {
	s.mu.Lock()
	n := len(s.pages)
	if n == 0 {
		s.link = u
	}
	for p := range s.pages {
		go p.tell(note{Op: "link", Data: u})
		break
	}
	s.mu.Unlock()
}

// signedIn is where a Matrix server sends the browser afterwards. Only the address the window asked for works, and only
// once, so a website can't sign somebody in to an account that isn't theirs.
func (s *Server) signedIn(w http.ResponseWriter, n, token string) {
	s.mu.Lock()
	ok := s.waiting != "" && same(n, s.waiting) && time.Now().Before(s.until) && token != "" && len(token) < 4096 && !strings.ContainsAny(token, " \r\n") && len(s.pages) > 0
	if ok {
		s.waiting = ""
		for p := range s.pages {
			go p.tell(note{Op: "matrix", Data: n + " " + token})
			break
		}
	}
	s.mu.Unlock()
	w.Header().Set("Content-Type", "text/html; charset=utf-8")
	say := "That's it. You can close this tab and go back to Thistledown."
	if !ok {
		w.WriteHeader(http.StatusForbidden)
		say = "That sign-in has run out. Start it again in Thistledown."
	}
	io.WriteString(w, `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Thistledown</title><body style="font:20px system-ui;background:#160c12;color:#f1dfe3;display:grid;place-items:center;min-height:90vh;text-align:center"><p>`+say)
}

const policy = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https:; font-src 'self'; media-src 'self' data: blob: https:; connect-src 'self' ws: wss: blob: https: http://localhost:* http://127.0.0.1:*; manifest-src 'self'; worker-src 'self'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'"

func (s *Server) cookie() string {
	_, port, _ := strings.Cut(s.host, ":")
	return "thistledown_" + port
}

func same(a, b string) bool { return subtle.ConstantTimeCompare([]byte(a), []byte(b)) == 1 }

var blob = regexp.MustCompile(`^/blob/([a-f0-9]{64}/[0-9]{1,7})$`)
var logName = regexp.MustCompile(`^[a-zA-Z0-9_.:#-]{1,200}$`)

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("X-Content-Type-Options", "nosniff")
	h.Set("Referrer-Policy", "no-referrer")
	h.Set("Content-Security-Policy", policy)
	h.Set("Cross-Origin-Resource-Policy", "same-origin")
	h.Set("Cache-Control", "no-store")
	if r.Host != s.host { // a website whose name was pointed at this computer
		http.Error(w, "This is Thistledown, and it only answers to itself.", http.StatusForbidden)
		return
	}
	if k := r.URL.Query().Get("k"); r.URL.Path == "/" && k != "" {
		if !same(k, s.Token) {
			http.Error(w, "That link has expired. Open Thistledown again.", http.StatusForbidden)
			return
		}
		http.SetCookie(w, &http.Cookie{Name: s.cookie(), Value: s.Token, Path: "/", HttpOnly: true, SameSite: http.SameSiteStrictMode})
		http.Redirect(w, r, "/", http.StatusSeeOther)
		return
	}
	if n, ok := strings.CutPrefix(r.URL.Path, "/matrix/"); ok && r.Method == "GET" {
		s.signedIn(w, n, r.URL.Query().Get("loginToken"))
		return
	}
	if r.URL.Path == "/bot" || strings.HasPrefix(r.URL.Path, "/bot/") {
		s.bots.serve(w, r)
		return
	}
	c, err := r.Cookie(s.cookie())
	if !(err == nil && same(c.Value, s.Token)) && !same(r.Header.Get("Authorization"), "Bearer "+s.Token) {
		http.Error(w, "Open this from Thistledown itself.", http.StatusForbidden)
		return
	}
	if o := r.Header.Get("Origin"); o != "" && o != "http://"+s.host {
		http.Error(w, "No.", http.StatusForbidden)
		return
	}
	switch m := blob.FindStringSubmatch(r.URL.Path); {
	case r.URL.Path == "/ws":
		s.window(w, r)
	case m != nil && r.Method == "PUT":
		b, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 1<<20))
		if err == nil {
			err = s.S.Write("files/"+m[1], b)
		}
		if err != nil {
			http.Error(w, sentence(err.Error()), http.StatusInsufficientStorage)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	case m != nil && r.Method == "GET":
		b, err := s.S.Read("files/" + m[1])
		if err != nil {
			w.WriteHeader(http.StatusNoContent)
			return
		}
		h.Set("Content-Type", "application/octet-stream")
		h.Set("Content-Security-Policy", "default-src 'none'; sandbox")
		w.Write(b)
	case m != nil && r.Method == "DELETE":
		s.S.Remove("files/" + m[1])
		w.WriteHeader(http.StatusNoContent)
	case strings.HasPrefix(r.URL.Path, "/api/"):
		if r.Method != "POST" || r.Header.Get("Content-Type") != "application/json" {
			http.Error(w, "No.", http.StatusMethodNotAllowed)
			return
		}
		v, err := s.do(strings.TrimPrefix(r.URL.Path, "/api/"), http.MaxBytesReader(w, r.Body, 64<<20))
		h.Set("Content-Type", "application/json")
		if err != nil {
			w.WriteHeader(http.StatusUnprocessableEntity)
			v = map[string]string{"error": sentence(err.Error())}
		}
		json.NewEncoder(w).Encode(v)
	case r.Method == "GET":
		http.FileServer(http.FS(fs.FS(pages.Files))).ServeHTTP(w, r)
	default:
		http.Error(w, "No.", http.StatusMethodNotAllowed)
	}
}

func sentence(s string) string {
	if s == "" {
		return "Something went wrong."
	}
	s = strings.ToUpper(s[:1]) + s[1:]
	if !strings.ContainsAny(s[len(s)-1:], ".!?") {
		s += "."
	}
	return s
}

func (s *Server) do(name string, body io.Reader) (any, error) {
	var q struct {
		Key   string            `json:"key"`
		Value json.RawMessage   `json:"value"`
		Lines []json.RawMessage `json:"lines"`
		URL   string            `json:"url"`
	}
	if err := json.NewDecoder(body).Decode(&q); err != nil {
		return nil, errors.New("that request didn't make sense, or was too big")
	}
	if strings.HasPrefix(name, "log") || name == "load" || name == "save" {
		if !logName.MatchString(q.Key) {
			return nil, errors.New("that name can't be used")
		}
	}
	ok := map[string]bool{"ok": true}
	switch name {
	case "start":
		s.mu.Lock()
		l := s.link
		s.link = ""
		s.mu.Unlock()
		return map[string]any{"info": s.Info, "link": l, "stay": s.Stay}, nil
	case "load":
		b, err := s.S.Read("kv:" + q.Key)
		if errors.Is(err, store.ErrNone) {
			return nil, nil
		}
		return json.RawMessage(b), err
	case "save":
		return ok, s.S.Write("kv:"+q.Key, q.Value)
	case "log": // [[...],[...]]: each record holds the lines saved together
		rs, err := s.S.Log(q.Key)
		out := make([]json.RawMessage, len(rs))
		for i, r := range rs {
			out[i] = r
		}
		return out, err
	case "log-add":
		b, _ := json.Marshal(q.Lines)
		return ok, s.S.Append(q.Key, b)
	case "log-forget":
		s.S.Forget(q.Key)
		return ok, nil
	case "matrix": // the window is about to send somebody to their Matrix server's own page
		if len(q.Key) < 20 || len(q.Key) > 64 {
			return nil, errors.New("that name can't be used")
		}
		s.mu.Lock()
		s.waiting, s.until = q.Key, time.Now().Add(15*time.Minute)
		s.mu.Unlock()
		return ok, nil
	case "say": // what a copy with no window has to report
		fmt.Println(time.Now().Format("15:04"), strings.Join(strings.Fields(q.Key), " "))
		return ok, nil
	case "open":
		return ok, s.Open(q.URL)
	case "link":
		s.Link(q.URL)
		if s.Alone() > 0 && s.Show != nil {
			s.Show()
		}
		return ok, nil
	case "show":
		if s.Show != nil {
			s.Show()
		}
		return ok, nil
	}
	return nil, errors.New("there's no such command")
}

func (s *Server) window(w http.ResponseWriter, r *http.Request) {
	c, err := ws.Upgrade(w, r)
	if err != nil {
		return
	}
	p := &page{c: c, pipes: map[string]net.Conn{}, tags: map[string]bool{}}
	s.mu.Lock()
	s.pages[p] = true
	s.mu.Unlock()
	done := make(chan bool)
	go func() {
		t := time.NewTicker(25 * time.Second)
		defer t.Stop()
		for {
			select {
			case <-done:
				return
			case <-t.C:
				if c.Ping() != nil {
					c.Close()
				}
			}
		}
	}()
	for {
		b, err := c.Read()
		if err != nil {
			break
		}
		var n note
		if json.Unmarshal(b, &n) == nil {
			if strings.HasPrefix(n.Op, "bot.") {
				s.bots.hear(p, n)
				continue
			}
			p.hear(n, s.lan, s.games)
		}
	}
	close(done)
	p.close()
	s.games.Want(p, false)
	s.bots.gone(p)
	s.mu.Lock()
	delete(s.pages, p)
	s.left = time.Now()
	s.mu.Unlock()
}
