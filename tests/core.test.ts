import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { PGlite } from "@electric-sql/pglite";
import "fake-indexeddb/auto";
import {
  timeline,
  dailyTotals,
  clockAt,
  formatTime,
  doseAt,
  amountAt,
  HOUR,
  defaults,
  nextClock,
  dayKey,
  consumed,
  belowTime,
  validate,
  type RecordRow,
  type State,
} from "../lib/model";
import {
  Conflict,
  activeProfile,
  resolveConflict,
  stageChanges,
  synchronize,
  retainPending,
  queueChange,
  acceptMutation,
  mergeRemote,
  parseBackup,
  exportBackup,
  exportCSV,
  readState,
  writeState,
  clearState,
  EMPTY,
} from "../lib/store";
const at = Date.parse("2026-09-07T12:00:00Z"),
  drink = {
    name: "Test coffee",
    perServing: 100,
    quantity: 1,
    serving: "1 cup",
    at: new Date(at).toISOString(),
  };
test("absorption starts at zero, rises and then clears with expected half-life", () => {
  assert.equal(doseAt(100, -1), 0);
  assert.equal(doseAt(100, 0), 0);
  assert.ok(doseAt(100, 0.5) > doseAt(100, 0.1));
  assert.ok(doseAt(100, 6) < doseAt(100, 1));
  assert.ok(Math.abs(doseAt(100, 15) / doseAt(100, 10) - 0.5) < 0.00001);
  assert.ok(doseAt(100, 8, 8) > doseAt(100, 8, 3));
});
test("overlapping doses sum and carry across midnight", () => {
  assert.equal(amountAt([drink, drink], at + HOUR), 2 * amountAt([drink], at + HOUR));
  assert.ok(amountAt([drink], at + 20 * HOUR) > 0);
  assert.equal(consumed([drink], at + 24 * HOUR, "UTC"), 0);
});
test("calendar grouping and DST bedtime resolution", () => {
  assert.equal(dayKey(Date.parse("2026-09-08T02:00Z"), "America/New_York"), "2026-09-07");
  assert.equal(
    nextClock(Date.parse("2026-03-08T05:00Z"), "03:30", "America/New_York"),
    Date.parse("2026-03-08T07:30Z"),
  );
  assert.equal(
    nextClock(Date.parse("2026-11-01T04:00Z"), "01:30", "America/New_York"),
    Date.parse("2026-11-01T05:30Z"),
  );
});
test("zero, absent and unreachable bedtime ceilings", () => {
  assert.equal(belowTime([drink], at, 0, 5), null);
  assert.equal(belowTime([drink], at, null, 5), null);
  assert.equal(belowTime([drink], at, 1, 24), null);
  const below = belowTime([drink], at, 25, 5)!;
  assert.ok(below > at + 9 * HOUR);
  assert.ok(amountAt([drink], below, 5) <= 25);
});
test("crossing search waits for absorption peak and future scenario dose", () => {
  const future = { ...drink, at: new Date(at + 10 * HOUR).toISOString() };
  const b = belowTime([future], at, 25, 5)!;
  assert.ok(b > at + 19 * HOUR);
});
test("profile validates skipped targets, zero, ranges and finite inputs", () => {
  assert.ok(validate("profile", defaults()));
  assert.ok(validate("profile", { ...defaults(), dailyMax: 0 }));
  assert.ok(!validate("profile", { ...defaults(), halfLife: 0 }));
  assert.ok(!validate("profile", { ...defaults(), activeMin: 100, activeMax: 20 }));
  assert.ok(!validate("profile", { ...defaults(), dailyMax: NaN }));
  assert.ok(!validate("profile", { ...defaults(), timezone: "bad-zone" }));
  assert.ok(validate("caffeine", { ...drink, quantity: 0.5 }));
  assert.ok(!validate("caffeine", { ...drink, quantity: 0 }));
});
const row: RecordRow = {
  id: crypto.randomUUID(),
  kind: "caffeine",
  data: drink,
  revision: 0,
  deleted: false,
};
test("queue preserves later edits and rebases after acknowledgment", () => {
  let s = queueChange(structuredClone(EMPTY), row);
  const first = s.pending[0];
  s = queueChange(s, { ...row, data: { ...drink, quantity: 2 } });
  s = acceptMutation(s, first, { ...row, revision: 7 });
  assert.equal(s.pending.length, 1);
  assert.equal(s.pending[0].expected, 7);
  assert.equal((s.records[0].data as typeof drink).quantity, 2);
  const merged = mergeRemote(s, [{ ...row, revision: 8 }]);
  assert.equal((merged.records[0].data as typeof drink).quantity, 2);
  assert.equal(merged.cursor, 8);
});
test("backup roundtrip, input rejection and formula-safe CSV", () => {
  const s: State = { records: [row], pending: [], cursor: 0 };
  assert.deepEqual(parseBackup(exportBackup(s)), s.records);
  assert.throws(() => parseBackup('{"app":"other","version":1,"records":[]}'));
  assert.throws(() =>
    parseBackup(JSON.stringify({ app: "caffeine-tracker", version: 1, records: [row, row] })),
  );
  const csv = exportCSV(
    { ...s, records: [{ ...row, data: { ...drink, name: '=HYPERLINK("evil")' } }] },
    "caffeine",
  );
  assert.ok(csv.includes("\"'=HYPERLINK"));
});
test("Legacy profile selection is consistent across devices, edits and backups", () => {
  const older: RecordRow = { ...row, kind: "profile", data: defaults(), revision: 1 };
  const latest = {
    ...older,
    id: crypto.randomUUID(),
    revision: 3,
    data: { ...defaults(), dailyMax: 200 },
  };
  for (const records of [
    [older, latest],
    [latest, older],
  ]) {
    const state = { ...EMPTY, records };
    assert.equal(activeProfile(state)?.id, latest.id);
    assert.deepEqual(
      parseBackup(exportBackup(state)).map((r) => r.id),
      [latest.id],
    );
    assert.equal(stageChanges(state, [older]).pending[0].record.id, latest.id);
    assert.equal(activeProfile(queueChange(state, older))?.id, older.id);
    assert.equal(state.records.length, 2);
  }
});
test("IndexedDB caches are isolated and clearable by owner", async () => {
  await writeState("a", { records: [row], pending: [], cursor: 1 });
  assert.equal((await readState("a")).records.length, 1);
  assert.equal((await readState("b")).records.length, 0);
  await clearState("a");
  assert.equal((await readState("a")).records.length, 0);
});
test("Legacy journals without receipts upgrade in place and retry safely", async () => {
  const db = new PGlite();
  try {
    const sql = (name: string) =>
      readFile(new URL("../supabase/migrations/" + name, import.meta.url), "utf8");
    const base = await sql("001_caffeine.sql"),
      owned = await sql("002_owned_sync.sql"),
      drift = await sql("003_clock_tolerance.sql");
    await db.exec(`
      create role anon; create role authenticated; create schema auth;
      create table auth.users(id uuid primary key);
      create function auth.uid() returns uuid language sql stable as $$
        select current_setting('request.jwt.claim.sub')::uuid $$;
      create sequence public.record_revision;
      create table public.records(owner_id uuid references auth.users, id uuid, kind text,
        data jsonb, revision bigint, deleted boolean default false, updated_at timestamptz,
        primary key(owner_id,id));
    `);
    const owner = crypto.randomUUID(),
      latest = crypto.randomUUID();
    await db.query("insert into auth.users values ($1)", [owner]);
    for (const id of [crypto.randomUUID(), latest])
      await db.query(
        "insert into records(owner_id,id,kind,data,revision) values ($1,$2,'profile',$3,nextval('record_revision'))",
        [owner, id, JSON.stringify(defaults())],
      );
    await assert.rejects(db.exec(owned), /Apply 001_caffeine/);
    await db.exec("rollback");
    for (let i = 0; i < 2; i++) {
      await db.exec(base);
      await db.exec(owned);
      await db.exec(drift);
      await db.exec(drift);
    }
    const validation = await db.query<{ accepted: boolean }>(`
      select public.valid_record('caffeine',jsonb_build_object(
        'name','Test','serving','cup','perServing',96,'quantity',1,
        'at',now()+offset_s*interval '1 second')) as accepted
      from (values (0),(164),(300),(301)) as t(offset_s) order by offset_s`);
    assert.deepEqual(
      validation.rows.map((r) => r.accepted),
      [true, true, true, false],
    );
    await db.exec("set role authenticated");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [owner]);
    assert.equal((await db.query("select * from records")).rows.length, 2);
    const save = async (mid: string, rid: string, kind: string, data: unknown) =>
      (
        await db.query<{ result: { conflict: boolean; record: RecordRow } }>(
          "select public.save_journal_entry($1,$2,$3,$4,$5::jsonb,0,false) as result",
          [owner, mid, rid, kind, JSON.stringify(data)],
        )
      ).rows[0].result;
    const duplicate = await save(crypto.randomUUID(), crypto.randomUUID(), "profile", defaults());
    assert.equal(duplicate.conflict, true);
    assert.equal(duplicate.record.id, latest);
    const mid = crypto.randomUUID(),
      rid = crypto.randomUUID();
    const first = await save(mid, rid, "caffeine", drink);
    assert.equal(first.conflict, false);
    assert.deepEqual(await save(mid, rid, "caffeine", drink), first);
    assert.equal((await save(crypto.randomUUID(), rid, "caffeine", drink)).conflict, true);
    assert.equal((await db.query("select * from records")).rows.length, 3);
  } finally {
    await db.close();
  }
});
test("Postgres: validation, RLS, idempotency, stale conflicts and deletion", async () => {
  const db = new PGlite();
  try {
    await db.exec(
      "create role anon; create role authenticated; create schema auth; create table auth.users(id uuid primary key); create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$; grant usage on schema auth to authenticated; grant execute on function auth.uid() to authenticated;",
    );
    await db.exec(
      await readFile(new URL("../supabase/migrations/001_caffeine.sql", import.meta.url), "utf8"),
    );
    await db.exec(
      await readFile(new URL("../supabase/migrations/002_owned_sync.sql", import.meta.url), "utf8"),
    );
    await db.exec(
      await readFile(
        new URL("../supabase/migrations/003_clock_tolerance.sql", import.meta.url),
        "utf8",
      ),
    );
    const alice = crypto.randomUUID(),
      bob = crypto.randomUUID(),
      id = crypto.randomUUID(),
      mutation = crypto.randomUUID();
    await db.query("insert into auth.users values ($1),($2)", [alice, bob]);
    await db.exec("set role authenticated;");
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [alice]);
    const call = (mid: string, rid: string, data: any, revision = 0, kind = "caffeine") =>
      db.query<{ result: any }>(
        "select public.mutate_record($1,$2,$3,$4::jsonb,$5,false) as result",
        [mid, rid, kind, JSON.stringify(data), revision],
      );
    const first = (await call(mutation, id, drink)).rows[0].result;
    assert.equal(first.conflict, false);
    const repeat = (await call(mutation, id, drink)).rows[0].result;
    assert.deepEqual(repeat, first);
    const stale = (await call(crypto.randomUUID(), id, { ...drink, quantity: 2 })).rows[0].result;
    assert.equal(stale.conflict, true);
    await assert.rejects(
      call(crypto.randomUUID(), crypto.randomUUID(), { ...drink, quantity: -1 }),
    );
    await assert.rejects(
      call(crypto.randomUUID(), crypto.randomUUID(), { ...defaults(), halfLife: 0 }, 0, "profile"),
    );
    await assert.rejects(
      db.query(
        "insert into public.records(owner_id,id,kind,data,revision) values ($1,$2,'caffeine',$3,1)",
        [alice, crypto.randomUUID(), JSON.stringify(drink)],
      ),
    );
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [bob]);
    assert.equal((await db.query("select * from public.records")).rows.length, 0);
    const own = (await call(crypto.randomUUID(), id, drink)).rows[0].result;
    assert.equal(own.conflict, false);
    await db.query("select set_config('request.jwt.claim.sub',$1,false)", [alice]);
    assert.equal((await db.query("select * from public.records")).rows.length, 1);
    const ownedId = crypto.randomUUID(),
      op = crypto.randomUUID();
    const save = (owner: string, mid: string, revision = 0, deleted = false) =>
      db.query<{ result: any }>(
        "select public.save_journal_entry($1,$2,$3,'caffeine',$4::jsonb,$5,$6) as result",
        [owner, mid, ownedId, JSON.stringify(drink), revision, deleted],
      );
    await assert.rejects(save(bob, op), /Session changed/);
    await assert.rejects(
      db.query("select public.delete_journal_account($1)", [bob]),
      /Session changed/,
    );
    const created = (await save(alice, op)).rows[0].result;
    assert.equal(created.conflict, false);
    assert.deepEqual((await save(alice, op)).rows[0].result, created);
    const tombstone = (await save(alice, crypto.randomUUID(), created.record.revision, true))
      .rows[0].result;
    assert.deepEqual(tombstone.record.data, {});
    assert.equal((await save(alice, op)).rows[0].result.conflict, true);
    await db.exec("reset role");
    assert.equal(
      (
        await db.query<{ payload: unknown }>(
          "select result#>'{record,data}' as payload from public.mutation_receipts where mutation_id=$1",
          [op],
        )
      ).rows[0].payload,
      null,
    );
    await db.exec("set role authenticated");
    await db.query("select public.delete_journal_account($1)", [alice]);
    assert.equal((await db.query("select * from public.records")).rows.length, 0);
    await db.exec("reset role");
    assert.equal((await db.query("select * from auth.users where id=$1", [alice])).rows.length, 0);
    assert.equal((await db.query("select * from auth.users where id=$1", [bob])).rows.length, 1);
  } finally {
    await db.close();
  }
});

test("daily totals group fractional and zero doses by the profile timezone", () => {
  const entries = [
    { ...drink, at: "2026-09-08T02:00:00Z", quantity: 0.5 },
    { ...drink, at: "2026-09-08T03:00:00Z", quantity: 2 },
    { ...drink, at: "2026-09-08T12:00:00Z", perServing: 0 },
  ];
  assert.deepEqual(
    [...dailyTotals(entries, "America/New_York")],
    [
      ["2026-09-07", 250],
      ["2026-09-08", 0],
    ],
  );
  assert.equal(dailyTotals([], "UTC").size, 0);
});
test("cached date formatters remain isolated by timezone and display format", () => {
  assert.equal(clockAt(at, "UTC"), "12:00");
  assert.equal(clockAt(at, "America/New_York"), "08:00");
  assert.equal(formatTime(at, "UTC"), "12:00 PM");
  assert.equal(dayKey(at, "UTC"), "2026-09-07");
  assert.equal(clockAt(at, "UTC"), "12:00");
});
test("remote batches update existing and repeated IDs without overwriting pending edits", () => {
  const second = { ...row, id: crypto.randomUUID(), revision: 2 };
  const local = queueChange({ records: [row], pending: [], cursor: 0 }, row);
  const merged = mergeRemote(local, [
    { ...row, revision: 3, deleted: true },
    second,
    { ...second, revision: 4, deleted: true },
  ]);
  assert.equal(merged.records.length, 2);
  assert.equal(merged.records[0].deleted, false);
  assert.equal(merged.records[1].deleted, true);
  assert.equal(merged.records[1].revision, 4);
  assert.equal(merged.cursor, 4);
  assert.equal(local.records.length, 1);
  assert.equal(local.cursor, 0);
});
test("model peaks match labels and fast forecasts match direct samples", () => {
  const entries = [
    drink,
    { ...drink, at: new Date(at + HOUR * 3.42).toISOString() },
    { ...drink, at: new Date(at - HOUR * 22).toISOString() },
  ];
  for (const h of [1, 5, 24]) {
    const k = Math.LN2 / h;
    assert.ok(Math.abs(doseAt(100, Math.log(4 / k) / (4 - k), h) - 100) < 1e-9);
    timeline(entries, at, 865, h).forEach((v, i) =>
      assert.ok(Math.abs(v - amountAt(entries, at + i * 300000, h)) < 1e-8),
    );
  }
  assert.equal(formatTime(Date.parse("2026-06-01T23:59:00Z"), "UTC"), "11:59 PM");
});
test("import rejects schema mismatches and stages a whole batch atomically", () => {
  const bad = [
    { ...row, id: "-".repeat(36) },
    { ...row, data: { ...drink, at: "2026-02-30T00:00:00Z" } },
    { ...row, kind: "profile", data: { ...defaults(), timezone: undefined } },
    { ...row, data: { ...drink, unrecognized: true } },
  ];
  for (const r of bad)
    assert.throws(() =>
      parseBackup(JSON.stringify({ app: "caffeine-tracker", version: 1, records: [r] })),
    );
  const original = stageChanges(EMPTY, [row]);
  const batch = Array.from({ length: 1000 }, () => ({ ...row, id: crypto.randomUUID() }));
  assert.throws(() => stageChanges(original, [...batch, { ...row, kind: "favorite" }]));
  assert.equal(original.pending.length, 1);
  assert.equal(stageChanges(original, batch).pending.length, 1001);
});
test("conflict resolution checks the version shown, including pending deletions", () => {
  const s = queueChange(queueChange(EMPTY, row), { ...row, deleted: true });
  const [first, last] = s.pending;
  const conflict = new Conflict(first, { ...row, revision: 10 }, last.record, last.id);
  const keep = resolveConflict(s, conflict, true);
  assert.equal(keep.pending[0].record.deleted, true);
  assert.equal(keep.pending[0].expected, 10);
  assert.equal(resolveConflict(s, conflict, false).pending.length, 0);
  assert.throws(() => resolveConflict(queueChange(s, row), conflict, true));
});
test("sign-out retains only recoverable edits for their original owner", async () => {
  const id = crypto.randomUUID();
  await writeState(
    id,
    queueChange({ cursor: 45, records: [{ ...row, id: crypto.randomUUID() }], pending: [] }, row),
  );
  await retainPending(id);
  const saved = await readState(id);
  assert.equal(saved.pending.length, 1);
  assert.deepEqual(saved.records, [row]);
  assert.equal(saved.cursor, 0);
  assert.equal((await readState(crypto.randomUUID())).records.length, 0);
});
test("sync isolates permanent validation errors, accepts later edits and stops on account change", async () => {
  const id = crypto.randomUUID(),
    second = { ...row, id: crypto.randomUUID() };
  await writeState(id, stageChanges(EMPTY, [row, second]));
  let current = id,
    sent = 0;
  const rpc = (_name: string, args: Record<string, unknown>) => ({
    abortSignal: async () => {
      assert.equal(args.journal_owner, id);
      sent++;
      if (args.record_id === row.id) return { error: { message: "Invalid record", code: "P0001" } };
      return { data: { record: { ...second, revision: 3 } } };
    },
  });
  const query = {
    select: () => query,
    eq: (k: string, v: string) => {
      assert.equal(k, "owner_id");
      assert.equal(v, id);
      return query;
    },
    gt: () => query,
    order: () => query,
    limit: () => query,
    abortSignal: async () => ({ data: [] }),
  };
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id: current } } } }) },
    rpc,
    from: () => query,
  } as unknown as Parameters<typeof synchronize>[0];
  const result = await synchronize(client, id, () => {});
  assert.equal(result.pending.length, 0);
  assert.equal(result.rejected?.[0].record.id, row.id);
  assert.equal(result.records[1].revision, 3);
  await synchronize(client, id, () => {});
  assert.equal(sent, 2, "routine sync must not replay a permanent rejection");
  const retry = await synchronize(client, id, () => {}, undefined, true);
  assert.equal(sent, 3);
  assert.equal(retry.rejected?.[0].id, result.rejected?.[0].id);
  await writeState(id, stageChanges(retry, [row]));
  current = crypto.randomUUID();
  await assert.rejects(
    synchronize(client, id, () => {}),
    /Session changed/,
  );
  assert.equal(sent, 3);
  assert.equal((await readState(id)).pending.length, 1);
});
test("legacy rejected drinks recover once under their original IDs and revisions", async () => {
  const id = crypto.randomUUID();
  const [legacy] = queueChange(EMPTY, { ...row, revision: 7 }).pending;
  const invalid = {
    ...legacy,
    id: crypto.randomUUID(),
    record: { ...row, id: crypto.randomUUID(), data: { ...drink, quantity: -1 } },
  };
  await writeState(id, {
    ...EMPTY,
    records: [legacy.record, invalid.record],
    rejected: [legacy, invalid],
  });
  const query = {
    select: () => query,
    eq: () => query,
    gt: () => query,
    order: () => query,
    limit: () => query,
    abortSignal: async () => ({ data: [] }),
  };
  let writes = 0;
  const client = {
    auth: { getSession: async () => ({ data: { session: { user: { id } } } }) },
    rpc: (_name: string, args: Record<string, unknown>) => ({
      abortSignal: async () => {
        writes++;
        assert.equal(args.mutation_id, legacy.id);
        assert.equal(args.expected_revision, 7);
        assert.deepEqual(args.record_data, legacy.record.data);
        return { data: { record: { ...legacy.record, revision: 8 } } };
      },
    }),
    from: () => query,
  } as unknown as Parameters<typeof synchronize>[0];
  await synchronize(client, id, () => {});
  const recovered = await synchronize(client, id, () => {});
  assert.equal(writes, 1);
  assert.equal(recovered.records[0].revision, 8);
  assert.deepEqual(recovered.rejected, [invalid]);
  assert.equal(recovered.pending.length, 0);
});
