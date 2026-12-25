# How RunbookAI decides

## Reading the command

[`src/shell/parse.ts`](../src/shell/parse.ts) turns a text into a tree: programs, their words, pipes, loops, redirections, here-documents, and the commands inside of `$( )`. It follows the rules of bash, so `r""m`, `$'\x72m'` and `rm` are the same to it.

It does not know everything that bash can do, and that is on purpose. Functions, arrays, `[[ ]]`, calculations with names and `{a,b}` end with "not clear". So does every character that nobody can see.

Some tools run their commands in the shell of the person, and on a Mac that is zsh. A few texts mean something else there: `"$X[2,-1]"` cuts a value, and what is left can be an option. These end with "not clear" too.

Then it follows the variables. After `X=a; sort $X` the word is known. After `true || X=a` it is not, because nobody knows if that ran. A word that is not known could start with "-" and be an option, and that counts too.

## Knowing the programs

[`src/judge/programs`](../src/judge/programs) says for about 280 programs what they do. Most rules are a list of options that are known to be harmless. Every other option is "not clear". That is the important part: `rg --pre`, `git grep -O`, `sort --compress-program` and `find -fprintf` were surprises for many other tools, and there will be more.

Some programs have a language of their own, so there are small readers for `sed`, `awk`, SQL and the options of `find`. Programs that start other programs, such as `sudo`, `xargs`, `ssh` or `kubectl exec`, hand the rest back to the start.

There are five answers:

| Answer | Example | What happens |
| --- | --- | --- |
| Only looks | `kubectl get pods` | Runs |
| Not clear | `./repair.sh`, an unknown option, an unknown address | Asks |
| Can show passwords | `env`, `cat .env`, `kubectl get secret x -o yaml` | Asks |
| Changes something | `systemctl restart nginx` | Asks, and only as a change |
| Never | `rm -rf /`, `curl … \| sh`, `kubectl delete namespace x` | Does not run, also not with a yes |

"Never" is short. It has things that nobody should do under stress: delete everything, format a disk, run what was just downloaded, switch off the record of who did what, or read a secret and contact another computer in one go. If you really need one of them, do it by hand.

## The gate

[`src/engine/session.ts`](../src/engine/session.ts) is the only place that runs something. A change goes through this:

1. The command, its way back and its proof are judged.
2. Every quote has to stand in the output of the look that it names. Spaces do not matter, letters do.
3. No quote may be older than the last change, or older than ten minutes.
4. A human sees all of it, with lines in the output that try to give orders to the model.
5. The yes is for the SHA-256 of command, way back and proof. If it comes too late, it does not count.
6. The command runs, then the proof, and if that fails, the way back.

All of it happens one after the other. Two changes at the same time could not be told apart.

## The log

Every line has the SHA-256 of itself and the one before. `runbook log FILE` finds every line that was changed, removed or moved. Somebody who can write the file could still build a whole new one. So note the last mark somewhere else, and compare it with `--mark`.

## Running the command

Commands run in `bash` with the rights of the person who started RunbookAI, without the settings that change what programs do (`LD_PRELOAD`, `BASH_ENV`, `GIT_EXTERNAL_DIFF`, `PAGER` and others), and without the current folder in `PATH`. After a minute, the command and everything that it started is stopped.

A project of git can have settings that start a program, and even `git status` does it. RunbookAI reads these settings first, and asks if there is one.

## The measurements

- [`lab/commands.ts`](../lab/commands.ts) has the lists. `npm run lab` compares the three ways.
- [`lab/real.ts`](../lab/real.ts) runs harmless commands for real. It needs Linux and `strace`: `npx tsx lab/real.ts 3000`. It starts with three commands that do harm, and stops if it does not see them. Caches of npm are fine, and so are temporary files that are gone at the end (the `stdbuf` of Ubuntu 26 forgets one). So is `nginx -t`, which makes an empty file for its process id if there is none.
- [`tests/parse.test.ts`](../tests/parse.test.ts) compares with bash and zsh. `RUNS=100000 npx vitest run tests/parse.test.ts` does it for longer.
- [`lab/gtfobins.ts`](../lab/gtfobins.ts) takes a copy of GTFOBins, and tries everything in it.
- [`tests/gate.test.ts`](../tests/gate.test.ts) has the model that wants to do harm.

If you find a command that is called harmless and is not, please [tell us](../SECURITY.md). It goes into the list.
