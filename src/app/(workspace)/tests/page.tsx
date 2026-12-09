import type { Metadata } from "next";
import type { QueryPage } from "@/components/ui";
import { VisitPage } from "@/components/visit-page";

export const metadata: Metadata = { title: "Medical tests" };

export default function MedicalTests(props: QueryPage) {
  return <VisitPage {...props} kind="test" />;
}
