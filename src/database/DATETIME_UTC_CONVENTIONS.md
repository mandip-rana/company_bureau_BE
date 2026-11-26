# Date and time conventions (CRM)

All date/time storage in this project follows these rules to avoid timezone conflicts.

## Database

- **Timestamps**: Use `TIMESTAMPTZ` (timestamp with time zone). PostgreSQL stores them in UTC. All timestamp columns have been migrated from `TIMESTAMP` to `TIMESTAMPTZ` (migration `034_utc_timestamptz.sql`).
- **Date-only**: Use `DATE` for calendar dates (e.g. `followup_date`, `invoice_date`). When deriving a date from a timestamp, use the **UTC calendar date** (e.g. `timestamp.toISOString().slice(0, 10)`) so storage is consistent and unambiguous.
- **Defaults**: `DEFAULT now()` / `CURRENT_TIMESTAMP` on `TIMESTAMPTZ` columns store UTC. No need to use `AT TIME ZONE 'UTC'` in defaults.

## Application code

- **Writing timestamps**: Pass JavaScript `Date` objects or ISO 8601 strings with `Z` (e.g. `new Date().toISOString()`). The `pg` driver and PostgreSQL will store them in UTC in `TIMESTAMPTZ` columns.
- **Writing dates**: For `DATE` columns derived from a timestamp, pass `YYYY-MM-DD` from UTC (e.g. `date.toISOString().slice(0, 10)`).
- **Reading**: Values come back from `pg` as JavaScript `Date` (UTC). For display or business logic in a specific timezone, convert in the API or frontend (e.g. `toLocaleString('en-IE', { timeZone: 'Europe/Dublin' })`).

## Summary

| Store in DB        | Column type   | App write / derive                    |
|--------------------|---------------|----------------------------------------|
| Point in time      | `TIMESTAMPTZ` | `Date` or ISO string (UTC)            |
| Calendar date only | `DATE`        | `YYYY-MM-DD` (use UTC date when from a timestamp) |

Do not rely on server or session timezone for storage. Always store in UTC; convert to local/business timezone only when displaying or interpreting for users.
