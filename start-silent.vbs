' Auto-start only — starts the server silently, does NOT open the browser.
Set sh = CreateObject("WScript.Shell")
dir = "E:\Claude-Projects\MonarkIT\Local-Launcher"
sh.CurrentDirectory = dir
sh.Run "cmd /c node server.js", 0, False
