package web

import (
	"bufio"
	"crypto/tls"
	"crypto/x509"
	"encoding/json"
	"errors"
	"net"
	"strconv"
	"strings"
	"sync"
	"time"
	"unicode/utf8"

	"github.com/Edx-X11/Thistledown/internal/ws"
)

// note is one message between the page and this program, in either direction.
type note struct {
	Op    string   `json:"op"`
	ID    string   `json:"id,omitempty"`
	Host  string   `json:"host,omitempty"`
	Port  int      `json:"port,omitempty"`
	TLS   bool     `json:"tls,omitempty"`
	Any   bool     `json:"any,omitempty"` // take a certificate nobody vouches for
	Line  string   `json:"line,omitempty"`
	Error string   `json:"error,omitempty"`
	Tag   string   `json:"tag,omitempty"`
	Tags  []string `json:"tags,omitempty"`
	Data  string   `json:"data,omitempty"`
}

// page is one open window: its socket, the IRC servers it talks to, and the groups it listens for on this network.
type page struct {
	c     *ws.Conn
	mu    sync.Mutex
	pipes map[string]net.Conn
	tags  map[string]bool
	again chan bool // looks at the music straight away
	stop  chan bool // ends the look at what's running
}

func (p *page) tell(n note) {
	b, _ := json.Marshal(n)
	if p.c.Write(b) != nil {
		p.c.Close()
	}
}

func (p *page) hear(n note, lan *Lan, games *Games) {
	switch n.Op {
	case "activity.watch":
		p.watch(n.Data, games)
	case "music.do":
		go func() {
			control(n.Data)
			time.Sleep(700 * time.Millisecond) // players take a moment
			p.mu.Lock()
			again := p.again
			p.mu.Unlock()
			select {
			case again <- true:
			default:
			}
		}()
	case "server.ask":
		go func() {
			var q struct {
				Kind    string `json:"kind"`
				Address string `json:"address"`
				Own     bool   `json:"own"`
			}
			if json.Unmarshal([]byte(n.Data), &q) != nil {
				return
			}
			b, _ := json.Marshal(askServer(q.Kind, q.Address, q.Own))
			p.tell(note{Op: "server", ID: n.ID, Data: string(b)})
		}()
	case "irc.open":
		go p.dial(n)
	case "irc.line":
		p.mu.Lock()
		c := p.pipes[n.ID]
		p.mu.Unlock()
		if c == nil || strings.ContainsAny(n.Line, "\r\n\x00") { // one line is one command, never two
			return
		}
		c.SetWriteDeadline(time.Now().Add(20 * time.Second))
		if _, err := c.Write([]byte(n.Line + "\r\n")); err != nil {
			c.Close()
		}
	case "irc.close":
		p.mu.Lock()
		c := p.pipes[n.ID]
		p.mu.Unlock()
		if c != nil {
			c.Close()
		}
	case "lan.tags":
		t := map[string]bool{}
		for _, x := range n.Tags {
			t[x] = true
		}
		p.mu.Lock()
		p.tags = t
		p.mu.Unlock()
	case "lan.say":
		lan.Say(n.Tag, n.Data)
	}
}

func (p *page) dial(n note) {
	fail := func(err error) { p.tell(note{Op: "irc.closed", ID: n.ID, Error: plain(err)}) }
	if n.Port < 1 || n.Port > 65535 || n.Host == "" {
		fail(errors.New("that isn't a server address"))
		return
	}
	d := &net.Dialer{Timeout: 20 * time.Second, KeepAlive: 30 * time.Second}
	at := net.JoinHostPort(n.Host, strconv.Itoa(n.Port))
	var c net.Conn
	var err error
	if n.TLS {
		c, err = tls.DialWithDialer(d, "tcp", at, &tls.Config{ServerName: n.Host, MinVersion: tls.VersionTLS12, InsecureSkipVerify: n.Any})
	} else {
		c, err = d.Dial("tcp", at)
	}
	if err != nil {
		fail(err)
		return
	}
	p.mu.Lock()
	if p.pipes == nil { // the window closed while we were connecting
		p.mu.Unlock()
		c.Close()
		return
	}
	if old := p.pipes[n.ID]; old != nil {
		old.Close()
	}
	p.pipes[n.ID] = c
	p.mu.Unlock()
	p.tell(note{Op: "irc.opened", ID: n.ID})
	s := bufio.NewScanner(c)
	s.Buffer(make([]byte, 4096), 64<<10)
	for {
		c.SetReadDeadline(time.Now().Add(5 * time.Minute)) // the page pings far more often than this
		if !s.Scan() {
			break
		}
		if t := strings.TrimRight(s.Text(), "\r"); t != "" {
			p.tell(note{Op: "irc.line", ID: n.ID, Line: readable(t)})
		}
	}
	c.Close()
	p.mu.Lock()
	mine := p.pipes[n.ID] == c
	if mine {
		delete(p.pipes, n.ID)
	}
	p.mu.Unlock()
	if mine {
		e := ""
		if err := s.Err(); err != nil && !errors.Is(err, net.ErrClosed) {
			e = plain(err)
		}
		p.tell(note{Op: "irc.closed", ID: n.ID, Error: e})
	}
}

func (p *page) close() {
	p.c.Close()
	p.mu.Lock()
	all := p.pipes
	p.pipes = nil
	if p.stop != nil {
		close(p.stop)
		p.stop = nil
	}
	p.mu.Unlock()
	for _, c := range all {
		c.Close()
	}
}

// readable reads old clients' Latin-1 as what it was meant to be.
func readable(s string) string {
	if utf8.ValidString(s) {
		return s
	}
	r := make([]rune, len(s))
	for i := 0; i < len(s); i++ {
		r[i] = rune(s[i])
	}
	return string(r)
}

func plain(err error) string {
	var dns *net.DNSError
	var who x509.UnknownAuthorityError
	var name x509.HostnameError
	var bad x509.CertificateInvalidError
	var hdr tls.RecordHeaderError
	var ne net.Error
	switch {
	case errors.As(err, &dns):
		return "There's no server with that name, or this device is offline."
	case errors.As(err, &who), errors.As(err, &name), errors.As(err, &bad):
		return "The server's certificate can't be trusted, so nothing was sent. If it's your own server, you can allow it in the network's settings."
	case errors.As(err, &hdr):
		return "That port doesn't use TLS. Secure IRC is usually on port 6697."
	case errors.As(err, &ne) && ne.Timeout():
		return "The server didn't answer in time."
	case strings.Contains(err.Error(), "refused"):
		return "The server refused the connection. Check the port."
	}
	return sentence(err.Error())
}
