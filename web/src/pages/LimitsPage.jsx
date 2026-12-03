import { Card } from "../components/Bits.jsx";
import OpenQuestions from "./OpenQuestions.jsx";
import { visible } from "../safeText";

// What the release notes say, the deck's scope limits (a second, unverified source) and what is this lab's model. The lists come from the server (banner.js, the same text the banner draws on); nothing is written here.
export default function LimitsPage({ lab }) {
  const { info } = lab;
  const List = ({ items, testId }) => <ul className="plain" data-testid={testId}>{items.map((t) => <li key={t}>{visible(t)}</li>)}</ul>;
  return (
    <div className="stack">
      <div className="cols">
        <Card tone="ok" kicker="Sourced" title="What the 2026-11-21 release notes say" testId="limits-sourced">
          <List items={info.sourced} testId="limits-sourced-list" />
          <p className="muted">These are the release-notes claims. The deck's scope limits card is the only other Ping claim, and nothing here has checked them. Nothing else on any page is a Ping statement.</p>
        </Card>
        <Card tone="warn" kicker="Ping claim, UNVERIFIED on our tenant" title="Scope limits from the 2026-11-23 deck: not modelled" testId="limits-deck-scope">
        <List items={info.deckScope || []} testId="limits-deck-scope-list" />
        <p className="muted">A second source, separate from the release notes: the deck is a Ping claim that nothing here has checked on a tenant. The lab models none of these as a rule and measured none of them.</p>
      </Card>
      <Card tone="warn" kicker="UNVERIFIED" title="Not in the release notes: this lab's own model" testId="limits-model">
          <List items={info.labModel} testId="limits-model-list" />
        </Card>
      </div>
      <Card tone="warn" kicker="UNVERIFIED" title="What the lab does not know" testId="limits-unverified">
        <List items={info.unverified} testId="limits-unverified-list" />
        <p className="muted">Each of these is the lab's own choice, shown so it can be checked against a real tenant. None is claimed to match the product.</p>
      </Card>
      <Card tone="warn" kicker="Not an embedding model" title="The encoder is a stand-in" testId="limits-encoder">
        <p data-testid="limits-encoder-label">The encoder here is a {visible(info.encoder.label)}. It exists so a run is repeatable and a test is stable. Do not read a score here as how a real embedding model would rate the pair.</p>
      </Card>
      <OpenQuestions items={info.openQuestions} />
      <Card tone={info.realAvailable ? "ok" : "neutral"} kicker="Real mode" title={info.realAvailable ? "Real is on offer: through your Privilege LLM gateway" : "Real is off: its settings are not complete"} testId="limits-real">
        {info.realAvailable
          ? <p data-testid="limits-real-reason">Both settings are in this lab's .env, so the header's Real button works. The Ask panel on the Cache page sends two prompts through the gateway; everything it shows is something it observed.</p>
          : <p data-testid="limits-real-reason">{visible(info.realReason)}</p>}
        <p className="muted">{visible(info.realMode.claim)}: the release notes do not say how the gateway reports a semantic cache hit.</p>
        <h3 className="panel__sub">What we observed once</h3>
        <List items={info.realMode.observed || []} testId="limits-real-observed" />
        <h3 className="panel__sub">What Real shows</h3>
        <List items={info.realMode.shows} testId="limits-real-shows" />
        <h3 className="panel__sub">What Real does not show</h3>
        <List items={info.realMode.doesNotShow} testId="limits-real-not" />
        <h3 className="panel__sub">Its limits</h3>
        <List items={info.realMode.caps} testId="limits-real-caps" />
      </Card>
    </div>
  );
}
