//go:build !windows

package web

import "testing"

func TestSongs(t *testing.T) {
	a := macSong("Spotify\tFields of Gold\tThe Singer\tOld Songs\t61,5\t240000\tspotify:track:4uLU6hMCjMI75M1A2tKUQC\thttps://i.scdn.co/image/ab67616d0000b273aa\n")
	if a.Title != "Fields of Gold" || a.URL != "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC" || a.End-a.Start != 240000 || a.Art == "" {
		t.Errorf("%+v", a)
	}
	if b := macSong("Music\tA\tB\tC\t10.0\t200.5\t1234\n"); b.End-b.Start != 200500 || b.URL != "" || b.Player != "Music" {
		t.Errorf("%+v", b)
	}
	l := linuxSong("Paused\tvlc\tX\tY\tZ\t1\t2\t\t\t\nPlaying\tspotify\tLoch\tTwo\tThree\t30000000\t180000000\t/com/spotify/track/4uLU6hMCjMI75M1A2tKUQC\t\t\n")
	if l.Title != "Loch" || l.Player != "Spotify" || l.End-l.Start != 180000 || l.URL == "" {
		t.Errorf("%+v", l)
	}
	if !l.same(l) || l.same(song{}) || (linuxSong("")) != (song{}) {
		t.Error("same")
	}
	if cover("https://evil.example/x") != "" || cover("file:///etc/passwd") != "" {
		t.Error("covers only come from Spotify")
	}
}
