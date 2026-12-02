"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  useEffect,
  useMemo,
  useState,
  useSyncExternalStore,
  type FormEvent,
} from "react";
import {
  addDays,
  buildCandidates,
  formatShort,
  localToday,
  WEEKDAY_LABELS,
} from "@/lib/dates";
import {
  parseRecent,
  readAccountId,
  readHostToken,
  readRecentRaw,
  rememberAdminToken,
  rememberEvent,
} from "@/lib/recent";
import { LIMITS, type EventSummary, type Slot } from "@/lib/types";

// 월~일 순서로 보여 준다 (값은 Date.getDay 기준: 일=0)
const WEEKDAY_ORDER = [1, 2, 3, 4, 5, 6, 0];

const subscribeNever = () => () => {};

export default function HomePage() {
  const router = useRouter();

  // 찾기
  const [query, setQuery] = useState("");
  const [found, setFound] = useState<{
    q: string;
    events: EventSummary[];
  } | null>(null);
  const q = query.replace(/\s+/g, " ").trim();

  // 만들기
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState("");
  const [memo, setMemo] = useState("");
  const [expected, setExpected] = useState(""); // 예상 인원 (선택)
  // 기간을 직접 고치기 전에는 "내일부터 4주"를 기본값으로 보여 준다
  const [startInput, setStart] = useState<string | null>(null);
  const [endInput, setEnd] = useState<string | null>(null);
  const [weekdays, setWeekdays] = useState<number[]>([1, 2, 3, 4, 5]);
  const [searchable, setSearchable] = useState(false); // 기본은 링크로만 들어오게
  const [slotChoice, setSlotChoice] = useState<"L" | "D" | "LD">("LD");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  // 오늘 날짜와 최근 모임은 보는 사람 기기에서만 알 수 있어서, 서버에서 그릴 때는 비워 둔다
  const today = useSyncExternalStore(subscribeNever, localToday, () => "");
  const recentRaw = useSyncExternalStore(
    subscribeNever,
    readRecentRaw,
    () => "",
  );
  const hasHost = useSyncExternalStore(
    subscribeNever,
    () => readHostToken() !== "",
    () => false,
  );
  const account = useSyncExternalStore(subscribeNever, readAccountId, () => "");
  const [mine, setMine] = useState<{ id: string; title: string }[]>([]);
  const recentAll = useMemo(() => parseRecent(recentRaw), [recentRaw]);
  // 내가 만든 모임은 아래 '내가 만든 모임'에 나오므로 최근 목록에서는 뺀다
  const recent = useMemo(
    () => recentAll.filter((r) => !mine.some((m) => m.id === r.id)),
    [recentAll, mine],
  );
  const start = startInput ?? (today ? addDays(today, 1) : "");
  const end = endInput ?? (today ? addDays(today, 28) : "");

  const candidates = useMemo(
    () => buildCandidates(start, end, weekdays),
    [start, end, weekdays],
  );

  // 입력이 잠깐 멈추면 이름으로 모임을 찾는다
  // 뒤로 가기(폰 버튼·쓸어넘기기)로 만들기 화면을 닫는다
  useEffect(() => {
    const onPop = (event: PopStateEvent) =>
      setCreating(Boolean((event.state as { mpCreate?: boolean })?.mpCreate));
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  // 로그인했으면 내가 만든 모임을 첫 화면에 보여 준다
  useEffect(() => {
    if (!account) return;
    let alive = true;
    fetch("/api/host", { headers: { "x-host-token": readHostToken() } })
      .then((res) => (res.ok ? res.json() : null))
      .then((body) => {
        if (alive && body && Array.isArray(body.events)) setMine(body.events);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [account]);

  useEffect(() => {
    if (q.length < 2) return;
    let cancelled = false;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/events?q=${encodeURIComponent(q)}`, {
          cache: "no-store",
        });
        const body = await res.json();
        if (!cancelled)
          setFound({
            q,
            events: Array.isArray(body.events) ? body.events : [],
          });
      } catch {
        if (!cancelled) setFound({ q, events: [] });
      }
    }, 250);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [q]);

  const results = q.length >= 2 && found?.q === q ? found.events : null;

  function toggleWeekday(day: number) {
    setWeekdays((prev) =>
      prev.includes(day) ? prev.filter((d) => d !== day) : [...prev, day],
    );
  }

  function openCreate(prefill: string) {
    // 모임은 로그인한 사람만 만든다
    if (!account) return router.push("/login?from=create");
    if (prefill && !title) setTitle(prefill.slice(0, LIMITS.titleMax));
    // 폰의 뒤로 가기로 이 화면을 닫을 수 있게 히스토리에 한 칸 쌓는다
    window.history.pushState({ mpCreate: true }, "");
    setCreating(true);
    window.scrollTo({ top: 0 });
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    if (!title.trim()) return setError("모임 이름을 입력해 주세요.");
    if (candidates.length === 0)
      return setError("후보 날짜가 없어요. 기간과 요일을 확인해 주세요.");
    setBusy(true);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          // 내가 만든 모임들을 한 사람(모임장)의 것으로 묶는다
          "x-host-token": readHostToken(),
        },
        body: JSON.stringify({
          title,
          memo,
          expected: expected ? Number(expected) : null,
          start,
          end,
          weekdays,
          searchable,
          slots: slotChoice.split("") as Slot[],
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (res.status === 401) {
        router.push("/login?from=create");
        return;
      }
      if (!res.ok) {
        setError(data.error ?? "모임을 만들지 못했어요. 다시 시도해 주세요.");
        setBusy(false);
        return;
      }
      rememberEvent({ id: data.event.id, title: data.event.title });
      if (data.adminToken) rememberAdminToken(data.event.id, data.adminToken);
      // 만들기 화면 자리를 모임 화면으로 바꿔서, 뒤로 가면 첫 화면이 나오게 한다
      // (이 화면은 뒤에 그대로 남아 있으므로 만들기 폼도 비워 둔다)
      setCreating(false);
      setTitle("");
      setMemo("");
      setExpected("");
      setBusy(false);
      router.replace(`/e/${data.event.id}?new=1`);
    } catch {
      setError("연결이 끊겼어요. 인터넷 상태를 확인하고 다시 시도해 주세요.");
      setBusy(false);
    }
  }

  // ---------- 새 모임 만들기 ----------
  if (creating) {
    return (
      <main className="page with-cta">
        <div className="step-top">
          <button
            type="button"
            className="back"
            onClick={() => window.history.back()}
          >
            모임 찾기
          </button>
        </div>

        <h1 className="question">새 모임 만들기</h1>
        <p className="lead">만든 뒤 링크를 보내 사람들을 초대해요.</p>

        <form id="create-form" className="stack" onSubmit={submit} noValidate>
          <div className="card">
            <label className="field">
              <span className="field-label">모임 이름</span>
              <input
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="예: 팀 청첩장 모임"
                maxLength={LIMITS.titleMax}
                enterKeyHint="next"
                required
              />
            </label>

            <label className="field">
              <span className="field-label">
                메모 <span className="optional">선택</span>
              </span>
              <input
                className="input"
                value={memo}
                onChange={(e) => setMemo(e.target.value)}
                placeholder="예: 저녁 7시쯤"
                maxLength={LIMITS.memoMax}
              />
            </label>

            <label className="field">
              <span className="field-label">
                예상 인원 <span className="optional">선택</span>
              </span>
              <input
                className="input"
                inputMode="numeric"
                value={expected}
                onChange={(e) =>
                  setExpected(e.target.value.replace(/\D/g, "").slice(0, 2))
                }
                placeholder="예: 8 (적으면 '8명 중 5명 응답'처럼 보여요)"
              />
            </label>
          </div>

          <div className="card">
            <div className="field-row">
              <label className="field">
                <span className="field-label">이날부터</span>
                <input
                  className="input"
                  type="date"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  required
                />
              </label>
              <label className="field">
                <span className="field-label">이날까지</span>
                <input
                  className="input"
                  type="date"
                  value={end}
                  min={start || undefined}
                  onChange={(e) => setEnd(e.target.value)}
                  required
                />
              </label>
            </div>

            <fieldset className="field">
              <legend className="field-label">시간대</legend>

              <div className="segmented">
                {(
                  [
                    ["L", "점심만"],

                    ["D", "저녁만"],

                    ["LD", "점심·저녁 둘 다"],
                  ] as const
                ).map(([value, label]) => (
                  <button
                    type="button"

                    key={value}

                    className={`segment${slotChoice === value ? " on" : ""}`}

                    aria-pressed={slotChoice === value}

                    onClick={() => setSlotChoice(value)}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </fieldset>

            <fieldset className="field">
              <legend className="field-label">후보에 넣을 요일</legend>
              <div className="weekday-row">
                {WEEKDAY_ORDER.map((day) => {
                  const on = weekdays.includes(day);
                  return (
                    <button
                      type="button"
                      key={day}
                      className={`weekday${on ? " on" : ""}`}
                      aria-pressed={on}
                      aria-label={`${WEEKDAY_LABELS[day]}요일`}
                      onClick={() => toggleWeekday(day)}
                    >
                      {WEEKDAY_LABELS[day]}
                    </button>
                  );
                })}
              </div>
            </fieldset>

            <p className="form-summary" aria-live="polite">
              {candidates.length > 0
                ? `${formatShort(candidates[0])}부터 ${formatShort(candidates[candidates.length - 1])}까지 후보 ${candidates.length}일`
                : start && end
                  ? "후보 날짜가 없어요. 기간과 요일을 확인해 주세요."
                  : " "}
            </p>
          </div>

          <div className="card">
            <button
              type="button"
              className="switch-row"
              role="switch"
              aria-checked={searchable}
              onClick={() => setSearchable((v) => !v)}
            >
              <span>
                <span className="switch-title">이름으로 검색 허용</span>
                <span className="switch-sub">
                  {searchable
                    ? "첫 화면에서 모임 이름을 검색하면 누구나 찾아 들어올 수 있어요."
                    : "링크를 받은 사람만 들어올 수 있어요."}
                </span>
              </span>
              <span
                className={`switch${searchable ? " on" : ""}`}
                aria-hidden="true"
              />
            </button>
          </div>
        </form>

        <div className="cta-bar">
          <div className="cta-inner">
            {error && (
              <p className="cta-error" role="alert">
                {error}
              </p>
            )}
            <button
              className="btn primary block"
              type="submit"
              form="create-form"
              disabled={busy}
            >
              {busy ? "만드는 중…" : "모임 링크 만들기"}
            </button>
          </div>
        </div>
      </main>
    );
  }

  // ---------- 모임 찾기 ----------
  return (
    <main className="page with-cta">
      <div className="topbar">
        <p className="brand">모임픽</p>
        {account ? (
          <Link className="top-link on" href="/host">
            {account} 님
          </Link>
        ) : (
          <Link className="top-link" href="/login">
            로그인
          </Link>
        )}
      </div>

      <h1 className="headline">
        모임 날짜와 장소,
        <br />
        링크 하나로 정해요
      </h1>
      <p className="lead">
        카톡 투표 대신 링크를 보내면, 각자 안 되는 날만 누르고 끝나요.
      </p>

      <input
        className="input big"
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="모임 이름 검색"
        inputMode="search"
        enterKeyHint="search"
        autoComplete="off"
        aria-label="모임 이름 검색"
      />

      {q.length === 1 && (
        <p className="hint muted">두 글자 이상 입력해 주세요.</p>
      )}

      {results && results.length > 0 && (
        <ul className="card list results">
          {results.map((item) => (
            <li key={item.id}>
              <Link className="row" href={`/e/${item.id}`}>
                <span className="row-text">
                  <span className="row-main">{item.title}</span>
                  <span className="row-sub">
                    {formatShort(item.start)}부터 {formatShort(item.end)}까지
                    {item.memo && `, ${item.memo}`}
                  </span>
                </span>
                <span className="row-chevron" aria-hidden="true" />
              </Link>
            </li>
          ))}
        </ul>
      )}

      {results && results.length === 0 && (
        <div className="card results empty-result">
          <p className="empty-title">&lsquo;{q}&rsquo; 모임을 찾지 못했어요</p>
          <p className="row-sub">
            이름을 다시 확인하거나, 이 이름으로 새 모임을 만들어 보세요.
          </p>
          <button
            type="button"
            className="btn soft block"
            onClick={() => openCreate(q)}
          >
            &lsquo;{q}&rsquo; 모임 만들기
          </button>
        </div>
      )}

      {recent.length > 0 && (
        <section className="section">
          <h2 className="section-title">최근에 연 모임</h2>
          <ul className="card list">
            {recent.map((item) => (
              <li key={item.id}>
                <Link className="row" href={`/e/${item.id}`}>
                  <span className="row-main">{item.title}</span>
                  <span className="row-chevron" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {account && mine.length > 0 && (
        <section className="section">
          <h2 className="section-title">내가 만든 모임</h2>
          <ul className="card list">
            {mine.map((item) => (
              <li key={item.id}>
                <Link className="row" href={`/e/${item.id}`}>
                  <span className="row-main">{item.title}</span>
                  <span className="row-chevron" aria-hidden="true" />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {(account || hasHost) && (
        <section className="section">
          <ul className="card list">
            <li>
              <Link className="row" href="/host">
                <span className="row-text">
                  <span className="row-main">내 일정과 모임 관리</span>
                  <span className="row-sub">
                    {account
                      ? "내가 안 되는 시간, 확정한 모임"
                      : "로그인하면 이 기기에서 만든 모임을 이어서 관리해요"}
                  </span>
                </span>
                <span className="row-chevron" aria-hidden="true" />
              </Link>
            </li>
          </ul>
        </section>
      )}

      {!account && (
        <p className="host-link">
          모임을 만들려면 <Link href="/login">로그인</Link>
          {" · "}
          <Link href="/login?join=1">회원가입</Link>
        </p>
      )}
      {!account && recent.length === 0 && !q && (
        <section className="section">
          <h2 className="section-title">이렇게 정해요</h2>
          <ol className="card how">
            <li>
              <b>모임을 만들고 링크를 보내요</b>
              <span>후보 기간과 점심·저녁만 고르면 돼요.</span>
            </li>
            <li>
              <b>각자 안 되는 날만 눌러요</b>
              <span>아이디로 로그인하고 1분이면 끝나요.</span>
            </li>
            <li>
              <b>모두 되는 날과 모일 역을 바로 봐요</b>
              <span>확정하면 공지 문구와 근처 맛집까지 이어져요.</span>
            </li>
          </ol>
        </section>
      )}

      <p className="credit center">
        <Link href="/privacy">개인정보 안내</Link>
      </p>

      <div className="cta-bar">
        <div className="cta-inner">
          <button
            type="button"
            className="btn primary block"
            onClick={() => openCreate("")}
          >
            새 모임 만들기
          </button>
        </div>
      </div>
    </main>
  );
}
