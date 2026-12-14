import { redirect } from "next/navigation";

type SearchParams = Record<string, string | string[] | undefined>;

/** Старый адрес списка целей. Канонический маршрут — /budgets. */
export default async function GoalsIndexRedirect({
  searchParams,
}: {
  searchParams: Promise<SearchParams>;
}) {
  const sp = await searchParams;
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(sp)) {
    if (typeof value === "string") params.set(key, value);
    else if (Array.isArray(value)) {
      for (const item of value) params.append(key, item);
    }
  }
  const qs = params.toString();
  redirect(qs ? `/budgets?${qs}` : "/budgets");
}
