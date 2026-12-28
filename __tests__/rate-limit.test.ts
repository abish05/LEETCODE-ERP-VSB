import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_LOGIN_THROTTLE,
  evaluateLoginThrottle,
  evaluateRateLimit,
  ruleFor,
  throttleKeys,
} from "../lib/rate-limit";

describe("rate limit window", () => {
  const rule = { limit: 5, windowSeconds: 60 };

  it("allows up to the limit and refuses past it", () => {
    assert.equal(evaluateRateLimit(4, rule, 10).allowed, true);
    assert.equal(evaluateRateLimit(5, rule, 10).allowed, false);
    assert.equal(evaluateRateLimit(50, rule, 10).allowed, false);
  });

  it("reports remaining budget and a retry hint only once exhausted", () => {
    assert.equal(evaluateRateLimit(2, rule, 10).remaining, 3);
    assert.equal(evaluateRateLimit(2, rule, 10).retryAfterSeconds, 0);
    assert.equal(evaluateRateLimit(5, rule, 10).retryAfterSeconds, 50);
  });

  it("never returns a retry hint below one second", () => {
    assert.equal(evaluateRateLimit(5, rule, 59.9).retryAfterSeconds, 1);
  });

  it("falls back to a default rule for an unknown route", () => {
    assert.deepEqual(ruleFor("nothing.here"), ruleFor("api.default"));
    assert.equal(ruleFor("auth.signin").limit, 10);
  });
});

describe("login throttle", () => {
  const rule = DEFAULT_LOGIN_THROTTLE;

  it("lets an honest mistake through", () => {
    const d = evaluateLoginThrottle({ recentFailures: 2, secondsSinceLastFailure: 5 });
    assert.equal(d.allowed, true);
    assert.equal(d.failuresRemaining, 3);
  });

  it("locks at the threshold", () => {
    const d = evaluateLoginThrottle({ recentFailures: 5, secondsSinceLastFailure: 1 });
    assert.equal(d.allowed, false);
    assert.ok(d.lockedForSeconds > 0);
    assert.match(d.reason ?? "", /Too many failed sign-in attempts/);
  });

  it("doubles the lockout with each further group of failures", () => {
    const first = evaluateLoginThrottle({ recentFailures: 5, secondsSinceLastFailure: 0 });
    const second = evaluateLoginThrottle({ recentFailures: 10, secondsSinceLastFailure: 0 });
    const third = evaluateLoginThrottle({ recentFailures: 15, secondsSinceLastFailure: 0 });
    assert.equal(first.lockedForSeconds, 60);
    assert.equal(second.lockedForSeconds, 120);
    assert.equal(third.lockedForSeconds, 240);
  });

  it("never locks indefinitely", () => {
    const d = evaluateLoginThrottle({ recentFailures: 10_000, secondsSinceLastFailure: 0 });
    assert.equal(d.lockedForSeconds, rule.maxLockoutSeconds);
  });

  it("lets one attempt through once the lockout has elapsed", () => {
    const d = evaluateLoginThrottle({ recentFailures: 5, secondsSinceLastFailure: 61 });
    assert.equal(d.allowed, true);
    assert.equal(d.failuresRemaining, 1, "one chance, then a longer lockout");
  });

  it("treats no prior failure as no elapsed time", () => {
    const d = evaluateLoginThrottle({ recentFailures: 0, secondsSinceLastFailure: null });
    assert.equal(d.allowed, true);
    assert.equal(d.failuresRemaining, rule.maxFailures);
  });
});

describe("throttle keys", () => {
  it("counts against both the account and the address", () => {
    const k = throttleKeys({ email: "  Abish@Example.COM ", ipAddress: "203.0.113.9" });
    assert.equal(k.accountKey, "account:abish@example.com", "email is normalised");
    assert.equal(k.addressKey, "address:203.0.113.9");
  });

  it("still throttles by account when no address is available", () => {
    const k = throttleKeys({ email: "a@b.com", ipAddress: null });
    assert.equal(k.addressKey, null);
    assert.equal(k.accountKey, "account:a@b.com");
  });

  it("keys two different accounts separately", () => {
    // Counting by account alone would let an attacker lock a victim out of
    // their own account; by address alone, a botnet spreads across addresses.
    // Both keys exist precisely so neither failure mode applies.
    const a = throttleKeys({ email: "a@b.com", ipAddress: "1.1.1.1" });
    const b = throttleKeys({ email: "c@d.com", ipAddress: "1.1.1.1" });
    assert.notEqual(a.accountKey, b.accountKey);
    assert.equal(a.addressKey, b.addressKey, "shared address is shared on purpose");
  });
});
