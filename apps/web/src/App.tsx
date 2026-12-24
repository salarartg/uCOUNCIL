export default function App() {
  return (
    <main className="shell">
      <header className="topbar">
        <a className="wordmark" href="/" aria-label="uCOUNCIL home">u<span>COUNCIL</span></a>
        <span className="status">FOUNDATION / 0.1</span>
      </header>

      <section className="hero" aria-labelledby="headline">
        <p className="eyebrow">RESEARCH · REASONING · DELIBERATION</p>
        <h1 id="headline">A space for<br /><em>collective intelligence.</em></h1>
        <p className="intro">
          uCOUNCIL is being built as a structured environment for research,
          analysis, and reasoned collaboration.
        </p>
        <div className="rule" />
        <p className="notice">FOUNDATION BUILD — CORE SERVICES NOT CONNECTED</p>
      </section>

      <footer>
        <span>uCOUNCIL</span>
        <span>PRIVATE DEVELOPMENT</span>
      </footer>
    </main>
  );
}
