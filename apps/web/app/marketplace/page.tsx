import { Suspense } from "react";
import { Marketplace } from "@/components/marketplace";
import { Skeleton } from "@/components/ui";
export const metadata = { title: "Marketplace" };
export default function Page() {
  return (
    <Suspense fallback={<Skeleton />}>
      <Marketplace />
    </Suspense>
  );
}
