import { redirect } from "next/navigation";

/** The Daybook is the first thing you see. */
export default function Home() {
  redirect("/daybook");
}
