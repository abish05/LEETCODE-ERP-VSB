import type { Metadata } from "next";
import { Bus } from "lucide-react";

import { renderPlannedModule } from "@/components/shared/planned-module";

export const metadata: Metadata = { title: "Transport" };
export const dynamic = "force-dynamic";

export default function TransportPage() {
  return renderPlannedModule({
    title: "Transport Management",
    description: "Vehicles, routes, stops and student allocations.",
    icon: Bus,
    planned: [
      "Vehicle register with document expiry tracking",
      "Routes and stops with per-stop fare",
      "Student allocation to a route and boarding point",
      "Driver records and licence validity",
      "Route-wise and stop-wise occupancy reports",
    ],
  });
}
