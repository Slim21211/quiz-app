import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const directory = mkdtempSync(join(tmpdir(), 'quizroom-sql-'));
const dataDirectory = join(directory, 'data');
const socketDirectory = join(directory, 'socket');
mkdirSync(socketDirectory);
function run(binary, argumentsValue) {
  const result = spawnSync(binary, argumentsValue, { encoding: 'utf8' });
  if (result.status !== 0)
    throw new Error(`${binary} failed: ${result.error?.message || result.stderr || result.stdout}`);
}
function benchmark(database) {
  sql(database, ['-f', 'tests/load-setup.sql']);
  const result = spawnSync(
    'pgbench',
    [
      '-n',
      '-M',
      'prepared',
      '-h',
      socketDirectory,
      '-p',
      '55439',
      '-U',
      'quizroom_test',
      '-c',
      '40',
      '-j',
      '4',
      '-t',
      '1',
      '-r',
      '-f',
      'tests/load-game.sql',
      database,
    ],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) throw new Error(result.error?.message || result.stderr);
  console.log(result.stdout);
  sql(database, [
    '-c',
    `DO $$
  DECLARE standings jsonb;
  BEGIN
    SELECT quiz_standings(id,false) INTO standings FROM quizzes WHERE slug='local-load';
    IF jsonb_array_length(standings->'participants') IS DISTINCT FROM 40 OR EXISTS (
      SELECT 1 FROM jsonb_array_elements(standings->'participants') AS player
      WHERE player->>'score' IS DISTINCT FROM '10' OR player->>'answered_count' IS DISTINCT FROM '10'
    ) THEN RAISE EXCEPTION 'Missing or incorrect scores under load'; END IF;
  END $$;`,
  ]);
}
function sql(database, argumentsValue) {
  run('psql', [
    '-h',
    socketDirectory,
    '-p',
    '55439',
    '-U',
    'quizroom_test',
    '-d',
    database,
    '-v',
    'ON_ERROR_STOP=1',
    ...argumentsValue,
  ]);
}
let started = false;
try {
  run('initdb', [
    '-D',
    dataDirectory,
    '-U',
    'quizroom_test',
    '-A',
    'trust',
    '--encoding=UTF8',
    '--no-locale',
  ]);
  run('pg_ctl', [
    '-D',
    dataDirectory,
    '-l',
    join(directory, 'postgres.log'),
    '-o',
    `-h '' -k ${socketDirectory} -p 55439`,
    'start',
  ]);
  started = true;
  sql('postgres', [
    '-c',
    'CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE service_role BYPASSRLS;',
  ]);
  for (const legacy of [false, true]) {
    const database = legacy ? 'quizroom_test_legacy' : 'quizroom_test_fresh';
    sql('postgres', ['-c', `CREATE DATABASE ${database};`]);
    sql(database, [
      '-c',
      'CREATE SCHEMA storage; CREATE TABLE storage.buckets(id text PRIMARY KEY,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);',
    ]);
    if (legacy) sql(database, ['-f', 'tests/legacy-schema.sql']);
    sql(database, [
      '-f',
      'supabase-schema.sql',
      '-f',
      'supabase/migrations/202612250001_vk_rounds.sql',
      '-f',
      'supabase/migrations/202612280001_answer_media.sql',
      '-f',
      'supabase/migrations/202612280002_round_review_appeals.sql',
      '-f',
      'supabase/migrations/202612300001_quiz_summaries.sql',
      '-f',
      'tests/answer-media.sql',
      '-f',
      'tests/rounds.sql',
      '-f',
      'tests/round-review-appeals.sql',
    ]);
    if (!legacy && process.argv.includes('--load')) benchmark(database);
    if (legacy) sql(database, ['-f', 'tests/legacy-rounds.sql']);
    console.log(`${database}: schema, permissions, round progression and scoring passed.`);
  }
} catch (error) {
  console.error(error instanceof Error ? error.message : 'SQL tests failed.');
  process.exitCode = 1;
} finally {
  if (started) run('pg_ctl', ['-D', dataDirectory, '-m', 'immediate', 'stop']);
  rmSync(directory, { recursive: true, force: true });
}
