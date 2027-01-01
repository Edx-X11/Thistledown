// Thistledown for computers. It serves the app to this device only and opens it in a window.
package main

import (
	"encoding/json"
	"errors"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"slices"
	"strings"
	"syscall"
	"time"

	"github.com/Edx-X11/Thistledown/internal/keyring"
	"github.com/Edx-X11/Thistledown/internal/store"
	"github.com/Edx-X11/Thistledown/internal/web"
)

var version = "dev"

// isLink reports whether a is an invite, friend code or badge, as a web link or a thistledown: one.
func isLink(a string) bool {
	l := strings.ToLower(a)
	return strings.HasPrefix(l, "thistledown:") || strings.HasPrefix(l, "https://") && (strings.Contains(l, "#join/") || strings.Contains(l, "#friend/") || strings.Contains(l, "#badge/"))
}

const help = `Thistledown %s

  thistledown                open the app
  thistledown --tab          open it as an ordinary browser tab
  thistledown --serve        don't open anything, just print its address
  thistledown --folder X     keep everything in folder X (another folder is another person)
  thistledown --stay INVITE  stay on with no window, and hold a space's messages and files for everyone.
                          --name X calls it something other than Keeper. Needs Chrome, Chromium, Edge or Brave
  thistledown LINK           open an invite or a friend code
  thistledown --version
`

type running struct {
	Address string `json:"address"`
	Token   string `json:"token"`
}

func folder() (string, error) {
	if d := os.Getenv("THISTLEDOWN_FOLDER"); d != "" {
		return filepath.Abs(d)
	}
	d, err := os.UserConfigDir()
	return filepath.Join(d, "Thistledown"), err
}

// tell passes a command to the Thistledown that's already open for this folder.
func tell(dir, cmd string, body any) error {
	b, err := os.ReadFile(filepath.Join(dir, "running.json"))
	if err != nil {
		return err
	}
	var r running
	if json.Unmarshal(b, &r) != nil || !strings.HasPrefix(r.Address, "127.0.0.1:") {
		return errors.New("not open")
	}
	j, _ := json.Marshal(body)
	q, err := http.NewRequest("POST", "http://"+r.Address+"/api/"+cmd, strings.NewReader(string(j)))
	if err != nil {
		return err
	}
	q.Header.Set("Content-Type", "application/json")
	q.Header.Set("Authorization", "Bearer "+r.Token)
	a, err := (&http.Client{Timeout: 5 * time.Second, Transport: &http.Transport{Proxy: nil}}).Do(q)
	if err != nil {
		return err
	}
	a.Body.Close()
	if a.StatusCode != 200 {
		return errors.New("it said no")
	}
	return nil
}

func main() {
	if err := run(os.Args[1:]); err != nil {
		complain(err)
		os.Exit(1)
	}
}

func run(args []string) error {
	serve, tab, stay, link, name := false, false, false, "", "Keeper"
	dir, err := folder()
	for i := 0; i < len(args); i++ {
		switch a := args[i]; {
		case a == "--serve":
			serve = true
		case a == "--tab":
			tab = true
		case a == "--stay":
			stay = true
		case a == "--name" && i+1 < len(args):
			i++
			name = args[i]
		case a == "--version":
			fmt.Println("Thistledown " + version)
			return nil
		case a == "--help" || a == "-h":
			fmt.Printf(help, version)
			return nil
		case a == "--folder" && i+1 < len(args):
			i++
			dir, err = filepath.Abs(args[i])
		case isLink(a):
			link = a
		case strings.HasPrefix(a, "-psn_"): // Finder adds this on some Macs
		default:
			return fmt.Errorf("%q isn't something Thistledown knows. Try --help", a)
		}
	}
	if err != nil {
		return err
	}
	if stay && os.Getenv("THISTLEDOWN_FOLDER") == "" && !slices.Contains(args, "--folder") {
		dir += " Keeper" // never by accident the same person as the one at the window
	}
	if link != "" && tell(dir, "link", map[string]string{"url": link}) == nil {
		return nil
	}
	if tell(dir, "show", map[string]string{}) == nil { // one at a time per folder
		return nil
	}
	key, where, err := keyring.Key(dir)
	if err != nil {
		return err
	}
	st, err := store.Open(dir, key)
	if err != nil {
		return err
	}
	s := web.New(st, web.Info{Version: version, Key: where})
	s.Open = open
	// the same address each time, so the browser remembers that the microphone and camera are allowed
	last := "127.0.0.1:0"
	if b, err := os.ReadFile(filepath.Join(dir, "address")); err == nil && strings.HasPrefix(string(b), "127.0.0.1:") {
		last = string(b)
	}
	if s.Start(last) != nil {
		if err := s.Start("127.0.0.1:0"); err != nil {
			return err
		}
	}
	os.WriteFile(filepath.Join(dir, "address"), []byte(s.Address()), 0o600)
	now := filepath.Join(dir, "running.json")
	b, _ := json.Marshal(running{s.Address(), s.Token})
	if err := os.WriteFile(now, b, 0o600); err != nil {
		return err
	}
	defer os.Remove(now)
	if stay {
		s.Stay = &web.Stay{Name: name, Join: link}
	} else if link != "" {
		s.Link(link)
	}
	s.Show = func() {
		if !serve {
			window(s.URL(), tab)
		}
	}
	stop := make(chan os.Signal, 1)
	signal.Notify(stop, os.Interrupt, syscall.SIGTERM)
	if stay {
		return keep(s, dir, stop)
	}
	if serve {
		fmt.Println(s.URL())
		<-stop
		return nil
	}
	if window(s.URL(), tab) != nil {
		fmt.Println("Open this in your browser: " + s.URL())
	}
	for { // stop once its window has been shut for a while
		select {
		case <-stop:
			return nil
		case <-time.After(5 * time.Second):
			if s.Alone() > 90*time.Second {
				return nil
			}
		}
	}
}
