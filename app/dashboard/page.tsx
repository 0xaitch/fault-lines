import { redirect } from "next/navigation";

/** The dashboard moved to the home page; old links land there. */
export default function DashboardMoved() {
  redirect("/");
}
