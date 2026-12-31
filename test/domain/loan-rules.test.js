/**
 * The rules of asking for a game (P22, RN-01..05).
 *
 * Each test answers one question of the business rules: the code the person
 * gets, and the reason it carries. The refusals are checked in the order the
 * document lists them, because the first one a person can fix is the one worth
 * telling them about.
 */

import assert from 'node:assert/strict';
import test from 'node:test';

import {Dependencies} from '../../src/domain/dependencies.js';
import {EventState} from '../../src/domain/event-state.js';
import {GameState} from '../../src/domain/game-state.js';
import {LoanRules} from '../../src/domain/loan-rules.js';
import {JsDate} from '../../src/infra/time/js-date.js';

const dependencies = Dependencies();
const time = JsDate({Date, Intl});

/** An event open all day, with the block of a request set to 15 minutes. */
const EVENT = {
  id: 'event-1',
  startsAt: '2026-12-30T08:00:00.000Z',
  endsAt: '2026-12-30T22:00:00.000Z',
  timezone: 'Europe/Madrid',
  requestTtlMinutes: 15,
  slots: [{id: 'slot-1', startsAt: '2026-12-30T08:00:00.000Z', endsAt: '2026-12-30T22:00:00.000Z'}],
};

/** Half an hour into the event. */
const AT = Date.parse('2026-12-30T08:30:00.000Z');

/** Somebody of age, with the whole profile written. */
const ACCOUNT = {
  id: 'user-1',
  email: 'ana@example.org',
  firstName: 'Ana',
  lastName: 'Pérez',
  dniMasked: '*****1234',
  adultConfirmedAt: '2026-12-01T10:00:00.000Z',
};

/** A game nobody else has taken. */
const GAME = {id: 'game-1', retired: false, blocked: false, manuallyLent: false, hasActiveLoan: false};

const build = () => LoanRules({
  dependencies,
  time,
  eventState: EventState({time}),
  gameState: GameState(),
});

/** The facts of a request that is in order, so each test changes one thing. */
const factsOf = (changes = {}) => ({
  account: ACCOUNT,
  event: EVENT,
  slots: EVENT.slots,
  game: GAME,
  activeLoan: null,
  at: AT,
  ...changes,
});

test('a person who has not declared being of age is refused (RN-01)', () => {
  const rules = build();
  const refusal = rules.refusalOf(factsOf({account: {...ACCOUNT, adultConfirmedAt: null}}));

  assert.equal(refusal?.code, 'ADULT_REQUIRED');
});

test('a profile without a surname is refused (RN-02)', () => {
  const rules = build();
  const refusal = rules.refusalOf(factsOf({account: {...ACCOUNT, lastName: null}}));

  assert.equal(refusal?.code, 'PROFILE_INCOMPLETE');
});

test('a profile without an identifier is refused (RN-02)', () => {
  const rules = build();
  const refusal = rules.refusalOf(factsOf({account: {...ACCOUNT, dniMasked: null}}));

  assert.equal(refusal?.code, 'PROFILE_INCOMPLETE');
});

test('somebody who already has a loan open is refused (RN-03)', () => {
  const rules = build();
  const refusal = rules.refusalOf(factsOf({activeLoan: {id: 'loan-1', gameId: 'game-9'}}));

  assert.equal(refusal?.code, 'LOAN_ALREADY_ACTIVE');
});

test('a request with the event closed is refused (RN-04)', () => {
  const rules = build();
  const refusal = rules.refusalOf(factsOf({at: Date.parse('2026-12-31T08:00:00.000Z')}));

  assert.equal(refusal?.code, 'EVENT_CLOSED');
});

test('a blocked game is refused, and the refusal says why (RN-05)', () => {
  const rules = build();
  const refusal = rules.refusalOf(factsOf({game: {...GAME, blocked: true}}));

  assert.equal(refusal?.code, 'GAME_NOT_AVAILABLE');
  assert.equal(refusal?.params.reason, 'blocked');
});

test('a game that is already out is refused, and the refusal says why (RN-05)', () => {
  const rules = build();
  const refusal = rules.refusalOf(factsOf({game: {...GAME, hasActiveLoan: true}}));

  assert.equal(refusal?.code, 'GAME_NOT_AVAILABLE');
  assert.equal(refusal?.params.reason, 'on_loan');
});

test('a retired game is refused, even when nothing else is wrong (RN-05)', () => {
  const rules = build();
  const refusal = rules.refusalOf(factsOf({game: {...GAME, retired: true}}));

  assert.equal(refusal?.code, 'GAME_NOT_AVAILABLE');
  assert.equal(refusal?.params.reason, 'retired');
});

test('a request with everything in order is not refused', () => {
  const rules = build();

  assert.equal(rules.refusalOf(factsOf()), null);
});

test('the first refusal is the one the person can fix first (RN-01 before RN-05)', () => {
  const rules = build();
  const refusal = rules.refusalOf(factsOf({
    account: {...ACCOUNT, adultConfirmedAt: null},
    game: {...GAME, blocked: true},
  }));

  assert.equal(refusal?.code, 'ADULT_REQUIRED');
});

test('a request holds the game apart for the minutes the event says (SEC-12)', () => {
  const rules = build();

  assert.equal(rules.expiryOf({event: EVENT, requestedAt: time.toIso(AT)}), '2026-12-30T08:45:00.000Z');
});

test('an event with another block changes how long the request holds the game (SEC-12)', () => {
  const rules = build();
  const event = {...EVENT, requestTtlMinutes: 120};

  assert.equal(rules.expiryOf({event, requestedAt: time.toIso(AT)}), '2026-12-30T10:30:00.000Z');
});

test('the module refuses to be built without dependencies', () => {
  assert.throws(() => LoanRules({}), {message: 'LoanRules needs dependencies'});
});
