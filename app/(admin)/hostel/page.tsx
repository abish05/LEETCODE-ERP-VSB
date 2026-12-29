import type { Metadata } from "next";
import { BedDouble } from "lucide-react";

import { renderPlannedModule } from "@/components/shared/planned-module";

export const metadata: Metadata = { title: "Hostel" };
export const dynamic = "force-dynamic";

export default function HostelPage() {
  return renderPlannedModule({
    title: "Hostel Management",
    description: "Blocks, rooms, allocations and maintenance requests.",
    icon: BedDouble,
    planned: [
      "Hostel blocks and room inventory",
      "Room allocation and vacating, by academic year",
      "Occupancy and vacancy reports",
      "Student complaints and maintenance requests",
      "Warden access scoped to an assigned hostel",
    ],
  });
}
