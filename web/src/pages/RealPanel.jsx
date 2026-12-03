import { useCallback, useEffect, useRef, useState } from "react";
import { getReal, postRealAsk } from "../api";
import { Card, Chip } from "../components/Bits.jsx";
import { visible } from "../safeText";

const ms = (n) => `${Number(n).toLocaleString("en-US")} ms`;
const signed = (n) => `${n > 0 ? "+" : n < 0 ? "-" : ""}${Math.abs(n).toLocaleString("en-US")} ms`;
const CLAIM = "Ping claim, UNVERIFIED on our tenant";

// One call, as observed: status, wall-clock time, the answer, the usage the response reported and the allowlisted headers, quoted as sent.
function CallCard({ c }) {
  const failed = !c.ok;
  return (
    <section className="card card--neutral real-call" data-testid={`real-call-${c.n}`} aria-label={`Call ${c.n}`}>
      <p className="kicker">Call {c.n}{c.n === 1 ? ", the original" : ", the second wording"}</p>
      <p className="real-prompt" data-testid={`real-call-${c.n}-prompt`}>{visible(c.prompt)}</p>
      {!c.sent && <p className="muted" data-testid={`real-call-${c.n}-notsent`}>Not sent{c.error?.message ? `: ${visible(c.error.message.replace(/^not sent:\s*/, ""))}` : ""}.</p>}
      {c.sent && (
        <dl className="kv">
          <dt>HTTP status</dt><dd data-testid={`real-call-${c.n}-status`}>{c.status === null ? <Chip state="bad">no answer</Chip> : <Chip state={c.ok ? "ok" : "bad"}>{c.status}</Chip>}</dd>
          <dt>Wall-clock time</dt><dd data-testid={`real-call-${c.n}-latency`}>{c.latencyMs === null ? "not measured" : ms(c.latencyMs)} <span className="muted">(measured by the lab from sending the request to the last byte; it includes DNS, connecting and TLS)</span></dd>
          {c.model && <><dt>Model reported</dt><dd>{visible(c.model)}</dd></>}
          <dt>Usage reported</dt>
          <dd data-testid={`real-call-${c.n}-usage`}>{c.usage ? Object.entries(c.usage).map(([k, v]) => `${visible(k)} ${v}`).join(", ") : "the response reported none"}
            {c.usage && Object.keys(c.usage).some((k) => /cache/i.test(k)) && <span className="muted"> A field with "cache" in its name is shown as the response sent it; the lab does not know what it means for the gateway's cache.</span>}</dd>
          <dt>Headers (allowlist)</dt>
          <dd data-testid={`real-call-${c.n}-headers`}>
            {c.headers.length === 0 ? <span className="muted">none of the allowlisted headers came back</span> : (
              <ul className="plain real-headers">{c.headers.map((h) => <li key={h.name}><code>{visible(h.name)}: {visible(h.value)}</code></li>)}</ul>
            )}
          </dd>
        </dl>
      )}
      {c.sent && c.ok && (
        <>
          <p className="kicker">Response text{c.textTrimmed ? ` (the first ${c.text.length} of ${c.fullChars} characters)` : ""}</p>
          <p className="real-text" data-testid={`real-call-${c.n}-text`}>{visible(c.text) || "(empty)"}</p>
        </>
      )}
      {failed && c.sent && c.error && <p className="field-error" role="alert" data-testid={`real-call-${c.n}-error`}>{visible(c.error.message.charAt(0).toUpperCase() + c.error.message.slice(1))}.</p>}
    </section>
  );
}

// Real mode: two prompts, one after the other, through the Privilege AI Gateway. It shows only what was observed and never calls a response a hit or a miss.
export default function RealPanel() {
  const [real, setReal] = useState(null);
  const [first, setFirst] = useState("");
  const [second, setSecond] = useState("");
  const [pair, setPair] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [refusal, setRefusal] = useState(null);
  const live = useRef(true);
  useEffect(() => { live.current = true; return () => { live.current = false; }; }, []);

  const refresh = useCallback(async () => { const r = await getReal(); if (live.current && r.ok) setReal(r.body); return r; }, []);
  useEffect(() => {
    refresh().then((r) => {
      if (!live.current || !r.ok) return;
      const p = r.body.pairs[0];
      if (p) { setPair(p.id); setFirst(p.first); setSecond(p.second); }
    });
  }, [refresh]);

  if (!real) return <Card tone="neutral" kicker="Real" title="Ask through the gateway" testId="real-panel-loading"><p className="muted" role="status">Loading...</p></Card>;
  const max = real.limits.maxPromptChars;
  const bad = (t) => !t.trim() || t.length > max;
  const minuteLeft = real.limits.perMinute - real.used.minute;
  const dayLeft = real.limits.perDay - real.used.day;
  const capped = minuteLeft < 2 || dayLeft < 2;

  const pick = (id) => {
    setPair(id);
    const p = real.pairs.find((x) => x.id === id);
    if (p) { setFirst(p.first); setSecond(p.second); }
  };
  const ask = async () => {
    setBusy(true); setRefusal(null);
    try {
      const r = await postRealAsk(first, second);
      if (!live.current) return;
      if (!r.ok) { setResult(null); setRefusal(r.body?.message || `The lab answered HTTP ${r.status}`); } else setResult(r.body);
      await refresh();
    } finally { if (live.current) setBusy(false); }
  };
  const said = result?.calls.map((c) => c.gatewayStatement).filter(Boolean) ?? [];

  return (
    <Card tone="warn" kicker="Real: through your Privilege AI Gateway" title="Ask through the gateway" testId="real-panel">
      <p>
        <Chip state="info" testId="real-chip">REAL</Chip> Two prompts go one after the other to <code data-testid="real-via">{visible(real.via || "")}</code>
        {" "}(model <code>{visible(real.model)}</code>) with the llm-scoped key from this lab's own .env. The lab shows only what it observed.
        {" "}<strong>{CLAIM}</strong>: the release notes do not say how the gateway reports a semantic cache hit, so this panel never labels a call hit or miss unless a header in its response says so. What we saw once is on the Limits page.
      </p>

      {real.keyRejected && (
        <p className="field-error" role="alert" data-testid="real-key-rejected">
          The gateway rejected the key (HTTP {real.keyRejected.status}) on the last call that got an answer. Real stays on; fix PSC_LLM_VIRTUAL_KEY in this lab's .env and restart the container. This message clears when a call succeeds.
        </p>
      )}

      <div className="controls" role="group" aria-label="Scripted prompt pairs">
        {real.pairs.map((p) => <button key={p.id} type="button" aria-pressed={pair === p.id} onClick={() => pick(p.id)} disabled={busy} data-testid={`real-pair-${p.id}`}>{p.label}</button>)}
        <button type="button" aria-pressed={pair === "own"} onClick={() => { setPair("own"); setFirst(""); setSecond(""); }} disabled={busy} data-testid="real-pair-own">Type my own</button>
      </div>
      <div className="cols real-prompts">
        <label>First prompt (the original)
          <textarea rows={3} value={first} onChange={(e) => { setFirst(e.target.value); setPair("own"); }} data-testid="real-first" aria-invalid={bad(first) || undefined} />
          <span className="muted" data-testid="real-first-count">{first.length} of {max} characters</span>
        </label>
        <label>Second prompt (a paraphrase, or the same text)
          <textarea rows={3} value={second} onChange={(e) => { setSecond(e.target.value); setPair("own"); }} data-testid="real-second" aria-invalid={bad(second) || undefined} />
          <span className="muted" data-testid="real-second-count">{second.length} of {max} characters</span>
        </label>
      </div>
      {(first.length > max || second.length > max) && <p className="field-error" role="alert" data-testid="real-too-long">A Real prompt is at most {max} characters (every character is billed to the key's owner); the lab refuses more.</p>}

      <div className="controls">
        <button type="button" className="primary" onClick={ask} disabled={busy || bad(first) || bad(second) || capped} data-testid="real-ask">{busy ? "Asking the gateway..." : "Ask through the gateway (2 calls)"}</button>
        {(bad(first) || bad(second)) && !busy && <span className="muted">Both prompts need text.</span>}
      </div>
      <p className="muted" data-testid="real-counters">
        Calls this minute: {real.used.minute} of {real.limits.perMinute}. Calls in the last 24 hours: {real.used.day} of {real.limits.perDay}. An ask is two calls, each answer is limited to {real.limits.maxTokens} tokens,
        and every call is billed to the key's owner. The lab's own caps bound the spend; Reset does not clear them.
      </p>
      {capped && <p className="field-error" role="alert" data-testid="real-capped">{minuteLeft < 2 ? `The per-minute cap of ${real.limits.perMinute} calls is reached. Wait a minute.` : `The per-day cap of ${real.limits.perDay} calls is reached.`}</p>}
      {refusal && <p className="field-error" role="alert" data-testid="real-refusal">{visible(refusal.charAt(0).toUpperCase() + refusal.slice(1))}</p>}

      {result && (
        <div className="stack real-result" data-testid="real-result" aria-live="polite">
          <div className="cols real-calls">{result.calls.map((c) => <CallCard key={c.n} c={c} />)}</div>
          <dl className="kv" data-testid="real-comparison">
            <dt>Second minus first</dt>
            <dd data-testid="real-delta">{result.comparison ? <><strong>{signed(result.comparison.secondMinusFirstMs)}</strong> <span className="muted">(a number, nothing more: the lab does not say why it differs)</span></> : <span className="muted">not available: both calls need an answer</span>}</dd>
            <dt>Response text identical</dt>
            <dd data-testid="real-identical">{result.comparison ? (result.comparison.identicalText ? "yes" : "no") : <span className="muted">not available</span>}</dd>
          </dl>
          <div className="real-said" data-testid="real-said" data-said={said.length ? "yes" : "no"}>
            {said.length ? (
              <>
                <p className="kicker">Cache headers in the responses (quoted as received, not a label from this lab)</p>
                <ul className="plain" data-testid="real-said-list">
                  {result.calls.filter((c) => c.sent && c.ok).map((c) => (
                    <li key={c.n} data-testid={`real-said-${c.n}`}>
                      {c.gatewayStatement
                        ? <>Call {c.n}: the response carried <code>{visible(c.gatewayStatement.header)}: {visible(c.gatewayStatement.value)}</code></>
                        : <>Call {c.n}: the gateway did not say whether this was served from cache.</>}
                    </li>
                  ))}
                </ul>
                <p className="muted">The lab cannot tell whether the gateway or a proxy in front of it set such a header, and what it refers to is UNVERIFIED. Latency and identical text are hints, not proof.</p>
              </>
            ) : <p data-testid="real-did-not-say">{visible(result.note)}</p>}
            <p className="muted">{CLAIM}.</p>
          </div>
        </div>
      )}
      {!result && !refusal && <p className="muted" data-testid="real-empty">Nothing asked yet. Pick a pair and press Ask: you will see the status, the time, the answer and the allowlisted headers of each call, and nothing else.</p>}
      <p className="muted">Headers shown: {visible(real.headerRule)} The Mock engine below is a separate thing: its HIT and MISS, score and Usage are this lab's own model.</p>
    </Card>
  );
}
