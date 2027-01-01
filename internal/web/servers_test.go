package web

import (
	"bytes"
	"encoding/binary"
	"fmt"
	"net"
	"testing"
)

func TestServers(t *testing.T) {
	l, _ := net.Listen("tcp", "127.0.0.1:0")
	defer l.Close()
	go func() {
		for {
			c, err := l.Accept()
			if err != nil {
				return
			}
			b := make([]byte, 512)
			c.Read(b)
			j := `{"version":{"name":"1.21.4"},"players":{"online":7,"max":40},"description":{"text":"§aLoch ","extra":[{"text":"Craft\n"},"!"]}}`
			p := append(append([]byte{0}, varint(len(j))...), j...)
			c.Write(append(varint(len(p)), p...))
			c.Close()
		}
	}()
	s := askServer("minecraft", l.Addr().String(), true)
	if !s.Up || s.Players != 7 || s.Max != 40 || s.Version != "1.21.4" || s.Words != "Loch Craft !" {
		t.Errorf("minecraft %+v", s)
	}
	if s := askServer("minecraft", l.Addr().String(), false); s.Up || s.Error == "" {
		t.Error("somebody else's address reached this computer")
	}
	u, _ := net.ListenPacket("udp", "127.0.0.1:0")
	defer u.Close()
	go func() {
		b := make([]byte, 512)
		for {
			n, a, err := u.ReadFrom(b)
			switch {
			case err != nil:
				return
			case b[0] == 1:
				m := "MCPE;Bedrock loch;1;1.21;3;10;x"
				u.WriteTo(append(append(append([]byte{0x1c}, make([]byte, 32)...), binary.BigEndian.AppendUint16(nil, uint16(len(m)))...), m...), a)
			case !bytes.HasSuffix(b[:n], []byte("\x01\x02\x03\x04")):
				u.WriteTo([]byte("\xff\xff\xff\xffA\x01\x02\x03\x04"), a)
			default:
				u.WriteTo([]byte("\xff\xff\xff\xffI\x11Loch DM\x00de_loch\x00csgo\x00Counter-Strike 2\x00\x00\x00\x05\x10\x00dl\x00\x01"), a)
			}
		}
	}()
	if s := askServer("bedrock", u.LocalAddr().String(), true); !s.Up || s.Players != 3 || s.Max != 10 || s.Words != "Bedrock loch" {
		t.Errorf("bedrock %+v", s)
	}
	if s := askServer("steam", u.LocalAddr().String(), true); !s.Up || s.Players != 5 || s.Max != 16 || s.Map != "de_loch" || s.Version != "Counter-Strike 2" {
		t.Errorf("steam %+v", s)
	}
	for a, want := range map[string]bool{"8.8.8.8": true, "10.1.2.3": false, "192.168.0.1": false, "127.0.0.1": false, "169.254.1.1": false, "100.64.0.1": false, "::1": false, "fd00::1": false, "::ffff:10.0.0.1": false, "64:ff9b::a00:1": false, "0.0.0.0": false, "2606:4700::1111": true} {
		if public(net.ParseIP(a)) != want {
			t.Error(fmt.Sprintf("%s public: %v", a, !want))
		}
	}
}
