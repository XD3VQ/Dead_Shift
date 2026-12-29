const { PGlite } = require('@electric-sql/pglite');
const assert = require('node:assert/strict');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');

const account = '10000000-0000-4000-8000-000000000001';
const db = new PGlite();

function asPlayer(role, sql, params = []) {
  return db.transaction(async tx => {
    await tx.exec(role === 'authenticated' ? 'set local role authenticated' : 'set local role anon');
    await tx.query("select set_config('request.jwt.claim.sub', $1, true)", [role === 'authenticated' ? account : '']);
    return (await tx.query(sql, params)).rows;
  });
}

(async () => {
  try {
    await db.exec(`
      create role anon;
      create role authenticated;
      create schema auth;
      create table auth.users (id uuid primary key);
      create function auth.uid() returns uuid language sql stable as
      $$select nullif(current_setting('request.jwt.claim.sub', true), '')::uuid$$;
      grant usage on schema auth to anon, authenticated;
    `);
    for (const file of ['supabase-setup.sql', 'supabase-account-setup.sql', 'supabase-leaderboards.sql',
      'supabase-coop-leaderboards.sql', 'supabase-coop-leaderboards.sql']) {
      await db.exec(readFileSync(resolve(__dirname, '..', file), 'utf8'));
    }
    await db.query('insert into auth.users values ($1)', [account]);
    await asPlayer('authenticated', "select public.set_my_username('TestPlayer')");
    const submit = 'select public.submit_coop_score($1, $2, $3, $4) as result';
    const standings = 'select * from public.get_coop_leaderboard($1, $2)';
    await assert.rejects(asPlayer('anon', submit, ['Endless', 'Easy', 20, 2]));
    await assert.rejects(asPlayer('authenticated', 'select * from public.coop_leaderboard_scores'));
    assert.deepEqual((await asPlayer('authenticated', submit, ['Dark PvP', 'Easy', 20, 2]))[0].result, {error:'score_invalid'});
    for (const [mode, difficulty, score] of [
      ['Endless', 'Easy', 20], ['Endless', 'Easy', 19], ['Endless', 'Nightmare', 80], ['Regular', 'Easy', 90]
    ]) {
      assert.deepEqual((await asPlayer('authenticated', submit, [mode, difficulty, score, 2]))[0].result, {submitted:true});
    }
    assert.deepEqual(await asPlayer('anon', standings, ['Endless', 'Easy']), [
      {player_name:'TestPlayer', score:20, kills:2, equipped_cosmetic:null}
    ]);
    assert.equal((await asPlayer('anon', standings, ['Endless', 'Nightmare']))[0].score, 80);
    assert.equal((await asPlayer('anon', standings, ['Regular', 'Easy']))[0].score, 90);
    assert.deepEqual(await asPlayer('anon', "select * from public.get_mode_leaderboard('Endless','Easy')"), []);
    await db.query('delete from auth.users where id = $1', [account]);
    assert.deepEqual(await asPlayer('anon', standings, ['Endless', 'Easy']), []);
    console.log('Co-op SQL passed: rerun, permissions, best score, mode and difficulty filters, solo isolation, and account deletion.');
  } finally {
    await db.close();
  }
})().catch(error => { console.error(error); process.exitCode = 1; });
