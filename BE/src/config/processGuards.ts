// Set once, before any program is started; imported by every module that starts Git in a clone.
//
// Windows looks for a program in the working folder before PATH, and mining checks the files of a repository out there: a
// repository with a file named git.exe in its root had that file run by the server. This variable, which Windows itself
// defines for the purpose, leaves the working folder out of the search. Other systems never look there.
if (process.platform === "win32") process.env.NoDefaultCurrentDirectoryInExePath ??= "1";
