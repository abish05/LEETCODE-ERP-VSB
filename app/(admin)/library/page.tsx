import type { Metadata } from "next";
import { BookMarked } from "lucide-react";

import { renderPlannedModule } from "@/components/shared/planned-module";

export const metadata: Metadata = { title: "Library" };
export const dynamic = "force-dynamic";

export default function LibraryPage() {
  return renderPlannedModule({
    title: "Library Management",
    description: "Catalogue, circulation and fines for the college library.",
    icon: BookMarked,
    planned: [
      "Book catalogue and per-copy inventory",
      "Issue and return against a student's register number",
      "Reservations and holds",
      "Overdue tracking and fine calculation",
      "Department-wise and title-wise circulation reports",
    ],
  });
}
