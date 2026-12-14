import { redirect } from "next/navigation";

type SearchParams = Record<string, string | string[] | undefined>;

/** Старый адрес карточки цели. Канонический маршрут — /budgets/[id]. */
export default async function GoalDetailRedirect({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<SearchParams>;
}) {
  const { id } = await params;
  const sp = await searchParams;
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (typeof value === "string") query.set(key, value);
    else if (Array.isArray(value)) {
      for (const item of value) query.append(key, item);
    }
  }
  const qs = query.toString();
  redirect(qs ? `/budgets/${id}?${qs}` : `/budgets/${id}`);
}
