' Starts Circuit with no window on the desktop.
'
' The scheduled task used to run node.exe directly, which put a black console window on the
' screen for as long as Circuit ran. Closing that window - easy to do without knowing what it
' is - stops Circuit with result -1073741510, and the page fails with "Failed to fetch" until
' the watchdog brings it back up to five minutes later. Run through this script there is no
' window to close.
'
' It waits for Circuit to exit, so the task still shows Running while Circuit is up and the
' task's "ignore a second start" rule keeps working.
Dim sh, fso, root
Set sh = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
root = fso.GetParentFolderName(fso.GetParentFolderName(WScript.ScriptFullName))
sh.CurrentDirectory = root
WScript.Quit sh.Run("""C:\Program Files\nodejs\node.exe"" """ & root & "\node_modules\next\dist\bin\next"" start -p 3210", 0, True)
