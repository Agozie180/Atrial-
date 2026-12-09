import type { Metadata } from "next";
import type { QueryPage } from "@/components/ui";
import { VisitPage } from "@/components/visit-page";

export const metadata: Metadata = { title: "Appointments" };

export default function Appointments(props: QueryPage) {
  return <VisitPage {...props} kind="appointment" />;
}
