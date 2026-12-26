export default function App() {
  return (
    <main className="min-h-screen bg-slate-950 text-slate-100">
      <div className="mx-auto flex min-h-screen max-w-3xl flex-col justify-center px-6 py-16">
        <p className="text-sm font-medium tracking-wide text-slate-400">
          CareerPilot AI
        </p>
        <h1 className="mt-3 text-4xl font-semibold">Stage 0 foundation</h1>
        <p className="mt-4 text-lg leading-relaxed text-slate-300">
          The app shell is in place. Accounts, resume scores, and dashboard
          numbers are added in later stages, and only from real saved results.
        </p>
        <dl className="mt-8 grid gap-3 text-sm text-slate-300">
          <div>
            <dt className="font-medium text-slate-100">API</dt>
            <dd>Express health check at /health</dd>
          </div>
          <div>
            <dt className="font-medium text-slate-100">AI service</dt>
            <dd>FastAPI health check at /health</dd>
          </div>
        </dl>
      </div>
    </main>
  );
}
