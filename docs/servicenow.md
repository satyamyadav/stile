# ServiceNow

The `servicenow` reporter adds one record to a ServiceNow table for every scan, so reports and charts in
ServiceNow can show progress over time. It has been tested against a stand-in server, not yet a real instance.

## 1. Create the table

In ServiceNow, create a table (for example `u_stile_scan`) with these columns:

| Column | Type | Holds |
|---|---|---|
| `u_scan_id` | String, unique | The scan's id |
| `u_project` | String | `project` from the config |
| `u_scanned_at` | Date/Time | When the scan ran (UTC) |
| `u_commit`, `u_branch` | String | From git, if known |
| `u_overall`, `u_adoption`, `u_tokens`, `u_compliance` | Decimal | 0 to 1; empty means no data |
| `u_errors`, `u_warnings`, `u_files` | Integer | Counts |

Make `u_scan_id` unique: if a reply is lost and the reporter retries, this stops a second record.

## 2. Create a user

Use a separate integration user that may only create records in this table, with web service access.

## 3. Add the reporter

```js
reporters: [
  "terminal",
  ["servicenow", {
    url: "https://your-instance.service-now.com",
    table: "u_stile_scan",
    username: process.env.SERVICENOW_USER,
    password: process.env.SERVICENOW_PASSWORD,
    optional: true, // a failed delivery is a warning, not a failed scan
  }],
],
```

Keep the password in the environment, never in the config file. The address must be `https`.

Findings are not sent: only scores and counts.
