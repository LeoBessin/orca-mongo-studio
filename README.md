# Mongo Studio

A full MongoDB client inside [Orca](https://orca.dev). Browse your databases, query and edit
documents, build aggregation pipelines stage by stage, run mongo shell scripts and administer
servers, all from Orca's sidebar or full size in a tab. It is drawn from Orca's theme, so it looks
at home in every Orca theme, light or dark.

![Mongo Studio](media/cover.webp)

## At a glance

- **Connect** to standalone servers, replica sets, sharded clusters and Atlas, through TLS or SSH,
  signing in with SCRAM, X.509, LDAP, Kerberos, AWS IAM or OIDC. **Test connection** says which
  step failed and why.
- **Browse** databases and collections in a tree, and open each collection in its own tab.
- **Query** in mongo shell syntax or with the **Query Builder**; see results as a Table, a Tree
  or JSON, and edit documents in place.
- **Aggregate** stage by stage, with a preview of every stage's input and output, and read
  **explain plans**.
- **Script** in the **Mongo Shell** editor, and turn any query into driver code or a `SELECT`
  into MongoDB.
- **Administer** indexes, validation, users and roles, and watch server status.
- **Move data:** import, export, copy between connections, compare and sync, GridFS.

## Install

In Orca, open **Settings → Plugins** and install **Mongo Studio** from the plugin directory. You
can also install it from its repository:

```sh
orca plugin install LeoBessin/orca-mongo-studio
```

Mongo Studio runs its own code in a background worker, so Orca asks you to approve it. It asks
for three permissions:

- `storage:own` keeps your connections, query history, saved pipelines and tasks.
- `secrets:own` keeps passwords and keys in your operating system's keyring.
- `settings:own` keeps Mongo Studio's settings, which Orca's Settings shows under the plugin too.

Open **Mongo Studio** from Orca's right sidebar and add your first connection.

## Features

### Browse and query

- A tree of databases, collections, views, time-series collections, GridFS buckets, indexes,
  users and roles, with counts, sizes and a filter.
- One tab per collection, queried in one of two modes, the last one chosen remembered:
  - **Shell** (the default): the query as one statement, starting as
    `db.getCollection("orders").find({})`. Paste one as it comes from a teammate, Compass or
    mongosh: a `find` with `.sort()`, `.skip()`, `.limit()` runs into the results, `aggregate([...])`
    opens the collection's aggregation, and `countDocuments`, `count`, `estimatedDocumentCount` and
    `distinct` show what they found. `db.<collection>`, `db.getCollection('<name>')` and
    `db.getSiblingDB('<db>')` all work. The statement is read, never run: one that uses variables,
    or one that writes, is offered to the Mongo Shell instead (and an `updateMany` to
    **Update many**), and one on another collection asks before going there.
  - **Filter, projection, sort**: filter, projection, sort, collation, skip and limit as separate
    fields, which say what doesn't parse as you type and format a long filter onto several lines.
    A whole statement pasted into the filter is read the same way.

  Both modes highlight the query, suggest the collection's fields and the operators that fit as you
  type, and underline where it stops parsing. Ctrl+Enter or Cmd+Enter runs the query, and
  switching modes carries it across. Every tab names,
  under its title, the connection it works on, and for a copy, an import or a comparison, each side
  it reads and writes (`From: Prod › shop.orders · Into: Dev › shop.orders`).
- The fullscreen button at the top right of the panel opens Mongo Studio full size in an editor
  tab.
- Tabs, their queries and pipelines, and the tree's open nodes come back when you return to the
  panel from another sidebar tab. Connections Orca closed while the panel was idle reopen by
  themselves, except ones that sign in through the browser.
- A **Query Builder** with nested AND/OR groups.
- Results as a **Table**, a **Tree** with BSON types, or **JSON** (relaxed or canonical Extended
  JSON). Results page through the open cursor, and the total is counted separately so the first
  page never waits for it.
- Click a Table column header to sort the page shown, without running the query again; **Result
  order** puts the rows back. The header scrolls sideways with its columns.
- JSON folds: fold any array or object from the gutter, or all at once with **Fold all**,
  **Level 2** (one line per document) and **Unfold all**.
- **Right-click** anything for what you can do with it: a connection, database or collection in the
  tree, a tab, a Table cell, row or column header, a field or document in the Tree views. The Menu
  key or Shift+F10 opens the same menu, and it works from the keyboard. A row's menu acts on every
  selected row, a write asks first, and what a read-only connection can't do shows greyed out.
- **Filter by** what you see: right-click a value to filter by it, or add it to the Query Builder;
  with rows selected, by their values (one value an equality, several an `$in`, types kept),
  replacing the filter or added to it as typed. Pick several columns under the Table to filter by
  all of them at once.
- **Open** a document to see it whole, as a tree, Extended JSON or shell syntax, in a tab of its own
  next to its collection, so the results stay as they were beside it.
- Edit fields with inputs that match their BSON type, or edit whole documents in the document's
  tab, highlighted in shell syntax or Extended JSON, with where the text stops parsing underlined
  and field names suggested. Insert and clone open a new document's editor in a tab that closes
  once it's inserted.
  Delete documents one at a time or in bulk.
- **Update many:** apply update operators (`{ $set: { status: 'archived' } }`) or an update
  pipeline to the selected rows, every match of the query (not only the page shown), or the whole
  collection. A preview counts the documents and shows one before and after, saving nothing; an
  update of every document asks for the collection's name.
- Per-collection query history and saved queries.

![The connection tree with the orders collection selected, beside the orders tab with its table sorted by Total within the page](media/browse.webp)

![The query bar in Shell mode suggesting fields as a statement is typed, beside the filter, projection and sort fields loaded into the Query Builder](media/query.webp)

![A document in the JSON view with two arrays folded, beside a document in the Tree view with every BSON type](media/document.webp)

### Aggregation and performance

- A stage-by-stage **aggregation editor**. It previews each stage's input and output, and stages
  can be turned off, reordered or duplicated. Each stage's value, like the pipeline as text, is
  highlighted, suggests the fields, field paths (`'$total'`) and operators that fit its stage,
  and underlines where it stops parsing.
- Edit a pipeline as text (a `db.<collection>.aggregate([...])` statement works too), save it,
  or create a view from it. `$out` and `$merge` ask before they
  write.
- **Explain plans** for queries and pipelines: index use, documents examined against returned,
  in-memory sorts and the plan as a tree. Works with the classic and slot-based engines and with
  sharded clusters.

![The pipeline as a highlighted db.orders.aggregate statement with its results, beside the $group stage's highlighted value and its output preview](media/aggregate.webp)

### Connections

- Standalone servers, replica sets, sharded clusters and `mongodb+srv` (Atlas).
- Sign-in methods: SCRAM, X.509, LDAP, Kerberos, AWS IAM and OIDC (browser sign-in, Azure, GCP or
  Kubernetes).
- TLS with certificates from a file or pasted PEM.
- SSH tunnels by password or key. The host key is pinned on first use.
- Edit a connection as a form or as a connection string; both stay in sync.
- **Test connection** checks DNS, SSH, TCP, TLS, the handshake, sign-in and permissions in turn.
  A failed step says what to try next.
- Groups, favourites and read-only connections.
- Import connection strings or MongoDB Compass exports. Exports never contain secrets.

![The connection form, and Test connection results step by step](media/connection.webp)

### Mongo Shell

- `.mongodb.js` files open in a shell editor with syntax highlighting and autocomplete for
  collections, fields, shell methods and operators.
- **Ctrl+Enter** runs the statement under the cursor. **Ctrl+Shift+Enter** runs the whole script.
- Scripts run like the classic mongo shell: `db.orders.findOne().total` and cursor loops need no
  `await`, and variables last between runs.
- Results open in the panel with the same Table, Tree and JSON views as a query.
- **Code** turns any find or aggregation into mongosh, Node.js, Python, Java, C#, PHP or Ruby.
- **SQL** translates a `SELECT` (with `WHERE`, `GROUP BY`, `JOIN`, `ORDER BY` and more) into
  MongoDB queries.

![The Mongo Shell editor beside its results in the panel](media/shell.webp)

### Administration

- **Indexes:** every index with its size and usage. Create any kind of index: compound, text,
  geospatial, hashed, wildcard, TTL, partial, unique or hidden.
- **Validation:** edit the rules, check existing documents against them, or generate rules from a
  sample.
- **Collections and databases:** create plain, capped, time-series and clustered collections, or
  rename, clear and drop them. Includes the database profiler.
- **Users and roles:** create and edit users and custom roles.
- **Server:** live server status, replica set members with their lag, and current operations you
  can stop.
- **Schema Explorer:** samples a collection and shows every field with its types, how often it
  appears, and histograms of its values. It can export the result as a `$jsonSchema` validator or
  a JSON Schema.

### Data movement

- **Import** JSON, CSV/TSV (with type inference per column) and mongodump BSON, including whole
  dump folders.
- **Export** to JSON, CSV or BSON, from a collection, a query, a pipeline or a whole database.
- **Copy** collections or databases between connections, with their indexes and options.
- **Compare and sync** two collections, with a field-by-field view of each difference.
- **GridFS:** browse, preview, upload, download, rename and delete files.
- Long operations run in the background with progress, cancel and an error report.

### Workflow

- **Saved tasks:** save any import, export, copy, compare or sync and run it again in one click.
  Its last result is kept with it.
- **Read-only connections:** Mongo Studio refuses every write through them, in tabs and in the
  shell.
- **Confirmations** before anything is dropped, cleared or replaced. Each one names the namespace
  and its document count.
- **Settings** (the gear in the Connections toolbar, or **Mongo Studio: Settings**): the results
  view, document view, page size and Extended JSON new tabs start with; checking the query bar
  as you type and its Format buttons; and which confirmations ask first. They are Orca plugin
  settings, so Orca's Settings shows them too; they are kept across restarts, apart from your
  connections, and **Reset to defaults** puts them back. Read-only connections refuse writes
  whatever the settings say.
- Command palette entries and shortcuts that never clash with Orca's own:
  **Mod+Alt+Shift+T** shows saved tasks and **Mod+Alt+Shift+R** shows shell results.

## Security

- Passwords, keys, certificates and AWS secrets are stored only in the OS keyring, through Orca.
  The panel never receives them back; it only learns whether each one is saved.
- If Orca can't encrypt secrets on a machine, they stay in memory and are never written to disk.
  The panel says so.
- Credentials go to the driver as options, never inside a connection string.
- Shell scripts run in a separate context in the worker. Like mongosh, that context is not a
  security boundary, so run only scripts you trust.
- Mongo Studio collects no data and has no telemetry.

## Limitations

- **Kerberos** needs the native `kerberos` module, which installed plugins can't include. To use
  Kerberos, run Mongo Studio from a clone of this repository (see [CONTRIBUTING.md](CONTRIBUTING.md)) after `kinit`.
- Through an **SSH tunnel**, Mongo Studio connects to the first host of a replica set only.
- The shell covers the common mongosh API. It doesn't include `rs.*`, `sh.*`, `load()`, change
  streams, sessions or transactions.
- **Read-only** mode is enforced by Mongo Studio, not by the server. For a hard guarantee, connect
  with a read-only database user.
- Imports and exports read and write paths on the computer running Orca. Downloads through the
  save dialog are limited to 64 MiB; larger files go to a path.
- Saved tasks run when you start them. Nothing runs on a schedule.

## Contributing

Building, testing and releasing Mongo Studio are covered in [CONTRIBUTING.md](CONTRIBUTING.md).

## License

[MIT](LICENSE)

Mongo Studio is an independent project. It is not affiliated with or endorsed by MongoDB, Inc.
MongoDB is a trademark of MongoDB, Inc.
