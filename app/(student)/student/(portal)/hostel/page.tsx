import type { Metadata } from "next";
import { BedDouble } from "lucide-react";

import { ComingSoon } from "@/components/shared/coming-soon";

export const metadata: Metadata = { title: "Hostel" };

export default function StudentHostelPage() {
  return (
    <ComingSoon
      title="Hostel"
      description="Your room allocation and maintenance requests."
      icon={BedDouble}
      planned={[
        "Your block, room and allocation period",
        "Raise a maintenance or complaint request",
        "Track the status of a request you raised",
      ]}
      note="Nothing is being recorded here yet. Contact your warden as usual until this module goes live."
    />
  );
}
