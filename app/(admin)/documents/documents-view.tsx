"use client";

import { useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Download,
  FileText,
  Loader2,
  ShieldAlert,
  Upload,
} from "lucide-react";

import { PageHeader } from "@/components/shared/page-header";
import { StatCard } from "@/components/shared/stat-card";
import { EmptyState, ErrorState, LoadingRows } from "@/components/shared/states";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useApi } from "@/lib/hooks";
import { formatDateTime } from "@/lib/utils";

/** Kept in step with DOCUMENT_TYPE_SECTION in lib/documents/storage-folders.ts. */
const DOCUMENT_TYPES = [
  "STUDENT_PHOTO",
  "STUDENT_ID_PROOF",
  "STUDENT_MARKSHEET",
  "STUDENT_TRANSFER_CERTIFICATE",
  "STUDENT_COMMUNITY_CERTIFICATE",
  "STUDENT_MEDICAL_RECORD",
  "OD_SUPPORTING",
  "EXAM_ANSWER_SCRIPT",
  "EXAM_RESULT_SHEET",
  "PLACEMENT_OFFER_LETTER",
  "PLACEMENT_RESUME",
  "COURSE_CERTIFICATE",
  "ACHIEVEMENT_CERTIFICATE",
  "STAFF_QUALIFICATION",
  "STAFF_APPOINTMENT_ORDER",
  "CIRCULAR",
  "LIBRARY_RECORD",
  "HOSTEL_RECORD",
  "TRANSPORT_DOCUMENT",
] as const;

interface DocumentRow {
  id: string;
  ownerType: string;
  ownerId: string | null;
  department: string | null;
  documentType: string;
  originalFileName: string;
  mimeType: string;
  originalFileSize: number;
  finalFileSize: number | null;
  compressionOutcome: string | null;
  uploadStatus: string;
  verificationStatus: string;
  isSensitive: boolean;
  academicYear: string | null;
  uploadedAt: string;
  verifiedAt: string | null;
  failureReason: string | null;
}

interface DocumentsResponse {
  documents: DocumentRow[];
  storageConfigured: boolean;
  maxUploadBytes: number;
  sensitiveVisible: boolean;
  scope: { department: string | null; level: string };
}

function humanSize(bytes: number | null): string {
  if (bytes === null) return "—";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function label(value: string): string {
  return value.replace(/_/g, " ").toLowerCase().replace(/^./, (c) => c.toUpperCase());
}

export function DocumentsView({
  canUpload,
  scopeLabel,
}: {
  canUpload: boolean;
  scopeLabel: string;
}) {
  const { data, error, isLoading, mutate } = useApi<DocumentsResponse>("/api/documents");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "error"; text: string } | null>(null);
  const formRef = useRef<HTMLFormElement>(null);

  const rows = useMemo(() => {
    const all = data?.documents ?? [];
    const q = search.trim().toLowerCase();
    return all.filter(
      (d) =>
        (!typeFilter || d.documentType === typeFilter) &&
        (!q ||
          d.originalFileName.toLowerCase().includes(q) ||
          d.documentType.toLowerCase().includes(q) ||
          (d.department ?? "").toLowerCase().includes(q)),
    );
  }, [data, search, typeFilter]);

  const stored = rows.filter((d) => d.uploadStatus === "STORED").length;
  const failed = rows.filter((d) => d.uploadStatus === "FAILED").length;

  async function handleUpload(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setNotice(null);
    setBusy(true);
    try {
      const body = new FormData(event.currentTarget);
      const response = await fetch("/api/documents", { method: "POST", body });
      const payload = (await response.json()) as { error?: string; documentId?: string };
      if (!response.ok) {
        setNotice({ kind: "error", text: payload.error ?? `Upload failed (${response.status}).` });
        return;
      }
      setNotice({ kind: "ok", text: "Stored." });
      formRef.current?.reset();
      await mutate();
    } catch {
      setNotice({ kind: "error", text: "Upload failed before it reached the server." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="space-y-6">
      <PageHeader
        title="Documents"
        description={`Documents across ${scopeLabel}. Files are stored in SharePoint; this list holds only their metadata.`}
      />

      {data && !data.storageConfigured && (
        <Card className="border-amber-300 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/30 dark:text-amber-200">
          <div className="flex items-start gap-2">
            <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            <p>
              Document storage is not configured on this deployment, so uploads will be
              refused. Existing metadata is still listed.
            </p>
          </div>
        </Card>
      )}

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Documents" value={rows.length} icon={FileText} />
        <StatCard label="Stored" value={stored} icon={Upload} />
        <StatCard label="Failed" value={failed} icon={AlertTriangle} />
      </div>

      {canUpload && (
        <Card className="p-4">
          <h2 className="mb-3 text-sm font-semibold">Upload a document</h2>
          <form ref={formRef} onSubmit={handleUpload} className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">File</span>
              <Input type="file" name="file" required disabled={busy} />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">Type</span>
              <select
                name="documentType"
                required
                disabled={busy}
                defaultValue=""
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="" disabled>
                  Select a type
                </option>
                {DOCUMENT_TYPES.map((t) => (
                  <option key={t} value={t}>
                    {label(t)}
                  </option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">Owner type</span>
              <select
                name="ownerType"
                required
                disabled={busy}
                defaultValue="STUDENT"
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                <option value="STUDENT">Student</option>
                <option value="STAFF">Staff</option>
                <option value="INSTITUTION">Institution</option>
              </select>
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-muted-foreground">
                Owner id <span className="text-xs">(optional for institution)</span>
              </span>
              <Input name="ownerId" placeholder="User id" disabled={busy} />
            </label>
            <div className="sm:col-span-2 flex items-center gap-3">
              <Button type="submit" disabled={busy || !data?.storageConfigured}>
                {busy ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : null}
                {busy ? "Uploading…" : "Upload"}
              </Button>
              {data && (
                <span className="text-xs text-muted-foreground">
                  Up to {humanSize(data.maxUploadBytes)}. The file type is checked against its
                  actual bytes, not its name.
                </span>
              )}
            </div>
          </form>
          {notice && (
            <p
              className={`mt-3 text-sm ${
                notice.kind === "ok"
                  ? "text-emerald-700 dark:text-emerald-400"
                  : "text-destructive"
              }`}
            >
              {notice.text}
            </p>
          )}
        </Card>
      )}

      <Card className="p-4">
        <div className="mb-3 flex flex-wrap items-center gap-3">
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search by file name, type or department"
            className="max-w-xs"
          />
          <select
            value={typeFilter}
            onChange={(e) => setTypeFilter(e.target.value)}
            className="h-9 rounded-md border border-input bg-background px-3 text-sm"
          >
            <option value="">All types</option>
            {DOCUMENT_TYPES.map((t) => (
              <option key={t} value={t}>
                {label(t)}
              </option>
            ))}
          </select>
          {data && !data.sensitiveVisible && (
            <span className="flex items-center gap-1 text-xs text-muted-foreground">
              <ShieldAlert className="h-3.5 w-3.5" />
              Sensitive documents are hidden from this list
            </span>
          )}
        </div>

        {isLoading && <LoadingRows />}
        {error && <ErrorState message="Could not load documents." />}
        {!isLoading && !error && rows.length === 0 && (
          <EmptyState title="No documents" description="Nothing has been uploaded yet." />
        )}

        {rows.length > 0 && (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>File</TableHead>
                <TableHead>Type</TableHead>
                <TableHead>Department</TableHead>
                <TableHead>Size</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Uploaded</TableHead>
                <TableHead />
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((d) => (
                <TableRow key={d.id}>
                  <TableCell className="font-medium">
                    {d.originalFileName}
                    {d.isSensitive && (
                      <Badge variant="outline" className="ml-2">
                        Sensitive
                      </Badge>
                    )}
                  </TableCell>
                  <TableCell>{label(d.documentType)}</TableCell>
                  <TableCell>{d.department ?? "—"}</TableCell>
                  <TableCell>{humanSize(d.finalFileSize ?? d.originalFileSize)}</TableCell>
                  <TableCell>
                    <Badge variant={d.uploadStatus === "STORED" ? "default" : "destructive"}>
                      {label(d.uploadStatus)}
                    </Badge>
                    {d.failureReason && (
                      <p className="mt-1 text-xs text-muted-foreground">{d.failureReason}</p>
                    )}
                  </TableCell>
                  <TableCell className="whitespace-nowrap">
                    {formatDateTime(d.uploadedAt)}
                  </TableCell>
                  <TableCell>
                    {d.uploadStatus === "STORED" && (
                      // Proxied through the server so the permission check runs
                      // on every download; the browser never gets a storage id.
                      <a
                        href={`/api/documents/${d.id}/download`}
                        className="inline-flex items-center gap-1 text-sm text-primary hover:underline"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Download
                      </a>
                    )}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
