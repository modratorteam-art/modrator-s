import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PGlite } from "@electric-sql/pglite";

const USER_A = "11111111-1111-4111-8111-111111111111";
const USER_B = "22222222-2222-4222-8222-222222222222";
const CLIENT_A = "modrator_test_client_a";
const CLIENT_B = "modrator_test_client_b";
const REDIRECT = "https://dafter.example/oauth/callback";
const CHALLENGE = "A".repeat(43);

let db: PGlite;

async function redeem(codeHash: string, challenge = CHALLENGE, clientId = CLIENT_A, prefix = "a") {
  return db.query<{ user_id: string; scopes: string[]; result: string }>(
    `select * from public.oauth_redeem_authorization_code(
      $1, $2, $3, $4, $5, $6, now() + interval '30 minutes', now() + interval '30 days'
    )`,
    [codeHash, clientId, REDIRECT, challenge, `${prefix}-access-hash`, `${prefix}-refresh-hash`],
  );
}

async function insertCode(codeHash: string, userId = USER_A) {
  await db.query(
    `insert into public.oauth_authorization_codes
      (code_hash, client_id, user_id, redirect_uri, scopes, code_challenge, expires_at)
     values ($1, $2, $3, $4, array['user:profile']::text[], $5, now() + interval '60 seconds')`,
    [codeHash, CLIENT_A, userId, REDIRECT, CHALLENGE],
  );
}

describe("OAuth database transactions", () => {
  beforeEach(async () => {
    db = new PGlite();
    await db.exec(`
      create role anon;
      create role authenticated;
      create role service_role;
      create schema auth;
      create table auth.users(id uuid primary key);
    `);
    const migrationDirectory = resolve(process.cwd(), "supabase/migrations");
    await db.exec(
      await readFile(
        resolve(migrationDirectory, "20261205040122_user_level_dafter_oauth.sql"),
        "utf8",
      ),
    );
    await db.exec(
      await readFile(resolve(migrationDirectory, "20261205040402_oauth_atomic_grants.sql"), "utf8"),
    );
    await db.query("insert into auth.users(id) values ($1),($2)", [USER_A, USER_B]);
    await db.query(
      `insert into public.oauth_clients(client_id,client_secret_hash,client_secret_last4,name,redirect_uris,allowed_scopes)
       values ($1,'salt.hash','1234','Dafter A',$3,array['user:profile']::text[]),
              ($2,'salt.hash','5678','Dafter B',$3,array['user:profile']::text[])`,
      [CLIENT_A, CLIENT_B, [REDIRECT]],
    );
  });

  afterEach(async () => {
    await db.close();
  });

  it("does not consume a code with the wrong PKCE challenge and redeems a valid code once", async () => {
    await insertCode("one-time-code-hash");
    await expect(redeem("one-time-code-hash", "B".repeat(43))).rejects.toThrow();
    const unused = await db.query<{ used_at: string | null }>(
      "select used_at from public.oauth_authorization_codes where code_hash = $1 limit 1",
      ["one-time-code-hash"],
    );
    expect(unused.rows[0]?.used_at).toBeNull();

    const issued = await redeem("one-time-code-hash");
    expect(issued.rows[0]?.user_id).toBe(USER_A);
    expect(issued.rows[0]?.scopes).toEqual(["user:profile"]);
    await expect(redeem("one-time-code-hash")).rejects.toThrow();
    const tokens = await db.query<{ token_hash: string; user_id: string; client_id: string }>(
      "select token_hash,user_id,client_id from public.oauth_issued_user_tokens limit 2",
    );
    expect(tokens.rows).toHaveLength(1);
    expect(tokens.rows[0]).toMatchObject({
      token_hash: "a-access-hash",
      user_id: USER_A,
      client_id: CLIENT_A,
    });
  });

  it("binds each authorization grant to its user and denies browser reads of token tables", async () => {
    await insertCode("user-b-code", USER_B);
    await redeem("user-b-code", CHALLENGE, CLIENT_A, "b");
    const grants = await db.query<{ user_id: string }>(
      "select user_id from public.oauth_issued_user_tokens limit 5",
    );
    expect(grants.rows).toEqual([{ user_id: USER_B }]);

    await db.exec("set role authenticated");
    await expect(
      db.query("select token_hash from public.oauth_issued_user_tokens limit 1"),
    ).rejects.toThrow();
    await db.exec("reset role");
  });

  it("rotates refresh tokens atomically and revokes the family if an old token is replayed", async () => {
    await insertCode("refresh-code");
    await redeem("refresh-code");
    const rotated = await db.query(
      `select * from public.oauth_rotate_refresh_token(
        $1,$2,$3,$4,now()+interval '30 minutes',now()+interval '30 days'
      )`,
      ["a-refresh-hash", CLIENT_A, "rotated-access-hash", "rotated-refresh-hash"],
    );
    expect(rotated.rows[0]).toMatchObject({
      result: "rotated",
      user_id: USER_A,
      client_id: CLIENT_A,
    });

    const wrongClient = await db.query<{ result: string }>(
      `select * from public.oauth_rotate_refresh_token(
        $1,$2,$3,$4,now()+interval '30 minutes',now()+interval '30 days'
      )`,
      ["rotated-refresh-hash", CLIENT_B, "foreign-access-hash", "foreign-refresh-hash"],
    );
    expect(wrongClient.rows[0]?.result).toBe("invalid");

    const reused = await db.query<{ result: string }>(
      `select * from public.oauth_rotate_refresh_token(
        $1,$2,$3,$4,now()+interval '30 minutes',now()+interval '30 days'
      )`,
      ["a-refresh-hash", CLIENT_A, "replay-access-hash", "replay-refresh-hash"],
    );
    expect(reused.rows[0]?.result).toBe("reuse");
    const stored = await db.query<{ revoked_at: string | null; token_hash: string }>(
      "select revoked_at,token_hash from public.oauth_issued_user_tokens limit 1",
    );
    expect(stored.rows[0]?.revoked_at).not.toBeNull();
    expect(stored.rows[0]?.token_hash).toBe("rotated-access-hash");
  });
});
