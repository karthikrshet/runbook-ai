---
needs:
  SHOP_URL: The address of the shop
  NAMESPACE: The area in the cluster. Default: shop
---

# Customers see errors when they pay

The checkout answers with "500", or the alarm "checkout error rate" went off.
Most of the time, a new version is the reason. So look at what changed before you look at the code.

## 1. How bad is it?

```sh check
curl -s "$SHOP_URL/metrics" | grep '^checkout_'
```

Below `checkout_error_rate 0.01` it is fine. Then this is not your problem.

## 2. What does it say?

```sh check
kubectl logs deployment/checkout -n "$NAMESPACE" --tail=200 | grep -i error | tail -20
```

The same error again and again speaks for a bug. Many different errors speak for the network or the database.

## 3. Did something change?

```sh check
kubectl rollout history deployment/checkout -n "$NAMESPACE"
```

```sh check
kubectl get events -n "$NAMESPACE" --sort-by=.lastTimestamp
```

If the errors started with a new version, go on with the next step. If not, call the people who own the database.

## 4. Take the old version back

This takes about a minute. Orders that are being paid go through.

```sh fix
kubectl rollout undo deployment/checkout -n "$NAMESPACE"
```

```sh undo
kubectl rollout undo deployment/checkout -n "$NAMESPACE"
```

```sh prove
curl -s "$SHOP_URL/metrics" | grep -q '^checkout_error_rate 0\.0'
```

## 5. Tell the others

Write into the channel what happened, and since when. Open an issue for the bug, so that the version does not come back.
