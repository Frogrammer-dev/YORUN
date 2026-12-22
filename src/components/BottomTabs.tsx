"use client";
// 앱 하단 탭 (데스크톱에서는 CSS로 상단 바가 된다)

import Link from "next/link";
import { usePathname } from "next/navigation";
import { BrandMark, Icon, type IconName } from "./Icon";
import { useT } from "@/lib/i18n/I18n";

const TABS: Array<{ href: string; label: string; icon: IconName; also: string[] }> = [
  { href: "/", label: "메인", icon: "home", also: [] },
  { href: "/routes", label: "러닝", icon: "route", also: ["/running"] },
  { href: "/community", label: "커뮤니티", icon: "community", also: [] },
  { href: "/room", label: "작품방", icon: "frame", also: ["/settings"] },
];

export function BottomTabs() {
  const tl = useT();
  const pathname = usePathname();
  return (
    <nav className="tabbar" aria-label={tl("주요 메뉴")}>
      <span className="tabbar-brand" aria-hidden="true">
        <BrandMark size={26} />
        {tl("요런")}
      </span>
      {TABS.map((t) => {
        const on = t.href === "/" ? pathname === "/" : [t.href, ...t.also].some((p) => pathname.startsWith(p));
        return (
          <Link key={t.href} href={t.href} className="tabbar-item" aria-current={on ? "page" : undefined}>
            <span className="tabbar-pill">
              <Icon name={t.icon} size={22} />
            </span>
            <span>{tl(t.label)}</span>
          </Link>
        );
      })}
    </nav>
  );
}
