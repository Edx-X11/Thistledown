package main

import (
	"errors"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
)

// window opens the app as its own window in a browser that can do that, or else as a tab. The browser brings WebRTC,
// which voice, video and peer-to-peer need, and keeps it up to date.
func window(u string, tab bool) error {
	if !tab {
		for _, b := range appBrowsers() {
			if exec.Command(b, "--app="+u).Start() == nil {
				return nil
			}
		}
	}
	return open(u)
}

func appBrowsers() (out []string) {
	var try []string
	switch runtime.GOOS {
	case "darwin":
		h, _ := os.UserHomeDir()
		for _, n := range []string{"Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium", "Vivaldi"} {
			for _, d := range []string{"/Applications", filepath.Join(h, "Applications")} {
				try = append(try, filepath.Join(d, n+".app/Contents/MacOS", n))
			}
		}
	case "windows":
		for _, v := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
			if d := os.Getenv(v); d != "" {
				try = append(try, filepath.Join(d, `Microsoft\Edge\Application\msedge.exe`), filepath.Join(d, `Google\Chrome\Application\chrome.exe`), filepath.Join(d, `BraveSoftware\Brave-Browser\Application\brave.exe`))
			}
		}
	default:
		for _, n := range []string{"chromium", "chromium-browser", "google-chrome", "google-chrome-stable", "brave-browser", "brave", "microsoft-edge", "vivaldi", "chrome"} {
			if p, err := exec.LookPath(n); err == nil {
				out = append(out, p)
			}
		}
		return out
	}
	for _, p := range try {
		if _, err := os.Stat(p); err == nil {
			out = append(out, p)
		}
	}
	return out
}

// open shows a web link in the usual browser.
func open(u string) error {
	low := strings.ToLower(u)
	if !strings.HasPrefix(low, "https://") && !strings.HasPrefix(low, "http://") {
		return errors.New("only web links open from here")
	}
	var c *exec.Cmd
	switch runtime.GOOS {
	case "darwin":
		c = exec.Command("/usr/bin/open", u)
	case "windows":
		c = exec.Command(filepath.Join(os.Getenv("SystemRoot"), "System32", "rundll32.exe"), "url.dll,FileProtocolHandler", u)
	default:
		c = exec.Command("xdg-open", u)
	}
	if err := c.Start(); err != nil {
		return errors.New("the browser couldn't be opened")
	}
	go c.Wait()
	return nil
}
