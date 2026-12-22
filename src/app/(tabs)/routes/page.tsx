import { RouteFinderApp } from "@/components/route/RouteFinderApp";
import { pageMetadata } from "@/lib/i18n/server";

export const generateMetadata = () => pageMetadata("드로잉 루트 찾기 — 요런");

export default function RoutesPage() {
  return <RouteFinderApp />;
}
