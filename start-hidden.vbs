' Starts Local Launcher in the background (no console window) and opens the dashboard.
Set sh = CreateObject("WScript.Shell")
dir = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = dir
sh.Run "cmd /c node server.js", 0, False
WScript.Sleep 1500
sh.Run "http://localhost:5000"
