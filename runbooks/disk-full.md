---
needs:
  DISK: The disk that is full. Default: /
---

# The disk is full

Programs cannot write any more. Databases stop first, and logins fail soon after.

## 1. Which disk, and is it space or files?

```sh check
df -h "$DISK"
df -i "$DISK"
```

If `IUse%` is at 100%, there are too many small files. Then look for the folder with most files, and not for the largest one.

## 2. What takes the space?

```sh check
du -xh --max-depth=2 "$DISK" 2>/dev/null | sort -rh | head -20
```

```sh check
journalctl --disk-usage
```

## 3. Is it a file that was deleted, but is still open?

```sh check
lsof -nP +L1 | head -20
```

Such a file takes space until its program restarts. `du` does not see it.

## 4. Cut the old messages of the system

Do this if step 2 says that the journal is large.

No way back: messages older than the last 500 MB are gone. Save them first if you still need them.

```sh fix
journalctl --vacuum-size=500M
```

```sh prove
test "$(df --output=pcent "$DISK" | tail -1 | tr -dc 0-9)" -lt 90
```

## 5. Tell the others

Write down what filled the disk. If nobody changes that, it will be full again.
