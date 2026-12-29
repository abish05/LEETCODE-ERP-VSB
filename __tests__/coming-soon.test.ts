import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";

import { NAV_SECTIONS } from "../components/layout/nav-items";
import { PLANNED_MODULE_ROLES } from "../lib/roles";

const root = join(__dirname, "..");
const read = (p: string) => readFileSync(join(root, p), "utf8");

const ADMIN_PLANNED = ["library", "hostel", "transport", "finance"] as const;
const STUDENT_PLANNED = ["fees", "library", "hostel", "transport"] as const;

describe("planned modules are marked, not faked", () => {
  it("every admin planned module has a page", () => {
    for (const m of ADMIN_PLANNED) {
      assert.ok(
        existsSync(join(root, "app/(admin)", m, "page.tsx")),
        `app/(admin)/${m}/page.tsx is missing — the nav link would 404`,
      );
    }
  });

  it("every student planned module has a page", () => {
    for (const m of STUDENT_PLANNED) {
      assert.ok(
        existsSync(join(root, "app/(student)/student/(portal)", m, "page.tsx")),
        `student ${m} page is missing — the nav link would 404`,
      );
    }
  });

  it("every nav item marked coming soon resolves to a real page", () => {
    const flagged = NAV_SECTIONS.flatMap((s) => s.items).filter(
      (i) => i.comingSoon,
    );
    assert.ok(flagged.length > 0, "no nav item is marked comingSoon");
    for (const item of flagged) {
      const rel = item.href.replace(/^\//, "");
      assert.ok(
        existsSync(join(root, "app/(admin)", rel, "page.tsx")),
        `${item.href} is in the nav but has no page`,
      );
    }
  });

  it("the student nav marks the planned modules", () => {
    const shell = read("components/student/student-shell.tsx");
    for (const m of STUDENT_PLANNED) {
      const line = shell
        .split("\n")
        .find((l) => l.includes(`"/student/${m}"`));
      assert.ok(line, `/student/${m} is not in the student nav`);
      assert.match(
        line,
        /comingSoon: true/,
        `/student/${m} is in the nav without the coming-soon marker`,
      );
    }
  });

  it("a planned page never reads the database", () => {
    // The whole point is that nothing is recorded yet. A page that starts
    // querying would show partial data under a "coming soon" heading.
    const pages = [
      ...ADMIN_PLANNED.map((m) => `app/(admin)/${m}/page.tsx`),
      ...STUDENT_PLANNED.map(
        (m) => `app/(student)/student/(portal)/${m}/page.tsx`,
      ),
    ];
    for (const p of pages) {
      const src = read(p);
      assert.doesNotMatch(src, /prisma/, `${p} reads the database`);
      assert.doesNotMatch(src, /fetch\(/, `${p} calls an API`);
    }
  });

  it("the page text does not imply records exist", () => {
    for (const m of STUDENT_PLANNED) {
      const src = read(`app/(student)/student/(portal)/${m}/page.tsx`);
      assert.match(
        src,
        /Nothing is being recorded here yet/,
        `student ${m} page does not state that nothing is recorded`,
      );
    }
  });

  it("nav and server guard agree on who sees the planned modules", () => {
    // Both read PLANNED_MODULE_ROLES from lib/roles, so this pins the import
    // rather than a copied array.
    const guard = read("components/shared/planned-module.tsx");
    assert.match(guard, /PLANNED_MODULE_ROLES/);
    assert.match(guard, /from "@\/lib\/roles"/);
    assert.doesNotMatch(
      guard,
      /PLANNED_MODULE_ROLES\s*(:|=)\s*\[/,
      "planned-module.tsx declares its own copy of the role list",
    );

    const nav = read("components/layout/nav-items.ts");
    assert.doesNotMatch(
      nav,
      /PLANNED_MODULE_ROLES\s*(:|=)\s*\[/,
      "nav-items.ts declares its own copy of the role list",
    );

    for (const item of NAV_SECTIONS.flatMap((s) => s.items).filter(
      (i) => i.comingSoon,
    )) {
      assert.deepEqual(
        item.allowedRoles,
        PLANNED_MODULE_ROLES,
        `${item.href} is not restricted to the planned-module roles`,
      );
    }
  });

  it("the planned pages are gated on the server, not only in the nav", () => {
    for (const m of ADMIN_PLANNED) {
      const src = read(`app/(admin)/${m}/page.tsx`);
      assert.match(
        src,
        /renderPlannedModule/,
        `app/(admin)/${m}/page.tsx bypasses the server guard`,
      );
    }
    assert.match(read("components/shared/planned-module.tsx"), /redirect\(/);
  });
});
