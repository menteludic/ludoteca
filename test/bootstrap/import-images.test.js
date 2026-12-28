import assert from 'node:assert/strict';
import test from 'node:test';

import {ImportImagesCommand} from '../../src/bootstrap/import-images.js';
import {Dependencies} from '../../src/domain/dependencies.js';

/** Bytes that stand for a file. */
const BYTES = new Uint8Array([0xff, 0xd8]);

/** One row of the catalogue waiting for its image, as the database returns it. */
const ROW = {id: 'g1', external_id: 'ext-1', slug: 'catan', name: 'Catán',
  search_name: 'catan', year: 1995, min_players: 3, max_players: 4, min_minutes: 60,
  max_minutes: 120, image_url: 'https://images.ludoya.com/1.jpg', image_path: null,
  image_status: 'pending', is_expansion: 0, base_external_id: null, retired: 0,
  created_at: '2026-12-15T09:00:00.000Z'};

/**
 * Builds the command with doubles that remember what they were asked.
 *
 * @param {{waiting?: object[], dir?: string, limit?: number, answer?: *}} [over] What the
 *   doubles answer.
 * @returns {{command: *, seen: *}} The command and what it did.
 */
const fixture = (over = {}) => {
  const seen = {logs: [], opened: false, written: [], ran: [], closed: false};

  const database = {
    prepare: (sql) => ({
      all: () => (sql.includes('image_status IN') ? (over.waiting ?? [ROW]) : []),
      run: (...args) => seen.ran.push(args),
      get: () => undefined,
    }),
    close: () => {
      seen.closed = true;
    },
  };

  const command = ImportImagesCommand({
    dependencies: Dependencies(),
    openDatabase: () => {
      seen.opened = true;

      return database;
    },
    fs: {
      mkdirSync: () => {},
      writeFileSync: (path) => seen.written.push(path),
      renameSync: () => {},
      existsSync: () => false,
    },
    join: (...parts) => parts.join('/'),
    fetch: async () => (over.answer ?? {ok: true, status: 200,
      url: 'https://images.ludoya.com/1.jpg',
      headers: {get: (name) => (name.toLowerCase() === 'content-type'
        ? 'image/jpeg'
        : null)},
      arrayBuffer: async () => BYTES.buffer.slice(0, BYTES.length)}),
    newId: () => 'nuevo',
    option: (args, flag) => {
      const at = args.indexOf(flag);

      return at === -1 ? null : args[at + 1] ?? null;
    },
    log: (event) => seen.logs.push(event),
    dir: over.dir ?? '/data/images',
    limit: over.limit ?? 1000,
    userAgent: 'ludoteca (asociacion Menteludic)',
  });

  return {command, seen};
};

test('the command fetches what is waiting and says what it did', async () => {
  const {command, seen} = fixture();

  const code = await command.run([]);

  assert.equal(code, 0);
  assert.equal(seen.opened, true);
  assert.deepEqual(seen.written, ['/data/images/g1.jpg.part']);
  assert.deepEqual(seen.ran, [['g1.jpg', 'ok', 'g1']]);
  assert.deepEqual(seen.logs, [{command: 'import:images', dir: '/data/images',
    limit: 1000, downloaded: 1, skipped: 0, failed: 0}]);
  assert.equal(seen.closed, true);
});

test('the directory and how many to go over can be named', async () => {
  const {command, seen} = fixture({dir: '/otro/sitio', limit: 5});

  await command.run(['--limit', '2', '--dir', '/tmp/fotos']);

  assert.deepEqual(seen.written, ['/tmp/fotos/g1.jpg.part']);
  assert.equal(seen.logs[0].dir, '/tmp/fotos');
  assert.equal(seen.logs[0].limit, 2);
});

test('a limit that is not a number is refused before opening anything', async () => {
  const {command, seen} = fixture();

  const code = await command.run(['--limit', 'muchas']);

  assert.equal(code, 2);
  assert.equal(seen.opened, false);
  assert.deepEqual(seen.logs, [{command: 'import:images', error: 'invalid --limit'}]);
});

test('an image that does not arrive leaves the game to try again', async () => {
  const {command, seen} = fixture({answer: {ok: false, status: 404, url: '',
    headers: {get: () => null}, arrayBuffer: async () => BYTES.buffer}});

  const code = await command.run([]);

  assert.equal(code, 0);
  assert.deepEqual(seen.written, []);
  assert.deepEqual(seen.ran, [[null, 'error', 'g1']]);
  assert.equal(seen.logs[0].failed, 1);
});

test('the database is closed even when something goes wrong', async () => {
  const {command, seen} = fixture({waiting: [ROW]});

  await assert.rejects(async () => {
    await command.run(['--dir', 42]);
  });
  assert.equal(seen.closed, true);
});

test('the command says what it needs when a collaborator does not arrive', () => {
  assert.throws(() => ImportImagesCommand({}), /needs dependencies/);
  assert.throws(() => ImportImagesCommand({dependencies: Dependencies()}), /needs openDatabase/);
});
