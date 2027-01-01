// Package ws is the small part of WebSockets (RFC 6455) the app's page needs to talk to this program.
package ws

import (
	"bufio"
	"crypto/sha1"
	"encoding/base64"
	"encoding/binary"
	"errors"
	"io"
	"net"
	"net/http"
	"strings"
	"sync"
	"time"
)

const limit = 4 << 20

type Conn struct {
	c  net.Conn
	r  *bufio.Reader
	mu sync.Mutex
}

// Upgrade turns a request into a connection. Who may ask is the caller's business.
func Upgrade(w http.ResponseWriter, r *http.Request) (*Conn, error) {
	key := r.Header.Get("Sec-WebSocket-Key")
	if !strings.EqualFold(r.Header.Get("Upgrade"), "websocket") || r.Header.Get("Sec-WebSocket-Version") != "13" || key == "" {
		http.Error(w, "This address is for WebSockets.", http.StatusUpgradeRequired)
		return nil, errors.New("not a websocket")
	}
	h, ok := w.(http.Hijacker)
	if !ok {
		return nil, errors.New("can't take over this connection")
	}
	c, b, err := h.Hijack()
	if err != nil {
		return nil, err
	}
	c.SetDeadline(time.Time{})
	sum := sha1.Sum([]byte(key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"))
	_, err = io.WriteString(c, "HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: "+base64.StdEncoding.EncodeToString(sum[:])+"\r\n\r\n")
	if err != nil {
		c.Close()
		return nil, err
	}
	return &Conn{c: c, r: b.Reader}, nil
}

func (c *Conn) Close() { c.c.Close() }

// Read gives the next whole message, answering pings on the way.
func (c *Conn) Read() ([]byte, error) {
	var msg []byte
	for {
		c.c.SetReadDeadline(time.Now().Add(90 * time.Second))
		var h [2]byte
		if _, err := io.ReadFull(c.r, h[:]); err != nil {
			return nil, err
		}
		n := uint64(h[1] & 127)
		switch n {
		case 126:
			var x [2]byte
			if _, err := io.ReadFull(c.r, x[:]); err != nil {
				return nil, err
			}
			n = uint64(binary.BigEndian.Uint16(x[:]))
		case 127:
			var x [8]byte
			if _, err := io.ReadFull(c.r, x[:]); err != nil {
				return nil, err
			}
			n = binary.BigEndian.Uint64(x[:])
		}
		if h[1]&128 == 0 || n > limit || uint64(len(msg))+n > limit {
			return nil, errors.New("bad frame")
		}
		var mask [4]byte
		if _, err := io.ReadFull(c.r, mask[:]); err != nil {
			return nil, err
		}
		p := make([]byte, n)
		if _, err := io.ReadFull(c.r, p); err != nil {
			return nil, err
		}
		for i := range p {
			p[i] ^= mask[i&3]
		}
		switch h[0] & 15 {
		case 8:
			c.write(8, nil)
			return nil, io.EOF
		case 9:
			c.write(10, p)
			continue
		case 10:
			continue
		}
		msg = append(msg, p...)
		if h[0]&128 != 0 {
			return msg, nil
		}
	}
}

func (c *Conn) Write(b []byte) error { return c.write(1, b) }
func (c *Conn) Ping() error          { return c.write(9, nil) }

func (c *Conn) write(op byte, b []byte) error {
	h := []byte{128 | op}
	switch n := len(b); {
	case n < 126:
		h = append(h, byte(n))
	case n < 65536:
		h = binary.BigEndian.AppendUint16(append(h, 126), uint16(n))
	default:
		h = binary.BigEndian.AppendUint64(append(h, 127), uint64(n))
	}
	c.mu.Lock()
	defer c.mu.Unlock()
	c.c.SetWriteDeadline(time.Now().Add(20 * time.Second))
	_, err := c.c.Write(append(h, b...))
	return err
}
