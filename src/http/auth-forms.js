/**
 * The forms the authentication surface accepts, and the statuses it answers.
 *
 * Validation lives here, in the frontier: the cases of use receive clean values
 * or they do not receive anything. A schema is the contract of the route, so it
 * sits next to the constants that give its numbers a name.
 */

import {z} from 'zod';

/** Shortest address that could exist: `a@b`. */
const MIN_EMAIL_LENGTH = 3;
/** A field that has to carry something carries at least one character. */
const MIN_FIELD_LENGTH = 1;
/** Longest name the sign up form accepts. */
const MAX_NAME_LENGTH = 60;

/** What the sign up form sends. */
const SIGN_UP = z.object({
  email: z.string().min(MIN_EMAIL_LENGTH),
  password: z.string().min(MIN_FIELD_LENGTH),
  firstName: z.string().min(MIN_FIELD_LENGTH).max(MAX_NAME_LENGTH),
});

/** What the sign in form sends. */
const SIGN_IN = z.object({
  email: z.string().min(MIN_EMAIL_LENGTH),
  password: z.string().min(MIN_FIELD_LENGTH),
});

/** What the "I forgot my password" form sends. */
const FORGOT = z.object({
  email: z.string().min(MIN_EMAIL_LENGTH),
});

/** What the "new password" form sends. */
const RESET = z.object({
  token: z.string().min(MIN_FIELD_LENGTH),
  password: z.string().min(MIN_FIELD_LENGTH),
});

/** What the profile form sends. */
const PROFILE = z.object({
  dni: z.string().min(MIN_FIELD_LENGTH),
});

/** Status the answers use. */
const CREATED = 201;
const OK = 200;
const NO_CONTENT = 204;

export {SIGN_UP, SIGN_IN, PROFILE, FORGOT, RESET, CREATED, OK, NO_CONTENT};