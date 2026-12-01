import { notFound } from "next/navigation";
import BriefView from "@/components/BriefView";
import { getUserBrief } from "@/lib/supabase/public";
import { briefMetadata } from "@/lib/brief-share";
import JsonLd from "@/components/JsonLd";
import { listData } from "@/lib/structured-data";
import { withNewest } from "@/lib/briefs-server";

export async function generateMetadata({ params }) {
  const { id } = await params;
  return briefMetadata(id);
}

// A brief someone made with the + button.
export default async function UserBriefPage({ params }) {
  const { id } = await params;
  const b = await getUserBrief(id);
  if (!b) notFound();
  const items = await withNewest(b.items || []); // whole shows get their newest episode, for Play all
  return (
    <>
      <JsonLd data={listData({ title: b.title, dek: b.dek, path: `/lists/b/${b.id}`, author: b.author?.handle, items: b.items || [] })} />
      <BriefView
        brief={{ title: b.title, dek: b.dek, color: b.color, mode: b.mode, topic: b.topic, author: b.author?.handle, authorId: b.author_id, id: b.id, sharePath: `/lists/b/${b.id}` }}
        items={items}
      />
    </>
  );
}
