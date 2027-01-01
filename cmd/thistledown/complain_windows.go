package main

import (
	"fmt"
	"os"
	"syscall"
	"unsafe"
)

// complain says what went wrong: in the terminal, or in a box when there's no terminal to say it in.
func complain(err error) {
	if _, e := fmt.Fprintln(os.Stderr, "Thistledown: "+err.Error()); e == nil {
		return
	}
	t, _ := syscall.UTF16PtrFromString("Thistledown")
	m, _ := syscall.UTF16PtrFromString(err.Error())
	syscall.NewLazyDLL("user32.dll").NewProc("MessageBoxW").Call(0, uintptr(unsafe.Pointer(m)), uintptr(unsafe.Pointer(t)), 0x10)
}
