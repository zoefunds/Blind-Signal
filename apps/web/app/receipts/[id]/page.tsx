import { notFound } from "next/navigation";
import { JobDetail } from "@/components/jobs";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[1-9][0-9]{0,19}$/.test(id)) notFound();
  return <JobDetail id={id} receipt />;
}
