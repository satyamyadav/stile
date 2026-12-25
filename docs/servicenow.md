# ServiceNow

The `servicenow` reporter adds one record to a ServiceNow table for every scan, so reports and charts in
ServiceNow can show progress over time. It has been tested against a stand-in server, not yet a real instance.

## 1. Create the table

In ServiceNow, create a table (for example `u_stile_scan`) with these columns:

| Column | Type | Holds |
|---|---|---|
| `u_scan_id` | String (255), unique | The scan's id |
| `u_project` | String (255) | `project` from the config |
| `u_scanned_at` | Date/Time | When the scan ran (UTC) |
| `u_commit`, `u_branch` | String (255) | From git, if known |
| `u_overall`, `u_adoption`, `u_tokens`, `u_compliance` | Floating Point Number | 0 to 1; empty means no data |
| `u_errors`, `u_warnings`, `u_files` | Integer | Counts |

Set these types and lengths. ServiceNow's String holds 40 characters by default and Decimal two decimal places, so
long branch names would be cut and scores rounded without any error.

Make `u_scan_id` unique: if a reply is lost and the reporter retries, this stops a second record. The scan then
reports a failure although the first record was saved.

## 2. Create a user

Use a separate integration user with web service access that may create and read records in this table, and nothing
else. Read is needed because the reporter checks ServiceNow's reply to see what was saved.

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

`optional` covers a failed delivery, not a missing setting: without `SERVICENOW_PASSWORD` the scan does not start.
Where the password is not always there, such as pull requests from forks, add the reporter only when it is:

```js
reporters: [
  "terminal",
  ...(process.env.SERVICENOW_PASSWORD ? [["servicenow", { /* as above */ }]] : []),
],
```

Findings are not sent: only scores and counts.
