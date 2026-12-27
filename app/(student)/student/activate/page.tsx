"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { AlertCircle, KeyRound, Loader2, ShieldCheck } from "lucide-react";

import { CollegeLogo } from "@/components/brand";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { COLLEGE_NAME } from "@/lib/constants";
import { mutateJson } from "@/lib/hooks";

export default function StudentActivatePage() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setSubmitting(true);
    setError(null);
    try {
      const res = await mutateJson<{ activated: boolean; redirectTo: string }>(
        "/api/student/activate",
        "POST",
        { code: code.trim() },
      );
      router.replace(res.redirectTo || "/student/dashboard");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Activation failed.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className="flex min-h-dvh flex-col items-center justify-center bg-background px-6 py-12">
      <div className="w-full max-w-md rounded-2xl border border-border bg-card p-8 shadow-sm sm:p-10">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="mb-4 grid size-14 place-items-center rounded-2xl bg-primary/10 text-primary">
            <KeyRound className="size-7" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight">Activate student account</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            Your Microsoft 365 account was verified, but is not yet linked to a
            student record. Enter the one-time activation code issued by your
            department or administrator.
          </p>
        </div>

        <form onSubmit={submit} className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="act-code">One-time activation code</Label>
            <Input
              id="act-code"
              required
              autoFocus
              value={code}
              onChange={(e) => setCode(e.target.value.toUpperCase())}
              placeholder="XXXX-XXXX-XXXX-XXXX"
              className="text-center font-mono tracking-widest"
            />
            <p className="text-xs text-muted-foreground">
              For security, accounts cannot be claimed with a register number alone.
            </p>
          </div>

          {error ? (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2.5 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" />
              <span>{error}</span>
            </div>
          ) : null}

          <Button type="submit" variant="navy" className="w-full" disabled={submitting}>
            {submitting ? (
              <Loader2 className="size-4 animate-spin" />
            ) : (
              <ShieldCheck className="size-4" />
            )}
            Verify &amp; activate
          </Button>
        </form>

        <div className="mt-6 flex items-center justify-center gap-2 border-t border-border pt-4 text-xs text-muted-foreground">
          <CollegeLogo size={20} />
          <span>{COLLEGE_NAME}</span>
        </div>
      </div>
    </main>
  );
}
