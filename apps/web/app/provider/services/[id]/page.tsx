import { notFound } from "next/navigation";
import { ManageService } from "@/components/provider";
export default async function Page({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  if (!/^[1-9][0-9]{0,19}$/.test(id)) notFound();
  return <ManageService id={id} />;
}
