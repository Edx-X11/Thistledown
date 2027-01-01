// A little IRC server and a little Nostr relay for the tests. fake IRCPORT RELAYPORT
package main

import (
	"bufio"
	"encoding/json"
	"fmt"
	"net"
	"net/http"
	"os"
	"strings"
	"sync"
	"time"

	"github.com/Edx-X11/Thistledown/internal/ws"
)

var mu sync.Mutex

type user struct {
	c    net.Conn
	nick string
	caps string
	in   map[string]bool
}

var users = map[*user]bool{}
var n int

func (u *user) say(f string, a ...any) { fmt.Fprintf(u.c, f+"\r\n", a...) }
func (u *user) mask() string           { return u.nick + "!u@test" }

func to(ch string, from *user, self bool, line string) {
	n++
	for u := range users {
		if (u.in[ch] || u.nick == ch || u == from) && (u != from || self && strings.Contains(u.caps, "echo-message")) {
			if strings.Contains(u.caps, "message-tags") {
				u.say("@time=%s;msgid=m%d%s", time.Now().UTC().Format("2006-01-02T15:04:05.000Z"), n, line)
			} else if i := strings.Index(line, " "); !strings.Contains(line, "TAGMSG") {
				u.say("%s", line[i+1:])
			}
		}
	}
}

func irc(c net.Conn) {
	u := &user{c: c, in: map[string]bool{}}
	s := bufio.NewScanner(c)
	defer func() {
		mu.Lock()
		delete(users, u)
		for x := range users {
			x.say(":%s QUIT :gone", u.mask())
		}
		mu.Unlock()
		c.Close()
	}()
	capping, ok := false, false
	welcome := func() {
		if u.nick == "" || capping || ok {
			return
		}
		ok = true
		users[u] = true
		u.say(":test 001 %s :Welcome to the test network", u.nick)
		u.say(":test 005 %s PREFIX=(qaohv)~&@%%+ CHANTYPES=# CASEMAPPING=rfc1459 CHANMODES=b,k,l,imnpst :are supported", u.nick)
		u.say(":test 422 %s :No MOTD", u.nick)
	}
	for s.Scan() {
		l, tags := s.Text(), ""
		if strings.HasPrefix(l, "@") {
			tags, l, _ = strings.Cut(l, " ")
			tags = ";" + tags[1:]
		}
		p := strings.SplitN(l, " ", 3)
		for len(p) < 3 {
			p = append(p, "")
		}
		mu.Lock()
		switch strings.ToUpper(p[0]) {
		case "CAP":
			switch p[1] {
			case "LS":
				capping = true
				u.say(":test CAP * LS :message-tags server-time echo-message multi-prefix sasl=PLAIN away-notify batch")
			case "REQ":
				u.caps = p[2]
				u.say(":test CAP * ACK %s", p[2])
			case "END":
				capping = false
				welcome()
			}
		case "AUTHENTICATE":
			if p[1] == "PLAIN" {
				u.say("AUTHENTICATE +")
			} else {
				u.say(":test 903 * :SASL successful %s", p[1])
			}
		case "NICK":
			taken := false
			for x := range users {
				taken = taken || x != u && strings.EqualFold(x.nick, p[1])
			}
			if taken {
				u.say(":test 433 * %s :Nickname is already in use", p[1])
				break
			}
			if ok {
				for x := range users {
					x.say(":%s NICK %s", u.mask(), p[1])
				}
			}
			u.nick = p[1]
			welcome()
		case "JOIN":
			u.in[p[1]] = true
			names := ""
			for x := range users {
				if x.in[p[1]] {
					x.say(":%s JOIN %s", u.mask(), p[1])
					names += " " + x.nick
				}
			}
			u.say(":test 332 %s %s :All about \x02testing\x02", u.nick, p[1])
			u.say(":test 353 %s = %s :@%s", u.nick, p[1], strings.TrimSpace(names))
			u.say(":test 366 %s %s :End", u.nick, p[1])
		case "PRIVMSG", "NOTICE", "TAGMSG":
			to(p[1], u, true, fmt.Sprintf("%s :%s %s %s %s", tags, u.mask(), p[0], p[1], p[2]))
		case "LIST":
			u.say(":test 322 %s #test 2 :All about testing", u.nick)
			u.say(":test 322 %s #big 900 :A big one", u.nick)
			u.say(":test 323 %s :End", u.nick)
		case "PING":
			u.say(":test PONG test %s", p[1])
		case "QUIT":
			mu.Unlock()
			return
		}
		mu.Unlock()
	}
}

type sub struct {
	c *ws.Conn
	t map[string]bool
}

func main() {
	l, err := net.Listen("tcp", "127.0.0.1:"+os.Args[1])
	if err != nil {
		panic(err)
	}
	go func() {
		for {
			if c, err := l.Accept(); err == nil {
				go irc(c)
			}
		}
	}()
	var rm sync.Mutex
	subs := map[*sub]bool{}
	panic(http.ListenAndServe("127.0.0.1:"+os.Args[2], http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		c, err := ws.Upgrade(w, r)
		if err != nil {
			return
		}
		s := &sub{c: c, t: map[string]bool{}}
		rm.Lock()
		subs[s] = true
		rm.Unlock()
		for {
			b, err := c.Read()
			if err != nil {
				break
			}
			var m []json.RawMessage
			json.Unmarshal(b, &m)
			rm.Lock()
			if string(m[0]) == `"REQ"` {
				var f struct {
					T []string `json:"#t"`
				}
				json.Unmarshal(m[2], &f)
				s.t = map[string]bool{}
				for _, t := range f.T {
					s.t[t] = true
				}
			} else if string(m[0]) == `"EVENT"` {
				var e struct{ Tags [][]string }
				json.Unmarshal(m[1], &e)
				for x := range subs {
					if x.t[e.Tags[0][1]] {
						x.c.Write([]byte(`["EVENT","edx",` + string(m[1]) + `]`))
					}
				}
			}
			rm.Unlock()
		}
		rm.Lock()
		delete(subs, s)
		rm.Unlock()
	})))
}
