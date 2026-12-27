"use client";

import { useState } from "react";
import { Award, ExternalLink, Loader2, Plus } from "lucide-react";
import { toast } from "sonner";

import { EmptyState, ErrorState } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/misc";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { mutateJson, useApi } from "@/lib/hooks";

interface CertPayload {
  certificates: Array<{
    id: string;
    title: string;
    issuer: string;
    category: string;
    issuedOn: string;
    credentialUrl: string | null;
    verificationStatus: string;
  }>;
  achievements: Array<{
    id: string;
    title: string;
    eventName: string;
    position: string | null;
    achievedOn: string;
    proofUrl: string | null;
    verificationStatus: string;
  }>;
}

export default function StudentCertificatesPage() {
  const { data, error, isLoading, mutate } = useApi<CertPayload>("/api/student/certificates");
  const [title, setTitle] = useState("");
  const [issuer, setIssuer] = useState("");
  const [category, setCategory] = useState("COURSE");
  const [issuedOn, setIssuedOn] = useState("");
  const [credentialUrl, setCredentialUrl] = useState("");
  const [saving, setSaving] = useState(false);

  async function addCertificate(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await mutateJson("/api/student/certificates", "POST", {
        kind: "CERTIFICATE",
        title: title.trim(),
        issuer: issuer.trim(),
        category,
        issuedOn,
        credentialUrl: credentialUrl.trim(),
      });
      toast.success("Certificate added (pending faculty verification).");
      setTitle("");
      setIssuer("");
      setIssuedOn("");
      setCredentialUrl("");
      await mutate();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save certificate.");
    } finally {
      setSaving(false);
    }
  }

  if (error) return <Card><ErrorState message={error.message} onRetry={() => mutate()} /></Card>;
  if (isLoading || !data) return <Skeleton className="h-64 w-full" />;

  return (
    <div className="animate-in-up space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Certificates &amp; Achievements</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Add course certifications, hackathon wins, and internship proofs for faculty verification.
        </p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle className="text-base">Add Certificate</CardTitle>
        </CardHeader>
        <CardContent>
          <form onSubmit={addCertificate} className="grid gap-3 sm:grid-cols-5">
            <Input required value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Certificate title" />
            <Input required value={issuer} onChange={(e) => setIssuer(e.target.value)} placeholder="Issuer (e.g. AWS)" />
            <Select value={category} onValueChange={setCategory}>
              <SelectTrigger><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="COURSE">Course</SelectItem>
                <SelectItem value="INTERNSHIP">Internship</SelectItem>
                <SelectItem value="HACKATHON">Hackathon</SelectItem>
                <SelectItem value="COMPETITION">Competition</SelectItem>
                <SelectItem value="OTHER">Other</SelectItem>
              </SelectContent>
            </Select>
            <Input type="date" required value={issuedOn} onChange={(e) => setIssuedOn(e.target.value)} />
            <div className="flex gap-2">
              <Input type="url" value={credentialUrl} onChange={(e) => setCredentialUrl(e.target.value)} placeholder="Proof URL" />
              <Button type="submit" disabled={saving} aria-label="Save certificate">
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Plus className="size-4" />}
              </Button>
            </div>
          </form>
        </CardContent>
      </Card>

      {data.certificates.length === 0 ? (
        <Card>
          <EmptyState icon={Award} title="No certificates added yet" description="Submit your first certificate above." />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.certificates.map((c) => (
            <Card key={c.id}>
              <CardHeader className="pb-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <CardTitle className="text-base">{c.title}</CardTitle>
                    <CardDescription>{c.issuer} · {c.category}</CardDescription>
                  </div>
                  <Badge variant={c.verificationStatus === "VERIFIED" ? "success" : c.verificationStatus === "REJECTED" ? "destructive" : "warning"}>
                    {c.verificationStatus}
                  </Badge>
                </div>
              </CardHeader>
              <CardContent className="flex items-center justify-between text-xs text-muted-foreground">
                <span>Issued {new Date(c.issuedOn).toLocaleDateString("en-IN", { dateStyle: "medium" })}</span>
                {c.credentialUrl ? (
                  <a href={c.credentialUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                    View <ExternalLink className="size-3" />
                  </a>
                ) : null}
              </CardContent>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
