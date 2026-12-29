import type { Metadata } from "next";
import { Wallet } from "lucide-react";

import { ComingSoon } from "@/components/shared/coming-soon";

export const metadata: Metadata = { title: "Fee Status" };

export default function StudentFeesPage() {
  return (
    <ComingSoon
      title="Fee Status"
      description="Your fee account, dues and payment history."
      icon={Wallet}
      planned={[
        "Fees applicable to your year and category",
        "Amount paid and amount outstanding",
        "Payment history with receipt references",
        "Scholarships applied to your account",
      ]}
      note="Nothing is being recorded here yet, and no payment can be made through the portal. Pay at the office as usual; this page will only show your status."
    />
  );
}
