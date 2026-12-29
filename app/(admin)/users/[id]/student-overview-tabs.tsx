"use client";

import {
  Award,
  Briefcase,
  CalendarDays,
  CheckCircle2,
  ExternalLink,
  FolderGit2,
  GitFork,
  Github,
  Globe,
  Linkedin,
  Plane,
  Star,
  Target,
  Trophy,
} from "lucide-react";

import { EmptyState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";

export interface StudentOverviewDTO {
  account: {
    hasStudentAccount: boolean;
    status: string | null;
    verifiedEmail: string | null;
    lastLoginAt: string | null;
    activatedAt: string | null;
    bio: string | null;
    idCardNo: string | null;
    /** ISO `YYYY-MM-DD`. */
    dateOfBirth: string | null;
    phone: string | null;
    githubUrl: string | null;
    linkedinUrl: string | null;
    classLabel: string | null;
    academicYear: string | null;
    primaryStaff: { name: string; email: string } | null;
  };
  github: {
    username: string;
    profileUrl: string;
    isOAuthConnected: boolean;
    publicReposCount: number | null;
    followersCount: number | null;
    lastSyncedAt: string | null;
    lastSyncError: string | null;
    repositories: Array<{
      id: string;
      name: string;
      fullName: string;
      htmlUrl: string | null;
      description: string | null;
      language: string | null;
      stars: number;
      forks: number;
      isPrivate: boolean;
      pushedAt: string | null;
    }>;
  } | null;
  linkedIn: {
    profileUrl: string | null;
    headline: string | null;
    summary: string | null;
    skills: unknown[];
    verifiedAt: string | null;
    verificationNote: string | null;
    verifiedByName: string | null;
  } | null;
  projects: Array<{
    id: string;
    title: string;
    category: string;
    summary: string;
    techStack: string[];
    repoUrl: string | null;
    deploymentUrl: string | null;
    status: string;
    visibility: string;
    isTeam: boolean;
    memberCount: number;
    reviewComment: string | null;
    updatedAt: string;
    deployment: {
      state: string;
      url: string | null;
      lastStatusCode: number | null;
      lastLatencyMs: number | null;
      lastCheckedAt: string | null;
    } | null;
  }>;
  odRequests: Array<{
    id: string;
    eventName: string;
    organizer: string;
    category: string;
    purpose: string;
    venue: string;
    startAt: string;
    endAt: string;
    status: string;
    classLabel: string | null;
    assignedStaffName: string | null;
    assignedHodName: string | null;
    approvals: Array<{
      id: string;
      stage: string;
      decision: string;
      actorRole: string;
      actorEmail: string | null;
      comment: string | null;
      decidedAt: string;
    }>;
  }>;
  certificates: Array<{
    id: string;
    title: string;
    issuer: string;
    category: string;
    issuedOn: string;
    credentialUrl: string | null;
    verificationStatus: string;
    verifiedAt: string | null;
  }>;
  achievements: Array<{
    id: string;
    title: string;
    eventName: string;
    position: string | null;
    achievedOn: string;
    description: string | null;
    proofUrl: string | null;
    verificationStatus: string;
  }>;
  goals: Array<{
    id: string;
    title: string;
    targetType: string;
    targetValue: number;
    baselineValue: number;
    endsOn: string;
    status: string;
  }>;
  applications: Array<{
    id: string;
    status: string;
    appliedAt: string;
    companyName: string;
    opportunityTitle: string;
    kind: string;
  }>;
  eventRegistrations: Array<{
    id: string;
    status: string;
    registeredAt: string;
    eventTitle: string;
    category: string;
    venue: string;
    startsAt: string;
  }>;
}

function fmtDate(iso: string | null | undefined) {
  if (!iso) return "—";
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? "—"
    : d.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" });
}

/**
 * A birth date is a plain calendar date, not a moment. Formatting its parts
 * directly keeps it off the timezone: `new Date("2005-03-15")` is UTC
 * midnight, which renders as the 14th anywhere west of Greenwich.
 */
function fmtDob(iso: string | null | undefined) {
  if (!iso) return "—";
  const m = iso.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return "—";
  const months = [
    "Jan", "Feb", "Mar", "Apr", "May", "Jun",
    "Jul", "Aug", "Sep", "Oct", "Nov", "Dec",
  ];
  const monthIdx = Number(m[2]) - 1;
  if (monthIdx < 0 || monthIdx > 11) return "—";
  return `${m[3]} ${months[monthIdx]} ${m[1]}`;
}

function statusVariant(status: string): "success" | "warning" | "destructive" | "navy" | "muted" {
  if (["APPROVED", "FACULTY_APPROVED", "VERIFIED", "OFFERED", "COMPLETED", "LIVE", "ONLINE"].includes(status)) return "success";
  if (["REJECTED", "CANCELLED", "OFFLINE", "DOWN"].includes(status)) return "destructive";
  if (status.startsWith("PENDING_") || ["CHANGES_REQUESTED", "UNDER_REVIEW", "SUBMITTED", "SHORTLISTED", "INTERVIEWING"].includes(status)) return "warning";
  if (["PUBLISHED", "ACTIVE", "REGISTERED", "APPLIED"].includes(status)) return "navy";
  return "muted";
}

export function ProfilesTabContent({ overview }: { overview: StudentOverviewDTO }) {
  const { account, github, linkedIn } = overview;
  const effectiveGithub = github?.profileUrl ?? account.githubUrl;
  const effectiveLinkedIn = linkedIn?.profileUrl ?? account.linkedinUrl;

  return (
    <div className="space-y-4">
      <div className="grid gap-4 lg:grid-cols-2">
        {/* GitHub Card */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Github className="size-4" /> GitHub Profile
              </CardTitle>
              <CardDescription>
                {github
                  ? `@${github.username} · ${github.isOAuthConnected ? "OAuth Connected" : "URL Linked"}`
                  : effectiveGithub
                    ? "Profile URL saved on user record"
                    : "Not connected yet"}
              </CardDescription>
            </div>
            {effectiveGithub ? (
              <Button asChild size="sm" variant="outline">
                <a href={effectiveGithub} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="mr-1 size-3.5" /> Open
                </a>
              </Button>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-3">
            {github ? (
              <>
                <div className="flex flex-wrap gap-2 text-xs">
                  <Badge variant={github.isOAuthConnected ? "success" : "muted"}>
                    {github.isOAuthConnected ? "OAuth Verified" : "URL Only"}
                  </Badge>
                  {github.publicReposCount != null ? (
                    <Badge variant="navy">{github.publicReposCount} public repos</Badge>
                  ) : null}
                  {github.followersCount != null ? (
                    <Badge variant="muted">{github.followersCount} followers</Badge>
                  ) : null}
                  {github.lastSyncedAt ? (
                    <Badge variant="muted">Synced {fmtDate(github.lastSyncedAt)}</Badge>
                  ) : null}
                </div>
                {github.lastSyncError ? (
                  <p className="text-xs text-destructive">Sync error: {github.lastSyncError}</p>
                ) : null}
                {github.repositories.length > 0 ? (
                  <div className="space-y-2">
                    <p className="text-xs font-semibold text-muted-foreground">
                      Top Repositories ({github.repositories.length})
                    </p>
                    <div className="grid gap-2">
                      {github.repositories.map((repo) => (
                        <div key={repo.id} className="rounded-md border border-border p-2.5 text-xs">
                          <div className="flex items-start justify-between gap-2">
                            <div className="min-w-0">
                              {repo.htmlUrl ? (
                                <a
                                  href={repo.htmlUrl}
                                  target="_blank"
                                  rel="noopener noreferrer"
                                  className="font-semibold text-primary hover:underline"
                                >
                                  {repo.name}
                                </a>
                              ) : (
                                <span className="font-semibold">{repo.name}</span>
                              )}
                              {repo.description ? (
                                <p className="mt-0.5 line-clamp-1 text-muted-foreground">{repo.description}</p>
                              ) : null}
                            </div>
                            <div className="flex shrink-0 items-center gap-2 text-[11px] text-muted-foreground">
                              {repo.language ? <Badge variant="muted">{repo.language}</Badge> : null}
                              <span className="inline-flex items-center gap-0.5"><Star className="size-3" />{repo.stars}</span>
                              <span className="inline-flex items-center gap-0.5"><GitFork className="size-3" />{repo.forks}</span>
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ) : (
                  <p className="text-xs text-muted-foreground">No synced repositories yet.</p>
                )}
              </>
            ) : !effectiveGithub ? (
              <EmptyState icon={Github} title="No GitHub linked" description="Student has not connected a GitHub account yet." />
            ) : (
              <p className="break-all text-xs text-muted-foreground">{effectiveGithub}</p>
            )}
          </CardContent>
        </Card>

        {/* LinkedIn Card */}
        <Card>
          <CardHeader className="flex flex-row items-start justify-between gap-2 pb-3">
            <div>
              <CardTitle className="flex items-center gap-2 text-base">
                <Linkedin className="size-4" /> LinkedIn Profile
              </CardTitle>
              <CardDescription>
                {linkedIn?.verifiedAt
                  ? `Verified by ${linkedIn.verifiedByName ?? "Faculty"} on ${fmtDate(linkedIn.verifiedAt)}`
                  : effectiveLinkedIn
                    ? "Student-entered profile (pending verification)"
                    : "Not provided yet"}
              </CardDescription>
            </div>
            {effectiveLinkedIn ? (
              <Button asChild size="sm" variant="outline">
                <a href={effectiveLinkedIn} target="_blank" rel="noopener noreferrer">
                  <ExternalLink className="mr-1 size-3.5" /> Open
                </a>
              </Button>
            ) : null}
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            {linkedIn ? (
              <>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge variant={linkedIn.verifiedAt ? "success" : "warning"}>
                    {linkedIn.verifiedAt ? "Faculty Verified" : "Unverified"}
                  </Badge>
                  {account.classLabel ? (
                    <Badge variant="muted">{account.classLabel}</Badge>
                  ) : null}
                </div>
                {linkedIn.headline ? (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Headline</p>
                    <p className="mt-0.5 font-medium text-foreground">{linkedIn.headline}</p>
                  </div>
                ) : null}
                {linkedIn.summary ? (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Summary</p>
                    <p className="mt-0.5 whitespace-pre-line text-muted-foreground">{linkedIn.summary}</p>
                  </div>
                ) : null}
                {linkedIn.skills.length > 0 ? (
                  <div>
                    <p className="text-[11px] font-semibold uppercase tracking-wide text-muted-foreground">Skills</p>
                    <div className="mt-1 flex flex-wrap gap-1.5">
                      {linkedIn.skills.slice(0, 20).map((skill, i) => (
                        <Badge key={i} variant="muted">{String(skill)}</Badge>
                      ))}
                    </div>
                  </div>
                ) : null}
                {linkedIn.verificationNote ? (
                  <p className="rounded-md border border-border bg-muted/40 p-2 text-muted-foreground">
                    Note: {linkedIn.verificationNote}
                  </p>
                ) : null}
              </>
            ) : !effectiveLinkedIn ? (
              <EmptyState icon={Linkedin} title="No LinkedIn added" description="Student has not submitted a LinkedIn profile yet." />
            ) : (
              <p className="break-all text-muted-foreground">{effectiveLinkedIn}</p>
            )}
          </CardContent>
        </Card>
      </div>

      {/* Student Portal Account & Class Summary */}
      <Card className="p-4">
        <div className="grid gap-3 text-xs sm:grid-cols-2 lg:grid-cols-4">
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Student Portal Account</p>
            <div className="mt-1 flex items-center gap-1.5">
              <Badge variant={account.hasStudentAccount ? statusVariant(account.status ?? "ACTIVE") : "muted"}>
                {account.hasStudentAccount ? (account.status ?? "ACTIVE") : "Not activated"}
              </Badge>
              {account.lastLoginAt ? (
                <span className="text-muted-foreground">Last login {fmtDate(account.lastLoginAt)}</span>
              ) : null}
            </div>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Verified M365 Email</p>
            <p className="mt-1 truncate font-medium">{account.verifiedEmail ?? "—"}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Assigned Class</p>
            <p className="mt-1 font-medium">{account.classLabel ?? "Unassigned"}</p>
          </div>
          <div>
            <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">Primary Staff Reviewer</p>
            <p className="mt-1 truncate font-medium">{account.primaryStaff?.name ?? "Unassigned"}</p>
          </div>
        </div>
        {account.idCardNo || account.dateOfBirth || account.phone ? (
          <div className="mt-3 grid gap-3 border-t border-border pt-3 text-xs sm:grid-cols-3">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                ID Card Roll No
              </p>
              <p className="mt-1 font-mono font-medium">{account.idCardNo ?? "—"}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Date of Birth
              </p>
              <p className="mt-1 font-medium">{fmtDob(account.dateOfBirth)}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-muted-foreground">
                Phone
              </p>
              <p className="mt-1 font-mono font-medium">{account.phone ?? "—"}</p>
            </div>
          </div>
        ) : null}
        {account.bio ? (
          <p className="mt-3 border-t border-border pt-3 text-xs text-muted-foreground">
            <strong className="text-foreground">Bio:</strong> {account.bio}
          </p>
        ) : null}
      </Card>
    </div>
  );
}

export function ProjectsTabContent({ projects }: { projects: StudentOverviewDTO["projects"] }) {
  if (projects.length === 0) {
    return (
      <Card>
        <EmptyState icon={FolderGit2} title="No projects yet" description="Projects submitted by or including this student will appear here." />
      </Card>
    );
  }

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      {projects.map((p) => (
        <Card key={p.id}>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div className="min-w-0">
                <CardTitle className="text-base">{p.title}</CardTitle>
                <CardDescription>
                  {p.category} · {p.isTeam ? `Team (${p.memberCount})` : "Solo"} · Updated {fmtDate(p.updatedAt)}
                </CardDescription>
              </div>
              <Badge variant={statusVariant(p.status)}>{p.status.replaceAll("_", " ")}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted-foreground">{p.summary}</p>
            {p.techStack.length > 0 ? (
              <div className="flex flex-wrap gap-1">
                {p.techStack.map((t) => <Badge key={t} variant="muted">{t}</Badge>)}
              </div>
            ) : null}
            <div className="flex flex-wrap items-center gap-2">
              {p.repoUrl ? (
                <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                  <a href={p.repoUrl} target="_blank" rel="noopener noreferrer">
                    <Github className="mr-1 size-3.5" /> Repo
                  </a>
                </Button>
              ) : null}
              {p.deploymentUrl ? (
                <Button asChild size="sm" variant="outline" className="h-7 text-xs">
                  <a href={p.deploymentUrl} target="_blank" rel="noopener noreferrer">
                    <Globe className="mr-1 size-3.5" /> Live Demo
                  </a>
                </Button>
              ) : null}
              {p.deployment ? (
                <Badge variant={statusVariant(p.deployment.state)}>
                  {p.deployment.state.replaceAll("_", " ")}
                  {p.deployment.lastStatusCode ? ` (${p.deployment.lastStatusCode})` : ""}
                </Badge>
              ) : null}
            </div>
            {p.reviewComment ? (
              <p className="rounded-md border border-border bg-muted/40 p-2 text-muted-foreground">
                <strong className="text-foreground">Review note:</strong> {p.reviewComment}
              </p>
            ) : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function ODTabContent({ odRequests }: { odRequests: StudentOverviewDTO["odRequests"] }) {
  if (odRequests.length === 0) {
    return (
      <Card>
        <EmptyState icon={Plane} title="No OD requests" description="On-duty applications submitted by this student will appear here." />
      </Card>
    );
  }

  return (
    <div className="space-y-3">
      {odRequests.map((od) => (
        <Card key={od.id}>
          <CardHeader className="pb-2">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div>
                <CardTitle className="text-base">{od.eventName}</CardTitle>
                <CardDescription>
                  {od.organizer} · {od.category} · {od.venue} · {fmtDate(od.startAt)} – {fmtDate(od.endAt)}
                </CardDescription>
              </div>
              <Badge variant={statusVariant(od.status)}>{od.status.replaceAll("_", " ")}</Badge>
            </div>
          </CardHeader>
          <CardContent className="space-y-3 text-xs">
            <p className="text-muted-foreground">{od.purpose}</p>
            <div className="flex flex-wrap gap-2 text-[11px] text-muted-foreground">
              <span>Class: <strong className="text-foreground">{od.classLabel ?? "—"}</strong></span>
              <span>Staff: <strong className="text-foreground">{od.assignedStaffName ?? "—"}</strong></span>
              <span>HOD: <strong className="text-foreground">{od.assignedHodName ?? "—"}</strong></span>
            </div>
            {od.approvals.length > 0 ? (
              <div className="space-y-1.5 rounded-md border border-border bg-muted/30 p-2.5">
                <p className="font-semibold text-foreground">Approval History</p>
                {od.approvals.map((a) => (
                  <div key={a.id} className="flex flex-wrap items-center justify-between gap-2 text-[11px]">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <Badge variant={statusVariant(a.decision)}>{a.stage} · {a.decision}</Badge>
                      <span className="text-muted-foreground">{a.actorEmail ?? a.actorRole}</span>
                      {a.comment ? <span className="italic text-muted-foreground">“{a.comment}”</span> : null}
                    </div>
                    <span className="text-muted-foreground">{fmtDate(a.decidedAt)}</span>
                  </div>
                ))}
              </div>
            ) : null}
          </CardContent>
        </Card>
      ))}
    </div>
  );
}

export function ExtrasTabContent({ overview }: { overview: StudentOverviewDTO }) {
  const { certificates, achievements, goals, applications, eventRegistrations } = overview;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Award className="size-4" /> Certificates ({certificates.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {certificates.length === 0 ? (
            <p className="text-muted-foreground">No certificates uploaded.</p>
          ) : certificates.map((c) => (
            <div key={c.id} className="flex items-start justify-between gap-2 rounded-md border border-border p-2.5">
              <div>
                <p className="font-medium">{c.title}</p>
                <p className="text-muted-foreground">{c.issuer} · {c.category} · {fmtDate(c.issuedOn)}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <Badge variant={statusVariant(c.verificationStatus)}>{c.verificationStatus}</Badge>
                {c.credentialUrl ? (
                  <a href={c.credentialUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                    <ExternalLink className="size-3.5" />
                  </a>
                ) : null}
              </div>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Trophy className="size-4" /> Achievements ({achievements.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {achievements.length === 0 ? (
            <p className="text-muted-foreground">No achievements recorded.</p>
          ) : achievements.map((a) => (
            <div key={a.id} className="flex items-start justify-between gap-2 rounded-md border border-border p-2.5">
              <div>
                <p className="font-medium">{a.title}{a.position ? ` — ${a.position}` : ""}</p>
                <p className="text-muted-foreground">{a.eventName} · {fmtDate(a.achievedOn)}</p>
              </div>
              <Badge variant={statusVariant(a.verificationStatus)}>{a.verificationStatus}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Target className="size-4" /> Coding Goals ({goals.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {goals.length === 0 ? (
            <p className="text-muted-foreground">No coding goals set.</p>
          ) : goals.map((g) => (
            <div key={g.id} className="flex items-center justify-between gap-2 rounded-md border border-border p-2.5">
              <div>
                <p className="font-medium">{g.title}</p>
                <p className="text-muted-foreground">{g.targetType} · Target {g.targetValue} · Due {fmtDate(g.endsOn)}</p>
              </div>
              <Badge variant={statusVariant(g.status)}>{g.status}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <Briefcase className="size-4" /> Placement Applications ({applications.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-xs">
          {applications.length === 0 ? (
            <p className="text-muted-foreground">No placement applications submitted.</p>
          ) : applications.map((a) => (
            <div key={a.id} className="flex items-center justify-between gap-2 rounded-md border border-border p-2.5">
              <div>
                <p className="font-medium">{a.opportunityTitle}</p>
                <p className="text-muted-foreground">{a.companyName} · {a.kind} · Applied {fmtDate(a.appliedAt)}</p>
              </div>
              <Badge variant={statusVariant(a.status)}>{a.status}</Badge>
            </div>
          ))}
        </CardContent>
      </Card>

      <Card className="lg:col-span-2">
        <CardHeader className="pb-2">
          <CardTitle className="flex items-center gap-2 text-base">
            <CalendarDays className="size-4" /> Campus Event Registrations ({eventRegistrations.length})
          </CardTitle>
        </CardHeader>
        <CardContent className="grid gap-2 text-xs sm:grid-cols-2">
          {eventRegistrations.length === 0 ? (
            <p className="text-muted-foreground">No event registrations yet.</p>
          ) : eventRegistrations.map((ev) => (
            <div key={ev.id} className="flex items-center justify-between gap-2 rounded-md border border-border p-2.5">
              <div>
                <p className="font-medium">{ev.eventTitle}</p>
                <p className="text-muted-foreground">{ev.category} · {ev.venue} · {fmtDate(ev.startsAt)}</p>
              </div>
              <Badge variant={statusVariant(ev.status)}>
                {ev.status === "ATTENDED" ? <CheckCircle2 className="mr-1 size-3" /> : null}
                {ev.status}
              </Badge>
            </div>
          ))}
        </CardContent>
      </Card>
    </div>
  );
}
