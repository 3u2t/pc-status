Set sh = CreateObject("WScript.Shell")
root = CreateObject("Scripting.FileSystemObject").GetParentFolderName(WScript.ScriptFullName)
sh.CurrentDirectory = root
Do
  sh.Run "node.exe """ & root & "\pc-agent.js""", 0, True
  WScript.Sleep 5000
Loop
