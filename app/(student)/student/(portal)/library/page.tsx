import type { Metadata } from "next";
import { BookMarked } from "lucide-react";

import { ComingSoon } from "@/components/shared/coming-soon";

export const metadata: Metadata = { title: "Library" };

export default function StudentLibraryPage() {
  return (
    <ComingSoon
      title="Library"
      description="Your issued books, due dates and fines."
      icon={BookMarked}
      planned={[
        "Books currently issued to you, with due dates",
        "Borrowing history",
        "Outstanding fines",
        "Search the catalogue and reserve a title",
      ]}
      note="Nothing is being recorded here yet. Use the library counter as usual until this module goes live."
    />
  );
}
