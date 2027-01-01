package web

import (
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/Edx-X11/Thistledown/internal/store"
)

// Any website can send requests to this address, so it has to turn strangers away.
func TestStrangers(t *testing.T) {
	st, _ := store.Open(t.TempDir(), make([]byte, 32))
	s := New(st, Info{})
	if err := s.Start("127.0.0.1:0"); err != nil {
		t.Fatal(err)
	}
	ask := func(method, path string, change func(*http.Request)) int {
		q, _ := http.NewRequest(method, "http://"+s.Address()+path, strings.NewReader(`{"key":"me"}`))
		q.Header.Set("Content-Type", "application/json")
		q.Header.Set("Authorization", "Bearer "+s.Token)
		change(q)
		r, err := http.DefaultTransport.RoundTrip(q)
		if err != nil {
			t.Fatal(err)
		}
		io.Copy(io.Discard, r.Body)
		r.Body.Close()
		return r.StatusCode
	}
	no := func(q *http.Request) {}
	for name, c := range map[string]struct {
		got, want int
	}{
		"the app itself":     {ask("POST", "/api/load", no), 200},
		"no token":           {ask("POST", "/api/load", func(q *http.Request) { q.Header.Del("Authorization") }), 403},
		"wrong token":        {ask("POST", "/api/load", func(q *http.Request) { q.Header.Set("Authorization", "Bearer x") }), 403},
		"another website":    {ask("POST", "/api/load", func(q *http.Request) { q.Header.Set("Origin", "https://evil.example") }), 403},
		"a borrowed name":    {ask("POST", "/api/load", func(q *http.Request) { q.Host = "evil.example" }), 403},
		"a plain form":       {ask("POST", "/api/load", func(q *http.Request) { q.Header.Set("Content-Type", "text/plain") }), 405},
		"an old link":        {ask("GET", "/?k=nope", no), 403},
		"a socket, no token": {ask("GET", "/ws", func(q *http.Request) { q.Header.Del("Authorization") }), 403},
		"a bot, no window":   {ask("GET", "/bot", no), 503},
		"a website as a bot": {ask("GET", "/bot/events", func(q *http.Request) { q.Header.Set("Origin", "https://evil.example") }), 403},
		"a bot elsewhere":    {ask("GET", "/bot", func(q *http.Request) { q.Host = "evil.example" }), 403},
		"a way out":          {ask("PUT", "/blob/../../x/1", no), 405},
	} {
		if c.got != c.want {
			t.Errorf("%s: got %d, wanted %d", name, c.got, c.want)
		}
	}
}
