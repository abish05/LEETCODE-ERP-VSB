import { redirect } from "next/navigation";

import { StudentShell } from "@/components/student/student-shell";
import { getCurrentStudent } from "@/lib/student-auth";

export const dynamic = "force-dynamic";

export default async function StudentPortalLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  const student = await getCurrentStudent();
  if (!student) redirect("/login?callbackUrl=/student/dashboard");

  return (
    <StudentShell
      student={{
        name: student.name,
        registerNo: student.registerNo,
        department: student.department,
      }}
    >
      {children}
    </StudentShell>
  );
}
