"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Loader2, Save } from "lucide-react";
import { toast } from "sonner";

import { ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox, Skeleton } from "@/components/ui/misc";
import { mutateJson, useApi } from "@/lib/hooks";

interface LinkedInResponse {
  profile: {
    profileUrl: string | null;
    headline: string | null;
    summary: string | null;
    skills: string[];
    certifications: string[];
    achievements: string[];
    verifiedAt: string | null;
    verifiedBy: { name: string; role: string } | null;
    verificationNote: string | null;
    consentGivenAt: string | null;
  } | null;
}

export default function StudentLinkedInPage() {
  const { data, error, isLoading, mutate } = useApi<LinkedInResponse>("/api/student/linkedin");
  const [profileUrl, setProfileUrl] = useState("");
  const [headline, setHeadline] = useState("");
  const [summary, setSummary] = useState("");
  const [skillsText, setSkillsText] = useState("");
  const [certsText, setCertsText] = useState("");
  const [achText, setAchText] = useState("");
  const [consent, setConsent] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    const p = data?.profile;
    if (!p) return;
    setProfileUrl(p.profileUrl ?? "");
    setHeadline(p.headline ?? "");
    setSummary(p.summary ?? "");
    setSkillsText((p.skills ?? []).join(", "));
    setCertsText((p.certifications ?? []).join("\n"));
    setAchText((p.achievements ?? []).join("\n"));
    setConsent(Boolean(p.consentGivenAt));
  }, [data]);

  async function save(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await mutateJson("/api/student/linkedin", "PUT", {
        profileUrl: profileUrl.trim(),
        headline: headline.trim(),
        summary: summary.trim(),
        skills: skillsText
          .split(",")
          .map((s) => s.trim())
          .filter(Boolean),
        certifications: certsText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        achievements: achText
          .split("\n")
          .map((s) => s.trim())
          .filter(Boolean),
        consent,
      });
      toast.success("LinkedIn profile saved.");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save profile.");
    } finally {
      setSaving(false);
    }
  }

  if (error) {
    return (
      <Card>
        <ErrorState message={error.message} onRetry={() => mutate()} />
      </Card>
    );
  }
  if (isLoading || !data) return <Skeleton className="h-80 w-full" />;

  const verified = Boolean(data.profile?.verifiedAt);

  return (
    <div className="animate-in-up space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">My LinkedIn</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Student-entered profile information with optional faculty verification. We never scrape LinkedIn.
          </p>
        </div>
        <Badge variant={verified ? "success" : "muted"}>
          {verified ? (
            <>
              <CheckCircle2 className="size-3.5" /> Faculty verified
            </>
          ) : (
            "Student-submitted"
          )}
        </Badge>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Profile Details</CardTitle>
          <CardDescription>
            Editing any field resets faculty verification until re-reviewed.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={save} className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="li-url">LinkedIn Profile URL</Label>
              <Input
                id="li-url"
                type="url"
                value={profileUrl}
                onChange={(e) => setProfileUrl(e.target.value)}
                placeholder="https://www.linkedin.com/in/your-handle"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="li-head">Headline</Label>
              <Input
                id="li-head"
                value={headline}
                onChange={(e) => setHeadline(e.target.value)}
                placeholder="Aspiring Software Engineer | Full-Stack & DSA"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="li-sum">Summary</Label>
              <textarea
                id="li-sum"
                rows={3}
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
              />
            </div>

            <div className="space-y-2">
              <Label htmlFor="li-skills">Skills (comma-separated)</Label>
              <Input
                id="li-skills"
                value={skillsText}
                onChange={(e) => setSkillsText(e.target.value)}
                placeholder="TypeScript, Next.js, PostgreSQL, Python"
              />
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-2">
                <Label htmlFor="li-certs">Certifications (one per line)</Label>
                <textarea
                  id="li-certs"
                  rows={3}
                  value={certsText}
                  onChange={(e) => setCertsText(e.target.value)}
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="li-ach">Achievements (one per line)</Label>
                <textarea
                  id="li-ach"
                  rows={3}
                  value={achText}
                  onChange={(e) => setAchText(e.target.value)}
                  className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                />
              </div>
            </div>

            <label className="flex items-start gap-2.5 text-xs text-muted-foreground">
              <Checkbox checked={consent} onCheckedChange={(v) => setConsent(Boolean(v))} />
              <span>
                I consent to displaying this self-submitted profile internally to authorized faculty and institutional leadership.
              </span>
            </label>

            <Button type="submit" disabled={saving}>
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              Save profile
            </Button>
          </form>
        </CardContent>
      </Card>
    </div>
  );
}
