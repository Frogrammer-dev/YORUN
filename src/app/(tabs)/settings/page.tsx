"use client";
// 데이터와 계정: 되돌릴 수 없는 삭제만 모은 화면. 모달 대신 화면 안에서 한 번 더 확인한다.

import Link from "next/link";
import { useEffect, useState } from "react";
import { Icon } from "@/components/Icon";
import { browserSupabase } from "@/lib/client/supabaseBrowser";
import { clearDeviceData, hasRunInProgress } from "@/lib/client/deviceData";
import { useT } from "@/lib/i18n/I18n";
import { tr } from "@/lib/i18n/client";

export default function SettingsPage() {
  const t = useT();
  const [email, setEmail] = useState<string | null | undefined>(undefined);
  const [askDevice, setAskDevice] = useState(false);
  const [typed, setTyped] = useState("");
  const confirmed = typed.trim().toLowerCase() === t("삭제").toLowerCase();
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const auth = browserSupabase()?.auth;
    if (!auth) {
      // eslint-disable-next-line react-hooks/set-state-in-effect -- 로그인 상태는 브라우저에서만 알 수 있다
      setEmail(null);
      return;
    }
    void auth.getUser().then(({ data }) => setEmail(data.user ? (data.user.email ?? tr("로그인한 계정")) : null));
  }, []);

  async function wipeDevice() {
    if (busy) return;
    if (hasRunInProgress()) {
      setAskDevice(false);
      setMessage(t("끝내지 않은 달리기가 있어요. 먼저 달리기를 끝내거나 버려 주세요."));
      return;
    }
    setBusy(true);
    const done = await clearDeviceData();
    setBusy(false);
    setAskDevice(false);
    setMessage(done ? t("이 기기의 데이터를 지웠어요.") : t("일부를 지우지 못했어요. 브라우저 설정에서 사이트 데이터를 지워 주세요."));
  }

  async function deleteAccount() {
    if (busy || !confirmed) return;
    if (hasRunInProgress()) {
      setMessage(t("끝내지 않은 달리기가 있어요. 먼저 달리기를 끝내거나 버려 주세요."));
      return;
    }
    setBusy(true);
    setMessage("");
    try {
      const response = await fetch("/api/me/account", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ confirm: typed }) });
      if (!response.ok) {
        const data = await response.json().catch(() => null);
        throw Error(t(data?.message ?? "계정을 삭제하지 못했어요."));
      }
      await browserSupabase()?.auth.signOut({ scope: "local" }).catch(() => undefined);
      await clearDeviceData();
      setEmail(null);
      setTyped("");
      setMessage(t("계정과 서버 데이터를 삭제했어요."));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : t("계정을 삭제하지 못했어요."));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="hub-page">
      <header className="appbar">
        <Link href="/room" className="icon-btn appbar-back" aria-label={t("작품방으로 돌아가기")}>
          <Icon name="back" size={24} />
        </Link>
        <span className="appbar-title">
          <h1>{t("데이터와 계정")}</h1>
        </span>
      </header>
      <div className="hub-body">
        {message && <p className="battle-msg" role="status">{message}</p>}

        <section className="hub-card">
          <h2>{t("이 기기 데이터")}</h2>
          <p>{t("고른 코스, 끝낸 달리기 결과, 러닝 통계, 포인트, 임시 작품방을 지워요. 커뮤니티에 올린 글은 남아요. 음성과 지도 표시 설정은 남아요.")}</p>
          <p className="hint">{t("설치형 기록 앱의 원본 위치는 기록 앱의 삭제 버튼으로 지워 주세요. 이미 공유한 GPX 파일은 지울 수 없어요.")}</p>
          {askDevice ? (
            <div className="danger-confirm">
              <p>{t("지우면 되돌릴 수 없어요. 저장하지 않은 임시 작품과 포인트도 사라져요.")}</p>
              <button type="button" className="btn btn-danger wide" disabled={busy} onClick={() => void wipeDevice()}>{t("이 기기 데이터 지우기")}</button>
              <button type="button" className="btn btn-ghost wide" disabled={busy} onClick={() => setAskDevice(false)}>{t("취소")}</button>
            </div>
          ) : (
            <button type="button" className="btn btn-secondary wide" onClick={() => { setMessage(""); setAskDevice(true); }}>{t("이 기기 데이터 지우기")}</button>
          )}
        </section>

        <section className="hub-card">
          <h2>{t("계정 삭제")}</h2>
          {email === undefined && <p className="hint">{t("계정을 확인하고 있어요.")}</p>}
          {email === null && (
            <>
              <p>{t("로그인하지 않았어요. 서버에 저장한 작품이 있다면 로그인한 뒤 삭제할 수 있어요.")}</p>
              <Link href="/login?next=/settings" className="btn btn-secondary wide">{t("로그인하러 가기")}</Link>
            </>
          )}
          {email && (
            <>
              <p>{t("{email} 계정을 삭제해요. 작품방, 작품, 공유 링크, 프로필, 팔로우, 글과 댓글, 응원, 크루 가입과 모임 참여 정보가 지워져요. 직접 만든 크루와 그 안의 모임, 내가 주최한 모임도 삭제되며 되돌릴 수 없어요.", { email })}</p>

              <label className="field">
                <span>{t("확인을 위해 삭제라고 입력해 주세요")}</span>
                <input value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />
              </label>
              <button type="button" className="btn btn-danger wide" disabled={busy || !confirmed} onClick={() => void deleteAccount()}>
                {busy ? t("삭제하는 중") : t("계정 영구 삭제")}
              </button>
            </>
          )}
        </section>
      </div>
    </main>
  );
}
