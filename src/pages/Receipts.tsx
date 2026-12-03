// ② 거래 정리 — 2 영수증: 휴대폰으로 영수증을 찍거나 사진을 올리면 브라우저 안에서 글자를 읽어(OCR) 맞는 카드 결제에 잇는다.
import { useMemo, useRef, useState } from "react";
import { Camera } from "lucide-react";
import { useApp } from "../state/store";
import { applyReceipts, matchReceipts, parseReceiptText, photoTime, type Receipt } from "../engine/receipts";
import { EXAMPLE_RECEIPTS } from "../exampleReceipts";
import { useToast, won } from "../lib/ui";

const exampleUrl = (ev: string, f: string) => `${import.meta.env.BASE_URL}example-receipts/${encodeURIComponent(ev)}/${encodeURIComponent(f)}`;

export function ReceiptStep() {
  const { d, ds, asg, receipts, setReceipts, replaceAsg, undo, photos: thumbs, team, canEdit } = useApp();
  const toast = useToast();
  const cfg = d!.cfg;
  const events = cfg.units.filter((u) => u.유형 === "행사").map((u) => u.결산단위);
  const [ev, setEv] = useState(events.find((e) => EXAMPLE_RECEIPTS[e]?.length > 5) ?? events[0] ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [sel, setSel] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const year = Number(d!.cls[0]?.dt_str.slice(0, 4)) || undefined;

  const matched = useMemo(() => matchReceipts(receipts, d!.cls, cfg), [receipts, d, cfg]);
  const ok = matched.filter((r) => /^맞음/.test(r.결과));
  const k = (r: Receipt) => `${r.행사}/${r.사진}`;

  async function readPhotos(files: { name: string; blob: Blob; lastModified?: number }[]) {
    const { ocrImage } = await import("../lib/ocr");     // OCR 은 처음 쓸 때만 불러온다
    const read: Receipt[] = [];
    const blobs: Record<string, Blob> = {};
    for (let i = 0; i < files.length; i++) {
      const f = files[i];
      setBusy(`${i + 1} / ${files.length}장 읽는 중 — ${f.name}`);
      const text = await ocrImage(f.blob, (p, what) => setBusy(`${i + 1} / ${files.length}장 ${what} ${Math.round(p * 100)}% — ${f.name}`));
      const p = parseReceiptText(text, year);
      read.push({ 사진: f.name, 행사: ev, 금액: p.금액, 날짜: p.날짜, 시각: p.시각, 가게: p.가게, 품목: p.품목,
        읽기: !text ? "못 읽음" : p.금액 === null ? "금액 못 찾음" : p.확실 ? "읽음" : "금액 추정", 고침: "",
        다른금액: p.다른금액.join(";"), 사진시각: photoTime(f.name, f.lastModified) });
      blobs[`${ev}/${f.name}`] = f.blob;
    }
    setBusy(null);
    const keep = receipts.filter((r) => !read.some((x) => k(x) === k(r)));
    setReceipts([...keep, ...read], blobs);
    const m = matchReceipts(read, d!.cls, cfg);
    toast({ msg: `${read.length}장을 읽었습니다. 맞는 거래 ${m.filter((r) => /^맞음/.test(r.결과)).length}장.` });
  }

  async function onPick(list: FileList | null) {
    if (!list?.length) return;
    await readPhotos([...list].map((f) => ({ name: f.name, blob: f, lastModified: f.lastModified })));
  }
  async function exampleEvent() {
    const fs = EXAMPLE_RECEIPTS[ev] ?? [];
    if (!fs.length) { toast({ msg: `'${ev}' 행사의 예시 영수증이 없습니다. 단합대회·새터를 골라 보세요.` }); return; }
    setBusy("예시 사진 내려받는 중…");
    const files = await Promise.all(fs.map(async (f) => ({ name: f, blob: await (await fetch(exampleUrl(ev, f))).blob() })));
    await readPhotos(files);
  }
  function edit(r: Receipt, field: "금액" | "날짜" | "시각", v: string) {
    setReceipts(receipts.map((x) => (k(x) === k(r) ? { ...x, [field]: field === "금액" ? (v.replace(/[^0-9]/g, "") ? Number(v.replace(/[^0-9]/g, "")) : null) : v, 고침: "Y" } : x)));
  }
  function applyAll() {
    if (!ok.length) return;
    if (!confirm(`맞은 영수증 ${ok.length}장의 거래를 영수증 행사로 정합니다. 비고가 비어 있으면 읽은 품목을 넣습니다.`)) return;
    const r = applyReceipts(asg, matched, d!.cls, cfg);
    replaceAsg(r.asg, `영수증 ${r.n}장`);
    toast({ msg: `영수증으로 ${r.n}건을 정했습니다.`, action: { label: "되돌리기", run: () => undo() } });
  }

  const view = matched.filter((r) => r.행사 === ev);
  const cur = view.find((r) => k(r) === sel);
  return (
    <div className="receipts">
      <div className="rhead">
        <label>행사
          <select value={ev} onChange={(e) => setEv(e.target.value)}>
            {events.map((x) => <option key={x} value={x}>{x}{EXAMPLE_RECEIPTS[x]?.length ? ` (예시 ${EXAMPLE_RECEIPTS[x].length}장)` : ""}</option>)}
          </select>
        </label>
        <button className="primary" onClick={() => fileRef.current?.click()} disabled={!!busy}><Camera size={16} /> 영수증 찍기 / 사진 올리기</button>
        {ds?.kind === "example" && <button onClick={exampleEvent} disabled={!!busy}>예시 영수증 사진으로 해 보기</button>}
        <input ref={fileRef} type="file" accept="image/*" capture="environment" multiple hidden onChange={(e) => { onPick(e.target.files); e.target.value = ""; }} />
      </div>
      <p className="muted small">{team ? "글자는 이 브라우저 안에서 읽고, 읽은 결과와 사진(줄인 사본)은 팀 공간에 올려 부원끼리 같이 봅니다." : "사진은 이 브라우저 안에서만 읽고 서버로 보내지 않습니다 (처음 한 번 한국어 글자 모델을 내려받음)."} 그 행사 통장에서 금액이 같고 날짜가 3일 안인 출금이 하나로 정해질 때만 '맞음'입니다. 잘못 읽은 금액·날짜는 표에서 고치면 바로 다시 맞춥니다.</p>
      {busy && <div className="notice">{busy}</div>}
      {view.length > 0 && (
        <div className="rgrid">
          <div className="tablewrap">
            <table className="grid small">
              <thead><tr><th>사진</th><th className="num">금액</th><th>날짜</th><th>시각</th><th>가게 · 품목</th><th>결과</th></tr></thead>
              <tbody>{view.map((r) => (
                <tr key={k(r)} className={k(r) === sel ? "cursel" : ""} onClick={() => setSel(k(r))}>
                  <td>{thumbs[k(r)] ? <img className="thumb" src={thumbs[k(r)]} alt={r.사진} /> : <span className="muted">{r.사진}</span>}</td>
                  <td><input className="note num" defaultValue={r.금액 ?? ""} key={`a${r.금액}`} onBlur={(e) => e.target.value !== String(r.금액 ?? "") && edit(r, "금액", e.target.value)} /></td>
                  <td><input className="note" defaultValue={r.날짜} key={`d${r.날짜}`} onBlur={(e) => e.target.value !== r.날짜 && edit(r, "날짜", e.target.value)} /></td>
                  <td><input className="note" defaultValue={r.시각} key={`t${r.시각}`} onBlur={(e) => e.target.value !== r.시각 && edit(r, "시각", e.target.value)} /></td>
                  <td>{r.가게}<div className="muted">{r.품목}</div></td>
                  <td className={/^맞음/.test(r.결과) ? "ok" : /^이미/.test(r.결과) ? "muted" : "bad"}>{r.결과}<div className="muted">{r.거래}</div></td>
                </tr>
              ))}</tbody>
            </table>
          </div>
          {cur && thumbs[k(cur)] && <img className="bigphoto" src={thumbs[k(cur)]} alt={cur.사진} />}
        </div>
      )}
      <div className="btns">
        <span className="muted small">이 행사 {view.length}장 · 전체 {receipts.length}장 중 맞음 {ok.length}장</span>
        <span className="spacer" />
        {receipts.length > 0 && canEdit && <button onClick={() => { if (confirm(team ? "팀 공간의 영수증 목록과 사진을 지울까요? (정한 거래는 그대로, 다른 부원 화면에서도 지워집니다)" : "읽은 영수증 목록을 지울까요? (정한 거래는 그대로)")) setReceipts(receipts.filter((r) => r.행사 !== ev)); }}>이 행사 영수증 지우기</button>}
        <button className="primary" disabled={!ok.length} onClick={applyAll}>맞은 영수증 {ok.length}장 → 그 행사로 정하기</button>
      </div>
      {view.some((r) => r.금액 !== null) && <p className="muted small">합계 {won(view.reduce((s, r) => s + (r.금액 ?? 0), 0))}원</p>}
    </div>
  );
}
