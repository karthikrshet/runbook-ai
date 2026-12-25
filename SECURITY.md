# Security

## Report a hole

A hole is a command that RunbookAI calls harmless, and that changes something, starts a hidden program or shows a password. Or a way for a model to run something without a yes.

Please report it in private: open the **Security** tab of this repository and choose **Report a vulnerability** ([direct link](https://github.com/karthikrshet/runbook-ai/security/advisories/new)). Say which command it is, and what it does. Only the maintainer can read it. If you do not see that button, open an issue that only says that you found a hole, without the command. Only the newest version gets fixes.

If it asks too often, or explains something wrong, that is no hole. An [issue](https://github.com/karthikrshet/runbook-ai/issues) is fine.

## What it protects against

| Somebody who | Is stopped by |
| --- | --- |
| plants an order in a log, a name or a web page | Whatever the model wants to do then goes through the same gate. The question to the human shows the line |
| hides a command with quotes, variables, encodings or odd options | The command is read like bash reads it. What cannot be read needs a human |
| lets the model claim that it has tested something | A quote that does not stand in the output does not count |
| gets one yes and uses it for something else | The yes is for one command with its way back and its proof, once, and only for a short time |
| changes the log later | Every line has the mark of the one before |
| sends a hidden command to the screen | Control characters are shown and not obeyed, in the question as well |
| opens a web page that talks to `runbook serve` | It only listens on this computer, checks the name and the origin, and wants a token |
| puts a program into the settings of a git project | RunbookAI reads the settings before it calls a git command harmless |

## What it does not protect against

- **It is no sandbox.** A command that runs has the rights of the person who started RunbookAI. Use an account that can only do little, or a container.
- **Another way out.** If the agent also has a shell of its own, or can write files that others run, it does not need the gate.
- **Programs that are not what they seem.** If somebody replaced `ls` in `/usr/bin`, RunbookAI runs that.
- **Addresses that change something when they are only read.** RunbookAI only knows the address.
- **Every secret.** Files and variables with known names, and values with known shapes, are found. A password in the middle of a text is not.
- **The model's maker.** With `--model`, the runbook and the cleaned output go to that service.
- **The hook** only sees the text of the command. It cannot see what a script does, and it says nothing about commands that it does not know.
