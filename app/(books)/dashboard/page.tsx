import { redirect } from "next/navigation";

/** Old link: the Dashboard lives at the home page. */
export default function DashboardAlias() {
  redirect("/");
}
