import type { Metadata } from "next";
import { Wallet } from "lucide-react";

import { renderPlannedModule } from "@/components/shared/planned-module";

export const metadata: Metadata = { title: "Fees & Finance" };
export const dynamic = "force-dynamic";

export default function FinancePage() {
  return renderPlannedModule({
    title: "Fees & Finance",
    description: "Fee structures, dues, scholarships and payment status.",
    icon: Wallet,
    planned: [
      "Fee structures per regulation, year and category",
      "Student fee accounts with outstanding dues",
      "Payment records and receipt references",
      "Scholarship awards and adjustments",
      "Department-wise and class-wise collection reports",
    ],
    note:
      "Nothing is being recorded here, and no payment gateway is connected. CONTROL UNIT will show fee status only; it will not collect payments.",
  });
}
