import Link from "next/link";
import { notFound } from "next/navigation";
import { Icon } from "@/components/Icon";
import { CONSENT_SUMMARY, OPERATOR, POLICY_VERSION, isPolicyDraft } from "@/lib/legal/policy";
import { getT, pageMetadata } from "@/lib/i18n/server";

export const generateMetadata = () => pageMetadata("개인정보 처리방침 — 요런", { description: "요런이 어떤 개인정보를 왜 모으고, 언제 지우는지 설명합니다." });

const VENDORS: Array<[string, string, string]> = [
  ["Supabase", "로그인과 작품, 커뮤니티 활동 저장", "계정 정보, 위치를 뺀 작품 모양, 공유한 러닝 통계와 공개한 그림, 게시글, 댓글, 응원, 프로필, 팔로우, 크루와 모임 정보"],
  ["Vercel", "앱 서버 운영", "접속 정보, 위 항목이 서버를 거치는 동안의 처리"],
  ["Google", "Google 로그인 (선택)", "Google 계정 인증 정보"],
  ["OpenFreeMap", "바탕 지도 표시", "보고 있는 지도 범위, 접속 정보"],
  ["Overpass API", "도로 자료 조회 (사용할 때)", "지도 범위"],
  ["jsDelivr", "글꼴 제공", "접속 정보"],
  ["Open-Meteo", "코스 고도 계산", "고른 코스와 찾은 러닝 코스의 좌표"],
  ["카카오", "장소 검색 (선택)", "입력한 검색어"],
  ["OpenAI", "동네 추천 코스 해석 (선택, 끌 수 있음)", "위치를 뺀 코스 선 그림"],
  ["OpenAI", "설명으로 코스 윤곽 만들기와 안전 검사 (선택)", "입력한 그림 설명, 생성한 윤곽 이미지"],
];

export default async function PrivacyPage() {
  const t = await getT();
  const fill = (value: string | null, label: string) => value ?? <span className="fill">{t("{label} 입력 필요", { label })}</span>;
  // 운영자 정보가 비어 있는 초안은 공개하지 않는다 (lib/legal/policy.ts의 OPERATOR를 모두 채우면 다시 열린다)
  if (isPolicyDraft()) notFound();
  return (
    <main className="hub-page policy-page">
      <header className="appbar">
        <Link href="/" className="icon-btn appbar-back" aria-label={t("메인으로 돌아가기")}>
          <Icon name="back" size={24} />
        </Link>
        <span className="appbar-title">
          <h1>{t("개인정보 처리방침")}</h1>
        </span>
      </header>
      <div className="hub-body">
        <section>
          <h2>{t("1. 처리 목적과 항목, 보유 기간")}</h2>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={t("처리 항목 표")}>
            <table className="policy-table">
              <thead><tr><th scope="col">{t("목적")}</th><th scope="col">{t("항목")}</th><th scope="col">{t("보유 기간")}</th></tr></thead>
              <tbody>
                <tr><td>{t(CONSENT_SUMMARY.purpose)}</td><td>{t("{items}, 동의 기록", { items: t(CONSENT_SUMMARY.items) })}</td><td>{t("회원 탈퇴 시까지")}</td></tr>
                <tr><td>{t("게스트 참여 (선택)")}</td><td>{t("입력한 이름, 임시 계정 식별자, 게스트로 남긴 작품과 커뮤니티 활동")}</td><td>{t("참여 후 6시간")}</td></tr>
                <tr><td>{t("작품방 저장과 공유")}</td><td>{t("작품 제목, 위치를 뺀 상대 모양, 달린 거리와 시간")}</td><td>{t("작품 삭제 또는 탈퇴 시까지")}</td></tr>
                <tr><td>{t("러닝 커뮤니티 (선택)")}</td><td>{t("별명, 소개, 활동 지역, 팔로우 관계, 크루와 가입 정보, 모임 일시·장소·거리와 참여 정보, 거리, 운동 시간, 러닝 종류, 공개하기로 고른 글의 달린 그림(위치를 뺀 상대 모양), 게시 시각, 한마디, 댓글, 응원")}</td><td>{t("해당 활동 삭제 또는 탈퇴 시까지. 프로필과 종료된 모임 기록은 삭제 또는 탈퇴 시까지")}</td></tr>
              </tbody>
            </table>
          </div>
          <p>{t("동의를 거부할 수 있어요. {refusal}.", { refusal: t(CONSENT_SUMMARY.refusal) })}</p>
        </section>

        <section>
          <h2>{t("2. 위치정보")}</h2>
          <p>{t("달리기 기록과 코스 안내를 위해 휴대폰의 위치를 받아요. 달리는 동안의 실제 좌표는 이 기기 안에 보관하고 서버로 보내지 않아요. 작품과 피드에 공개한 그림에는 출발 위치를 뺀 상대 좌표만 써요. 다만 모양이나 제목으로 장소를 짐작할 수 있어요.")}</p>
          <p>{t("코스 찾기 때는 지도 범위가 도로 자료 서버로, 고른 코스와 찾은 러닝 코스의 좌표가 고도 서비스로 전달돼요.")}</p>
        </section>

        <section>
          <h2>{t("3. 이 기기에만 저장하는 정보")}</h2>
          <p>{t("고른 코스, 진행 중이거나 끝낸 달리기, 러닝 통계, 포인트, 임시 작품, 지도 캐시는 브라우저 또는 앱 안에 있어요. 아래 화면에서 직접 지울 수 있어요.")} <Link href="/settings">{t("데이터와 계정")}</Link></p>
        </section>

        <section>
          <h2>{t("4. 파기 절차와 방법")}</h2>
          <p>{t("탈퇴하거나 작품을 삭제하면 해당 정보를 데이터베이스에서 바로 지워요. 법령에 따라 따로 보관하는 정보는 없어요. 서비스 제공 업체의 백업에 남은 정보는 해당 업체의 주기에 따라 지워져요.")}</p>
        </section>

        <section>
          <h2>{t("5. 제3자 제공")}</h2>
          <p>{t("개인정보를 제3자에게 제공하지 않아요. 로그인한 러너는 직접 게시한 러닝 요약과 글, 댓글, 프로필, 팔로워와 팔로잉 수, 응원 수를 볼 수 있어요. 공개 모임의 일시와 장소는 로그인한 회원에게, 크루 모임은 해당 크루에 공개해요. 멤버와 참가자 명단은 각각 해당 크루와 모임 안에서만 볼 수 있어요. 공유 링크는 사용자가 직접 만들 때만 생기고, 링크를 받은 사람은 그 작품방을 볼 수 있어요.")}</p>
        </section>

        <section>
          <h2>{t("6. 처리 위탁과 외부 서비스")}</h2>
          <div className="table-scroll" tabIndex={0} role="region" aria-label={t("외부 서비스 표")}>
            <table className="policy-table">
              <thead><tr><th scope="col">{t("업체")}</th><th scope="col">{t("하는 일")}</th><th scope="col">{t("전달 항목")}</th></tr></thead>
              <tbody>{VENDORS.map(([name, work, items]) => <tr key={name + work}><th scope="row">{t(name)}</th><td>{t(work)}</td><td>{t(items)}</td></tr>)}</tbody>
            </table>
          </div>
          <p>{t("이들 중 일부는 해외에서 처리될 수 있어요. 국외 이전 국가, 시기, 방법:")} <span className="fill">{t("업체별 이전 국가와 거부 방법 입력 필요")}</span></p>
        </section>

        <section>
          <h2>{t("7. 만 14세 미만 아동")}</h2>
          <p>{t("만 14세 미만 아동의 개인정보를 처리하려면 법정대리인의 동의를 받고 확인해야 해요. 확인 방법을 갖추기 전까지 만 14세 미만은 가입을 받지 않아요. 로그인 없는 기능은 쓸 수 있어요.")}</p>
        </section>

        <section>
          <h2>{t("8. 이용자의 권리")}</h2>
          <p>{t("이용자와 법정대리인은 언제든 개인정보의 열람, 정정, 삭제, 처리 정지를 요구하고 동의를 철회할 수 있어요. 작품은 작품방에서, 계정은 데이터와 계정 화면에서 직접 삭제할 수 있고, 그 밖의 요청은 아래 연락처로 보내 주세요.")} <Link href="/settings">{t("데이터와 계정")}</Link></p>
        </section>

        <section>
          <h2>{t("9. 자동 수집 장치")}</h2>
          <p>{t("로그인을 유지하고 고른 언어를 기억하는 데 필요한 쿠키를 써요. 광고나 행동 분석용 쿠키는 쓰지 않아요. 쿠키를 막으면 로그인이 유지되지 않아요. 브라우저 설정에서 거부하거나 지울 수 있어요. 서버는 요청 수 제한을 위해 IP 주소를 잠시 메모리에서 쓰며, 데이터베이스에 저장하지 않아요.")}</p>
        </section>

        <section>
          <h2>{t("10. 안전성 확보 조치")}</h2>
          <p>{t("모든 통신은 HTTPS로 암호화해요. 비밀번호는 인증 서비스가 암호화해 보관하고 앱은 원문을 저장하지 않아요. 데이터베이스는 본인 데이터만 접근하도록 제한하고, 관리자 키는 서버에서만 써요.")}</p>
        </section>

        <section>
          <h2>{t("11. 개인정보 보호책임자")}</h2>
          <p>{t("책임자")}: {fill(OPERATOR.officer, t("이름 또는 부서"))}, {t("연락처")}: {fill(OPERATOR.contact, t("전화 또는 이메일"))}</p>
          <p>{t("개인정보 침해 상담은 개인정보침해 신고센터(privacy.kisa.or.kr, 국번 없이 118)에도 할 수 있어요.")}</p>
        </section>

        <section>
          <h2>{t("12. 방침 변경")}</h2>
          <p>{t("내용이 바뀌면 시행 전에 이 화면에 알리고, 동의가 필요한 변경은 다시 동의를 받아요.")}</p>
          <p>{t("개인정보처리자")}: {fill(OPERATOR.name, t("상호"))}, {t("시행일")}: {fill(OPERATOR.effectiveDate, t("날짜"))}, {t("판")}: {POLICY_VERSION}</p>
        </section>
      </div>
    </main>
  );
}
