import type { Metadata } from "next";
import { Bus } from "lucide-react";

import { ComingSoon } from "@/components/shared/coming-soon";

export const metadata: Metadata = { title: "Transport" };

export default function StudentTransportPage() {
  return (
    <ComingSoon
      title="Transport"
      description="Your route, boarding point and bus details."
      icon={Bus}
      planned={[
        "Your allocated route and boarding point",
        "Pickup and drop timings",
        "Vehicle and driver contact for your route",
      ]}
      note="Nothing is being recorded here yet. Contact the transport office as usual until this module goes live."
    />
  );
}
