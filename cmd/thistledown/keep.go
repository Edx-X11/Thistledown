package main

import (
	"errors"
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"time"

	"github.com/Edx-X11/Thistledown/internal/web"
)

// keep runs the app in a browser with no window, for a spare computer or a home server. If the browser stops, it's
// started again.
func keep(s *web.Server, dir string, stop chan os.Signal) error {
	bs := appBrowsers()
	if b := os.Getenv("THISTLEDOWN_BROWSER"); b != "" {
		bs = []string{b}
	}
	if len(bs) == 0 {
		return errors.New("staying on needs Chrome, Chromium, Edge or Brave on this computer")
	}
	fmt.Println("Thistledown stays on until you press Ctrl and C. Everything is kept in " + dir)
	for quick := 0; ; {
		args := []string{"--headless=new", "--user-data-dir=" + filepath.Join(dir, "browser"), "--no-first-run", "--no-default-browser-check", "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-extensions", "--mute-audio"}
		if x := os.Getenv("THISTLEDOWN_BROWSER_ARGS"); x != "" {
			args = append(args, filepath.SplitList(x)...)
		}
		c := exec.Command(bs[0], append(args, s.URL())...)
		began := time.Now()
		if err := c.Start(); err != nil {
			return err
		}
		done := make(chan error, 1)
		go func() { done <- c.Wait() }()
		select {
		case <-stop:
			c.Process.Kill()
			<-done
			return nil
		case <-done:
		}
		if quick++; time.Since(began) > time.Minute {
			quick = 0
		}
		if quick > 5 {
			return errors.New("the browser keeps stopping straight away. Does " + bs[0] + " open by itself?")
		}
		fmt.Println("The browser stopped. Starting it again")
		select {
		case <-stop:
			return nil
		case <-time.After(5 * time.Second):
		}
	}
}
