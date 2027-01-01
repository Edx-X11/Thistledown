package web

import "testing"

func TestMatch(t *testing.T) {
	run := []process{
		named("/usr/bin/bash", "bash -c run /games/Terraria.exe ~/marshintine"),
		named(`Z:\home\me\steamapps\common\VRChat\VRChat.exe`, `Z:\home\me\VRChat.exe --no-vr`),
		named("/usr/lib/jvm/bin/java", "java -cp x net.minecraft.client.main.Main"),
		named("/Applications/Visual Studio Code.app/Contents/MacOS/Electron", "/Applications/Visual Studio Code.app/Contents/MacOS/Electron marshintine"),
		named("/Applications/Unity Hub.app/Contents/MacOS/Unity Hub", "Unity Hub"),
	}
	for want, found := range map[string]bool{
		"VRChat.exe": true, "java~net.minecraft": true, "electron~visual studio code.app": true, "Unity Hub": true, "bash": true,
		"Terraria": false, "java~marshintine": false, "Unity": false, "Steam": false, "~marshintine": true,
	} {
		if got := match([]string{want}, run); (got == want) != found {
			t.Errorf("%s: got %q", want, got)
		}
	}
	if got := match([]string{"java~net.minecraft", "VRChat.exe"}, run); got != "java~net.minecraft" {
		t.Error("the list's order should count")
	}
}
