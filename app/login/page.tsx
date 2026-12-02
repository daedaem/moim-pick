"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useSyncExternalStore } from "react";
import AccountForm from "@/app/components/AccountForm";
import { readAccountId } from "@/lib/recent";

const subscribeNever = () => () => {};
const readJoin = () => window.location.search.includes("join=1");
const readFromCreate = () => window.location.search.includes("from=create");
/** 로그인 뒤 돌아갈 곳 (모임 화면만 허용) */
const readNext = () => {
  const next = new URLSearchParams(window.location.search).get("next") ?? "";
  return /^\/e\/[a-z0-9]{8}$/.test(next) ? next : "";
};

/** 로그인 / 회원가입 화면 */
export default function LoginPage() {
  const router = useRouter();
  const account = useSyncExternalStore(subscribeNever, readAccountId, () => "");
  const ready = useSyncExternalStore(
    subscribeNever,
    () => true,
    () => false,
  );
  const join = useSyncExternalStore(subscribeNever, readJoin, () => false);
  const fromCreate = useSyncExternalStore(
    subscribeNever,
    readFromCreate,
    () => false,
  );
  const next = useSyncExternalStore(subscribeNever, readNext, () => "");

  return (
    <main className="page">
      <div className="step-top">
        <button
          type="button"
          className="back"
          onClick={() =>
            window.history.length > 1 ? router.back() : router.replace("/")
          }
        >
          이전
        </button>
      </div>

      <h1 className="question">{join ? "회원가입" : "로그인"}</h1>
      <p className="lead">
        {fromCreate
          ? "모임을 만들려면 로그인이 필요해요. 처음이라면 회원가입을 눌러 주세요."
          : next
            ? "로그인하면 바로 모임으로 돌아가요. 처음이라면 회원가입을 눌러 주세요."
            : "모임을 만들거나 일정을 알려 주려면 로그인해 주세요. 내 응답은 나만 고칠 수 있어요."}
      </p>

      {!ready ? (
        <p className="status">불러오는 중…</p>
      ) : account ? (
        <div className="card notice-card">
          <p className="notice-title">{account} 님으로 로그인했어요</p>
          <Link className="btn primary block" href={next || "/host"}>
            {next ? "모임으로 돌아가기" : "내 일정과 모임 보기"}
          </Link>
        </div>
      ) : (
        <div className="stack-gap">
          <AccountForm
            // 주소가 바뀌면(로그인 ↔ 회원가입) 새로 그려서 맞는 탭으로 연다
            key={join ? "signup" : "login"}
            initialMode={join ? "signup" : "login"}
            onDone={() => {
              // 모임으로 돌아갈 때는 새로 불러와서 로그인한 계정 기준으로 다시 그린다
              if (next) window.location.replace(next);
              else router.replace(fromCreate ? "/" : "/host");
            }}
          />
        </div>
      )}
    </main>
  );
}
