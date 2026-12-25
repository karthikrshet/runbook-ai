---
needs:
  SERVICE: The name of the service, such as nginx
  HEALTH_URL: An address that answers if the service is fine. Default: http://localhost/
---

# A service is down

## 1. What does the system say about it?

```sh check
systemctl status "$SERVICE" --no-pager
```

```sh check
journalctl -u "$SERVICE" --since "30 min ago" --no-pager | tail -50
```

## 2. Is there something in its way?

Memory and disk are the two reasons that hide behind most others.

```sh check
free -m
df -h /
dmesg -T | grep -i -E "killed process|out of memory" | tail -5
```

If the system has killed it for its memory, a restart helps for an hour. Look for the leak as well.

## 3. Did somebody change its settings?

```sh check
find /etc -newermt "2 days ago" -type f | head -20
```

## 4. Restart it

Only if you know why it stopped, or if every minute counts. The messages from step 1 are your only trace.

No way back: a restart cannot be undone, but it changes no data.

```sh fix
systemctl restart "$SERVICE"
```

```sh prove
systemctl is-active "$SERVICE" && curl -sf --max-time 5 -o /dev/null "$HEALTH_URL"
```
