package web

import (
	"encoding/json"
	"net"
	"sync"
	"time"
)

// Lan passes sealed notes around the local network, so people under one roof find each other with no internet at all.
// Everything in them is encrypted by the page; this only carries it.
type Lan struct {
	mu    sync.Mutex
	outs  []*net.UDPConn
	at    time.Time
	heard func(tag, data string)
}

var group = &net.UDPAddr{IP: net.IPv4(239, 69, 68, 88), Port: 46988}

const biggest = 60000

type packet struct {
	T string `json:"t"`
	D string `json:"d"`
}

func NewLan(heard func(tag, data string)) *Lan {
	l := &Lan{heard: heard}
	got := false
	ifs, _ := net.Interfaces()
	for i := range ifs {
		if ifs[i].Flags&net.FlagUp == 0 || ifs[i].Flags&net.FlagMulticast == 0 && ifs[i].Flags&net.FlagLoopback == 0 {
			continue
		}
		if c, err := net.ListenMulticastUDP("udp4", &ifs[i], group); err == nil {
			got = true
			go l.listen(c)
		}
	}
	if !got {
		if c, err := net.ListenMulticastUDP("udp4", nil, group); err == nil {
			go l.listen(c)
		}
	}
	return l
}

func (l *Lan) listen(c *net.UDPConn) {
	c.SetReadBuffer(1 << 20)
	b := make([]byte, 65536)
	for {
		n, _, err := c.ReadFromUDP(b)
		if err != nil {
			return
		}
		var p packet
		if json.Unmarshal(b[:n], &p) == nil && len(p.T) == 40 && p.D != "" {
			l.heard(p.T, p.D)
		}
	}
}

// Say sends from every network this device is on. They're looked up again now and then, since laptops move.
func (l *Lan) Say(tag, data string) {
	if len(tag) != 40 || len(data) > biggest {
		return
	}
	b, _ := json.Marshal(packet{tag, data})
	l.mu.Lock()
	defer l.mu.Unlock()
	if time.Since(l.at) > time.Minute {
		for _, c := range l.outs {
			c.Close()
		}
		l.outs, l.at = nil, time.Now()
		as, _ := net.InterfaceAddrs()
		for _, a := range as {
			if ip, ok := a.(*net.IPNet); ok && ip.IP.To4() != nil {
				if c, err := net.DialUDP("udp4", &net.UDPAddr{IP: ip.IP}, group); err == nil {
					l.outs = append(l.outs, c)
				}
			}
		}
		if len(l.outs) == 0 { // Android doesn't tell apps about its networks, but sends from the right one by itself
			if c, err := net.DialUDP("udp4", nil, group); err == nil {
				l.outs = append(l.outs, c)
			}
		}
	}
	for _, c := range l.outs {
		c.Write(b)
	}
}
