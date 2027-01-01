package web

import (
	"encoding/json"
	"io"
	"net/http"
	"strconv"
	"strings"
	"sync"
	"time"
)

// Bots lets other programs on this computer be bots, with plain HTTP. Every bot has its own key, and the window decides
// what it may do: this only carries questions and answers between the two.
type Bots struct {
	mu      sync.Mutex
	owner   *page             // the window that answers
	keys    map[string]string // key to bot
	streams map[chan string]string
	asks    map[string]chan note
	n       int
}

func newBots() *Bots {
	return &Bots{keys: map[string]string{}, streams: map[chan string]string{}, asks: map[string]chan note{}}
}

// who finds the bot a request comes from.
func (b *Bots) who(r *http.Request) (string, *page) {
	k, ok := strings.CutPrefix(r.Header.Get("Authorization"), "Bearer ")
	b.mu.Lock()
	defer b.mu.Unlock()
	found := ""
	if ok && len(k) >= 32 {
		for x, id := range b.keys {
			if same(k, x) {
				found = id
			}
		}
	}
	return found, b.owner
}

// hear takes what the window says about bots.
func (b *Bots) hear(p *page, n note) {
	b.mu.Lock()
	defer b.mu.Unlock()
	switch n.Op {
	case "bot.keys": // the window that said so last is the one that answers
		k := map[string]string{}
		if json.Unmarshal([]byte(n.Data), &k) != nil {
			return
		}
		b.owner, b.keys = p, k
		ids := map[string]bool{}
		for _, id := range k {
			ids[id] = true
		}
		for c, id := range b.streams {
			if !ids[id] {
				close(c)
				delete(b.streams, c)
			}
		}
		go b.here(p)
	case "bot.event":
		if p != b.owner {
			return
		}
		for c, id := range b.streams {
			if id == n.Tag {
				select {
				case c <- n.Data:
				default: // it isn't reading, so it misses this one
				}
			}
		}
	case "bot.done":
		if c := b.asks[n.ID]; c != nil && p == b.owner {
			delete(b.asks, n.ID)
			c <- n
		}
	}
}

// here tells the window which bots are listening.
func (b *Bots) here(p *page) {
	b.mu.Lock()
	on := map[string]bool{}
	for _, id := range b.streams {
		on[id] = true
	}
	b.mu.Unlock()
	j, _ := json.Marshal(on)
	p.tell(note{Op: "bot.here", Data: string(j)})
}

func (b *Bots) gone(p *page) {
	b.mu.Lock()
	defer b.mu.Unlock()
	if b.owner != p {
		return
	}
	b.owner = nil
	for id, c := range b.asks {
		delete(b.asks, id)
		c <- note{Error: "Thistledown's window was shut.", Port: http.StatusServiceUnavailable}
	}
}

func (b *Bots) serve(w http.ResponseWriter, r *http.Request) {
	h := w.Header()
	h.Set("Content-Type", "application/json")
	no := func(code int, why string) {
		w.WriteHeader(code)
		json.NewEncoder(w).Encode(map[string]string{"error": why})
	}
	if r.Header.Get("Origin") != "" { // programs don't send this, websites do
		no(http.StatusForbidden, "Websites can't be bots.")
		return
	}
	id, p := b.who(r)
	if id == "" {
		if p == nil {
			no(http.StatusServiceUnavailable, "Thistledown's window isn't open.")
			return
		}
		no(http.StatusUnauthorized, "That key isn't one of Thistledown's bots. Send it as: Authorization: Bearer KEY")
		return
	}
	do := strings.Trim(strings.TrimPrefix(r.URL.Path, "/bot"), "/")
	if do == "events" {
		b.events(w, r, id)
		return
	}
	if p == nil {
		no(http.StatusServiceUnavailable, "Thistledown's window isn't open.")
		return
	}
	body := []byte("{}")
	if r.Method == "POST" {
		x, err := io.ReadAll(http.MaxBytesReader(w, r.Body, 64<<10))
		if err != nil || !json.Valid(x) {
			no(http.StatusBadRequest, "The body should be JSON, up to 64 kB.")
			return
		}
		body = x
	} else if do != "" {
		no(http.StatusMethodNotAllowed, "Use POST for that.")
		return
	}
	c := make(chan note, 1)
	b.mu.Lock()
	b.n++
	ask := strconv.Itoa(b.n)
	b.asks[ask] = c
	b.mu.Unlock()
	p.tell(note{Op: "bot.do", ID: ask, Tag: id, Line: do, Data: string(body)})
	select {
	case n := <-c:
		if n.Error != "" {
			if n.Port < 400 || n.Port > 599 {
				n.Port = http.StatusBadRequest
			}
			no(n.Port, n.Error)
			return
		}
		io.WriteString(w, n.Data+"\n")
	case <-time.After(20 * time.Second):
		b.mu.Lock()
		delete(b.asks, ask)
		b.mu.Unlock()
		no(http.StatusGatewayTimeout, "Thistledown didn't answer in time.")
	case <-r.Context().Done():
		b.mu.Lock()
		delete(b.asks, ask)
		b.mu.Unlock()
	}
}

// events is one long answer: a line of JSON for each thing that happens, and an empty line now and then to show it's alive.
func (b *Bots) events(w http.ResponseWriter, r *http.Request, id string) {
	c := make(chan string, 256)
	b.mu.Lock()
	n := 0
	for _, x := range b.streams {
		if x == id {
			n++
		}
	}
	if n >= 5 {
		b.mu.Unlock()
		w.WriteHeader(http.StatusTooManyRequests)
		json.NewEncoder(w).Encode(map[string]string{"error": "This bot is listening five times already."})
		return
	}
	b.streams[c] = id
	p := b.owner
	b.mu.Unlock()
	if p != nil {
		go b.here(p)
	}
	defer func() {
		b.mu.Lock()
		delete(b.streams, c)
		p := b.owner
		b.mu.Unlock()
		if p != nil {
			go b.here(p)
		}
	}()
	w.Header().Set("Content-Type", "application/x-ndjson")
	f, _ := w.(http.Flusher)
	put := func(s string) bool {
		_, err := io.WriteString(w, s+"\n")
		if f != nil {
			f.Flush()
		}
		return err == nil
	}
	if !put(`{"type":"ready"}`) {
		return
	}
	t := time.NewTicker(20 * time.Second)
	defer t.Stop()
	for {
		select {
		case s, ok := <-c:
			if !ok || !put(s) {
				return
			}
		case <-t.C:
			if !put("") {
				return
			}
		case <-r.Context().Done():
			return
		}
	}
}
