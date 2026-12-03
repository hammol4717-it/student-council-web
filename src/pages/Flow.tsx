import { useEffect, useMemo, useRef, useState } from "react";
import { bundleState, KEEP, useApp, type Patch } from "../state/store";
import { needsCheck } from "../engine/remarks";
import { nearbyTx, suggestEvents, type Bundle } from "../engine/bundles";
import type { Cls } from "../engine/classify";
import { ACTIONS, eventsOf, Help, itemChoices, useToast, won } from "../lib/ui";
import { ReceiptStep } from "./Receipts";
import { Camera, Eye } from "lucide-react";

const HELP = {
  행사: "이 돈이 어느 행사 결산안에 들어갈지. 목록은 그 통장의 행사입니다.",
  항목: "결산안의 코드를 정하는 이름 (참가비, 식비 …). 고른 행사의 예산표 항목만 보입니다.",
  처리: "보통 = 결산에 넣음 / 잘못 결제 후 환불 = 잘못 결제한 돈과 돌려받은 돈 (두 줄에 같은 환불 짝) / 결산에서 빼기 = 0원 거래 등",
  비고: "무엇에 쓴 돈인지 (결산안 비고 칸에 들어갑니다). 비워 두면 그대로.",
  짝: "잘못 결제한 거래와 환불받은 거래에 같은 번호 (S1, S2 …)",
};

export type FlowStep = "bundle" | "receipt" | "rest";
export function Flow({ initial = "bundle" }: { initial?: FlowStep }) {
  const { d } = useApp();
  const [step, setStep] = useState<FlowStep>(initial);
  const [focusKey, setFocusKey] = useState<string | null>(null);
  if (!d) return <p className="muted">먼저 ① 통장 내역을 올리세요.</p>;
  const open = d.openBundles.length, rest = d.todoKeys.length;
  return (
    <section>
      <div className="steps" role="tablist">
        <button role="tab" className={step === "bundle" ? "on" : ""} onClick={() => setStep("bundle")}>
          1 묶음 확인 <span className="badge">{open ? `${open}개 남음` : "✔"}</span>
        </button>
        <span className="arrow">→</span>
        <button role="tab" className={step === "receipt" ? "on" : ""} onClick={() => setStep("receipt")}>
          2 영수증 <Camera size={15} />
        </button>
        <span className="arrow">→</span>
        <button role="tab" className={step === "rest" ? "on" : ""} onClick={() => setStep("rest")}>
          3 한 건씩 <span className="badge">{rest ? `${rest}건` : "✔"}</span>
        </button>
      </div>
      {step === "bundle" && <BundleStep onDone={() => setStep("receipt")} />}
      {step === "receipt" && <ReceiptStep />}
      {step === "rest" && <RestStep focus={focusKey} clearFocus={() => setFocusKey(null)} />}
    </section>
  );
}

// ---------------- 1 묶음 확인 ----------------
function defaultItem(b: Bundle, items: string[]) {
  const want = b.종류 === "같은 금액 입금" ? ["참가비"] : b.종류 === "택시 결제" ? ["교통비"] : [];
  return want.find((w) => items.includes(w)) ?? KEEP;
}

function BundleStep({ onDone }: { onDone: () => void }) {
  const { d, assign, undo, people, setWhere, canEdit } = useApp();
  const toast = useToast();
  const bundles = d!.bundles;
  const [sel, setSel] = useState<string>(() => (d!.openBundles[0] ?? bundles[0])?.묶음 ?? "");
  const b = bundles.find((x) => x.묶음 === sel) ?? bundles[0];
  const cfg = d!.cfg;
  const events = b ? eventsOf(cfg, b.통장) : [];
  const [ev, setEv] = useState("");
  const [item, setItem] = useState(KEEP);
  const [act, setAct] = useState(KEEP);
  const [note, setNote] = useState("");
  const [checked, setChecked] = useState<Set<string>>(new Set());

  // 묶음을 바꾸면 칸을 새로: 행사는 이미 정해진 행사가 하나면 그것
  useEffect(() => {
    if (!b) return;
    const cur = [...new Set(b.keys.map((k) => d!.byKey.get(k)?.행사).filter(Boolean))] as string[];
    setEv(cur.length === 1 ? cur[0] : "");
    setItem(defaultItem(b, itemChoices(cfg, cur[0] ?? events[0]).map((x) => x.v)));
    setAct(KEEP);
    setNote("");
    setChecked(new Set());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sel]);

  useEffect(() => { if (b) setWhere(`묶음 ${b.묶음}`); }, [b, setWhere]);
  if (!b) return <p className="muted">묶음으로 보이는 거래가 없습니다. '3 한 건씩'으로 가세요.</p>;
  const items = itemChoices(cfg, ev || undefined);
  const rows = b.keys.map((k) => d!.byKey.get(k)!).filter(Boolean);
  const odd = rows.filter((r) => r.tx_key in b.odd);
  const main = rows.filter((r) => !(r.tx_key in b.odd));
  const ordered = [...odd, ...main];

  function apply(which: "all" | "main" | "checked") {
    const keys = which === "all" ? b.keys : which === "main" ? main.map((r) => r.tx_key) : [...checked];
    if (!keys.length) return;
    if (which !== "checked" && !ev && !b.auto) { toast({ msg: "행사를 먼저 고르세요." }); return; }
    const patch: Patch = { 행사: ev || KEEP, 항목: item, 처리: act, 비고: note.trim() ? note.trim() : KEEP };
    assign(keys, patch, `묶음 ${b.묶음}`);
    toast({ msg: `묶음 ${b.묶음} ${keys.length}건을 정했습니다${ev ? ` (${ev})` : ""}.`, action: { label: "되돌리기", run: () => undo() } });
    if (which !== "checked") {
      const i = bundles.findIndex((x) => x.묶음 === b.묶음);
      const next = [...bundles.slice(i + 1), ...bundles.slice(0, i)].find((x) => x.묶음 !== b.묶음 && ["남음", "일부 남음"].includes(bundleState(x, d!.byKey)));
      if (next) setSel(next.묶음);
    } else setChecked(new Set());
  }
  const st = (x: Bundle) => bundleState(x, d!.byKey);
  const idx = bundles.findIndex((x) => x.묶음 === b.묶음);

  return (
    <div className="split">
      <aside className="blist" aria-label="묶음 목록">
        {bundles.map((x) => (
          <button key={x.묶음} className={`bitem ${x.묶음 === b.묶음 ? "cur" : ""} st-${st(x)}`} onClick={() => setSel(x.묶음)}>
            <span className="bid">{x.auto ? "⚙" : x.묶음}</span>
            <span className="bwhat">{x.종류} · {x.내용}</span>
            <span className="bmeta">{x.통장} {x.건수}건 · {st(x)}</span>
            {people.filter((p) => p.where === `묶음 ${x.묶음}`).map((p) => <span key={p.email} className="here"><Eye size={12} /> {p.email.split("@")[0]} 보는 중</span>)}
          </button>
        ))}
      </aside>
      <div className="bcard">
        <div className="bhead">
          <div>
            <div className="muted small">{b.묶음} · {b.통장} · {b.기간}</div>
            <h3>{b.종류} — {b.내용}</h3>
            <p className="hint">{b.추정}</p>
          </div>
          <div className="bnums">
            <div><span className="muted small">건수</span><strong>{b.건수}</strong></div>
            <div><span className="muted small">금액 합계</span><strong>{won(b.금액합계)}원</strong></div>
          </div>
        </div>
        <p className="small">지금 정해진 행사: {b.지금지정}{b.다른줄 && <span className="oddsum"> · ◆ 다른 줄 {b.다른줄}</span>}</p>
        {b.auto && <p className="notice small">규칙이 행사를 알아서 붙이는 거래입니다. 지금 정해진 행사만 확인하고, 다르면 체크해서 고치세요.</p>}
        <div className="tablewrap">
          <table className="grid rows">
            <thead><tr>
              <th><input type="checkbox" aria-label="모두 체크" checked={checked.size === rows.length && rows.length > 0}
                onChange={(e) => setChecked(e.target.checked ? new Set(b.keys) : new Set())} /></th>
              <th>거래일시</th><th className="num">금액</th><th>내용</th><th>거래구분</th><th>지금 행사</th><th>항목</th><th>비고</th>
            </tr></thead>
            <tbody>
              {ordered.map((r) => (
                <tr key={r.tx_key} className={r.tx_key in b.odd ? "odd" : ""}>
                  <td><input type="checkbox" checked={checked.has(r.tx_key)} aria-label="체크"
                    onChange={(e) => { const s = new Set(checked); if (e.target.checked) s.add(r.tx_key); else s.delete(r.tx_key); setChecked(s); }} /></td>
                  <td className="nowrap">{r.dt_str.slice(5, 16)}</td>
                  <td className="num">{won(r.amount)}</td>
                  <td>{r.tx_key in b.odd && <span className="oddmark" title={b.odd[r.tx_key]}>◆ {b.odd[r.tx_key]}<br /></span>}{r.desc}</td>
                  <td className="small">{r.category}</td>
                  <td className={r.행사 ? "" : "bad"}>{r.행사 || "구분 불가"}{r.행사출처.startsWith("자동") && <span className="muted small"> (자동)</span>}</td>
                  <td>{r.항목}</td>
                  <td className="small">{r.비고}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <div className="form4">
          <label>행사 <Help text={HELP.행사} />
            <select value={ev} onChange={(e) => setEv(e.target.value)}>
              <option value="">{b.auto ? "(그대로)" : "— 고르세요 —"}</option>
              {events.map((x) => <option key={x}>{x}</option>)}
            </select>
          </label>
          <label>항목 <Help text={HELP.항목} />
            <select value={item} onChange={(e) => setItem(e.target.value)}>
              <option value={KEEP}>(그대로)</option>
              {items.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}
            </select>
          </label>
          <label>처리 <Help text={HELP.처리} />
            <select value={act} onChange={(e) => setAct(e.target.value)}>
              <option value={KEEP}>(그대로)</option>
              {ACTIONS.map((a) => <option key={a.v} value={a.v}>{a.label}</option>)}
            </select>
          </label>
          <label>비고 <Help text={HELP.비고} />
            <input value={note} onChange={(e) => setNote(e.target.value)} placeholder="비우면 그대로" />
          </label>
        </div>
        <div className="btns">
          {checked.size > 0 && <button onClick={() => apply("checked")}>체크한 {checked.size}건만 정하기</button>}
          {odd.length > 0 && main.length > 0 && <button onClick={() => apply("main")}>다른 줄 {odd.length}건 빼고 {main.length}건만</button>}
          <button className="primary" disabled={!canEdit} onClick={() => apply("all")}>이 묶음 {b.keys.length}건 모두 정하기</button>
          <span className="spacer" />
          <button onClick={() => setSel(bundles[(idx - 1 + bundles.length) % bundles.length].묶음)}>◀ 이전</button>
          <button onClick={() => setSel(bundles[(idx + 1) % bundles.length].묶음)}>다음 묶음 ▶</button>
          {!d!.openBundles.length && <button className="primary" onClick={onDone}>묶음 끝 → 2 영수증</button>}
        </div>
      </div>
    </div>
  );
}

// ---------------- 2 한 건씩 ----------------
function whyListed(c: Cls) {
  const w: string[] = [];
  if (c.행사출처 === "미지정") w.push("구분 불가: 어느 행사 돈인지 아직 모릅니다");
  if (needsCheck(c)) w.push(`용도 확인 필요: ${c.설명}`);
  if (c.문제) w.push(`확인할 것: ${c.문제}`);
  return w;
}

function RestStep({ focus, clearFocus }: { focus: string | null; clearFocus: () => void }) {
  const { d, assign, undo, people, setWhere, canEdit } = useApp();
  const toast = useToast();
  const cfg = d!.cfg;
  const [mode, setMode] = useState<"todo" | "all">("todo");
  const [find, setFind] = useState("");
  const [key, setKey] = useState<string | null>(focus);
  useEffect(() => { if (focus) { setKey(focus); setMode("all"); clearFocus(); } }, [focus, clearFocus]);

  const queue = useMemo(() => {
    let ks = mode === "todo" ? d!.todoKeys : d!.cls.map((c) => c.tx_key);
    const f = find.trim();
    if (f) {
      const digits = f.replace(/[^0-9]/g, "");
      ks = ks.filter((k) => { const c = d!.byKey.get(k)!; return [c.desc, c.비고, c.dt_str, c.행사, c.category].some((v) => v.includes(f)) || (digits && String(Math.abs(c.amount)).includes(digits)); });
    }
    return ks;
  }, [d, mode, find]);
  const cur = key && queue.includes(key) ? key : queue[0] ?? null;
  const c = cur ? d!.byKey.get(cur)! : null;
  const pos = cur ? queue.indexOf(cur) : -1;

  const [ev, setEv] = useState("");
  const [item, setItem] = useState("");
  const [act, setAct] = useState("일반");
  const [pair, setPair] = useState("");
  const [note, setNote] = useState("");
  useEffect(() => {
    if (!c) return;
    setEv(c.a_행사 || (c.행사출처 === "미지정" ? "" : c.행사)); setItem(c.a_항목 || c.항목); setAct(c.a_처리 || (c.처리 === "상계" ? "상계" : c.처리 === "제외" ? "제외" : "일반"));
    setPair(c.a_상계그룹); setNote(c.a_비고);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur]);
  useEffect(() => { if (cur) setWhere(`거래 ${cur}`); }, [cur, setWhere]);
  const listRef = useRef<HTMLDivElement>(null);
  useEffect(() => { listRef.current?.querySelector(".cur")?.scrollIntoView({ block: "nearest" }); }, [cur]);
  // 단축키: 1·2·3 추천 행사, Enter 저장하고 다음, ←/→ 이전·다음 (글자 칸에서는 Enter 만)
  const keyRef = useRef<(e: KeyboardEvent) => void>(() => {});
  useEffect(() => {
    const h = (e: KeyboardEvent) => keyRef.current(e);
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  }, []);

  if (!c) {
    return (
      <div className="done">
        <p>{mode === "todo" ? "✔ 한 건씩 볼 거래가 없습니다. ③ 제출 전 확인으로 가세요." : "찾는 거래가 없습니다."}</p>
        <button onClick={() => setMode("all")}>모든 거래 보기</button>
      </div>
    );
  }
  const events = eventsOf(cfg, c.account);
  const items = itemChoices(cfg, ev || undefined);
  const sugg = c.행사출처 === "미지정" ? suggestEvents(d!.cls, c.tx_key) : [];
  const near = nearbyTx(d!.cls, c.tx_key).map((k) => d!.byKey.get(k)!);

  function saveNext() {
    if (!c) return;
    if (act === "일반" && !ev && c.행사출처 === "미지정") { toast({ msg: "행사를 고르세요 (행사가 없는 거래면 처리를 바꾸세요)." }); return; }
    const p: Patch = { 행사: ev, 항목: item, 처리: act, 상계그룹: act === "상계" ? pair.trim() : "", 비고: note.trim() };
    if (needsCheck(c) && note.trim()) p.확인완료 = "Y";
    assign([c.tx_key], p, "한 건 저장");
    toast({ msg: `${c.dt_str.slice(0, 10)} ${won(c.amount)}원을 저장했습니다.`, action: { label: "되돌리기", run: () => undo() } });
    const nx = mode === "todo" ? queue.filter((k) => k !== c.tx_key)[pos] ?? null : queue[pos + 1] ?? null;
    setKey(nx);
  }
  keyRef.current = (e: KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    const tag = (e.target as HTMLElement)?.tagName;
    const typing = tag === "INPUT" || tag === "TEXTAREA";
    if (e.key === "Enter" && tag !== "BUTTON") { e.preventDefault(); saveNext(); return; }
    if (typing || tag === "SELECT") return;
    if (/^[1-9]$/.test(e.key) && sugg[Number(e.key) - 1]) { setEv(sugg[Number(e.key) - 1].event); return; }
    if (e.key === "ArrowRight" && pos < queue.length - 1) setKey(queue[pos + 1]);
    if (e.key === "ArrowLeft" && pos > 0) setKey(queue[pos - 1]);
  };

  return (
    <div className="split">
      <aside className="rlist" aria-label="거래 목록">
        <div className="rtools">
          <div className="seg">
            <button className={mode === "todo" ? "on" : ""} onClick={() => setMode("todo")}>남은 것 {d!.todoKeys.length}</button>
            <button className={mode === "all" ? "on" : ""} onClick={() => setMode("all")}>모든 거래</button>
          </div>
          <input type="search" placeholder="찾기: 내용·금액·날짜·행사" value={find} onChange={(e) => setFind(e.target.value)} />
        </div>
        <div className="ritems" ref={listRef}>
          {queue.map((k) => { const x = d!.byKey.get(k)!; return (
            <button key={k} className={`ritem ${k === cur ? "cur" : ""} ${x.행사출처 === "미지정" ? "todo" : ""}`} onClick={() => setKey(k)}>
              <span className="d">{x.dt_str.slice(5, 16)}</span><span className="a">{won(x.amount)}</span>
              <span className="t">{x.desc}</span><span className="r">{x.행사출처 === "미지정" ? "구분 불가" : x.행사}</span>
              {people.filter((p) => p.where === `거래 ${k}`).map((p) => <span key={p.email} className="here"><Eye size={12} /> {p.email.split("@")[0]} 보는 중</span>)}
            </button>); })}
        </div>
      </aside>
      <div className="rcard">
        <div className="rnav">
          <button onClick={() => setKey(queue[Math.max(0, pos - 1)])} disabled={pos <= 0}>◀ 이전</button>
          <span className="muted">{pos + 1} / {queue.length}</span>
          <button onClick={() => setKey(queue[Math.min(queue.length - 1, pos + 1)])} disabled={pos >= queue.length - 1}>다음 ▶</button>
        </div>
        <div className="txbig">
          <div className="muted">{c.account} · {c.dt_str} · {c.category}</div>
          <div className={`amt ${c.amount < 0 ? "out" : "in"}`}>{c.amount > 0 ? "+" : ""}{won(c.amount)}원</div>
          <div className="desc">{c.desc}{c.memo && <span className="muted"> · 메모: {c.memo}</span>}</div>
          {whyListed(c).map((w) => <div key={w} className="why">{w}</div>)}
          {c.행사출처 !== "미지정" && <div className="small muted">지금: {c.행사 || "—"} ({c.행사출처}) · {c.항목 || "항목 없음"}</div>}
        </div>
        {sugg.length > 0 && (
          <div className="sugg">
            <span className="small">추천 행사</span>
            {sugg.map((s, i) => <button key={s.event} title={s.why} onClick={() => setEv(s.event)}><kbd>{i + 1}</kbd> {s.event}<span className="muted small"> — {s.why.split(":")[0]}</span></button>)}
          </div>
        )}
        <div className="form4">
          <label>행사 <Help text={HELP.행사} />
            <select value={ev} onChange={(e) => setEv(e.target.value)}>
              <option value="">행사 없음</option>
              {events.map((x) => <option key={x}>{x}</option>)}
            </select>
          </label>
          <label>항목 <Help text={HELP.항목} />
            <select value={item} onChange={(e) => setItem(e.target.value)}>
              <option value="">(규칙에 맡김)</option>
              {item && !items.some((x) => x.v === item) && <option value={item}>{item}</option>}
              {items.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}
            </select>
          </label>
          <label>처리 <Help text={HELP.처리} />
            <select value={act} onChange={(e) => setAct(e.target.value)}>
              {ACTIONS.map((a) => <option key={a.v} value={a.v}>{a.label}</option>)}
            </select>
          </label>
          {act === "상계" ? (
            <label>환불 짝 <Help text={HELP.짝} /><input value={pair} onChange={(e) => setPair(e.target.value)} placeholder="S1" /></label>
          ) : <span />}
        </div>
        <label className="full">비고 (무엇에 쓴 돈인지) <Help text={HELP.비고} />
          <input value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && saveNext()} />
        </label>
        <div className="btns"><span className="muted small hide-sm">단축키: <kbd>1</kbd><kbd>2</kbd><kbd>3</kbd> 추천 행사 · <kbd>Enter</kbd> 저장 · <kbd>←</kbd><kbd>→</kbd> 이전·다음</span><span className="spacer" /><button className="primary" disabled={!canEdit} onClick={saveNext}>저장하고 다음 ▶</button></div>
        <h4>같은 통장 앞뒤 3일 거래</h4>
        <table className="grid small">
          <tbody>
            {near.map((x) => (
              <tr key={x.tx_key} className={x.t < c.t ? "" : "after"}>
                <td className="nowrap">{x.dt_str.slice(5, 16)}</td><td className="num">{won(x.amount)}</td><td>{x.desc}</td>
                <td className={x.행사출처 === "미지정" ? "bad" : ""}>{x.행사출처 === "미지정" ? "구분 불가" : x.행사}</td>
              </tr>
            ))}
            {!near.length && <tr><td className="muted">없음</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  );
}
