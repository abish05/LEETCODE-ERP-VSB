# Biometric attendance — detailed step by step

Written to be followed on the campus PC by someone who is not a developer.
Every command is given in full. Expected output is shown, so you can tell
success from failure at each point.

**Time needed:** about 30 minutes of your work, plus however long the
eTimeTrackLite administrator takes to create a database login (Step 1).

---

## Before you start — gather these three things

| What | Where it comes from | Example |
|---|---|---|
| Oracle username + password | Step 1 below | `CONTROLUNIT_RO` |
| Oracle connect string | Step 2 below | `192.168.1.50:1521/XE` |
| CONTROL UNIT agent secret | Vercel — see Step 6 | a 43-character string |

You also need **the PC that runs eTimeTrackLite**, or any Windows PC on the same
network that can reach it.

---

# STEP 1 — Ask for a read-only Oracle login

Send this to whoever administers eTimeTrackLite. That is usually the **eSSL
dealer or AMC vendor**, not the college. Copy it as it is:

> Subject: Read-only database login for attendance reporting
>
> We are connecting our college ERP to eTimeTrackLite for attendance reporting.
> Please create an Oracle database user with **read-only** access:
>
> - Privilege `CREATE SESSION`
> - `SELECT` on the attendance, employee and device tables only
> - **No** INSERT, UPDATE or DELETE on anything
>
> Please send us the username, the password, and the connect string
> (host, port and service name / SID).
>
> The service only reads. It will never modify attendance records.

### Why not just use the eTimeTrackLite admin login

Because that login can **change and delete attendance**. If it ever leaks — from
a config file, a backup, a support email — someone can silently alter a
student's attendance record. A read-only user physically cannot, no matter who
gets hold of it. Please insist on this one.

### If the vendor refuses or does not respond

You can create the user yourself if you have the eTimeTrackLite database
password. Ask your IT staff to run this in SQL*Plus or SQL Developer as a DBA,
replacing `ETTL` with the schema eTimeTrackLite actually uses:

```sql
CREATE USER CONTROLUNIT_RO IDENTIFIED BY "choose-a-strong-password";
GRANT CREATE SESSION TO CONTROLUNIT_RO;
GRANT SELECT ANY TABLE TO CONTROLUNIT_RO;
```

`SELECT ANY TABLE` is broader than ideal but still read-only, and it lets the
discovery step in Step 7 see everything. It can be narrowed to specific tables
once we know their names.

---

# STEP 2 — Find the Oracle connect string

The connect string has three parts: **host : port / service**.

- **Host** — the IP address of the PC running eTimeTrackLite. To find it, on
  that PC press `Windows + R`, type `cmd`, press Enter, then type:

  ```
  ipconfig
  ```

  Look for **IPv4 Address** — something like `192.168.1.50`. If the agent will
  run on the same PC, you may use `localhost` instead.

- **Port** — almost always `1521`. To confirm, run on that PC:

  ```
  netstat -an | findstr 1521
  ```

  A line containing `LISTENING` means Oracle is listening on that port.

- **Service name** — commonly `XE` (Oracle Express) or `ORCL`. If you do not
  know, try `XE` first; Step 7 will tell you immediately if it is wrong.

So a typical connect string is:

```
192.168.1.50:1521/XE
```

---

# STEP 3 — Copy the agent folder to the PC

The agent folder is tiny — about **72 KB**. Copy it by USB stick, network share,
or email as a ZIP. From this project, copy the folder named:

```
agent
```

Put it on the campus PC at:

```
C:\ControlUnitAgent
```

You should see `package.json`, `tsconfig.json`, `source-mapping.json`,
`README.md` and a `src` folder inside it. If a `node_modules` or `dist` folder
came along, delete both — they are rebuilt on the PC in Step 5.

---

# STEP 4 — Install Node.js

1. On the campus PC, go to **https://nodejs.org**
2. Download the **LTS** version, Windows Installer (`.msi`)
3. Run it and accept every default
4. Confirm it worked. Press `Windows + R`, type `cmd`, press Enter, then:

   ```
   node --version
   ```

   **Expected:** something like `v22.13.0`. If you get
   *"node is not recognized"*, close the Command Prompt, open a new one and try
   again — the installer only updates newly opened windows.

---

# STEP 5 — Install and build the agent

Open **Command Prompt** and run these three commands, one at a time:

```
cd C:\ControlUnitAgent
```

```
npm install
```

**Expected:** a few lines ending in something like
`added 15 packages in 25s`. This downloads the Oracle driver, so **the PC needs
internet access for this one step**. If it has none, tell me — I can prepare an
offline bundle instead.

```
npm run build
```

**Expected:** no output at all. Silence means success. A `dist` folder now
exists.

---

# STEP 6 — Get the agent secret from Vercel

1. Go to **https://vercel.com** and sign in
2. Open the **leetcode-erp-vsb** project
3. **Settings** → **Environment Variables**
4. Find `ATTENDANCE_AGENT_SECRET` and click the eye icon to reveal it
5. Copy the value — 43 characters, letters/digits/dashes

Keep it out of email and chat. It is the only thing that proves to CONTROL UNIT
that the agent is yours.

---

# STEP 7 — Create the configuration file

In `C:\ControlUnitAgent`, create a file named exactly **`.env`** — with the dot,
and **no** `.txt` on the end.

The easy way, in Command Prompt:

```
cd C:\ControlUnitAgent
```

```
notepad .env
```

Notepad will ask whether to create a new file. Click **Yes**. Paste this in,
replacing the bracketed parts:

```
ORACLE_USER=CONTROLUNIT_RO
ORACLE_PASSWORD=<password from Step 1>
ORACLE_CONNECT_STRING=192.168.1.50:1521/XE

CONTROL_UNIT_URL=https://controlunit.vsbcetc.org
ATTENDANCE_AGENT_SECRET=<the value from Step 6>
```

Save and close. **Do not put quotes around the values**, and leave no spaces
around the `=`.

> If Notepad saved it as `.env.txt`, open the folder, click **View** → tick
> **File name extensions**, then rename it to `.env`.

---

# STEP 8 — Run discovery (this is the important one)

```
cd C:\ControlUnitAgent
```

```
npm run discover
```

This asks the database what it contains. **It only reads** — the data dictionary
plus at most three sample rows per table. It changes nothing.

**Expected:** a long printout: a list of tables, then the columns of each
attendance-related table with row counts and sample rows, ending with a line
asking you to send the output back.

### Save the output to a file so you can send it

```
npm run discover > schema.txt 2>&1
```

That writes everything into `C:\ControlUnitAgent\schema.txt`.

### Send me `schema.txt`

**This is the step everything has been waiting on.** From it I write the
extraction query for your exact database. Nothing else is blocking attendance.

---

## If Step 8 fails — what each error means

| Message contains | Meaning | Fix |
|---|---|---|
| `ORA-01017: invalid username/password` | Login is wrong | Re-check Step 1. Oracle passwords can be case-sensitive. |
| `ORA-12541: TNS:no listener` | Nothing is listening on that host and port | Oracle may be stopped, or the port is wrong. Run the `netstat` check in Step 2. |
| `ORA-12514: service name not known` | Host and port are right, service name is wrong | Try `ORCL` instead of `XE`, or ask the vendor for the service name. |
| `ORA-01031: insufficient privileges` | The user cannot read the data dictionary | Ask for `SELECT ANY TABLE`, or at minimum `SELECT` on `USER_TABLES` and `USER_TAB_COLUMNS`. |
| `getaddrinfo ENOTFOUND` / timeout | The PC cannot reach that host at all | Wrong IP, or a firewall is blocking. Try `ping 192.168.1.50`. |
| `'oracledb' package is not installed` | Step 5 did not finish | Re-run `npm install` in `C:\ControlUnitAgent`. |
| `ORACLE_USER is not set` | The `.env` file was not found or is misnamed | Check it is `.env`, not `.env.txt`, and sits beside `package.json`. |

Send me the exact error text and I will tell you which it is.

---

# STEP 9 — I write the extraction query

**You do nothing here.** Using your `schema.txt`, I replace two fields in
`agent/source-mapping.json` and send it back. You drop the new file into
`C:\ControlUnitAgent`, overwriting the old one. No rebuild needed.

The file currently ships with a **guess** at the schema, marked
`"verified": false`. It will not work until this step is done.

> **One possibility worth knowing about.** If eTimeTrackLite stores only raw
> punch times with no daily status (no `P`, `A`, `HP` per day), then working out
> each day's status from the punches is extra work that does not exist yet. Your
> `schema.txt` tells us which situation we are in. It is contained work, not a
> redesign — but better to know on day one than on day ten.

---

# STEP 10 — The first sync

On the campus PC:

```
cd C:\ControlUnitAgent
```

```
npm run once
```

This claims at most one job and exits. Leave that window open.

Then, on any computer:

1. Open **https://controlunit.vsbcetc.org** and sign in
2. Go to **Attendance** → **Sync**
3. Choose **Yesterday**
4. Press **SYNC ENTIRE COLLEGE**

The agent picks the job up within 30 seconds. The page shows live counters:
records fetched, processed, published, duplicates skipped, unmapped, failed,
plus who started it and when.

If `npm run once` had already exited before you pressed the button, just run it
again — it will find the waiting job.

---

# STEP 11 — Check it before you trust it

**Do not skip this.** Open eTimeTrackLite's own report for the same day, pick
**five students across different departments**, and compare each one against
CONTROL UNIT.

- Numbers match → go to Step 12.
- Numbers disagree → **stop and tell me what differs.** Do not sync a whole
  month on top of a mapping nobody has verified. Published attendance affects
  real students.

Also look at the **unmapped** counter. If it is above zero, a status code came
back that is not one of the seven we mapped — send me the code and we add it.

---

# STEP 12 — Make it run every night

Once a single day is verified correct:

1. Press `Windows`, type **Task Scheduler**, open it
2. Right-hand panel → **Create Task…** (not *Create Basic Task*)
3. **General** tab
   - Name: `CONTROL UNIT Attendance Agent`
   - Select **Run whether user is logged on or not**
   - Tick **Run with highest privileges**
4. **Triggers** tab → **New…**
   - Begin the task: *On a schedule* → **Daily**
   - Time: **8:00 pm** — after the last class and after the devices have pushed
   - **OK**
5. **Actions** tab → **New…**
   - Action: *Start a program*
   - Program/script: `C:\Program Files\nodejs\node.exe`
   - Add arguments: `dist\index.js --once`
   - Start in: `C:\ControlUnitAgent`
   - **OK**
6. **Conditions** tab → untick **Start the task only if the computer is on AC
   power** (otherwise it will skip on a laptop)
7. **OK** — Windows asks for the login password of the account it runs as

To test without waiting until 8 pm: right-click the task → **Run**.

### Optional — on-demand syncing

If you leave the agent running continuously instead (`npm start`, no `--once`),
it polls every 30 seconds and picks up any sync triggered from the website. OS
Office could then sync whenever they like, without anyone touching the PC. Set
this up only after the nightly run has been reliable for a few days.

---

# After it works

Attendance appears immediately in the Class Staff, HOD, Principal and student
dashboards, and percentages calculate from the seven mapped eSSL codes.

Two things stay deliberately provisional until the college decides them:

1. **The 75% shortage threshold is a placeholder, not your regulation.** Until a
   policy is approved inside CONTROL UNIT, every report is stamped provisional
   and student shortage warnings stay hidden. That is on purpose — nobody should
   act on a shortage list the college has not signed off.
2. **A half-day (`HP`) currently counts as half a day.** If your regulation
   treats it differently, it is one number to change.

---

# Who does what

| Step | Who | Blocking? |
|---|---|---|
| 1. Read-only Oracle login | You → eTimeTrackLite vendor | **Yes** |
| 2. Find connect string | You | **Yes** |
| 3. Copy `agent` folder to the PC | You | Yes |
| 4. Install Node.js | You | Yes |
| 5. `npm install` && `npm run build` | You | Yes |
| 6. Agent secret from Vercel | You | Yes |
| 7. Create `.env` | You | Yes |
| 8. `npm run discover`, send `schema.txt` | You | **THE KEY STEP** |
| 9. Write the extraction query | Me | — |
| 10. First sync | You trigger | — |
| 11. Spot-check against eTimeTrackLite | You and me | — |
| 12. Task Scheduler | You | — |

**Start with Step 1 today.** It is the only step with someone else's turnaround
time in it; everything else is under your control and takes about half an hour.
