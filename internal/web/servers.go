package web

import (
	"bytes"
	"context"
	"encoding/binary"
	"encoding/json"
	"errors"
	"io"
	"net"
	"strconv"
	"strings"
	"time"
)

// server is how a game server is doing.
type server struct {
	Up      bool   `json:"up"`
	Players int    `json:"players"`
	Max     int    `json:"max"`
	Version string `json:"version,omitempty"`
	Words   string `json:"words,omitempty"` // what it says about itself
	Map     string `json:"map,omitempty"`
	Icon    string `json:"icon,omitempty"`
	Ping    int64  `json:"ping"`
	Error   string `json:"error,omitempty"`
}

var gamePorts = map[string]int{"minecraft": 25565, "bedrock": 19132, "steam": 27015}

// askServer looks at one server. An address somebody else typed is only followed out onto the internet: without that, a
// stranger's profile could make this program knock on things inside your own network.
func askServer(kind, address string, own bool) (s server) {
	port, known := gamePorts[kind]
	if !known {
		s.Error = "That kind of server can't be checked."
		return s
	}
	host, given := address, false
	if h, p, err := net.SplitHostPort(address); err == nil {
		n, err := strconv.Atoi(p)
		if err != nil || n < 1 || n > 65535 {
			s.Error = "That isn't a port."
			return s
		}
		host, port, given = h, n, true
	}
	said := host // Minecraft tells the server which name was used
	ctx, stop := context.WithTimeout(context.Background(), 7*time.Second)
	defer stop()
	if kind == "minecraft" && !given && net.ParseIP(host) == nil {
		if _, l, err := net.DefaultResolver.LookupSRV(ctx, "minecraft", "tcp", host); err == nil && len(l) > 0 {
			host, port = strings.TrimSuffix(l[0].Target, "."), int(l[0].Port)
		}
	}
	ips, err := net.DefaultResolver.LookupIP(ctx, "ip", host)
	if err != nil || len(ips) == 0 {
		s.Error = "There's no server with that name."
		return s
	}
	ip := ips[0]
	for _, x := range ips {
		if x.To4() != nil {
			ip = x
			break
		}
	}
	if !own && (!public(ip) || port < 1024) {
		s.Error = "That address isn't on the internet."
		return s
	}
	network := "udp"
	if kind == "minecraft" {
		network = "tcp"
	}
	began := time.Now()
	c, err := (&net.Dialer{}).DialContext(ctx, network, net.JoinHostPort(ip.String(), strconv.Itoa(port))) // the address just checked, not the name again
	if err != nil {
		s.Error = "It didn't answer."
		return s
	}
	defer c.Close()
	c.SetDeadline(time.Now().Add(5 * time.Second))
	switch kind {
	case "minecraft":
		err = s.minecraft(c, said, port)
	case "bedrock":
		err = s.bedrock(c)
	case "steam":
		err = s.steam(c)
	}
	if err != nil {
		return server{Error: "It didn't answer."}
	}
	if s.Ping == 0 {
		s.Ping = time.Since(began).Milliseconds()
	}
	s.Up = true
	s.Players, s.Max = max(0, min(s.Players, 1e6)), max(0, min(s.Max, 1e6))
	return s
}

func public(ip net.IP) bool {
	if v4 := ip.To4(); v4 != nil && (v4[0] == 100 && v4[1]&192 == 64 || v4[0] == 0 || v4[0] >= 240 || v4[0] == 198 && v4[1]&254 == 18) {
		return false // carriers' own networks, testing and reserved ones
	}
	if len(ip) == net.IPv6len && ip.To4() == nil && ip[0] == 0 && ip[1] == 0x64 { // IPv4 in disguise
		return false
	}
	return ip.IsGlobalUnicast() && !ip.IsPrivate() && !ip.IsLoopback() && !ip.IsLinkLocalUnicast()
}

func varint(n int) []byte { return binary.AppendUvarint(nil, uint64(uint32(n))) }

type oneByte struct{ io.Reader }

func (o oneByte) ReadByte() (byte, error) {
	var b [1]byte
	_, err := io.ReadFull(o, b[:])
	return b[0], err
}

func (s *server) minecraft(c net.Conn, host string, port int) error {
	hi := append([]byte{0}, varint(-1)...)
	hi = append(append(hi, varint(len(host))...), host...)
	hi = append(binary.BigEndian.AppendUint16(hi, uint16(port)), 1)
	if _, err := c.Write(append(append(varint(len(hi)), hi...), 1, 0)); err != nil {
		return err
	}
	began := time.Now()
	r := oneByte{c}
	n, err := binary.ReadUvarint(r)
	if err != nil || n > 1<<20 {
		return errors.New("bad answer")
	}
	s.Ping = max(1, time.Since(began).Milliseconds())
	b := make([]byte, n)
	if _, err := io.ReadFull(c, b); err != nil {
		return err
	}
	q := bytes.NewReader(b)
	if id, err := binary.ReadUvarint(q); err != nil || id != 0 {
		return errors.New("bad answer")
	}
	l, err := binary.ReadUvarint(q)
	if err != nil || l > uint64(q.Len()) {
		return errors.New("bad answer")
	}
	j := b[len(b)-q.Len():][:l]
	var a struct {
		Version struct{ Name string }
		Players struct{ Online, Max int }
		Words   json.RawMessage `json:"description"`
		Icon    string          `json:"favicon"`
	}
	if err := json.Unmarshal(j, &a); err != nil {
		return err
	}
	var words any
	json.Unmarshal(a.Words, &words)
	s.Version, s.Players, s.Max, s.Words = clip(a.Version.Name, 40), a.Players.Online, a.Players.Max, clip(flat(words, 0), 160)
	if len(a.Icon) < 40000 {
		s.Icon = strings.ReplaceAll(a.Icon, "\n", "")
	}
	return nil
}

// flat takes the plain words out of Minecraft's styled text.
func flat(v any, deep int) string {
	if deep > 8 {
		return ""
	}
	switch v := v.(type) {
	case string:
		return v
	case []any:
		o := ""
		for _, x := range v {
			o += flat(x, deep+1)
		}
		return o
	case map[string]any:
		t, _ := v["text"].(string)
		return t + flat(v["extra"], deep+1)
	}
	return ""
}

func clip(s string, n int) string {
	var o []rune
	skip := false
	for _, r := range s {
		switch {
		case skip:
			skip = false
		case r == '§': // a colour code
			skip = true
		case r < 32 || r == 127:
			o = append(o, ' ')
		default:
			o = append(o, r)
		}
		if len(o) >= n {
			break
		}
	}
	return strings.Join(strings.Fields(string(o)), " ")
}

func (s *server) bedrock(c net.Conn) error {
	magic := []byte{0, 255, 255, 0, 254, 254, 254, 254, 253, 253, 253, 253, 18, 52, 86, 120}
	q := append(binary.BigEndian.AppendUint64([]byte{1}, 1), magic...)
	if _, err := c.Write(binary.BigEndian.AppendUint64(q, 2)); err != nil {
		return err
	}
	b := make([]byte, 2048)
	n, err := c.Read(b)
	if err != nil || n < 35 || b[0] != 0x1c {
		return errors.New("bad answer")
	}
	p := strings.Split(string(b[35:n]), ";") // MCPE;words;protocol;version;players;max;...
	if len(p) < 6 {
		return errors.New("bad answer")
	}
	s.Words, s.Version = clip(p[1], 160), clip(p[3], 40)
	s.Players, _ = strconv.Atoi(p[4])
	s.Max, _ = strconv.Atoi(p[5])
	return nil
}

// steam asks the way Steam's own server browser does (A2S_INFO).
func (s *server) steam(c net.Conn) error {
	ask := []byte("\xff\xff\xff\xffTSource Engine Query\x00")
	b := make([]byte, 4096)
	n := 0
	send := ask
	for i := 0; i < 3; i++ {
		if _, err := c.Write(send); err != nil {
			return err
		}
		var err error
		if n, err = c.Read(b); err != nil {
			return err
		}
		if n >= 9 && b[4] == 'A' { // it wants its number said back first
			send = append(append([]byte{}, ask...), b[5:9]...)
			continue
		}
		break
	}
	if n < 7 || b[4] != 'I' {
		return errors.New("bad answer")
	}
	r := b[6:n]
	text := func() string {
		i := bytes.IndexByte(r, 0)
		if i < 0 {
			r = nil
			return ""
		}
		t := string(r[:i])
		r = r[i+1:]
		return t
	}
	s.Words, s.Map = clip(text(), 160), clip(text(), 60)
	text()
	s.Version = clip(text(), 40) // the game
	if len(r) < 4 {
		return errors.New("bad answer")
	}
	s.Players, s.Max = int(r[2]), int(r[3])
	return nil
}
