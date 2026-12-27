import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import {
  buildPortalSwitchHref,
  getPortalCopy,
  resolveLoginPortal,
} from "../lib/login-portal";

describe("Login portal resolution & toggle state synchronization", () => {
  it("ignores ?portal= and cross-portal callbackUrl on Production custom domains", () => {
    assert.equal(
      resolveLoginPortal({
        hostPortal: "student",
        isSharedPortalHost: false,
        searchPortal: "management",
        callbackUrl: "/dashboard",
      }),
      "student",
    );

    assert.equal(
      resolveLoginPortal({
        hostPortal: "management",
        isSharedPortalHost: false,
        searchPortal: "student",
        callbackUrl: "/student/dashboard",
      }),
      "management",
    );
  });

  it("honors ?portal= switching on shared Preview / localhost hosts", () => {
    assert.equal(
      resolveLoginPortal({
        hostPortal: "management",
        isSharedPortalHost: true,
        searchPortal: "student",
        callbackUrl: "/dashboard",
      }),
      "student",
    );

    assert.equal(
      resolveLoginPortal({
        hostPortal: "management",
        isSharedPortalHost: true,
        searchPortal: "management",
        callbackUrl: "/student/dashboard",
      }),
      "management",
    );

    // Falls back to student-scoped callbackUrl when ?portal is omitted or invalid.
    assert.equal(
      resolveLoginPortal({
        hostPortal: "management",
        isSharedPortalHost: true,
        searchPortal: "invalid",
        callbackUrl: "/student/leetcode",
      }),
      "student",
    );

    // Defaults to management when neither param specifies student.
    assert.equal(
      resolveLoginPortal({
        hostPortal: "management",
        isSharedPortalHost: true,
      }),
      "management",
    );
  });

  it("builds safe portal switch URLs and neutralizes cross-portal or open redirects", () => {
    assert.equal(
      buildPortalSwitchHref("student", "/dashboard"),
      "/login?portal=student&callbackUrl=%2Fstudent%2Fdashboard",
    );
    assert.equal(
      buildPortalSwitchHref("student", "/student/projects"),
      "/login?portal=student&callbackUrl=%2Fstudent%2Fprojects",
    );
    assert.equal(
      buildPortalSwitchHref("management", "/student/dashboard"),
      "/login?portal=management&callbackUrl=%2Fdashboard",
    );
    assert.equal(
      buildPortalSwitchHref("student", "https://evil.example.invalid"),
      "/login?portal=student&callbackUrl=%2Fstudent%2Fdashboard",
    );
  });

  it("renders distinct heading, description, button label, and notice for Student vs Management", () => {
    const studentCopy = getPortalCopy("student");
    const mgmtCopy = getPortalCopy("management");

    assert.equal(studentCopy.cardHeading, "Student sign-in");
    assert.equal(mgmtCopy.cardHeading, "Faculty & Admin sign-in");
    assert.equal(mgmtCopy.cardEyebrow, "CONTROL UNIT");
    assert.equal(studentCopy.cardEyebrow, "Student Portal");
    assert.notEqual(studentCopy.cardDescription, mgmtCopy.cardDescription);
    assert.notEqual(studentCopy.buttonLabel, mgmtCopy.buttonLabel);
    assert.notEqual(studentCopy.noticeBody, mgmtCopy.noticeBody);
    assert.match(studentCopy.noticeBody, /activation code/i);
    assert.match(mgmtCopy.noticeBody, /pre-authorized/i);
  });

  it("wires URL sync, copy updates, callback sanitation, and lt.portal-intent cookie end-to-end", () => {
    const root = process.cwd();
    const pageSrc = readFileSync(join(root, "app/login/page.tsx"), "utf8");
    const formSrc = readFileSync(join(root, "app/login/login-form.tsx"), "utf8");
    const actionSrc = readFileSync(join(root, "app/login/actions.ts"), "utf8");

    assert.match(pageSrc, /resolveLoginPortal\(/);
    assert.match(pageSrc, /LoginPortalView/);
    assert.match(formSrc, /router\.replace\(buildPortalSwitchHref\(/);
    assert.match(formSrc, /getPortalCopy\(activePortal\)/);
    assert.match(formSrc, /name="callbackUrl" value=\{effectiveCallback\}/);
    assert.match(formSrc, /name="portal" value=\{activePortal\}/);
    assert.match(actionSrc, /isSharedPortalHost/);
    assert.match(actionSrc, /PORTAL_INTENT_COOKIE/);
  });
});
