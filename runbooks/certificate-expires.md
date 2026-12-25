---
needs:
  SITE: The name of the site, such as shop.example.com
  CERTIFICATE: The file on this computer. Default: /etc/nginx/site.crt
---

# The certificate of a site has expired

Browsers show a warning, and other programs stop to talk to the site.

## 1. What does the world see?

```sh check
openssl s_client -connect "$SITE":443 -servername "$SITE" < /dev/null 2>/dev/null | openssl x509 -noout -subject -dates
```

## 2. What is on this computer?

```sh check
openssl x509 -in "$CERTIFICATE" -noout -subject -dates
stat -c '%y %n' "$CERTIFICATE"
```

If the file is newer than what the world sees, nginx has not read it yet. Go on with step 3.
If the file is old too, its renewal has failed. Look at the messages of the program that does it.

```sh check
journalctl -u certbot --since "7 days ago" --no-pager | tail -30
```

## 3. Let nginx read the new certificate

```sh check
nginx -t
```

No way back: nginx reads its settings again. Open connections go on.

```sh fix
systemctl reload nginx
```

```sh prove
openssl s_client -connect "$SITE":443 -servername "$SITE" < /dev/null 2>/dev/null | openssl x509 -noout -checkend 86400
```
