---
needs:
  NAMESPACE: The area in the cluster
  APP: The name of the deployment
---

# A pod restarts again and again

The state is `CrashLoopBackOff`, `OOMKilled` or `Error`.

## 1. Which one, and why?

```sh check
kubectl get pods -n "$NAMESPACE" -o wide
```

```sh check
kubectl describe deployment/"$APP" -n "$NAMESPACE"
kubectl get events -n "$NAMESPACE" --sort-by=.lastTimestamp | tail -20
```

`OOMKilled` speaks for memory. `Liveness probe failed` speaks for a slow start.

## 2. What did it say before it died?

```sh check
kubectl logs deployment/"$APP" -n "$NAMESPACE" --previous --tail=100
```

## 3. Did something change?

```sh check
kubectl rollout history deployment/"$APP" -n "$NAMESPACE"
```

## 4. Take the old version back

If it started with a new version.

```sh fix
kubectl rollout undo deployment/"$APP" -n "$NAMESPACE"
```

```sh undo
kubectl rollout undo deployment/"$APP" -n "$NAMESPACE"
```

```sh prove
kubectl rollout status deployment/"$APP" -n "$NAMESPACE" --timeout=50s
```

## 5. If it is the memory

More memory is a change in the settings of the deployment, and belongs into the project. Open a pull request, and do not change it here.
