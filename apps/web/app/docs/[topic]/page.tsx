import { notFound } from "next/navigation";
import { Docs } from "@/components/resources";
export default async function Page({
  params,
}: {
  params: Promise<{ topic: string }>;
}) {
  const { topic } = await params;
  if (
    ![
      "getting-started",
      "architecture",
      "api",
      "provider",
      "agents",
      "privacy",
    ].includes(topic)
  )
    notFound();
  return <Docs topic={topic} />;
}
