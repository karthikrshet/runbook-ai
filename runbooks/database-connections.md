---
needs:
  DB_HOST: The computer with the database
  DB_USER: Who logs in. Default: postgres
---

# The database has no free connections

Programs say `too many clients already` or `remaining connection slots are reserved`.
The password comes from `~/.pgpass`, so it does not stand in any command.

## 1. How many are there?

```sh check
psql -h "$DB_HOST" -U "$DB_USER" -c "select count(*), current_setting('max_connections') from pg_stat_activity"
```

## 2. Who has them, and what are they doing?

```sh check
psql -h "$DB_HOST" -U "$DB_USER" -c "select application_name, state, count(*), max(now() - state_change) as longest from pg_stat_activity group by application_name, state order by count(*) desc limit 20"
```

`idle in transaction` for many minutes is a program that forgot to end its work. It also holds locks.

## 3. Is one waiting for another?

```sh check
psql -h "$DB_HOST" -U "$DB_USER" -c "select pid, pg_blocking_pids(pid) as waits_for, left(query, 80) as query from pg_stat_activity where cardinality(pg_blocking_pids(pid)) > 0"
```

## 4. End the ones that were forgotten

No way back: the work of these connections is rolled back. Their programs have to log in again.

```sh fix
psql -h "$DB_HOST" -U "$DB_USER" -c "select pg_terminate_backend(pid) from pg_stat_activity where state = 'idle in transaction' and now() - state_change > interval '10 minutes'"
```

```sh prove
test "$(psql -h "$DB_HOST" -U "$DB_USER" -At -c "select count(*) from pg_stat_activity where state = 'idle in transaction' and now() - state_change > interval '10 minutes'")" = 0
```

## 5. Find the program

Step 2 has its name. It opens a transaction and does not close it if something goes wrong.
